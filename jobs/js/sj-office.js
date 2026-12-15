/* Spawn Jobs - office command center (Steph). Desktop page, always online, no service worker.
   Talks to the admin gateway with the Vendo Monitor login token (read from localStorage, never shown or logged).
   Pure helpers are exported at the bottom of the helper block so tests can import them. */
(function (root) {
  'use strict';
  var SB_URL = 'https://cviraqfhphhsonjmrtvu.supabase.co';
  var GW_URL = SB_URL + '/functions/v1/spawn-gw-admin';
  var AUTH_KEY = 'spawn_admin_auth';
  var AUTH_TTL = 24 * 60 * 60 * 1000;
  var OFFICE_BY = 'Steph'; // the command center is Steph's; the server checks she is an active office person
  var TZ = 'Asia/Manila';
  // sj-09 (Wendell 2026-12-09): these job types go to field personnel only, one person at a time, like key jobs.
  var FIELD_ONLY_TYPES = ['harvest_request', 'coin_exchange', 'cash_pickup'];
  var TYPE_LABELS = {
    harvest_request: 'Pa-harvest', coin_exchange: 'Coin exchange', cash_pickup: 'Cash pickup', vendo_transfer: 'Transfer',
    relocation: 'Relocation', vendo_pullout: 'Pull-out', vendo_installation: 'Install (taod)', subscriber_installation: 'Install (taod)'
  };

  // ---------- pure helpers ----------
  function fieldOnly(job) { return !!job && (!!job.needs_key || FIELD_ONLY_TYPES.indexOf(job.type) >= 0); }
  function typeLabel(t) { return TYPE_LABELS[t] || null; }
  function pickable(job, people) {
    var key = fieldOnly(job);
    return (people || []).filter(function (p) { return !key || p.role === 'field'; });
  }
  function deliveryTicks(d) {
    d = d || {};
    return d.seen_at ? 'seen' : d.received_at ? 'received' : 'sent';
  }
  function ageLabel(at, now) {
    if (!at) return '';
    var t = new Date(at).getTime(), n = (now ? new Date(now) : new Date()).getTime();
    if (isNaN(t)) return '';
    var s = Math.max(0, Math.floor((n - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' d ago';
  }
  var ERRORS = {
    not_enabled: 'Spawn Jobs v3 is switched off (sj_v3)',
    forbidden: 'Steph is not set up as an office person',
    job_not_found: 'That job was not found',
    bad_status: 'This job moved on — refreshing',
    unknown_person: 'That person is not known',
    key_job_needs_field: 'Key jobs go to field personnel only',
    no_people: 'Pick at least one person',
    self_pair: 'A person cannot be paired with themselves',
    person_twice: 'A person is in two pairs',
    bad_input: 'Something in the form is not valid',
    owner_only: 'That is not the owner PIN',
    pin_must_be_4_to_6_digits: 'PIN must be 4 to 6 digits',
    person_not_found: 'This person has no staff record — PIN cannot be set here',
    bad_pin: 'Wrong owner PIN',
    too_many_attempts: 'Too many tries — wait 10 minutes',
    locked: 'Too many tries — wait 10 minutes',
    // sj-09
    chats_off: 'The chats lane is switched off (sj_cc_chats)',
    addjob_off: 'Add job order is switched off (sj_cc_addjob)',
    bad_type: 'That job type is not known',
    not_found: 'That record was not found',
    not_office_link: 'That link was made by the bot — only links made here can be undone here',
    duplicate: 'This one already has an open job',
    // sj-11
    people_off: 'The People board is switched off (sj_cc_people)',
    bad_name: 'Name: 2 to 40 letters, digits, spaces, dots or dashes',
    bad_role: 'That role is not known',
    already_on_roster: 'That name is already on the roster',
    inactive_on_roster: 'That name is on the roster but inactive — reactivate it instead',
    owner_row: 'The owner row cannot be changed here',
    self: 'You cannot deactivate yourself',
    office_pin_elsewhere: 'Office people get their PIN from the finance tool, not here'
  };
  function errorText(code, name) {
    if (code === 'not_on_roster') return (name || 'This person') + ' is not on the Spawn Jobs roster';
    return ERRORS[code] || ('Could not do that (' + code + ')');
  }
  // Error code from a gateway answer: RPC jsonb error, or a raised code that arrives as HTTP 400 {message}.
  function rpcError(status, j) { return (j && (j.error || j.message)) || ('http_' + status); }
  // In-flight guard: a second identical action while the first is still running is ignored (double-click).
  function makeGuard() {
    var busy = {};
    return {
      run: function (key, fn) {
        if (busy[key]) return Promise.resolve(null);
        busy[key] = true;
        var done = function () { delete busy[key]; };
        var p; try { p = Promise.resolve(fn()); } catch (e) { done(); return Promise.reject(e); }
        return p.then(function (v) { done(); return v; }, function (e) { done(); throw e; });
      },
      busy: function (key) { return !!busy[key]; }
    };
  }
  function readAuth(storage, now) {
    try {
      var s = JSON.parse(storage.getItem(AUTH_KEY) || 'null');
      if (s && s.ok && s.token && (now - s.ts) < AUTH_TTL) return s;
    } catch (e) { /* fall through */ }
    return null;
  }
  function outByPerson(jobs) {
    var g = {};
    (jobs || []).forEach(function (j) {
      if (j.status !== 'dispatched' && j.status !== 'in_progress') return;
      (j.crew || []).forEach(function (n) { (g[n] = g[n] || []).push(j); });
    });
    return g;
  }
  function partnerOffers(pickedNames, allPeople, pool) {
    var out = [], seen = {};
    (pickedNames || []).forEach(function (n) {
      var me = (allPeople || []).filter(function (p) { return p.name === n; })[0];
      var pn = me && me.partner;
      if (!pn || pickedNames.indexOf(pn) >= 0 || seen[pn]) return;
      var cand = (pool || []).filter(function (p) { return p.name === pn; })[0];
      if (cand) { seen[pn] = 1; out.push(cand); }
    });
    return out;
  }
  // sj_office_set_pairs_v1 reads e->>'person' / e->>'partner' (brain sj-02).
  function buildPairs(rows) {
    return (rows || []).filter(function (r) { return r[0] && r[1]; }).map(function (r) { return { person: r[0], partner: r[1] }; });
  }
  // job_orders.line_flag values written by the server: 'line_still_down' (sj-03 Done / sj-04 recheck), 'line_back' (sj-04 / sj-05).
  function lineFlagView(flag) {
    if (flag === 'line_back') return { cls: 'flag back', text: 'Line is back' };
    if (flag === 'line_still_down') return { cls: 'flag down', text: 'Line still down' };
    return null;
  }
  // "h:mm AM/PM" in Manila time ('' when missing or invalid).
  function clockTime(at) {
    if (!at) return '';
    var d = new Date(at);
    if (isNaN(d.getTime())) return '';
    try { return new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(d); }
    catch (e) { return ''; }
  }
  // Spec 6.5/6.8: "No materials — confirmed by X 2:14 PM (offline)". null when nobody claimed "none".
  function noMaterialsText(j) {
    if (!j || !j.no_materials_by) return null;
    var t = clockTime(j.no_materials_at);
    return 'No materials — confirmed by ' + j.no_materials_by + (t ? ' ' + t : '') + (j.no_materials_offline === true ? ' (offline)' : '');
  }
  function pairsFromPeople(people) {
    var seen = {}, rows = [];
    (people || []).forEach(function (p) {
      if (p.partner && !seen[p.name] && !seen[p.partner]) { seen[p.name] = seen[p.partner] = 1; rows.push([p.name, p.partner]); }
    });
    return rows;
  }
  var helpers = {
    pickable: pickable, deliveryTicks: deliveryTicks, ageLabel: ageLabel, errorText: errorText, rpcError: rpcError, makeGuard: makeGuard, readAuth: readAuth,
    outByPerson: outByPerson, partnerOffers: partnerOffers, buildPairs: buildPairs, pairsFromPeople: pairsFromPeople,
    lineFlagView: lineFlagView, clockTime: clockTime, noMaterialsText: noMaterialsText,
    fieldOnly: fieldOnly, typeLabel: typeLabel, FIELD_ONLY_TYPES: FIELD_ONLY_TYPES
  };
  root.SJOffice = helpers;
  if (typeof module !== 'undefined') module.exports = helpers;
  if (typeof document === 'undefined' || !document.getElementById('sjo-app')) return;

  // ---------- page ----------
  var doc = document, $ = function (id) { return doc.getElementById(id); };
  var auth = readAuth(localStorage, Date.now());
  var S = { board: null, officePeople: null, pairs: null, pairsDirty: false, doneOpen: false, picker: null, timer: null };

  function h(tag, attrs, kids) {
    var e = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v == null) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    [].concat(kids || []).forEach(function (c) { if (c != null && c !== false) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c); });
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function pill(text, cls) { return h('span', { class: 'pill ' + (cls || ''), text: text }); }
  function manilaTime(at) {
    if (!at) return '';
    try { return new Intl.DateTimeFormat('en-PH', { timeZone: TZ, hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }).format(new Date(at)); }
    catch (e) { return ''; }
  }
  function toast(msg, bad) {
    var t = $('sjo-toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = 'toast'; }, 5000);
  }

  function showLoginPanel() {
    clearInterval(S.timer);
    var app = $('sjo-app'); clear(app);
    app.appendChild(h('main', { class: 'login-wrap' }, h('section', { class: 'card login-card' }, [
      h('h1', { text: 'Log in to Vendo Monitor first' }),
      h('p', { text: 'This page uses your Vendo Monitor login.' }),
      h('a', { class: 'btn primary', href: '../dashboard.html', target: '_top', text: 'Open Vendo Monitor' })
    ])));
  }

  // One gateway call. Resolves the RPC's jsonb; HTTP 401 shows the login panel.
  function rpc(fn, body) {
    return fetch(GW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gw-token': auth.token },
      body: JSON.stringify({ kind: 'rpc', fn: fn, body: body || {} })
    }).then(function (r) {
      if (r.status === 401) { showLoginPanel(); throw new Error('login'); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) return { ok: false, error: rpcError(r.status, j) };
        return j;
      });
    });
  }
  function failed(res) { return !!res && typeof res === 'object' && (res.ok === false || (!!res.error && res.ok !== true)); }

  // Run an office action, then refresh.
  var guard = makeGuard();
  function act(fn, body, okMsg) {
    return guard.run(fn + JSON.stringify(body), function () { return actNow(fn, body, okMsg); });
  }
  function actNow(fn, body, okMsg) {
    return rpc(fn, body).then(function (res) {
      if (failed(res)) {
        toast(errorText(res.error), true);
        if (res.error === 'bad_status' || res.error === 'job_not_found') load();
        return null;
      }
      if (okMsg) toast(okMsg);
      load();
      return res || {};
    }).catch(function (e) { if (e.message !== 'login') toast('Could not reach the server', true); return null; });
  }

  // ---------- load ----------
  function load() {
    var day = $('sjo-day').value || null;
    return rpc('sj_office_board_v1', { p_day: day }).then(function (res) {
      if (failed(res)) { showBoardError(errorText(res.error)); return; }
      showBoardError('');
      S.board = res;
      if (!S.pairsDirty) S.pairs = pairsFromPeople(res.people);
      render();
      if (root.SJOfficeMap && root.SJOfficeMap.update) { try { root.SJOfficeMap.update(res, new Date()); } catch (e) { /* the map must never break the board */ } }
      if (root.SJOfficeChats && root.SJOfficeChats.load) { try { root.SJOfficeChats.load(); } catch (e) { /* sj-09 lane must never break the board */ } }
      if (root.SJOfficeGroups && root.SJOfficeGroups.load) { try { root.SJOfficeGroups.load(); } catch (e) { /* sj-10 send board must never break the board */ } }
      return loadPeople();
    }).catch(function (e) { if (e.message !== 'login') showBoardError('Could not reach the server — will retry'); });
  }
  function loadPeople() {
    // sj-11: js/sj-office-people.js draws the People board itself while switch sj_cc_people is on (one call, v2);
    // otherwise, or if it is missing, the plain list below.
    var M = root.SJOfficePeople;
    var first = M && M.load ? M.load().catch(function () { return { handled: false }; }) : Promise.resolve({ handled: false });
    return first.then(function (r) {
      if (r && r.handled) { S.officePeople = r.people || []; return; }
      if (r && r.people) { S.officePeople = r.people; renderPeople(); return; }
      return rpc('sj_office_people_v1', { p_by: OFFICE_BY }).then(function (res) {
        if (!failed(res)) S.officePeople = res.people || [];
        renderPeople();
      });
    }).catch(function () { /* board still works */ });
  }
  function showBoardError(msg) { var e = $('sjo-error'); e.textContent = msg; e.hidden = !msg; }

  // ---------- render ----------
  function render() {
    var b = S.board; if (!b) return;
    var now = b.server_time || new Date().toISOString();
    var jobs = b.jobs || [];
    var by = function (st) { return jobs.filter(function (j) { return st.indexOf(j.status) >= 0; }); };
    var review = by(['pending_review']), ready = by(['approved', 'open', 'new']), done = by(['resolved']);

    renderList('sjo-review', review, 'Nothing is waiting for a yes or no.', function (j) { return jobCard(j, now, reviewActions(j)); });
    $('sjo-review-n').textContent = review.length;
    renderList('sjo-ready', ready, 'No jobs are ready to send.', function (j) { return jobCard(j, now, readyActions(j)); });
    $('sjo-ready-n').textContent = ready.length;
    renderOut(jobs, now);
    renderDone(done, now);
    var out = by(['dispatched', 'in_progress']);
    setFlow('sjo-flow-decide', review.length, countBy(review, function (j) { return sourceLabel(j.source); }));
    setFlow('sjo-flow-send', ready.length, (function () { var k = ready.filter(function (j) { return fieldOnly(j); }).length; return k ? k + ' for field people only' : (ready.length ? 'pick who goes' : ''); })());
    setFlow('sjo-flow-road', out.length, Object.keys(outByPerson(out)).sort().join(', '));
    setFlow('sjo-flow-done', done.length, done.length ? 'finished today' : 'nothing finished yet');
    renderPairs();
    renderBanners(b.banners || [], now);
    renderSuggestions(b.suggestions || [], now);
    renderPeople();
    $('sjo-updated').textContent = 'Updated ' + manilaTime(now);
  }
  // a lane lists its cards grouped by where they came from (Server, FB, Harvest, Office, Text), in that order
  var SOURCE_ORDER = ['Server', 'FB', 'Harvest', 'Office', 'Text', 'Telegram'];
  function renderList(id, items, empty, build) {
    var box = $(id); clear(box);
    if (!items.length) { box.appendChild(h('p', { class: 'empty', text: empty })); return; }
    var groups = {}, names = [];
    items.forEach(function (j) {
      var k = sourceLabel(j.source) || 'Other';
      if (!groups[k]) { groups[k] = []; names.push(k); }
      groups[k].push(j);
    });
    names.sort(function (a, b) { var ia = SOURCE_ORDER.indexOf(a), ib = SOURCE_ORDER.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });
    names.forEach(function (k) {
      var src = groups[k][0].source;
      var sec = h('section', { class: 'source-group' }, [
        h('h3', {}, [pill(k, 'src src-' + src), h('span', { class: 'count', text: groups[k].length })]),
        h('div', { class: 'job-grid' }, groups[k].map(build))
      ]);
      box.appendChild(sec);
    });
  }
  function btn(text, cls, fn) { return h('button', { type: 'button', class: 'btn ' + cls, onclick: fn, text: text }); }

  // where a job came from (job_orders.source) - shown as a quiet chip on every card
  var SOURCE_LABELS = { mikrotik: 'Server', spawnfi: 'Server', facebook: 'FB', harvest: 'Harvest', office: 'Office', sms: 'Text', spawn_text: 'Text', telegram: 'Telegram' };
  function sourceLabel(s) { return s ? (SOURCE_LABELS[s] || s) : null; }

  function jobCard(j, now, actions, extra) {
    var head = [pill(statusWord(j.status), 'st-' + j.status)];
    if (j.priority === 'urgent') head.push(pill('Urgent', 'urgent'));
    if (j.needs_key) head.push(pill('Needs a key', 'key'));
    var tl = typeLabel(j.type);   // sj-09: chip for the non-repair types (pa-harvest, coin exchange, cash pickup, transfer, relocation, pull-out, install)
    if (tl) head.push(pill(tl, FIELD_ONLY_TYPES.indexOf(j.type) >= 0 ? 'field' : 'type'));
    var sl = sourceLabel(j.source);
    if (sl) head.push(pill(sl, 'src src-' + j.source));
    head.push(h('span', { class: 'age', text: ageLabel(j.created_at, now) }));
    var rows = [h('div', { class: 'row-head' }, head), h('p', { class: 'issue', text: j.issue || j.type || 'Job' })];
    var meta = [j.area, j.address, j.customer, j.contact, j.group_code && ('Group ' + j.group_code), j.record && j.record.name].filter(Boolean);
    if (meta.length) rows.push(h('p', { class: 'meta', text: meta.join(' · ') }));
    if (j.notes) rows.push(h('p', { class: 'note', text: j.notes }));
    if (extra) rows.push(extra);
    var card = h('article', { class: 'job' + (j.priority === 'urgent' ? ' is-urgent' : '') }, rows);
    // the board keeps cards short (CSS hides notes, proofs, materials); anything hidden opens in the popup
    var acts = (actions || []).slice();
    if (card.querySelector('.note')) acts.push(btn('Details', 'ghost small details', function () { openDetail(card, j.issue || j.type || 'Job'); }));
    if (acts.length) card.appendChild(h('div', { class: 'actions' }, acts));
    return card;
  }
  // popup with the whole card: a copy with the full class (CSS shows everything) and no buttons
  function openDetail(card, title) {
    var dlg = $('sjo-detail'); if (!dlg) return;
    var copy = card.cloneNode(true);
    copy.classList.add('full');
    var a = copy.querySelector('.actions'); if (a) a.remove();
    $('sjo-detail-title').textContent = title || 'Details';
    var body = $('sjo-detail-body'); clear(body); body.appendChild(copy);
    dlg.showModal();
  }
  // the five tiles under the top bar: one number and one line each
  function setFlow(id, n, sub) {
    var el = $(id); if (!el) return;
    el.querySelector('.n').textContent = n;
    el.querySelector('.s').textContent = sub || '';
    el.classList.toggle('zero', !n);
  }
  function countBy(items, key) {
    var m = {}; items.forEach(function (x) { var k = key(x); if (k) m[k] = (m[k] || 0) + 1; });
    return Object.keys(m).map(function (k) { return m[k] + ' from ' + k; }).join(', ');
  }
  function statusWord(s) {
    return { pending_review: 'Needs a yes/no', 'new': 'New', open: 'Open', approved: 'Approved', dispatched: 'Sent', in_progress: 'In progress', resolved: 'Done' }[s] || s;
  }

  function reviewActions(j) {
    return [
      btn('Yes', 'primary', function () { act('sj_office_review_v1', { p_by: OFFICE_BY, p_job: j.id, p_yes: true, p_reason: null }, 'Approved'); }),
      btn('No', 'ghost', function () {
        askReason('Why not? (optional)', 'Say no', function (reason) {
          act('sj_office_review_v1', { p_by: OFFICE_BY, p_job: j.id, p_yes: false, p_reason: reason || null }, 'Declined');
        });
      })
    ];
  }
  function readyActions(j) { return [btn('Send', 'primary', function () { openPicker(j); })]; }

  function renderOut(jobs, now) {
    var box = $('sjo-out'); clear(box);
    var groups = outByPerson(jobs), names = Object.keys(groups).sort();
    $('sjo-out-n').textContent = jobs.filter(function (j) { return j.status === 'dispatched' || j.status === 'in_progress'; }).length;
    if (!names.length) { box.appendChild(h('p', { class: 'empty', text: 'Nobody is out on a job right now.' })); return; }
    names.forEach(function (n) {
      var sec = h('section', { class: 'person-group' }, h('h3', { text: n }));
      groups[n].forEach(function (j) { sec.appendChild(outCard(j, n, now)); });
      box.appendChild(sec);
    });
  }
  function outCard(j, person, now) {
    var d = (j.delivery || []).filter(function (x) { return x.person === person; })[0];
    var extra = h('div', { class: 'out-extra' });
    if (d) {
      var t = deliveryTicks(d);
      extra.appendChild(h('p', { class: 'ticks ' + t }, [
        h('span', { class: 'tk', 'aria-hidden': 'true', text: t === 'sent' ? '✓' : '✓✓' }), ' ',
        ({ sent: 'Sent', received: 'Received', seen: 'Seen' })[t],
        h('span', { class: 'age', text: ' · ' + ageLabel(d.seen_at || d.received_at || d.sent_at, now) })
      ]));
    }
    if (j.arrived_at) extra.appendChild(h('p', { class: 'meta', text: 'Arrived ' + manilaTime(j.arrived_at) }));
    var lf = lineFlagView(j.line_flag);
    if (lf) extra.appendChild(h('p', { class: lf.cls, text: lf.text }));
    if (j.proof) extra.appendChild(h('p', { class: 'note', text: 'Proof: ' + j.proof }));
    if (j.lineman_note) extra.appendChild(h('p', { class: 'note', text: 'Lineman: ' + j.lineman_note }));
    if (j.lineman_photo) extra.appendChild(h('p', { class: 'meta', text: 'Photo attached' }));
    (j.materials || []).forEach(function (m) {
      extra.appendChild(h('p', { class: 'meta', text: 'Materials (' + m.person + '): ' + m.qty + ' ' + (m.unit || '') + ' ' + m.item + (m.note ? ' — ' + m.note : '') }));
    });
    var nm = noMaterialsText(j);   // board (sj-08) carries no_materials_at / no_materials_offline
    if (nm) extra.appendChild(h('p', { class: 'meta', text: nm }));
    return jobCard(j, now, [
      btn('Pull back', 'ghost', function () {
        askReason('Why pull it back? (optional)', 'Pull back', function (reason) {
          act('sj_office_pull_back_v1', { p_by: OFFICE_BY, p_job: j.id, p_reason: reason || null }, 'Pulled back');
        });
      }),
      btn('Reassign', 'ghost', function () {
        act('sj_office_pull_back_v1', { p_by: OFFICE_BY, p_job: j.id, p_reason: 'reassign' }, null).then(function (r) { if (r) openPicker(j); });
      })
    ], extra);
  }

  function renderDone(done, now) {
    var box = $('sjo-done'); clear(box);
    $('sjo-done-n').textContent = done.length;
    $('sjo-done-toggle').setAttribute('aria-expanded', S.doneOpen ? 'true' : 'false');
    box.hidden = !S.doneOpen;
    if (!S.doneOpen) return;
    renderList('sjo-done', done, 'Nothing finished yet today.', function (j) {
      var extra = h('div', { class: 'done-extra' }, [
        j.completed_at ? h('p', { class: 'meta', text: 'Finished ' + manilaTime(j.completed_at) + (j.crew && j.crew.length ? ' by ' + j.crew.join(', ') : '') }) : null,
        j.proof ? h('p', { class: 'note', text: 'Proof: ' + j.proof }) : null,
        noMaterialsText(j) ? h('p', { class: 'meta', text: noMaterialsText(j) }) : null
      ]);
      return jobCard(j, now, null, extra);
    });
  }

  // ---------- pairs ----------
  function rosterNames() { return ((S.board && S.board.people) || []).map(function (p) { return p.name; }); }
  function renderPairs() {
    var box = $('sjo-pairs'); clear(box);
    var names = rosterNames();
    (S.pairs || []).forEach(function (row, i) {
      var sel = function (idx, label) {
        var s = h('select', { 'aria-label': label + ' for pair ' + (i + 1), onchange: function () { row[idx] = s.value; S.pairsDirty = true; } },
          [h('option', { value: '', text: '—' })].concat(names.map(function (n) { return h('option', { value: n, text: n }); })));
        s.value = row[idx] || ''; return s;
      };
      box.appendChild(h('div', { class: 'pair-row' }, [sel(0, 'First person'), h('span', { text: '+' }), sel(1, 'Second person'),
        btn('Remove', 'ghost small', function () { S.pairs.splice(i, 1); S.pairsDirty = true; renderPairs(); })]));
    });
    if (!(S.pairs || []).length) box.appendChild(h('p', { class: 'empty', text: 'Nobody is paired today.' }));
    box.appendChild(h('div', { class: 'actions' }, [
      btn('Add a pair', 'ghost', function () { S.pairs = S.pairs || []; S.pairs.push(['', '']); S.pairsDirty = true; renderPairs(); }),
      btn('Save pairs', 'primary', savePairs)
    ]));
  }
  function savePairs() {
    act('sj_office_set_pairs_v1', { p_by: OFFICE_BY, p_day: S.board ? S.board.day : null, p_pairs: buildPairs(S.pairs) }, 'Pairs saved')
      .then(function (r) { if (r) S.pairsDirty = false; });
  }

  // ---------- banner ----------
  function setupBanner() {
    var aud = $('sjo-b-aud');
    aud.addEventListener('change', fillBannerValue);
    $('sjo-b-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var text = $('sjo-b-text').value.trim(); if (!text) { toast('Write the banner text first', true); return; }
      var a = aud.value, v = a === 'all' ? null : $('sjo-b-val').value;
      if (a !== 'all' && !v) { toast('Pick who the banner is for', true); return; }
      act('sj_office_banner_post_v1', { p_by: OFFICE_BY, p_day: $('sjo-b-day').value || (S.board && S.board.day) || null, p_text: text, p_audience: a, p_value: v }, 'Banner posted')
        .then(function (r) { if (r) $('sjo-b-text').value = ''; });
    });
  }
  function uniq(a) { var seen = {}; return a.filter(function (x) { if (!x || seen[x]) return false; seen[x] = 1; return true; }).sort(); }
  function fillBannerValue() {
    var a = $('sjo-b-aud').value, wrap = $('sjo-b-val-wrap'), s = $('sjo-b-val'), keep = s.value; clear(s);
    wrap.hidden = a === 'all';
    if (a === 'all' || !S.board) return;
    var opts = a === 'person' ? rosterNames() : uniq((S.board.jobs || []).map(function (j) { return j.group_code; }));
    s.appendChild(h('option', { value: '', text: a === 'person' ? 'Pick a person' : 'Pick a group' }));
    opts.forEach(function (o) { s.appendChild(h('option', { value: o, text: o })); });
    s.value = keep;
  }
  function renderBanners(list, now) {
    var box = $('sjo-banners'); clear(box);
    if (!$('sjo-b-day').value && S.board) $('sjo-b-day').value = S.board.day;
    if (!list.length) box.appendChild(h('p', { class: 'empty', text: 'No banners for this day.' }));
    list.forEach(function (b) {
      var who = b.audience === 'all' ? 'Everyone' : b.audience === 'group' ? 'Group ' + b.audience_value : b.audience_value;
      box.appendChild(h('article', { class: 'banner-item' }, [
        h('p', { class: 'issue', text: b.text }),
        h('p', { class: 'meta', text: who + ' · by ' + (b.by || '?') + ' · ' + ageLabel(b.created_at, now) }),
        h('p', { class: 'meta', text: (b.reads && b.reads.length) ? 'Read by ' + b.reads.join(', ') : 'Nobody has read it yet' })
      ]));
    });
    fillBannerValue();
  }

  // ---------- GPS suggestions ----------
  function fix(lat, lng) { return (lat == null || lng == null) ? 'none yet' : Number(lat).toFixed(5) + ', ' + Number(lng).toFixed(5); }
  function renderSuggestions(list, now) {
    var box = $('sjo-sugg'); clear(box); $('sjo-sugg-n').textContent = list.length;
    if (!list.length) { box.appendChild(h('p', { class: 'empty', text: 'No location suggestions.' })); return; }
    list.forEach(function (s) {
      box.appendChild(h('article', { class: 'job' }, [
        h('p', { class: 'issue', text: (s.record_name || 'Record') + ' (' + s.kind + ')' }),
        h('p', { class: 'meta', text: 'Now ' + fix(s.current_lat, s.current_lng) }),
        h('p', { class: 'meta', text: 'Suggested ' + fix(s.lat, s.lng) + ' · within ' + Math.round(s.accuracy_m || 0) + ' m · ' + (s.samples || 1) + ' reading(s)' }),
        h('p', { class: 'meta', text: 'From ' + (s.person || '?') + ' · ' + ageLabel(s.created_at, now) }),
        h('div', { class: 'actions' }, [
          btn('Accept', 'primary', function () { act('sj_office_suggestion_decide_v1', { p_by: OFFICE_BY, p_id: s.id, p_accept: true }, 'Location updated'); }),
          btn('Reject', 'ghost', function () { act('sj_office_suggestion_decide_v1', { p_by: OFFICE_BY, p_id: s.id, p_accept: false }, 'Suggestion rejected'); })
        ])
      ]));
    });
  }

  // ---------- people ----------
  function renderPeople() {
    var box = $('sjo-people'); clear(box);
    var list = S.officePeople;
    if (!list) { box.appendChild(h('p', { class: 'empty', text: 'Loading…' })); return; }
    var now = (S.board && S.board.server_time) || new Date().toISOString();
    list.forEach(function (p) {
      box.appendChild(h('article', { class: 'person-row' }, [
        h('div', { class: 'who' }, [h('strong', { text: p.name }), ' ', pill(p.role, 'role'), p.active === false ? pill('Inactive', 'st-resolved') : null]),
        h('p', { class: 'meta', text: (p.last_seen ? 'Last seen ' + ageLabel(p.last_seen, now) : 'Never seen') + ' · ' + (p.open_sessions || 0) + ' phone(s) logged in' }),
        h('div', { class: 'actions' }, [
          btn('Log out phone', 'ghost small', function () { act('sj_office_logout_v1', { p_by: OFFICE_BY, p_name: p.name }, 'Logged out ' + p.name); }),
          btn('Set or reset PIN', 'ghost small', function () { openPin(p.name); })
        ])
      ]));
    });
  }

  // ---------- dialogs ----------
  function askReason(label, okText, cb) {
    var d = $('sjo-reason'); $('sjo-reason-label').textContent = label; $('sjo-reason-ok').textContent = okText;
    $('sjo-reason-text').value = '';
    d._cb = cb; d.showModal(); $('sjo-reason-text').focus();
  }
  function openPicker(job) {
    S.picker = { job: job, sel: [], urgent: job.priority === 'urgent' };
    renderPicker(); if (!$('sjo-picker').open) $('sjo-picker').showModal();
  }
  function renderPicker() {
    var P = S.picker, box = $('sjo-picker-body'), people = (S.board && S.board.people) || [];
    clear(box);
    var ok = pickable(P.job, people), okNames = ok.map(function (p) { return p.name; });
    box.appendChild(h('p', { class: 'issue', text: P.job.issue || P.job.type || 'Job' }));
    if (P.job.needs_key) box.appendChild(h('p', { class: 'meta', text: 'This job needs a key, so only field personnel can take it.' }));
    else if (fieldOnly(P.job)) box.appendChild(h('p', { class: 'meta', text: 'This kind of job goes to field personnel only — one person, like a key job.' }));
    ['lineman', 'field'].forEach(function (role) {
      var group = people.filter(function (p) { return p.role === role; });
      if (!group.length) return;
      box.appendChild(h('h3', { text: role === 'lineman' ? 'Linemen' : 'Field personnel' }));
      box.appendChild(h('div', { class: 'chips' }, group.map(function (p) {
        var enabled = okNames.indexOf(p.name) >= 0, on = P.sel.indexOf(p.name) >= 0;
        return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', disabled: !enabled,
          onclick: function () { toggle(p.name); } },
          [p.name + (p.open_jobs ? ' (' + p.open_jobs + ' open)' : ''), !enabled ? h('small', { text: ' needs a key' }) : null]);
      })));
    });
    var offers = fieldOnly(P.job) ? [] : partnerOffers(P.sel, people, ok);   // one person only for field-only jobs
    if (offers.length) {
      box.appendChild(h('div', { class: 'chips offers' }, offers.map(function (p) {
        return h('button', { type: 'button', class: 'chip offer', onclick: function () { toggle(p.name); }, text: '+ ' + p.name });
      })));
      box.appendChild(h('p', { class: 'meta', text: 'Paired today — tap to add the partner.' }));
    }
    $('sjo-urgent').checked = P.urgent;
    $('sjo-picker-send').disabled = !P.sel.length;
  }
  function toggle(name) {
    var i = S.picker.sel.indexOf(name);
    if (i >= 0) S.picker.sel.splice(i, 1);
    else { if (fieldOnly(S.picker.job)) S.picker.sel = []; S.picker.sel.push(name); }   // field-only: a new pick replaces the old one
    renderPicker();
  }
  function wipePin() { $('sjo-pin-owner').value = ''; $('sjo-pin-new').value = ''; }
  function openPin(name) {
    var d = $('sjo-pin'); d._name = name; $('sjo-pin-who').textContent = name; wipePin(); d.showModal(); $('sjo-pin-owner').focus();
  }

  function wireDialogs() {
    $('sjo-reason-form').addEventListener('submit', function (ev) {
      ev.preventDefault(); var d = $('sjo-reason'), cb = d._cb, v = $('sjo-reason-text').value.trim(); d.close(); if (cb) cb(v);
    });
    $('sjo-reason-cancel').addEventListener('click', function () { $('sjo-reason').close(); });
    $('sjo-picker-cancel').addEventListener('click', function () { $('sjo-picker').close(); });
    $('sjo-urgent').addEventListener('change', function () { if (S.picker) S.picker.urgent = $('sjo-urgent').checked; });
    $('sjo-picker-form').addEventListener('submit', function (ev) {
      ev.preventDefault(); var P = S.picker; if (!P || !P.sel.length) return;
      $('sjo-picker').close();
      act('sj_office_send_v1', { p_by: OFFICE_BY, p_job: P.job.id, p_people: P.sel.slice(), p_urgent: !!P.urgent }, 'Sent to ' + P.sel.join(' and '));
    });
    $('sjo-pin-cancel').addEventListener('click', function () { $('sjo-pin').close(); });
    $('sjo-pin').addEventListener('close', wipePin);
    $('sjo-pin-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var d = $('sjo-pin'), owner = $('sjo-pin-owner').value, np = $('sjo-pin-new').value, name = d._name;
      if (!owner || !np) { toast('Enter the owner PIN and the new PIN', true); return; }
      // sj-11: while the People board is on, v2 (same owner-PIN rule; support / installer may get a PIN too; logged)
      var v2 = !!(root.SJOfficePeople && root.SJOfficePeople.on && root.SJOfficePeople.on());
      var body = v2 ? { p_by: OFFICE_BY, p_owner_pin: owner, p_name: name, p_new_pin: np } : { p_owner_pin: owner, p_name: name, p_new_pin: np };
      wipePin(); owner = np = null; // fields cleared as soon as the request is on its way
      guard.run('pin', function () { return rpc(v2 ? 'sj_office_pin_set_v2' : 'sj_office_pin_set_v1', body); }).then(function (res) {
        body = null;
        if (!res) return;
        if (failed(res)) { toast(errorText(res.error, name), true); return; }
        d.close(); toast('PIN saved for ' + name + (res.created ? ' — login created' : ''));
        if (v2) load();
      }).catch(function (e) { body = null; if (e.message !== 'login') toast('Could not reach the server', true); });
    });
  }

  // sj-09: the small toolkit the chats-lane module (js/sj-office-chats.js) builds on. Same gateway call, same office person.
  root.SJOfficeUI = {
    h: h, clear: clear, pill: pill, btn: btn, rpc: rpc, act: act, failed: failed, toast: toast, askReason: askReason,
    ageLabel: ageLabel, manilaTime: manilaTime, errorText: errorText, guard: guard, by: OFFICE_BY, reload: load,
    typeLabel: typeLabel, fieldOnly: fieldOnly, openDetail: openDetail, setFlow: setFlow, openPin: openPin
  };

  // The page is a board of small panels. A click on a day tile or a panel's Show button puts THAT panel on the big screen
  // (left) and lines the others up in a rail (right); Close, or the same tile again, puts the board back. Panels keep their
  // ids, so render() keeps writing into them wherever they sit. The choice is remembered on this computer.
  function wireScreens() {
    var screen = $('sjo-screen'), rail = $('sjo-rail'); if (!screen || !rail) return;
    var slots = {}, current = null;
    function panelFor(key) { return doc.querySelector('.panel[data-screen="' + key + '"]'); }
    function afterMove() {
      setTimeout(function () {
        try { window.dispatchEvent(new Event('resize')); if (root.SJOfficeMap && root.SJOfficeMap.update && S.board) root.SJOfficeMap.update(S.board, new Date()); } catch (e) { /* the map never breaks the board */ }
      }, 60);
    }
    function putBack() {
      var cur = screen.firstElementChild; if (!cur) return;
      var back = slots[cur.getAttribute('data-screen')];
      if (back && back.parentNode) back.parentNode.replaceChild(cur, back); else rail.insertBefore(cur, rail.firstChild);
      cur.classList.remove('on-screen');
      var vb = cur.querySelector('h2 .btn.view'); if (vb) vb.textContent = 'Show';
    }
    function mark(key) {
      var tiles = doc.querySelectorAll('.flow a[data-screen]');
      for (var i = 0; i < tiles.length; i++) tiles[i].classList.toggle('on', !!key && tiles[i].getAttribute('data-screen') === key);
      doc.body.classList.toggle('has-screen', !!key);
      try { localStorage.setItem('sjo_screen', key || ''); } catch (e) { /* private mode */ }
    }
    function show(key) {
      if (!key || key === current) { putBack(); current = null; mark(null); afterMove(); return; }
      var next = panelFor(key); if (!next) return;
      putBack();
      var ph = doc.createComment('screen slot');
      next.parentNode.replaceChild(ph, next); slots[key] = ph;
      screen.appendChild(next); next.classList.add('on-screen');
      var vb = next.querySelector('h2 .btn.view'); if (vb) vb.textContent = 'Close';
      current = key; mark(key); afterMove();
    }
    var tiles = doc.querySelectorAll('.flow a[data-screen]');
    for (var i = 0; i < tiles.length; i++) (function (a) { a.addEventListener('click', function (ev) { ev.preventDefault(); show(a.getAttribute('data-screen')); }); })(tiles[i]);
    var views = doc.querySelectorAll('.btn.view[data-view]');
    for (var k = 0; k < views.length; k++) (function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-view')); }); })(views[k]);
    var start = ''; try { start = localStorage.getItem('sjo_screen') || ''; } catch (e) { /* ignore */ }
    if (start && panelFor(start) && !panelFor(start).hidden) show(start);
    root.SJOfficeUI.showScreen = show;
  }

  // the clock in the header: Manila time, refreshed every half minute
  function wireClock() {
    var c = $('sjo-clock'); if (!c) return;
    function tick() { try { c.textContent = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { c.textContent = ''; } }
    tick(); setInterval(tick, 30000);
  }

  function init() {
    if (!auth) { showLoginPanel(); return; }
    setupBanner(); wireDialogs(); wireScreens(); wireClock();
    var dc = $('sjo-detail-close'); if (dc) dc.addEventListener('click', function () { $('sjo-detail').close(); });
    $('sjo-day').addEventListener('change', function () { $('sjo-b-day').value = ''; S.pairsDirty = false; load(); });
    $('sjo-done-toggle').addEventListener('click', function () { S.doneOpen = !S.doneOpen; render(); });
    $('sjo-refresh').addEventListener('click', load);
    S.timer = setInterval(function () { if (!doc.hidden) load(); }, 30000);
    doc.addEventListener('visibilitychange', function () { if (!doc.hidden) load(); });
    load();
  }
  // In the Vendo Monitor Spawn Jobs tab (full mode) this page sits in a frame. 2026-12-14: the frame's own scroll went dead in
  // Chrome, so the page reports its height and the frame grows to it; the dashboard page scrolls like every other tab (html.in-frame
  // drops the 100vh rules and the sticky menu). The dashboard answers with the part of the frame on screen (--view-top / --view-h),
  // which places dialogs and the toast where Steph is looking. Alone in a browser tab nothing here runs.
  function wireFrame() {
    if (root.parent === root) return;
    var html = doc.documentElement, last = 0;
    html.classList.add('in-frame');
    function post() {
      var h = Math.ceil(Math.max(doc.body.scrollHeight, doc.body.offsetHeight));
      if (h === last) return;
      last = h;
      try { root.parent.postMessage({ sj: 'height', h: h }, location.origin); } catch (e) {}
    }
    if (root.ResizeObserver) new ResizeObserver(post).observe(doc.body);
    root.addEventListener('load', post);
    setInterval(post, 1500);
    root.addEventListener('message', function (e) {
      var d = e.data;
      if (e.origin !== location.origin || !d || d.sj !== 'view') return;
      html.style.setProperty('--view-top', (d.top | 0) + 'px');
      html.style.setProperty('--view-h', Math.max(300, d.h | 0) + 'px');
    });
    post();
  }
  wireFrame();
  // first load after every script tag is parsed, so the sj-09 / sj-10 modules exist when the board answers
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : globalThis);
