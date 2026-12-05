/* Spawn Jobs - Done flow: parts, PIN, photo, Can't fix. Bottom sheet in the job-ticket style.
   Pure helpers (stepsFor, buildMaterials, compress, resultLine, ...) work in node for tests; the sheet needs a DOM.
   Server rules mirrored from docs/migrations/2026-12-06-sj-03-myday-events.sql (sj_job_event_v2):
   materials items fiber_m / connector / clamp / router / other (other needs a note), qty ^[0-9]+(\.[0-9]+)?$ and > 0,
   'cantfix' needs a note, vendo_pullout always needs a photo, a SAME-person repeat Done skips parts (R8).
   R14: the raw PIN is held in memory only; SJApi.sendEvent keeps it out of IndexedDB. */
(function (root) {
  'use strict';
  var SJ = root.SJ || (typeof require !== 'undefined' ? require('./sj-core.js') : null);

  var MAX_BYTES = 300000; // gateway limit for one photo
  var ITEM_LABEL = { fiber_m: 'Fiber', connector: 'Connector', clamp: 'Clamp', router: 'Router', other: 'Other' };

  // ---- pure helpers ----
  function canSkipPhoto(job) { return !!job && job.type !== 'vendo_pullout'; }

  // Steps of the Done sheet. A repeat Done (same person, after "line still down") has no parts step.
  function stepsFor(job, o) {
    var s = [];
    if (!(o && o.repeat)) s.push('materials');
    if (SJ.needsPhoto(job)) s.push('photo');
    s.push('confirm');
    return s;
  }

  // Text -> number the server accepts. '' = 0, comma read as a point, NaN when the server regex would refuse it.
  function parseQty(t) {
    var s = String(t == null ? '' : t).replace(',', '.');
    if (s === '') return 0;
    return /^[0-9]+(\.[0-9]+)?$/.test(s) ? Number(s) : NaN;
  }

  // st = { qty: {connector, clamp, router, other}, fiber: 'text', otherNote }. Returns [] (nothing entered),
  // null (fiber text is not a number) or the rows to send. The server rule is checked by SJ.materialsValid.
  function buildMaterials(st) {
    var rows = [], q = st.qty || {};
    var f = parseQty(st.fiber);
    if (isNaN(f)) return null;
    if (f > 0) rows.push({ item: 'fiber_m', qty: f });
    ['connector', 'clamp', 'router'].forEach(function (k) { if (q[k] > 0) rows.push({ item: k, qty: q[k] }); });
    if (q.other > 0) {
      var r = { item: 'other', qty: q.other };
      var note = String(st.otherNote || '').trim();
      if (note) r.note = note;
      rows.push(r);
    }
    return rows;
  }

  function buildCantFix(jobId, note, dk) {
    var n = String(note == null ? '' : note).trim();
    if (!n) return null;
    return { job_id: jobId, action: 'cantfix', dk: dk, note: n };
  }

  // Photo loop: encode(scale, quality) -> Promise<{size}>. Start at q 0.8 and step down with SJ.nextQuality until it
  // says stop (<= ~120 KB or quality floor). If it is still over the 300 KB gateway limit at the floor, shrink the picture.
  function compress(encode) {
    var q = 0.8, scale = 1;
    function go() {
      return encode(scale, q).then(function (r) {
        var nq = SJ.nextQuality(r.size, q);
        if (nq !== null) { q = nq; return go(); }
        if (r.size > MAX_BYTES && scale > 0.3) { scale = Math.round(scale * 0.8 * 100) / 100; return go(); }
        return r;
      });
    }
    return go();
  }

  // What the card says about the Done. flagged = refused queue items; res = {job|dispatch: {action,line,...}} saved on
  // this phone from the server's answer. Returns {text, tone} or null.
  function resultLine(job, res, flagged) {
    var dk = job && job.dispatched_at ? String(job.dispatched_at) : '';
    var fl = (flagged || []).filter(function (it) {
      var p = it.payload || {};
      return it.state === 'flag' && p.job_id === job.id && p.action === 'done' && String(p.dk || '') === dk;
    })[0];
    if (fl) {
      var t = fl.code === 'photo_required' ? 'Photo needed' : fl.code === 'not_yours' ? 'This job was moved' :
        (fl.reason || 'The office needs to look at this');
      return { text: t, tone: 'bad' };
    }
    var r = (res || {})[job.id + '|' + dk];
    var down = 'Done · line still down — office notified';
    if (r && r.action === 'done') {
      if (r.line === 'still_down') return { text: down, tone: 'warn' };
      if (r.line === 'confirmed') return { text: 'Done · line confirmed', tone: 'ok' };
      return { text: 'Done · waiting for line check', tone: 'warn' };
    }
    if (job.line_flag === 'line_still_down') return { text: down, tone: 'warn' };
    return null;
  }

  // Repeat Done (skip parts) only when this person's own accepted Done for this dispatch carried parts, the job is
  // still down, and no materials_required refusal exists for this dispatch. A prior "none" Done does not count.
  function isRepeat(job, res, flagged, stillDown) {
    var dk = job && job.dispatched_at ? String(job.dispatched_at) : '';
    var r = (res || {})[job.id + '|' + dk];
    if (!stillDown || !r || r.withMats !== true) return false;
    return !(flagged || []).some(function (it) {
      var p = it.payload || {};
      return it.state === 'flag' && it.code === 'materials_required' && p.job_id === job.id && p.action === 'done' && String(p.dk || '') === dk;
    });
  }

  // ---- PIN pad (same component for login and the Done sheet) ----
  function padHtml() {
    return '<div class="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<button data-pad="' + n + '">' + n + '</button>'; }).join('') +
      '<button class="fn" data-pad="x">Clear</button><button data-pad="0">0</button><button class="fn" data-pad="b" aria-label="Delete last digit">Delete</button></div>';
  }
  function dotsHtml(pin) {
    var d = '';
    for (var i = 0; i < 4 || i < pin.length; i++) d += '<i class="' + (i < pin.length ? 'on' : '') + '"></i>';
    return d;
  }
  function padApply(pin, key) {
    if (key === 'x') return '';
    if (key === 'b') return pin.slice(0, -1);
    return pin.length < 8 ? pin + key : pin;
  }

  // ---- photo: decode, resize, JPEG ----
  function loadBitmap(file) {
    if (root.createImageBitmap) return root.createImageBitmap(file);
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function photoFromFile(file) {
    return loadBitmap(file).then(function (bmp) {
      var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
      var t = SJ.photoTarget(w, h);
      var canvas = document.createElement('canvas');
      return compress(function (scale, q) {
        canvas.width = Math.max(1, Math.round(t.w * scale)); canvas.height = Math.max(1, Math.round(t.h * scale));
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
        return new Promise(function (resolve, reject) {
          canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', q);
        });
      }).then(function (b) { if (bmp.close) bmp.close(); return b; });
    });
  }

  // ---- sheet ----
  var st = null, el = null;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  var STEP_WORD = { materials: 'Parts', photo: 'Photo', confirm: 'Confirm' };

  function mount() {
    if (el) return;
    el = document.createElement('div');
    el.id = 'sheet';
    document.body.appendChild(el);
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && st && !st.busy) close(); });
  }
  function close() {
    if (st && st.previewUrl) URL.revokeObjectURL(st.previewUrl);
    if (st) st.pin = '';
    st = null;
    if (el) el.innerHTML = '';
    document.body.classList.remove('sheet-open');
  }

  function open(job, ctx) {
    mount();
    ctx = ctx || {};
    st = { mode: 'done', job: job, ctx: ctx, steps: stepsFor(job, { repeat: !!ctx.repeat }), i: 0, sub: 'list',
      qty: { connector: 0, clamp: 0, router: 0, other: 0 }, fiber: '', otherNote: '', none: false,
      pin: '', pinOk: false, blob: null, previewUrl: null, noPhoto: false, busy: false, err: '' };
    document.body.classList.add('sheet-open');
    draw();
  }
  function openCantFix(job, ctx) {
    mount();
    st = { mode: 'cantfix', job: job, ctx: ctx || {}, note: '', busy: false, err: '' };
    document.body.classList.add('sheet-open');
    draw();
  }

  function cur() { return st.steps[st.i]; }
  function mats() { return buildMaterials(st); }
  function matsOk() { var m = mats(); return !!m && SJ.materialsValid(m); }
  function title(j) { var r = j.record || {}; return r.name || j.customer || 'Job'; }

  function stepper(item) {
    return '<div class="opt"><span class="o-name">' + ITEM_LABEL[item] + '</span><span class="stp">' +
      '<button data-s="dec" data-item="' + item + '" aria-label="One less ' + ITEM_LABEL[item] + '">&minus;</button>' +
      '<output id="q-' + item + '">' + st.qty[item] + '</output>' +
      '<button data-s="inc" data-item="' + item + '" aria-label="One more ' + ITEM_LABEL[item] + '">+</button></span></div>';
  }

  function bodyMaterials() {
    if (st.sub === 'pin') {
      return '<h2 class="s-q">Type your PIN</h2><p class="s-p">This says you used no materials on this job.</p>' +
        '<div class="dots" id="pinv" aria-live="polite">' + dotsHtml(st.pin) + '</div>' +
        '<div class="err" role="alert">' + esc(st.err) + '</div>' + padHtml();
    }
    return '<h2 class="s-q">What did you use?</h2>' +
      stepper('connector') + stepper('clamp') + stepper('router') +
      '<div class="opt"><label class="o-name" for="fib">Fiber</label><span class="fib"><input class="field" id="fib" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(st.fiber) + '"><span>metres</span></span></div>' +
      stepper('other') +
      (st.qty.other > 0 ? '<div class="opt col"><label class="o-name" for="onote">What is the other item?</label><input class="field" id="onote" type="text" autocomplete="off" value="' + esc(st.otherNote) + '"></div>' : '') +
      '<div class="err" id="s-err" role="alert">' + esc(st.err) + '</div>' +
      '<button class="btn quiet block" data-s="none">No materials used</button>';
  }

  function bodyPhoto() {
    var pull = !canSkipPhoto(st.job);
    var h = '<h2 class="s-q">' + (pull ? 'Photo of the pulled-out vendo' : 'Photo of the finished work') + '</h2>';
    if (st.previewUrl) {
      h += '<img class="shot" alt="Your photo" src="' + st.previewUrl + '"><p class="s-p">Photo ready &middot; ' + Math.round(st.blob.size / 1000) + ' KB</p>';
    } else if (st.busy) {
      h += '<p class="s-p">Getting the photo ready&hellip;</p>';
    } else {
      h += '<p class="s-p">' + (pull ? 'The office needs this photo to close a pull-out.' : 'Take one clear photo of the work.') + '</p>';
    }
    h += '<input class="sr" id="shot" type="file" accept="image/*" capture="environment">' +
      '<label class="btn ' + (st.previewUrl ? 'outline' : 'primary') + ' block" for="shot">' + (st.previewUrl ? 'Retake photo' : 'Take photo') + '</label>';
    if (!pull && !st.previewUrl) h += '<button class="btn quiet block" style="margin-top:10px" data-s="nophoto">No camera? Send without photo</button>';
    h += '<div class="err" role="alert">' + esc(st.err) + '</div>';
    return h;
  }

  function bodyConfirm() {
    var rep = !!st.ctx.repeat;
    var m = rep ? [] : (mats() || []);
    var parts = rep ? 'Parts already recorded for this job' : st.none ? 'No materials used (PIN checked)' : m.map(function (x) {
      return (x.item === 'fiber_m' ? 'Fiber ' + x.qty + ' m' : ITEM_LABEL[x.item] + ' \u00d7 ' + x.qty) + (x.item === 'other' ? ' (' + esc(x.note) + ')' : '');
    }).join(', ');
    var photo = st.blob ? 'Attached (' + Math.round(st.blob.size / 1000) + ' KB)' : SJ.needsPhoto(st.job) ? 'Not sent — the office decides' : 'Not needed';
    return '<h2 class="s-q">Ready to finish?</h2><dl class="defs">' +
      '<div><dt>Job</dt><dd>' + esc(title(st.job)) + '</dd></div>' +
      '<div><dt>Parts</dt><dd>' + parts + '</dd></div>' +
      '<div><dt>Photo</dt><dd>' + esc(photo) + '</dd></div></dl>' +
      '<p class="s-p">' + (navigator.onLine === false ? 'No signal: it is saved on this phone and sends when you are back online.' : 'It is sent now. If there is no signal, it waits on this phone.') + '</p>' +
      '<div class="err" role="alert">' + esc(st.err) + '</div>';
  }

  function bodyCantFix() {
    return '<h2 class="s-q">What stopped you?</h2><p class="s-p">The job goes back to the office with your note.</p>' +
      '<textarea class="field ta" id="cfnote" rows="4" placeholder="For example: no power at the pole">' + esc(st.note) + '</textarea>' +
      '<div class="err" role="alert">' + esc(st.err) + '</div>';
  }

  function railHtml() {
    return '<ol class="srail" aria-label="Steps">' + st.steps.map(function (s, i) {
      return '<li class="' + (i < st.i ? 'done' : i === st.i ? 'now' : '') + '">' + STEP_WORD[s] + '</li>';
    }).join('') + '</ol>';
  }

  function footHtml() {
    if (st.mode === 'cantfix') {
      return '<button class="btn danger primary" data-s="cfsend"' + (String(st.note).trim() && !st.busy ? '' : ' disabled') + '>' + (st.busy ? 'Sending…' : 'Can’t fix — tell the office') + '</button>';
    }
    var s = cur(), back = st.i > 0 || st.sub === 'pin';
    var label, ok;
    if (s === 'materials' && st.sub === 'pin') { label = 'Check PIN'; ok = st.pin.length >= 4 && !st.busy; }
    else if (s === 'materials') { label = 'Next'; ok = matsOk(); }
    else if (s === 'photo') { label = 'Next'; ok = (!!st.blob || st.noPhoto) && !st.busy; }
    else { label = st.busy ? 'Sending…' : 'Mark job done'; ok = !st.busy; }
    return (back ? '<button class="btn outline" data-s="back"' + (st.busy ? ' disabled' : '') + '>Back</button>' : '') +
      '<button class="btn primary" data-s="next"' + (ok ? '' : ' disabled') + '>' + label + '</button>';
  }

  function draw() {
    if (!st) return;
    var body = st.mode === 'cantfix' ? bodyCantFix() : cur() === 'materials' ? bodyMaterials() : cur() === 'photo' ? bodyPhoto() : bodyConfirm();
    el.innerHTML = '<div class="scrim" data-s="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="' + (st.mode === 'cantfix' ? 'Can’t fix' : 'Finish job') + '">' +
      '<div class="grab" aria-hidden="true"></div>' +
      '<div class="s-hd"><b class="s-title">' + esc(title(st.job)) + '</b><button class="s-x" data-s="close">Cancel</button></div>' +
      (st.mode === 'done' ? railHtml() : '') +
      (st.mode === 'done' && st.ctx.repeat && st.i === 0 ? '<p class="s-note">Parts already recorded for this job.</p>' : '') +
      '<div class="s-body" id="s-body">' + '</div><div class="s-foot" id="s-foot">' + footHtml() + '</div></div>';
    $('s-body').innerHTML = body;
  }
  function drawFoot() { var f = $('s-foot'); if (f) f.innerHTML = footHtml(); }

  function go(delta) { st.i = Math.max(0, Math.min(st.steps.length - 1, st.i + delta)); st.err = ''; draw(); }

  function checkPin() {
    st.busy = true; drawFoot();
    return st.ctx.api.store.get('kv', 'pin_check').then(function (pc) {
      if (!pc || !pc.salt || !pc.hash) return false;
      return SJ.pinHashMatches(pc.salt, st.pin, pc.hash);
    }).then(function (ok) {
      st.busy = false;
      if (!st) return;
      if (ok) { st.none = true; st.pinOk = true; st.sub = 'list'; go(1); return; }
      st.pin = ''; st.err = 'That PIN is not right. Try again.'; draw();
    }, function () { st.busy = false; st.pin = ''; st.err = 'Could not check the PIN. Try again.'; draw(); });
  }

  function finish() {
    var gate = SJ.doneGate(st.job, { materials: st.none ? [] : (mats() || []), noMaterials: st.none, pinOk: st.pinOk,
      photo: !!st.blob, noPhoto: st.noPhoto, repeat: !!st.ctx.repeat });
    if (!gate.ok) {
      st.err = gate.need === 'photo' ? 'A photo is needed.' : 'Add your parts, or choose No materials used.';
      st.i = st.steps.indexOf(gate.need === 'photo' ? 'photo' : 'materials'); draw(); return;
    }
    st.busy = true; st.err = ''; drawFoot();
    var s = st;
    function send(fix) {
      var pl = { job_id: s.job.id, action: 'done', dk: s.ctx.dk };
      if (!s.ctx.repeat && !s.none) pl.materials = mats();
      if (fix) { pl.lat = fix.lat; pl.lng = fix.lng; pl.accuracy = fix.accuracy; }
      var usePin = s.none && !s.ctx.repeat && s.pin ? s.pin : null;
      s.ctx.api.sendEvent(pl, { pin: usePin, blob: s.blob, online: navigator.onLine !== false }).then(function (out) {
        var cb = s.ctx.onSent;
        if (st === s) close();
        if (cb) cb(out);
      }, function () {
        s.busy = false; s.err = 'Could not save this on the phone. Try again.';
        if (st === s) draw();
      });
    }
    if (s.ctx.withFix) s.ctx.withFix(send); else send(null);
  }

  function sendCantFix() {
    var pl = buildCantFix(st.job.id, st.note, st.ctx.dk);
    if (!pl) return;
    if (!confirm('Tell the office you cannot fix this job? It goes back to them.')) return;
    st.busy = true; drawFoot();
    var s = st;
    function send(fix) {
      if (fix) { pl.lat = fix.lat; pl.lng = fix.lng; pl.accuracy = fix.accuracy; }
      s.ctx.api.sendEvent(pl, {}).then(function (out) {
        var cb = s.ctx.onSent;
        if (st === s) close();
        if (cb) cb(out);
      }, function () { s.busy = false; s.err = 'Could not save this on the phone. Try again.'; if (st === s) draw(); });
    }
    if (s.ctx.withFix) s.ctx.withFix(send); else send(null);
  }

  function onClick(e) {
    var t = e.target.closest('[data-s],[data-pad]');
    if (!t || !st || t.disabled) return;
    if (t.dataset.pad) { st.pin = padApply(st.pin, t.dataset.pad); st.err = ''; draw(); return; }
    var a = t.dataset.s;
    if (st.busy && a !== 'close') return;
    if (a === 'close') { if (!st.busy) close(); return; }
    if (a === 'inc' || a === 'dec') {
      var k = t.dataset.item;
      st.qty[k] = Math.max(0, Math.min(999, st.qty[k] + (a === 'inc' ? 1 : -1)));
      if (k === 'other') { draw(); } else { var o = $('q-' + k); if (o) o.textContent = st.qty[k]; drawFoot(); }
      return;
    }
    if (a === 'none') { st.sub = 'pin'; st.pin = ''; st.err = ''; draw(); return; }
    if (a === 'nophoto') {
      if (!canSkipPhoto(st.job)) return;
      if (!confirm('Send without a photo? The office may ask you for one.')) return;
      st.noPhoto = true; go(1); return;
    }
    if (a === 'back') {
      if (st.sub === 'pin') { st.sub = 'list'; st.pin = ''; st.err = ''; draw(); return; }
      go(-1); return;
    }
    if (a === 'cfsend') { sendCantFix(); return; }
    if (a === 'next') {
      var s = cur();
      if (s === 'materials' && st.sub === 'pin') { checkPin(); return; }
      if (s === 'materials') { if (matsOk()) { st.none = false; st.pinOk = false; st.pin = ''; go(1); } return; }
      if (s === 'photo') { if (st.blob || st.noPhoto) go(1); return; }
      finish();
    }
  }
  function onInput(e) {
    if (!st) return;
    if (e.target.id === 'fib') { st.fiber = e.target.value; drawFoot(); }
    else if (e.target.id === 'onote') { st.otherNote = e.target.value; drawFoot(); }
    else if (e.target.id === 'cfnote') { st.note = e.target.value; drawFoot(); }
  }
  function onChange(e) {
    if (!st || e.target.id !== 'shot' || !e.target.files || !e.target.files[0]) return;
    var s = st, file = e.target.files[0];
    s.busy = true; s.err = ''; s.noPhoto = false; draw();
    photoFromFile(file).then(function (blob) {
      if (st !== s) return;
      if (s.previewUrl) URL.revokeObjectURL(s.previewUrl);
      s.blob = blob; s.previewUrl = URL.createObjectURL(blob); s.busy = false; draw();
    }, function () {
      if (st !== s) return;
      s.busy = false; s.err = 'That photo could not be read. Try again.'; draw();
    });
  }

  var api = {
    open: open, openCantFix: openCantFix, close: close,
    stepsFor: stepsFor, parseQty: parseQty, buildMaterials: buildMaterials, buildCantFix: buildCantFix,
    compress: compress, isRepeat: isRepeat, resultLine: resultLine, canSkipPhoto: canSkipPhoto,
    padHtml: padHtml, dotsHtml: dotsHtml, padApply: padApply
  };
  root.SJDone = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
