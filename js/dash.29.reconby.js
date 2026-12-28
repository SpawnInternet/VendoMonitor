/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   RECON TAB — SHOW BY: COLLECTOR | GROUP | VENDO (2026-12-28, step 3 of the Reconciliation plan, owner's "yes go with that")
   The Recon tab's Recent mode groups every harvest by its collector. The owner cleans the vendos group by group
   (Dipolog — Group 1 first) and wants to check the money the same way. This file adds a "Show by" bar:
     Collector = as today.
     Group     = the harvest group the vendo is in NOW (harvest_group_items, shown by group_label); a group opens the
                 same popup (confirm, account, ledger, keyboard), sorted biggest difference first.
     Vendo     = type a vendo (sheet name, Telegram name or #id) → one card per vendo with all its harvests.
   How: it wraps rcFilter. Before the original runs it rewrites each row's `collector` (the real one is kept in
   `_realCollector`) so the existing cards, popup and counting rules work unchanged. Statement mode is left alone.
   "No sales data" rule (design): a harvest whose vendo has no Telegram Name, no SpawnFi lane and no Cloud income shows
   no sales data instead of a ₱0 surplus. Display only: such rows have tg_income null and are never written back.
   Switch spawn_settings.hq_recon_showby (read through v_hq_switches_v1), default off → nothing changes.
   Test link while off: add ?reconby=1 to the dashboard URL.
   Reads: harvest_groups, harvest_group_items, v_hq_switches_v1 (all allowed by spawn-gw-admin). Writes nothing.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const FORCED = /[?&]reconby=1\b/.test(location.search);
  const TTL = 5 * 60 * 1000, KEY = 'rc_showby';
  const st = { on: false, mode: 'collector', q: '', groupOf: null, at: 0, loading: null, installed: false };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // rcAllRows is a top-level let in dash.1.harvest.js: a global binding, not a window property
  const allRows = () => (typeof rcAllRows !== 'undefined' && Array.isArray(rcAllRows)) ? rcAllRows : [];
  async function get(path) { const r = await fetch(SB + '/rest/v1/' + path, { headers: H }); if (!r.ok) throw new Error('read ' + r.status); return r.json(); }
  async function getAll(path) { const out = []; for (let off = 0; off < 20000; off += 1000) { const b = await get(path + '&limit=1000&offset=' + off); out.push(...b); if (b.length < 1000) break; } return out; }

  // vendo id → group label (the group the vendo is in now; a vendo on two routes takes the lowest group id)
  async function loadGroups(force) {
    if (!force && st.groupOf && Date.now() - st.at < TTL) return st.groupOf;
    if (st.loading) return st.loading;
    st.loading = (async () => {
      const [groups, items] = await Promise.all([
        get('harvest_groups?status=eq.active&select=id,group_label,area&order=id.asc'),
        getAll('harvest_group_items?status=neq.pulled_out&select=group_run_id,vendo_id&order=group_run_id.asc')
      ]);
      const label = {}; groups.forEach(g => { label[g.id] = g.group_label; });
      const m = {}; items.forEach(i => { if (label[i.group_run_id] && m[i.vendo_id] === undefined) m[i.vendo_id] = label[i.group_run_id]; });
      st.groupOf = m; st.at = Date.now(); st.loading = null; return m;
    })().catch(e => { st.loading = null; console.warn('[rcby] groups', e.message); return st.groupOf || {}; });
    return st.loading;
  }

  // ── the remap: pure on a row list, so the harness can check it ───────────────────────────
  function keyOf(r, mode, groupOf) {
    if (mode === 'group') return r.vendo_id == null ? 'No vendo record' : (groupOf[r.vendo_id] || 'No group');
    if (mode === 'vendo') return (r.sheet_name || r.tg_name || 'unmatched') + (r.vendo_id != null ? ' · #' + r.vendo_id : '');
    return r._realCollector;
  }
  function matchesQ(r, q) {
    if (!q) return false;
    const hay = ((r.sheet_name || '') + ' ' + (r.tg_name || '') + ' #' + (r.vendo_id || '')).toLowerCase();
    return q.split(/\s+/).every(w => hay.indexOf(w) >= 0);
  }
  function noSales(r) {
    return !r.tg_name && !((r.sfi_lanes || []).length) && !(Number(r.cloud_income) > 0) && !(Number(r.total_income) > 0) && r.flag !== 'paused';
  }
  function remap(rows, mode, groupOf, q) {
    rows.forEach(r => {
      if (r._realCollector === undefined) r._realCollector = r.collector;
      r.collector = keyOf(r, mode, groupOf);
      if (noSales(r)) { r.flag = 'nodata'; r.gap = null; r.gap_pct = null; r.total_income = null; r._noSales = true; }
    });
    if (mode !== 'vendo') return rows;
    const qq = String(q || '').trim().toLowerCase();
    return qq.length >= 2 ? rows.filter(r => matchesQ(r, qq)) : [];
  }

  // ── wrapping rcFilter ──────────────────────────────────────────────────────────────────────
  function install() {
    if (st.installed || typeof window.rcFilter !== 'function') return;
    const orig = window.rcFilter;
    window.rcFilter = function () {
      const statement = (typeof rcMode !== 'undefined' && rcMode === 'statement');
      if (!st.on || statement) {
        allRows().forEach(r => { if (r._realCollector !== undefined) r.collector = r._realCollector; });
        return orig.apply(this, arguments);
      }
      const full = allRows();
      const shown = remap(full, st.mode, st.groupOf || {}, st.q);
      if (shown !== full) rcAllRows = shown;      // vendo mode: only the searched vendo(s)
      try { return orig.apply(this, arguments); }
      finally {
        if (shown !== full) rcAllRows = full;
        afterRender(shown);
      }
    };
    // a group opens biggest difference first (shorts on top)
    if (typeof window.rcShowCollector === 'function') {
      const origShow = window.rcShowCollector;
      window.rcShowCollector = function (c) {
        if (st.on && st.mode === 'group' && typeof _rcView !== 'undefined' && _rcOpenCollector !== c) _rcView.sort = 'gap';
        return origShow.apply(this, arguments);
      };
    }
    // back from Statement (which renders by collector): draw the Recent cards by the chosen mode again
    if (typeof window.rcSetMode === 'function' && !window.rcSetMode.__rcby) {
      const origMode = window.rcSetMode;
      window.rcSetMode = function (m) { const r = origMode.apply(this, arguments); if (m === 'recent') setTimeout(refilter, 0); return r; };
      window.rcSetMode.__rcby = true;
    }
    st.installed = true;
    if (st.on && st.mode !== 'collector' && allRows().length) window.rcFilter();
  }
  function afterRender(shown) {
    const sel = document.getElementById('rc-collector');
    if (sel && sel.options[0]) sel.options[0].textContent = st.mode === 'group' ? 'All groups' : st.mode === 'vendo' ? 'All found' : 'All collectors';
    if (st.mode === 'vendo' && !shown.length) {
      const el = document.getElementById('rc-content'); const q = String(st.q || '').trim();
      if (el) el.innerHTML = '<div style="padding:28px;text-align:center;color:var(--mu,#64708c);font-size:13px;">' + (q.length < 2 ? 'Type a vendo name, Telegram name or #id above to see all its harvests in one list.' : 'No harvest in this date range matches “' + esc(q) + '”.') + '</div>';
    }
    const n = document.getElementById('rcb-note');
    if (n) n.textContent = st.mode === 'group' ? 'Group = where the vendo is now (harvest routes), not who harvested it.' : st.mode === 'vendo' ? 'One card per vendo, every harvest of it in the date range.' : '';
  }

  // ── the bar ───────────────────────────────────────────────────────────────────────────────
  function bar() {
    if (document.getElementById('rcb-bar')) return;
    const anchor = document.getElementById('rc-collector'); if (!anchor) return;
    const wrap = document.createElement('span'); wrap.id = 'rcb-bar';
    wrap.innerHTML = '<span class="rcb-lbl">Show by</span>'
      + ['collector', 'group', 'vendo'].map(m => '<button type="button" class="rcb-btn' + (st.mode === m ? ' on' : '') + '" data-m="' + m + '">' + (m === 'collector' ? '👤 Collector' : m === 'group' ? '🗂 Group' : '🏪 Vendo') + '</button>').join('')
      + '<input id="rcb-q" type="search" placeholder="Vendo name, Telegram name or #id" value="' + esc(st.q) + '" style="display:' + (st.mode === 'vendo' ? 'inline-block' : 'none') + '">'
      + '<span id="rcb-note" class="rcb-note"></span>';
    anchor.insertAdjacentElement('afterend', wrap);
    wrap.querySelectorAll('.rcb-btn').forEach(b => { b.onclick = () => setMode(b.dataset.m); });
    const q = wrap.querySelector('#rcb-q'); let t = null;
    q.oninput = () => { st.q = q.value; clearTimeout(t); t = setTimeout(refilter, 180); };
    const css = document.createElement('style'); css.textContent = `
#rcb-bar{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
.rcb-lbl{font-size:10px;font-weight:800;color:#64708c;letter-spacing:.06em;text-transform:uppercase;margin:0 2px 0 6px}
.rcb-btn{height:30px;padding:0 11px;border:1.5px solid #e2e8f6;border-radius:99px;font-size:11px;font-weight:700;background:#fff;color:#44506b;cursor:pointer;font-family:inherit}
.rcb-btn.on{background:#025AC6;border-color:#025AC6;color:#fff}
#rcb-q{height:30px;box-sizing:border-box;padding:0 10px;border:1.5px solid #e2e8f6;border-radius:8px;font-size:12px;font-family:inherit;min-width:220px}
.rcb-note{font-size:10.5px;color:#64708c}`;
    document.head.appendChild(css);
    afterRender(allRows());
  }
  function setMode(m) {
    st.mode = m; try { localStorage.setItem(KEY, m); } catch (_) {}
    document.querySelectorAll('.rcb-btn').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    const q = document.getElementById('rcb-q'); if (q) q.style.display = m === 'vendo' ? 'inline-block' : 'none';
    const sel = document.getElementById('rc-collector'); if (sel) sel.value = '';
    if (m === 'group') loadGroups().then(refilter); else refilter();
  }
  function refilter() { if (typeof window.rcFilter === 'function' && allRows().length) window.rcFilter(); else afterRender([]); }

  // ── switch + start ────────────────────────────────────────────────────────────────────────
  async function start() {
    try { st.mode = localStorage.getItem(KEY) || 'collector'; } catch (_) {}
    if (!['collector', 'group', 'vendo'].includes(st.mode)) st.mode = 'collector';
    if (FORCED) st.on = true;
    else try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_recon_showby'); st.on = !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); } catch (_) { st.on = false; }
    if (!st.on) return;
    bar();
    if (st.mode === 'group') loadGroups();
    install();
    if (typeof window.ensureHarvest === 'function') {
      const origEnsure = window.ensureHarvest;
      window.ensureHarvest = function () { const p = origEnsure.apply(this, arguments); Promise.resolve(p).then(() => setTimeout(install, 0)).catch(() => {}); return p; };
    }
    const iv = setInterval(() => { if (typeof window.rcFilter === 'function') { install(); } if (st.installed) clearInterval(iv); }, 1500);
  }
  window.__rcBy = { remap, keyOf, noSales, loadGroups, setMode, st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
