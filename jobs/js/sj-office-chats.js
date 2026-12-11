/* Spawn Jobs - office command center, sj-09: the "Chats that need staff" lane (FB bot hand-offs), the "Unlinked FB accounts"
   list, "+ Add job order" and the duplicate check. Built on the SJOfficeUI toolkit sj-office.js exposes (same gateway call,
   same office person). Everything here hides itself while the switches sj_cc_chats / sj_cc_addjob are off, and never
   breaks the board: sj-office.js calls SJOfficeChats.load() inside a try. */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !document.getElementById('sjo-chats-card')) return;
  var U = root.SJOfficeUI;
  if (!U) return;
  var doc = document, $ = function (id) { return doc.getElementById(id); };
  var h = U.h, clear = U.clear, pill = U.pill, btn = U.btn, rpc = U.rpc, act = U.act, failed = U.failed, toast = U.toast;
  var C = { data: null, filter: '', unlinkedOpen: false, link: null, aj: null, dup: null, off: false };

  var BOARD_LABEL = { needs_staff: 'Needs staff', ref_not_checked: 'Ref not checked', ni_hangyo: 'Ni hangyo', ngayo_resibo: 'Ngayo resibo',
                      collector_needed: 'Collector needed', disconnection: 'Disconnection', head_tech: 'Head tech' };
  // what "Make job order" pre-selects per board; a vendo link makes it a vendo repair, a subscriber link a subscriber repair
  var BOARD_TYPE = { collector_needed: 'cash_pickup', disconnection: 'subscriber_repair', head_tech: 'subscriber_repair' };
  var INSTALL_TYPES = ['vendo_installation', 'subscriber_installation'];
  var STAGE_WORD = { box: 'TAOD BOX ONLY', activate: 'TAOD ACTIVATE ONLY', all: 'TAOD BOX + LINE + ACTIVATE' };

  function manilaHour(d) {
    try { return parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hour12: false }).format(d), 10) % 24; }
    catch (e) { return d.getHours(); }
  }
  // red after 2 h, counted during office hours only (08:00-19:00 Manila)
  function isLate(createdAt, now) {
    var n = new Date(now), ms = n.getTime() - new Date(createdAt).getTime(), hr = manilaHour(n);
    return ms > 2 * 3600 * 1000 && hr >= 8 && hr < 19;
  }
  function roleWord(r) {
    if (r === 'user' || r === 'customer') return 'Customer';
    if (r === 'assistant' || r === 'bot') return 'Bot';
    return r || '?';
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }

  // ---------- load ----------
  function load() {
    return rpc('sj_office_chats_v1', { p_by: U.by }).then(function (res) {
      if (failed(res)) { hideAll(); return; }   // gateway not yet v107, sj_v3 off, or not an office person: the lane stays hidden
      C.data = res; render();
    }).catch(function () { /* the board already told the user */ });
  }
  function hideAll() { $('sjo-chats-card').hidden = true; $('sjo-addjob-btn').hidden = true; }

  // ---------- render ----------
  function render() {
    var d = C.data; if (!d) return;
    $('sjo-addjob-btn').hidden = !d.addjob_on;
    $('sjo-chats-card').hidden = !d.chats_on;
    var tile = $('sjo-flow-chats'); if (tile) tile.hidden = !d.chats_on;
    if (!d.chats_on) return;
    var now = d.server_time || new Date().toISOString();
    var all = d.handoffs || [];
    var waiting = all.filter(function (x) { return x.status === 'waiting'; });
    $('sjo-chats-n').textContent = waiting.length;
    if (U.setFlow) {
      var oldest = waiting.length ? waiting.reduce(function (a, x) { return new Date(x.created_at) < new Date(a.created_at) ? x : a; }) : null;
      U.setFlow('sjo-flow-chats', waiting.length, oldest ? 'oldest ' + U.ageLabel(oldest.created_at, now) : (d.closed_today ? d.closed_today + ' closed today' : ''));
    }
    renderFilter(all);
    var list = C.filter ? all.filter(function (x) { return x.board === C.filter; }) : all;
    var box = $('sjo-chats'); clear(box);
    if (!list.length) box.appendChild(h('p', { class: 'empty', text: all.length ? 'Nothing on this board.' : 'No chat is waiting for staff.' + (d.closed_today ? ' ' + d.closed_today + ' closed today.' : '') }));
    list.forEach(function (x) { box.appendChild(handoffCard(x, now)); });
    renderUnlinked(d.unlinked || [], now);
  }
  function renderFilter(all) {
    var box = $('sjo-chats-filter'); clear(box);
    var counts = {}; all.forEach(function (x) { counts[x.board] = (counts[x.board] || 0) + 1; });
    var boards = Object.keys(counts).sort();
    if (boards.length < 2) { if (C.filter) C.filter = ''; return; }
    var chip = function (val, text) {
      return h('button', { type: 'button', class: 'chip' + (C.filter === val ? ' on' : ''), 'aria-pressed': C.filter === val ? 'true' : 'false',
        onclick: function () { C.filter = val; render(); }, text: text });
    };
    box.appendChild(chip('', 'All ' + all.length));
    boards.forEach(function (b) { box.appendChild(chip(b, (BOARD_LABEL[b] || b) + ' ' + counts[b])); });
  }

  function handoffCard(x, now) {
    var head = [pill(x.status === 'waiting' ? 'Waiting' : 'Answered', 'st-' + x.status), pill(BOARD_LABEL[x.board] || x.board || 'Chat', 'board')];
    if (x.channel === 'sms') head.push(pill('SMS', 'ch-sms'));
    if (x.priority === 'high' || x.priority === 'urgent') head.push(pill(x.priority === 'urgent' ? 'Urgent' : 'High', 'prio-' + x.priority));
    var late = x.status === 'waiting' && isLate(x.created_at, now);
    head.push(h('span', { class: 'age' + (late ? ' late' : ''), text: U.ageLabel(x.created_at, now) + (late ? ' · over 2 h' : '') }));
    var rows = [h('div', { class: 'row-head' }, head), h('p', { class: 'issue', text: x.fb_name || 'Unknown FB account' })];
    if (x.said) rows.push(h('p', { class: 'said', text: '"' + x.said + '"' }));
    // link line
    var linkRow = h('p', { class: 'meta' });
    if (x.vendo_name) linkRow.appendChild(doc.createTextNode('Vendo: ' + x.vendo_name));
    else if (x.subscriber_name) linkRow.appendChild(doc.createTextNode('Subscriber: ' + x.subscriber_name));
    else linkRow.appendChild(doc.createTextNode('Not linked to a vendo or subscriber'));
    rows.push(linkRow);
    if (x.reason) rows.push(h('p', { class: 'meta', text: 'Reason: ' + x.reason + (x.promise_date ? ' · promised ' + x.promise_date : '') }));
    if (x.summary) rows.push(h('p', { class: 'note', text: x.summary }));
    if (x.chat && x.chat.length) {
      rows.push(h('div', { class: 'chat-lines' }, x.chat.map(function (m) {
        var who = roleWord(m.role);
        return h('p', { class: 'chat-line ' + (who === 'Customer' ? 'customer' : 'bot') }, [h('b', { text: who + ':' }), m.text || '']);
      })));
    }
    if (x.job) rows.push(h('p', { class: 'meta', text: 'Job made: ' + (x.job.issue || x.job.type) + ' · ' + x.job.status + (x.job.assigned_to ? ' · ' + x.job.assigned_to : '') }));
    if (x.handled_by && x.status !== 'waiting') rows.push(h('p', { class: 'meta', text: 'Answered by ' + x.handled_by + ' ' + U.ageLabel(x.handled_at, now) }));

    var actions = [];
    if (C.data.addjob_on && !x.job) actions.push(btn('Make job order', 'primary small', function () { openAddJob(prefillFrom(x)); }));
    if (!x.vendo_name && !x.subscriber_name) actions.push(btn('Link', 'ghost small', function () { openLink(x.sender, x.fb_name, x.said); }));
    else actions.push(btn('Unlink', 'ghost small', function () { linkCall(x.sender, null, null, true, x.fb_name); }));
    if (x.status === 'waiting') {
      actions.push(btn('Mark answered', 'ghost small', function () { update(x.id, 'answered', null, 'Marked answered'); }));
      actions.push(btn('Close', 'ghost small', function () { update(x.id, 'closed', null, 'Closed'); }));
    } else {
      actions.push(btn('Close', 'ghost small', function () { update(x.id, 'closed', null, 'Closed'); }));
      actions.push(btn('Back to waiting', 'ghost small', function () { update(x.id, 'waiting', null, 'Back to waiting'); }));
    }
    var hi = x.priority === 'high' || x.priority === 'urgent';
    actions.push(btn(hi ? 'Normal priority' : 'High priority', 'ghost small', function () { update(x.id, null, hi ? 'normal' : 'high', hi ? 'Priority normal' : 'Priority high'); }));
    var card = h('article', { class: 'job' + (x.priority === 'urgent' ? ' is-urgent' : '') }, rows);
    // the chat itself opens in the popup so the lane stays short
    if (U.openDetail && (x.chat && x.chat.length || x.summary)) actions.push(btn('Chat', 'ghost small details', function () { U.openDetail(card, x.fb_name || 'Chat'); }));
    card.appendChild(h('div', { class: 'actions' }, actions));
    return card;
  }
  function update(id, status, prio, msg) { act('sj_handoff_update_v1', { p_by: U.by, p_id: id, p_status: status, p_priority: prio }, msg); }
  function prefillFrom(x) {
    // the bot's reason wins when it names a job type (harvest -> pa-harvest); else the board; else repair by link kind
    var byReason = { harvest: 'harvest_request', coin_exchange: 'coin_exchange', transfer: 'vendo_transfer', relocation: 'relocation', pullout: 'vendo_pullout' }[x.reason];
    var type = byReason || BOARD_TYPE[x.board] || (x.vendo_id ? 'vendo_repair' : x.subscriber_id ? 'subscriber_repair' : 'unrecognized');
    return { handoff_id: x.id, type: type, customer: x.vendo_name || x.subscriber_name || x.fb_name || '', vendo_id: x.vendo_id || null,
             subscriber_id: x.subscriber_id || null, issue: x.summary || '', from: 'From FB chat with ' + (x.fb_name || 'unknown account') };
  }

  // ---------- unlinked FB accounts ----------
  function renderUnlinked(list, now) {
    $('sjo-unlinked-n').textContent = list.length;
    $('sjo-unlinked-toggle').setAttribute('aria-expanded', C.unlinkedOpen ? 'true' : 'false');
    var box = $('sjo-unlinked'); box.hidden = !C.unlinkedOpen; clear(box);
    if (!C.unlinkedOpen) return;
    if (!list.length) { box.appendChild(h('p', { class: 'empty', text: 'Every registered FB account is linked.' })); return; }
    list.forEach(function (w) {
      var rows = [h('p', { class: 'issue', text: w.fb_name || 'Unknown FB account' })];
      if (w.said) rows.push(h('p', { class: 'said', text: '"' + w.said + '"' }));
      var sug = w.ref_id ? ('Bot suggested ' + (w.kind || '') + ' ' + (w.ref_name || '#' + w.ref_id) + (w.ref_area ? ' (' + w.ref_area + ')' : '') + (w.answer ? ' · they said: ' + w.answer : '')) : 'The bot had no suggestion';
      rows.push(h('p', { class: 'meta', text: sug + ' · ' + (w.status === 'pending' ? 'no answer yet' : 'not linked') + ' · ' + U.ageLabel(w.updated_at || w.created_at, now) }));
      var actions = [];
      if (w.ref_id && w.kind) actions.push(btn('Link to ' + (w.ref_name || 'the suggestion'), 'primary small', function () { linkCall(w.sender, w.kind, w.ref_id, false, w.ref_name); }));
      actions.push(btn('Search…', 'ghost small', function () { openLink(w.sender, w.fb_name, w.said); }));
      rows.push(h('div', { class: 'actions' }, actions));
      box.appendChild(h('article', { class: 'job' }, rows));
    });
  }

  // ---------- search (shared by Link and Add job order) ----------
  function searchInto(q, box, onPick) {
    clear(box);
    if (!q || q.length < 2) return;
    rpc('sj_office_search_v1', { p_by: U.by, p_q: q }).then(function (res) {
      clear(box);
      if (failed(res)) { box.appendChild(h('p', { class: 'meta', text: U.errorText(res.error) })); return; }
      var rows = [];
      (res.vendos || []).forEach(function (v) { rows.push({ kind: 'vendo', id: v.id, name: v.name, meta: ['Vendo', v.area, v.owner, v.address, v.status !== 'active' ? v.status : null].filter(Boolean).join(' · '), area: v.area, address: v.address, contact: null }); });
      (res.subscribers || []).forEach(function (s) { rows.push({ kind: 'subscriber', id: s.id, name: s.name, meta: ['Subscriber', s.area, s.address].filter(Boolean).join(' · '), area: s.area, address: s.address, contact: null }); });
      if (!rows.length) { box.appendChild(h('p', { class: 'meta', text: 'Nothing found for "' + q + '"' })); return; }
      rows.forEach(function (r) {
        box.appendChild(h('button', { type: 'button', class: 'result', onclick: function () { onPick(r); } }, [h('strong', { text: r.name || ('#' + r.id) }), h('p', { class: 'meta', text: r.meta })]));
      });
    }).catch(function () { /* login panel already shown, or network */ });
  }

  // ---------- link dialog ----------
  function openLink(sender, name, said) {
    C.link = { sender: sender, name: name };
    $('sjo-link-who').textContent = name || 'this FB account';
    $('sjo-link-said').textContent = said ? 'They said: "' + said + '"' : '';
    $('sjo-link-q').value = ''; clear($('sjo-link-results'));
    $('sjo-link').showModal(); $('sjo-link-q').focus();
  }
  function linkCall(sender, kind, id, unlink, name) {
    act('sj_fb_link_v1', { p_by: U.by, p_sender: sender, p_kind: kind, p_id: id, p_unlink: !!unlink },
        unlink ? 'Unlinked ' + (name || '') : 'Linked to ' + (name || ''))
      .then(function (r) { if (r && $('sjo-link').open) $('sjo-link').close(); });
  }

  // ---------- add job order ----------
  function openAddJob(pre) {
    pre = pre || {};
    C.aj = { handoff_id: pre.handoff_id || null, vendo_id: pre.vendo_id || null, subscriber_id: pre.subscriber_id || null, picked: null };
    $('sjo-aj-type').value = pre.type || 'vendo_repair';
    $('sjo-aj-stage').value = '';
    $('sjo-aj-q').value = ''; clear($('sjo-aj-results'));
    $('sjo-aj-customer').value = pre.customer || '';
    $('sjo-aj-address').value = pre.address || '';
    $('sjo-aj-area').value = pre.area || '';
    $('sjo-aj-contact').value = pre.contact || '';
    $('sjo-aj-issue').value = pre.issue || '';
    $('sjo-aj-priority').value = pre.priority || 'normal';
    $('sjo-aj-key').checked = false;
    var from = $('sjo-aj-from'); from.textContent = pre.from || ''; from.hidden = !pre.from;
    showPicked(pre.vendo_id ? 'Linked vendo #' + pre.vendo_id : pre.subscriber_id ? 'Linked subscriber #' + pre.subscriber_id : '');
    onTypeChange();
    $('sjo-addjob').showModal(); $('sjo-aj-customer').focus();
  }
  function showPicked(text) { var p = $('sjo-aj-picked'); p.textContent = text; p.hidden = !text; }
  function onTypeChange() {
    var t = $('sjo-aj-type').value;
    $('sjo-aj-stage-wrap').hidden = INSTALL_TYPES.indexOf(t) < 0;
    var fo = U.fieldOnly({ type: t });
    $('sjo-aj-save').textContent = fo ? 'Add to Ready to send (field only)' : 'Add to Ready to send';
  }
  function ajBody(force) {
    var t = $('sjo-aj-type').value, stage = $('sjo-aj-stage').value, issue = $('sjo-aj-issue').value.trim();
    if (INSTALL_TYPES.indexOf(t) >= 0 && stage) issue = STAGE_WORD[stage] + (issue ? ': ' + issue : '');
    return {
      p_by: U.by, p_type: t, p_customer: $('sjo-aj-customer').value.trim(), p_issue: issue || null,
      p_area: $('sjo-aj-area').value.trim() || null, p_address: $('sjo-aj-address').value.trim() || null,
      p_contact: $('sjo-aj-contact').value.trim() || null, p_priority: $('sjo-aj-priority').value,
      p_needs_key: $('sjo-aj-key').checked, p_vendo_id: C.aj.vendo_id, p_subscriber_id: C.aj.subscriber_id,
      p_handoff_id: C.aj.handoff_id, p_force: !!force
    };
  }
  function submitJob(force) {
    var body = ajBody(force);
    if (!body.p_customer && !body.p_vendo_id && !body.p_subscriber_id) { toast('Give a name, or pick a vendo or subscriber', true); return; }
    U.guard.run('addjob', function () { return rpc('sj_office_job_create_v1', body); }).then(function (res) {
      if (!res) return;
      if (failed(res)) {
        if (res.error === 'duplicate') { openDup(body, res); return; }
        toast(U.errorText(res.error), true); return;
      }
      $('sjo-addjob').close();
      toast('Added to Ready to send'); U.reload();
    }).catch(function (e) { if (e.message !== 'login') toast('Could not reach the server', true); });
  }

  // ---------- duplicate popup ----------
  function openDup(body, res) {
    var jobs = res.jobs || [];
    C.dup = { body: body, job: jobs[0] || null };
    $('sjo-dup-title').textContent = res.certain ? 'This one already has an open job' : 'Possible duplicate — same name';
    var box = $('sjo-dup-list'); clear(box);
    jobs.forEach(function (j) {
      var sent = (j.sent_to || []).join(' and ');
      var line = (sent ? 'Already sent to ' + sent : 'Not sent yet') + ' · ' + statusWord(j.status) + ' · ' + U.ageLabel(j.created_at);
      box.appendChild(h('div', { class: 'dup-job ' + (j.match_by === 'name' ? 'maybe' : 'certain') }, [
        h('p', { class: 'issue', text: (j.customer || '') + ' — ' + (j.issue || U.typeLabel(j.type) || j.type) }),
        h('p', { class: 'meta', text: line + (j.match_by === 'name' ? ' · matched by name only' : '') }),
        j.notes ? h('p', { class: 'note', text: j.notes }) : null
      ]));
    });
    $('sjo-dup-note').value = '';
    $('sjo-dup-add').hidden = !C.dup.job;
    $('sjo-dup').showModal(); $('sjo-dup-note').focus();
  }
  function statusWord(s) {
    return { pending_review: 'needs a yes/no', 'new': 'new', open: 'open', approved: 'ready to send', dispatched: 'sent', in_progress: 'in progress' }[s] || s;
  }

  // ---------- wiring ----------
  function wire() {
    $('sjo-addjob-btn').addEventListener('click', function () { openAddJob({}); });
    $('sjo-unlinked-toggle').addEventListener('click', function () { C.unlinkedOpen = !C.unlinkedOpen; render(); });
    $('sjo-link-cancel').addEventListener('click', function () { $('sjo-link').close(); });
    $('sjo-link-form').addEventListener('submit', function (ev) { ev.preventDefault(); });
    $('sjo-link-q').addEventListener('input', debounce(function () {
      searchInto($('sjo-link-q').value.trim(), $('sjo-link-results'), function (r) { linkCall(C.link.sender, r.kind, r.id, false, r.name); });
    }, 300));
    $('sjo-aj-cancel').addEventListener('click', function () { $('sjo-addjob').close(); });
    $('sjo-aj-type').addEventListener('change', onTypeChange);
    $('sjo-aj-q').addEventListener('input', debounce(function () {
      searchInto($('sjo-aj-q').value.trim(), $('sjo-aj-results'), function (r) {
        C.aj.vendo_id = r.kind === 'vendo' ? r.id : null; C.aj.subscriber_id = r.kind === 'subscriber' ? r.id : null;
        if (!$('sjo-aj-customer').value.trim()) $('sjo-aj-customer').value = r.name || '';
        if (!$('sjo-aj-address').value.trim() && r.address) $('sjo-aj-address').value = r.address;
        if (!$('sjo-aj-area').value.trim() && r.area) $('sjo-aj-area').value = r.area;
        var t = $('sjo-aj-type').value;
        if (r.kind === 'vendo' && t === 'subscriber_repair') $('sjo-aj-type').value = 'vendo_repair';
        if (r.kind === 'subscriber' && t === 'vendo_repair') $('sjo-aj-type').value = 'subscriber_repair';
        onTypeChange();
        showPicked('Linked ' + r.kind + ': ' + (r.name || '#' + r.id));
        clear($('sjo-aj-results')); $('sjo-aj-q').value = '';
      });
    }, 300));
    $('sjo-addjob-form').addEventListener('submit', function (ev) { ev.preventDefault(); submitJob(false); });
    $('sjo-dup-cancel').addEventListener('click', function () { $('sjo-dup').close(); });
    $('sjo-dup-force').addEventListener('click', function () { $('sjo-dup').close(); submitJob(true); });
    $('sjo-dup-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var note = $('sjo-dup-note').value.trim(), j = C.dup && C.dup.job;
      if (!j) return;
      if (!note) { toast('Write the note for the lineman first', true); return; }
      act('sj_office_job_note_v1', { p_by: U.by, p_job: j.job_id, p_note: note }, 'Note added to the existing job').then(function (r) {
        if (!r) return;
        $('sjo-dup').close(); if ($('sjo-addjob').open) $('sjo-addjob').close();
        if (C.dup.body.p_handoff_id) update(C.dup.body.p_handoff_id, 'answered', null, null);
      });
    });
  }
  wire();
  root.SJOfficeChats = { load: load };
})(typeof self !== 'undefined' ? self : globalThis);
