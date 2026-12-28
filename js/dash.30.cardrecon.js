/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   VENDO CARD → RECONCILIATION TAB = THE RECON TAB'S OWN ROWS; NAMES TAB GETS THE SPAWNFI NAME (2026-12-28)
   The card's Reconciliation tab used to show its own short table (date, counted from, coins, sales, difference, status).
   With this on it shows the SAME row the Recon tab shows for a harvest: window, coins, 📒 Bashang, Telegram, 📶 SpawnFi,
   ☁ Cloud, total sales, coins − income, flag (🔴 Short · 🔁 repeat / 🟡 Surplus / 🔎 Checking count / No sales data /
   📱 book not in app), ✅ OK · 💳 Account · ☑ Confirmed · note — the same buttons, saving through the same functions.
   Figures: a harvest inside the 5-minute snapshot (recon_cache.json) takes the snapshot's live figures, exactly as the
   Recon tab does; an older harvest takes what the reconciliation last saved on its row (tg_income, cloud_income,
   spawnfi_income, recon_flag). Nothing is written by this file: the write-back of live figures stays in the Recon tab.
   Switch spawn_settings.hq_card_recon (read through v_hq_switches_v1), default off → the old card table, untouched.
   Test link while off: add ?cardrecon=1 to the dashboard URL.
   Reads: harvests, v_spawnfi_sites_v2, office_harvest_records, v_hq_switches_v1 (all allowed by spawn-gw-admin) and the
   public snapshot bucket. Needs js/dash.1.harvest.js (row renderer _rcRowHtml, _rcTable and the confirm functions).
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const SNAP = SB + '/storage/v1/object/public/harvest-history-cache/recon_cache.json';
  const FORCED = /[?&]cardrecon=1\b/.test(location.search);
  const st = { on: false, installed: false, byId: {}, rows: [], vendoId: null, sfiOn: false, seq: 0 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Number(v || 0);
  // "2026-12-28 01:48 PM" in Manila time from harvested_at (the collector's submit; created_at is only the sync)
  function submitted(ts) {
    const t = Date.parse(ts || ''); if (!t) return null;
    const d = new Date(t + 8 * 3600000), p2 = n => String(n).padStart(2, '0');
    let hr = d.getUTCHours(); const ap = hr >= 12 ? 'PM' : 'AM'; hr = hr % 12 || 12;
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(hr) + ':' + p2(d.getUTCMinutes()) + ' ' + ap;
  }

  async function get(path) { const r = await fetch(SB + '/rest/v1/' + path, { headers: H }); if (!r.ok) throw new Error('read ' + r.status); return r.json(); }

  // The one-fetch snapshot the Recon tab uses (rows of the last weeks with live Telegram / Cloud figures and book_inside).
  async function snapshot() {
    if (window._rcSnap && Array.isArray(window._rcSnap.rows)) return window._rcSnap;
    try {
      const r = await fetch(SNAP + '?t=' + Math.floor(Date.now() / 120000));
      if (!r.ok) return null;
      const d = await r.json();
      if (!window._rcSnap) {                       // same side effects as rcRun, so the Recon tab and the card agree
        window._rcSnap = d;
        if (Array.isArray(d.aliases) && typeof _rcSetAliases === 'function') _rcSetAliases(d.aliases);
        if (d.feed && d.feed.names) window._rcFeed = d.feed;
      }
      return d;
    } catch (e) { return null; }
  }

  // ── one vendo's rows in the Recon tab's shape (pure on its inputs, so the harness can check it) ──
  function buildRows(harvests, snapRows, lanes, office, sfiOn, trusted, vendo) {
    const snap = {}; (snapRows || []).forEach(r => { snap[r.id] = r; });
    const recs = office || [];
    const rows = harvests.filter(x => !x.is_test && x.status !== 'duplicate' && num(x.coins_total) > 0).map(x => {
      const s = snap[x.id];
      const row = s ? { ...x, ...s } : { ...x };
      if (!row.tg_name && vendo && vendo.tg_name) row.tg_name = vendo.tg_name;
      if (!row.sheet_name && vendo && vendo.sheet_name) row.sheet_name = vendo.sheet_name;
      const coins = num(row.coins_total);
      // Telegram: live figure from the snapshot, else what the reconciliation saved — never a saved figure with no name behind it
      const tgInc = s && s.tg_income_live != null ? Number(s.tg_income_live)
        : (row.tg_income != null && row.tg_name) ? Number(row.tg_income) : null;
      const cloudInc = s && s.cloud_income_live != null ? Number(s.cloud_income_live)
        : row.cloud_income != null ? Number(row.cloud_income) : null;
      const sfi = sfiOn && lanes.length && row.spawnfi_income != null ? Number(row.spawnfi_income) : null;
      const paused = (Array.isArray(row.book_inside) && row.book_inside.length > 0) || (!s && row.recon_flag === 'paused');
      let total = null, gap = null, flag = 'nodata';
      if (sfiOn) {
        const t = num(tgInc) + num(cloudInc) + num(sfi);
        if (t > 0) {
          total = t; gap = Math.round((t - coins) * 100) / 100;
          flag = paused ? 'paused' : Math.abs(gap) <= 20 ? 'ok' : gap < 0 ? 'warn'
            : (sfi > 0 && !lanes.every(l => trusted.includes(String(l.router_name).toLowerCase()))) ? 'check' : 'alert';
        }
      } else if (tgInc != null || cloudInc != null) {
        total = num(tgInc) + num(cloudInc); gap = total - coins;
        flag = paused ? 'paused' : Math.abs(gap) <= 20 ? 'ok' : gap > 20 ? 'alert' : 'warn';
      }
      // 📒 nearest BASHANG office record within ±3 days of the harvest date (the Recon tab's rule)
      let bashang_amount = row.bashang_amount != null ? row.bashang_amount : null, bashang_date = row.bashang_date || null;
      if (bashang_amount == null && row.harvest_date && recs.length) {
        const hd = Date.parse(row.harvest_date); let best = 4;
        recs.forEach(o => { const dd = Math.abs(Math.round((Date.parse(o.record_date) - hd) / 86400000)); if (dd < best) { best = dd; bashang_amount = Number(o.amount || 0); bashang_date = o.record_date; } });
      }
      const rc = row.route_code || 'ADMIN';
      return {
        ...row, bashang_amount, bashang_date,
        _saved_tg: x.tg_income, _saved_gap: x.recon_gap, _saved_flag: x.recon_flag,
        collector: row.collector || 'Unknown',
        tg_income: tgInc, cloud_income: cloudInc, spawnfi_income: sfi, total_income: total, gap,
        gap_pct: coins > 0 && gap != null ? Math.abs(gap) / coins * 100 : null, flag,
        sfi_lanes: sfiOn ? lanes : [],
        rpc_window_start: row.rpc_window_start || (row.recon_window_start ? String(row.recon_window_start).slice(0, 16).replace('T', ' ') : null),
        rpc_submitted_at: row.rpc_submitted_at || submitted(row.harvested_at),
        route_code: rc, is_admin: !row.route_code || rc.toUpperCase() === 'ADMIN' || rc.toUpperCase() === 'MANUAL',
        _cardRecon: true
      };
    });
    // 🔁 repeat short: the round before this one, on the same vendo
    const asc = rows.slice().sort((a, b) => Date.parse(a.harvested_at || a.harvest_date || 0) - Date.parse(b.harvested_at || b.harvest_date || 0));
    asc.forEach((r, i) => { const p = asc[i - 1]; if (p) r.prev_harvest = { date: p.harvest_date, coins: num(p.coins_total), short: p.flag === 'alert' }; });
    rows.sort((a, b) => String(b.harvest_date || '').localeCompare(String(a.harvest_date || '')) || (b.id - a.id));
    return rows;
  }

  // ── drawing: the Recon tab's own table, inside the card ───────────────────────────────────
  function withSfi(on, fn) {                        // _rcRowHtml asks _rcSfiOn(); the card knows the answer for this vendo
    const o = window._rcSfiOn; window._rcSfiOn = () => on;
    try { return fn(); } finally { window._rcSfiOn = o; }
  }
  function draw(body) {
    const rows = st.rows;
    if (typeof _rcEnsureCss === 'function') _rcEnsureCss();
    if (!document.getElementById('cardrecon-css')) {
      const c = document.createElement('style'); c.id = 'cardrecon-css';
      c.textContent = '#vp-body .spw-rc table.rca th:nth-child(-n+2),#vp-body .spw-rc table.rca td:nth-child(-n+2){display:none;} #vp-body .spw-rc .rca-day{margin:0;padding:8px 6px;} #vp-body .spw-rc table.rca{font-size:10.5px;} #vp-body .spw-rc table.rca td,#vp-body .spw-rc table.rca th{padding:5px 4px;} #vp-body .spw-rc table.rca th{white-space:normal;line-height:1.15;} #vp-body .spw-rc table.rca tbody tr{animation:none;} #vp-body .spw-rc table.rca td.rca-win{white-space:nowrap;} #vp-body .spw-rc table.rca td.rca-win span{display:block;font-size:9.5px;color:#64708c;} #vp-body .spw-rc table.rca td.c{white-space:normal;max-width:118px;} #vp-body .spw-rc table.rca td.rca-ccell .rca-note{max-width:76px;} #vp-body .spw-rc .rca-ok,#vp-body .spw-rc .rca-acct{padding:3px 7px;}';
      document.head.appendChild(c);
    }
    if (typeof _rcComputeSharedFeeds === 'function') _rcComputeSharedFeeds(rows);
    const showCloud = rows.some(r => r.cloud_income != null);
    const html = withSfi(st.sfiOn, () =>
      '<div class="spw-rc" style="animation:none;"><div class="rca-day" style="margin-top:0;">'
      + '<div class="rca-date"><span style="font-size:12.5px;font-weight:900;color:#311A8E;">📒 ' + rows.length + ' harvest' + (rows.length === 1 ? '' : 's') + '</span>'
      + _rcCountPills(rows) + '<div class="rca-sum">' + _rcSumHtml(rows) + '</div></div>'
      + _rcTable(rows, showCloud, true) + '</div>'
      + '<div style="font-size:10.5px;color:#64708c;padding:6px 2px 0;">Same row as the Recon tab: recent harvests = the snapshot\'s live figures, older ones = what the reconciliation last saved'
      + (st.sfiOn ? ' (Telegram + SpawnFi' + (showCloud ? ' + Cloud' : '') + ')' : '') + '. ✅ OK, 💳 Account and the note save the same way as there.</div></div>');
    body.innerHTML = html;
  }
  function redraw() {
    const body = document.getElementById('vp-body');
    if (!body || window._vpTabNow !== 'recon' || !st.rows.length) return;
    const ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('rca-note') && body.contains(ae)) return;   // typing a note: leave it
    const top = body.scrollTop; draw(body); body.scrollTop = top;
  }

  async function render(orig) {
    const v = window._vpVendo, body = document.getElementById('vp-body');
    if (!v || !v.id || !body) return orig();
    const seq = ++st.seq, open = window._vpOpenSeq;
    const mine = () => seq === st.seq && open === window._vpOpenSeq && window._vpTabNow === 'recon';
    body.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;font-size:13px;">Loading…</div>';
    try {
      const sfiOn = typeof _rcSfiSwitch === 'function' ? await _rcSfiSwitch() : false;
      const trusted = (typeof _rcS === 'object' && _rcS && _rcS.trusted) || [];
      const [harvests, lanes, office, snap] = await Promise.all([
        get('harvests?vendo_id=eq.' + v.id + '&select=id,vendo_id,tg_name,sheet_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,harvested_at,harvest_date,collector,harvest_window_start,recon_window_start,route_code,admin_notes,reconcile_status,recon_account,recon_by,recon_marked_at,tg_income,cloud_income,spawnfi_income,recon_gap,recon_flag,recon_at,status,is_test&order=harvest_date.desc,id.desc&limit=500'),
        sfiOn ? get('v_spawnfi_sites_v2?link_status=eq.linked&vendo_id=eq.' + v.id + '&select=vendo_id,router_name,vlan,site_name') : [],
        get('office_harvest_records?vendo_id=eq.' + v.id + '&select=vendo_id,record_date,amount&limit=1000').catch(() => []),
        snapshot()
      ]);
      if (!mine()) return;
      const rows = buildRows(harvests, snap && snap.rows, lanes || [], office || [], sfiOn, trusted, v);
      if (!rows.length) { body.innerHTML = '<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">No harvest in the app yet</div>'; return; }
      st.rows = rows; st.vendoId = v.id; st.sfiOn = sfiOn; st.byId = {}; rows.forEach(r => { st.byId[r.id] = r; });
      draw(body);
    } catch (e) {
      if (mine()) body.innerHTML = '<div style="padding:20px;text-align:center;color:#dc2626;">Could not load: ' + esc(e.message) + '</div>';
    }
  }

  // ── wiring into dash.1.harvest.js (loaded lazily by ensureHarvest) ────────────────────────
  function install() {
    if (st.installed || typeof window.vpRenderRecon !== 'function' || typeof window._rcRowHtml !== 'function') return;
    st.installed = true;
    const origRender = window.vpRenderRecon;
    window.vpRenderRecon = function () { return st.on ? render(() => origRender.apply(this, arguments)) : origRender.apply(this, arguments); };
    if (typeof window.vpRenderNames === 'function') { const on = window.vpRenderNames; window.vpRenderNames = function () { const a = arguments, t = this; return st.on ? namesExtra(() => on.apply(t, a)) : on.apply(t, a); }; }
    // the confirm / account / undo / note functions find their row through _rcRow (the Recon tab's rows) — add the card's rows
    if (typeof window._rcRow === 'function') { const o = window._rcRow; window._rcRow = function (id) { return o.apply(this, arguments) || st.byId[id]; }; }
    if (typeof window.rcShowNamesById === 'function') {
      const o = window.rcShowNamesById;
      window.rcShowNamesById = function (id) { const r = st.byId[id]; if (r && !(typeof _rcRow === 'function' && _rcRow(id) !== r) && typeof rcShowNames === 'function') return rcShowNames(r.sheet_name || '', r.sheet_name || '', r.tg_name || '', r.area || '', r); return o.apply(this, arguments); };
    }
    if (typeof window._rcAfterRowChange === 'function') { const o = window._rcAfterRowChange; window._rcAfterRowChange = function () { const r = o.apply(this, arguments); redraw(); return r; }; }
  }

  // ── Names tab: the third name. Owner 2026-12-28: "this should be telegram, spawn fi and sheet name" ──
  async function namesExtra(orig) {
    const open = window._vpOpenSeq;
    const r = await orig();
    const v = window._vpVendo, body = document.getElementById('vp-body');
    if (!v || !v.id || !body || open !== window._vpOpenSeq || window._vpTabNow !== 'names') return r;
    const grid = body.querySelector('div[style*="grid-template-columns:1fr 1fr"]');
    if (!grid || grid.querySelector('.vp-sfi-card')) return r;
    let lanes = [];
    try { lanes = await get('v_spawnfi_sites_v2?link_status=eq.linked&vendo_id=eq.' + v.id + '&select=router_name,vlan,site_name&order=router_name,vlan'); } catch (_) {}
    if (open !== window._vpOpenSeq || window._vpTabNow !== 'names') return r;
    const card = document.createElement('div'); card.className = 'vp-sfi-card';
    card.style.cssText = 'background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:14px;';
    card.innerHTML = '<div style="font-size:10px;font-weight:700;color:#5b21b6;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">📶 SpawnFi Name</div>'
      + (lanes.length
        ? lanes.map(l => '<div style="font-size:13px;font-weight:600;color:#3b0764;word-break:break-word;">' + esc(l.site_name || '(no name)') + '</div><div style="font-size:10px;color:#5b21b6;margin-top:2px;">' + esc(l.router_name) + ' · VLAN ' + esc(l.vlan) + '</div>').join('<div style="height:6px"></div>')
          + '<div style="font-size:10px;color:#5b21b6;margin-top:4px;">Used for SpawnFi sales matching</div>'
        : '<div style="font-size:13px;color:#9ca3af;font-style:italic;">Not linked</div><div style="font-size:10px;color:#d97706;margin-top:4px;">⚠ No SpawnFi sales can be counted</div>')
      + '<button type="button" class="vp-sfi-go" style="margin-top:8px;height:26px;padding:0 10px;background:#fff;border:1px solid #c4b5fd;color:#5b21b6;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">🔑 ' + (lanes.length ? 'Change in Links & keys' : 'Link it in Links & keys') + '</button>';
    card.querySelector('.vp-sfi-go').onclick = () => { const t = document.getElementById('vp-tab-links'); if (t) t.click(); };
    grid.style.gridTemplateColumns = '1fr 1fr 1fr';
    grid.appendChild(card);
    return r;
  }

  async function start() {
    if (FORCED) st.on = true;
    else try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_card_recon'); st.on = !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); } catch (_) { st.on = false; }
    if (!st.on) return;
    install();
    if (typeof window.ensureHarvest === 'function') {
      const origEnsure = window.ensureHarvest;
      window.ensureHarvest = function () { const p = origEnsure.apply(this, arguments); Promise.resolve(p).then(() => setTimeout(install, 0)).catch(() => {}); return p; };
    }
    const iv = setInterval(() => { install(); if (st.installed) clearInterval(iv); }, 1500);
  }
  window.__cardRecon = { buildRows, redraw, st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
