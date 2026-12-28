/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   NEW VENDOS — LIVE POP-UP (2026-12-28, owner's ask)
   "add a live pop up on the newly installed vendos that is pulling data every minute then u automatic
    link it on spawn fi" → then: "What I just have a one button so i can link what u suggest and change it
    you link mistakenly".
   While the dashboard is open and signed in, every 60 s two small gateway reads:
     vendos created since the last look (status active) and SpawnFi lanes with no vendo (v_spawnfi_sites_v2,
     vendo_id null). Each new one pops up bottom-right and stays until dismissed (dismissals remembered in
     localStorage). A new vendo card shows Sheet Name · Telegram Name · barangay/area · installer · where the record
     came from, its SpawnFi lane if it already has one, otherwise the most similar lane with no vendo and the proofs
     (name likeness, same server area, same VLAN, lane first seen near the install date) and ONE "Link" button.
     The tap is the owner's decision: it goes through spawn_card_spawnfi_set (admin password, link guard), the same
     path as the vendo card. Nothing is linked by itself. "Other lanes" shows the next candidates; after a link the
     card offers "Open card" where 🔑 Links & keys can unlink or move it.
   Switch spawn_settings.hq_new_vendo_live (read through v_hq_switches_v1), default off → nothing runs.
   Test link while off: add ?live=1 to the dashboard URL.
   Reads: vendos GET, v_spawnfi_sites_v2 GET, v_hq_switches_v1 GET; write only the RPC above (all already allowed
   by spawn-gw-admin — no gateway change). Phone numbers in lane names are never shown.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const EVERY = 60 * 1000, LOOKBACK_H = 24, KEY = window.__vgLiveHarness ? 'vg_live_harness' : 'vg_live_v1';
  const FORCED = /[?&]live=1\b/.test(location.search);
  const st = { on: null, since: null, seen: {}, gone: {}, cards: {}, timer: null, lanes: [], err: 0 };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // drops anything with 9+ digits (a phone), keeps dates like 2026-12-28
  const nophone = s => String(s == null ? '' : s).replace(/\+?\d[\d\s-]{8,}\d/g, m => m.replace(/\D/g, '').length >= 9 ? '' : m).replace(/\s+-\s+-/g, ' -').trim();
  const laneName = site => nophone(String(site || '').replace(/^SpawnFi vendo \d+ - /i, '').split(' - ')[0]).trim();
  const fd = d => d ? String(d).slice(0, 10) : '';
  const php = n => '₱' + Math.round(Number(n) || 0).toLocaleString();
  const norm = s => String(s || '').toLowerCase().replace(/ñ/g, 'n').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(piso|wifi|pisowifi|vendo|store|[a-z])\b/g, ' ').replace(/\s+/g, ' ').trim();
  const toks = s => norm(s).split(' ').filter(Boolean);
  // name likeness 0..1: shared words over the shorter name's words, with a bonus for the same surname-ish last word
  function sim(a, b) {
    const A = toks(a), B = toks(b); if (!A.length || !B.length) return 0;
    const setB = new Set(B); const hit = A.filter(t => setB.has(t)).length;
    let s = hit / Math.max(A.length, B.length);
    if (hit && A[A.length - 1] === B[B.length - 1]) s = Math.min(1, s + 0.15);
    return Math.round(s * 100) / 100;
  }
  const daysBetween = (a, b) => { const x = new Date(fd(a) + 'T00:00:00+08:00'), y = new Date(fd(b) + 'T00:00:00+08:00'); return isNaN(x) || isNaN(y) ? null : Math.abs(Math.round((x - y) / 86400000)); };

  async function get(path) {
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
    if (!r.ok) throw new Error('read ' + r.status);
    return r.json();
  }
  function load() { try { const j = JSON.parse(localStorage.getItem(KEY) || '{}'); st.since = j.since || null; st.gone = j.gone || {}; } catch (_) {} }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ since: st.since, gone: st.gone })); } catch (_) {} }

  // ── the suggestion: pure, so the harness can check it ─────────────────────────────
  // v = vendo row; lanes = lanes with no vendo (v_spawnfi_sites_v2 rows). Returns ranked candidates with proofs.
  function suggest(v, lanes) {
    const area = String(v.area || '').toUpperCase();
    const out = lanes.map(l => {
      const name = laneName(l.site_name);
      const s = Math.max(sim(v.sheet_name, name), sim(v.tg_name, name));
      const sameArea = !!area && String(l.area || '').toUpperCase() === area;
      const sameVlan = v.vlan != null && l.vlan != null && Number(v.vlan) === Number(l.vlan);
      const dd = v.date_installed && l.first_day ? daysBetween(v.date_installed, l.first_day) : null;
      const nearDate = dd != null && dd <= 7;
      const proofs = [];
      if (s >= 0.6) proofs.push({ k: 'name', t: 'name alike ' + Math.round(s * 100) + '%' });
      if (sameVlan) proofs.push({ k: 'vlan', t: 'same VLAN ' + l.vlan });
      if (sameArea) proofs.push({ k: 'area', t: 'same server area' });
      if (nearDate) proofs.push({ k: 'date', t: 'lane first seen ' + fd(l.first_day) + (dd === 0 ? ', install day' : ', ' + dd + ' d from install') });
      const score = (s >= 0.6 ? s : 0) * 10 + (sameVlan ? 4 : 0) + (sameArea ? 1 : 0) + (nearDate ? 2 : 0);
      return { lane: l, name, s, sameVlan, sameArea, nearDate, proofs, score };
    }).filter(c => c.score > 0 && (c.s >= 0.6 || c.sameVlan)).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    out.forEach((c, i) => { c.grade = c.s >= 0.6 && c.sameVlan && (i === 0) && !(out[1] && out[1].s >= 0.6 && out[1].sameVlan) ? 'sure' : c.s >= 0.6 ? 'look' : 'vlan only'; });
    return out;
  }

  // ── the poll ───────────────────────────────────────────────────────────────────────
  async function tick() {
    if (!st.on) return;
    if (!window.__ADMIN_GW_TOKEN && !FORCED && !window.__vgLiveHarness) return;  // not signed in yet
    try {
      const since = st.since || new Date(Date.now() - LOOKBACK_H * 3600 * 1000).toISOString();
      const [vendos, lanes] = await Promise.all([
        get('vendos?status=eq.active&created_at=gt.' + encodeURIComponent(since) + '&select=id,sheet_name,tg_name,no_tg,area,vlan,barangay,address,date_installed,installer,created_at,admin_notes&order=created_at.asc&limit=50'),
        get('v_spawnfi_sites_v2?vendo_id=is.null&select=router_name,vlan,area,site_name,first_day,last_sale,today_pesos,d7_pesos,suggested_vendo_id,suggest_grade&order=first_day.desc&limit=200')
      ]);
      st.err = 0; st.lanes = lanes || [];
      let newest = st.since;
      for (const v of vendos || []) {
        if (!newest || v.created_at > newest) newest = v.created_at;
        if (st.gone['v' + v.id] || st.cards['v' + v.id]) continue;
        let mine = [];
        try { mine = await get('v_spawnfi_sites_v2?vendo_id=eq.' + v.id + '&select=router_name,vlan,site_name,first_day,last_sale,d7_pesos'); } catch (_) {}
        addCard('v' + v.id, cardVendo(v, mine));
      }
      // a lane already offered on a new vendo's card is not shown a second time as its own card
      const offered = {}; Object.values(st.cards).forEach(c => (c.sugKeys || []).forEach(x => { offered[x] = 1; }));
      for (const l of st.lanes) {
        const k = 'l' + l.router_name + '|' + l.vlan;
        if (st.gone[k] || st.cards[k] || offered[k]) continue;
        if (l.first_day && new Date(fd(l.first_day) + 'T00:00:00+08:00').getTime() < Date.now() - 14 * 86400000) continue; // old orphan lanes belong to the links work, not here
        addCard(k, cardLane(l));
      }
      // a lane card whose lane got linked meanwhile goes away
      Object.keys(st.cards).forEach(k => { if (k[0] === 'l' && !st.lanes.some(l => 'l' + l.router_name + '|' + l.vlan === k)) removeCard(k, false); });
      if (newest && newest !== st.since) { st.since = newest; save(); }
      badge();
    } catch (e) { st.err++; console.warn('[live] poll', e.message); }
  }

  // ── cards ──────────────────────────────────────────────────────────────────────────
  function src(v) {
    const n = String(v.admin_notes || '');
    const m = n.match(/Added (?:by|on|\d)[^.;\n(]{0,110}/i);   // the first sentence, up to a bracket, cut at a word
    let s = m ? nophone(m[0]).trim() : '';
    if (s.length > 96) s = s.slice(0, 96).replace(/\s+\S*$/, '') + '…';
    return s || (v.installer ? 'installed by ' + nophone(v.installer) : 'new record');
  }
  function chips(p) { return p.map(x => '<span class="lv-p lv-p-' + x.k + '">' + esc(x.t) + '</span>').join(''); }
  function cardVendo(v, mine) {
    const sug = mine.length ? [] : suggest(v, st.lanes);
    const top = sug[0];
    const lane = mine.length
      ? '<div class="lv-lane ok">📶 ' + esc(mine.map(l => l.router_name + ' VLAN ' + l.vlan).join(', ')) + ' <b>already linked</b></div>'
      : top
        ? '<div class="lv-lane"><div class="lv-lt">📶 Suggested lane <span class="lv-g lv-g-' + top.grade.replace(/\s/g, '') + '">' + esc(top.grade) + '</span></div>'
          + '<b>' + esc(top.lane.router_name) + ' · VLAN ' + esc(top.lane.vlan) + '</b> <span class="mu">' + esc(top.name) + '</span>'
          + '<div class="lv-ps">' + chips(top.proofs) + '</div>'
          + '<div class="lv-row"><button class="lv-btn lv-link" data-link="' + esc(top.lane.router_name) + '|' + esc(top.lane.vlan) + '">🔗 Link this lane</button>'
          + (sug.length > 1 ? '<button class="lv-btn lv-ghost" data-more="1">Other lanes (' + (sug.length - 1) + ')</button>' : '') + '</div>'
          + (sug.length > 1 ? '<div class="lv-more" hidden>' + sug.slice(1, 4).map(c => '<div class="lv-alt"><div><b>' + esc(c.lane.router_name) + ' · VLAN ' + esc(c.lane.vlan) + '</b> <span class="mu">' + esc(c.name) + '</span><div class="lv-ps">' + chips(c.proofs) + '</div></div>'
            + '<button class="lv-btn lv-link sm" data-link="' + esc(c.lane.router_name) + '|' + esc(c.lane.vlan) + '">Link</button></div>').join('') + '</div>' : '')
          + '</div>'
        : '<div class="lv-lane none">📶 No SpawnFi lane without a vendo looks like this one yet' + (st.lanes.length ? ' (' + st.lanes.length + ' unlinked lane' + (st.lanes.length > 1 ? 's' : '') + ' checked)' : '') + '. Link it from the card when its lane appears.</div>';
    return { v, sugKeys: sug.slice(0, 4).map(c => 'l' + c.lane.router_name + '|' + c.lane.vlan), html:
      '<div class="lv-k">🆕 New vendo <span class="mu">#' + v.id + ' · ' + esc(fd(v.created_at)) + '</span></div>'
      + '<div class="lv-n">' + esc(v.sheet_name || '(no sheet name)') + '</div>'
      + '<div class="lv-s">📟 ' + (v.tg_name ? esc(v.tg_name) : v.no_tg ? '<span class="mu">no Telegram</span>' : '<span class="amb">no Telegram Name yet</span>') + '</div>'
      + '<div class="lv-s">' + (v.barangay ? '🏘 ' + esc(v.barangay) + ' · ' : '') + esc(v.area || '') + (v.vlan ? ' · VLAN ' + esc(v.vlan) : '') + (v.date_installed ? ' · installed ' + esc(fd(v.date_installed)) : '') + '</div>'
      + '<div class="lv-s mu">' + esc(src(v)) + '</div>'
      + lane
      + '<div class="lv-row"><button class="lv-btn lv-ghost" data-open="' + v.id + '">Open card</button><button class="lv-btn lv-ghost" data-dismiss="1">Dismiss</button></div>' };
  }
  function cardLane(l) {
    return { lane: l, html:
      '<div class="lv-k">📶 New SpawnFi lane, no vendo <span class="mu">' + esc(fd(l.first_day) || '') + '</span></div>'
      + '<div class="lv-n">' + esc(l.router_name) + ' · VLAN ' + esc(l.vlan) + '</div>'
      + '<div class="lv-s">' + esc(laneName(l.site_name)) + (l.area ? ' · ' + esc(l.area) : '') + '</div>'
      + '<div class="lv-s mu">today ' + php(l.today_pesos) + ' · 7 d ' + php(l.d7_pesos) + (l.last_sale ? ' · last sale ' + esc(fd(l.last_sale)) : '') + '</div>'
      + (l.suggested_vendo_id ? '<div class="lv-lane"><div class="lv-lt">The matcher suggests vendo #' + esc(l.suggested_vendo_id) + (l.suggest_grade ? ' <span class="lv-g">' + esc(l.suggest_grade) + '</span>' : '') + '</div>'
          + '<div class="lv-row"><button class="lv-btn lv-ghost" data-open="' + esc(l.suggested_vendo_id) + '">Open that vendo</button></div></div>'
        : '<div class="lv-lane none">No vendo suggested. If this is a new install, its vendo record will pop up here; link it there.</div>')
      + '<div class="lv-row"><button class="lv-btn lv-ghost" data-dismiss="1">Dismiss</button></div>' };
  }

  function host() {
    let h = document.getElementById('lv-host');
    if (!h) {
      h = document.createElement('div'); h.id = 'lv-host';
      h.innerHTML = '<button id="lv-pill" title="new vendos and lanes seen in the last day">🆕 <b>0</b></button><div id="lv-stack"></div>';
      document.body.appendChild(h);
      h.querySelector('#lv-pill').onclick = () => { h.classList.toggle('lv-min'); };
    }
    return h;
  }
  function addCard(k, c) {
    const h = host(); const el = document.createElement('div'); el.className = 'lv-card'; el.dataset.k = k; el.innerHTML = c.html;
    st.cards[k] = Object.assign({ el }, c);
    h.querySelector('#lv-stack').prepend(el);
    el.querySelectorAll('[data-dismiss]').forEach(b => { b.onclick = () => removeCard(k, true); });
    el.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openCard(Number(b.dataset.open), c.v); });
    el.querySelectorAll('[data-more]').forEach(b => { b.onclick = () => { const m = el.querySelector('.lv-more'); if (m) m.hidden = !m.hidden; }; });
    el.querySelectorAll('[data-link]').forEach(b => { b.onclick = () => linkLane(k, b.dataset.link.split('|')[0], Number(b.dataset.link.split('|')[1]), b); });
    badge();
  }
  function removeCard(k, remember) {
    const c = st.cards[k]; if (c && c.el) c.el.remove(); delete st.cards[k];
    if (remember) { st.gone[k] = Date.now(); const cut = Date.now() - 30 * 86400000; Object.keys(st.gone).forEach(x => { if (st.gone[x] < cut) delete st.gone[x]; }); save(); }
    badge();
  }
  function badge() { const h = host(); const n = Object.keys(st.cards).length; h.querySelector('#lv-pill b').textContent = n; h.classList.toggle('lv-empty', n === 0); }

  async function openCard(id, v) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.htShowVendoProfile !== 'function') return;
    let name = v && v.id === id ? (v.sheet_name || v.tg_name) : null, area = v && v.id === id ? v.area : null;
    if (!name) { try { const r = await get('vendos?id=eq.' + id + '&select=sheet_name,tg_name,area'); if (r[0]) { name = r[0].sheet_name || r[0].tg_name; area = r[0].area; } } catch (_) {} }
    await window.htShowVendoProfile(name || ('#' + id), area, 'info', id);
    const b = document.getElementById('vp-tab-links'); if (b && window._vpVendo && String(window._vpVendo.id) === String(id)) b.click();
  }

  // ONE button: the owner's tap links the suggested lane through the card's own RPC (password + link guard).
  async function linkLane(k, router, vlan, btn) {
    const c = st.cards[k]; if (!c || !c.v) return;
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.vpPw !== 'function' || typeof window.vpRpc !== 'function') { if (window.toast) toast('Card not loaded yet — open the card and link there'); return; }
    const pw = await window.vpPw('link ' + router + ' VLAN ' + vlan + ' to ' + (c.v.sheet_name || '#' + c.v.id)); if (!pw) return;
    btn.disabled = true; btn.textContent = 'Linking…';
    try {
      const r = await window.vpRpc('spawn_card_spawnfi_set', { p_vendo_id: c.v.id, p_router: router, p_vlan: vlan, p_pw: pw });
      const box = c.el.querySelector('.lv-lane');
      if (box) box.outerHTML = '<div class="lv-lane ok">✅ Linked ' + esc(router) + ' VLAN ' + esc(vlan) + (r && r.sales_relinked != null ? ' · ' + esc(r.sales_relinked) + ' sales now counted' : '') + '<div class="lv-s mu">Wrong lane? Open card → 🔑 Links &amp; keys to unlink or move it.</div></div>';
      if (window.toast) toast('✅ SpawnFi linked');
      st.lanes = st.lanes.filter(l => !(l.router_name === router && Number(l.vlan) === Number(vlan)));
      removeCard('l' + router + '|' + vlan, false);
    } catch (e) { btn.disabled = false; btn.textContent = '🔗 Link this lane'; if (window.toast) toast('Not linked: ' + e.message); }
  }

  // ── switch + start ─────────────────────────────────────────────────────────────────
  async function readSwitch() {
    if (FORCED) return true;
    try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_new_vendo_live'); return !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); }
    catch (_) { return false; }
  }
  async function start() {
    if (st.timer) return;
    load();
    st.on = await readSwitch();
    if (!st.on) { setTimeout(start, 5 * 60 * 1000); return; }
    tick(); st.timer = setInterval(tick, EVERY);
  }
  const css = document.createElement('style'); css.textContent = `
#lv-host{position:fixed;right:14px;bottom:14px;z-index:9000;display:flex;flex-direction:column;align-items:flex-end;gap:8px;font-family:Inter,system-ui,sans-serif;max-width:min(380px,92vw)}
#lv-host.lv-empty{display:none}
#lv-pill{border:none;border-radius:999px;background:#025AC6;color:#fff;font-weight:700;font-size:12px;padding:7px 12px;cursor:pointer;box-shadow:0 6px 18px rgba(2,90,198,.3)}
#lv-pill b{background:#fff;color:#025AC6;border-radius:999px;padding:0 7px;margin-left:4px}
#lv-stack{display:flex;flex-direction:column;gap:8px;max-height:70vh;overflow:auto;width:100%}
#lv-host.lv-min #lv-stack{display:none}
.lv-card{background:#fff;border:1px solid rgba(2,90,198,.2);border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px rgba(11,26,79,.14);font-size:12.5px;color:#0b1a4f;animation:lv-in .25s ease-out}
@keyframes lv-in{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}
.lv-k{font-size:11px;font-weight:700;color:#025AC6;letter-spacing:.02em}.lv-n{font-size:15px;font-weight:700;margin:2px 0}.lv-s{margin-top:2px}
.lv-card .mu{color:#64708c;font-weight:400}.lv-card .amb{color:#b45309;font-weight:600}
.lv-lane{margin-top:8px;padding:8px 10px;border-radius:10px;background:#f3f7ff;border:1px solid rgba(2,90,198,.14)}
.lv-lane.ok{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}.lv-lane.none{background:#f8fafc;color:#64708c}
.lv-lt{font-size:11px;font-weight:700;color:#025AC6;margin-bottom:2px}
.lv-g{display:inline-block;margin-left:4px;padding:0 6px;border-radius:999px;font-size:10px;font-weight:700;background:#e2e8f0;color:#334155}.lv-g-sure{background:#dcfce7;color:#166534}.lv-g-look{background:#fef3c7;color:#92400e}
.lv-ps{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.lv-p{font-size:10.5px;padding:1px 7px;border-radius:999px;background:#e0e7ff;color:#3730a3;font-weight:600}
.lv-p-name{background:#dbeafe;color:#1e40af}.lv-p-vlan{background:#dcfce7;color:#166534}.lv-p-date{background:#fef3c7;color:#92400e}
.lv-row{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.lv-btn{border:none;border-radius:999px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.lv-link{background:#025AC6;color:#fff}.lv-link.sm{padding:4px 10px;font-size:11px}.lv-link:disabled{opacity:.6}
.lv-ghost{background:#fff;color:#025AC6;border:1px solid rgba(2,90,198,.3)}
.lv-more{margin-top:6px;border-top:1px dashed rgba(2,90,198,.2);padding-top:6px}.lv-alt{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:4px 0}`;
  document.head.appendChild(css);

  window.__vgLive = { suggest, sim, laneName, nophone, tick, start, st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1500)); else setTimeout(start, 1500);
})();
