/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   VENDOS → GROUPS FIRST (2026-12-28, owner's ask)
   The Vendos tab opens on the harvest groups (one card per active group + "No group"), a group opens
   its vendos one line each (Sheet Name · Telegram Name · SpawnFi lane · last harvest · last result),
   and a vendo opens the existing card (htShowVendoProfile) with Info / Ledger / Reconciliation.
   Also a "shiny" restyle of that card: CSS only, scoped to body.vg-neo, content and buttons unchanged.
   Names check (2026-12-28, owner's ask): each line also says what is off about its names — no Telegram
   Name yet, a Telegram Name that never sold, one silent for weeks, a VLAN that differs from the SpawnFi
   lane, a quiet lane — from summary_by_vendo and the lanes' last sale. A filter shows only those, and the
   row opens the card on its 🔗 Names tab, where the owner edits the names. No name is ever suggested.

   Switch spawn_settings.hq_vendos_groups (read through v_hq_switches_v1), default off → the old
   "📟 Telegram vendos" list shows exactly as before and nothing here draws. ?groups=1 forces it on.
   Reads only, through the admin gateway (harvest_groups, harvest_group_items, vendos, harvests,
   v_spawnfi_sites_v2, summary_by_vendo). No database change. Nothing in other files is edited.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw', 'Content-Type': 'application/json' };
  const LATE_DAYS = 46;                 // same red threshold as the card's "Last harvest"
  const TTL = 5 * 60 * 1000;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const php = n => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 0 });
  const SILENT_DAYS = 46;               // a Telegram Name or lane with no sale for this long is "silent"
  const st = { sw: null, swAt: 0, at: 0, groups: [], byGroup: {}, vendos: {}, lanes: {}, sales: {}, open: null, q: '', filt: 'all', last: {}, loading: false, mode: 'groups' };

  async function get(path) {
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
    if (!r.ok) throw new Error('read ' + r.status + ' ' + (await r.text()).slice(0, 140));
    return r.json();
  }
  async function getAll(path) {                       // the API returns at most 1,000 rows per call
    let all = [], off = 0;
    for (;;) {
      const rows = await get(path + '&limit=1000&offset=' + off);
      all = all.concat(rows);
      if (rows.length < 1000) return all;
      off += 1000;
    }
  }
  async function switchOn() {
    if (/[?&]groups=1\b/.test(location.search)) return true;
    if (st.sw !== null && Date.now() - st.swAt < TTL) return st.sw;
    try {
      const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_vendos_groups');
      st.sw = Array.isArray(rows) && rows.some(r => String(r.value == null ? '' : r.value).trim().toLowerCase() === 'on');
      st.swAt = Date.now();
    } catch (_) { return st.sw === true; }
    return st.sw;
  }

  // ── data ─────────────────────────────────────────────────────────────────────────────────────
  // a date ('2026-12-28', Manila day) or a timestamp ('2026-12-28T06:39:33+00:00', as the lanes' last_sale comes)
  const daysAgo = d => { if (!d) return null; const s = String(d), t = new Date(s.length <= 10 ? s + 'T00:00:00+08:00' : s).getTime(); return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000); };
  const fd = d => d ? String(d).slice(0, 10) : '';
  function nameState(v) { return v.tg_name ? 'tg' : v.no_tg ? 'notg' : 'none'; }
  async function load(force) {
    if (!force && st.at && Date.now() - st.at < TTL) return;
    const [groups, items, vendos, lanes, sales] = await Promise.all([
      get('harvest_groups?status=eq.active&select=id,group_label,area,barangays,total_vendos&order=area.asc,group_label.asc'),
      getAll('harvest_group_items?status=neq.pulled_out&select=group_run_id,vendo_id'),
      getAll('vendos?status=eq.active&select=id,sheet_name,tg_name,no_tg,area,vlan,barangay,last_harvest_any,lat,photo_url&order=id.asc'),
      get('v_spawnfi_sites_v2?link_status=eq.linked&select=vendo_id,router_name,vlan,last_sale,d30_pesos&limit=1000'),
      getAll('summary_by_vendo?select=vendo,last_date,sales,txn_count&order=vendo.asc').catch(e => { console.warn('[vg] Telegram sales', e.message); return []; })
    ]);
    st.vendos = {}; vendos.forEach(v => { st.vendos[v.id] = v; });
    st.lanes = {}; lanes.forEach(l => { if (l.vendo_id) (st.lanes[l.vendo_id] = st.lanes[l.vendo_id] || []).push(l); });
    st.sales = {}; sales.forEach(s => { if (s.vendo) st.sales[String(s.vendo).trim().toLowerCase()] = s; });
    const placed = {};
    st.byGroup = {};
    items.forEach(i => { if (st.vendos[i.vendo_id]) { (st.byGroup[i.group_run_id] = st.byGroup[i.group_run_id] || []).push(i.vendo_id); placed[i.vendo_id] = 1; } });
    const none = vendos.filter(v => !placed[v.id]).map(v => v.id);
    st.groups = groups.map(g => ({ id: g.id, label: g.label || g.group_label, area: g.area, brgys: String(g.barangays || '').trim(), ids: uniq(st.byGroup[g.id] || []) }));
    // Owner's order (2026-12-28): Dipolog, Dapitan, Polanco, Roxas, Sindangan, then any other area; groups by label inside an area
    const AREA_ORDER = ['DIPOLOG', 'DAPITAN', 'POLANCO', 'ROXAS', 'SINDANGAN'];
    const rank = a => { const i = AREA_ORDER.indexOf(String(a || '').toUpperCase()); return i < 0 ? AREA_ORDER.length : i; };
    st.groups.sort((x, y) => rank(x.area) - rank(y.area) || String(x.label).localeCompare(String(y.label), undefined, { numeric: true }));
    st.groups.push({ id: 'none', label: 'No group', area: 'not in any harvest group', brgys: '', ids: none });
    st.groups.forEach(g => { g.ids.sort((a, b) => String(st.vendos[a].sheet_name || '').localeCompare(String(st.vendos[b].sheet_name || ''))); });
    st.at = Date.now();
  }
  function uniq(a) { return a.filter((x, i) => a.indexOf(x) === i); }
  // What is off about a vendo's names. Evidence only (dates from the sales tables); never a suggested name.
  // k: none = no Telegram Name yet · never = its Telegram Name never sold · silent = no Telegram sale for weeks
  //    vlan = the vendo's VLAN differs from its SpawnFi lane · lane = the lane itself has not sold for weeks
  const CHECKS = { none: 'No Telegram Name yet', never: 'Telegram Name never sold', silent: 'Telegram silent, no lane selling', vlan: 'VLAN ≠ lane', lane: 'Lane quiet' };
  function tgSales(v) { return v.tg_name ? st.sales[String(v.tg_name).trim().toLowerCase()] || null : null; }
  function laneSells(v) { return (st.lanes[v.id] || []).some(l => { const d = daysAgo(l.last_sale); return d != null && d <= SILENT_DAYS; }); }
  // a Telegram Name that went quiet while the vendo's SpawnFi lane sells is the box moved to SpawnFi, not a names problem
  function tgSilent(v) { const sl = tgSales(v); if (!sl || !Number(sl.txn_count || sl.sales || 0)) return null; const d = daysAgo(sl.last_date); return d != null && d > SILENT_DAYS ? d : null; }
  function nameChecks(v) {
    const out = [], s = nameState(v), lanes = st.lanes[v.id] || [];
    if (s === 'none') out.push({ k: 'none', t: CHECKS.none });
    if (s === 'tg') {
      const sl = tgSales(v);
      if (!sl || !Number(sl.txn_count || sl.sales || 0)) out.push({ k: 'never', t: CHECKS.never });
      else { const d = tgSilent(v); if (d != null && !laneSells(v)) out.push({ k: 'silent', t: 'Telegram silent since ' + sl.last_date + ' (' + d + 'd), no lane selling' }); }
    }
    if (lanes.length && v.vlan != null && !lanes.some(l => Number(l.vlan) === Number(v.vlan))) out.push({ k: 'vlan', t: 'VLAN ' + v.vlan + ' ≠ lane ' + lanes.map(l => l.vlan).join('/') });
    lanes.forEach(l => { const d = daysAgo(l.last_sale); if (l.last_sale == null || d > SILENT_DAYS) out.push({ k: 'lane', t: 'Lane ' + l.vlan + (l.last_sale ? ' quiet since ' + fd(l.last_sale) + ' (' + d + 'd)' : ' never sold') }); });
    return out;
  }
  function counts(g) {
    const c = { n: g.ids.length, tg: 0, sfi: 0, none: 0, late: 0, never: 0, names: 0, byk: { none: 0, never: 0, silent: 0, vlan: 0, lane: 0 } };
    g.ids.forEach(id => {
      const v = st.vendos[id], s = nameState(v), d = daysAgo(v.last_harvest_any);
      if (s === 'tg') c.tg++; if (s === 'none') c.none++;
      if (st.lanes[id]) c.sfi++;
      if (d === null) c.never++; else if (d > LATE_DAYS) c.late++;
      const ch = nameChecks(v); if (ch.length) c.names++; ch.forEach(x => { c.byk[x.k]++; });
    });
    return c;
  }
  // latest saved harvest result per vendo of one group (fetched when the group opens)
  async function loadLast(g) {
    const need = g.ids.filter(id => !(id in st.last));
    if (!need.length) return;
    for (let i = 0; i < need.length; i += 150) {
      const part = need.slice(i, i + 150);
      const rows = await get('harvests?vendo_id=in.(' + part.join(',') + ')&is_test=not.is.true&status=neq.duplicate&select=vendo_id,harvest_date,recon_flag,recon_gap,coins_total&order=harvest_date.desc,id.desc&limit=1000');
      part.forEach(id => { st.last[id] = null; });
      rows.forEach(r => { if (st.last[r.vendo_id] == null) st.last[r.vendo_id] = r; });
    }
  }

  // ── view ─────────────────────────────────────────────────────────────────────────────────────
  const FLAG = { ok: ['OK', '#028867', '#d6f5ec'], alert: ['Short', '#DF1A35', '#fde3e7'], warn: ['Surplus', '#b45309', '#fef3c7'], nodata: ['No sales data', '#64708c', '#eef2fb'], paused: ['Paused', '#311A8E', '#e9e6fb'], silent: ['No sales data', '#64708c', '#eef2fb'] };
  function host() {
    let el = document.getElementById('vg-view');
    if (el) return el;
    const panel = document.getElementById('panel-vendos'), list = document.getElementById('view-vlist');
    if (!panel || !list) return null;
    el = document.createElement('div'); el.id = 'vg-view'; el.className = 'vg'; el.style.display = 'none';
    panel.insertBefore(el, list);
    return el;
  }
  function showList(toList) {                      // swap between the groups view and the old Telegram list
    const el = host(), list = document.getElementById('view-vlist');
    if (!el || !list) return;
    st.mode = toList ? 'list' : 'groups';
    el.style.display = toList ? 'none' : 'block';
    list.style.display = toList ? 'block' : 'none';
    if (toList && typeof window.loadVendos === 'function') window.loadVendos();
  }
  function pill(flag, gap) {
    const f = FLAG[flag] || FLAG.nodata;
    const g = (flag === 'alert' || flag === 'warn') && gap != null ? ' ' + php(Math.abs(Number(gap))) : '';
    return '<span class="vg-pill" style="color:' + f[1] + ';background:' + f[2] + '">' + f[0] + g + '</span>';
  }
  function renderGroups() {
    const el = host(); if (!el) return;
    const cards = st.groups.map(g => {
      const c = counts(g);
      return '<button class="vg-card" data-g="' + esc(g.id) + '">'
        + '<div class="vg-card-t">' + esc(g.label) + '</div><div class="vg-card-a">' + esc(g.area) + '</div>'
        + (g.brgys ? '<div class="vg-card-b" title="barangays of this group (harvest_groups.barangays)">🏘 ' + esc(g.brgys) + '</div>' : '')
        + '<div class="vg-card-n">' + c.n + '<span> vendos</span></div>'
        + '<div class="vg-card-row"><span title="with a Telegram Name">📟 ' + c.tg + '</span><span title="with a SpawnFi lane">📶 ' + c.sfi + '</span>'
        + (c.names ? '<span class="amb" title="names to check: no Telegram Name, never sold, silent, VLAN ≠ lane, lane quiet">✎ ' + c.names + ' names to check</span>' : '<span title="every name checks out">✓ names</span>')
        + (c.late ? '<span class="red" title="last harvest over ' + LATE_DAYS + ' days ago">⏰ ' + c.late + ' late</span>' : '')
        + (c.never ? '<span class="red" title="never harvested (app or book)">∅ ' + c.never + ' never</span>' : '') + '</div>'
        + '</button>';
    }).join('');
    el.innerHTML = '<div class="vg-head"><div><div class="vg-h1">Vendos by harvest group</div><div class="vg-sub">Tap a group, then a vendo. ' + Object.keys(st.vendos).length + ' active vendos · counts from the database just now.</div></div>'
      + '<div class="vg-actions"><button class="vg-btn" id="vg-reload" title="Reload">↻</button><button class="vg-btn" id="vg-tolist">📟 Telegram list</button></div></div>'
      + '<div class="vg-grid">' + cards + '</div>';
    el.querySelectorAll('.vg-card').forEach(b => { b.onclick = () => openGroup(b.dataset.g); });
    el.querySelector('#vg-tolist').onclick = () => showList(true);
    el.querySelector('#vg-reload').onclick = async () => { st.at = 0; st.last = {}; await load(true); renderGroups(); };
  }
  async function openGroup(id) {
    const g = st.groups.find(x => String(x.id) === String(id)); if (!g) return;
    st.open = g; st.q = ''; st.filt = 'all'; st.brgy = '';
    renderList(true);
    try { await loadLast(g); } catch (e) { console.warn('[vg] last results', e.message); }
    if (st.open === g) renderList(false);
  }
  function renderList(loading) {
    const el = host(), g = st.open; if (!el || !g) return;
    const c = counts(g);
    const q = st.q.trim().toLowerCase();
    const checks = {}; g.ids.forEach(id => { checks[id] = nameChecks(st.vendos[id]); });
    const brgyOf = id => String(st.vendos[id].barangay || '').trim();
    const brgyCount = {}; g.ids.forEach(id => { const b = brgyOf(id) || '(no barangay)'; brgyCount[b] = (brgyCount[b] || 0) + 1; });
    const rows = g.ids.filter(id => {
      const f = st.filt;
      if (f === 'names' && !checks[id].length) return false;
      if (f !== 'all' && f !== 'names' && !checks[id].some(x => x.k === f)) return false;
      if (st.brgy && (brgyOf(id) || '(no barangay)') !== st.brgy) return false;
      if (!q) return true;
      const v = st.vendos[id], ln = (st.lanes[id] || []).map(l => l.router_name + ' ' + l.vlan).join(' ');
      return (String(v.sheet_name || '') + ' ' + String(v.tg_name || '') + ' ' + ln + ' ' + (v.vlan || '') + ' #' + id).toLowerCase().indexOf(q) >= 0;
    });
    const trs = rows.map(id => {
      const v = st.vendos[id], s = nameState(v), d = daysAgo(v.last_harvest_any), L = st.last[id], ch = checks[id], sl = tgSales(v);
      const tg = (s === 'tg' ? esc(v.tg_name) : s === 'notg' ? '<i class="mu">no Telegram</i>' : '<b class="amb">none yet</b>')
        + (s === 'tg' ? '<div class="vg-small">' + (sl && sl.last_date ? 'last sale ' + esc(sl.last_date) + ' · ' + Number(sl.txn_count || 0).toLocaleString() + ' sales' + (tgSilent(v) != null && laneSells(v) ? ' · <b class="grn">now on SpawnFi</b>' : '') : 'no sale on record') + '</div>' : '');
      const lanes = (st.lanes[id] || []).map(l => esc(l.router_name) + ' <span class="mu">VLAN ' + esc(l.vlan) + '</span><div class="vg-small">' + (l.last_sale ? 'last sale ' + esc(fd(l.last_sale)) + ' · ' + php(l.d30_pesos) + '/30d' : 'no sale yet') + '</div>').join('') || '<span class="mu">—</span>';
      const lh = v.last_harvest_any ? esc(v.last_harvest_any) + ' <b class="' + (d > LATE_DAYS ? 'red' : d > 30 ? 'amb' : 'grn') + '">' + d + 'd</b>' : '<b class="red">never</b>';
      const res = loading ? '<span class="mu">…</span>' : L ? pill(L.recon_flag || 'nodata', L.recon_gap) + '<div class="vg-small">' + esc(L.harvest_date) + ' · ' + php(L.coins_total) + '</div>' : '<span class="mu">no app harvest</span>';
      const nc = ch.length ? ch.map(x => '<span class="vg-chk vg-chk-' + x.k + '">' + esc(x.t) + '</span>').join('') : '<span class="grn">✓</span>';
      return '<tr data-id="' + id + '" data-tab="' + (ch.some(x => x.k !== 'lane') ? 'names' : 'info') + '"><td class="mu">#' + id + '</td><td><b>' + esc(v.sheet_name || '(no sheet name)') + '</b><div class="vg-small">' + (v.vlan ? 'VLAN ' + esc(v.vlan) + ' · ' : '') + esc(v.area || '') + (v.barangay ? ' · 🏘 ' + esc(v.barangay) : '') + '</div></td>'
        + '<td>' + tg + '</td><td>' + lanes + '</td><td class="vg-chks">' + nc + '</td><td>' + lh + '</td><td>' + res + '</td>'
        + '<td class="vg-flags">' + (v.lat != null ? '📍' : '<span class="red">no GPS</span>') + ' ' + (v.photo_url ? '📷' : '<span class="red">no photo</span>') + '</td></tr>';
    }).join('');
    const chip = (k, label, n) => '<button class="vg-chip' + (st.filt === k ? ' on' : '') + '" data-f="' + k + '">' + label + ' <b>' + n + '</b></button>';
    const chips = chip('all', 'All', c.n) + chip('names', '✎ Names to check', c.names) + chip('none', CHECKS.none, c.byk.none) + chip('never', CHECKS.never, c.byk.never)
      + chip('silent', CHECKS.silent, c.byk.silent) + chip('vlan', CHECKS.vlan, c.byk.vlan) + chip('lane', CHECKS.lane, c.byk.lane);
    el.innerHTML = '<div class="vg-head"><div><button class="vg-btn" id="vg-back">← Groups</button></div>'
      + '<div style="flex:1"><div class="vg-h1">' + esc(g.label) + '</div><div class="vg-sub">' + esc(g.area) + ' · ' + c.n + ' vendos · 📟 ' + c.tg + ' · 📶 ' + c.sfi + (c.names ? ' · <b class="amb">✎ ' + c.names + ' names to check</b>' : '') + (c.late ? ' · <b class="red">⏰ ' + c.late + ' late</b>' : '') + (c.never ? ' · <b class="red">∅ ' + c.never + ' never</b>' : '') + '</div></div>'
      + '<div class="vg-actions"><button class="vg-btn" id="vg-tolist">📟 Telegram list</button></div></div>'
      + (g.brgys ? '<div class="vg-brgys">🏘 ' + esc(g.brgys) + '</div>' : '')
      + '<div class="vg-chips">' + chips + '</div>'
      + '<div class="vg-row"><input id="vg-q" class="vg-q" placeholder="Search sheet name, Telegram name, lane, VLAN or #id…" value="' + esc(st.q) + '">'
      + '<select id="vg-brgy" class="vg-sel" title="only this barangay (from the vendo record; blank ones show as no barangay)"><option value="">All barangays</option>'
      + Object.keys(brgyCount).sort().map(b => '<option value="' + esc(b) + '"' + (st.brgy === b ? ' selected' : '') + '>' + esc(b) + ' (' + brgyCount[b] + ')</option>').join('') + '</select></div>'
      + '<div class="vg-n">' + rows.length + ' of ' + c.n + ' shown · tap a vendo to open its card; a vendo with a names check opens on 🔗 Names, where you edit them</div>'
      + '<div class="vg-tw"><table class="vg-t"><thead><tr><th>#</th><th>Sheet Name</th><th>Telegram Name</th><th>SpawnFi lane</th><th>Names check</th><th>Last harvest</th><th>Last result</th><th>GPS · photo</th></tr></thead><tbody>'
      + (trs || '<tr><td colspan="8" class="mu" style="text-align:center;padding:18px">No vendo matches</td></tr>') + '</tbody></table></div>';
    el.querySelector('#vg-back').onclick = () => { st.open = null; renderGroups(); };
    el.querySelector('#vg-tolist').onclick = () => showList(true);
    el.querySelectorAll('.vg-chip').forEach(b => { b.onclick = () => { st.filt = b.dataset.f; renderList(loading); }; });
    el.querySelector('#vg-brgy').onchange = e => { st.brgy = e.target.value; renderList(loading); };
    const qb = el.querySelector('#vg-q');
    qb.oninput = () => { st.q = qb.value; const pos = qb.selectionStart; renderList(loading); const nq = el.querySelector('#vg-q'); nq.focus(); nq.setSelectionRange(pos, pos); };
    el.querySelectorAll('tbody tr[data-id]').forEach(tr => {
      tr.onclick = async () => {
        const v = st.vendos[tr.dataset.id]; if (!v || typeof window.htShowVendoProfile !== 'function') return;
        await window.htShowVendoProfile(v.sheet_name || v.tg_name || '', v.area || '', 'info', v.id);   // the card itself always opens on Info
        // a row with a names check goes on to 🔗 Names (owner's ask, 2026-12-28: fix the names right there); only if this card is still the one open
        if (tr.dataset.tab === 'names' && window._vpVendo && String(window._vpVendo.id) === String(v.id)) { const b = document.getElementById('vp-tab-names'); if (b) b.click(); }
      };
    });
  }

  // ── entry: runs each time the Vendos panel is shown ───────────────────────────────────────────
  async function shown() {
    const on = await switchOn();
    document.body.classList.toggle('vg-neo', on);
    const el = host(); if (!el) return;
    if (!on) { if (st.mode !== 'list') { el.style.display = 'none'; const l = document.getElementById('view-vlist'); if (l) l.style.display = 'block'; } return; }
    if (st.mode === 'list') return;                 // the owner chose the Telegram list this visit; keep it
    showList(false);
    if (st.loading) return;
    if (!st.at) el.innerHTML = '<div class="vg-head"><div class="vg-h1">Vendos by harvest group</div></div><div class="vg-sub" style="padding:20px;text-align:center">Loading groups…</div>';
    st.loading = true;
    try { await load(false); st.open ? renderList(false) : renderGroups(); }
    catch (e) { el.innerHTML = '<div class="vg-sub" style="padding:20px;color:#DF1A35">Could not load the groups: ' + esc(e.message) + '</div><button class="vg-btn" onclick="vgShow()">Try again</button>'; }
    st.loading = false;
  }
  window.vgShow = shown; window.vgShowList = showList;   // 2027-01-02: the Vendos hub's tiles use these
  function hook() {
    if (typeof window.showP !== 'function' || window.showP.__vg) return false;
    const orig = window.showP;
    const w = function (id, btn) { const r = orig.apply(this, arguments); if (id === 'vendos') { try { shown(); } catch (_) {} } return r; };
    w.__vg = true; window.showP = w; return true;
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (!hook()) { let n = 0; const t = setInterval(() => { if (hook() || ++n > 40) clearInterval(t); }, 250); }
    const p = document.getElementById('panel-vendos'); if (p && p.classList.contains('active')) shown();
  });

  // ── styles: the groups view, and the "shiny" card restyle (body.vg-neo only) ─────────────────
  const css = `
.vg{font-family:'Jakarta',Inter,system-ui,sans-serif}
.vg-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.vg-h1{font-size:17px;font-weight:700;letter-spacing:-.01em;color:#0b1a4f}
.vg-sub{font-size:11.5px;color:#64708c;margin-top:2px}
.vg-actions{display:flex;gap:6px;margin-left:auto}
.vg-btn{border:1px solid rgba(2,90,198,.25);background:#fff;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;color:#0b1a4f;transition:all .15s}
.vg-btn:hover{border-color:#025AC6;box-shadow:0 0 0 3px rgba(2,90,198,.12)}
.vg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.vg-card{text-align:left;cursor:pointer;font-family:inherit;border:1px solid rgba(2,90,198,.18);border-radius:16px;padding:14px 16px;color:#1e293b;
  background:radial-gradient(240px 110px at 100% 0%,rgba(0,229,255,.16),transparent 60%),linear-gradient(135deg,#ffffff 0%,#f3f7ff 100%);
  box-shadow:0 6px 18px rgba(2,90,198,.10);transition:transform .15s,box-shadow .15s}
.vg-card:hover{transform:translateY(-2px);box-shadow:0 12px 28px rgba(2,90,198,.18),0 0 0 2px rgba(0,229,255,.45)}
.vg-card-t{font-size:15px;font-weight:700;letter-spacing:-.01em;color:#0b1a4f}
.vg-card-a{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#64708c;margin-top:2px;font-weight:500}
.vg-card-n{font-size:30px;font-weight:700;margin-top:10px;letter-spacing:-.03em;color:#025AC6}.vg-card-n span{font-size:11px;font-weight:500;color:#64708c;margin-left:4px;letter-spacing:0}
.vg-card-row{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:8px;font-size:11.5px;font-weight:600;color:#334155}
.vg-card-row .amb{color:#b45309}.vg-card-row .red{color:#DF1A35}
.vg-card-b{font-size:11px;color:#334155;margin-top:6px;line-height:1.35}
.vg-brgys{font-size:11.5px;color:#334155;margin:0 0 6px}
.vg-row{display:flex;gap:6px;margin-bottom:6px}.vg-row .vg-q{margin-bottom:0;flex:1}
.vg-sel{border:1px solid rgba(2,90,198,.22);border-radius:10px;padding:0 10px;font-size:12px;font-family:inherit;background:#fff;color:#0b1a4f;max-width:46%}
.vg-q{width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid rgba(2,90,198,.22);border-radius:10px;font-size:13px;font-family:inherit;margin-bottom:6px;background:#fff}
.vg-q:focus{outline:none;border-color:#025AC6;box-shadow:0 0 0 3px rgba(2,90,198,.14)}
.vg-n{font-size:11px;color:#64708c;margin-bottom:6px}
.vg-tw{background:#fff;border:1px solid rgba(2,90,198,.12);border-radius:12px;overflow:auto;box-shadow:0 4px 14px rgba(2,90,198,.06)}
.vg-t{width:100%;border-collapse:collapse;font-size:12.5px}
.vg-t th{position:sticky;top:0;z-index:1;text-align:left;padding:8px 10px;font-size:10px;letter-spacing:.07em;text-transform:uppercase;color:#0b1a4f;font-weight:700;background:linear-gradient(180deg,#eaf1ff,#dbe7ff);border-bottom:1px solid rgba(2,90,198,.35)}
.vg-t td{padding:7px 10px;border-bottom:1px solid #eef2fb;vertical-align:top;cursor:pointer;font-weight:400}
.vg-t td b{font-weight:600}
.vg-t tbody tr:hover td{background:#eaf3ff}
.vg-small{font-size:10.5px;color:#64708c;margin-top:1px}
.vg .mu{color:#64708c}.vg .amb{color:#b45309}.vg .red{color:#DF1A35}.vg .grn{color:#028867}
.vg-pill{display:inline-block;padding:1px 8px;border-radius:999px;font-size:10.5px;font-weight:800;white-space:nowrap}
.vg-flags{white-space:nowrap;font-size:11px}
.vg-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}
.vg-chip{border:1px solid rgba(2,90,198,.22);background:#fff;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit;color:#0b1a4f;transition:all .15s}
.vg-chip b{font-weight:800;margin-left:2px}
.vg-chip:hover{border-color:#025AC6}
.vg-chip.on{background:linear-gradient(135deg,#0d3ba8,#311a8e);color:#fff;border-color:transparent;box-shadow:0 0 0 2px rgba(0,229,255,.35)}
.vg-chks{min-width:190px;max-width:260px}
.vg-chk{display:block;width:fit-content;margin:0 0 3px;padding:2px 8px;border-radius:8px;font-size:10.5px;font-weight:600;white-space:normal;line-height:1.3;background:#fef3c7;color:#7c3a00}
.vg-chk-none{background:#fde3e7;color:#DF1A35}.vg-chk-never{background:#fde3e7;color:#DF1A35}.vg-chk-lane{background:#eef2fb;color:#64708c}
/* the vendo card, shiny: fonts + colours only; every button, field and number stays where it is */
body.vg-neo #vp-inner{font-family:'Jakarta',Inter,system-ui,sans-serif!important;border-radius:18px!important;background:#f6f9ff!important;
  box-shadow:0 30px 80px rgba(3,20,70,.5),0 0 0 1px rgba(80,160,255,.35)!important}
body.vg-neo #vp-modal{background:rgba(5,12,40,.62)!important;backdrop-filter:blur(3px)}
body.vg-neo #vp-inner>div:first-child{padding:16px 20px!important;border-bottom:1px solid rgba(0,229,255,.4)!important;
  background:radial-gradient(520px 180px at 88% -30%,rgba(0,229,255,.38),transparent 60%),radial-gradient(300px 160px at 5% 120%,rgba(192,17,118,.35),transparent 60%),linear-gradient(120deg,#07123a 0%,#0d2f8c 55%,#3b1aa3 100%)!important}
body.vg-neo #vp-title{font-size:19px!important;font-weight:800!important;letter-spacing:-.01em;text-shadow:0 0 18px rgba(0,229,255,.5)}
body.vg-neo #vp-sub{font-size:10px!important;letter-spacing:.16em;text-transform:uppercase;color:rgba(160,220,255,.95)!important;margin-top:4px!important}
body.vg-neo #vp-edit-btn{border-color:rgba(0,229,255,.65)!important;background:rgba(0,229,255,.14)!important;font-weight:700!important;border-radius:999px!important;font-family:inherit!important}
body.vg-neo #vp-tabs{background:linear-gradient(180deg,#e6eeff,#f6f9ff)!important;border-bottom:1px solid rgba(2,90,198,.18)!important;padding:4px 8px 0!important;gap:2px}
body.vg-neo .vp-tab{font-family:inherit!important;font-size:12.5px!important;font-weight:700!important;padding:9px 16px!important;border-radius:10px 10px 0 0!important;letter-spacing:.01em;transition:background .15s}
body.vg-neo .vp-tab:hover{background:rgba(2,90,198,.08)!important}
body.vg-neo #vp-body{font-size:13.5px;zoom:1.04;background:radial-gradient(900px 300px at 50% -100px,rgba(2,90,198,.06),transparent 70%)}
body.vg-neo #vp-body table{border-radius:10px;overflow:hidden;box-shadow:0 2px 10px rgba(2,90,198,.08)}
body.vg-neo #vp-body th{background:linear-gradient(180deg,#0d2f8c,#07123a)!important;color:#cfe6ff!important;letter-spacing:.06em;text-transform:uppercase;font-size:10px!important;border-bottom:1px solid rgba(0,229,255,.45)!important}
body.vg-neo #vp-body thead tr{background:transparent!important}
body.vg-neo #vp-body button{font-family:inherit!important}
`;
  const style = document.createElement('style'); style.id = 'vg-style'; style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
})();
