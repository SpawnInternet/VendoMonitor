/* Spawn Jobs - GPS trail, precise pin, job alerts (web push registration).
   Server contracts (brain repo docs/migrations): sj-06 sj_gps_push_v2 / sj_pin_location_v1, sj-07 sj_push_config_v1 /
   sj_push_subscribe_v1. The queue (sj-api.js) owns storage and sending; this file decides WHEN to listen.
   Everything here is injectable (geolocation, clock, Notification, navigator) so the tests run without a phone. */
(function (root) {
  'use strict';
  var SJ = root.SJ || (typeof require !== 'undefined' ? require('./sj-core.js') : null);

  // ---------------------------------------------------------------- GPS trail + pin
  // o: { api, geo, now, jobs: () => today's jobs, visible: () => bool, onState(state), pinMs }
  // state(): 'on' (watching) | 'off' (not watching) | 'blocked' (permission denied)
  function create(o) {
    var api = o.api;
    var geo = o.geo || (root.navigator && root.navigator.geolocation) || null;
    var now = o.now || function () { return new Date(); };
    var jobs = o.jobs || function () { return []; };
    var visible = o.visible || function () { return !(root.document && root.document.hidden); };
    var pinMs = o.pinMs || 60000;
    var st = 'off', watchId = null, prev = null, timer = null;

    function setState(s) { if (s !== st) { st = s; if (o.onState) { try { o.onState(s); } catch (e) { /* ignore */ } } } }
    function inProgress() { return (jobs() || []).filter(function (j) { return j && j.status === 'in_progress'; }); }
    function dutyNow() { return SJ.inDuty(now(), inProgress().length > 0); }

    function onPosition(pos) {
      if (!dutyNow()) return; // the clock may have moved out of duty since the watch started
      var c = pos && pos.coords; if (!c) return;
      var ms = typeof pos.timestamp === 'number' ? pos.timestamp : now().getTime();
      var p = { t: new Date(ms).toISOString(), lat: c.latitude, lng: c.longitude, acc: c.accuracy };
      if (!SJ.keepPoint(prev, p)) return;
      prev = p;
      var open = inProgress();
      p = { t: p.t, lat: p.lat, lng: p.lng, acc: p.acc, job: open.length === 1 ? open[0].id : null };
      api.enqueueGps(p).catch(function () { /* storage full or closed: telemetry only */ });
    }
    function onError(err) {
      if (err && err.code === 1) { stopWatch(); setState('blocked'); } // PERMISSION_DENIED: stay quiet, show the how-to
    }
    function stopWatch() {
      if (watchId !== null && geo) { try { geo.clearWatch(watchId); } catch (e) { /* ignore */ } }
      watchId = null;
    }

    // Re-checked every minute and when the page is shown/hidden: battery matters.
    function evaluate() {
      if (!geo || st === 'blocked') return st;
      var want = !!visible() && dutyNow();
      if (want && watchId === null) {
        watchId = geo.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
        setState('on');
      } else if (!want && watchId !== null) {
        stopWatch(); prev = null; setState('off');
      }
      return st;
    }
    function start() {
      evaluate();
      if (!timer && root.setInterval && !o.noTimer) { timer = root.setInterval(evaluate, 60000); if (timer && timer.unref) timer.unref(); }
      return st;
    }
    function stop() {
      stopWatch(); prev = null;
      if (timer && root.clearInterval) { root.clearInterval(timer); timer = null; }
      if (st !== 'blocked') setState('off');
    }

    // One-shot permission request (user tapped "Allow location"): works even outside duty hours.
    function askPermission() {
      return new Promise(function (resolve) {
        if (!geo) return resolve('unsupported');
        geo.getCurrentPosition(function () { if (st === 'blocked') st = 'off'; resolve('granted'); },
          function (e) { if (e && e.code === 1) { setState('blocked'); resolve('denied'); } else resolve('unknown'); },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
      });
    }

    // Collect readings for up to pinMs (stop early at n >= 5 and acc <= 8), then queue ONE pin item.
    // Too rough (SJ.preciseFix null) queues nothing. Resolves {ok, n, acc} | {ok:false, reason}.
    function pin(job, opts) {
      opts = opts || {};
      return new Promise(function (resolve) {
        if (!geo) return resolve({ ok: false, reason: 'unsupported' });
        var samples = [], id = null, tm = null, finished = false;
        function finish(extra) {
          if (finished) return; finished = true;
          if (tm) clearTimeout(tm);
          if (id !== null) { try { geo.clearWatch(id); } catch (e) { /* ignore */ } }
          if (extra) return resolve(extra);
          var fix = SJ.preciseFix(samples);
          if (!fix) return resolve({ ok: false, reason: 'too_rough', samples: samples.length });
          api.enqueuePin(job.id, job.dispatched_at ? String(job.dispatched_at) : '', fix).then(function () {
            resolve({ ok: true, n: fix.n, acc: fix.acc });
          }, function () { resolve({ ok: false, reason: 'storage' }); });
        }
        function progress() {
          var fix = SJ.preciseFix(samples);
          if (opts.onProgress) { try { opts.onProgress({ readings: samples.length, n: fix ? fix.n : 0, acc: fix ? fix.acc : null }); } catch (e) { /* ignore */ } }
          return fix;
        }
        id = geo.watchPosition(function (pos) {
          var c = pos && pos.coords; if (!c || finished) return;
          samples.push({ lat: c.latitude, lng: c.longitude, acc: c.accuracy });
          var fix = progress();
          if (fix && fix.n >= 5 && fix.acc <= 8) finish();
        }, function (err) {
          // code 2 / 3 (no fix yet, timeout) are normal while the chip warms up: keep listening until pinMs
          if (err && err.code === 1) finish({ ok: false, reason: 'denied' });
        }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
        tm = setTimeout(function () { finish(); }, pinMs);
        if (opts.cancelRef) opts.cancelRef.cancel = function () { finish({ ok: false, reason: 'cancelled' }); };
      });
    }

    // The browser's permission answer is known without asking: denied -> blocked; granted again -> allowed to watch.
    function block() { stopWatch(); prev = null; setState('blocked'); }
    function unblock() { if (st === 'blocked') st = 'off'; }

    return { block: block, unblock: unblock, start: start, stop: stop, evaluate: evaluate, state: function () { return st; }, pin: pin, askPermission: askPermission };
  }

  // ---------------------------------------------------------------- job alerts (web push)
  function urlB64ToBytes(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  // o: { api, nav, Notification, hasPush }  status(): 'unsupported' | 'denied' | 'default' | 'granted'
  function createPush(o) {
    var api = o.api;
    var nav = o.nav || root.navigator || {};
    var N = 'Notification' in o ? o.Notification : root.Notification;
    var has = 'hasPush' in o ? o.hasPush : !!(nav.serviceWorker && root.PushManager);

    function status() {
      if (!has || !N || !nav.serviceWorker) return 'unsupported';
      return N.permission;
    }
    function ua() { return String(nav.userAgent || 'unknown').replace(/\s+/g, ' ').slice(0, 80); }

    // register({ask}): without ask it never shows a permission prompt (page load / after login). With ask (a tap) it may.
    function register(opts) {
      var ask = !!(opts && opts.ask);
      var s = status();
      if (s === 'unsupported') return Promise.resolve({ ok: false, reason: 'unsupported' });
      if (s === 'denied') return Promise.resolve({ ok: false, reason: 'denied' });
      var perm = s === 'granted' ? Promise.resolve('granted') : ask ? Promise.resolve(N.requestPermission()) : Promise.resolve('default');
      return perm.then(function (p) {
        if (p === 'denied') return { ok: false, reason: 'denied' };
        if (p !== 'granted') return { ok: false, reason: 'needs_permission' };
        return api.rpc('sj_push_config_v1', {}).then(function (cfg) {
          var key = cfg && cfg.key;
          if (!key) return { ok: false, reason: 'not_configured' };
          return api.store.get('kv', 'session').then(function (session) {
            if (!session) return { ok: false, reason: 'not_logged_in' };
            return nav.serviceWorker.ready.then(function (reg) {
              var optsSub = { userVisibleOnly: true, applicationServerKey: urlB64ToBytes(key) };
              return reg.pushManager.subscribe(optsSub).catch(function (e) {
                // a subscription made with another key blocks subscribe(): drop it and subscribe again
                if (e && e.name === 'InvalidStateError') {
                  return reg.pushManager.getSubscription().then(function (old) { return old ? old.unsubscribe() : null; })
                    .then(function () { return reg.pushManager.subscribe(optsSub); });
                }
                throw e;
              });
            }).then(function (sub) {
              var j = sub.toJSON ? sub.toJSON() : sub;
              var keys = j.keys || {};
              return api.rpc('sj_push_subscribe_v1', {
                p_session: session, p_endpoint: j.endpoint, p_keys: { p256dh: keys.p256dh, auth: keys.auth }, p_ua: ua()
              }).then(function (r) { return r && r.ok === true ? { ok: true } : { ok: false, reason: (r && r.error) || 'refused' }; });
            });
          });
        });
      }).catch(function (e) {
        if (e && e.name === 'NetworkError') return { ok: false, reason: 'network' };
        return { ok: false, reason: 'error', message: String(e && e.message || e) };
      });
    }
    return { status: status, register: register };
  }

  var api = { SJGps: { create: create }, SJPush: { create: createPush }, urlB64ToBytes: urlB64ToBytes };
  root.SJGps = api.SJGps; root.SJPush = api.SJPush;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
