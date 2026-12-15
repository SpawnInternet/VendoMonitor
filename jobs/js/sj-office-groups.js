/* Spawn Jobs - office command center, sj-10: the grouped "Send board" and the "Areas" board.
   Every waiting job arrives already in one of 14 groups (sj_office_groups_v1 does the sorting): three columns — A waiting on
   the servers (the area is known, so the receiver is that area's lineman), B reported by people (link first, then by area),
   C requests by type (one job at a time, by role). Click a group and it expands in place: a strip of all groups on the left,
   the group's jobs on the right with "Send selected (n)" and a per-row Send. No modal between steps (Wendell's rule).
   Built on the SJOfficeUI toolkit sj-office.js exposes. Hides itself while sj_cc_groups is off; sj-office.js calls
   SJOfficeGroups.load() inside a try, so this file can never break the board. */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !document.getElementById('sjo-groups-card')) return;
  var U = root.SJOfficeUI;
  if (!U) return;
  var doc = document, $ = function (id) { return doc.getElementById(id); };
  var h = U.h, clear = U.clear, pill = U.pill, btn = U.btn, rpc = U.rpc, act = U.act, failed = U.failed, toast = U.toast;
  var G = { data: null, open: null, sel: {}, held: {}, to: {}, stages: {}, areasDraft: null };

  var COL = { A: 'Waiting on the servers', B: 'Reported by people', C: 'Requests by type' };
  var COL_SUB = { A: 'area known — goes to that area’s lineman', B: 'link first, then by area', C: 'one job at a time, by role' };
  var STAGES = [{ k: 'box', l: 'Taod box' }, { k: 'line', l: 'Linyahan' }, { k: 'activate', l: 'Activate' }];
  var STAGE_ROLE = { box: ['installer'], line: ['lineman'], activate: ['office'] };

  // ---------- load ----------
  function load() {
    return rpc('sj_office_groups_v1', { p_by: U.by }).then(function (res) {
      if (failed(res)) { hideAll(); return; }   // gateway not yet v108, sj_v3 off, or not an office person: the boards stay hidden
      G.data = res; render();
    }).catch(function () { /* the board already told the user */ });
  }
  function hideAll() {
    $('sjo-groups-card').hidden = true; $('sjo-areas-card').hidden = true;
    var t = $('sjo-flow-groups'); if (t) t.hidden = true;
    var a = $('sjo-flow-areas'); if (a) a.hidden = true;
  }

  // ---------- helpers ----------
  function group(key) { return (G.data.groups || []).filter(function (g) { return g.key === key; })[0] || null; }
  function people(roles) {
    return (G.data.people || []).filter(function (p) { return !roles || roles.indexOf(p.role) >= 0; }).map(function (p) { return p.name; });
  }
  function candidates(g) {
    if (g.send_mode === 'type') return g.default_to.length ? g.default_to : people([g.role]);
    return people(['lineman', 'field']);
  }
  // the pre-filled receiver: the one area member, or the one person with the role; otherwise the office picks
  function toFor(g) {
    if (G.to[g.key]) return G.to[g.key];
    if (g.default_to.length === 1) return g.default_to[0];
    return '';
  }
  function isSel(g, j) {
    if (G.held[j.id]) return false;
    var s = G.sel[j.id];
    if (s === undefined) return !(j.dup && j.dup.certain);   // default checked, except a certain duplicate
    return !!s;
  }
  function selected(g) { return g.jobs.filter(function (j) { return isSel(g, j); }); }
  function typeWord(t) {
    var w = U.typeLabel && U.typeLabel(t); if (w) return w;
    return t ? t.replace(/_/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }) : 'job';
  }

  // ---------- render ----------
  function render() {
    var d = G.data; if (!d) return;
    var on = !!d.groups_on;
    $('sjo-groups-card').hidden = !on; $('sjo-areas-card').hidden = !on;
    var t = $('sjo-flow-groups'); if (t) t.hidden = !on;
    var a = $('sjo-flow-areas'); if (a) a.hidden = !on;
    if (!on) return;
    var total = d.groups.reduce(function (n, g) { return n + g.count; }, 0);
    $('sjo-groups-n').textContent = total;
    if (U.setFlow) {
      U.setFlow('sjo-flow-groups', total, ['A', 'B', 'C'].map(function (c) {
        return c + ' ' + d.groups.filter(function (g) { return g.column === c; }).reduce(function (n, g) { return n + g.count; }, 0);
      }).join(' · '));
    }
    if (G.open && !group(G.open)) G.open = null;
    var box = $('sjo-groups'); clear(box);
    box.appendChild(G.open ? renderOpen() : renderColumns());
    renderAreas();
  }

  function renderColumns() {
    var d = G.data;
    return h('div', { class: 'groups-cols' }, ['A', 'B', 'C'].map(function (c) {
      var gs = d.groups.filter(function (g) { return g.column === c; });
      return h('section', { class: 'gcol gcol-' + c }, [
        h('h3', {}, [COL[c], h('small', { text: COL_SUB[c] })]),
        h('div', { class: 'grows' }, gs.map(function (g) { return groupRow(g, false); }))
      ]);
    }));
  }
  function groupRow(g, inStrip) {
    return h('button', { type: 'button', class: 'grow' + (g.count ? '' : ' zero') + (G.open === g.key ? ' on' : ''), title: g.label,
                         onclick: function () { openGroup(g.key); } }, [
      h('span', { class: 'gl', text: g.label }),
      h('span', { class: 'gn', text: g.count }),
      !inStrip && g.note ? h('span', { class: 'gnote', text: g.note }) : null,
      !inStrip && g.send_mode === 'area' ? h('span', { class: 'gto', text: g.default_to.length ? 'to ' + g.default_to.join(', ') : 'no one set for this area yet — see Areas' }) : null
    ]);
  }
  function openGroup(key) {
    G.open = key;
    var card = $('sjo-groups-card');
    if (!card.classList.contains('on-screen') && U.showScreen) U.showScreen('groups');
    render();
  }
  function closeGroup() { G.open = null; render(); }

  function renderOpen() {
    var d = G.data, g = group(G.open);
    var strip = h('aside', { class: 'gstrip' }, [
      btn('← All groups', 'ghost small gback', closeGroup),
      h('div', { class: 'grows' }, d.groups.map(function (x) { return groupRow(x, true); }))
    ]);
    return h('div', { class: 'groups-open' }, [strip, renderPanel(g)]);
  }
  function renderPanel(g) {
    var single = g.send_mode === 'type';
    var sel = single ? [] : selected(g);
    var to = toFor(g);
    var head = h('header', { class: 'gpanel-h' }, [
      h('div', { class: 'gtitle' }, [
        h('b', { text: g.label }),
        h('span', { class: 'meta', text: g.count + (g.count === 1 ? ' job' : ' jobs') + (single ? ' · one at a time' : ' · ' + sel.length + ' selected') })
      ]),
      single ? null : h('label', { class: 'gto-pick' }, ['To ', toSelect(g, to, function (v) { G.to[g.key] = v; render(); })]),
      single ? null : btn('Send selected (' + sel.length + ')', 'primary', function () { sendJobs(g, sel.map(function (j) { return j.id; }), to); })
    ]);
    if (!g.count) return h('section', { class: 'gpanel' }, [head, h('p', { class: 'empty', text: g.note || 'Nothing waiting here.' })]);
    return h('section', { class: 'gpanel' }, [
      head,
      g.note ? h('p', { class: 'hint', text: g.note }) : null,
      h('div', { class: 'gjobs' }, g.jobs.map(function (j) { return jobRow(g, j, to); }))
    ]);
  }
  function toSelect(g, value, onchange) {
    var opts = candidates(g);
    var s = h('select', { 'aria-label': 'Send to', onchange: function () { onchange(s.value); } },
      [h('option', { value: '', text: opts.length ? 'pick who goes' : 'nobody has this role yet' })]
        .concat(opts.map(function (n) { return h('option', { value: n, text: n }); })));
    s.value = value || '';
    return s;
  }
  function jobRow(g, j, to) {
    var single = g.send_mode === 'type';
    var dup = j.dup && j.dup.jobs && j.dup.jobs.length ? j.dup : null;
    var now = G.data.server_time || new Date().toISOString();
    var cb = null;
    if (!single) {
      cb = h('input', { type: 'checkbox', 'aria-label': 'select this job', onchange: function () { G.sel[j.id] = cb.checked; render(); } });
      cb.checked = isSel(g, j);
    }
    var who = j.record ? j.record.name : (j.customer || '');
    // Wendell 2026-12-14: on vendo jobs the vendo's name is the big line, the issue goes under it
    var vendoJob = j.record ? j.record.kind === 'vendo' : /^vendo/.test(j.type || '');
    var title = (vendoJob && who) ? who : (j.issue || typeWord(j.type));
    var sub = (vendoJob && who) ? (j.issue || typeWord(j.type)) : null;
    var meta = [j.area, j.address, (vendoJob && who) ? null : who, j.contact].filter(Boolean).join(' · ');
    var tags = [
      (j.priority === 'high' || j.priority === 'urgent') ? pill(j.priority.toUpperCase(), 'urgent') : null,
      j.needs_key ? pill('Needs a key', 'key') : null,
      pill(typeWord(j.type), 'type'),
      dup ? pill(dup.certain ? 'Already open · sent to ' + ((dup.jobs[0].sent_to || []).join(', ') || 'nobody yet') : 'Possible duplicate', dup.certain ? 'urgent' : 'key') : null,
      G.held[j.id] ? pill('Held', 'board') : null,
      g.send_mode === 'link' && j.to && j.to.length ? pill('area → ' + j.to.join(', '), 'field') : null,
      g.send_mode === 'link' && !j.record ? pill('not linked yet', 'board') : null
    ];
    var acts;
    if (dup && dup.certain) {
      acts = [btn('Note', 'ghost small', function () { noteOn(dup.jobs[0], j); })];
    } else if (g.key === 'install') {
      acts = [installStages(j)];
    } else if (single) {
      var s = toSelect(g, G.to[j.id] || toFor(g), function (v) { G.to[j.id] = v; });
      acts = [s, btn('Send', 'primary small', function () { sendJobs(g, [j.id], s.value); })];
    } else {
      acts = [btn('Send', 'primary small', function () { sendJobs(g, [j.id], to); }),
              btn(G.held[j.id] ? 'Unhold' : 'Hold', 'ghost small', function () { G.held[j.id] = !G.held[j.id]; render(); })];
    }
    return h('article', { class: 'gjob' + (dup && dup.certain ? ' dup' : '') + (G.held[j.id] ? ' held' : '') }, [
      h('div', { class: 'gsel' }, [cb]),
      h('div', { class: 'gmain' }, [
        h('div', { class: 'row-head' }, tags.concat([h('span', { class: 'age', text: U.ageLabel(j.created_at, now) })])),
        h('p', { class: 'issue', text: title }),
        sub ? h('p', { class: 'sub', text: sub }) : null,
        meta ? h('p', { class: 'meta', text: meta }) : null
      ]),
      h('div', { class: 'gact' }, acts)
    ]);
  }

  // install jobs: which stages, who does each; Send goes to the person of the first stage that is not done
  function installStages(j) {
    var cur = G.stages[j.id];
    if (!cur) { cur = (j.stages || []).map(function (s) { return { stage: s.stage, person: s.person || '', status: s.status || 'todo' }; }); G.stages[j.id] = cur; }
    var wrap = h('div', { class: 'istages' });
    STAGES.forEach(function (st) {
      var row = cur.filter(function (x) { return x.stage === st.k; })[0];
      var on = h('input', { type: 'checkbox', 'aria-label': st.l, onchange: function () {
        if (on.checked) cur.push({ stage: st.k, person: '', status: 'todo' });
        else { cur = cur.filter(function (x) { return x.stage !== st.k; }); G.stages[j.id] = cur; }
        render();
      } });
      on.checked = !!row;
      var who = null;
      if (row) {
        var opts = people(STAGE_ROLE[st.k]);
        who = h('select', { 'aria-label': st.l + ' by', onchange: function () { row.person = who.value; render(); } },
          [h('option', { value: '', text: 'who' })].concat(opts.map(function (n) { return h('option', { value: n, text: n }); })));
        if (!row.person && opts.length === 1) row.person = opts[0];
        who.value = row.person || '';
      }
      wrap.appendChild(h('label', { class: 'istage' + (row && row.status === 'done' ? ' done' : '') }, [on, ' ' + st.l + (row && row.status === 'done' ? ' ✓' : '') + ' ', who]));
    });
    var next = cur.filter(function (x) { return x.status !== 'done'; })[0];
    wrap.appendChild(h('div', { class: 'actions' }, [
      btn('Save stages', 'ghost small', function () {
        if (!cur.length) { toast('Pick at least one stage', true); return; }
        act('sj_office_stages_set_v1', { p_by: U.by, p_job: j.id, p_stages: cur }, 'Stages saved').then(function (r) { if (r) load(); });
      }),
      btn(next && next.person ? 'Send to ' + next.person : 'Send', 'primary small', function () {
        if (!cur.length) { toast('Pick at least one stage', true); return; }
        if (!next || !next.person) { toast('Pick who does the first stage', true); return; }
        act('sj_office_stages_set_v1', { p_by: U.by, p_job: j.id, p_stages: cur }, null).then(function (r) { if (r) sendJobs(group('install'), [j.id], next.person); });
      })
    ]));
    return wrap;
  }

  function sendJobs(g, ids, to) {
    if (!ids.length) { toast('Nothing selected', true); return; }
    if (!to) { toast('Pick who goes first', true); return; }
    act('sj_office_send_v2', { p_by: U.by, p_jobs: ids, p_people: [to], p_urgent: false }, null).then(function (r) {
      if (!r) return;
      var bad = (r.results || []).filter(function (x) { return !x.ok; });
      toast((r.sent || 0) + ' sent to ' + to + (bad.length ? ' · ' + bad.length + ' not sent (' + U.errorText(bad[0].error) + ')' : ''), !r.sent);
      ids.forEach(function (id) { delete G.sel[id]; delete G.held[id]; delete G.stages[id]; });
      load();
    });
  }
  function noteOn(openJob, j) {
    U.askReason('Note for the lineman on the job already open: ' + (openJob.issue || openJob.type), 'Add note', function (text) {
      if (!text) return;
      act('sj_office_job_note_v1', { p_by: U.by, p_job: openJob.job_id, p_note: text + ' (from the board: ' + (j.issue || typeWord(j.type)) + ')' }, 'Note added')
        .then(function (r) { if (r) load(); });
    });
  }

  // ---------- Areas board: who belongs to each area; stays the default until changed ----------
  function renderAreas() {
    var box = $('sjo-areas'); clear(box);
    var d = G.data; if (!d || !d.groups_on) return;
    var draft = G.areasDraft;
    if (!draft) { draft = G.areasDraft = {}; (d.areas || []).forEach(function (a) { draft[a.code] = (a.members || []).slice(); }); }
    var linemen = people(['lineman', 'field']);
    function where(n) { var hit = null; Object.keys(draft).forEach(function (c) { if (draft[c].indexOf(n) >= 0) hit = c; }); return hit; }
    (d.areas || []).forEach(function (a) {
      var names = draft[a.code];
      var chips = h('div', { class: 'chips' }, linemen.map(function (n) {
        var at = where(n), here = at === a.code;
        return h('button', { type: 'button', class: 'chip' + (here ? ' on' : '') + (at && !here ? ' offer' : ''),
          title: at && !here ? 'now in ' + at + ' — picking moves them here' : null,
          onclick: function () {
            if (here) names.splice(names.indexOf(n), 1);
            else { if (at) draft[at].splice(draft[at].indexOf(n), 1); names.push(n); }
            renderAreas();
          }, text: n });
      }));
      box.appendChild(h('div', { class: 'area' }, [
        h('h3', {}, [a.code + ' · ' + a.name, h('span', { class: 'count', text: names.length })]),
        chips,
        h('div', { class: 'actions' }, [btn('Save ' + a.name, 'primary small', function () {
          act('sj_office_group_members_v1', { p_by: U.by, p_group: a.code, p_names: names.slice() }, a.name + ' saved')
            .then(function (r) { if (r) { G.areasDraft = null; load(); } });
        })])
      ]));
    });
    box.appendChild(h('p', { class: 'hint', text: 'A person belongs to one area. What you set here stays the default until you change it; the linemen only see the finished job.' }));
  }

  root.SJOfficeGroups = { load: load, open: openGroup };
})(typeof window !== 'undefined' ? window : this);
