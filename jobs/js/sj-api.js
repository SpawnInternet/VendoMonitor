/* Spawn Jobs - gateway client + offline queue.
   Talks to the field gateway (spawn-gw-field) with NO shared token: sj_* lineman calls and job_photo are open on
   the gateway and each one checks the person's own session. Queue order/results follow SJ (sj-core.js). */
(function (root) {
  'use strict';
  var SJ = root.SJ || (typeof require !== 'undefined' ? require('./sj-core.js') : null);
  var GW_URL = 'https://cviraqfhphhsonjmrtvu.supabase.co/functions/v1/spawn-gw-field';

  function NetworkError(msg) { this.name = 'NetworkError'; this.message = msg || 'network'; }
  NetworkError.prototype = Object.create(Error.prototype);

  function defaultUuid() {
    var c = root.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    var b = new Uint8Array(16); c.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function deviceLabel() {
    var ua = (root.navigator && root.navigator.userAgent) || '';
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : 'Other';
    var br = /Firefox/.test(ua) ? 'Firefox' : /Edg/.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
    return os + ' ' + br;
  }

  function blobToBase64(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf), s = '';
      for (var i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      return btoa(s);
    });
  }

  function create(o) {
    var store = o.store;
    var fetchFn = o.fetch || (root.fetch && root.fetch.bind(root));
    var uuid = o.uuid || defaultUuid;
    var now = o.now || function () { return new Date(); };
    var url = o.url || GW_URL;
    var coolOff = o.coolOffMs === undefined ? 60000 : o.coolOffMs; // after a timeout the request may still reach the server
    var inflight = {}; // ids (event + its photo) a direct send is working on: flush must not touch them
    var directTimeout = o.directTimeoutMs || 15000; // direct (online PIN) attempts only; flush has no timeout
    var device = o.device || deviceLabel;
    var nav = 'nav' in o ? o.nav : root.navigator;
    var listeners = [];
    var flushing = null;

    function emit() { listeners.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); }
    function iso() { return now().toISOString(); }

    // POST one payload to the gateway. Throws NetworkError offline or on 5xx; otherwise resolves the JSON answer.
    function post(payload, timeoutMs) {
      var ac = (timeoutMs && typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = null;
      var call = Promise.resolve().then(function () {
        var init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
        if (ac) init.signal = ac.signal;
        return fetchFn(url, init);
      }).catch(function (e) { throw new NetworkError(String(e && e.message || e)); })
        .then(function (r) {
          if (r.status >= 500) throw new NetworkError('server ' + r.status);
          return r.json().then(function (j) { return j; }, function () { throw new NetworkError('bad answer'); });
        });
      if (!timeoutMs) return call;
      var limit = new Promise(function (_, reject) {
        timer = setTimeout(function () { if (ac) ac.abort(); var te = new NetworkError('timeout'); te.timeout = true; reject(te); }, timeoutMs);
      });
      var done = function () { clearTimeout(timer); };
      return Promise.race([call, limit]).then(function (v) { done(); return v; }, function (e) { done(); throw e; });
    }
    function rpc(fn, args) { return post({ kind: 'rpc', fn: fn, body: args || {} }); }

    function markRelogin() { return store.put('kv', 'needs_login', true); }

    function login(name, pin) {
      return rpc('sj_login_v1', { p_name: name, p_pin: pin, p_device: device() }).then(function (r) {
        if (!r || r.ok !== true) return { ok: false, error: (r && r.error) || 'bad_login' };
        return Promise.all([store.get('kv', 'person'), store.all('queue')]).then(function (v) {
          var prev = v[0], pending = v[1].filter(function (q) { return q.state === 'waiting' && q.kind !== 'gps'; }); // trail points are telemetry: never block a login
          if (prev && prev.name && pending.length &&
              String(prev.name).toLowerCase() !== String(r.person.name).toLowerCase()) {
            return { ok: false, error: 'pending_other' };
          }
          return Promise.all([
            store.put('kv', 'session', r.session), store.put('kv', 'person', r.person),
            store.put('kv', 'pin_check', r.pin_check), store.del('kv', 'needs_login')
          ]).then(function () { emit(); return { ok: true, person: r.person }; });
        });
      });
    }

    // R13: waiting items block logout; refused (flagged) items never do - with one confirm they are marked 'removed'
    // (kept in IndexedDB, hidden, never sent).
    function logout(opts) {
      return store.all('queue').then(function (q) {
        if (q.some(function (x) { return x.state === 'waiting' && x.kind !== 'gps'; })) return { ok: false, error: 'pending' };
        var fl = q.filter(function (x) { return x.state === 'flag'; });
        if (fl.length && !(opts && opts.confirmRemove)) return { ok: false, error: 'flagged', count: fl.length };
        return Promise.all(fl.map(function (x) { x.state = 'removed'; return store.put('queue', x.id, x); })).then(function () {
          return Promise.all(['session', 'person', 'pin_check', 'day', 'needs_login'].map(function (k) { return store.del('kv', k); }));
        }).then(function () { dropPush(); emit(); return { ok: true, removed: fl.length }; });
      });
    }

    // After logout this phone must stop receiving the old person's job pushes: drop the browser's push subscription.
    // Best effort and fire-and-forget: never awaited, never throws, so it can never block or fail a logout.
    // getRegistration() (not .ready) so a page without a service worker never waits forever.
    function dropPush() {
      try {
        var sw = nav && nav.serviceWorker;
        if (!sw || typeof sw.getRegistration !== 'function') return;
        Promise.resolve().then(function () { return sw.getRegistration(); }).then(function (reg) {
          return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
        }).then(function (sub) { return sub ? sub.unsubscribe() : null; }).catch(function () { /* ignore */ });
      } catch (e) { /* ignore */ }
    }

    // R13: explicit "Remove from this phone" for one refused item (and the refused photo it waited for).
    function remove(id) {
      return store.get('queue', id).then(function (it) {
        if (!it || it.state !== 'flag') return { ok: false };
        var ids = [it];
        var ref = it.payload && it.payload.photo_ref;
        return (ref ? store.get('queue', ref) : Promise.resolve(null)).then(function (ph) {
          if (ph && ph.state === 'flag') ids.push(ph);
          return Promise.all(ids.map(function (x) { x.state = 'removed'; return store.put('queue', x.id, x); }));
        }).then(function () { emit(); return { ok: true }; });
      });
    }

    function loadDay() {
      return store.get('kv', 'session').then(function (session) {
        if (!session) return { ok: false, error: 'bad_session' };
        return rpc('sj_my_day_v1', { p_session: session }).then(function (r) {
          if (!r || r.ok !== true) {
            var e = (r && r.error) || 'error';
            var p = (e === 'bad_session' || e === 'session_revoked') ? markRelogin() : Promise.resolve();
            return p.then(function () { return { ok: false, error: e }; });
          }
          var snap = JSON.parse(JSON.stringify(r));
          return Promise.all([store.put('kv', 'day', snap), store.put('kv', 'last_sync', iso())]).then(function () {
            r.offline = false; r.last_sync = iso(); return r;
          });
        }, function (err) {
          if (!(err instanceof NetworkError)) throw err;
          return Promise.all([store.get('kv', 'day'), store.get('kv', 'last_sync')]).then(function (v) {
            if (!v[0]) return { ok: false, error: 'offline_no_snapshot' };
            var d = v[0]; d.offline = true; d.last_sync = v[1]; return d;
          });
        });
      });
    }

    function enqueue(kind, payload) {
      var item = { id: uuid(), kind: kind, at: iso(), payload: payload || {}, state: 'waiting', reason: null };
      return store.put('queue', item.id, item).then(function () { emit(); return item; });
    }

    // ---- GPS trail + precise pin (Task 11) ----
    // Trail points are telemetry: one queue item per kept point, written quietly (no UI refresh), tagged with the
    // person they belong to so they can never be sent under someone else's session.
    var GPS_BATCHES_PER_FLUSH = 2, GPS_TIMEOUT = 20000, GPS_BATCH = 500, GPS_MAX_AGE = 7 * 86400000, GPS_MAX_ITEMS = 5000;
    var gpsSinceTrim = 0;

    // Drop trail points that must not be sent (another person, unreadable time, older than 7 days) and, beyond the
    // storage cap, the oldest. Resolves the remaining waiting points, oldest first.
    function pruneGps(person, q) {
      var cut = now().getTime() - GPS_MAX_AGE, keep = [], drop = [];
      q.filter(function (x) { return x.kind === 'gps' && x.state === 'waiting'; }).forEach(function (x) {
        var t = Date.parse(x.payload && x.payload.t);
        if (!x.payload || x.payload.person !== person || isNaN(t) || t < cut) drop.push(x); else keep.push(x);
      });
      keep.sort(function (a, b) { return Date.parse(a.payload.t) - Date.parse(b.payload.t); });
      if (keep.length > GPS_MAX_ITEMS) drop = drop.concat(keep.splice(0, keep.length - GPS_MAX_ITEMS));
      return Promise.all(drop.map(function (x) { return store.del('queue', x.id); })).then(function () { return keep; });
    }

    function enqueueGps(pt) {
      return store.get('kv', 'person').then(function (person) {
        if (!person || !person.name) return null;
        var who = String(person.name).toLowerCase();
        var item = { id: uuid(), kind: 'gps', at: pt.t, state: 'waiting', reason: null,
          payload: { t: pt.t, lat: pt.lat, lng: pt.lng, acc: pt.acc, job: pt.job || null, person: who } };
        return store.put('queue', item.id, item).then(function () {
          if (++gpsSinceTrim >= 100) { gpsSinceTrim = 0; return store.all('queue').then(function (q) { return pruneGps(who, q); }); }
        }).then(function () { return item; });
      });
    }

    // fix = SJ.preciseFix result {lat,lng,acc,n}. client_id = the queue item id, so a replay is recognised by the server.
    function enqueuePin(jobId, dispatchKey, fix) {
      var id = uuid();
      var item = { id: id, kind: 'pin', at: iso(), state: 'waiting', reason: null,
        payload: { job_id: jobId, dk: dispatchKey || '', fn: 'sj_pin_location_v1',
          args: { p_client_id: id, p_job_id: jobId, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.acc, p_samples: fix.n } } };
      return store.put('queue', id, item).then(function () { emit(); return item; });
    }

    // Queue a photo for a waiting event. The Blob goes to the 'photos' store; the event is held back until the
    // upload returns a path (flush patches p_photo).
    function enqueuePhotoEvent(eventPayload, blob) {
      var photo = { id: uuid(), kind: 'photo', at: iso(), payload: { job_id: eventPayload.job_id }, state: 'waiting', reason: null };
      var evp = {}; for (var k in eventPayload) evp[k] = eventPayload[k];
      evp.photo_ref = photo.id;
      var evItem = { id: uuid(), kind: 'event', at: iso(), payload: evp, state: 'waiting', reason: null };
      return store.put('photos', photo.id, blob)
        .then(function () { return store.put('queue', photo.id, photo); })
        .then(function () { return store.put('queue', evItem.id, evItem); })
        .then(function () { emit(); return evItem; });
    }

    // Flagged item fixed by the lineman: new client_id (the server keeps the old failure for the old id forever).
    function resubmit(oldId, patch) {
      return store.get('queue', oldId).then(function (old) {
        if (!old) return null;
        var p = {}; for (var k in old.payload) p[k] = old.payload[k];
        for (var j in (patch || {})) p[j] = patch[j];
        var nu = { id: uuid(), kind: old.kind, at: iso(), payload: p, state: 'waiting', reason: null, supersedes: old.id };
        old.state = 'superseded'; old.supersededBy = nu.id;
        var ref = old.payload && old.payload.photo_ref;
        var pre = Promise.resolve();
        if (ref) {
          pre = store.get('queue', ref).then(function (ph) {
            if (!ph || ph.state !== 'flag') return;
            return store.get('photos', ref).then(function (blob) {
              if (!blob) return;
              var np = { id: uuid(), kind: 'photo', at: ph.at, payload: ph.payload, state: 'waiting', reason: null, supersedes: ph.id };
              ph.state = 'superseded'; ph.supersededBy = np.id; nu.payload.photo_ref = np.id;
              return store.put('photos', np.id, blob).then(function () { return store.put('queue', np.id, np); })
                .then(function () { return store.put('queue', ph.id, ph); });
            });
          });
        }
        return pre.then(function () { return store.put('queue', nu.id, nu); }).then(function () { return store.put('queue', old.id, old); })
          .then(function () { emit(); return nu; });
      });
    }

    // ---- Done / Can't fix (Task 10) ----
    function copy(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }

    // Queue an event under a given id and field time (so a replay after a lost answer is recognised by the server),
    // with its photo (held back until the upload returns a path) when there is one.
    function queueEvent(id, at, payload, blob, photoId) {
      var evp = copy(payload);
      var evItem = { id: id, kind: 'event', at: at, payload: evp, state: 'waiting', reason: null };
      if (!blob) return store.put('queue', id, evItem).then(function () { emit(); return evItem; });
      var photo = { id: photoId || uuid(), kind: 'photo', at: at, payload: { job_id: payload.job_id }, state: 'waiting', reason: null };
      evp.photo_ref = photo.id;
      return store.put('photos', photo.id, blob)
        .then(function () { return store.put('queue', photo.id, photo); })
        .then(function () { return store.put('queue', id, evItem); })
        .then(function () { emit(); return evItem; });
    }

    function uploadNow(blob, jobId, session) {
      return blobToBase64(blob).then(function (b64) {
        return post({ kind: 'job_photo', session: session, job_id: jobId, data_base64: b64 }, directTimeout);
      }).then(function (r) { return r && r.ok === true && r.path ? { ok: true, path: r.path } : { ok: false }; },
        function (err) { if (err instanceof NetworkError) return { ok: false, timeout: !!err.timeout }; throw err; });
    }

    // Send a Done / Can't fix event. Returns {mode:'sent'|'queued'|'flagged', res?, item?}.
    // R14: the raw PIN (opts.pin) lives only in this call. It is never written to the store and never in a queued
    // payload. With a PIN and a connection, the event (and its photo Blob) is FIRST saved in the queue under its final
    // client id with pin_offline=true (the phone already checked the PIN against pin_check), THEN sent at once with
    // p_pin under a timeout. A kill, a hang or a network error leaves the saved copy to flush later (a replay of the
    // same id is safe); a definitive answer drops or flags that same stored item.
    function sendEvent(payload, opts) {
      opts = opts || {};
      var pin = opts.pin ? String(opts.pin) : null, blob = opts.blob || null;
      var id = uuid(), at = iso();
      var clean = copy(payload); delete clean.pin; delete clean.pin_offline;
      var pl = copy(clean); if (pin) pl.pin_offline = true;
      var direct = !!pin && !!opts.online;
      var photoId = direct && blob ? uuid() : null;
      var ids = [id].concat(photoId ? [photoId] : []);
      function hold() { ids.forEach(function (x) { inflight[x] = true; }); }
      if (direct) hold(); // before the store write: a flush must never see the saved copy as free
      return queueEvent(id, at, pl, blob, photoId).then(function (ev) {
        var queued = { mode: 'queued', item: ev };
        if (!direct) return queued;
        function release() { ids.forEach(function (x) { delete inflight[x]; }); }
        function coolOffRelease() { // timed out: the request may still be running on the server
          var t = setTimeout(function () { release(); emit(); }, coolOff);
          if (t && t.unref) t.unref();
        }
        function held() { return { mode: 'queued', item: ev, held: true }; }
        function dropPhoto() { return photoId ? store.del('queue', photoId).then(function () { return store.del('photos', photoId); }) : null; }
        return store.get('kv', 'session').then(function (session) {
          if (!session) { release(); return queued; }
          var up = blob ? uploadNow(blob, clean.job_id, session) : Promise.resolve({ ok: true, path: null });
          return up.then(function (u) {
            if (!u.ok) { if (u.timeout) { coolOffRelease(); return held(); } release(); return queued; } // flush sorts it out
            var item = { id: id, kind: 'event', at: at, payload: copy(clean), state: 'waiting', reason: null };
            if (u.path) item.payload.photo = u.path;
            var args = eventArgs(session, item);
            args.p_pin = pin; args.p_pin_offline = false;
            return post({ kind: 'rpc', fn: 'sj_job_event_v2', body: args }, directTimeout).then(function (res) {
              var d = SJ.onServerResult(item, res);
              if (d === 'drop') {
                return rememberSent(item, res).then(function () { return store.del('queue', id); }).then(dropPhoto)
                  .then(function () { release(); emit(); return { mode: 'sent', res: res }; });
              }
              if (d === 'keep_flag') {
                return store.get('queue', id).then(function (cur) {
                  if (!cur) { release(); return { mode: 'flagged', res: res, item: null }; } // already gone: never re-create it
                  if (u.path) { cur.payload.photo = u.path; delete cur.payload.photo_ref; }
                  return flag(cur, res).then(dropPhoto).then(function () { release(); emit(); return { mode: 'flagged', res: res, item: cur }; });
                });
              }
              release();
              if (d === 'keep_relogin') return markRelogin().then(function () { return queued; });
              return queued;
            }, function (err) {
              if (err instanceof NetworkError) { if (err.timeout) { coolOffRelease(); return held(); } release(); return queued; }
              release(); throw err;
            });
          }, function (err) { release(); throw err; });
        });
      }, function (err) { ids.forEach(function (x) { delete inflight[x]; }); throw err; });
    }

    function markSeen(jobId, dispatchKey) {
      return store.get('kv', 'person').then(function (person) {
        if (!person) return null;
        var key = 'seen:' + String(person.name).toLowerCase();
        return store.get('kv', key).then(function (m) {
          m = m || {};
          var mk = jobId + '|' + (dispatchKey || '');
          if (m[mk]) return null;
          m[mk] = true;
          return store.put('kv', key, m).then(function () {
            return enqueue('event', { job_id: jobId, action: 'seen', dk: dispatchKey || '' });
          });
        });
      });
    }

    function eventArgs(session, item) {
      var p = item.payload;
      function v(x) { return x === undefined ? null : x; }
      return {
        p_session: session, p_client_id: item.id, p_job_id: p.job_id, p_action: p.action, p_at: item.at,
        p_lat: v(p.lat), p_lng: v(p.lng), p_accuracy: v(p.accuracy), p_note: v(p.note), p_photo: v(p.photo),
        p_materials: v(p.materials), p_pin: v(p.pin), p_pin_offline: !!p.pin_offline
      };
    }

    function flag(item, res, fallback) {
      item.state = 'flag';
      item.code = (res && !res.networkError && SJ.failCode(res)) || null; // lets the card say "Photo needed" etc.
      item.reason = SJ.flagReason(res) || fallback || 'The office needs to look at this';
      return store.put('queue', item.id, item);
    }

    // A refused photo must not strand its waiting event: the event is flagged with the same reason (and can be sent
    // again, which re-queues the photo).
    function flagDependents(photo) {
      return store.all('queue').then(function (q) {
        return Promise.all(q.filter(function (x) { return x.kind === 'event' && x.state === 'waiting' && x.payload && x.payload.photo_ref === photo.id; })
          .map(function (x) { x.state = 'flag'; x.reason = photo.reason; return store.put('queue', x.id, x); }));
      });
    }

    // Remember on this phone which steps the server accepted, per dispatch (job id + dispatch key).
    // For Done the server's answer (line check, proof) is kept too, so the card can show it in plain words.
    function rememberSent(item, res) {
      var p = item.payload || {};
      if (item.kind === 'pin' && p.dk !== undefined) { // one pin per record per dispatch: remember what the server said
        return store.get('kv', 'person').then(function (person) {
          if (!person) return;
          var key = 'pinned:' + String(person.name).toLowerCase();
          return store.get('kv', key).then(function (m) {
            m = m || {}; m[p.job_id + '|' + p.dk] = (res && res.result) || 'filled';
            return store.put('kv', key, m);
          });
        });
      }
      if (item.kind !== 'event' || p.dk === undefined || p.action === 'seen') return Promise.resolve();
      return store.get('kv', 'person').then(function (person) {
        if (!person) return;
        var who = String(person.name).toLowerCase();
        var key = 'did:' + who;
        return store.get('kv', key).then(function (m) {
          m = m || {}; var mk = p.job_id + '|' + p.dk;
          m[mk] = m[mk] || [];
          if (m[mk].indexOf(p.action) < 0) m[mk].push(p.action);
          return store.put('kv', key, m).then(function () {
            if (p.action !== 'done' || !res) return;
            return store.get('kv', 'res:' + who).then(function (r) {
              r = r || {};
              // withMats: this person's accepted Done for this dispatch carried parts (kept across later repeats).
              // Only then may the phone skip the parts step (the server's own prior check can miss a "none" claim).
              var had = !!(r[mk] && r[mk].withMats) || !!(p.materials && p.materials.length);
              r[mk] = { action: 'done', result: res.result || null, line: res.line || null, proof: res.proof || null, withMats: had };
              return store.put('kv', 'res:' + who, r);
            });
          });
        });
      });
    }

    // Upload one photo item. Resolves {ok:true, path} | {ok:false, stop:'network'|'relogin'|null}.
    function uploadPhoto(item, session) {
      return store.get('photos', item.id).then(function (blob) {
        if (!blob) {
          // A direct send may have finished and removed the blob: only flag when a waiting event still needs this photo.
          return store.all('queue').then(function (q) {
            var needed = q.some(function (x) { return x.kind === 'event' && x.state === 'waiting' && x.payload && x.payload.photo_ref === item.id; });
            if (!needed) return store.del('queue', item.id).then(function () { return { ok: false, stop: null, gone: true }; });
            return flag(item, null, 'The photo is missing from this phone').then(function () { return flagDependents(item); }).then(function () { return { ok: false, stop: null }; });
          });
        }

        return blobToBase64(blob).then(function (b64) {
          return post({ kind: 'job_photo', session: session, job_id: item.payload.job_id, data_base64: b64 });
        }).then(function (r) {
          if (r && r.ok === true && r.path) return { ok: true, path: r.path };
          var code = r && r.error;
          if (code === 'bad_session' || code === 'session_revoked') return markRelogin().then(function () { return { ok: false, stop: 'relogin' }; });
          if (code === 'not_enabled') return { ok: false, stop: 'server' }; // switch off: keep everything, try later
          var why = { too_large: 'The photo is too big to send', not_jpeg: 'The photo is not a JPEG', bad_job: 'This job is not yours any more' }[code] ||
            ('Photo not accepted: ' + (code || 'unknown'));
          item.state = 'flag'; item.reason = why;
          return store.put('queue', item.id, item).then(function () { return flagDependents(item); }).then(function () { return { ok: false, stop: null }; });
        }, function (err) {
          if (err instanceof NetworkError) return { ok: false, stop: 'network' };
          throw err;
        });
      });
    }

    function sendItem(item, session) {
      if (item.kind === 'event') return rpc('sj_job_event_v2', eventArgs(session, item));
      var args = {}; var src = item.payload.args || {};
      for (var k in src) args[k] = src[k];
      args.p_session = session;
      if (item.payload.fn) return rpc(item.payload.fn, args); // 'gps' / 'pin' items carry {fn, args}
      return Promise.resolve({ ok: false, error: 'bad_action' });
    }

    // Trail upload: prune first (other person / older than 7 days / cap), then batches of <= 500 in time order.
    // Telemetry never reports a stop for the real work, except a lost login.
    function flushGps(session, summary) {
      return Promise.all([store.get('kv', 'person'), store.all('queue')]).then(function (v) {
        var who = v[0] && v[0].name ? String(v[0].name).toLowerCase() : '';
        return pruneGps(who, v[1]);
      }).then(function (items) {
        if (summary.stopped) return null;
        // Telemetry never delays field work: at most GPS_BATCHES_PER_FLUSH batches per flush, a 20 s timeout per post,
        // and anything the lineman queued meanwhile is sent first.
        function next(i, done) {
          if (i >= items.length || done >= GPS_BATCHES_PER_FLUSH) return Promise.resolve();
          return store.all('queue').then(function (q) {
            var fresh = q.some(function (x) { return x.state === 'waiting' && x.kind !== 'gps' && !inflight[x.id]; });
            return fresh ? mainPass(session, summary, q) : null;
          }).then(function () { return summary.stopped ? null : sendBatch(i, done); });
        }
        function sendBatch(i, done) {
          var batch = items.slice(i, i + GPS_BATCH);
          var pts = batch.map(function (x) { var p = x.payload; return { t: p.t, lat: p.lat, lng: p.lng, acc: p.acc, job: p.job }; });
          return post({ kind: 'rpc', fn: 'sj_gps_push_v2', body: { p_session: session, p_points: pts } }, o.gpsTimeoutMs || GPS_TIMEOUT).then(function (res) {
            if (res && res.ok === true) { // includes off:true - the server deliberately discards while the switch is off
              return Promise.all(batch.map(function (x) { return store.del('queue', x.id); })).then(function () { return next(i + GPS_BATCH, done + 1); });
            }
            var code = res && res.error;
            if (code === 'bad_session' || code === 'session_revoked') { summary.stopped = 'relogin'; return markRelogin(); }
            return null; // not_enabled or anything else: keep, try later (age and cap bound the backlog)
          }, function (err) { if (err instanceof NetworkError) return null; throw err; });
        }
        return next(0, 0);
      });
    }

    function doFlush() {
      var summary = { sent: 0, flagged: 0, waiting: 0, stopped: null };
      return Promise.all([store.get('kv', 'session'), store.get('kv', 'needs_login'), store.all('queue')]).then(function (v) {
        var session = v[0];
        if (!session) { summary.stopped = 'relogin'; return summary; }
        if (v[1]) { summary.stopped = 'relogin'; return summary; }
        return mainPass(session, summary, v[2]).then(function () { return flushGps(session, summary); }).then(function () { return summary; });
      }).then(function (s) {
        return store.all('queue').then(function (q) {
          s.waiting = q.filter(function (x) { return x.state === 'waiting' && x.kind !== 'gps'; }).length;
          return s;
        });
      });
    }

    // Everything except the trail: events, photos, pins, in field-time order.
    function mainPass(session, summary, all) {
      return (all ? Promise.resolve(all) : store.all('queue')).then(function (v2) {
        var items = SJ.queueOrder(v2.filter(function (q) { return q.state === 'waiting' && q.kind !== 'gps'; }));
        var byId = {}; v2.forEach(function (q) { byId[q.id] = q; });

        function step(i) {
          if (i >= items.length || summary.stopped) return Promise.resolve();
          var item = items[i];
          return store.get('queue', item.id).then(function (cur) {
            if (!cur || cur.state !== 'waiting') return null; // already handled (photo done earlier) or changed
            if (inflight[cur.id]) return null; // a direct send owns it right now
            item = cur;
            if (item.kind === 'photo') {
              return uploadPhoto(item, session).then(function (r) {
                if (r.stop) { summary.stopped = r.stop; return null; }
                if (!r.ok) { if (!r.gone) summary.flagged++; return null; }
                // upload succeeded: patch the waiting event, then drop the photo item and blob
                var ev = null;
                Object.keys(byId).forEach(function (id) {
                  if (byId[id].payload && byId[id].payload.photo_ref === item.id) ev = byId[id];
                });
                var chain = Promise.resolve();
                if (ev) chain = store.get('queue', ev.id).then(function (e2) {
                  if (!e2) return;
                  e2.payload.photo = r.path; delete e2.payload.photo_ref; byId[e2.id] = e2;
                  return store.put('queue', e2.id, e2);
                });
                return chain.then(function () { return store.del('queue', item.id); })
                  .then(function () { return store.del('photos', item.id); });
              });
            }
            // event waiting on a photo: upload first (dependency), only then send
            var ref = item.payload && item.payload.photo_ref;
            var pre = Promise.resolve(true);
            if (ref) {
              pre = store.get('queue', ref).then(function (pi) {
                if (!pi) {
                  return store.get('queue', item.id).then(function (e3) {
                    if (!e3) return false; // dropped meanwhile
                    delete e3.payload.photo_ref; item = e3;
                    return store.put('queue', e3.id, e3).then(function () { return true; });
                  });
                }
                if (pi.state !== 'waiting') return false; // photo flagged: event stays waiting
                return uploadPhoto(pi, session).then(function (r) {
                  if (r.stop) { summary.stopped = r.stop; return false; }
                  if (!r.ok) { if (!r.gone) summary.flagged++; return false; }
                  return store.get('queue', item.id).then(function (e3) {
                    var keep = !!e3 && e3.state === 'waiting'; // re-read: never bring back an event that was dropped meanwhile
                    if (keep) { e3.payload.photo = r.path; delete e3.payload.photo_ref; item = e3; }
                    return (keep ? store.put('queue', e3.id, e3) : Promise.resolve()).then(function () { return store.del('queue', pi.id); })
                      .then(function () { return store.del('photos', pi.id); }).then(function () { return keep; });
                  });
                });
              });
            }
            return pre.then(function (ok) {
              if (!ok) return null;
              return sendItem(item, session).then(function (res) {
                var d = SJ.onServerResult(item, res);
                if (d === 'drop') { summary.sent++; return rememberSent(item, res).then(function () { return store.del('queue', item.id); }); }
                if (d === 'keep_flag') { summary.flagged++; return flag(item, res); }
                if (d === 'keep_relogin') { summary.stopped = 'relogin'; return markRelogin(); }
                summary.stopped = 'server'; // keep (e.g. not_enabled): stop, try again later
                return null;
              }, function (err) {
                if (err instanceof NetworkError) { summary.stopped = 'network'; return null; }
                throw err;
              });
            });
          }).then(function () { return step(i + 1); });
        }
        return step(0);
      });
    }

    function flush() {
      if (flushing) return flushing; // one flush at a time
      flushing = doFlush().then(function (s) { flushing = null; emit(); return s; },
        function (e) { flushing = null; throw e; });
      return flushing;
    }

    function ackBanner(id) {
      return store.get('kv', 'session').then(function (s) { return rpc('sj_banner_ack_v1', { p_session: s, p_banner_id: id }); });
    }

    function counts() {
      return store.all('queue').then(function (q) {
        return {
          waiting: q.filter(function (x) { return x.state === 'waiting' && x.kind !== 'photo' && x.kind !== 'gps'; }).length,
          flagged: q.filter(function (x) { return x.state === 'flag' && x.kind !== 'photo' && x.kind !== 'gps'; })
        };
      });
    }

    return {
      rpc: rpc, enqueueGps: enqueueGps, enqueuePin: enqueuePin, login: login, logout: logout, loadDay: loadDay, enqueue: enqueue, enqueuePhotoEvent: enqueuePhotoEvent,
      resubmit: resubmit, remove: remove, sendEvent: sendEvent, markSeen: markSeen, flush: flush, ackBanner: ackBanner, counts: counts,
      onChange: function (f) { listeners.push(f); }, store: store
    };
  }

  var api = { create: create, NetworkError: NetworkError, deviceLabel: deviceLabel,
    // browser: SJApi.boot() -> Promise<instance> on the real IndexedDB store
    boot: function () { return root.SJStore.open().then(function (store) { return create({ store: store }); }); } };
  root.SJApi = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
