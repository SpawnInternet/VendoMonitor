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
  const st = { on: false, installed: false, timer: null, busy: false, at: null, err: null, bubbles: [], more: 0, counts: {}, reply: null, q: '', results: null, searching: false,
                bypass: false };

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
  const count = path => get(path + (path.includes('?') ? '&' : '?') + 'select=id&limit=1', 'count=exact').catch(() => null);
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
      const [chat, cards, vendos, tg, groups, lanes, lanesFree, fresh] = await Promise.all([
        get('v_hq_chat_v2?role=eq.agent&kind=in.(report,question)&select=id,employee_id,employee,at,day,kind,text,options,status,topic&order=at.desc&limit=30').catch(() => []),
        get('v_hq_agent_cards_v1?select=msg_id&limit=300').catch(() => null),
        count('vendos?status=eq.active'),
        count('vendos?status=eq.active&tg_name=not.is.null'),
        count('harvest_groups?status=eq.active'),
        count('v_spawnfi_sites_v2?vendo_id=not.is.null'),
        count('v_spawnfi_sites_v2?vendo_id=is.null'),
        count('vendos?status=eq.active&created_at=gte.' + encodeURIComponent(since7))
      ]);
      const today = todayPH();
      const live = (chat || []).filter(b => b.kind === 'question' ? b.status === 'open' : String(b.day) === today);
      st.bubbles = live.slice(0, 3); st.more = Math.max(0, live.length - st.bubbles.length);
      st.counts = { vendos, tg, groups, lanes, lanesFree, fresh, agents: cards ? cards.length : null };
      st.at = hhmm(); st.err = null;
    } catch (e) { st.err = e.message; console.warn('[hub] read', e.message); }
    st.busy = false;
    draw();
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
    btn.disabled = true; btn.textContent = 'Doing it…';
    try {
      const card = await get('v_hq_agent_cards_v1?msg_id=eq.' + b.id + '&select=topic,vendo_id,vendo,options').then(r => r[0]).catch(() => null);
      let p = null;
      if (card && card.topic === 'placer' && /^\d+$/.test(ans)) {
        const o = (card.options || []).find(x => x && x.v === ans);
        p = await pw('move ' + ((card.vendo || {}).sheet_name || ('#' + card.vendo_id)) + ' to ' + (o ? o.label : ans));
        if (!p) { btn.disabled = false; btn.textContent = ans; draw(); return; }
      }
      const r = await rpc('spawn_hq_agent_decide_v1', { p_id: b.id, p_answer: ans, p_note: null, p_pw: p });
      toast('✅ ' + ((r && r.text) || 'Done'));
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
  function bubble(b, first) {
    const opts = b.kind === 'question' ? (b.options || []).filter(o => o && o.v != null && o.v !== 'skip').slice(0, 3) : [];
    const replying = st.reply === b.id;
    return '<div class="vh-bubble' + (first ? ' vh-first' : '') + '" data-open="' + b.id + '">'
      + '<div class="vh-who">' + icon(b.employee_id) + ' <b>' + esc(b.employee || b.employee_id) + '</b><span class="vh-mu"> · ' + (b.kind === 'report' ? 'report · ' : '') + esc(ago(b.at)) + '</span></div>'
      + '<div class="vh-text">' + esc(nophone(first ? b.text : String(b.text || '').split('\n')[0])) + '</div>'
      + (first ? '<div class="vh-row">' + opts.map(o => '<button class="vh-btn vh-pri" data-tap="' + esc(o.v) + '" data-id="' + b.id + '">' + esc(o.label || o.v) + '</button>').join('')
        + '<button class="vh-btn" data-reply="' + b.id + '">💬 Reply</button>'
        + '<a href="#" class="vh-link" data-open="' + b.id + '">Open ›</a></div>'
        + (replying ? '<div class="vh-row"><input class="vh-in" data-rtext="' + b.id + '" placeholder="Your reply…"><button class="vh-btn vh-pri" data-send="' + b.id + '">Send</button><button class="vh-btn" data-rcancel="1">Cancel</button></div>' : '')
        : '')
      + '</div>';
  }
  function strip() {
    if (!st.at) return '<div class="vh-strip vh-quiet">🤖 Agents · loading…</div>';
    if (!st.bubbles.length) return '<div class="vh-strip vh-quiet" data-open="0">🤖 <b>Agents</b> · nothing waiting for you · checked ' + esc(st.at) + ' <span class="vh-link">Open ›</span></div>';
    return '<div class="vh-strip">' + st.bubbles.map((b, i) => bubble(b, i === 0)).join('')
      + (st.more ? '<a href="#" class="vh-more" data-open="0">' + st.more + ' more in Agents ›</a>' : '') + '</div>';
  }

  // ── tiles ───────────────────────────────────────────────────────────────────────
  function tile(go, ic, title, big, sub, tone) {
    return '<button class="vh-tile" data-go="' + go + '"><span class="vh-ic">' + ic + '</span><span class="vh-tt">' + title + '</span><span class="vh-big">' + (big == null ? '—' : n(big)) + '</span><span class="vh-sub' + (tone ? ' vh-' + tone : '') + '">' + sub + '</span></button>';
  }
  function tiles() {
    const c = st.counts;
    return '<div class="vh-tiles">'
      + tile('groups', '🗂', 'All vendo records', c.vendos, (c.groups == null ? '' : c.groups + ' harvest groups'))
      + tile('spawnfi', '📶', 'SpawnFi vendos', c.lanes, c.lanesFree ? c.lanesFree + ' lane' + (c.lanesFree === 1 ? '' : 's') + ' with no vendo' : 'every lane has a vendo', c.lanesFree ? 'amb' : 'ok')
      + tile('vendos', '📟', 'Telegram vendos', c.tg, c.vendos != null && c.tg != null ? (c.vendos - c.tg) + ' with no Telegram' : '')
      + tile('newvendos', '🆕', 'New installs', c.fresh, 'last 7 days')
      + tile('vagents', '🤖', 'Agents', c.agents, c.agents == null ? '' : c.agents ? 'to decide' : 'nothing waiting', c.agents ? 'acc' : 'ok')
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
      + '<span class="vh-mu">' + esc(String(x.router_name || '').replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(x.vlan) + ' · ' + (x.vendo_id ? 'vendo ' + esc(x.sheet_name || ('#' + x.vendo_id)) : '<span class="vh-amb">no vendo linked</span>') + '</span></div>').join('');
    return '<div class="vh-res">' + v + l + '</div>';
  }

  function html() {
    return '<div class="vh-wrap">' + strip()
      + '<div class="vh-search"><span class="vh-sico">🔎</span><input id="vh-q" class="vh-q" placeholder="Search any vendo — sheet name, Telegram name, owner, SpawnFi lane, VLAN" value="' + esc(st.q) + '" autocomplete="off"></div>'
      + results() + tiles()
      + '<div class="vh-foot">' + (st.err ? '<span class="vh-amb">' + esc(st.err) + '</span> · ' : '') + (st.at ? 'refreshed ' + esc(st.at) : '') + '</div></div>';
  }
  function draw() {
    const host = document.getElementById('vhub-host'); if (!host) return;
    const active = document.activeElement, keep = active && active.id === 'vh-q' ? { s: active.selectionStart, e: active.selectionEnd } : null;
    host.innerHTML = html();
    const q = host.querySelector('#vh-q');
    if (q) {
      let t = null; q.oninput = () => { clearTimeout(t); t = setTimeout(() => search(q.value), 250); };
      q.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(t); search(q.value); } if (e.key === 'Escape') { q.value = ''; search(''); } };
      if (keep) { q.focus(); try { q.setSelectionRange(keep.s, keep.e); } catch (_) {} }
    }
    host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
    host.querySelectorAll('[data-hit]').forEach(h => h.onclick = () => openCard(Number(h.dataset.hit), h.dataset.name, h.dataset.area, h.dataset.recon === '1'));
    host.querySelectorAll('[data-open]').forEach(el => el.onclick = e => { if (e.target.closest('button,input,a[data-open]') && !e.target.closest('a[data-open]')) return; e.preventDefault(); openAgents(st.bubbles.find(b => String(b.id) === el.dataset.open)); });
    host.querySelectorAll('[data-tap]').forEach(b => b.onclick = e => { e.stopPropagation(); tap(st.bubbles.find(x => String(x.id) === b.dataset.id), b.dataset.tap, b); });
    host.querySelectorAll('[data-reply]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = Number(b.dataset.reply); draw(); const i = host.querySelector('[data-rtext]'); if (i) i.focus(); });
    host.querySelectorAll('[data-rcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = null; draw(); });
    host.querySelectorAll('[data-send]').forEach(b => b.onclick = e => { e.stopPropagation(); const i = host.querySelector('[data-rtext="' + b.dataset.send + '"]'); reply(st.bubbles.find(x => String(x.id) === b.dataset.send), i ? i.value : '', b); });
    host.querySelectorAll('[data-rtext]').forEach(i => { i.onclick = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter') host.querySelector('[data-send="' + i.dataset.rtext + '"]').click(); }; });
  }
  function go(pid) {
    // All vendo records → the Dec 28 "Vendos by harvest group" page (dash.27); Telegram vendos → its Telegram list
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
      if (id === 'vhub') { const hb = document.querySelector('.nav-bar button[data-hub="vendos"]'); if (hb) hb.classList.add('active'); }
      return r;
    };
    wrapped.__vhub = true; window.showP = wrapped; return true;
  }
  function install() {
    if (st.installed) return;
    const panel = document.getElementById('panel-vhub');
    if (!panel || !hookShowP()) return;
    st.installed = true; css(); document.body.classList.add('vh-on');
    const pvx = document.getElementById('panel-vendos');
    if (pvx) { addBack(); new MutationObserver(() => addBack()).observe(pvx, { childList: true, subtree: true }); }
    new MutationObserver(() => { if (panel.classList.contains('active')) { refresh(); if (!st.timer) st.timer = setInterval(refresh, EVERY); } else if (st.timer) { clearInterval(st.timer); st.timer = null; } })
      .observe(panel, { attributes: true, attributeFilter: ['class'] });
    if (panel.classList.contains('active')) { refresh(); st.timer = setInterval(refresh, EVERY); }
    const pv = document.getElementById('panel-vendos');
    if (pv && pv.classList.contains('active') && typeof window.showP === 'function') window.showP('vendos', null);
  }
  async function readSwitch() {
    if (FORCED) return true;
    try { const rows = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=eq.hq_vendos_hub', { headers: H }).then(r => r.ok ? r.json() : []); return !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); }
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
.vh-wrap{max-width:1180px;margin:0 auto;padding:10px 14px 18px;font-family:Inter,system-ui,sans-serif;color:#0b1a4f}
.vh-strip{background:#fff;border:1px solid #e3e8f4;border-radius:18px;padding:10px 14px;margin-bottom:14px;display:flex;flex-direction:column;gap:6px}
.vh-strip.vh-quiet{flex-direction:row;align-items:center;gap:6px;font-size:13px;color:#475569;cursor:pointer}
.vh-bubble{padding:8px 12px;border-radius:14px;background:#f3f6fd;cursor:pointer;font-size:13px;line-height:1.45}
.vh-bubble.vh-first{background:#eef2ff;border:1px solid #c7d2fe}
.vh-who{font-size:12px;color:#5b21b6}.vh-who b{font-weight:800}.vh-mu{color:#64708c;font-weight:400}
.vh-text{white-space:pre-wrap;word-break:break-word;margin-top:2px;font-size:13.5px}.vh-first .vh-text{font-size:15px;font-weight:600}
.vh-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}
.vh-btn{border:1px solid #c9d4ea;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;background:#fff;color:#0b1a4f}
.vh-btn:disabled{opacity:.6;cursor:default}.vh-pri{background:#025AC6;color:#fff;border-color:#025AC6}
.vh-link{margin-left:auto;font-size:12px;color:#1B6BE0;font-weight:700;text-decoration:none}
.vh-more{font-size:12px;color:#1B6BE0;font-weight:700;text-decoration:none;align-self:flex-end}
.vh-in{flex:1;min-width:200px;border:1px solid #c9d4ea;border-radius:999px;padding:7px 12px;font-family:inherit;font-size:13px}
.vh-search{display:flex;align-items:center;gap:10px;max-width:720px;margin:0 auto 14px;background:#fff;border:1.5px solid #c9d4ea;border-radius:999px;padding:4px 8px 4px 16px}
.vh-search:focus-within{border-color:#025AC6;box-shadow:0 0 0 4px rgba(2,90,198,.12)}
.vh-sico{font-size:18px}.vh-q{flex:1;border:none;outline:none;font-family:inherit;font-size:15px;padding:10px 4px;background:transparent;color:#0b1a4f}
.vh-res{max-width:720px;margin:-6px auto 14px;background:#fff;border:1px solid #e3e8f4;border-radius:16px;padding:6px;font-size:13px}
.vh-res.vh-mu,.vh-res.vh-amb{padding:12px 16px}
.vh-hit{display:grid;grid-template-columns:1.2fr 1.6fr .8fr;gap:8px;align-items:center;padding:8px 12px;border-radius:10px;cursor:pointer}
.vh-hit:hover{background:#f3f6fd}.vh-hit.vh-free{cursor:default}.vh-hname{font-weight:700}
.vh-tiles{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
@media (max-width:1000px){.vh-tiles{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}}
.vh-tile{display:flex;flex-direction:column;align-items:flex-start;gap:2px;background:#fff;border:1px solid #e3e8f4;border-radius:18px;padding:14px 16px;cursor:pointer;font-family:inherit;text-align:left;color:#0b1a4f;transition:transform .12s,box-shadow .12s}
.vh-tile:hover{transform:translateY(-2px);box-shadow:0 8px 22px rgba(11,26,79,.10);border-color:#c9d4ea}
.vh-ic{font-size:22px}.vh-tt{font-size:13px;font-weight:700;color:#334155;margin-top:4px}
.vh-big{font-size:30px;font-weight:800;line-height:1.1;letter-spacing:-.02em}.vh-sub{font-size:12px;color:#64708c}
.vh-sub.vh-amb,.vh-amb{color:#b45309;font-weight:600}.vh-sub.vh-ok{color:#0E8A5F}.vh-sub.vh-acc{color:#5b21b6;font-weight:700}
.vh-back{white-space:nowrap}.vh-backbar{display:flex;align-items:center;gap:10px;padding:6px 0 10px}
body.vh-on .vg-head{align-items:center;gap:12px}body.vh-on .vg-head>div:first-child{display:flex;align-items:center;gap:8px}
body.vh-on .vg-grid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:1fr;gap:12px}
body.vh-on .vg-card{display:flex;flex-direction:column;padding:16px 18px}
body.vh-on .vg-card-b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
body.vh-on .vg-card-n{margin-top:auto;padding-top:12px}
body.vh-on .vg-card-row{border-top:1px dashed rgba(2,90,198,.15);padding-top:8px;margin-top:10px}
.vh-foot{margin-top:10px;font-size:11.5px;color:#9aa3b8;text-align:right}

@media (max-width:640px){.vh-hit{grid-template-columns:1fr}.vh-big{font-size:26px}}`;
    document.head.appendChild(c);
  }

  window.__vendosHub = { st, refresh, draw, html, search };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1200)); else setTimeout(start, 1200);
})();
