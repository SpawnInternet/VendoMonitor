/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   NEW INSTALLS — LIVE COUNT AND SCREEN (2026-12-28, owner: "where is the new installed live count here? and
   details? i cannot see it" — stage B of the 17:30 ask)
   What it adds, while the dashboard is open and signed in, refreshed every 60 s:
     • a green count on the 🆕 New installs pill (Vendos strip) and on the top-bar New installs button:
       vendos created in the last 7 days + SpawnFi lanes with no vendo seen in the last 14 days;
     • a Live block on top of Vendos → 🆕 New installs: one card per new vendo — Sheet Name · Telegram Name · SpawnFi
       lane (or the most similar lane with no vendo, with ONE 🔗 Link button — the owner's tap, through the card's own
       RPC spawn_card_spawnfi_set, password + link guard, nothing links by itself) · barangay / area / VLAN / server ·
       harvest group and stop status · installers · GPS / photo · where the record came from · Open card; then the lanes
       with no vendo. A vendo that arrives while the page is open is flashed.
   dash.26 (the "still missing" list) keeps the rest of the panel; it redraws its host with innerHTML, so the block
   is put back by a MutationObserver whenever it goes. dash.28 (the pop-up) is untouched; its suggest() is reused.
   Switch spawn_settings.hq_installs_live (read through v_hq_switches_v1), default off → nothing runs.
   Test link while off: add ?installs=1 to the dashboard URL.
   Reads only: vendos, v_spawnfi_sites_v2, harvest_group_items, harvest_groups, v_hq_switches_v1 — all already allowed
   by spawn-gw-admin (dash.27 / dash.28 read the same). Phone numbers are never shown; contact_number is never read.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const EVERY = 60 * 1000, DAYS = 7, LANE_DAYS = 14;
  const FORCED = /[?&]installs=1\b/.test(location.search);
  const st = { on: false, rows: [], lanes: [], mine: {}, grp: {}, labels: {}, at: null, err: null, timer: null, known: null, flash: {}, busy: false, obs: false };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nophone = s => String(s == null ? '' : s).replace(/\+?\d[\d\s-]{8,}\d/g, m => m.replace(/\D/g, '').length >= 9 ? '' : m).replace(/\s+-\s+-/g, ' -').trim();
  const laneName = site => nophone(String(site || '').replace(/^SpawnFi vendo \d+ - /i, '').split(' - ')[0]).trim();
  const fd = d => d ? String(d).slice(0, 10) : '';
  const php = n => '₱' + Math.round(Number(n) || 0).toLocaleString();
  const phNow = () => new Date(Date.now() + 8 * 3600 * 1000);
  const hhmm = () => phNow().toISOString().slice(11, 16);
  const dayLabel = d => { if (!d) return ''; const t = new Date(fd(d) + 'T00:00:00+08:00'); const n = Math.round((phNow().setUTCHours(0, 0, 0, 0) - new Date(fd(d) + 'T00:00:00Z').getTime()) / 86400000); return (isNaN(t) ? fd(d) : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' })) + (n === 0 ? ' · today' : n === 1 ? ' · yesterday' : n > 1 ? ' · ' + n + ' d ago' : ''); };
  const agoDays = d => { const x = new Date(fd(d) + 'T00:00:00+08:00').getTime(); return isNaN(x) ? 999 : (Date.now() - x) / 86400000; };

  async function get(path) {
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
    if (!r.ok) throw new Error('read ' + r.status);
    return r.json();
  }

  // where the record came from: the first "Added …" sentence of admin_notes, phone-free, cut at a word
  function src(v) {
    const n = String(v.admin_notes || '');
    const m = n.match(/Added (?:by|on|\d)[^.;\n(]{0,110}/i);
    let s = m ? nophone(m[0]).trim() : '';
    if (s.length > 96) s = s.slice(0, 96).replace(/\s+\S*$/, '') + '…';
    return s || 'new record';
  }

  // ── the poll ───────────────────────────────────────────────────────────────────────
  async function tick() {
    if (!st.on || st.busy) return;
    if (!window.__ADMIN_GW_TOKEN && !FORCED) return;   // not signed in yet
    st.busy = true;
    try {
      const since = new Date(Date.now() - DAYS * 86400000).toISOString();
      const [rows, lanes] = await Promise.all([
        get('vendos?status=eq.active&created_at=gte.' + encodeURIComponent(since) + '&select=id,sheet_name,tg_name,no_tg,area,barangay,vlan,server_name,address,date_installed,installer,created_at,admin_notes,lat,photo_url&order=created_at.desc&limit=100'),
        get('v_spawnfi_sites_v2?vendo_id=is.null&select=router_name,vlan,area,site_name,first_day,last_sale,today_pesos,d7_pesos,suggested_vendo_id,suggest_grade&order=first_day.desc&limit=200')
      ]);
      const ids = (rows || []).map(v => v.id);
      let mine = [], items = [], groups = [];
      if (ids.length) {
        [mine, items, groups] = await Promise.all([
          get('v_spawnfi_sites_v2?vendo_id=in.(' + ids.join(',') + ')&select=vendo_id,router_name,vlan,site_name,d7_pesos,last_sale'),
          get('harvest_group_items?vendo_id=in.(' + ids.join(',') + ')&select=vendo_id,group_run_id,status'),
          Object.keys(st.labels).length && Date.now() - (st.labelsAt || 0) < 10 * 60 * 1000 ? [] : get('harvest_groups?select=id,group_label,status&limit=300')
        ]);
      }
      if (groups.length) { st.labels = {}; groups.forEach(g => { st.labels[g.id] = g.group_label || ('Group ' + g.id); }); st.labelsAt = Date.now(); }
      st.mine = {}; (mine || []).forEach(l => { (st.mine[l.vendo_id] = st.mine[l.vendo_id] || []).push(l); });
      st.grp = {}; (items || []).forEach(i => { (st.grp[i.vendo_id] = st.grp[i.vendo_id] || []).push(i); });
      st.lanes = (lanes || []).filter(l => l.first_day && agoDays(l.first_day) <= LANE_DAYS);
      // a vendo that arrives while the page is open flashes
      const now = {}; (rows || []).forEach(v => { now[v.id] = 1; });
      if (st.known) Object.keys(now).forEach(id => { if (!st.known[id]) st.flash[id] = Date.now(); });
      st.known = now;
      st.rows = rows || []; st.at = hhmm(); st.err = null;
    } catch (e) { st.err = e.message; console.warn('[installs-live] poll', e.message); }
    st.busy = false;
    badges(); draw();
  }
  const count = () => st.rows.length + st.lanes.length;

  // ── the counts on the pill and the top-bar button ───────────────────────────────────
  function badge(el) {
    if (!el) return;
    let b = el.querySelector('.il-badge');
    const n = count();
    if (!st.at) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'il-badge'; el.appendChild(b); }
    b.textContent = n; b.title = st.rows.length + ' new vendo' + (st.rows.length === 1 ? '' : 's') + ' in ' + DAYS + ' days · ' + st.lanes.length + ' lane' + (st.lanes.length === 1 ? '' : 's') + ' with no vendo · live, checked ' + st.at;
    b.classList.toggle('il-zero', n === 0);
  }
  function badges() {
    badge(document.getElementById('nav-newinstalls'));
    badge(document.querySelector('#subnav [data-sub="newvendos"]'));
  }

  // ── the Live block on top of Vendos → 🆕 New installs ───────────────────────────────
  function lanePart(v) {
    const mine = st.mine[v.id] || [];
    if (mine.length) return '<div class="il-lane ok">📶 ' + esc(mine.map(l => l.router_name.replace(/^spawnfi-/i, '') + ' VLAN ' + l.vlan + (l.d7_pesos != null ? ' · 7 d ' + php(l.d7_pesos) : '')).join(' · ')) + '</div>';
    const sug = window.__vgLive && typeof window.__vgLive.suggest === 'function' ? window.__vgLive.suggest(v, st.lanes) : [];
    const top = sug[0];
    if (!top) return '<div class="il-lane none">📶 no SpawnFi lane yet' + (st.lanes.length ? ' · none of the ' + st.lanes.length + ' lane' + (st.lanes.length === 1 ? '' : 's') + ' with no vendo looks like it' : '') + '</div>';
    return '<div class="il-lane sug">📶 looks like <b>' + esc(top.lane.router_name.replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(top.lane.vlan) + '</b> <span class="il-mu">' + esc(top.name) + '</span> <span class="il-g il-g-' + esc(top.grade.replace(/\s/g, '')) + '">' + esc(top.grade) + '</span>'
      + '<span class="il-ps">' + top.proofs.map(p => '<i>' + esc(p.t) + '</i>').join('') + '</span>'
      + '<button class="il-btn il-link" data-link="' + esc(top.lane.router_name) + '|' + esc(top.lane.vlan) + '" data-v="' + v.id + '">🔗 Link</button></div>';
  }
  function cardVendo(v) {
    const g = st.grp[v.id] || [];
    const grp = g.length ? g.map(i => '🗂 ' + esc(st.labels[i.group_run_id] || ('Group ' + i.group_run_id)) + ' <span class="il-mu">' + esc(String(i.status || '').replace(/_/g, ' ')) + '</span>').join(' · ') : '<span class="il-amb">🗂 no harvest group yet</span>';
    const flash = st.flash[v.id] && Date.now() - st.flash[v.id] < 10 * 60 * 1000;
    return '<div class="il-card' + (flash ? ' il-new' : '') + '" data-id="' + v.id + '">'
      + '<div class="il-top"><span class="il-day">' + esc(dayLabel(v.date_installed || v.created_at)) + (v.date_installed ? '' : ' <span class="il-mu">(added)</span>') + '</span><span class="il-id">#' + v.id + '</span></div>'
      + '<div class="il-name">' + esc(v.sheet_name || '(no sheet name)') + '</div>'
      + '<div class="il-line">📟 ' + (v.tg_name ? esc(v.tg_name) : v.no_tg ? '<span class="il-mu">no Telegram</span>' : '<span class="il-amb">no Telegram Name yet</span>') + '</div>'
      + lanePart(v)
      + '<div class="il-line">' + (v.barangay ? '🏘 ' + esc(v.barangay) + ' · ' : '') + esc(v.area || '') + (v.vlan ? ' · VLAN ' + esc(v.vlan) : '') + (v.server_name ? ' · ' + esc(String(v.server_name).replace(/^spawnfi-/i, '')) : '') + '</div>'
      + '<div class="il-line">' + grp + '</div>'
      + '<div class="il-line">👷 ' + (v.installer ? esc(nophone(v.installer)) : '<span class="il-mu">installer not written</span>') + '</div>'
      + '<div class="il-line">' + (v.lat != null ? '📍 GPS' : '<span class="il-amb">📍 no GPS</span>') + ' · ' + (v.photo_url ? '📷 photo' : '<span class="il-mu">no photo</span>') + '</div>'
      + '<div class="il-line il-mu">' + esc(src(v)) + '</div>'
      + '<div class="il-row"><button class="il-btn il-ghost" data-open="' + v.id + '">Open card</button></div>'
      + '</div>';
  }
  function cardLane(l) {
    return '<div class="il-card il-lanecard"><div class="il-top"><span class="il-day">' + esc(dayLabel(l.first_day)) + '</span><span class="il-id">lane</span></div>'
      + '<div class="il-name">' + esc(l.router_name.replace(/^spawnfi-/i, '')) + ' · VLAN ' + esc(l.vlan) + '</div>'
      + '<div class="il-line">' + esc(laneName(l.site_name)) + (l.area ? ' · ' + esc(l.area) : '') + '</div>'
      + '<div class="il-line il-mu">today ' + php(l.today_pesos) + ' · 7 d ' + php(l.d7_pesos) + (l.last_sale ? ' · last sale ' + esc(fd(l.last_sale)) : '') + '</div>'
      + (l.suggested_vendo_id ? '<div class="il-line">the matcher suggests vendo #' + esc(l.suggested_vendo_id) + (l.suggest_grade ? ' <span class="il-g">' + esc(l.suggest_grade) + '</span>' : '') + '</div><div class="il-row"><button class="il-btn il-ghost" data-open="' + esc(l.suggested_vendo_id) + '">Open that vendo</button></div>'
        : '<div class="il-line il-amb">no vendo record for this lane yet</div>')
      + '</div>';
  }
  function html() {
    const n = count();
    const head = '<div class="il-head"><span class="il-dot' + (st.err ? ' bad' : '') + '"></span><b>Live</b>'
      + (st.at ? ' · <b>' + st.rows.length + '</b> new vendo' + (st.rows.length === 1 ? '' : 's') + ' in ' + DAYS + ' days · <b>' + st.lanes.length + '</b> lane' + (st.lanes.length === 1 ? '' : 's') + ' with no vendo · checked ' + esc(st.at) + ' · every minute' : ' · first look…')
      + (st.err ? ' · <span class="il-amb">could not refresh (' + esc(st.err) + ')</span>' : '')
      + '<span class="il-sp"></span><button class="il-btn il-ghost" data-refresh="1">↻ Now</button></div>';
    const body = !st.at ? '' : n === 0 ? '<div class="il-empty">Nothing new in the last ' + DAYS + ' days. A new vendo or a new SpawnFi lane shows here within a minute.</div>'
      : '<div class="il-grid">' + st.rows.map(cardVendo).join('') + st.lanes.map(cardLane).join('') + '</div>';
    return head + body;
  }
  function draw() {
    const host = document.getElementById('newvendos-host'); if (!host) return;
    let box = document.getElementById('il-live');
    if (!box) { box = document.createElement('div'); box.id = 'il-live'; host.insertBefore(box, host.firstChild); wire(box); }
    box.innerHTML = html();
  }
  function wire(box) {
    box.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.refresh) { tick(); return; }
      if (b.dataset.open) { openCard(Number(b.dataset.open)); return; }
      if (b.dataset.link) { const [router, vlan] = b.dataset.link.split('|'); linkLane(Number(b.dataset.v), router, Number(vlan), b); }
    });
  }
  async function openCard(id) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.htShowVendoProfile !== 'function') return;
    const v = st.rows.find(x => x.id === id);
    let name = v ? (v.sheet_name || v.tg_name) : null, area = v ? v.area : null;
    if (!name) { try { const r = await get('vendos?id=eq.' + id + '&select=sheet_name,tg_name,area'); if (r[0]) { name = r[0].sheet_name || r[0].tg_name; area = r[0].area; } } catch (_) {} }
    await window.htShowVendoProfile(name || ('#' + id), area, 'info', id);
  }
  // ONE button: the owner's tap links the suggested lane through the card's own RPC (password + link guard), as the pop-up does.
  async function linkLane(id, router, vlan, btn) {
    const v = st.rows.find(x => x.id === id); if (!v) return;
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.vpPw !== 'function' || typeof window.vpRpc !== 'function') { if (window.toast) toast('Card not loaded yet — open the card and link there'); return; }
    const pw = await window.vpPw('link ' + router + ' VLAN ' + vlan + ' to ' + (v.sheet_name || '#' + v.id)); if (!pw) return;
    btn.disabled = true; btn.textContent = 'Linking…';
    try {
      const r = await window.vpRpc('spawn_card_spawnfi_set', { p_vendo_id: v.id, p_router: router, p_vlan: vlan, p_pw: pw });
      if (window.toast) toast('✅ SpawnFi linked' + (r && r.sales_relinked != null ? ' · ' + r.sales_relinked + ' sales now counted' : ''));
      tick();
    } catch (e) { btn.disabled = false; btn.textContent = '🔗 Link'; if (window.toast) toast('Not linked: ' + e.message); }
  }

  // dash.26 redraws its host with innerHTML and dash.19 redraws the strip: put the block and the count back each time
  function observe() {
    if (st.obs) return;
    const host = document.getElementById('newvendos-host'), bar = document.getElementById('subnav');
    if (!host || !bar) return;
    st.obs = true;
    new MutationObserver(() => { if (st.at && !document.getElementById('il-live')) draw(); }).observe(host, { childList: true });
    new MutationObserver(() => { const p = bar.querySelector('[data-sub="newvendos"]'); if (p && !p.querySelector('.il-badge')) badge(p); }).observe(bar, { childList: true, subtree: true });
  }

  // ── switch + start ─────────────────────────────────────────────────────────────────
  async function readSwitch() {
    if (FORCED) return true;
    try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_installs_live'); return !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); }
    catch (_) { return false; }
  }
  async function start() {
    if (st.timer) return;
    st.on = await readSwitch();
    if (!st.on) { setTimeout(start, 5 * 60 * 1000); return; }
    css(); observe();
    tick(); st.timer = setInterval(tick, EVERY);
  }
  function css() {
    if (document.getElementById('il-css')) return;
    const c = document.createElement('style'); c.id = 'il-css'; c.textContent = `
.il-badge{display:inline-block;margin-left:6px;min-width:18px;padding:0 6px;border-radius:999px;background:#0E8A5F;color:#fff;font-size:10.5px;font-weight:800;line-height:18px;text-align:center;vertical-align:middle;box-shadow:0 0 0 2px #fff}
.il-badge.il-zero{background:#9aa3b8}
#nav-newinstalls .il-badge{position:absolute;top:4px;right:6px;margin:0}
#il-live{margin:4px 8px 14px;padding:12px 14px;border-radius:16px;background:linear-gradient(135deg,#e6f4ee,#f3fbf7 60%,#fff);border:1px solid #bfe3d1;font-family:Inter,system-ui,sans-serif;color:#0b1a4f}
.il-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px;color:#064e3b}
.il-head b{font-weight:800}.il-sp{flex:1}
.il-dot{width:9px;height:9px;border-radius:50%;background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.25);animation:il-pulse 2s infinite}
.il-dot.bad{background:#f59e0b;animation:none}
@keyframes il-pulse{0%{box-shadow:0 0 0 2px rgba(16,185,129,.35)}70%{box-shadow:0 0 0 7px rgba(16,185,129,0)}100%{box-shadow:0 0 0 2px rgba(16,185,129,0)}}
.il-empty{margin-top:8px;font-size:12.5px;color:#64708c}
.il-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;margin-top:10px}
.il-card{background:#fff;border:1px solid #d9e7df;border-radius:14px;padding:10px 12px;font-size:12.5px;line-height:1.4;box-shadow:0 2px 8px rgba(11,26,79,.05)}
.il-card.il-new{border-color:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.25);animation:il-in .5s ease-out}
@keyframes il-in{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}
.il-lanecard{background:#f8fafc;border-style:dashed}
.il-top{display:flex;justify-content:space-between;font-size:11px;color:#64708c}
.il-day{font-weight:700;color:#0E8A5F}.il-id{font-weight:600}
.il-name{font-size:15px;font-weight:800;margin:2px 0 2px;color:#0b1a4f}
.il-line{margin-top:2px}.il-mu{color:#64708c;font-weight:400}.il-amb{color:#b45309;font-weight:600}
.il-lane{margin:6px 0;padding:6px 9px;border-radius:10px;background:#f3f7ff;border:1px solid rgba(2,90,198,.14);font-size:12px}
.il-lane.ok{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}.il-lane.none{background:#f8fafc;color:#64708c;border-style:dashed}.il-lane.sug{background:#fffbeb;border-color:#fde68a}
.il-g{display:inline-block;margin-left:4px;padding:0 6px;border-radius:999px;font-size:10px;font-weight:700;background:#e2e8f0;color:#334155}.il-g-sure{background:#dcfce7;color:#166534}.il-g-look{background:#fef3c7;color:#92400e}
.il-ps{display:block;margin-top:3px}.il-ps i{display:inline-block;font-style:normal;font-size:10.5px;padding:1px 7px;border-radius:999px;background:#e0e7ff;color:#3730a3;font-weight:600;margin:2px 4px 0 0}
.il-row{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.il-btn{border:none;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit}
.il-link{background:#025AC6;color:#fff;margin-top:5px}.il-link:disabled{opacity:.6}
.il-ghost{background:#fff;color:#0E8A5F;border:1px solid #9fd6bb}`;
    document.head.appendChild(c);
  }

  window.__installsLive = { st, tick, draw, html, count };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1800)); else setTimeout(start, 1800);
})();
