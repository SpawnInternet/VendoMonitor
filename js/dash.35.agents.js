/* 🤖 AGENTS PILL (2026-12-30, owner: "put this on the vendo tab so I can easily view it and make decisions … like we have done on the artifact")
   Vendos → 🤖 Agents: the digital employees' open questions as to-do cards, each with the vendo's FULL record beside it
   (Sheet name / Telegram name / SpawnFi lanes / harvest group / last harvests / book rows / 30-day sales per feed / address, GPS),
   the decision buttons, a 💬 Comment box, and a Progress column (what was done, Undo for 24 h, "Send to Claude" for the comments).
   Reads v_hq_agent_cards_v1 + v_hq_progress_v1 + v_hq_chat_v2 (comments) through the admin gateway (v111).
   One tap = spawn_hq_agent_decide_v1 (a placer card moves the vendo through spawn_card_area_group_set, password asked as the card does;
   any other employee's card goes through spawn_hq_chat_reply_v2, byte-for-byte as Needs you). Undo = spawn_hq_agent_undo_v1.
   Switch spawn_settings.hq_agents_pill (read through v_hq_switches_v1), default off → no pill, nothing read.
   Test link while off: dashboard.html?agents=1. Phone numbers: contact_number is never read; every text shown passes nophone().
   Paste: brain repo docs/migrations/2026-12-30-agents-pill-PROMPT.md · plan docs/plans/2026-12-30-vendos-hub-agents.md */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const FORCED = /[?&]agents=1\b/.test(location.search);
  const EVERY = 60 * 1000;
  const st = { on: false, cards: [], progress: [], comments: [], at: null, err: null, busy: false, timer: null, open: {}, note: {}, filter: '', installed: false };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nophone = s => String(s == null ? '' : s).replace(/\+?\d[\d\s-]{8,}\d/g, m => m.replace(/\D/g, '').length >= 9 ? '' : m).replace(/\s+-\s+-/g, ' -').trim();
  const php = n => '₱' + Math.round(Number(n) || 0).toLocaleString();
  const hhmm = () => new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' });
  const ago = iso => { if (!iso) return ''; const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d'; };
  const day = d => { if (!d) return '—'; const t = new Date(d); return isNaN(t) ? String(d) : t.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' }); };
  const icon = id => ((window.employeesChatActions || {}).ICON || {})[id] || (id === 'vendo_placer' ? '🗂' : '🤖');
  const toast = m => { if (typeof window.toast === 'function') window.toast(m); else console.log('[agents]', m); };

  async function get(path) {
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('read ' + r.status);
    return r.json();
  }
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
    if (!window.__ADMIN_GW_TOKEN && !FORCED) return;   // not signed in yet
    st.busy = true;
    try {
      const [cards, progress, comments] = await Promise.all([
        get('v_hq_agent_cards_v1?employee_id=in.(' + ['vendo_placer','overdue','newly_installed','name_matcher','audit_harvest','harvest_auditor','reconciliation','pullout','eod_harvest','income_checker','collector_performance','box_tracker'].join(',') + ')&select=*&order=at.desc&limit=200'),   // 2027-01-02 stage A: harvest agents only on the Vendos side
        get('v_hq_progress_v1?select=*&order=at.desc&limit=150'),
        get('v_hq_chat_v2?topic=eq.comment&select=id,employee_id,employee,at,text,reply_to,reply_to_text&order=at.desc&limit=60').catch(() => [])
      ]);
      st.cards = cards || []; st.progress = progress || []; st.comments = comments || [];
      st.at = hhmm(); st.err = null;
    } catch (e) { st.err = e.message; console.warn('[agents] read', e.message); }
    st.busy = false;
    badge(); draw();
  }

  // ── the pill's count ────────────────────────────────────────────────────────────
  function badge() {
    const el = document.querySelector('#subnav [data-sub="vagents"]'); if (!el) return;
    let b = el.querySelector('.ag-badge');
    if (!st.at) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'ag-badge'; el.appendChild(b); }
    b.textContent = st.cards.length; b.classList.toggle('ag-zero', st.cards.length === 0);
    b.title = st.cards.length + ' question' + (st.cards.length === 1 ? '' : 's') + ' waiting · refreshed ' + st.at;
  }

  // ── pieces ──────────────────────────────────────────────────────────────────────
  function mapLink(v) { return v.lat && v.lng ? ' <a class="ag-map" target="_blank" rel="noopener" href="https://maps.google.com/?q=' + esc(v.lat) + ',' + esc(v.lng) + '">map ↗</a>' : ''; }
  function laneTxt(l) { return esc(String(l.router || '').replace(/^spawnfi-/i, '')) + ' VLAN ' + esc(l.vlan); }
  function record(c) {
    const v = c.vendo; if (!v) return '';
    const open = !!st.open[c.msg_id];
    const g = v.group;
    const lanes = (v.lanes || []).length ? v.lanes.map(laneTxt).join(' · ') : '<span class="ag-mu">no SpawnFi lane</span>';
    const tg = v.tg_name ? esc(v.tg_name) : v.no_tg ? '<span class="ag-mu">no Telegram</span>' : '<span class="ag-amb">no Telegram name yet</span>';
    const place = nophone([v.barangay, v.address].filter(Boolean).join(' · ')) || esc(v.area || '');
    let html = '<div class="ag-rec">'
      + '<div class="ag-name">' + esc(v.sheet_name || '(no sheet name)') + ' <span class="ag-id">#' + v.id + '</span>' + (v.status !== 'active' ? ' <span class="ag-amb">' + esc(v.status) + '</span>' : '') + '</div>'
      + '<div class="ag-line">📟 ' + tg + ' <span class="ag-sep">·</span> 📶 ' + lanes + '</div>'
      + '<div class="ag-line">🗂 ' + (g ? esc(g.label) + ' <span class="ag-mu">' + esc(String(g.status || '').replace(/_/g, ' ')) + '</span>' : '<span class="ag-amb">no harvest group</span>') + ' <span class="ag-sep">·</span> VLAN ' + esc(v.vlan == null ? '—' : v.vlan) + (v.server_name ? ' <span class="ag-mu">' + esc(v.server_name) + '</span>' : '') + '</div>'
      + '<div class="ag-line">📍 ' + esc(place) + mapLink(v) + '</div>'
      + '<div class="ag-figs"><div><b>' + esc(day(v.last_harvest_date)) + '</b><span>last harvest</span></div><div><b>' + php(v.tg_30d) + '</b><span>Telegram 30 d</span></div><div><b>' + php(v.fi_30d) + '</b><span>SpawnFi 30 d</span></div></div>'
      + '<a href="#" class="ag-fold" data-fold="' + c.msg_id + '">' + (open ? 'Hide record ▴' : 'Show record ▾') + '</a>';
    if (open) {
      const hv = (v.harvests || []).map(h => '<tr><td>' + esc(day(h.date)) + '</td><td class="ag-r">' + php(h.coins) + '</td><td>' + esc(h.collector || '') + '</td><td class="ag-mu">' + esc(String(h.status || '').replace(/_/g, ' ')) + '</td></tr>').join('');
      const bk = (v.book || []).map(b => '<tr><td>' + esc(day(b.date)) + '</td><td class="ag-r">' + php(b.amount) + '</td><td colspan="2" class="ag-mu">office book</td></tr>').join('');
      html += '<div class="ag-more">'
        + '<div class="ag-line ag-mu">Installed ' + esc(day(v.date_installed)) + (v.installer ? ' by ' + esc(nophone(v.installer)) : '') + '</div>'
        + (hv || bk ? '<table class="ag-tbl">' + hv + bk + '</table>' : '<div class="ag-mu">No harvest on record yet.</div>')
        + (v.notes ? '<div class="ag-notes">' + esc(nophone(v.notes)) + '</div>' : '')
        + '<button class="ag-btn ag-ghost" data-card="' + v.id + '">Open vendo card</button>'
        + '</div>';
    }
    return html + '</div>';
  }
  function buttons(c) {
    const opts = (c.options || []).filter(o => o && o.v != null);
    const main = opts.filter(o => o.v !== 'skip').slice(0, 3);
    const skip = opts.find(o => o.v === 'skip');
    const rest = opts.filter(o => o.v !== 'skip').slice(3);
    let html = main.map(o => '<button class="ag-btn ag-opt" data-ans="' + esc(o.v) + '" data-id="' + c.msg_id + '">' + esc(o.label || o.v) + '</button>').join('');
    if (rest.length) html += '<select class="ag-sel" data-more="' + c.msg_id + '"><option value="">more…</option>' + rest.map(o => '<option value="' + esc(o.v) + '">' + esc(o.label || o.v) + '</option>').join('') + '</select>';
    html += '<button class="ag-btn ag-ghost" data-note="' + c.msg_id + '">💬 Comment' + (c.comments ? ' <span class="ag-n">' + c.comments + '</span>' : '') + '</button>';
    if (skip) html += '<a href="#" class="ag-later" data-ans="skip" data-id="' + c.msg_id + '">' + esc(skip.label || 'Later') + '</a>';
    return html;
  }
  function card(c) {
    const noteOpen = st.note[c.msg_id] != null;
    return '<div class="ag-card" data-msg="' + c.msg_id + '">'
      + '<div class="ag-top"><span class="ag-emp">' + icon(c.employee_id) + ' ' + esc(c.employee || c.employee_id) + '</span><span class="ag-age">' + esc(ago(c.at)) + '</span></div>'
      + '<div class="ag-q">' + esc(nophone(c.text)) + '</div>'
      + record(c)
      + '<div class="ag-row">' + buttons(c) + '</div>'
      + (noteOpen ? '<div class="ag-notebox"><textarea data-text="' + c.msg_id + '" placeholder="Your comment or decision in your own words…">' + esc(st.note[c.msg_id]) + '</textarea>'
        + '<div class="ag-row"><button class="ag-btn ag-opt" data-save="' + c.msg_id + '">Save comment</button><button class="ag-btn ag-ghost" data-cancel="' + c.msg_id + '">Cancel</button></div></div>' : '')
      + '</div>';
  }
  function progressRow(p) {
    const today = new Date(p.at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' }) === new Date().toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' });
    return '<div class="ag-prow' + (p.undone_at ? ' ag-undone' : '') + '">'
      + '<span class="ag-pico">' + (p.op === 'run' ? '⚙️' : p.op === 'agent_comment' ? '💬' : p.op === 'agent_undo' ? '↩️' : icon(p.employee_id)) + '</span>'
      + '<span class="ag-ptxt">' + esc(nophone(p.text)) + '<span class="ag-mu"> · ' + esc(p.employee || p.employee_id) + ' · ' + esc(ago(p.at)) + '</span></span>'
      + (p.can_undo && today ? '<button class="ag-btn ag-ghost ag-undo" data-undo="' + p.id + '">Undo</button>' : '')
      + '</div>';
  }
  function html() {
    const emps = {}; st.cards.forEach(c => { emps[c.employee_id] = emps[c.employee_id] || { name: c.employee, n: 0 }; emps[c.employee_id].n++; });
    const shown = st.filter ? st.cards.filter(c => c.employee_id === st.filter) : st.cards;
    const chips = Object.keys(emps).map(id => '<button class="ag-chip' + (st.filter === id ? ' on' : '') + '" data-filter="' + esc(id) + '">' + icon(id) + ' ' + esc(emps[id].name || id) + ' <b>' + emps[id].n + '</b></button>').join('');
    const done = st.progress.filter(p => p.op !== 'run'), runs = st.progress.filter(p => p.op === 'run');
    const openComments = st.comments.length;
    return '<div class="ag-wrap">'
      + '<div class="ag-head"><span class="ag-dot' + (st.err ? ' bad' : '') + '"></span><b>🤖 Agents</b> <span>' + st.cards.length + ' to decide</span>'
      + '<span class="ag-sp"></span>' + (st.at ? '<span class="ag-mu">refreshed ' + esc(st.at) + (st.err ? ' · ' + esc(st.err) : '') + '</span>' : '')
      + ' <a class="ag-mu" href="dashboard.html?panel=vagents" target="_blank" rel="noopener" title="Open in a new window">↗</a></div>'
      + (chips ? '<div class="ag-chips"><button class="ag-chip' + (st.filter ? '' : ' on') + '" data-filter="">All <b>' + st.cards.length + '</b></button>' + chips + '</div>' : '')
      + '<div class="ag-cols"><div class="ag-main">'
      + (shown.length ? '<div class="ag-grid">' + shown.map(card).join('') + '</div>'
        : '<div class="ag-empty">' + (st.at ? 'Nothing waiting for you. The agents post here when they need a decision.' : 'Loading…') + '</div>')
      + '</div><aside class="ag-side">'
      + '<div class="ag-shead"><b>Progress</b><span class="ag-sp"></span>'
      + '<button class="ag-btn ag-opt ag-send" data-send="1"' + (openComments ? '' : ' disabled') + '>Send to Claude' + (openComments ? ' <span class="ag-n">' + openComments + '</span>' : '') + '</button></div>'
      + (done.length ? done.slice(0, 40).map(progressRow).join('') : '<div class="ag-mu ag-pad">No decision yet this week.</div>')
      + (runs.length ? '<details class="ag-runs"><summary>Agent runs · ' + runs.length + '</summary>' + runs.slice(0, 40).map(progressRow).join('') + '</details>' : '')
      + '</aside></div></div>';
  }

  // ── draw + wire ─────────────────────────────────────────────────────────────────
  function draw() {
    const host = document.getElementById('vagents-host'); if (!host) return;
    host.innerHTML = html();
    host.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { st.filter = b.dataset.filter; draw(); });
    host.querySelectorAll('[data-fold]').forEach(a => a.onclick = e => { e.preventDefault(); const id = a.dataset.fold; st.open[id] = !st.open[id]; draw(); });
    host.querySelectorAll('[data-card]').forEach(b => b.onclick = () => openCard(Number(b.dataset.card)));
    host.querySelectorAll('[data-ans]').forEach(b => b.onclick = e => { e.preventDefault(); decide(Number(b.dataset.id), b.dataset.ans, null, b); });
    host.querySelectorAll('[data-more]').forEach(s => s.onchange = () => { if (s.value) decide(Number(s.dataset.more), s.value, null, s); });
    host.querySelectorAll('[data-note]').forEach(b => b.onclick = () => { const id = b.dataset.note; st.note[id] = st.note[id] == null ? '' : st.note[id]; draw(); const t = host.querySelector('[data-text="' + id + '"]'); if (t) t.focus(); });
    host.querySelectorAll('[data-text]').forEach(t => t.oninput = () => { st.note[t.dataset.text] = t.value; });
    host.querySelectorAll('[data-cancel]').forEach(b => b.onclick = () => { delete st.note[b.dataset.cancel]; draw(); });
    host.querySelectorAll('[data-save]').forEach(b => b.onclick = () => { const id = b.dataset.save; const txt = (st.note[id] || '').trim(); if (!txt) { toast('Type the comment first'); return; } decide(Number(id), '', txt, b); });
    host.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => undo(Number(b.dataset.undo), b));
    const send = host.querySelector('[data-send]'); if (send) send.onclick = () => sendToClaude(send);
  }
  function label(c, ans) { const o = (c.options || []).find(x => x && x.v === ans); return o ? (o.label || ans) : ans; }
  async function decide(msgId, ans, note, btn) {
    const c = st.cards.find(x => x.msg_id === msgId); if (!c) return;
    let p = null;
    if (c.topic === 'placer' && /^\d+$/.test(ans)) {
      const v = c.vendo || {};
      p = await pw('move ' + (v.sheet_name || ('#' + c.vendo_id)) + ' to ' + label(c, ans)); if (!p) return;
    }
    if (btn) { btn.disabled = true; if (btn.tagName === 'BUTTON') btn.textContent = note && !ans ? 'Saving…' : 'Doing it…'; }
    try {
      const r = await rpc('spawn_hq_agent_decide_v1', { p_id: msgId, p_answer: ans || null, p_note: note || null, p_pw: p });
      if (note && !ans) { delete st.note[msgId]; toast('💬 Comment saved — press Send to Claude when you want it handled'); }
      else toast('✅ ' + ((r && r.text) || label(c, ans)));
      refresh();
    } catch (e) { toast('Not done: ' + e.message); draw(); }
  }
  async function undo(actionId, btn) {
    const p = st.progress.find(x => x.id === actionId); if (!p) return;
    let pass = null;
    if (/^Moved /.test(p.text || '')) { pass = await pw('undo: ' + p.text); if (!pass) return; }
    btn.disabled = true; btn.textContent = 'Undoing…';
    try { await rpc('spawn_hq_agent_undo_v1', { p_action_id: actionId, p_pw: pass }); toast('↩️ Undone'); refresh(); }
    catch (e) { toast('Not undone: ' + e.message); draw(); }
  }
  async function openCard(id) {
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.htShowVendoProfile !== 'function') { toast('Vendo card not loaded yet'); return; }
    const c = st.cards.find(x => x.vendo && x.vendo.id === id); const v = c ? c.vendo : null;
    await window.htShowVendoProfile(v ? (v.sheet_name || v.tg_name || ('#' + id)) : ('#' + id), v ? v.area : null, 'info', id);
  }
  // the owner's comments, as one text for Claude chat (copied to the clipboard; nothing is sent anywhere by the page)
  async function sendToClaude(btn) {
    if (!st.comments.length) return;
    const lines = st.comments.map(c => '- [msg ' + c.reply_to + '] ' + nophone(c.reply_to_text || '').replace(/\s+/g, ' ').slice(0, 120) + '\n  Wendell: ' + nophone(c.text));
    const text = 'Agents comments from Vendo Monitor (' + new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + '). Handle each, then close it on the card.\n' + lines.join('\n');
    try { await navigator.clipboard.writeText(text); toast('📋 Copied ' + st.comments.length + ' comment' + (st.comments.length === 1 ? '' : 's') + ' — paste it in Claude chat'); }
    catch (_) { window.prompt('Copy this for Claude chat:', text); }
  }

  // ── where it lives ──────────────────────────────────────────────────────────────
  // the panel is in dashboard.html (#panel-vagents); the pill is drawn by dash.19 only while window.__hqAgentsOn is true
  function install() {
    if (st.installed) return;
    const panel = document.getElementById('panel-vagents'), bar = document.getElementById('subnav');
    if (!panel || !bar) return;
    st.installed = true; css();
    window.__hqAgentsOn = true;
    const act = document.querySelector('.panel.active');
    if (act && typeof window.subnavRender === 'function') { try { window.subnavRender(act.id.replace('panel-', '')); } catch (_) {} }
    new MutationObserver(() => { if (panel.classList.contains('active')) { refresh(); if (!st.timer) st.timer = setInterval(refresh, EVERY); } else if (st.timer) { clearInterval(st.timer); st.timer = null; } })
      .observe(panel, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(() => { const p = bar.querySelector('[data-sub="vagents"]'); if (p && !p.querySelector('.ag-badge')) badge(); }).observe(bar, { childList: true, subtree: true });
    if (panel.classList.contains('active')) { refresh(); st.timer = setInterval(refresh, EVERY); } else refresh();   // one read for the pill's count
  }
  async function readSwitch() {
    if (FORCED) return true;
    try { const rows = await get('v_hq_switches_v1?select=key,value&key=eq.hq_agents_pill'); return !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); }
    catch (_) { return false; }
  }
  async function start() {
    st.on = await readSwitch();
    if (!st.on) { setTimeout(start, 5 * 60 * 1000); return; }
    install();
    const iv = setInterval(() => { install(); if (st.installed) clearInterval(iv); }, 1000);
  }
  function css() {
    if (document.getElementById('ag-css')) return;
    const c = document.createElement('style'); c.id = 'ag-css'; c.textContent = `
.ag-badge{display:inline-block;margin-left:6px;min-width:18px;padding:0 6px;border-radius:999px;background:#7c3aed;color:#fff;font-size:10.5px;font-weight:800;line-height:18px;text-align:center;vertical-align:middle}
.ag-badge.ag-zero{background:#9aa3b8}
.ag-wrap{padding:6px 10px 20px;font-family:Inter,system-ui,sans-serif;color:#0b1a4f}
.ag-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.ag-head b{font-size:16px;font-weight:800}.ag-sp{flex:1}
.ag-dot{width:9px;height:9px;border-radius:50%;background:#7c3aed;box-shadow:0 0 0 3px rgba(124,58,237,.2)}.ag-dot.bad{background:#f59e0b}
.ag-chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 10px}
.ag-chip{border:1px solid #dbe3f4;background:#fff;border-radius:999px;padding:4px 10px;font-size:12px;cursor:pointer;font-family:inherit;color:#334155}
.ag-chip.on{background:#0b1a4f;color:#fff;border-color:#0b1a4f}.ag-chip b{font-weight:800;margin-left:2px}
.ag-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;align-items:start}
@media (max-width:1100px){.ag-cols{grid-template-columns:1fr}}
.ag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px}
.ag-card{background:#fff;border:1px solid #e3e8f4;border-radius:16px;padding:12px 14px;font-size:12.5px;line-height:1.45;box-shadow:0 2px 10px rgba(11,26,79,.05)}
.ag-top{display:flex;justify-content:space-between;font-size:11px;color:#64708c}.ag-emp{font-weight:800;color:#5b21b6}
.ag-q{font-size:13.5px;font-weight:700;margin:4px 0 8px;white-space:pre-wrap;word-break:break-word}
.ag-rec{background:#f7f9ff;border:1px solid #e3e8f4;border-radius:12px;padding:9px 11px;margin-bottom:8px}
.ag-name{font-size:15px;font-weight:800}.ag-id{font-size:11px;color:#64708c;font-weight:600}
.ag-line{margin-top:3px}.ag-sep{color:#b6bfd3;margin:0 4px}.ag-mu{color:#64708c;font-weight:400}.ag-amb{color:#b45309;font-weight:600}
.ag-map{color:#1B6BE0;text-decoration:none;font-weight:700;margin-left:4px}
.ag-figs{display:flex;gap:8px;margin:8px 0 6px}.ag-figs div{flex:1;background:#fff;border:1px solid #e3e8f4;border-radius:10px;padding:6px 8px;text-align:center}
.ag-figs b{display:block;font-size:14px;font-weight:800}.ag-figs span{font-size:10.5px;color:#64708c}
.ag-fold{font-size:11.5px;color:#1B6BE0;text-decoration:none;font-weight:700}
.ag-more{margin-top:8px;border-top:1px dashed #dbe3f4;padding-top:8px}
.ag-tbl{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0}.ag-tbl td{padding:3px 4px;border-bottom:1px solid #eef2fb}.ag-r{text-align:right;font-weight:700}
.ag-notes{font-size:11.5px;color:#475569;white-space:pre-wrap;margin:6px 0;max-height:120px;overflow:auto}
.ag-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px}
.ag-btn{border:none;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.ag-btn:disabled{opacity:.6;cursor:default}
.ag-opt{background:#025AC6;color:#fff}.ag-ghost{background:#fff;color:#0b1a4f;border:1px solid #c9d4ea}
.ag-n{display:inline-block;min-width:16px;padding:0 5px;border-radius:999px;background:#7c3aed;color:#fff;font-size:10px;line-height:16px;text-align:center}
.ag-sel{border:1px solid #c9d4ea;border-radius:999px;padding:5px 8px;font-size:12px;font-family:inherit;background:#fff}
.ag-later{margin-left:auto;font-size:11.5px;color:#64708c;text-decoration:none}
.ag-notebox textarea{width:100%;box-sizing:border-box;min-height:64px;margin-top:8px;border:1px solid #c9d4ea;border-radius:10px;padding:8px;font-family:inherit;font-size:12.5px}
.ag-empty{padding:28px;text-align:center;color:#64708c;background:#fff;border:1px dashed #dbe3f4;border-radius:16px}
.ag-side{background:#fff;border:1px solid #e3e8f4;border-radius:16px;padding:10px 12px;font-size:12px;position:sticky;top:150px;max-height:calc(100vh - 170px);overflow:auto}
.ag-shead{display:flex;align-items:center;gap:8px;margin-bottom:6px}.ag-shead b{font-size:14px;font-weight:800}
.ag-send{padding:5px 10px;font-size:11.5px}
.ag-prow{display:flex;gap:7px;align-items:flex-start;padding:6px 0;border-bottom:1px solid #eef2fb}.ag-prow:last-child{border-bottom:none}
.ag-pico{flex:none}.ag-ptxt{flex:1;word-break:break-word}.ag-undo{padding:3px 9px;font-size:11px;flex:none}
.ag-undone .ag-ptxt{text-decoration:line-through;color:#94a3b8}
.ag-runs{margin-top:8px}.ag-runs summary{cursor:pointer;color:#64708c;font-weight:700}.ag-pad{padding:8px 0}`;
    document.head.appendChild(c);
  }

  window.__agentsPill = { st, refresh, draw, html };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 1500)); else setTimeout(start, 1500);
})();
