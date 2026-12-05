/* Spawn Jobs - core logic. Pure functions, no DOM, no network.
   Mirrors server rules in docs/migrations (brain repo):
   sj-03-myday-events.sql (sj_job_event_v2) and sj-06-gps-pin-banner-board.sql (sj_gps_push_v2),
   sj-01-people-sessions.sql (sj_login_v1 pin_check). */
(function (root) {
  'use strict';

  var MANILA_MS = 8 * 3600 * 1000; // Asia/Manila is fixed UTC+8, no DST

  function toMs(t) {
    if (t instanceof Date) return t.getTime();
    if (typeof t === 'number') return t;
    var n = Date.parse(t);
    return isNaN(n) ? NaN : n;
  }

  // Server: sj-06 sj_gps_push_v2 header (lines 23-25) - Mon-Sat, 09:00 inclusive to 18:00 exclusive, Manila clock.
  // R11: points are also accepted any time while the person has an in-progress job.
  function inDuty(date, hasOpenJob) {
    if (hasOpenJob) return true;
    var m = new Date(toMs(date) + MANILA_MS);
    var dow = m.getUTCDay();
    if (dow === 0) return false;
    var mins = m.getUTCHours() * 60 + m.getUTCMinutes();
    return mins >= 9 * 60 && mins < 18 * 60;
  }

  function haversineM(a, b) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Mirrors the server filter (sj-06 lines 23-24): lat 4..22, lng 116..128, acc present and 0..30.
  function keepPoint(prev, p) {
    if (!p || typeof p.acc !== 'number' || !(p.acc >= 0) || p.acc > 30) return false;
    if (!(p.lat >= 4 && p.lat <= 22 && p.lng >= 116 && p.lng <= 128)) return false;
    if (!prev) return true;
    if (haversineM(prev, p) >= 20) return true;
    return toMs(p.t) - toMs(prev.t) >= 120000;
  }

  // Accuracy-weighted mean of samples with acc <= 15 (weight 1/acc^2). Needs >= 3.
  // R15: position = accuracy-weighted mean; returned acc = MEDIAN accuracy of the accepted samples (honest: averaging does not
  // make a 15 m phone reading a 7 m one). Always <= 15.
  // Server pin location (sj-06 line 279) rejects acc > 15 or missing.
  function preciseFix(samples) {
    var good = (samples || []).filter(function (s) {
      return s && typeof s.acc === 'number' && s.acc >= 0 && s.acc <= 15;
    });
    if (good.length < 3) return null;
    var sw = 0, la = 0, ln = 0;
    good.forEach(function (s) {
      var w = 1 / Math.pow(Math.max(s.acc, 0.5), 2); // clamp so acc 0 cannot take infinite weight
      sw += w; la += w * s.lat; ln += w * s.lng;
    });
    var accs = good.map(function (s) { return s.acc; }).sort(function (a, b) { return a - b; });
    var mid = accs.length >> 1;
    var med = accs.length % 2 ? accs[mid] : (accs[mid - 1] + accs[mid]) / 2;
    return { lat: la / sw, lng: ln / sw, acc: med, n: good.length };
  }

  // ---- Done gate. Mirrors sj_job_event_v2 'done' branch (sj-03 lines 332-378) ----
  var ITEMS = ['fiber_m', 'connector', 'clamp', 'router', 'other'];

  // sj-03 lines 241-257: array of {item in list, qty > 0 numeric, 'other' needs a note}.
  function materialsValid(mats) {
    if (!Array.isArray(mats) || mats.length === 0) return false;
    return mats.every(function (m) {
      if (!m || typeof m !== 'object') return false;
      if (ITEMS.indexOf(m.item) < 0) return false;
      if (!/^[0-9]+(\.[0-9]+)?$/.test(String(m.qty)) || Number(m.qty) <= 0) return false;
      if (m.item === 'other' && !(typeof m.note === 'string' && m.note.trim())) return false;
      return true;
    });
  }

  // sj-03 lines 354-376: vendo_pullout ALWAYS needs a photo (354-355). Any other type needs a photo when the job has no
  // vendo/subscriber record or the type does not end in 'repair' (371), unless the server's line check says 'confirmed'
  // (365). The phone cannot know the line check, so it asks for a photo whenever the server could demand one.
  function needsPhoto(job) {
    var type = (job && job.type) || '';
    if (type === 'vendo_pullout') return true;
    var hasRecord = !!(job && job.record);
    return !hasRecord || !/repair$/.test(type);
  }

  // sj-03 lines 337-350: materials, or "none" confirmed by PIN. Then proof (photo).
  // draft.repeat: this person's own repeat Done after "line still down" - the server skips the materials rule (R8).
  // draft.noPhoto: the lineman confirmed "send without photo" - the server decides (it waives the photo when the
  // line check confirms). Never for vendo_pullout: the server always needs that photo (sj-03 lines 354-355).
  function doneGate(job, draft) {
    draft = draft || {};
    var matsOk = !!draft.repeat || materialsValid(draft.materials) || (!!draft.noMaterials && !!draft.pinOk);
    if (!matsOk) return { ok: false, need: 'materials' };
    var skipPhoto = !!draft.noPhoto && !(job && job.type === 'vendo_pullout');
    if (needsPhoto(job) && !draft.photo && !skipPhoto) return { ok: false, need: 'photo' };
    return { ok: true, need: null };
  }

  // sj_login_v1 pin_check (sj-01 line 111): hash = hex(sha256(salt || pin)), UTF-8.
  function pinHashMatches(salt, pin, hash) {
    var data = new TextEncoder().encode(String(salt) + String(pin));
    return globalThis.crypto.subtle.digest('SHA-256', data).then(function (buf) {
      var hex = Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
      return hex === String(hash).toLowerCase();
    });
  }

  function photoTarget(w, h) {
    var s = Math.min(1, 1280 / Math.max(w, h));
    return { w: Math.round(w * s), h: Math.round(h * s) };
  }

  function nextQuality(bytes, q) {
    if (bytes <= 120000 || q <= 0.4) return null;
    return Math.round((q - 0.1) * 100) / 100;
  }

  // urgent first, then down_hours desc (null last), then created_at asc. Stable, does not mutate.
  function sortJobs(jobs) {
    return jobs.map(function (j, i) { return { j: j, i: i }; }).sort(function (a, b) {
      var ua = a.j.priority === 'urgent' ? 1 : 0, ub = b.j.priority === 'urgent' ? 1 : 0;
      if (ua !== ub) return ub - ua;
      var da = a.j.down_hours, db = b.j.down_hours;
      var na = typeof da !== 'number', nb = typeof db !== 'number';
      if (na !== nb) return na ? 1 : -1;
      if (!na && da !== db) return db - da;
      var ca = toMs(a.j.created_at), cb = toMs(b.j.created_at);
      if (!isNaN(ca) && !isNaN(cb) && ca !== cb) return ca - cb;
      return a.i - b.i;
    }).map(function (x) { return x.j; });
  }

  function queueOrder(items) {
    return items.map(function (it, i) { return { it: it, i: i }; }).sort(function (a, b) {
      var ta = toMs(a.it.at), tb = toMs(b.it.at);
      if (!isNaN(ta) && !isNaN(tb) && ta !== tb) return ta - tb;
      return a.i - b.i;
    }).map(function (x) { return x.it; });
  }

  // ---- Server answers of sj_job_event_v2 (sj-03 lines 224, 231, 234, 430) ----
  var REASONS = {
    not_yours: 'This job was moved',
    bad_status: 'This job is no longer open for updates',
    bad_action: 'The app sent an unknown action',
    bad_materials: 'The materials list was not accepted',
    client_id_required: 'The update had no ID',
    no_such_job: 'This job no longer exists',
    note_required: "A note is needed for Can't fix",
    photo_required: 'A photo is needed to finish this job',
    materials_required: 'Materials (or none with PIN) are needed',
    // sj_pin_location_v1 (sj-06): refusals the lineman should hear about
    not_your_job: 'This is not your job any more',
    no_record: 'This job has no vendo or subscriber record to pin',
    too_rough: 'Location was too rough - try again in open sky'
  };

  function failCode(res) { return res.error || res.result || null; }

  // Reason text for a result that needs the office's attention; null otherwise.
  function flagReason(res) {
    if (!res || res.networkError) return null;
    var code = failCode(res);
    if (!code) return null;
    if (res.ok === true && !res.error && code !== 'too_rough') return null;
    if (REASONS[code]) return REASONS[code];
    if (code === 'session_revoked' || code === 'bad_session' || code === 'not_enabled') return null;
    return 'Server said: ' + code;
  }

  // sj_pin_location_v1 (sj-06): filled / suggested are done; too_rough is decided on the phone first, so a server
  // too_rough is flagged; not_your_job / no_record / bad_input are flagged with plain reasons.
  function onPinResult(res) {
    if (!res || res.networkError) return 'keep';
    if (res.error === 'session_revoked' || res.error === 'bad_session') return 'keep_relogin';
    if (res.error === 'not_enabled') return 'keep';
    if (res.error) return 'keep_flag';
    if (res.result === 'filled' || res.result === 'suggested') return 'drop';
    return 'keep_flag';
  }

  function onServerResult(item, res) {
    if (item && item.kind === 'pin') return onPinResult(res);
    if (!res || res.networkError) return 'keep';
    if (res.error === 'session_revoked' || res.error === 'bad_session') return 'keep_relogin';
    if (res.error === 'not_enabled') return 'keep';
    if (res.error) return 'keep_flag';
    if (res.result === 'ok' || res.result === 'already_done') return 'drop';
    if (res.replay && (res.ok === true || !res.result)) return 'drop';
    // anything else (not_yours, bad_*, unknown): never drop field work silently
    return 'keep_flag';
  }

  // ---- Job card step rail (UI helper): 0 Sent, 1 Seen, 2 On the way, 3 Arrived, 4 Done ----
  // local = { seen: bool, did: ['onway','arrived',...] } from this phone; the server's arrived_at / status also count.
  function jobStage(job, local) {
    job = job || {}; local = local || {};
    var did = local.did || [];
    if (job.status === 'resolved' || job.status === 'completed' || job.status === 'done' || did.indexOf('done') >= 0) return 4;
    if (job.arrived_at || did.indexOf('arrived') >= 0) return 3;
    if (did.indexOf('onway') >= 0) return 2;
    return local.seen ? 1 : 0;
  }
  function nextStep(stage) { return stage <= 1 ? 'onway' : stage === 2 ? 'arrived' : stage === 3 ? 'done' : null; }

  var api = {
    jobStage: jobStage, nextStep: nextStep,
    inDuty: inDuty, keepPoint: keepPoint, preciseFix: preciseFix, haversineM: haversineM,
    needsPhoto: needsPhoto, materialsValid: materialsValid, doneGate: doneGate,
    pinHashMatches: pinHashMatches, failCode: failCode, photoTarget: photoTarget, nextQuality: nextQuality,
    sortJobs: sortJobs, queueOrder: queueOrder, onServerResult: onServerResult, onPinResult: onPinResult, flagReason: flagReason
  };
  root.SJ = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
