/* 🏠 VENDOS HUB — stage 1 (2027-01-02, owner: "Vendo tab when clicked: dashboard … a search bar obvious and centered … tiles … agents
   like a messenger on top that I can reply to, click opens the Agents tab … pretty, modern, all space used, little scrolling")
   While switch spawn_settings.hq_vendos_hub = on (or ?hub=1), the 📟 Vendos hub button opens #panel-vhub instead of the Telegram list:
     · agents strip: the newest agent question or report as a bubble (buttons / Reply), "N more" and a click open the Agents tab
     · one search, centered: sheet name, Telegram name, owner, SpawnFi lane name, VLAN → the vendo card
     · five tiles with one figure each: All vendo records · SpawnFi vendos · Telegram vendos · New installs · Agents → the existing pills
   Reads through the admin gateway only: v_hq_chat_v2, v_hq_agent_cards_v1, v_hq_switches_v1, vendos (count), v_spawnfi_sites_v2, harvest_groups.
   Writes: a button tap → spawn_hq_agent_decide_v1; a reply on a report → spawn_hq_chat_reply_v2 (p_reply_to), as the Chat tab does.
   Switch off → this file draws nothing and the hub button behaves as before. Phones: contact_number never read; nophone() on lane names.
   Stage 2 (2027-01-02 11:00): the "All vendo records" tile opens the GROUP LIST inside the hub — one chip per active harvest group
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
                view: 'hub', groups: [], gid: null, items: [], lanes: {}, snap: {}, loadingGroup: false, gerr: null };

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

  // ── all vendo records: groups → rows ────────────────────────────────────────────
  const FLAG = { ok: ['OK', 'ok'], warn: ['Surplus', 'mu'], alert: ['Short', 'red'], check: ['Check', 'acc'], paused: ['Paused', 'mu'], silent: ['Feed silent', 'mu'], nodata: ['No sales', 'mu'] };
  async function snapshot() {
    if (Object.keys(st.snap).length) return st.snap;
    try {
      const r = await fetch(SB + '/storage/v1/object/public/harvest-history-cache/recon_cache.json?t=' + Math.floor(Date.now() / 120000), { signal: AbortSignal.timeout(20000) });
      if (!r.ok) return st.snap;
      const d = await r.json(); const by = {};
      (d.rows || []).forEach(x => { if (!x.vendo_id) return; const p = by[x.vendo_id]; if (!p || String(x.harvest_date) > String(p.harvest_date)) by[x.vendo_id] = x; });
      st.snap = by;
    } catch (e) { console.warn('[hub] snapshot', e.message); }
    return st.snap;
  }
  async function openGroups(gid) {
    st.view = 'groups'; st.gerr = null; draw();
    try {
      if (!st.groups.length) st.groups = await get('harvest_groups?status=eq.active&select=id,group_id,group_label,area,total_vendos&order=area.asc,group_id.asc');
      if (gid == null) gid = st.gid != null ? st.gid : (st.groups[0] ? st.groups[0].id : null);
      if (gid == null) { st.items = []; draw(); return; }
      st.gid = gid; st.loadingGroup = true; st.items = []; draw();
      const items = await get('harvest_group_items?group_run_id=eq.' + gid + '&select=vendo_id,sheet_name,tg_name,area,vlan,status,last_harvest_date,harvested_at,coins_total&order=sheet_name.asc&limit=1000');
      if (st.gid !== gid) return;
      const ids = items.map(i => i.vendo_id).filter(Boolean);
      const [lanes] = await Promise.all([
        ids.length ? get('v_spawnfi_sites_v2?vendo_id=in.(' + ids.join(',') + ')&select=vendo_id,site_name,router_name,vlan,last_sale&limit=1000').catch(() => []) : [],
        snapshot()
      ]);
      if (st.gid !== gid) return;
      const L = {}; (lanes || []).forEach(l => { (L[l.vendo_id] = L[l.vendo_id] || []).push(l); });
      st.lanes = L; st.items = items;
    } catch (e) { st.gerr = e.message; }
    st.loadingGroup = false; draw();
  }
  function flagChip(vid) {
    const x = st.snap[vid]; if (!x) return '<span class="vh-chip vh-mu">—</span>';
    const f = FLAG[x.recon_flag] || ['—', 'mu'];
    const gap = x.recon_gap == null ? '' : ' ' + (Number(x.recon_gap) > 0 ? '+' : '') + '₱' + Math.round(Number(x.recon_gap)).toLocaleString();
    return '<span class="vh-chip vh-' + f[1] + '" title="saved result of the ' + esc(x.harvest_date) + ' harvest">' + f[0] + esc(gap) + '</span>';
  }
  function groupRows() {
    if (st.gerr) return '<div class="vh-res vh-amb">Could not load: ' + esc(st.gerr) + '</div>';
    if (st.loadingGroup) return '<div class="vh-res vh-mu">Loading the group…</div>';
    if (!st.items.length) return '<div class="vh-res vh-mu">No vendos in this group.</div>';
    const last = i => i.harvested_at ? String(i.harvested_at).slice(0, 10) : (i.last_harvest_date || '—');
    return '<div class="vh-list"><div class="vh-lhead"><span>Sheet name</span><span>Telegram</span><span>SpawnFi lane</span><span>Check</span><span class="vh-r">Last harvest</span></div>'
      + st.items.map(i => {
        const ls = st.lanes[i.vendo_id] || [];
        const lane = ls.length ? ls.map(l => esc(laneName(l.site_name)) || (esc(String(l.router_name || '').replace(/^spawnfi-/i, '')) + ' ' + esc(l.vlan))).join(', ') : '<span class="vh-mu">no lane</span>';
        return '<div class="vh-lrow' + (i.status === 'harvested' ? ' vh-done' : '') + '" data-hit="' + i.vendo_id + '" data-name="' + esc(i.sheet_name || i.tg_name || '') + '" data-area="' + esc(i.area || '') + '" data-recon="1">'
          + '<span class="vh-hname">' + esc(i.sheet_name || '(no sheet name)') + '</span>'
          + '<span>' + (i.tg_name ? '📟 ' + esc(i.tg_name) : '<span class="vh-mu">no Telegram</span>') + '</span>'
          + '<span>' + lane + '</span>'
          + '<span>' + flagChip(i.vendo_id) + '</span>'
          + '<span class="vh-r">' + esc(last(i)) + (i.status === 'harvested' && i.coins_total != null ? '<br><span class="vh-mu">₱' + n(i.coins_total) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
  }
  function groupsView() {
    const chips = st.groups.map(g => '<button class="vh-gchip' + (g.id === st.gid ? ' vh-on' : '') + '" data-gid="' + g.id + '">' + esc(g.group_label || ('Group ' + g.group_id)) + '<span class="vh-mu"> · ' + n(g.total_vendos) + '</span></button>').join('');
    const g = st.groups.find(x => x.id === st.gid);
    const done = st.items.filter(i => i.status === 'harvested').length;
    return '<div class="vh-wrap">'
      + '<div class="vh-gtop"><button class="vh-btn" data-back="1">‹ Hub</button><span class="vh-gtitle">All vendo records</span>'
      + (g ? '<span class="vh-mu">' + esc(g.group_label || '') + ' · ' + n(st.items.length) + ' vendos' + (done ? ' · ' + n(done) + ' harvested this round' : '') + '</span>' : '') + '</div>'
      + '<div class="vh-gchips">' + (chips || '<span class="vh-mu">No active harvest groups</span>') + '</div>'
      + groupRows()
      + '<button class="vh-fab" data-back="search" title="Search any vendo">🔍</button></div>';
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
    if (st.view === 'groups') return groupsView();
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
    host.querySelectorAll('[data-gid]').forEach(b => b.onclick = () => openGroups(Number(b.dataset.gid)));
    host.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { st.view = 'hub'; draw(); if (b.dataset.back === 'search') { const q = host.querySelector('#vh-q'); if (q) q.focus(); } });
    host.querySelectorAll('[data-open]').forEach(el => el.onclick = e => { if (e.target.closest('button,input,a[data-open]') && !e.target.closest('a[data-open]')) return; e.preventDefault(); openAgents(st.bubbles.find(b => String(b.id) === el.dataset.open)); });
    host.querySelectorAll('[data-tap]').forEach(b => b.onclick = e => { e.stopPropagation(); tap(st.bubbles.find(x => String(x.id) === b.dataset.id), b.dataset.tap, b); });
    host.querySelectorAll('[data-reply]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = Number(b.dataset.reply); draw(); const i = host.querySelector('[data-rtext]'); if (i) i.focus(); });
    host.querySelectorAll('[data-rcancel]').forEach(b => b.onclick = e => { e.stopPropagation(); st.reply = null; draw(); });
    host.querySelectorAll('[data-send]').forEach(b => b.onclick = e => { e.stopPropagation(); const i = host.querySelector('[data-rtext="' + b.dataset.send + '"]'); reply(st.bubbles.find(x => String(x.id) === b.dataset.send), i ? i.value : '', b); });
    host.querySelectorAll('[data-rtext]').forEach(i => { i.onclick = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter') host.querySelector('[data-send="' + i.dataset.rtext + '"]').click(); }; });
  }
  function go(pid) {
    if (pid === 'groups') { openGroups(null); return; }
    if (pid === 'newvendos' && window.__installGapsOn !== true) pid = 'vendos';
    if (pid === 'vagents' && window.__hqAgentsOn !== true) pid = 'needsyou';
    if (pid === 'vendos') { st.bypass = true; try { window.showP('vendos', null); } finally { st.bypass = false; } return; }
    if (typeof window.showP === 'function') window.showP(pid, null);
  }
  window.__vendosHubOpenList = () => go('vendos');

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
    st.installed = true; css();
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
.vh-foot{margin-top:10px;font-size:11.5px;color:#9aa3b8;text-align:right}
.vh-gtop{display:flex;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap}.vh-gtitle{font-size:18px;font-weight:800}
.vh-gchips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.vh-gchip{border:1px solid #c9d4ea;background:#fff;border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;color:#0b1a4f}
.vh-gchip.vh-on{background:#0b1a4f;color:#fff;border-color:#0b1a4f}.vh-gchip.vh-on .vh-mu{color:#c7d2fe}
.vh-list{background:#fff;border:1px solid #e3e8f4;border-radius:16px;padding:4px 6px 6px;font-size:13px}
.vh-lhead,.vh-lrow{display:grid;grid-template-columns:1.4fr 1.1fr 1.1fr .8fr .7fr;gap:10px;align-items:center;padding:8px 12px}
.vh-lhead{font-size:11px;font-weight:700;color:#64708c;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #e3e8f4}
.vh-lrow{border-radius:10px;cursor:pointer;border-bottom:1px solid #f1f4fa}.vh-lrow:hover{background:#f3f6fd}.vh-lrow.vh-done{background:#f6fff9}.vh-lrow.vh-done:hover{background:#ecfdf3}
.vh-r{text-align:right}
.vh-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:#eef1f7;color:#475569}
.vh-chip.vh-ok{background:#dcfce7;color:#166534}.vh-chip.vh-red{background:#fee2e2;color:#991b1b}.vh-chip.vh-acc{background:#ede9fe;color:#5b21b6}
.vh-fab{position:fixed;right:22px;bottom:22px;width:52px;height:52px;border-radius:50%;border:none;background:#025AC6;color:#fff;font-size:22px;cursor:pointer;box-shadow:0 8px 22px rgba(2,90,198,.35);z-index:50}
@media (max-width:760px){.vh-lhead{display:none}.vh-lrow{grid-template-columns:1fr 1fr}.vh-lrow .vh-r{text-align:left}}
@media (max-width:640px){.vh-hit{grid-template-columns:1fr}.vh-big{font-size:26px}}`;
    document.head.appendChild(c);
  }

  window.__vendosHub = { st, refresh, draw, html, search };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1200)); else setTimeout(start, 1200);
})();
