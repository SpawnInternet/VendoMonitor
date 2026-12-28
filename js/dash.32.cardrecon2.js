/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   VENDO CARD → RECONCILIATION TAB, ROOMY LAYOUT (2026-12-28, stage A of the owner's ask)
   Owner: "arrange it so it is not crowded, make the window bigger, add who is the collector, Total Coins then Gap then
   Comment (surplus or deficit), use the bucket so it stays — no loading every time I open reconciliation, make it
   colorful and pretty."
   SAME FIGURES, SAME FUNCTIONS as the Recon tab: every harvest row is still produced by _rcRowHtml (dash.1.harvest.js)
   on the rows dash.30 builds (window.__cardRecon.buildRows); this file only LIFTS the cells out of that table row and
   arranges them in a wide, tinted card row: date · time · collector · route · window │ Coins │ income (📒 Bashang,
   Telegram, 📶 SpawnFi, ☁ Cloud, total) │ Gap (coins − income, large) │ Comment (the Recon flag pill) │ ✅ OK · 💳 Account
   · note. ✅ / 💳 / undo / note save through rcConfirmRow / rcAccountRow / rcClearConfirm / rcSaveNote as everywhere.
   No loading: the tab paints at once from the copy kept in the browser for this vendo (localStorage, last 40 vendos),
   then re-reads in the background (harvests + the 5-minute snapshot bucket already in memory) and repaints only when a
   figure changed. The card window grows to 1180px while this tab is open and shrinks back on another tab.
   Switch spawn_settings.hq_card_recon_v2 (read through v_hq_switches_v1), default off → dash.30's table (or the old
   one) untouched. Test link while off: ?cardrecon2=1. Needs dash.30 (buildRows) and dash.1 (the row renderer).
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const SNAP = SB + '/storage/v1/object/public/harvest-history-cache/recon_cache.json';
  const FORCED = /[?&]cardrecon2=1\b/.test(location.search);
  const WIDE = '1180px', NARROW = '860px', KEEP = 40, LS = 'cr2_v1_';
  const st = { on: false, installed: false, byId: {}, rows: [], vendoId: null, sfiOn: false, seq: 0, fromCache: false };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Number(v || 0);
  const php = v => typeof _php === 'function' ? _php(v) : '₱' + Math.round(num(v)).toLocaleString();
  async function get(path) { const r = await fetch(SB + '/rest/v1/' + path, { headers: H }); if (!r.ok) throw new Error('read ' + r.status); return r.json(); }

  // ── the browser copy: rows of the last 40 vendos opened, so the tab paints before any read ──
  function cacheGet(id) { try { const s = localStorage.getItem(LS + id); return s ? JSON.parse(s) : null; } catch (_) { return null; } }
  function cachePut(id, data) {
    try {
      localStorage.setItem(LS + id, JSON.stringify(data));
      const idx = (JSON.parse(localStorage.getItem(LS + 'idx') || '[]')).filter(x => x !== id); idx.push(id);
      while (idx.length > KEEP) localStorage.removeItem(LS + idx.shift());
      localStorage.setItem(LS + 'idx', JSON.stringify(idx));
    } catch (_) { try { localStorage.removeItem(LS + 'idx'); } catch (__) {} }
  }

  async function snapshot() {
    if (window._rcSnap && Array.isArray(window._rcSnap.rows)) return window._rcSnap;
    try {
      const r = await fetch(SNAP + '?t=' + Math.floor(Date.now() / 120000)); if (!r.ok) return null;
      const d = await r.json();
      if (!window._rcSnap) { window._rcSnap = d; if (Array.isArray(d.aliases) && typeof _rcSetAliases === 'function') _rcSetAliases(d.aliases); if (d.feed && d.feed.names) window._rcFeed = d.feed; }
      return d;
    } catch (_) { return null; }
  }

  // ── CSS ───────────────────────────────────────────────────────────────────────────────────
  const TINT = { ok: ['#16a34a', '#f0fdf4'], warn: ['#f59e0b', '#fffbeb'], alert: ['#ef4444', '#fef2f2'], check: ['#0ea5e9', '#f0f9ff'], paused: ['#8b5cf6', '#f5f3ff'], nodata: ['#94a3b8', '#f8fafc'] };
  function css() {
    if (document.getElementById('cr2-css')) return;
    const c = document.createElement('style'); c.id = 'cr2-css';
    c.textContent = [
      '.cr2{font-family:inherit;animation:none;}',
      '.cr2-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:12px 16px;border-radius:14px;background:linear-gradient(135deg,#eef2ff,#f5f3ff 60%,#ecfeff);border:1px solid #e0e7ff;margin-bottom:12px;}',
      '.cr2-top .cr2-n{font-size:15px;font-weight:900;color:#312e81;}',
      '.cr2-top .rca-sum{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:#475569;margin-left:auto;}',
      '.cr2-head{display:grid;grid-template-columns:200px 110px 190px 140px 170px minmax(200px,1fr);gap:12px;padding:0 16px 6px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#64748b;}',
      '.cr2-row{display:grid;grid-template-columns:200px 110px 190px 140px 170px minmax(200px,1fr);gap:12px;align-items:center;padding:12px 16px;border-radius:14px;margin-bottom:8px;border:1px solid #e5e7eb;border-left-width:6px;background:#fff;transition:box-shadow .15s;}',
      '.cr2-row:hover{box-shadow:0 6px 18px rgba(15,23,42,.08);}',
      '.cr2-row.is-done{opacity:.82;}',
      '.cr2-when{min-width:0;} .cr2-when .d{font-size:14px;font-weight:900;color:#0f172a;} .cr2-when .t{font-size:11px;color:#64748b;margin-top:1px;}',
      '.cr2-when .who{display:inline-flex;align-items:center;gap:4px;margin-top:5px;font-size:11px;font-weight:800;color:#1d4ed8;background:#dbeafe;border-radius:99px;padding:2px 8px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cr2-when .win{font-size:10.5px;color:#64748b;margin-top:4px;} .cr2-when .win b{color:#334155;}',
      '.cr2-coins{font-size:19px;font-weight:900;color:#0f172a;font-variant-numeric:tabular-nums;} .cr2-coins small{display:block;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:.04em;}',
      '.cr2-inc{font-size:11.5px;color:#334155;line-height:1.5;} .cr2-inc .l{display:flex;justify-content:space-between;gap:8px;} .cr2-inc .l span:first-child{color:#64748b;} .cr2-inc .l b{font-variant-numeric:tabular-nums;}',
      '.cr2-inc .tot{border-top:1px dashed #cbd5e1;margin-top:3px;padding-top:3px;font-weight:800;color:#0f172a;}',
      '.cr2-inc .rca-pill{font-size:9.5px;} .cr2-inc div[style*="font-size:8.5px"]{font-size:9.5px !important;}',
      '.cr2-gap{text-align:center;} .cr2-gap b{font-size:20px !important;} .cr2-gap div[style*="/day"],.cr2-gap div{font-size:10.5px !important;}',
      '.cr2-flag{text-align:center;} .cr2-flag .rca-pill{font-size:11.5px;padding:5px 12px;} .cr2-flag div{margin-top:5px !important;font-size:10px !important;white-space:normal;}',
      '.cr2-act{display:flex;flex-direction:column;gap:4px;} .cr2-act .rca-note{max-width:260px;}',
      '.cr2-ref{font-size:10.5px;color:#64748b;padding:6px 4px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap;}',
      '.cr2-ref .pill{background:#f1f5f9;border-radius:99px;padding:2px 8px;font-weight:700;color:#475569;}',
      '@media (max-width:1100px){.cr2-head{display:none;} .cr2-row{grid-template-columns:1fr 1fr 1fr;} .cr2-act{grid-column:1/-1;flex-direction:row;align-items:center;flex-wrap:wrap;}}'
    ].join('\n');
    document.head.appendChild(c);
  }

  // ── one harvest: lift the cells out of the Recon tab's own <tr> and lay them out wide ──────
  function withSfi(on, fn) { const o = window._rcSfiOn; window._rcSfiOn = () => on; try { return fn(); } finally { window._rcSfiOn = o; } }
  function cells(h, showCloud) {
    const t = document.createElement('table'); t.innerHTML = '<tbody>' + _rcRowHtml(h, showCloud, true) + '</tbody>';
    const tr = t.querySelector('tr'), td = [...tr.querySelectorAll('td')].map(x => x.innerHTML), n = td.length;
    const idx = { harvested: 2, window: 3, coins: 4, book: 5, tg: 6, sfi: st.sfiOn ? 7 : -1, cloud: showCloud ? (st.sfiOn ? 8 : 7) : -1 };
    idx.total = (st.sfiOn || showCloud) ? n - 4 : -1; idx.gap = n - 3; idx.flag = n - 2; idx.act = n - 1;
    const at = i => i >= 0 ? td[i] : '';
    return { done: tr.classList.contains('is-done'), harvested: at(idx.harvested), window: at(idx.window), coins: at(idx.coins), book: at(idx.book), tg: at(idx.tg), sfi: at(idx.sfi), cloud: at(idx.cloud), total: at(idx.total), gap: at(idx.gap), flag: at(idx.flag), act: at(idx.act) };
  }
  function rowHtml(h, showCloud) {
    const c = cells(h, showCloud), tint = TINT[h.flag] || TINT.nodata;
    const time = h.rpc_submitted_at ? String(h.rpc_submitted_at).split(' ').slice(1).join(' ') : '';
    const ws = String(h.rpc_window_start || h.harvest_window_start || '').slice(5, 10), we = String(h.rpc_submitted_at || h.harvest_date || '').slice(5, 10);
    const days = typeof _rcDays === 'function' ? _rcDays(h) : null;
    const who = h.collector && h.collector !== 'Unknown' ? '👤 ' + esc(h.collector) : '👤 collector unknown';
    const sfiLanes = st.sfiOn && typeof _rcSfiName === 'function' ? _rcSfiName(h) : '';
    const line = (label, html, color) => html ? '<div class="l"><span>' + label + '</span><b style="color:' + color + '">' + html + '</b></div>' : '';
    return '<div class="cr2-row' + (c.done ? ' is-done' : '') + '" data-id="' + h.id + '" style="border-left-color:' + tint[0] + ';background:' + tint[1] + ';">'
      + '<div class="cr2-when"><div class="d">' + esc(h.harvest_date || '—') + '</div>'
      + '<div class="t">' + (time ? '🕒 ' + esc(time) + ' · ' : '') + '<span style="font-family:monospace;font-weight:700;color:#2563eb;">' + esc(h.route_code || '') + '</span></div>'
      + '<div class="who" title="Collector who submitted this harvest">' + who + '</div>'
      + '<div class="win" title="Income window: day after the previous harvest → this submit">' + (days ? '<b>' + days + 'd</b> · ' : '') + esc(ws) + ' → ' + esc(we) + '</div></div>'
      + '<div class="cr2-coins">' + c.coins + '<small>TOTAL COINS</small></div>'
      + '<div class="cr2-inc">' + line('📒 Bashang', c.book, '#0f172a') + line('📡 Telegram', c.tg, '#0f172a')
      + (st.sfiOn ? line('📶 SpawnFi', c.sfi, '#5b21b6') : '') + (showCloud ? line('☁ Cloud', c.cloud, '#028867') : '')
      + (c.total ? '<div class="l tot"><span>Total sales</span><b>' + c.total + '</b></div>' : '')
      + (sfiLanes ? '<div style="font-size:9.5px;color:#7c3aed;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + esc(sfiLanes) + '">📶 ' + esc(sfiLanes) + '</div>' : '') + '</div>'
      + '<div class="cr2-gap">' + c.gap + '<div style="font-size:9.5px;color:#94a3b8;letter-spacing:.04em;margin-top:2px;">GAP · coins − sales</div></div>'
      + '<div class="cr2-flag">' + c.flag + '</div>'
      + '<div class="cr2-act">' + c.act + '</div></div>';
  }
  // Owner 2026-12-28: "add a pull out button too". Opens the card's own pull-out dialog (vpConfirmPullout on the Info tab:
  // admin password + reason, marks the vendo pulled_out). Nothing new is written by this file.
  function pulloutBtn() {
    const v = window._vpVendo; if (!v || typeof window.vpConfirmPullout !== 'function') return '';
    if (v.status === 'pulled_out') return '<span class="rca-pill" style="background:#fee2e2;color:#991b1b;">📍 pulled out</span>';
    return '<button type="button" onclick="vpConfirmPullout()" title="Pull this vendo out (admin password asked). Same dialog as the Info tab." style="height:30px;padding:0 12px;border:1.5px solid #fca5a5;background:#fff5f5;color:#b91c1c;border-radius:9px;font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit;">📍 Pull out</button>';
  }
  function draw(body) {
    const rows = st.rows; css(); if (typeof _rcEnsureCss === 'function') _rcEnsureCss();
    if (typeof _rcComputeSharedFeeds === 'function') _rcComputeSharedFeeds(rows);
    const showCloud = rows.some(r => r.cloud_income != null);
    const html = withSfi(st.sfiOn, () =>
      '<div class="spw-rc cr2" style="animation:none;">'
      + '<div class="cr2-top"><span class="cr2-n">📒 ' + rows.length + ' harvest' + (rows.length === 1 ? '' : 's') + '</span>' + _rcCountPills(rows) + '<div class="rca-sum">' + _rcSumHtml(rows) + '</div>' + pulloutBtn() + '</div>'
      + '<div class="cr2-head"><div>Harvested · collector</div><div>Total coins</div><div>Sales inside the window</div><div style="text-align:center">Gap</div><div style="text-align:center">Comment</div><div>Confirm / note</div></div>'
      + rows.map(h => rowHtml(h, showCloud)).join('')
      + '<div class="cr2-ref"><span class="pill">' + (st.fromCache ? '⚡ from your last look · refreshing' : '✓ fresh') + '</span><span>Same figures and buttons as the Recon tab. Recent harvests use the 5-minute snapshot, older ones what the reconciliation last saved.</span></div></div>');
    body.innerHTML = html;
  }
  function redraw() {
    const body = document.getElementById('vp-body');
    if (!body || window._vpTabNow !== 'recon' || !st.rows.length) return;
    const ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('rca-note') && body.contains(ae)) return;
    const top = body.scrollTop; draw(body); body.scrollTop = top;
  }
  function setWide(on) { const m = document.getElementById('vp-inner'); if (m) m.style.maxWidth = on ? WIDE : NARROW; }

  // ── load: browser copy first, then the live read; repaint only if anything changed ────────
  async function load(v) {
    const sfiOn = typeof _rcSfiSwitch === 'function' ? await _rcSfiSwitch() : false;
    const trusted = (typeof _rcS === 'object' && _rcS && _rcS.trusted) || [];
    const [harvests, lanes, office, snap] = await Promise.all([
      get('harvests?vendo_id=eq.' + v.id + '&select=id,vendo_id,tg_name,sheet_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,harvested_at,harvest_date,collector,harvest_window_start,recon_window_start,route_code,admin_notes,reconcile_status,recon_account,recon_by,recon_marked_at,tg_income,cloud_income,spawnfi_income,recon_gap,recon_flag,recon_at,status,is_test&order=harvest_date.desc,id.desc&limit=500'),
      sfiOn ? get('v_spawnfi_sites_v2?link_status=eq.linked&vendo_id=eq.' + v.id + '&select=vendo_id,router_name,vlan,site_name') : [],
      get('office_harvest_records?vendo_id=eq.' + v.id + '&select=vendo_id,record_date,amount&limit=1000').catch(() => []),
      snapshot()
    ]);
    const rows = window.__cardRecon.buildRows(harvests, snap && snap.rows, lanes || [], office || [], sfiOn, trusted, v);
    return { rows, sfiOn, at: Date.now() };
  }
  function show(body, data, fromCache) {
    st.rows = data.rows; st.sfiOn = data.sfiOn; st.fromCache = fromCache; st.byId = {}; data.rows.forEach(r => { st.byId[r.id] = r; });
    if (!data.rows.length) { body.innerHTML = '<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">No harvest in the app yet</div>'; return; }
    draw(body);
  }
  async function render(orig) {
    const v = window._vpVendo, body = document.getElementById('vp-body');
    if (!v || !v.id || !body || !window.__cardRecon || typeof window._rcRowHtml !== 'function') return orig();
    const seq = ++st.seq, open = window._vpOpenSeq;
    const mine = () => seq === st.seq && open === window._vpOpenSeq && window._vpTabNow === 'recon';
    st.vendoId = v.id; setWide(true);
    const cached = cacheGet(v.id);
    if (cached && Array.isArray(cached.rows)) show(body, cached, true);
    else body.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;font-size:13px;">Loading…</div>';
    try {
      const fresh = await load(v);
      if (!mine()) return;
      const same = cached && JSON.stringify(cached.rows) === JSON.stringify(fresh.rows) && cached.sfiOn === fresh.sfiOn;
      cachePut(v.id, fresh);
      if (same) { st.fromCache = false; const p = body.querySelector('.cr2-ref .pill'); if (p) p.textContent = '✓ fresh'; return; }
      const ae = document.activeElement;
      if (cached && ae && ae.classList && ae.classList.contains('rca-note') && body.contains(ae)) { st.rows = fresh.rows; st.sfiOn = fresh.sfiOn; st.byId = {}; fresh.rows.forEach(r => { st.byId[r.id] = r; }); return; }
      const top = body.scrollTop; show(body, fresh, false); body.scrollTop = top;
    } catch (e) {
      if (!mine()) return;
      if (!cached) body.innerHTML = '<div style="padding:20px;text-align:center;color:#dc2626;">Could not load: ' + esc(e.message) + '</div>';
      else { const p = body.querySelector('.cr2-ref .pill'); if (p) p.textContent = '⚠ could not refresh — showing your last look'; }
    }
  }

  // ── wiring ────────────────────────────────────────────────────────────────────────────────
  // This wrapper must stay OUTSIDE dash.30's (and the lazy dash.1 load can re-declare vpRenderRecon), so it is
  // re-asserted on a slow timer: whatever vpRenderRecon is now becomes the inner function.
  function wrapRender() {
    if (typeof window.vpRenderRecon !== 'function' || window.vpRenderRecon === st.wrapper) return;
    const inner = window.vpRenderRecon;
    st.wrapper = function () { return st.on ? render(() => inner.apply(this, arguments)) : inner.apply(this, arguments); };
    window.vpRenderRecon = st.wrapper;
  }
  function install() {
    if (st.installed || typeof window.vpRenderRecon !== 'function' || typeof window._rcRowHtml !== 'function' || !window.__cardRecon) return;
    if (window.__cardRecon.st.on && !window.__cardRecon.st.installed) return;   // dash.30 wraps first; this file wraps outside it
    st.installed = true;
    wrapRender();
    if (typeof window.vpTab === 'function') { const o = window.vpTab; window.vpTab = function (tab) { if (st.on && tab !== 'recon') setWide(false); return o.apply(this, arguments); }; }
    if (typeof window._rcRow === 'function') { const o = window._rcRow; window._rcRow = function (id) { return o.apply(this, arguments) || st.byId[id]; }; }
    if (typeof window.rcShowNamesById === 'function') {
      const o = window.rcShowNamesById;
      window.rcShowNamesById = function (id) { const r = st.byId[id]; if (r && !(typeof _rcRow === 'function' && _rcRow(id) !== r) && typeof rcShowNames === 'function') return rcShowNames(r.sheet_name || '', r.sheet_name || '', r.tg_name || '', r.area || '', r); return o.apply(this, arguments); };
    }
    if (typeof window._rcAfterRowChange === 'function') {
      const o = window._rcAfterRowChange;
      window._rcAfterRowChange = function () { const r = o.apply(this, arguments); if (st.on && st.vendoId) { cachePut(st.vendoId, { rows: st.rows, sfiOn: st.sfiOn, at: Date.now() }); redraw(); } return r; };
    }
  }
  async function start() {
    if (FORCED) st.on = true;
    else try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_card_recon_v2'); st.on = !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); } catch (_) { st.on = false; }
    if (!st.on) return;
    install();
    if (typeof window.ensureHarvest === 'function') {
      const origEnsure = window.ensureHarvest;
      window.ensureHarvest = function () { const p = origEnsure.apply(this, arguments); Promise.resolve(p).then(() => setTimeout(install, 0)).catch(() => {}); return p; };
    }
    setInterval(() => { install(); if (st.installed) wrapRender(); }, 1500);
  }
  window.__cardRecon2 = { st, redraw, cells, wrapRender };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
