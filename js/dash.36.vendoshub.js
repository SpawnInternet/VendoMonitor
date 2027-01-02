/* 🏠 VENDOS HUB — stage 1 (2027-01-02, owner: "Vendo tab when clicked: dashboard … a search bar obvious and centered … tiles … agents
   like a messenger on top that I can reply to, click opens the Agents tab … pretty, modern, all space used, little scrolling")
   While switch spawn_settings.hq_vendos_hub = on (or ?hub=1), the 📟 Vendos hub button opens #panel-vhub instead of the Telegram list:
     · agents strip: the newest agent question or report as a bubble (buttons / Reply), "N more" and a click open the Agents tab
     · one search, centered: sheet name, Telegram name, owner, SpawnFi lane name, VLAN → the vendo card
     · five tiles with one figure each: All vendo records · SpawnFi vendos · Telegram vendos · New installs · Agents → the existing pills
   Reads through the admin gateway only: v_hq_chat_v2, v_hq_agent_cards_v1, v_hq_switches_v1, vendos (count), v_spawnfi_sites_v2, harvest_groups.
   Writes: a button tap → spawn_hq_agent_decide_v1; a reply on a report → spawn_hq_chat_reply_v2 (p_reply_to), as the Chat tab does.
   Switch off → this file draws nothing and the hub button behaves as before. Phones: contact_number never read; nophone() on lane names.
   Stage 2 (2027-01-02 12:15, owner: "reuse December page"): the "All vendo records" tile opens the Dec 28 "Vendos by harvest
   group" page (js/dash.27.vendogroups.js: group cards → rows → card) and the Telegram vendos tile its Telegram list. The hub's own
   copy of that list (built 11:00) was removed the same day so there is ONE group view. Earlier text of that stage, kept for history:
   the tile opened the GROUP LIST inside the hub — one chip per active harvest group
   (group_label, never the collector), the chosen group's vendos as rows: Sheet name · Telegram name · SpawnFi lane · Check · Last harvest.
   "Check" is the saved result of the vendo's latest harvest from the public recon snapshot (recon_cache.json, the same copy the
   Reconciliation screen and the card use) — never a second reconciliation. Tap a row → the vendo card opened on its Reconciliation
   tab (the card's own tab, dash.30/dash.32 rows). A floating 🔍 button on the list brings the hub search back.
   Plan: brain docs/plans/2026-12-30-vendos-hub-agents.md ("Wendell's hub spec"). */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const FORCED = /[?&]hub=1\b/.test(location.search);
  const EVERY = 90 * 1000;
  // The hub shows only the HARVEST agents Wendell described (plan docs/plans/2026-12-30-vendos-hub-agents.md, "More agents"):
  // placer, overdue, newly installed, name matcher, the two harvest auditors, reconciliation, pull-out, end-of-day harvest,
  // income checker, and the two still to build (collector performance, box tracker). GCash, SMS, jobs, pollers stay in Employees.
  const VPANELS = ['vendos', 'newvendos', 'vagents', 'spawnfi', 'vmap-top', 'spawncloud', 'suspicious', 'notsus', 'skipped'];
  const HARVEST = ['vendo_placer', 'overdue', 'newly_installed', 'name_matcher', 'audit_harvest', 'harvest_auditor', 'reconciliation', 'pullout', 'eod_harvest', 'income_checker', 'collector_performance', 'box_tracker'];
  const st = { on: false, installed: false, timer: null, busy: false, at: null, err: null, bubbles: [], more: 0, counts: {}, reply: null, q: '', results: null, searching: false,
                bypass: false, slide: 0, slideTimer: null, expand: null, pick: null, pickQ: '', pickRes: null, field: null, sw: {}, secOpen: {}, keeper: null, lane: null, groups: null, today: null, col: { open: false, win: 'month', data: {}, busy: false, err: null } };
  // The keeper inbox: an owner-only claude.ai page; its Send button wakes the Claude session that watches it (stage C, step 1).
  // The hash only carries "r-<last reply id>-<count>"; the keeper reads the replies themselves from the database.
  const INBOX_URL = 'https://claude.ai/artifact/52a5f9fGvrFBrzU3en73YF';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nophone = s => String(s == null ? '' : s).replace(/\+?\d[\d\s-]{8,}\d/g, m => m.replace(/\D/g, '').length >= 9 ? '' : m).replace(/\s+-\s+-/g, ' -').trim();
  const laneName = site => nophone(String(site || '').replace(/^SpawnFi vendo \d+ - /i, '').split(' - ')[0]).trim();
  const hhmm = () => new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' });
  const ago = iso => { if (!iso) return ''; const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 1 ? 'now' : m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d'; };
  const todayPH = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const icon = id => ((window.employeesChatActions || {}).ICON || {})[id] || (id === 'vendo_placer' ? '🗂' : '🤖');
  const toast = m => { if (typeof window.toast === 'function') window.toast(m); else console.log('[hub]', m); };
  const n = v => (Number(v) || 0).toLocaleString();

  async function get(path, prefer) {
    const h = prefer ? Object.assign({ Prefer: prefer }, H) : H;
    const r = await fetch(SB + '/rest/v1/' + path, { headers: h, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('read ' + r.status);
    if (prefer) { const cr = r.headers.get('content-range') || ''; const m = cr.match(/\/(\d+)$/); return m ? Number(m[1]) : (await r.json()).length; }
    return r.json();
  }
  // col = a column the table/view really has (v_spawnfi_sites_v2 has no id → the SpawnFi tile showed "—" live on 2027-01-02)
  const count = (path, col) => get(path + (path.includes('?') ? '&' : '?') + 'select=' + (col || 'id') + '&limit=1', 'count=exact').catch(() => null);
  async function rpc(fn, body) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.vpRpc === 'function') return window.vpRpc(fn, body);
    const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, H), body: JSON.stringify(body || {}) });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error((j && (j.message || j.error)) || ('HTTP ' + r.status));
    if (j && j.ok === false) throw new Error(j.error || 'refused');
    return j;
  }
  async function pw(what) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.vpPw === 'function') return window.vpPw(what);
    if (typeof window.askAdminPw === 'function') return window.askAdminPw('Enter admin password to ' + what + '.');
    return null;
  }

  // ── read ────────────────────────────────────────────────────────────────────────
  async function refresh() {
    if (!st.on || st.busy) return;
    if (!window.__ADMIN_GW_TOKEN && !FORCED) return;
    st.busy = true;
    const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
    try {
      const [chat, cards, vendos, tg, groups, lanes, lanesFree, fresh, od, ownerReplies, claudeRows] = await Promise.all([
        get('v_hq_chat_v2?role=eq.agent&kind=in.(report,question)&employee_id=in.(' + HARVEST.join(',') + ')&select=id,employee_id,employee,at,day,kind,text,options,status,topic&order=at.desc&limit=30').catch(() => []),
        get('v_hq_agent_cards_v1?employee_id=in.(' + HARVEST.join(',') + ')&select=msg_id&limit=300').catch(() => null),
        count('vendos?status=eq.active'),
        count('vendos?status=eq.active&tg_name=not.is.null'),
        count('harvest_groups?status=eq.active'),
        count('v_spawnfi_sites_v2?vendo_id=not.is.null', 'vlan'),
        count('v_spawnfi_sites_v2?vendo_id=is.null', 'vlan'),
        count('vendos?status=eq.active&created_at=gte.' + encodeURIComponent(since7)),
        get('v_hq_chat_v2?employee_id=eq.overdue&kind=eq.report&select=text,at&order=at.desc&limit=1').catch(() => []),
        get('v_hq_chat_v2?role=eq.owner&topic=eq.reply&employee_id=in.(' + HARVEST.join(',') + ')&select=id,employee_id,employee,at,text,reply_to&order=id.desc&limit=40').catch(() => []),
        get('v_hq_chat_v2?is_claude=eq.true&employee_id=in.(' + HARVEST.join(',') + ')&select=id,employee_id,at,text,reply_to&order=id.desc&limit=60').catch(() => [])
      ]);
      st.overdue = (od && od[0]) || null;
      st.keeper = keeperState(null, ownerReplies, claudeRows);
      const today = todayPH();
      const live = (chat || []).filter(b => b.kind === 'question' ? b.status === 'open' : String(b.day) === today);
      st.bubbles = live.slice(0, 8); st.more = Math.max(0, live.length - st.bubbles.length);
      if (st.slide >= st.bubbles.length) st.slide = 0;
      st.counts = { vendos, tg, groups, lanes, lanesFree, fresh, agents: cards ? cards.length : null };
      st.at = hhmm(); st.err = null;
    } catch (e) { st.err = e.message; console.warn('[hub] read', e.message); }
    st.busy = false;
    if (colOn()) { try { await loadToday(); if (st.col.open) await loadCollectors(); } catch (e) { console.warn('[hub] collectors', e.message); } }
    draw();
  }

  // ── collectors (switch hq_hub_collectors, 2027-01-02: "the collector harvests here also, the daily … add collector performance tab") ──
  // Same rows as Harvest › Records / Performance (the harvests table, is_test excluded); the hub shows them, the Harvest tab owns them.
  const colOn = () => FORCED ? true : ((st.sw || {}).hq_hub_collectors === 'on');
  const php = v => '₱' + Math.round(Number(v) || 0).toLocaleString();
  async function pageAll(path, max) {   // Supabase caps a read at 1,000 rows — page by offset
    const out = []; for (let off = 0; off < (max || 5000); off += 1000) { const rows = await get(path + '&limit=1000&offset=' + off); out.push.apply(out, rows); if (rows.length < 1000) break; } return out;
  }
  async function loadToday() {
    const d = todayPH();
    const rows = await get('harvests?harvest_date=eq.' + d + '&is_test=not.is.true&select=collector,spawn_share,coins_total,created_at,harvested_at,harvest_lat,sheet_name,vendo_name&order=created_at.desc&limit=1000').catch(() => null);
    if (!rows) return;
    const by = {};
    rows.forEach(r => { const c = r.collector || '—'; const b = by[c] || (by[c] = { name: c, n: 0, spawn: 0, coins: 0, gps: 0, last: null, lastV: '' });
      b.n++; b.spawn += Number(r.spawn_share) || 0; b.coins += Number(r.coins_total) || 0; if (r.harvest_lat != null) b.gps++;
      const t = r.harvested_at || r.created_at; if (!b.last || t > b.last) { b.last = t; b.lastV = r.sheet_name || r.vendo_name || ''; } });
    st.today = { day: d, rows: Object.values(by).sort((a, b) => b.spawn - a.spawn), total: rows.length };
  }
  function winRange(w) {
    const t = new Date(Date.now() + 8 * 3600000), y = t.getUTCFullYear(), m = t.getUTCMonth();
    const iso = x => x.toISOString().slice(0, 10);
    if (w === 'last') return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))), label: new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-PH', { month: 'long', timeZone: 'UTC' }) };
    if (w === '90') return { from: iso(new Date(t.getTime() - 90 * 86400000)), to: iso(t), label: 'last 90 days' };
    return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(t), label: t.toLocaleString('en-PH', { month: 'long', timeZone: 'UTC' }) };
  }
  async function loadCollectors(force) {
    const w = st.col.win, c = st.col.data[w];
    if (!force && c && Date.now() - c.at < 5 * 60000) return;
    st.col.busy = true; st.col.err = null; draw();
    try {
      const R = winRange(w), span = '&harvest_date=gte.' + R.from + '&harvest_date=lte.' + R.to;
      const [hv, agr, eod] = await Promise.all([
        pageAll('harvests?is_test=not.is.true' + span + '&select=collector,spawn_share,coins_total,harvest_date,harvest_lat,sheet_name,vendo_name&order=harvest_date.desc', 5000),
        get('vendos?agreement_by=not.is.null&agreement_at=gte.' + R.from + '&agreement_at=lte.' + R.to + 'T23:59:59&select=agreement_by&limit=1000').catch(() => []),
        get('v_hq_chat_v2?employee_id=eq.eod_harvest&role=eq.agent&kind=eq.report&day=gte.' + R.from + '&day=lte.' + R.to + '&select=day,text&order=id.desc&limit=300').catch(() => [])
      ]);
      const by = {};
      const B = name => by[name] || (by[name] = { name, n: 0, spawn: 0, coins: 0, gps: 0, days: new Set(), big: null, agree: 0, absent: new Set() });
      hv.forEach(r => { const b = B(r.collector || '—'); b.n++; b.spawn += Number(r.spawn_share) || 0; b.coins += Number(r.coins_total) || 0; if (r.harvest_lat != null) b.gps++; b.days.add(r.harvest_date);
        const ct = Number(r.coins_total) || 0; if (!b.big || ct > b.big.coins) b.big = { coins: ct, vendo: r.sheet_name || r.vendo_name || '', date: r.harvest_date }; });
      agr.forEach(a => { B(a.agreement_by).agree++; });
      // absent = a weekday the End-of-day agent said "<Name> saved nothing today" (its own rule: usually works this weekday), one per day
      eod.forEach(m => { const re = /([A-Z][\w.\-']+) saved nothing today/g; let k; while ((k = re.exec(String(m.text || '')))) B(k[1]).absent.add(String(m.day)); });
      const rows = Object.values(by).map(b => ({ name: b.name, n: b.n, spawn: b.spawn, coins: b.coins, gps: b.n ? Math.round(100 * b.gps / b.n) : null, days: b.days.size, big: b.big, agree: b.agree, absent: [...b.absent].filter(d => !b.days.has(d)).length }))
        .filter(b => b.n || b.agree || b.absent).sort((a, b) => b.spawn - a.spawn);
      st.col.data[w] = { at: Date.now(), rows, range: R, total: hv.length };
    } catch (e) { st.col.err = e.message; }
    st.col.busy = false; draw();
  }
  function todayBlock() {
    if (!colOn()) return '';
    const t = st.today; if (!t) return '';
    const head = '<div class="vh-td-h"><span>🧺 <b>Harvests today</b><span class="vh-mu"> · ' + (t.total ? t.total + ' saved' : 'none yet') + '</span></span><span class="vh-mu">Records ›</span></div>';
    if (!t.rows.length) return '<button class="vh-td" data-go="records">' + head + '<div class="vh-td-empty">Nobody has saved a harvest yet today.</div></button>';
    return '<button class="vh-td" data-go="records">' + head + t.rows.map(r => '<div class="vh-td-r"><span class="vh-td-n">' + esc(r.name) + '</span><span class="vh-td-c">' + r.n + ' harvest' + (r.n === 1 ? '' : 's') + '</span><span class="vh-td-p">' + php(r.spawn) + '</span>'
      + '<span class="vh-td-s">' + (r.gps ? '📍 ' + r.gps + '/' + r.n : '<span class="vh-amb">📍 no GPS</span>') + ' · ' + (ago(r.last) === 'now' ? 'just now' : 'last ' + esc(ago(r.last)) + ' ago') + (r.lastV ? ' · ' + esc(nophone(r.lastV)) : '') + '</span></div>').join('') + '</button>';
  }
  function collectorsPanel() {
    if (!colOn() || !st.col.open) return '';
    const W = [['month', 'This month'], ['last', 'Last month'], ['90', '90 days']];
    const c = st.col.data[st.col.win];
    let body;
    if (st.col.err) body = '<div class="vh-td-empty vh-amb">Could not read: ' + esc(st.col.err) + '</div>';
    else if (!c) body = '<div class="vh-td-empty">Loading…</div>';
    else if (!c.rows.length) body = '<div class="vh-td-empty">No harvests in ' + esc(c.range.label) + '.</div>';
    else {
      const med = ['🥇', '🥈', '🥉'], top = c.rows[0].spawn || 1;
      body = '<div class="vh-cl-grid">' + c.rows.map((r, i) => '<div class="vh-cl">'
        + '<div class="vh-cl-h"><span class="vh-cl-med">' + (med[i] || '🏅') + '</span><div><div class="vh-cl-n">' + esc(r.name) + '</div><div class="vh-mu">' + r.n + ' harvests · ' + r.days + ' day' + (r.days === 1 ? '' : 's') + ' worked</div></div><div class="vh-cl-p">' + php(r.spawn) + '<small>Spawn share</small></div></div>'
        + '<div class="vh-cl-bar"><i style="width:' + Math.max(3, Math.round(100 * r.spawn / top)) + '%"></i></div>'
        + '<div class="vh-cl-stats">'
        + '<div><b>' + (r.big ? php(r.big.coins) : '—') + '</b><span>biggest box' + (r.big ? ' · ' + esc(nophone(r.big.vendo)) + ' · ' + esc(r.big.date) : '') + '</span></div>'
        + '<div class="' + (r.gps == null ? '' : r.gps >= 50 ? 'vh-g-ok' : 'vh-g-amb') + '"><b>' + (r.gps == null ? '—' : r.gps + '%') + '</b><span>harvests with GPS</span></div>'
        + '<div class="' + (r.agree ? 'vh-g-ok' : '') + '"><b>' + r.agree + '</b><span>agreements signed</span></div>'
        + '<div class="' + (r.absent ? 'vh-g-amb' : 'vh-g-ok') + '"><b>' + r.days + ' / ' + r.absent + '</b><span>days present / absent</span></div>'
        + '</div></div>').join('') + '</div>';
    }
    return '<div class="vh-clp" id="vh-clp"><div class="vh-clp-h"><span>👷 <b>Collectors</b>' + (c ? '<span class="vh-mu"> · ' + esc(c.range.label) + ' · ' + c.total + ' harvests</span>' : '') + '</span>'
      + '<span class="vh-clp-w">' + W.map(w => '<button class="vh-chip' + (w[0] === st.col.win ? ' vh-chip-on' : '') + '" data-cw="' + w[0] + '">' + w[1] + '</button>').join('') + '</span>'
      + '<a href="#" class="vh-link" data-go="perf">Performance tab ›</a><button class="vh-x" data-cclose aria-label="close">✕</button></div>'
      + (st.col.busy ? '<div class="vh-mu" style="font-size:12px;padding:0 4px 6px">reading…</div>' : '')
      + body
      + '<div class="vh-mu vh-clp-f">Absent = a weekday the End-of-day agent said the collector usually works but saved nothing (its own rule). Agreements = signed in this window. Same rows as Harvest › Records and Performance.</div></div>';
  }

  // A reply is "waiting" until a Claude line (meta.claude = true) answers it (reply_to = the reply) or comes later on the same agent.
  function keeperState(_, replies, claude) {
    replies = replies || []; claude = claude || [];
    const answered = new Set(claude.map(c => c.reply_to).filter(Boolean));
    const lastByEmp = {}; claude.forEach(c => { if (!lastByEmp[c.employee_id] || c.id > lastByEmp[c.employee_id]) lastByEmp[c.employee_id] = c.id; });
    const waiting = replies.filter(r => !answered.has(r.id) && !(lastByEmp[r.employee_id] > r.id));
    const last = claude[0] || null;
    return { waiting, lastId: waiting.length ? Math.max.apply(null, waiting.map(r => r.id)) : null, last };
  }
  function keeperBar() {
    const k = st.keeper; if (!k) return '';
    const n = k.waiting.length, href = INBOX_URL + (n ? '#r-' + k.lastId + '-' + n : '');
    const trunc = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t, tm = iso => { try { return new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
    const lastLine = k.last ? '<div class="vh-kb-last"><b>Claude</b> ' + esc(trunc(nophone(k.last.text).replace(/\s+/g, ' '), 110)) + ' <span class="vh-mu">· ' + esc(tm(k.last.at)) + '</span></div>' : '';
    return '<div class="vh-kb' + (n ? ' vh-kb-on' : '') + '"><div class="vh-kb-ico">🤖</div><div class="vh-kb-t"><b>Claude keeper</b><span>'
      + (n ? n + (n === 1 ? ' reply' : ' replies') + ' waiting for Claude' : 'Nothing waiting for Claude') + '</span>' + lastLine + '</div>'
      + '<a class="vh-kb-btn' + (n ? '' : ' vh-kb-quiet') + '" href="' + href + '" target="_blank" rel="noopener">' + (n ? 'Send to Claude ›' : 'Inbox ›') + '</a></div>';
  }
  // ── search ──────────────────────────────────────────────────────────────────────
  async function search(q) {
    q = String(q || '').trim(); st.q = q;
    if (q.length < 2) { st.results = null; draw(); return; }
    st.searching = true; draw();
    const like = encodeURIComponent('*' + q.replace(/[%_,()]/g, ' ') + '*');
    try {
      const [v, l] = await Promise.all([
        get('vendos?status=neq.merged&or=(sheet_name.ilike.' + like + ',tg_name.ilike.' + like + ',owner_name.ilike.' + like + (/^\d+$/.test(q) ? ',vlan.eq.' + q : '') + ')&select=id,sheet_name,tg_name,area,vlan,status,last_harvest_date&order=status.asc,sheet_name.asc&limit=15'),
        get('v_spawnfi_sites_v2?site_name=ilike.' + like + '&select=router_name,vlan,site_name,vendo_id,sheet_name,vendo_area,last_sale&limit=10').catch(() => [])
      ]);
      if (st.q !== q) return;   // a newer search is running
      st.results = { vendos: v || [], lanes: l || [] };
    } catch (e) { st.results = { error: e.message }; }
    st.searching = false; draw();
  }
  async function openCard(id, name, area, recon) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.htShowVendoProfile !== 'function') { toast('Vendo card not loaded yet'); return; }
    await window.htShowVendoProfile(name || ('#' + id), area || null, 'info', id);
    if (recon) {   // the card opens on Info on purpose (owner, 2026-11-26); a hub row tap asks for Reconciliation
      let tries = 0; const t = setInterval(() => {
        const b = Array.from(document.querySelectorAll('.vp-tab')).find(x => (x.getAttribute('onclick') || '').indexOf("'recon'") >= 0);
        if (b && typeof window.vpTab === 'function' && window._vpVendo) { clearInterval(t); window.vpTab('recon', b); }
        else if (++tries > 40) clearInterval(t);
      }, 150);
    }
  }

  // ── the agents strip ────────────────────────────────────────────────────────────
  function openAgents(b) {
    if (b && b.kind === 'report') { if (typeof window.showP === 'function') window.showP('employees', null); return; }
    if (typeof window.showP === 'function') window.showP(window.__hqAgentsOn ? 'vagents' : 'needsyou', null);
  }
  async function tap(b, ans, btn) {
    btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = 'Doing it…';
    try {
      const card = await get('v_hq_agent_cards_v1?msg_id=eq.' + b.id + '&select=topic,vendo_id,vendo,options').then(r => r[0]).catch(() => null);
      let p = null;
      if (card && card.topic === 'placer' && /^\d+$/.test(ans)) {
        const o = (card.options || []).find(x => x && x.v === ans);
        p = await pw('move ' + ((card.vendo || {}).sheet_name || ('#' + card.vendo_id)) + ' to ' + (o ? o.label : ans));
        if (!p) { btn.disabled = false; btn.textContent = ans; draw(); return; }
      }
      let r;
      if (b.topic === 'audit_money') {
        // same as Employees: the label carries the amount the owner confirms; decide refuses if it moved since
        const label = btn.dataset.label || btn.textContent, num = (String(label).match(/₱\s*([\d,]+(?:\.\d+)?)/) || [])[1];
        if (ans === 'charge' && !await confirmBox('💳 Charge as utang', 'Charge ' + String(label).replace(/^\s*Charge\s*/i, '') + ' as utang? Undo: ✕ in the Recon tab.', 'Charge', true)) { btn.disabled = false; draw(); return; }
        r = await rpc('hq_audit_decide', { p_msg: b.id, p_choice: ans, p_note: null, p_expect: ans === 'charge' && num ? Number(num.replace(/,/g, '')) : null });
      } else if (b.topic === 'pullout') {
        r = await rpc('hq_pullout_decide', { p_msg: b.id, p_choice: ans, p_note: null });
      } else if (b.topic === 'newvendo') {
        if (ans === 'create' && !await confirmBox('🆕 New vendo', 'Create a new vendo from this post? It is added as active and joins the first harvest group of its area; move or retire it on the vendo card.', 'Create vendo')) { btn.disabled = false; draw(); return; }
        r = await rpc('hq_newvendo_decide', { p_msg: b.id, p_choice: ans, p_note: null });
      } else {
        r = await rpc('spawn_hq_agent_decide_v1', { p_id: b.id, p_answer: ans, p_note: null, p_pw: p });
      }
      if (r && r.ok === false) throw new Error(r.error || 'refused');
      toast('✅ ' + ((r && (r.ack || r.text)) || 'Done'));
      refresh();
    } catch (e) { toast('Not done: ' + e.message); draw(); }
  }
  async function reply(b, text, btn) {
    text = String(text || '').trim(); if (!text) { toast('Type the reply first'); return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      if (b.kind === 'question') await rpc('spawn_hq_agent_decide_v1', { p_id: b.id, p_answer: null, p_note: text, p_pw: null });
      else await rpc('spawn_hq_chat_reply_v2', { p_reply_to: b.id, p_note: text });
      st.reply = null; toast('💬 Sent'); refresh();
    } catch (e) { toast('Not sent: ' + e.message); draw(); }
  }
  // ── the agents slideshow (owner 2027-01-02: "make the report on agents be like a PPT on the dashboard so I can reply") ──
  function greeting() {
    const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Manila' }));
    const who = String(window.__ADMIN_USER || '').trim(); const name = who ? who.charAt(0).toUpperCase() + who.slice(1) : '';
    return (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (name ? ', ' + esc(name) : '') + '!';
  }
  function hero() {
    const date = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
    return '<div class="vh-hero"><img class="vh-logo" src="icon-192.png" alt=""><div class="vh-hero-t"><div class="vh-hi">' + greeting() + ' <span>👋</span></div><div class="vh-hi-sub">Vendo Monitor · ' + esc(date) + '.</div></div>'
      + '<div class="vh-hero-r"><div class="vh-clock">' + esc(hhmm()) + '</div><span class="vh-chip-w">📟 Vendos</span></div></div>';
  }
  // A report's figures as bars: the first line with 3+ "name number" pairs ("By area: DIPOLOG 34, DAPITAN 31, …",
  // "Groups with most: Dipolog — Group 2 21, …"), or its "Label: 23 · ₱29,676" lines. Nothing is computed; the numbers are the agent's.
  const PAL = ['#1B6BE0', '#7c3aed', '#db2777', '#f59e0b', '#16a34a', '#0ea5e9', '#64748b'];
  function chartOf(text) {
    const lines = String(text || '').split('\n');
    for (const ln of lines) {
      const body = ln.includes(':') ? ln.slice(ln.indexOf(':') + 1) : ln;
      const parts = body.split(/,\s+/).map(p => p.trim()).filter(Boolean);
      const pairs = parts.map(p => { const m = p.match(/^(.+?)\s+(\d[\d,]*)\s*$/); return m ? { label: m[1].replace(/\s*—\s*/g, ' '), v: Number(m[2].replace(/,/g, '')) } : null; });
      if (pairs.length >= 3 && pairs.every(Boolean)) return { title: ln.includes(':') ? ln.slice(0, ln.indexOf(':')).replace(/^[^\w]+/, '').trim() : '', items: pairs.slice(0, 7) };
    }
    const kv = lines.map(ln => { const m = ln.match(/^([A-Za-z][^:]{2,40}?)(?:\s*\(([^)]*)\))?:\s*(\d[\d,]*)\b/); return m ? { label: m[1].trim(), v: Number(m[3].replace(/,/g, '')) } : null; }).filter(Boolean);
    return kv.length >= 2 ? { title: '', items: kv.slice(0, 6) } : null;
  }
  function chartHtml(c) {
    if (!c || !c.items.length) return '';
    const max = Math.max.apply(null, c.items.map(i => i.v)) || 1;
    return '<div class="vh-chart">' + (c.title ? '<div class="vh-chart-t">' + esc(c.title) + '</div>' : '')
      + c.items.map((i, k) => '<div class="vh-bar"><span class="vh-bar-l">' + esc(i.label) + '</span><span class="vh-bar-track"><span class="vh-bar-fill" style="width:' + Math.max(3, Math.round(i.v / max * 100)) + '%;background:' + PAL[k % PAL.length] + '"></span></span><span class="vh-bar-v">' + n(i.v) + '</span></div>').join('') + '</div>';
  }
  function slide(b) {
    const opts = b.kind === 'question' ? (b.options || []).filter(o => o && o.v != null && o.v !== 'skip').slice(0, 4) : [];
    const replying = st.reply === b.id;
    return '<div class="vh-slide" data-open="' + b.id + '">'
      + '<div class="vh-who">' + icon(b.employee_id) + ' <b>' + esc(b.employee || b.employee_id) + '</b><span class="vh-mu"> · ' + (b.kind === 'report' ? 'report · ' : 'question · ') + esc(ago(b.at)) + ' ago</span></div>'
      + '<div class="vh-sbody">' + body(b) + '</div>'
      + '<div class="vh-row">' + actions(b, opts)
      + '<button class="vh-btn" data-reply="' + b.id + '">💬 Reply</button><a href="#" class="vh-link" data-open="' + b.id + '">Open in Agents ›</a></div>'
      + (replying ? '<div class="vh-row"><input class="vh-in" data-rtext="' + b.id + '" placeholder="Your reply…"><button class="vh-btn vh-pri" data-send="' + b.id + '">Send</button><button class="vh-btn" data-rcancel="1">Cancel</button></div>' : '')
      + (st.pick === b.id ? pickBox(b) : '')
      + (st.field === b.id ? '<div class="vh-row vh-noopen"><span class="vh-mu">🛠 Job order for the field:</span><input class="vh-in" data-ftext="' + b.id + '" placeholder="What should the lineman check? (optional)"><button class="vh-btn vh-pri" data-fsend="' + b.id + '">Send to field</button><button class="vh-btn" data-fcancel="1">Cancel</button></div>' : '')
      + '</div>';
  }
  // ── structured cards (stage B, owner 2027-01-02: "check the agents' work in place — link or edit right there") ──
  // The text is the agent's; these only read it into boxes. Nothing is computed.
  const RX_V = /#(\d+)\s+(.+?)\s+·\s+VLAN\s+(\S+)\s+·\s+([A-Z][A-Z ]*?)\s+·\s+card\s+"([^"]*)"(?:\s+·\s+TG\s+"([^"]*)")?/;
  function parseLink(text) {
    const L = String(text || '').split('\n'), out = { best: null, why: '', cands: [], router: '', vlan: '', panel: '' };
    const lm = (L[0] || '').match(/^SpawnFi\s+(\S+)\s+·\s+VLAN\s+(\S+)\s+·\s+panel name\s+"([^"]*)"/); if (lm) { out.router = lm[1]; out.vlan = lm[2]; out.panel = lm[3]; }
    L.forEach(ln => {
      const t = ln.trim(), m = t.match(RX_V);
      if (/^Best match:/.test(t) && m) out.best = { id: m[1], name: m[2], vlan: m[3], area: m[4], card: m[5], tg: m[6] || '' };
      else if (/^\s+#\d+\s/.test(ln) && m) out.cands.push({ id: m[1], name: m[2], vlan: m[3], area: m[4], sim: (t.match(/\(sim ([\d.]+)/) || [])[1] || '' });
      else if (!out.why && /VLAN|match|names/i.test(t) && !/^(Best match|SpawnFi|Other candidates|Is this)/.test(t)) out.why = t;
    });
    out.score = (out.why.match(/\(([\d.]+)\)/) || [])[1] || '';
    return out;
  }
  function parsePost(text) {
    const f = { lines: [] }; let after = false;
    String(text || '').split('\n').forEach(ln => {
      const m = ln.match(/^\s*(Name|Address|Server|vlan ID|Installer|Date Installed|Note|GPS|Read as)\s*:\s*(.*)$/i);
      if (m) { f[m[1].toLowerCase().replace(/\s+/g, '_')] = m[2].trim(); if (/^read as/i.test(m[1])) after = true; }
      else if (after && ln.trim() && !/^What should/i.test(ln.trim())) f.lines.push(ln.trim());
    });
    const p = String(text || '').match(/^SPAWN VENDO post by (.+?) \((.+?)\)/); if (p) { f.poster = p[1]; f.posted = p[2]; }
    return f;
  }
  // A report read into blocks: a line that ends with ":" followed by "• …" lines is a section (its count from "(N"); every other
  // line is a paragraph. A row's name = the part before " (" / " - " / ": " / " ₱", or the bracket content for "Router VLAN n (Name - …)".
  function parseReport(text) {
    const L = String(text || '').split('\n'), out = []; let sec = null;
    L.forEach(ln => {
      const t = ln.trim();
      if (!t) { sec = null; return; }
      if (/^[•\-]\s/.test(t) || t === '(none)') {
        if (!sec) { sec = { type: 'sec', title: '', count: null, items: [] }; out.push(sec); }
        if (t !== '(none)') sec.items.push(rowOf(t.replace(/^[•\-]\s*/, '')));
        return;
      }
      if (/:$/.test(t)) { sec = { type: 'sec', title: t.replace(/:$/, ''), count: (t.match(/\((\d+)/) || [])[1] || null, items: [] }; out.push(sec); return; }
      sec = null; out.push({ type: 'p', text: t });
    });
    return out.filter(b => b.type === 'p' || b.items.length || b.title);
  }
  function rowOf(raw) {
    let name = raw, lane = raw.match(/^(Spawnfi-\S+|SpawnFi-\S+)\s+VLAN\s+(\d+)\s*\((.+)\)\s*$/i);
    if (lane) name = lane[3];
    if (/^#\d+/.test(name)) return { raw, name: '', meta: raw };
    name = name.split(/\s+\(|\s+-\s+|:\s|\s+—\s+|\s+₱|\s+·\s/)[0].trim();
    const meta = raw.slice(raw.indexOf(name) + name.length).replace(/^[\s:—·-]+/, '').trim();
    return { raw, name: name.length >= 3 ? name : '', meta: lane ? (lane[1].replace(/^spawnfi-/i, '') + ' VLAN ' + lane[2] + ' · ' + meta) : meta };
  }
  const tone = t => /^(🔴|⛔)/.test(t) ? 'red' : /^(⚠|🟠|📡|🕒)/.test(t) ? 'amb' : /^✅/.test(t) ? 'ok' : /^ℹ/.test(t) ? 'inf' : /^[A-Z][A-Z ]+(\(\d+\))?$/.test(t) ? 'head' : '';
  function reportHtml(b) {
    const blocks = parseReport(nophone(b.text)); if (!blocks.length) return '';
    const recon = /income|short|harvest/i.test(b.employee_id || '');
    return '<div class="vh-rep-body vh-noopen">' + blocks.map((k, bi) => {
      if (k.type === 'p') return '<div class="vh-p vh-p-' + tone(k.text) + '">' + esc(k.text) + '</div>';
      const key = b.id + ':' + bi, open = !!st.secOpen[key], rows = open ? k.items : k.items.slice(0, 5), hid = k.items.length - rows.length;
      return '<div class="vh-sec">' + (k.title ? '<div class="vh-sec-h"><span>' + esc(k.title.replace(/\s*\(\d+[^)]*\)/, '')) + '</span>' + (k.count ? '<span class="vh-cnt">' + esc(k.count) + '</span>' : '') + '</div>' : '')
        + (k.items.length ? rows.map(r => '<div class="vh-it' + (r.name ? '' : ' vh-it-plain') + '">' + (r.name ? '<span class="vh-it-n">' + esc(r.name) + '</span><span class="vh-it-m">' + esc(r.meta) + '</span><button class="vh-it-go" data-find="' + esc(r.name) + '" data-recon="' + (recon ? 1 : 0) + '" title="Open the vendo card">Open ›</button>' : '<span class="vh-it-m">' + esc(r.raw) + '</span>') + '</div>').join('') : '<div class="vh-mu">none</div>')
        + (hid > 0 ? '<a href="#" class="vh-more" data-sec="' + esc(key) + '">+' + hid + ' more</a>' : open && k.items.length > 5 ? '<a href="#" class="vh-more" data-sec="' + esc(key) + '">show less</a>' : '')
        + '</div>';
    }).join('') + '</div>' + chartHtml(chartOf(b.text));
  }
  // Open ›: one matching vendo → its card straight away (Recon tab for money reports); several or none → the hub search with the name
  async function findVendo(name, recon, btn) {
    btn.disabled = true; btn.textContent = '…';
    try {
      const like = encodeURIComponent('*' + name.replace(/[%_,()*]/g, ' ') + '*');
      const v = await get('vendos?status=neq.merged&or=(sheet_name.ilike.' + like + ',tg_name.ilike.' + like + ',owner_name.ilike.' + like + ')&select=id,sheet_name,tg_name,area&limit=3');
      if (v && v.length === 1) { openCard(v[0].id, v[0].sheet_name || v[0].tg_name, v[0].area, recon); return; }
      const q = document.getElementById('vh-q'); if (q) { q.value = name; q.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      search(name);
    } catch (e) { toast('Search failed: ' + e.message); }
    finally { btn.disabled = false; btn.textContent = 'Open ›'; }
  }
  const short = s => String(s || '').replace(/\s*piso\s*wifi\s*$/i, '').trim() || s;
  function plainText(b) {
    const t = nophone(b.text), long = t.length > 380 && st.expand !== b.id, shown = long ? t.slice(0, 380).replace(/\s+\S*$/, '') + '…' : t;
    return '<div class="vh-stext' + (b.kind === 'report' || t.length > 140 ? ' vh-rep' : '') + '">' + esc(shown) + (long ? ' <a href="#" class="vh-more" data-expand="' + b.id + '">more</a>' : '') + '</div>' + (b.kind === 'report' ? chartHtml(chartOf(t)) : '');
  }
  function reportOrText(b) { if (b.kind !== 'report') return plainText(b); const h = reportHtml(b); return h || plainText(b); }
  function body(b) {
    if (b.kind === 'question' && b.topic === 'spawnfi_link') {
      const p = parseLink(b.text); if (!p.best) return plainText(b);
      return '<div class="vh-struct vh-noopen"><div class="vh-two">'
        + '<div class="vh-box"><div class="vh-box-t">📶 Lane with no vendo</div><div class="vh-box-b">' + esc(laneName(p.panel) || p.panel) + '</div><div class="vh-mu">' + esc(String(p.router).replace(/^spawnfi-/i, '')) + ' · VLAN ' + esc(p.vlan) + '</div></div>'
        + '<div class="vh-box"><div class="vh-box-t">Best match' + (p.score ? ' · score ' + esc(p.score) : '') + '</div><div class="vh-box-b">' + esc(p.best.name) + '</div><div class="vh-mu">#' + esc(p.best.id) + ' · ' + esc(p.best.area) + ' · VLAN ' + esc(p.best.vlan) + (p.best.tg ? ' · 📟 ' + esc(p.best.tg) : '') + '</div></div></div>'
        + (p.why ? '<div class="vh-why">' + esc(p.why) + '</div>' : '')
        + (p.cands.length ? '<details class="vh-cands"><summary>' + p.cands.length + ' more candidate' + (p.cands.length === 1 ? '' : 's') + ' — tap one to link it</summary>'
            + p.cands.map(c => '<button class="vh-cand" data-pick="' + esc(c.id) + '" data-id="' + b.id + '" data-label="' + esc(c.name) + '">#' + esc(c.id) + ' ' + esc(c.name) + ' <span class="vh-mu">· ' + esc(c.area) + ' · VLAN ' + esc(c.vlan) + (c.sim ? ' · ' + esc(c.sim) : '') + '</span></button>').join('') + '</details>' : '')
        + '</div>';
    }
    if (b.kind === 'question' && b.topic === 'newvendo') {
      const p = parsePost(b.text); if (!p.name) return plainText(b);
      const F = [['Address', p.address], ['Server · VLAN', [p.server, p.vlan_id ? 'VLAN ' + p.vlan_id : ''].filter(Boolean).join(' · ')], ['Installer', p.installer], ['Installed', p.date_installed], ['Note', p.note]].filter(x => x[1]);
      return '<div class="vh-struct vh-noopen"><div class="vh-box-t">🆕 New vendo post' + (p.poster ? ' by ' + esc(nophone(p.poster)) : '') + (p.posted ? ' · ' + esc(p.posted) : '') + '</div>'
        + '<div class="vh-post-name">' + esc(nophone(p.name)) + '</div>'
        + '<div class="vh-fields">' + F.map(x => '<div class="vh-f"><span class="vh-f-k">' + esc(x[0]) + '</span><span class="vh-f-v">' + esc(nophone(x[1])) + '</span></div>').join('') + '</div>'
        + (p.gps && /^https?:\/\//.test(p.gps) ? '<a class="vh-chip vh-gps" href="' + esc(p.gps) + '" target="_blank" rel="noopener">📍 Open GPS</a>' : '')
        + (p.read_as ? '<div class="vh-why">Read as: ' + esc(nophone(p.read_as)) + (p.lines.length ? ' · ' + esc(p.lines.join(' ')) : '') + '</div>' : '')
        + '</div>';
    }
    return reportOrText(b);
  }
  // buttons per kind; the decide function each one reaches is chosen in tap()
  const LBL = { create: 'Create vendo', merge: 'Same vendo', ignore: 'Ignore', flag: 'Flag for pull-out', active: "It's still there", apply: 'Yes', no: 'No' };
  function actions(b, opts) {
    let h = '';
    if (b.kind === 'question' && b.topic === 'spawnfi_link') {
      const p = parseLink(b.text);
      h += '<button class="vh-btn vh-pri" data-tap="apply" data-id="' + b.id + '">🔗 Link to ' + esc(short(p.best ? p.best.name : 'this vendo')) + '</button>'
         + '<button class="vh-btn" data-tap="no" data-id="' + b.id + '">Not this one</button>'
         + '<button class="vh-btn" data-pickopen="' + b.id + '">🔎 Pick another vendo…</button>';
    } else {
      h += opts.map(o => '<button class="vh-btn vh-pri" data-tap="' + esc(o.v) + '" data-id="' + b.id + '">' + esc(o.label || LBL[o.v] || o.v) + '</button>').join('');
    }
    if (b.kind === 'question' && st.sw.hq_send_to_field === 'on') h += '<button class="vh-btn" data-field="' + b.id + '">🛠 Send to field</button>';
    return h;
  }
  function pickBox(b) {
    const R = st.pickRes;
    return '<div class="vh-pick vh-noopen"><div class="vh-row"><input class="vh-in" data-ptext="' + b.id + '" placeholder="Sheet name, Telegram name, owner or #id…" value="' + esc(st.pickQ) + '" autocomplete="off"><button class="vh-btn" data-pcancel="1">Cancel</button></div>'
      + (st.pickQ.length < 2 ? '' : !R ? '<div class="vh-mu">Searching…</div>' : !R.length ? '<div class="vh-mu">Nothing called "' + esc(st.pickQ) + '".</div>'
        : '<div class="vh-row">' + R.map(v => '<button class="vh-cand" data-pick="' + v.id + '" data-id="' + b.id + '" data-label="' + esc(v.sheet_name || v.tg_name || '') + '">#' + v.id + ' ' + esc(v.sheet_name || v.tg_name || '') + ' <span class="vh-mu">· ' + esc(v.area || '') + ' · VLAN ' + esc(v.vlan == null ? '—' : v.vlan) + '</span></button>').join('') + '</div>')
      + '</div>';
  }
  async function pickSearch(q) {
    st.pickQ = q = String(q || '').trim(); st.pickRes = null; draw();
    if (q.length < 2) return;
    try {
      const qq = encodeURIComponent('*' + q.replace(/[%,()*]/g, ' ') + '*');
      const or = /^#?\d+$/.test(q) ? 'or=(id.eq.' + q.replace('#', '') + ',vlan.eq.' + q.replace('#', '') + ')' : 'or=(sheet_name.ilike.' + qq + ',tg_name.ilike.' + qq + ',owner_name.ilike.' + qq + ')';
      const rows = await get('vendos?select=id,sheet_name,tg_name,area,vlan&status=eq.active&' + or + '&order=sheet_name&limit=6');
      if (st.pickQ === q) { st.pickRes = rows || []; draw(); }
    } catch (e) { st.pickRes = []; toast('Search failed: ' + e.message); draw(); }
  }
  const confirmBox = async (title, text, ok, danger) => typeof window.askConfirm === 'function' ? window.askConfirm({ title, body: esc(text), ok, danger: !!danger }) : confirm(text);
  async function pick(b, id, label, btn) {
    if (!await confirmBox('🔗 Link this lane', 'Link the lane to #' + id + ' ' + label + '? Its SpawnFi sales then count for that vendo.', 'Link it')) return;
    btn.disabled = true; btn.textContent = 'Linking…';
    try { const r = await rpc('spawn_hq_agent_decide_v1', { p_id: b.id, p_answer: 'typed', p_note: '#' + id, p_pw: null }); toast('✅ ' + ((r && (r.ack || r.text)) || 'Done')); st.pick = null; refresh(); }
    catch (e) { toast('Not done: ' + e.message); draw(); }
  }
  async function sendField(b, note, btn) {
    btn.disabled = true; btn.textContent = 'Sending…';
    try { const r = await rpc('spawn_hq_send_to_field_v1', { p_msg: b.id, p_note: String(note || '').trim() || null }); toast('🛠 ' + ((r && r.ack) || 'Job order made')); st.field = null; refresh(); }
    catch (e) { toast('Not sent: ' + e.message); draw(); }
  }
  function show() {
    if (!st.at) return '<div class="vh-show"><div class="vh-show-h">🤖 <b>Agents</b></div><div class="vh-empty">Loading…</div></div>';
    const B = st.bubbles, n0 = B.length;
    if (!n0) return '<div class="vh-show" data-open="0"><div class="vh-show-h">🤖 <b>Agents</b><span class="vh-mu"> · checked ' + esc(st.at) + '</span><a href="#" class="vh-link" data-open="0">Open ›</a></div><div class="vh-empty">✅ Nothing waiting for you. Reports will show here as the agents send them.</div></div>';
    const i = Math.min(st.slide, n0 - 1), b = B[i];
    const dots = B.map((_, k) => '<button class="vh-dot' + (k === i ? ' vh-on' : '') + '" data-slide="' + k + '" aria-label="slide ' + (k + 1) + '"></button>').join('');
    return '<div class="vh-show"><div class="vh-show-h">🤖 <b>Agents</b><span class="vh-mu"> · ' + (i + 1) + ' of ' + n0 + (st.more ? ' · ' + st.more + ' more' : '') + '</span><a href="#" class="vh-link" data-open="0">Open ›</a></div>'
      + slide(b)
      + '<div class="vh-show-f"><button class="vh-arr" data-slide="' + ((i - 1 + n0) % n0) + '" aria-label="previous">‹</button><div class="vh-dots">' + dots + '</div><button class="vh-arr" data-slide="' + ((i + 1) % n0) + '" aria-label="next">›</button></div></div>';
  }
  function strip() { return show(); }
  // the pages the hidden pills strip used to reach — small chips, same showP as before
  function more() {
    const M = [['vmap-top', '📍 Map'], ['spawncloud', '☁ Cloud'], ['suspicious', '⚠️ Suspicious'], ['notsus', '✅ Not Sus'], ['skipped', '⏭ Skipped']];
    return '<div class="vh-more-row"><span class="vh-mu">More</span>' + M.map(m => '<button class="vh-chip" data-go="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>';
  }
  // Overdue by area — the Overdue agent's own figures ("By area: DIPOLOG 34, …"); a tap opens Harvest › Overdue (the page that owns it)
  function overdueBlock() {
    const o = st.overdue; if (!o) return '';
    const m = String(o.text || '').match(/(\d[\d,]*)\s+overdue/i), total = m ? m[1] : '';
    const c = chartOf(o.text); if (!c || !/area/i.test(c.title)) return '';
    return '<button class="vh-od" data-go="overdue"><div class="vh-od-h"><span>⏳ <b>Overdue by area</b>' + (total ? ' · ' + esc(total) : '') + '</span><span class="vh-mu">' + esc(ago(o.at)) + ' ago · open ›</span></div>' + chartHtml({ title: '', items: c.items.slice(0, 6) }) + '</button>';
  }

  // ── app tiles, Finance-home style ───────────────────────────────────────────────
  function tile(go, ic, title, big, sub, tone, grad) {
    return '<button class="vh-app" data-go="' + go + '"><span class="vh-app-ic" style="background:' + grad + '">' + ic + '</span><span class="vh-app-t">' + title + '</span>'
      + '<span class="vh-app-n">' + (big == null ? '—' : n(big)) + '</span><span class="vh-app-s' + (tone ? ' vh-' + tone : '') + '">' + sub + '</span></button>';
  }
  // Overdue vendos: the Overdue agent's own numbers ("N overdue against their own cycle", "still online (M)"); tap → Harvest › Overdue
  function overdueTile() {
    const o = st.overdue, t = String((o && o.text) || '');
    const m = t.match(/(\d[\d,]*)\s+overdue/i), on = t.match(/still online\s*\((\d+)\)/i);
    const big = m ? Number(m[1].replace(/,/g, '')) : null;
    return tile('overdue', '⏳', 'Overdue vendos', big, big == null ? (o ? 'no count in the last report' : '') : on ? on[1] + ' online over 60 days' : 'against their own cycle', big ? 'amb' : 'ok', 'linear-gradient(135deg,#f97316,#dc2626)');
  }
  function tiles() {
    const c = st.counts;
    return '<div class="vh-apps">'
      + tile('groups', '🗂', 'All vendo records', c.vendos, (c.groups == null ? '' : c.groups + ' harvest groups'), '', 'linear-gradient(135deg,#1B6BE0,#7c3aed)')
      + tile('spawnfi', '📶', 'SpawnFi vendos', c.lanes, c.lanesFree ? c.lanesFree + ' lane' + (c.lanesFree === 1 ? '' : 's') + ' with no vendo' : 'every lane has a vendo', c.lanesFree ? 'amb' : 'ok', 'linear-gradient(135deg,#7c3aed,#db2777)')
      + tile('vendos', '📟', 'Telegram vendos', c.tg, c.vendos != null && c.tg != null ? (c.vendos - c.tg) + ' with no Telegram' : '', '', 'linear-gradient(135deg,#0ea5e9,#1B6BE0)')
      + tile('newvendos', '🆕', 'New installs', c.fresh, 'last 7 days', '', 'linear-gradient(135deg,#16a34a,#0ea5e9)')
      + tile('vagents', '🤖', 'Agents', c.agents, c.agents == null ? '' : c.agents ? 'to decide' : 'nothing waiting', c.agents ? 'acc' : 'ok', 'linear-gradient(135deg,#f59e0b,#db2777)')
      + overdueTile()
      + (colOn() ? tile('collectors', '👷', 'Collectors', st.today ? st.today.rows.length : null, st.today ? (st.today.total ? st.today.total + ' harvests today' : 'nobody yet today') : '', '', 'linear-gradient(135deg,#0d9488,#1B6BE0)') : '')
      + '</div>';
  }

  // ── results ─────────────────────────────────────────────────────────────────────
  function results() {
    if (st.q.length < 2) return '';
    if (st.searching && !st.results) return '<div class="vh-res vh-mu">Searching…</div>';
    const r = st.results; if (!r) return '';
    if (r.error) return '<div class="vh-res vh-amb">Search failed: ' + esc(r.error) + '</div>';
    if (!r.vendos.length && !r.lanes.length) return '<div class="vh-res vh-mu">Nothing called "' + esc(st.q) + '" — try part of the name, or the VLAN number.</div>';
    const v = r.vendos.map(x => '<div class="vh-hit" data-hit="' + x.id + '" data-name="' + esc(x.sheet_name || x.tg_name || '') + '" data-area="' + esc(x.area || '') + '">'
      + '<span class="vh-hname">' + esc(x.sheet_name || '(no sheet name)') + '</span>'
      + '<span class="vh-mu">📟 ' + esc(x.tg_name || '—') + ' · ' + esc(x.area || '') + ' · VLAN ' + esc(x.vlan == null ? '—' : x.vlan) + (x.status !== 'active' ? ' · ' + esc(x.status) : '') + '</span>'
      + '<span class="vh-mu">last harvest ' + esc(x.last_harvest_date || '—') + '</span></div>').join('');
    const l = r.lanes.map(x => '<div class="vh-hit' + (x.vendo_id ? '' : ' vh-free') + '"' + (x.vendo_id ? ' data-hit="' + x.vendo_id + '" data-name="' + esc(x.sheet_name || '') + '" data-area="' + esc(x.vendo_area || '') + '"' : '') + '>'
      + '<span class="vh-hname">📶 ' + esc(laneName(x.site_name)) + '</span>'
      + '<span class="vh-mu">' + esc(String(x.router_name || '').replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(x.vlan) + ' · ' + (x.vendo_id ? 'vendo ' + esc(x.sheet_name || ('#' + x.vendo_id)) : '<span class="vh-amb">no vendo linked</span>') + '</span>'
      + (x.vendo_id ? '' : '<span class="vh-lane-acts vh-noopen"><button class="vh-btn vh-pri" data-lane="link" data-router="' + esc(x.router_name) + '" data-vlan="' + esc(x.vlan) + '">🔗 Link to vendo…</button><button class="vh-btn" data-lane="create" data-router="' + esc(x.router_name) + '" data-vlan="' + esc(x.vlan) + '">➕ Create vendo</button></span>')
      + '</div>' + lanePanel(x)).join('');
    return '<div class="vh-res">' + v + l + '</div>';
  }

  // ── lane → vendo (stage 1, owner 2027-01-02: "make it easy") ─────────────────────
  // Link = the card's own spawn_card_spawnfi_set (admin password + guard against a lane linked elsewhere; Undo stays on the card).
  // Create = spawn_log_install_v5, the Harvest tab's install function: vendo + SpawnFi lane in one transaction, prefilled from the lane.
  const AREAS = { 'Spawnfi-Dapitan': ['DAPITAN'], 'SpawnFi-Sinaman': ['SINAMAN'], 'Spawnfi-Sindangan': ['SINDANGAN'], 'Spawnfi-Dicayas': ['DIPOLOG', 'POLANCO', 'ROXAS', 'KATIPUNAN', 'MIX AREAS'] };
  const laneKey = x => x.router_name + '/' + x.vlan;
  function lanePanel(x) {
    const L = st.lane; if (!L || L.key !== laneKey(x)) return '';
    if (L.mode === 'link') {
      const res = L.res;
      return '<div class="vh-lane vh-noopen"><div class="vh-lane-h"><b>Link ' + esc(laneName(x.site_name)) + '</b> <span class="vh-mu">· ' + esc(String(x.router_name).replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(x.vlan) + ' → which vendo record?</span><button class="vh-x" data-lcancel="1">✕</button></div>'
        + '<input class="vh-ltext" data-ltext="1" placeholder="Sheet name, Telegram name or owner — the old JuanFi record" value="' + esc(L.q || '') + '" autocomplete="off">'
        + (L.busy ? '<div class="vh-mu">Searching…</div>' : res == null ? '<div class="vh-mu">Type at least 2 letters.</div>' : !res.length ? '<div class="vh-mu">No record called that. Try part of the name, or use Create vendo.</div>'
          : res.map(v => '<button class="vh-lrow" data-lpick="' + v.id + '" data-label="' + esc(v.sheet_name || v.tg_name || ('#' + v.id)) + '"><span class="vh-lname">' + esc(v.sheet_name || '(no sheet name)') + '</span><span class="vh-mu">📟 ' + esc(v.tg_name || '—') + ' · ' + esc(v.area || '') + ' · VLAN ' + esc(v.vlan == null ? '—' : v.vlan) + (v.server_name ? ' · ' + esc(v.server_name) : '') + (v.status !== 'active' ? ' · ' + esc(v.status) : '') + '</span><span class="vh-lgo">Link ›</span></button>').join(''))
        + '</div>';
    }
    const F = L.form, areas = AREAS[x.router_name] || ['DAPITAN', 'DIPOLOG', 'SINDANGAN', 'SINAMAN', 'POLANCO', 'ROXAS'];
    const groups = (st.groups || []).filter(g => !F.area || String(g.area || '').toUpperCase() === F.area);
    const fld = (k, label, inner) => '<label class="vh-lf"><span>' + label + '</span>' + inner + '</label>';
    return '<div class="vh-lane vh-noopen"><div class="vh-lane-h"><b>Create vendo</b> <span class="vh-mu">· from ' + esc(String(x.router_name).replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(x.vlan) + '</span><button class="vh-x" data-lcancel="1">✕</button></div>'
      + '<div class="vh-lform">'
      + fld('sheet', 'Sheet name', '<input data-lf="sheet" value="' + esc(F.sheet) + '">')
      + fld('area', 'Area', '<select data-lf="area">' + areas.map(a => '<option' + (a === F.area ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select>')
      + fld('addr', 'Address', '<input data-lf="addr" value="' + esc(F.addr) + '">')
      + fld('group', 'Harvest group', '<select data-lf="group"><option value="">— pick the group —</option>' + groups.map(g => '<option value="' + g.id + '"' + (String(g.id) === String(F.group) ? ' selected' : '') + '>' + esc(g.group_label) + '</option>').join('') + '</select>')
      + fld('by', 'Installed by', '<input data-lf="by" list="vh-installers" value="' + esc(F.by) + '"><datalist id="vh-installers">' + (st.installers || []).map(i => '<option value="' + esc(i) + '">').join('') + '</datalist>')
      + fld('date', 'Install date', '<input type="date" data-lf="date" value="' + esc(F.date) + '">')
      + fld('notes', 'Notes', '<input data-lf="notes" placeholder="e.g. old JuanFi vendo moved to SpawnFi" value="' + esc(F.notes) + '">')
      + '</div><div class="vh-mu" style="font-size:12px">Server ' + esc(x.router_name) + ' · VLAN ' + esc(x.vlan) + ' · no Telegram · the lane is linked in the same save. Keys and GPS: on the card afterwards.</div>'
      + '<div class="vh-row"><button class="vh-btn vh-pri" data-lsave="1"' + (L.busy ? ' disabled' : '') + '>' + (L.busy ? 'Saving…' : '✓ Create and link') + '</button><button class="vh-btn" data-lcancel="1">Cancel</button>' + (L.err ? '<span class="vh-amb">' + esc(L.err) + '</span>' : '') + '</div></div>';
  }
  function laneOpen(x, mode) {
    clearTimeout(st.slideTimer);
    const site = String(x.site_name || ''), parts = site.replace(/^SpawnFi vendo \d+ - /i, '').split(' - ');
    st.lane = { key: laneKey(x), x, mode, q: '', res: null, busy: false, err: '',
      form: { sheet: laneName(site), area: (AREAS[x.router_name] || [''])[0] || '', addr: nophone(parts.slice(1).join(' - ')).trim(), group: '', by: '', date: todayPH(), notes: '' } };
    draw();
    if (mode === 'create' && !st.groups) loadGroups();
    const i = document.querySelector('[data-ltext]'); if (i) i.focus();
  }
  async function loadGroups() {
    try {
      const [g, ins] = await Promise.all([
        get('harvest_groups?status=eq.active&select=id,group_label,area&order=area,group_label&limit=200'),
        get('vendo_installs?installed_by=not.is.null&select=installed_by&order=created_at.desc&limit=150').catch(() => [])
      ]);
      st.groups = g || []; st.installers = Array.from(new Set((ins || []).map(r => r.installed_by).filter(Boolean)));
    } catch (e) { st.groups = []; }
    draw();
  }
  async function laneSearch(q) {
    const L = st.lane; if (!L) return; L.q = q = String(q || '').trim();
    if (q.length < 2) { L.res = null; draw(); return; }
    L.busy = true; draw();
    const like = encodeURIComponent('*' + q.replace(/[%_,()*]/g, ' ') + '*');
    try {
      const v = await get('vendos?status=neq.merged&or=(sheet_name.ilike.' + like + ',tg_name.ilike.' + like + ',owner_name.ilike.' + like + (/^\d+$/.test(q) ? ',vlan.eq.' + q + ',id.eq.' + q : '') + ')&select=id,sheet_name,tg_name,area,vlan,server_name,status&order=status,sheet_name&limit=8');
      if (st.lane !== L || L.q !== q) return;
      L.res = v || [];
    } catch (e) { L.res = []; L.err = e.message; }
    L.busy = false; draw();
  }
  async function laneLink(id, label) {
    const L = st.lane; if (!L) return; const x = L.x;
    const ok = await confirmBox('Link this lane?', String(x.router_name).replace(/^spawnfi-/i, '') + ' VLAN ' + x.vlan + ' (' + laneName(x.site_name) + ') → vendo ' + label + ' (#' + id + '). Its SpawnFi sales count for this vendo from now on. Undo on the vendo card.', 'Link');
    if (!ok) return;
    const pw = typeof window.askAdminPw === 'function' ? await window.askAdminPw('Enter admin password to link the SpawnFi lane.') : null;
    if (pw === null) return;
    try {
      await rpc('spawn_card_spawnfi_set', { p_vendo_id: Number(id), p_router: x.router_name, p_vlan: Number(x.vlan), p_pw: pw });
      toast('Linked ' + String(x.router_name).replace(/^spawnfi-/i, '') + ' VLAN ' + x.vlan + ' → ' + label);
      st.lane = null; search(st.q);
    } catch (e) { if (/password/i.test(e.message) && typeof window.markAdminPwWrong === 'function') window.markAdminPwWrong(); toast('Not linked: ' + e.message); }
  }
  async function laneCreate() {
    const L = st.lane; if (!L || L.busy) return; const x = L.x, F = L.form;
    const miss = !F.sheet.trim() ? 'Sheet name' : !F.area ? 'Area' : !F.group ? 'Harvest group' : !F.date ? 'Install date' : '';
    if (miss) { L.err = miss + ' is needed.'; draw(); return; }
    const ok = await confirmBox('Create this vendo?', F.sheet.trim() + ' · ' + F.area + ' · ' + ((st.groups || []).filter(g => String(g.id) === String(F.group)).map(g => g.group_label)[0] || '') + '. Server ' + x.router_name + ' · VLAN ' + x.vlan + ', lane linked in the same save.', 'Create');
    if (!ok) return;
    L.busy = true; L.err = ''; draw();
    try {
      const r = await rpc('spawn_log_install_v5', {
        p_sheet_name: F.sheet.trim(), p_area: F.area, p_tg_name: null, p_no_tg: true, p_vlan: Number(x.vlan), p_group_id: Number(F.group),
        p_installed_by: F.by.trim() || null, p_install_date: F.date, p_key_coin_original: false, p_key_coin_duplicate: false, p_key_board: false,
        p_notes: F.notes.trim() || null, p_existing_vendo_id: null, p_server_name: x.router_name, p_address: F.addr.trim() || null,
        p_spawnfi_router: x.router_name, p_spawnfi_vlan: Number(x.vlan), p_auto_fobs: false, p_fob_codes: {}, p_key_colors: {} });
      const vid = r && (r.vendo_id || (r.vendo && r.vendo.id) || r.id);
      toast('Created ' + F.sheet.trim() + (vid ? ' (#' + vid + ')' : '') + ' and linked the lane');
      st.lane = null; search(st.q);
      if (vid) openCard(Number(vid), F.sheet.trim(), F.area, false);
    } catch (e) { L.busy = false; L.err = e.message; draw(); }
  }
  function html() {
    return '<div class="vh-wrap">' + hero()
      + '<div class="vh-cols"><div class="vh-col-l">' + show() + keeperBar() + todayBlock() + '</div>'
      + '<div class="vh-col-r"><div class="vh-search"><span class="vh-sico">🔎</span><input id="vh-q" class="vh-q" placeholder="Search any vendo — sheet name, Telegram name, owner, SpawnFi lane, VLAN" value="' + esc(st.q) + '" autocomplete="off"></div>'
      + results() + overdueBlock() + tiles() + more() + '</div></div>' + collectorsPanel()
      + '<div class="vh-foot">' + (st.err ? '<span class="vh-amb">' + esc(st.err) + '</span> · ' : '') + (st.at ? 'refreshed ' + esc(st.at) : '') + '</div></div>';
  }
  function draw() {
    const host = document.getElementById('vhub-host'); if (!host) return;
    const active = document.activeElement, keep = active && active.id === 'vh-q' ? { s: active.selectionStart, e: active.selectionEnd } : null;
    const keepL = active && (active.dataset.ltext || active.dataset.lf) ? { sel: active.dataset.ltext ? '[data-ltext]' : '[data-lf="' + active.dataset.lf + '"]', s: active.selectionStart, e: active.selectionEnd } : null;
    host.innerHTML = html();
    const q = host.querySelector('#vh-q');
    if (q) {
      let t = null; q.oninput = () => { clearTimeout(t); t = setTimeout(() => search(q.value), 250); };
      q.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(t); search(q.value); } if (e.key === 'Escape') { q.value = ''; search(''); } };
      if (keep) { q.focus(); try { q.setSelectionRange(keep.s, keep.e); } catch (_) {} }
    }
    if (keepL) { const el = host.querySelector(keepL.sel); if (el) { el.focus(); try { el.setSelectionRange(keepL.s, keepL.e); } catch (_) {} } }
    host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
    host.querySelectorAll('[data-slide]').forEach(b => b.onclick = e => { e.stopPropagation(); st.slide = Number(b.dataset.slide); st.reply = null; st.expand = null; st.pick = null; st.field = null; draw(); });
    host.querySelectorAll('[data-expand]').forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); st.expand = Number(a.dataset.expand); clearTimeout(st.slideTimer); draw(); });
    clearTimeout(st.slideTimer);
    if (st.bubbles.length > 1 && st.reply == null && st.expand == null && st.pick == null && st.field == null && st.lane == null) st.slideTimer = setTimeout(() => { if (document.getElementById('vhub-host') && st.reply == null) { st.slide = (st.slide + 1) % st.bubbles.length; draw(); } }, 9000);
    host.querySelectorAll('[data-hit]').forEach(h => h.onclick = () => openCard(Number(h.dataset.hit), h.dataset.name, h.dataset.area, h.dataset.recon === '1'));
    host.querySelectorAll('[data-open]').forEach(el => el.onclick = e => { if (e.target.closest('.vh-noopen')) return; if (e.target.closest('button,input,a[data-open]') && !e.target.closest('a[data-open]')) return; e.preventDefault(); openAgents(st.bubbles.find(b => String(b.id) === el.dataset.open)); });
    host.querySelectorAll('[data-tap]').forEach(b => b.onclick = e => { e.stopPropagation(); tap(st.bubbles.find(x => String(x.id) === b.dataset.id), b.dataset.tap, b); });
    host.querySelectorAll('[data-reply]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = Number(b.dataset.reply); draw(); const i = host.querySelector('[data-rtext]'); if (i) i.focus(); });
    host.querySelectorAll('[data-rcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = null; draw(); });
    host.querySelectorAll('[data-send]').forEach(b => b.onclick = e => { e.stopPropagation(); const i = host.querySelector('[data-rtext="' + b.dataset.send + '"]'); reply(st.bubbles.find(x => String(x.id) === b.dataset.send), i ? i.value : '', b); });
    host.querySelectorAll('[data-pickopen]').forEach(b => b.onclick = e => { e.stopPropagation(); st.pick = Number(b.dataset.pickopen); st.pickQ = ''; st.pickRes = null; st.reply = null; st.field = null; clearTimeout(st.slideTimer); draw(); const i = host.querySelector('[data-ptext]'); if (i) i.focus(); });
    host.querySelectorAll('[data-pcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.pick = null; draw(); });
    host.querySelectorAll('[data-ptext]').forEach(i => { let t = null; i.onclick = e => e.stopPropagation(); i.oninput = () => { clearTimeout(t); t = setTimeout(() => pickSearch(i.value), 250); }; });
    host.querySelectorAll('[data-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); e.preventDefault(); pick(st.bubbles.find(x => String(x.id) === b.dataset.id), b.dataset.pick, b.dataset.label || '', b); });
    host.querySelectorAll('[data-field]').forEach(b => b.onclick = e => { e.stopPropagation(); st.field = Number(b.dataset.field); st.reply = null; st.pick = null; clearTimeout(st.slideTimer); draw(); const i = host.querySelector('[data-ftext]'); if (i) i.focus(); });
    host.querySelectorAll('[data-fcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.field = null; draw(); });
    host.querySelectorAll('[data-fsend]').forEach(b => b.onclick = e => { e.stopPropagation(); const i = host.querySelector('[data-ftext="' + b.dataset.fsend + '"]'); sendField(st.bubbles.find(x => String(x.id) === b.dataset.fsend), i ? i.value : '', b); });
    host.querySelectorAll('[data-ftext]').forEach(i => { i.onclick = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter') host.querySelector('[data-fsend="' + i.dataset.ftext + '"]').click(); }; });
    host.querySelectorAll('[data-lane]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = (st.results && st.results.lanes || []).find(l => l.router_name === b.dataset.router && String(l.vlan) === b.dataset.vlan); if (x) laneOpen(x, b.dataset.lane); });
    host.querySelectorAll('[data-lcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.lane = null; draw(); });
    host.querySelectorAll('[data-ltext]').forEach(i => { let t = null; i.onclick = e => e.stopPropagation(); i.oninput = () => { clearTimeout(t); t = setTimeout(() => laneSearch(i.value), 250); }; });
    host.querySelectorAll('[data-lpick]').forEach(b => b.onclick = e => { e.stopPropagation(); laneLink(b.dataset.lpick, b.dataset.label); });
    host.querySelectorAll('[data-lf]').forEach(i => { i.onclick = e => e.stopPropagation(); i.oninput = i.onchange = () => { if (!st.lane) return; st.lane.form[i.dataset.lf] = i.value; if (st.lane.err) { st.lane.err = ''; const e = i.closest('.vh-lane').querySelector('.vh-row .vh-amb'); if (e) e.remove(); } if (i.dataset.lf === 'area') { st.lane.form.group = ''; draw(); } }; });
    host.querySelectorAll('[data-lsave]').forEach(b => b.onclick = e => { e.stopPropagation(); laneCreate(); });
    host.querySelectorAll('[data-find]').forEach(b => b.onclick = e => { e.stopPropagation(); findVendo(b.dataset.find, b.dataset.recon === '1', b); });
    host.querySelectorAll('[data-cw]').forEach(b => b.onclick = e => { e.stopPropagation(); st.col.win = b.dataset.cw; loadCollectors(); });
    host.querySelectorAll('[data-cclose]').forEach(b => b.onclick = e => { e.stopPropagation(); st.col.open = false; draw(); });
    host.querySelectorAll('[data-sec]').forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); st.secOpen[a.dataset.sec] = !st.secOpen[a.dataset.sec]; clearTimeout(st.slideTimer); draw(); });
    host.querySelectorAll('.vh-cands summary').forEach(sm => sm.onclick = e => { e.stopPropagation(); clearTimeout(st.slideTimer); });
    host.querySelectorAll('[data-rtext]').forEach(i => { i.onclick = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter') host.querySelector('[data-send="' + i.dataset.rtext + '"]').click(); }; });
  }
  function go(pid) {
    // All vendo records → the Dec 28 "Vendos by harvest group" page (dash.27); Telegram vendos → its Telegram list
    if (pid === 'collectors') { st.col.open = true; draw(); loadCollectors(); setTimeout(() => { const p = document.getElementById('vh-clp'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); return; }
    if (pid === 'records' || pid === 'perf') {   // Harvest › Records / Performance own the rows; the hub only links
      if (typeof window.showP === 'function') window.showP('harvest', null);
      Promise.resolve(typeof window.ensureHarvest === 'function' ? window.ensureHarvest() : null).catch(() => {}).then(() => setTimeout(() => { const b = document.getElementById(pid === 'perf' ? 'hbtn-perf' : 'hbtn-livefeed'); if (b) b.click(); }, 150));
      return;
    }
    if (pid === 'overdue') {   // Harvest › Overdue owns the detail; the hub only links
      if (typeof window.showP === 'function') window.showP('harvest', null);
      Promise.resolve(typeof window.ensureHarvest === 'function' ? window.ensureHarvest() : null).catch(() => {}).then(() => setTimeout(() => { const b = document.getElementById('hbtn-overdue'); if (b) b.click(); }, 150));
      return;
    }
    if (pid === 'groups' || pid === 'vendos') {
      st.bypass = true; try { window.showP('vendos', null); } finally { st.bypass = false; }
      if (typeof window.vgShowList === 'function') window.vgShowList(pid === 'vendos');
      if (pid === 'groups' && typeof window.vgShow === 'function') window.vgShow();
      return;
    }
    if (pid === 'newvendos' && window.__installGapsOn !== true) pid = 'vendos';
    if (pid === 'vagents' && window.__hqAgentsOn !== true) pid = 'needsyou';
    if (typeof window.showP === 'function') window.showP(pid, null);
  }
  window.__vendosHubOpenList = () => go('vendos');

  // ── back to the hub from the groups page / group list / Telegram list (owner 2027-01-02: "no back button") ──
  // dash.27 draws its own heads; this only prepends one ‹ Hub button to each head it finds, and keeps it there on redraws.
  function backBtn() { const b = document.createElement('button'); b.className = 'vg-btn vh-back'; b.textContent = '‹ Hub'; b.title = 'Back to the Vendos hub'; b.onclick = e => { e.stopPropagation(); if (typeof window.showP === 'function') window.showP('vhub', null); }; return b; }
  function addBack() {
    if (!st.on) return;
    const pv = document.getElementById('panel-vendos'); if (!pv) return;
    pv.querySelectorAll('.vg-head').forEach(h => { if (h.querySelector('.vh-back')) return; const first = h.firstElementChild; if (first && first.querySelector('#vg-back')) first.insertBefore(backBtn(), first.firstChild); else h.insertBefore(backBtn(), h.firstChild); });
    const list = document.getElementById('view-vlist');
    if (list && !list.querySelector('.vh-back')) { const bar = document.createElement('div'); bar.className = 'vh-backbar'; bar.appendChild(backBtn()); const t = document.createElement('span'); t.className = 'vh-mu'; t.textContent = 'Telegram vendos list'; bar.appendChild(t); list.insertBefore(bar, list.firstChild); }
  }
  // ── where it lives ──────────────────────────────────────────────────────────────
  // the 📟 Vendos hub button calls showP('vendos', btn): while the switch is on, that click opens the hub panel instead.
  function hookShowP() {
    if (typeof window.showP !== 'function' || window.showP.__vhub) return false;
    const orig = window.showP;
    const wrapped = function (id, btn) {
      if (st.on && id === 'vendos' && !st.bypass) { id = 'vhub'; btn = null; }
      const r = orig.call(this, id, btn);
      setTimeout(placeBack, 30);
      if (id === 'vhub') { const hb = document.querySelector('.nav-bar button[data-hub="vendos"]'); if (hb) hb.classList.add('active'); }
      return r;
    };
    wrapped.__vhub = true; window.showP = wrapped; return true;
  }
  // after every panel change: ‹ Hub visible on the Vendos pages (not on the hub itself), the pills strip hidden on the Vendos side
  function placeBack() {
    const fab = document.getElementById('vh-fabback'); if (!fab) return;
    const act = Array.from(document.querySelectorAll('.panel.active')).map(p => p.id.replace(/^panel-/, ''));
    const onVendos = act.some(id => VPANELS.includes(id)), onHub = act.includes('vhub');
    fab.style.display = st.on && onVendos && !onHub ? 'inline-flex' : 'none';
    const bar = document.getElementById('subnav'); if (bar && st.on && (onVendos || onHub)) bar.style.display = 'none';
  }
  function install() {
    if (st.installed) return;
    const panel = document.getElementById('panel-vhub');
    if (!panel || !hookShowP()) return;
    st.installed = true; css(); document.body.classList.add('vh-on');
    const fab = document.createElement('button'); fab.id = 'vh-fabback'; fab.className = 'vh-fabback'; fab.innerHTML = '‹ Hub'; fab.title = 'Back to the Vendos hub';
    fab.onclick = () => { if (typeof window.showP === 'function') window.showP('vhub', null); }; document.body.appendChild(fab); placeBack();
    const bar = document.getElementById('subnav'); if (bar) new MutationObserver(() => placeBack()).observe(bar, { childList: true });
    new MutationObserver(() => { if (panel.classList.contains('active')) { refresh(); if (!st.timer) st.timer = setInterval(refresh, EVERY); } else if (st.timer) { clearInterval(st.timer); st.timer = null; } })
      .observe(panel, { attributes: true, attributeFilter: ['class'] });
    if (panel.classList.contains('active')) { refresh(); st.timer = setInterval(refresh, EVERY); }
    const pv = document.getElementById('panel-vendos');
    if (pv && pv.classList.contains('active') && typeof window.showP === 'function') window.showP('vendos', null);
  }
  async function readSwitch() {
    if (FORCED) return true;
    try { const rows = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value', { headers: H }).then(r => r.ok ? r.json() : []);
          st.sw = {}; rows.forEach(r => { st.sw[r.key] = String(r.value == null ? '' : r.value).trim().toLowerCase(); });
          return st.sw.hq_vendos_hub === 'on'; }
    catch (_) { return false; }
  }
  async function start() {
    st.on = await readSwitch();
    if (!st.on) { setTimeout(start, 5 * 60 * 1000); return; }
    install();
    const iv = setInterval(() => { install(); if (st.installed) clearInterval(iv); }, 1000);
  }
  function css() {
    if (document.getElementById('vh-css')) return;
    const c = document.createElement('style'); c.id = 'vh-css'; c.textContent = `
.vh-wrap{max-width:1280px;margin:0 auto;padding:12px 16px 20px;font-family:Inter,system-ui,sans-serif;color:#0b1a4f}
.vh-mu{color:#64708c;font-weight:400}.vh-amb{color:#b45309;font-weight:600}
.vh-hero{position:relative;display:flex;align-items:center;gap:16px;padding:18px 24px 22px;border-radius:20px;color:#fff;background:linear-gradient(90deg,#0b1a4f 0%,#1c4fd8 45%,#7c1fa8 80%,#a0197a 100%);box-shadow:0 14px 34px rgba(11,26,79,.22);overflow:hidden;margin-bottom:16px}
.vh-hero:after{content:"";position:absolute;left:0;right:0;bottom:0;height:5px;background:linear-gradient(90deg,#f5c400,#22c55e,#14b8a6,#1B6BE0,#a0197a)}
.vh-logo{width:64px;height:64px;border-radius:50%;background:#fff;padding:4px;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.vh-hi{font-size:30px;font-weight:800;letter-spacing:-.02em;line-height:1.1}.vh-hi span{font-size:26px}
.vh-hi-sub{font-size:14px;opacity:.9;margin-top:4px}
.vh-hero-r{margin-left:auto;text-align:right}.vh-clock{font-size:26px;font-weight:800;letter-spacing:-.01em}
.vh-chip-w{display:inline-block;margin-top:6px;border:1px solid rgba(255,255,255,.5);border-radius:999px;padding:3px 12px;font-size:12px;font-weight:700;background:rgba(255,255,255,.12)}
.vh-kb{display:flex;align-items:center;gap:12px;margin-top:12px;background:#fff;border:1px solid #e3e8f4;border-radius:18px;padding:12px 14px;box-shadow:0 4px 14px rgba(11,26,79,.06)}
.vh-kb-on{border-color:#bcd0f5;background:linear-gradient(90deg,#f3f7ff,#fff)}
.vh-kb-ico{width:38px;height:38px;border-radius:12px;background:linear-gradient(135deg,#1e3cb8,#025AC6);display:grid;place-items:center;font-size:19px;flex:none;box-shadow:0 4px 10px rgba(2,90,198,.25)}
.vh-kb-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}.vh-kb-t>b{font-size:13px;color:#0b1a4f}.vh-kb-t>span{font-size:12.5px;color:#64708c;font-weight:600}
.vh-kb-on .vh-kb-t>span{color:#1B6BE0;font-weight:800}
.vh-kb-last{font-size:12px;color:#334155;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vh-kb-last b{color:#0b1a4f}
.vh-kb-btn{flex:none;text-decoration:none;font-weight:900;font-size:13px;color:#fff;background:linear-gradient(135deg,#1e3cb8,#025AC6);border-radius:999px;padding:9px 16px;box-shadow:0 5px 14px rgba(2,90,198,.3)}
.vh-kb-quiet{background:#fff;color:#1B6BE0;border:1px solid #c9d4ea;box-shadow:none}
.vh-td{display:block;width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;margin-top:12px;background:#fff;border:1px solid #e3e8f4;border-radius:18px;padding:12px 14px;box-shadow:0 4px 14px rgba(11,26,79,.06)}
.vh-td:hover{border-color:#bcd0f5}.vh-td-h{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-bottom:6px}.vh-td-h .vh-mu{font-size:12px}
.vh-td-empty{font-size:13px;color:#475569;padding:6px 2px}
.vh-td-r{display:grid;grid-template-columns:minmax(90px,auto) auto 1fr;grid-template-areas:"n c p" "s s s";align-items:center;column-gap:10px;padding:7px 2px;border-top:1px solid #f1f4fa;font-size:13px}
.vh-td-n{grid-area:n;font-weight:800;color:#0b1a4f}.vh-td-c{grid-area:c;color:#334155}.vh-td-p{grid-area:p;text-align:right;font-weight:900;color:#047857}.vh-td-s{grid-area:s;font-size:11.5px;color:#64708c;margin-top:1px}
.vh-clp{margin-top:16px;background:#fff;border-radius:20px;box-shadow:0 10px 30px rgba(11,26,79,.10);padding:16px 20px 12px}
.vh-clp-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:14px;margin-bottom:10px}.vh-clp-w{display:flex;gap:6px;margin-left:8px}.vh-clp-h .vh-link{margin-left:auto}
.vh-chip-on{background:#0b1a4f;color:#fff;border-color:#0b1a4f}
.vh-x{border:none;background:#eef2fb;color:#334155;border-radius:999px;width:28px;height:28px;cursor:pointer;font-size:13px}
.vh-cl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.vh-cl{border:1px solid #e3e8f4;border-radius:16px;padding:12px 14px;background:linear-gradient(180deg,#fff,#f8faff)}
.vh-cl-h{display:flex;align-items:center;gap:10px}.vh-cl-med{font-size:24px}.vh-cl-n{font-weight:900;font-size:15px;color:#0b1a4f}.vh-cl-h .vh-mu{font-size:11.5px}
.vh-cl-p{margin-left:auto;text-align:right;font-weight:900;font-size:17px;color:#047857;display:flex;flex-direction:column}.vh-cl-p small{font-size:10px;color:#64708c;font-weight:600}
.vh-cl-bar{height:6px;border-radius:999px;background:#eef2fb;margin:10px 0 8px;overflow:hidden}.vh-cl-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#1B6BE0,#14b8a6)}
.vh-cl-stats{display:grid;grid-template-columns:1fr 1fr;gap:6px}.vh-cl-stats>div{background:#fff;border:1px solid #eef2fb;border-radius:10px;padding:6px 9px;display:flex;flex-direction:column;min-width:0}
.vh-cl-stats b{font-size:13.5px;color:#0b1a4f}.vh-cl-stats span{font-size:10.5px;color:#64708c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vh-g-ok b{color:#047857}.vh-g-amb b{color:#b45309}
.vh-clp-f{font-size:11px;margin-top:10px}
.vh-cols{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:16px;align-items:start}
.vh-show{position:relative;background:#fff;border-radius:20px;box-shadow:0 10px 30px rgba(11,26,79,.10);padding:18px 22px 14px;min-height:300px;display:flex;flex-direction:column;overflow:hidden}
.vh-show:after{content:"";position:absolute;left:0;right:0;bottom:0;height:5px;background:linear-gradient(90deg,#f5c400,#22c55e,#14b8a6,#1B6BE0,#a0197a)}
.vh-show-h{display:flex;align-items:center;gap:6px;font-size:14px;margin-bottom:10px}.vh-show-h .vh-link{margin-left:auto}
.vh-empty{flex:1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:15px;text-align:center;padding:20px}
.vh-slide{flex:1;display:flex;flex-direction:column;gap:10px;cursor:pointer;min-height:0}
.vh-sbody{max-height:min(56vh,600px);overflow:auto;padding-right:4px;scrollbar-width:thin}
.vh-rep-body{display:flex;flex-direction:column;gap:8px;font-size:13.5px;color:#1e293b}
.vh-p{padding:6px 10px;border-radius:10px;background:#f6f8fe;line-height:1.4}
.vh-p-red{background:#fdecec;border-left:3px solid #dc2626}.vh-p-amb{background:#fff7e6;border-left:3px solid #f59e0b}.vh-p-ok{background:#eafaf0;border-left:3px solid #16a34a}.vh-p-inf{background:#eef4ff;border-left:3px solid #1B6BE0}
.vh-p-head{background:transparent;padding:2px 0;font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#64708c}
.vh-sec{background:#fff;border:1px solid #e3e8f4;border-radius:14px;padding:8px 10px}
.vh-sec-h{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#334155;margin-bottom:4px}
.vh-cnt{background:#0b1a4f;color:#fff;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:800}
.vh-it{display:grid;grid-template-columns:minmax(120px,38%) 1fr auto;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #f0f3fa}.vh-it:first-of-type{border-top:none}
.vh-it-plain{grid-template-columns:1fr}
.vh-it-n{font-weight:800;color:#0b1a4f;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vh-it-m{color:#64708c;font-size:12.5px;line-height:1.3}
.vh-it-go{border:1px solid #c9d4ea;background:#fff;color:#1B6BE0;border-radius:999px;padding:4px 10px;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap}.vh-it-go:hover{background:#eaf0ff}
.vh-who{font-size:13px;color:#5b21b6}.vh-who b{font-weight:800}
.vh-stext.vh-rep{font-size:clamp(14px,1.15vw,16.5px);font-weight:500;line-height:1.5;color:#1e293b}
.vh-more{color:#1B6BE0;font-weight:700;text-decoration:none;font-size:13px}
.vh-chart{margin:4px 0 2px;padding:10px 12px;background:#f6f8fe;border-radius:14px}
.vh-chart-t{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#64708c;margin-bottom:6px}
.vh-bar{display:grid;grid-template-columns:minmax(90px,38%) 1fr 48px;gap:8px;align-items:center;font-size:12px;margin:3px 0}
.vh-bar-l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#334155;font-weight:600}
.vh-bar-track{height:10px;background:#e3e8f4;border-radius:5px;overflow:hidden}.vh-bar-fill{display:block;height:100%;border-radius:5px}
.vh-bar-v{text-align:right;font-weight:800;font-variant-numeric:tabular-nums;color:#0b1a4f}
.vh-stext{white-space:pre-wrap;word-break:break-word;font-size:clamp(17px,1.6vw,22px);font-weight:600;line-height:1.4;color:#0b1a4f;flex:1}
.vh-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.vh-struct{display:flex;flex-direction:column;gap:8px;margin:2px 0 4px}
.vh-two{display:grid;grid-template-columns:1fr 1fr;gap:8px}@media(max-width:700px){.vh-two{grid-template-columns:1fr}}
.vh-box{background:#f6f8fe;border-radius:14px;padding:10px 12px;min-width:0}
.vh-box-t{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#64708c;margin-bottom:3px}
.vh-box-b{font-size:16px;font-weight:800;color:#0b1a4f;line-height:1.25;word-break:break-word}
.vh-why{font-size:13.5px;color:#334155;background:#fff7e6;border-left:3px solid #f59e0b;border-radius:8px;padding:6px 10px}
.vh-cands summary{cursor:pointer;font-size:12.5px;font-weight:700;color:#1B6BE0;list-style:none}.vh-cands summary::-webkit-details-marker{display:none}
.vh-cands summary::before{content:'▸ ';}.vh-cands[open] summary::before{content:'▾ ';}
.vh-cand{display:inline-flex;gap:4px;align-items:center;margin:6px 6px 0 0;border:1px solid #c9d4ea;background:#fff;border-radius:999px;padding:6px 12px;font-family:inherit;font-size:12.5px;font-weight:700;color:#0b1a4f;cursor:pointer;text-align:left}.vh-cand:hover{background:#eaf0ff}
.vh-post-name{font-size:20px;font-weight:800;color:#0b1a4f;line-height:1.2}
.vh-fields{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}@media(max-width:700px){.vh-fields{grid-template-columns:1fr}}
.vh-f{display:flex;flex-direction:column;min-width:0}.vh-f-k{font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#64708c}.vh-f-v{font-size:13.5px;color:#1e293b;font-weight:600;word-break:break-word}
.vh-gps{align-self:flex-start;text-decoration:none}
.vh-pick{background:#f6f8fe;border-radius:14px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.vh-btn{border:1px solid #c9d4ea;border-radius:999px;padding:8px 16px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;background:#fff;color:#0b1a4f}
.vh-btn:disabled{opacity:.6;cursor:default}.vh-pri{background:#025AC6;color:#fff;border-color:#025AC6}
.vh-link{margin-left:auto;font-size:12.5px;color:#1B6BE0;font-weight:700;text-decoration:none;white-space:nowrap}
.vh-in{flex:1;min-width:200px;border:1px solid #c9d4ea;border-radius:999px;padding:9px 14px;font-family:inherit;font-size:14px}
.vh-show-f{display:flex;align-items:center;gap:10px;margin-top:12px;padding-bottom:4px}
.vh-arr{width:34px;height:34px;border-radius:50%;border:1px solid #c9d4ea;background:#fff;font-size:20px;line-height:1;cursor:pointer;color:#0b1a4f;font-family:inherit}
.vh-dots{flex:1;display:flex;justify-content:center;gap:6px}.vh-dot{width:8px;height:8px;border-radius:50%;border:none;background:#d6def0;cursor:pointer;padding:0}.vh-dot.vh-on{background:#025AC6;width:22px;border-radius:4px}
.vh-search{display:flex;align-items:center;gap:10px;background:#fff;border:1.5px solid #c9d4ea;border-radius:999px;padding:4px 8px 4px 16px;margin-bottom:12px;box-shadow:0 6px 18px rgba(11,26,79,.06)}
.vh-search:focus-within{border-color:#025AC6;box-shadow:0 0 0 4px rgba(2,90,198,.12)}
.vh-sico{font-size:18px}.vh-q{flex:1;border:none;outline:none;font-family:inherit;font-size:15px;padding:10px 4px;background:transparent;color:#0b1a4f}
.vh-res{margin:-4px 0 12px;background:#fff;border:1px solid #e3e8f4;border-radius:16px;padding:6px;font-size:13px}
.vh-res.vh-mu,.vh-res.vh-amb{padding:12px 16px}
.vh-hit{display:grid;grid-template-columns:1.2fr 1.6fr .8fr;gap:8px;align-items:center;padding:8px 12px;border-radius:10px;cursor:pointer}
.vh-hit.vh-free{grid-template-columns:1.2fr 1.6fr auto;cursor:default}
.vh-lane-acts{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
.vh-lane{margin:2px 6px 8px;background:#f6f8fe;border:1px solid #e3e8f4;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.vh-lane-h{display:flex;align-items:center;gap:6px;font-size:13.5px}.vh-lane-h b{color:#0b1a4f}
.vh-x{margin-left:auto;border:none;background:transparent;color:#64708c;font-size:14px;cursor:pointer;padding:2px 6px}
.vh-ltext{width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #dfe6f5;border-radius:12px;font-family:inherit;font-size:14px;background:#fff;outline:none}.vh-ltext:focus{border-color:#1B6BE0;box-shadow:0 0 0 3px rgba(27,107,224,.12)}
.vh-lrow{display:grid;grid-template-columns:1.1fr 1.6fr auto;gap:8px;align-items:center;width:100%;text-align:left;padding:8px 10px;border:1px solid #e3e8f4;background:#fff;border-radius:12px;font-family:inherit;cursor:pointer}.vh-lrow:hover{border-color:#1B6BE0;background:#eef4ff}
.vh-lname{font-weight:800;color:#0b1a4f;font-size:13.5px}.vh-lgo{color:#1B6BE0;font-weight:900;font-size:12.5px;white-space:nowrap}
.vh-lform{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px}@media(max-width:700px){.vh-lform{grid-template-columns:1fr}}
.vh-lf{display:flex;flex-direction:column;gap:3px;font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#64708c}
.vh-lf input,.vh-lf select{font-family:inherit;font-size:14px;font-weight:600;color:#1e293b;text-transform:none;letter-spacing:0;padding:9px 11px;border:1.5px solid #dfe6f5;border-radius:11px;background:#fff;outline:none}.vh-lf input:focus,.vh-lf select:focus{border-color:#1B6BE0;box-shadow:0 0 0 3px rgba(27,107,224,.12)}
.vh-hit:hover{background:#f3f6fd}.vh-hit.vh-free{cursor:default}.vh-hname{font-weight:700}
.vh-more-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:12px;font-size:12px}
.vh-chip{border:none;background:#fff;color:#0b1a4f;border-radius:999px;padding:6px 12px;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 4px 12px rgba(11,26,79,.08)}.vh-chip:hover{background:#eaf0ff}
.vh-apps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.vh-app{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;background:#fff;border:none;border-radius:20px;padding:18px 10px 16px;cursor:pointer;font-family:inherit;color:#0b1a4f;box-shadow:0 10px 26px rgba(11,26,79,.10);overflow:hidden;transition:transform .12s,box-shadow .12s}
.vh-app:after{content:"";position:absolute;left:0;right:0;bottom:0;height:4px;background:linear-gradient(90deg,#f5c400,#22c55e,#14b8a6,#1B6BE0,#a0197a)}
.vh-app:hover{transform:translateY(-3px);box-shadow:0 16px 34px rgba(11,26,79,.16)}
.vh-app-ic{width:64px;height:64px;border-radius:18px;display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;box-shadow:0 8px 18px rgba(11,26,79,.18);margin-bottom:6px}
.vh-app-t{font-size:14px;font-weight:800;text-align:center;line-height:1.15}
.vh-app-n{font-size:22px;font-weight:800;line-height:1.1;letter-spacing:-.02em;color:#025AC6}
.vh-app-s{font-size:11px;color:#64708c;text-align:center;min-height:1.2em}
.vh-app-s.vh-amb{color:#b45309;font-weight:600}.vh-app-s.vh-ok{color:#0E8A5F}.vh-app-s.vh-acc{color:#5b21b6;font-weight:700}
.vh-foot{margin-top:10px;font-size:11.5px;color:#9aa3b8;text-align:right}
.vh-fabback{position:fixed;left:18px;bottom:18px;z-index:60;display:none;align-items:center;gap:4px;height:44px;padding:0 18px 0 14px;border:none;border-radius:999px;background:#0b1a4f;color:#fff;font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;box-shadow:0 10px 26px rgba(11,26,79,.35)}
.vh-fabback:hover{background:#1c4fd8}
.vh-od{display:block;width:100%;text-align:left;background:#fff;border:none;border-radius:18px;padding:12px 14px 8px;margin-bottom:12px;cursor:pointer;font-family:inherit;color:#0b1a4f;box-shadow:0 10px 26px rgba(11,26,79,.10)}
.vh-od .vh-chart{background:transparent;padding:4px 0 0;margin:0}
.vh-od-h{display:flex;justify-content:space-between;align-items:center;font-size:13.5px;gap:8px}
.vh-back{white-space:nowrap}.vh-backbar{display:flex;align-items:center;gap:10px;padding:6px 0 10px}
body.vh-on .vg-head{align-items:center;gap:12px}body.vh-on .vg-head>div:first-child{display:flex;align-items:center;gap:8px}
body.vh-on .vg-grid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:1fr;gap:12px}
body.vh-on .vg-card{display:flex;flex-direction:column;padding:16px 18px}
body.vh-on .vg-card-b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
body.vh-on .vg-card-n{margin-top:auto;padding-top:12px}
body.vh-on .vg-card-row{border-top:1px dashed rgba(2,90,198,.15);padding-top:8px;margin-top:10px}
@media (max-width:980px){.vh-cols{grid-template-columns:1fr}.vh-hi{font-size:24px}.vh-apps{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.vh-hit{grid-template-columns:1fr}.vh-hero{flex-wrap:wrap}.vh-hero-r{text-align:left;margin-left:0}}`;
    document.head.appendChild(c);
  }

  window.__vendosHub = { st, refresh, draw, html, search, parseLink, parsePost, parseReport, keeperState, laneOpen };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1200)); else setTimeout(start, 1200);
})();
