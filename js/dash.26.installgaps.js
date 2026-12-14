/* ── 🆕 New installs: save first, fill in later (2026-12-05) ─────────────────────────────────────────────────────────
   Wendell: "add a newly installed vendo and subscriber even without the key details — just note it so I can create it
   and add the agreement". Later the same day: "can you just add this on the vendo tab or in the subscriber tab".
   Vendos → 🆕 New installs (sub-tab, panel-newvendos) and Subscribers → 🆕 New (tab in the Subscribers bar) list
   every vendo / subscriber installed in the last 30 (60 / 90) days with a chip for each detail still blank
   (keys, VLAN, server, GPS, owner, contact, agreement · area, contact, address, GPS, PPPoE, installer, agreement).
   A chip goes away by itself once the detail is filled in. Tap a name → the vendo card / subscriber page, where the
   📄 Agreement box already lives (dash.25.agreements.js).
   ＋ Quick add subscriber: name only is required; the rest can follow. Checks for the same name first. The BASHANG
   promote (spawn_promote_bashang_subs) skips a name that already exists, so the sheet will not make a second copy.
   ＋ New vendo: name + area only (keys optional), same database path as the Keys app's 🆕 Install.
   Reads/writes go through spawn-gw-admin (vendos GET, subscribers GET/POST, vendo_installs GET — no gateway change).
   Switch spawn_settings.hq_install_gaps (read through v_hq_switches_v1), default off → neither tab shows.
   Test link while off: add ?gaps=1 to the dashboard URL.
   Top bar: 🆕 New installs button (#nav-newinstalls, beside Vendos) opens the vendo list; each list links to the other.
   Sets window.__installGapsOn; dash.19 (Vendos sub-bar) and dash.15 (Subscribers bar) show the tab only when it is true. ── */
(function(){
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', 'x-spawn-gw': '1' };
  const AREAS = ['DIPOLOG', 'DAPITAN', 'ROXAS', 'POLANCO', 'SINDANGAN', 'SINAMAN', 'MINAOG', 'MIX AREAS'];
  const st = { days: 30, only: true, gap: null, data: {}, host: {}, seq: {} };
  let swOn = null, swAt = 0;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const blank = v => v == null || String(v).trim() === '';
  const phToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const daysAgo = n => new Date(Date.now() + 8 * 3600 * 1000 - n * 86400000).toISOString().slice(0, 10);
  const phDate = ts => { if (!ts) return ''; const s = String(ts); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date(new Date(s).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10); };
  const fmtDay = d => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (_) { return d; } };

  async function get(path){
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
    if (!r.ok) throw new Error('read ' + r.status + ' ' + (await r.text()).slice(0, 140));
    return r.json();
  }

  // Two switches in one read: hq_install_gaps (the tabs) and hq_install_form_v2 (2026-12-14: ＋ New vendo opens the
  // Keys-tab install form — keys, fob codes, colours, GPS, photo — instead of the small form). Pure, so tests can run it.
  const readSwitches = rows => {
    const on = {}; (Array.isArray(rows) ? rows : []).forEach(r => { if (r && r.key) on[r.key] = String(r.value == null ? '' : r.value).trim().toLowerCase() === 'on'; });
    return { gaps: !!on.hq_install_gaps, form2: !!on.hq_install_form_v2 };
  };
  async function switchOn(){
    const force2 = /[?&]form2=1\b/.test(location.search);
    if (force2) { st.form2 = true; window.__installFormV2 = true; }
    if (/[?&]gaps=1\b/.test(location.search)) return true;
    if (swOn !== null && Date.now() - swAt < 5 * 60 * 1000) return swOn;
    try {
      const r = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=in.(hq_install_gaps,hq_install_form_v2)', { headers: H });
      if (!r.ok) return swOn === true;
      const s = readSwitches(await r.json());
      swOn = s.gaps;
      if (!force2) { st.form2 = s.form2; window.__installFormV2 = s.form2; }
      swAt = Date.now();
    } catch (_) { return swOn === true; }
    return swOn;
  }

  // ── What counts as "still missing" ─────────────────────────────────────────────────────────────────────────────
  // Each check: [key, label, test(row) → true when missing]. Pure, so tests/installgaps.test.js can run them.
  const VENDO_GAPS = [
    ['keys',    '🔑 Keys',      r => !r._keys],
    ['vlan',    'VLAN',         r => r.vlan == null],
    ['server',  'Server',       r => blank(r.server_name)],
    ['gps',     '📍 GPS',       r => r.lat == null],
    ['owner',   'Owner',        r => blank(r.owner_name)],
    ['contact', '📞 Contact',   r => blank(r.contact_number)],
    ['agr',     '📄 Agreement', r => blank(r.agreement_path)],
  ];
  const SUB_GAPS = [
    ['area',    'Area',         r => blank(r.area) || String(r.area).toUpperCase() === 'UNKNOWN'],
    ['contact', '📞 Contact',   r => blank(r.phone)],
    ['address', 'Address',      r => blank(r.address)],
    ['gps',     '📍 GPS',       r => r.lat == null],
    ['pppoe',   'PPPoE / VLAN', r => blank(r.pppoe_username) && r.vlan == null],
    ['inst',    'Installer',    r => blank(r.installer)],
    ['agr',     '📄 Agreement', r => blank(r.agreement_path)],
  ];
  const gapsOf = (row, checks) => checks.filter(c => { try { return c[2](row); } catch (_) { return false; } }).map(c => c[0]);
  // A vendo has keys on record when any install row ticks one of the three keys.
  const keysByVendo = installs => {
    const m = {};
    (installs || []).forEach(i => { if (i && (i.key_coin_original || i.key_coin_duplicate || i.key_board)) m[i.vendo_id] = true; });
    return m;
  };

  async function loadVendos(from){
    const cols = 'id,sheet_name,tg_name,area,vlan,server_name,lat,owner_name,contact_number,agreement_path,agreement_no,date_installed,created_at,installer';
    const rows = await get(`vendos?select=${cols}&status=eq.active&or=(date_installed.gte.${from},and(date_installed.is.null,created_at.gte.${from}T00:00:00%2B08:00))&order=id.desc&limit=1000`);
    const ids = rows.map(r => r.id);
    let inst = [];
    for (let i = 0; i < ids.length; i += 150) {
      inst = inst.concat(await get(`vendo_installs?select=vendo_id,key_coin_original,key_coin_duplicate,key_board&vendo_id=in.(${ids.slice(i, i + 150).join(',')})`));
    }
    const k = keysByVendo(inst);
    rows.forEach(r => { r._keys = !!k[r.id]; r._day = r.date_installed || phDate(r.created_at); r._gaps = gapsOf(r, VENDO_GAPS); r._name = r.sheet_name || r.tg_name || ('Vendo #' + r.id); });
    return rows;
  }
  async function loadSubs(from){
    const cols = 'id,name,acct_no,area,phone,address,lat,vlan,pppoe_username,monthly_amount,date_installed,installer,agreement_path,agreement_no,created_at';
    const rows = await get(`subscribers?select=${cols}&status=eq.active&or=(date_installed.gte.${from},and(date_installed.is.null,created_at.gte.${from}T00:00:00%2B08:00))&order=id.desc&limit=1000`);
    rows.forEach(r => { r._day = r.date_installed || phDate(r.created_at); r._gaps = gapsOf(r, SUB_GAPS); r._name = r.name || ('Subscriber #' + r.id); });
    return rows;
  }

  // ── Look ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const CSS = `
    .ig-wrap{font-size:12.5px;color:#0f172a}
    .ig-head{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:14px 16px;border-radius:12px;background:linear-gradient(135deg,#eff6ff,#f0fdf4);border:1px solid #dbeafe;margin-bottom:10px}
    .ig-head h3{margin:0 0 3px;font-size:15px;color:#1e3a8a}
    .ig-head p{margin:0;color:#475569;line-height:1.5;max-width:640px}
    .ig-btn{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 13px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;border:1px solid #c7d2fe;background:#fff;color:#1d4ed8;text-decoration:none}
    .ig-btn.pri{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
    .ig-btn.on{background:#1e3a8a;border-color:#1e3a8a;color:#fff}
    .ig-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
    .ig-chip{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#fef3c7;color:#92400e;margin:1px 3px 1px 0;white-space:nowrap}
    .ig-chip.ok{background:#dcfce7;color:#166534}
    .ig-gap{cursor:pointer;border:1px solid transparent}
    .ig-gap.sel{border-color:#92400e}
    .ig-t{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden}
    .ig-t th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;background:#f8fafc;padding:7px 10px;border-bottom:1px solid #e2e8f0}
    .ig-t td{padding:7px 10px;border-bottom:1px solid #f1f5f9;vertical-align:top}
    .ig-t tr:last-child td{border-bottom:none}
    .ig-name{font-weight:700;color:#1d4ed8;cursor:pointer;background:none;border:none;padding:0;font:inherit;text-align:left}
    .ig-name:hover{text-decoration:underline}
    .ig-sub{font-size:11px;color:#64748b}
    .ig-form{display:none;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:12px 14px;margin:8px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px}
    .ig-form.open{display:flex}
    .ig-form > label{display:flex;flex-direction:column;gap:3px;font-size:11px;font-weight:600;color:#475569}
    .ig-form > label input,.ig-form > label select{height:30px;padding:0 9px;border:1px solid #c7d2fe;border-radius:8px;font-size:12.5px;font-family:inherit;background:#fff;min-width:120px}
    #ig-qv-host{max-width:760px}
    .ig-msg{flex-basis:100%;font-size:12px}
    .ig-empty{padding:26px;text-align:center;color:#64748b;background:#fff;border:1px dashed #cbd5e1;border-radius:12px}`;
  function addCss(){
    if (document.getElementById('ig-css')) return;
    const s = document.createElement('style'); s.id = 'ig-css'; s.textContent = CSS; document.head.appendChild(s);
  }

  function chips(row, checks){
    if (!row._gaps.length) return '<span class="ig-chip ok">✓ complete</span>';
    const lab = {}; checks.forEach(c => { lab[c[0]] = c[1]; });
    return row._gaps.map(g => `<span class="ig-chip">${esc(lab[g])}</span>`).join('');
  }

  function render(mode){
    const host = st.host[mode]; if (!host || !host.isConnected) return;
    addCss();
    const isV = mode === 'newvendo';
    const checks = isV ? VENDO_GAPS : SUB_GAPS;
    const all = st.data[mode] || [];
    const withGaps = all.filter(r => r._gaps.length);
    let list = st.only ? withGaps : all;
    if (st.gap) list = list.filter(r => r._gaps.indexOf(st.gap) >= 0);
    const counts = checks.map(c => [c[0], c[1], all.filter(r => r._gaps.indexOf(c[0]) >= 0).length]).filter(x => x[2] > 0);
    const what = isV ? 'vendo' : 'subscriber';

    // the shared install form must not die with the old innerHTML — send it home first; wire() re-opens it
    if (isV && st.form2 && typeof window.viFormHome === 'function') window.viFormHome(!!st.qvOpen);   // keep what was typed while open
    host.innerHTML = `<div class="ig-wrap">
      <div class="ig-head">
        <div style="flex:1;min-width:240px">
          <h3>${isV ? '🆕 New vendos' : '👥 New subscribers'} — save first, fill in later</h3>
          <p>Every ${what} installed in the last ${st.days} days, with a chip for each detail that is still blank. A chip goes away by itself once someone fills it in. Tap a name to open its ${isV ? 'vendo card' : 'subscriber page'} — the 📄 Agreement box is there.</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${isV ? '<button type="button" class="ig-btn pri" data-ig="qv">＋ New vendo</button>'
                : '<button type="button" class="ig-btn pri" data-ig="qa">＋ Quick add subscriber</button>'}
          ${isV ? '<button type="button" class="ig-btn" data-ig="go-subs">👥 New subscribers →</button>'
                : '<button type="button" class="ig-btn" data-ig="go-vendos">🆕 New vendos →</button>'}
          <button type="button" class="ig-btn" data-ig="reload">↻ Refresh</button>
        </div>
      </div>
      ${isV ? qvFormHtml() : qaFormHtml()}
      <div class="ig-bar">
        ${[30, 60, 90].map(d => `<button type="button" class="ig-btn${st.days === d ? ' on' : ''}" data-ig-days="${d}">${d} days</button>`).join('')}
        <span style="width:8px"></span>
        <button type="button" class="ig-btn${st.only ? ' on' : ''}" data-ig="only">Still missing (${withGaps.length})</button>
        <button type="button" class="ig-btn${!st.only ? ' on' : ''}" data-ig="all">All new (${all.length})</button>
      </div>
      ${counts.length ? `<div class="ig-bar">${counts.map(c => `<span class="ig-chip ig-gap${st.gap === c[0] ? ' sel' : ''}" data-ig-gap="${c[0]}" title="Show only these">${esc(c[1])} · ${c[2]}</span>`).join('')}${st.gap ? ' <button type="button" class="ig-btn" data-ig="nogap">✕ clear</button>' : ''}</div>` : ''}
      ${list.length ? `<table class="ig-t"><thead><tr><th>${isV ? 'Vendo' : 'Subscriber'}</th><th>Area</th><th>Installed</th><th>Still missing</th></tr></thead><tbody>
        ${list.map(r => `<tr>
          <td><button type="button" class="ig-name" data-ig-open="${r.id}">${esc(r._name)}</button>
            <div class="ig-sub">#${r.id}${r.acct_no ? ' · ' + esc(r.acct_no) : ''}${r.agreement_no ? ' · 📄 ' + esc(r.agreement_no) : ''}${r.installer ? ' · by ' + esc(r.installer) : ''}</div></td>
          <td>${esc(r.area || '—')}</td>
          <td style="white-space:nowrap">${esc(fmtDay(r._day))}${r.date_installed ? '' : ' <span class="ig-sub" title="No install date; this is the day it was added">(added)</span>'}</td>
          <td>${chips(r, checks)}</td></tr>`).join('')}
        </tbody></table>`
        : `<div class="ig-empty">${all.length ? 'Nothing missing here — every new ' + what + ' is complete. 🎉' : 'No new ' + what + 's in the last ' + st.days + ' days.'}</div>`}
    </div>`;
    wire(host, mode);
  }

  // ＋ New vendo (2026-12-05, Wendell: "not the Keys app — just a form so I can input"): name + area only; keys,
  // VLAN, server, owner… can follow. Same database path as the Keys app's 🆕 Install (spawn_check_new_vendo, then
  // spawn_log_install_and_create_vendo with no keys ticked), so the vendo joins its harvest group the same way and the
  // 🔑 Keys chip stays until a key is recorded. Owner + contact are written to the vendo right after.
  // 2026-12-14 (switch hq_install_form_v2, Wendell "it must be like the new install in the key tab … the code in fobs are
  // there also"): the Keys-tab form card (#vi-form-card, dash.1.harvest.js) is moved into #ig-qv-host while ＋ New vendo
  // is open, in relaxed mode (name + area only), and moved home again on Cancel, on a re-render, or when the Keys tab opens.
  function qvFormHtml(){
    if (st.form2) return `<div class="ig-form" id="ig-qv"${st.qvOpen ? ' data-reopen="1"' : ''}><div id="ig-qv-host" style="flex-basis:100%;min-width:0"></div>
      <button type="button" class="ig-btn" data-ig="qv">✕ Cancel</button>
      <div class="ig-msg" id="ig-qv-msg">Same form as Keys → 📦 New Vendo Install. Only the name and area are needed now; tick the keys you have and the fob codes fill in from the printed pool.</div></div>`;
    return `<div class="ig-form" id="ig-qv">
      <label>Vendo name *<input id="ig-qv-name" placeholder="Name on the sheet" autocomplete="off" style="min-width:200px"></label>
      <label>Area *<select id="ig-qv-area"><option value="">— pick —</option>${AREAS.map(a => `<option>${a}</option>`).join('')}</select></label>
      <label>Harvest group<select id="ig-qv-group"><option value="">— first group of the area —</option></select></label>
      <label>Owner<input id="ig-qv-owner" placeholder="Host / owner name"></label>
      <label>Contact<input id="ig-qv-phone" placeholder="09…" inputmode="tel"></label>
      <label>Address<input id="ig-qv-addr" placeholder="Barangay / landmark" style="min-width:180px"></label>
      <label>VLAN<input id="ig-qv-vlan" inputmode="numeric" placeholder="e.g. 112" style="min-width:80px"></label>
      <label>Server / router<input id="ig-qv-srv" placeholder="e.g. Dicayas"></label>
      <label>Telegram name<input id="ig-qv-tg" placeholder="leave blank if none yet"></label>
      <label>Installed<input id="ig-qv-date" type="date" value="${phToday()}"></label>
      <label>Installer<input id="ig-qv-inst" placeholder="Name"></label>
      <label>Notes<input id="ig-qv-notes" placeholder="optional" style="min-width:160px"></label>
      <button type="button" class="ig-btn pri" data-ig="qv-save">Save</button>
      <button type="button" class="ig-btn" data-ig="qv">Cancel</button>
      <div class="ig-msg" id="ig-qv-msg">Only the name and area are needed now. Keys, VLAN, owner and the rest can be filled in later on the vendo card.</div>
    </div>`;
  }

  let qvGroups = null;
  async function qvFillGroups(){
    const sel = document.getElementById('ig-qv-group'); if (!sel) return;
    const area = ((document.getElementById('ig-qv-area') || {}).value || '').toUpperCase();
    if (!qvGroups) { try { qvGroups = await get('harvest_groups?select=id,group_label,area&order=group_label.asc&limit=500'); } catch (_) { qvGroups = []; } }
    const list = qvGroups.filter(g => area && String(g.area || '').toUpperCase() === area);
    sel.innerHTML = '<option value="">— first group of the area —</option>' + list.map(g => `<option value="${Number(g.id)}">${esc(g.group_label || ('Group ' + g.id))}</option>`).join('');
  }

  let qvBusy = false;
  async function qvSave(mode){
    if (qvBusy) return;
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const msg = document.getElementById('ig-qv-msg');
    const say = (t, bad) => { if (msg) { msg.innerHTML = t; msg.style.color = bad ? '#b91c1c' : '#334155'; } };
    const name = val('ig-qv-name').replace(/\s+/g, ' '), area = val('ig-qv-area');
    if (name.length < 3) { say('Type the vendo name (at least 3 letters).', true); return; }
    if (!area) { say('Pick the area — the vendo needs it to join a harvest group.', true); return; }
    const vlanS = val('ig-qv-vlan');
    if (vlanS && !/^\d{1,4}$/.test(vlanS)) { say('VLAN must be a number, e.g. 112 — or leave it blank.', true); return; }
    const vlan = vlanS ? parseInt(vlanS, 10) : null;
    const tg = val('ig-qv-tg') || null;
    const rpc = async (fn, body) => {
      const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
      if (!r.ok) throw new Error((j && (j.message || j.error)) || (r.status + ' ' + t.slice(0, 160)));
      return j;
    };
    qvBusy = true; say('Checking the name and VLAN…');
    try {
      const chk = await rpc('spawn_check_new_vendo', { p_sheet_name: name, p_area: area, p_tg_name: tg, p_no_tg: !tg, p_vlan: vlan });
      if (chk && chk.ok === false) {
        say('Not saved: ' + (chk.errors || []).map(e => esc(e.msg) + (e.suggest ? ' — free VLAN: ' + esc(e.suggest) : '')).join(' · '), true);
        return;
      }
      say('Saving…');
      const out = await rpc('spawn_log_install_and_create_vendo', {
        p_sheet_name: name, p_area: area, p_tg_name: tg, p_no_tg: !tg, p_vlan: vlan,
        p_group_id: val('ig-qv-group') ? Number(val('ig-qv-group')) : null,
        p_installed_by: val('ig-qv-inst') || null, p_install_date: val('ig-qv-date') || null,
        p_key_coin_original: false, p_key_coin_duplicate: false, p_key_board: false,
        p_notes: 'Quick add from Vendo Monitor ' + phToday() + ' — keys not recorded yet' + (val('ig-qv-notes') ? ' · ' + val('ig-qv-notes') : ''),
        p_existing_vendo_id: null, p_server_name: val('ig-qv-srv') || null, p_address: val('ig-qv-addr') || null
      });
      const id = out && Number(out.vendo_id);
      if (!id) throw new Error('the database did not return the new vendo id');
      const extra = {};
      if (val('ig-qv-owner')) extra.owner_name = val('ig-qv-owner');
      if (val('ig-qv-phone')) extra.contact_number = val('ig-qv-phone');
      let warn = '';
      if (Object.keys(extra).length) {
        try {
          const r = await fetch(`${SB}/rest/v1/vendos?id=eq.${id}`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(extra) });
          if (!r.ok) throw new Error(String(r.status));
        } catch (e) { warn = ' (owner/contact not saved — add them on the vendo card)'; }
      }
      say(`✅ Saved vendo #${id}${out.vendo_code ? ' · ' + esc(out.vendo_code) : ''}${warn}.`);
      await load(mode, true);
      // open the new vendo's card (the 📄 Agreement box is there) even if its install date falls outside the list's days
      if (typeof window.ensureHarvest === 'function') { try { await window.ensureHarvest(); } catch (_) {} }
      if (typeof window.htShowVendoProfile === 'function') window.htShowVendoProfile(name, area, 'info', id);
    } catch (e) {
      say('Not saved: ' + esc(e.message || e), true);
    } finally { qvBusy = false; }
  }

  function qaFormHtml(){
    return `<div class="ig-form" id="ig-qa">
      <label>Name *<input id="ig-qa-name" placeholder="Full name" autocomplete="off" style="min-width:200px"></label>
      <label>Area<select id="ig-qa-area"><option value="UNKNOWN">— not sure yet —</option>${AREAS.map(a => `<option>${a}</option>`).join('')}</select></label>
      <label>Contact<input id="ig-qa-phone" placeholder="09…" inputmode="tel"></label>
      <label>Address<input id="ig-qa-addr" placeholder="Barangay / landmark" style="min-width:180px"></label>
      <label>Installed<input id="ig-qa-date" type="date" value="${phToday()}"></label>
      <label>Installer<input id="ig-qa-inst" placeholder="Name"></label>
      <label>Plan ₱/month<input id="ig-qa-amt" inputmode="decimal" placeholder="e.g. 1000" style="min-width:90px"></label>
      <button type="button" class="ig-btn pri" data-ig="qa-save">Save</button>
      <button type="button" class="ig-btn" data-ig="qa">Cancel</button>
      <div class="ig-msg" id="ig-qa-msg">Only the name is needed now. Everything else can be filled in later on the subscriber page.</div>
    </div>`;
  }

  async function openRow(mode, id){
    const row = (st.data[mode] || []).find(r => r.id === id); if (!row) return;
    if (mode === 'newvendo') {
      if (typeof window.ensureHarvest === 'function') { try { await window.ensureHarvest(); } catch (_) {} }
      if (typeof window.htShowVendoProfile === 'function') window.htShowVendoProfile(row._name, row.area, 'info', row.id);
      else if (typeof window.openVendoDetail === 'function') window.openVendoDetail(row._name, row.area);
    } else if (typeof window.subDetail === 'function') window.subDetail(row.id);
  }

  // Quick add: name only. Checks for the same (or containing) name first; a second tap on Save adds anyway.
  let qaConfirmName = null;
  async function qaSave(mode){
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const msg = document.getElementById('ig-qa-msg');
    const say = (t, bad) => { if (msg) { msg.innerHTML = t; msg.style.color = bad ? '#b91c1c' : '#334155'; } };
    const name = val('ig-qa-name').replace(/\s+/g, ' ');
    if (name.length < 3) { say('Type the subscriber\'s name (at least 3 letters).', true); return; }
    const amt = val('ig-qa-amt');
    if (amt && !(Number(amt) > 0)) { say('Plan must be a number, e.g. 1000 — or leave it blank.', true); return; }
    if (qaConfirmName !== name.toLowerCase()) {
      say('Checking for the same name…');
      let same = [];
      try {
        const words = name.split(' ').filter(w => w.length >= 3).slice(0, 2);
        const q = words.length ? words.map(w => `name.ilike.*${encodeURIComponent(w.replace(/[*,()]/g, ''))}*`).join(',') : `name.ilike.*${encodeURIComponent(name)}*`;
        same = await get(`subscribers?select=id,name,area,status&and=(${q})&limit=5`);
      } catch (e) { say('Could not check for the same name: ' + esc(e.message) + ' — try again.', true); return; }
      if (same.length) {
        qaConfirmName = name.toLowerCase();
        say('Already in the list — is it one of these? '
          + same.map(s => `<button type="button" class="ig-name" data-ig-subopen="${s.id}">${esc(s.name)}</button> <span class="ig-sub">(${esc(s.area || '—')}, ${esc(s.status || '')})</span>`).join(' · ')
          + '<br>If not, tap <b>Save</b> again to add a new subscriber.', true);
        msg.querySelectorAll('[data-ig-subopen]').forEach(b => b.onclick = () => window.subDetail && window.subDetail(Number(b.dataset.igSubopen)));
        return;
      }
    }
    const body = {
      name, area: val('ig-qa-area') || 'UNKNOWN', status: 'active',
      phone: val('ig-qa-phone') || null, address: val('ig-qa-addr') || null,
      date_installed: val('ig-qa-date') || null, installer: val('ig-qa-inst') || null,
      monthly_amount: amt ? Number(amt) : null,
      notes: 'Quick add from Vendo Monitor ' + phToday() + ' — details to follow',
      last_updated_by: 'office:quick-add', last_updated_at: new Date().toISOString()
    };
    say('Saving…');
    let row;
    try {
      const r = await fetch(SB + '/rest/v1/subscribers', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 160));
      const j = await r.json(); row = Array.isArray(j) ? j[0] : j;
    } catch (e) { say('Not saved: ' + esc(e.message), true); return; }
    qaConfirmName = null;
    const id = row && row.id;
    await load(mode, true);
    if (id && typeof window.subDetail === 'function') window.subDetail(Number(id));
  }

  function wire(host, mode){
    host.querySelectorAll('[data-ig-days]').forEach(b => b.onclick = () => { st.days = Number(b.dataset.igDays); load(mode, true); });
    host.querySelectorAll('[data-ig-gap]').forEach(b => b.onclick = () => { st.gap = st.gap === b.dataset.igGap ? null : b.dataset.igGap; render(mode); });
    host.querySelectorAll('[data-ig-open]').forEach(b => b.onclick = () => openRow(mode, Number(b.dataset.igOpen)));
    host.querySelectorAll('[data-ig]').forEach(b => b.onclick = () => {
      const a = b.dataset.ig;
      if (a === 'reload') load(mode, true);
      else if (a === 'go-subs') { if (typeof window.showP === 'function') window.showP('subscribers', null); if (typeof window.subGoTab === 'function') window.subGoTab('new'); }
      else if (a === 'go-vendos') { if (typeof window.showP === 'function') window.showP('newvendos', null); }
      else if (a === 'only') { st.only = true; render(mode); }
      else if (a === 'all') { st.only = false; render(mode); }
      else if (a === 'nogap') { st.gap = null; render(mode); }
      else if (a === 'qa') { const f = document.getElementById('ig-qa'); if (f) { f.classList.toggle('open'); qaConfirmName = null; const n = document.getElementById('ig-qa-name'); if (f.classList.contains('open') && n) n.focus(); } }
      else if (a === 'qa-save') qaSave(mode);
      else if (a === 'qv' && st.form2) qvToggleShared(mode);
      else if (a === 'qv') { const f = document.getElementById('ig-qv'); if (f) { f.classList.toggle('open'); const n = document.getElementById('ig-qv-name'); if (f.classList.contains('open') && n) n.focus(); } }
      else if (a === 'qv-save') qvSave(mode);
    });
    const n = host.querySelector('#ig-qa-name'); if (n) n.oninput = () => { qaConfirmName = null; };
    const qa = host.querySelector('#ig-qv-area'); if (qa) qa.onchange = qvFillGroups;
    const re = host.querySelector('#ig-qv[data-reopen]'); if (re) qvToggleShared(mode, true);   // the form was open before this re-render
  }

  // Shared Keys-tab form in the panel (hq_install_form_v2). open=true forces open (after a re-render).
  async function qvToggleShared(mode, open){
    const f = document.getElementById('ig-qv'), host = document.getElementById('ig-qv-host'); if (!f || !host) return;
    const want = open === true ? true : !st.qvOpen;
    if (!want) { st.qvOpen = false; f.classList.remove('open'); if (typeof window.viFormHome === 'function') window.viFormHome(); return; }
    st.qvOpen = true; f.classList.add('open');
    try { if (typeof window.ensureHarvest === 'function') await window.ensureHarvest(); } catch (_) {}
    if (typeof window.viFormInto !== 'function' || !window.viFormInto(host, open === true)) {
      host.innerHTML = '<div class="ig-empty" style="color:#b91c1c">The install form did not load — open Keys → 📦 New Vendo Install instead.</div>';
    }
  }
  // dash.1 calls this after a save made from the panel: refresh the list and open the new vendo's card.
  if (typeof window !== 'undefined') window.igAfterInstall = async function(id, name, area){
    st.qvOpen = false;
    if (typeof window.viFormHome === 'function') window.viFormHome();
    try { await load('newvendo', true); } catch (_) {}
    if (id && typeof window.htShowVendoProfile === 'function') window.htShowVendoProfile(name, area, 'info', Number(id));
  };

  async function load(mode, force){
    const host = st.host[mode]; if (!host || !host.isConnected) return;
    if (st.data[mode] && !force && st.data[mode]._days === st.days) { render(mode); return; }
    const my = st.seq[mode] = (st.seq[mode] || 0) + 1;
    const keepForm = force && (mode === 'newsub' ? document.getElementById('ig-qa') : document.getElementById('ig-qv'));
    if (!keepForm) host.innerHTML = '<div style="padding:26px;text-align:center;color:#64748b;font-size:13px">Checking new installs…</div>';
    try {
      const from = daysAgo(st.days);
      const rows = mode === 'newvendo' ? await loadVendos(from) : await loadSubs(from);
      rows.sort((a, b) => String(b._day).localeCompare(String(a._day)) || b.id - a.id);
      rows._days = st.days;
      if (my !== st.seq[mode]) return;
      st.data[mode] = rows;
      render(mode);
    } catch (e) {
      if (my !== st.seq[mode]) return;
      host.innerHTML = `<div class="ig-empty" style="color:#b91c1c">Could not load: ${esc(e.message || e)}</div>`;
    }
  }

  // ── The two tabs ───────────────────────────────────────────────────────────────────────────────────────────────
  const OFF_MSG = '<div class="ig-empty">🆕 New installs is switched off (hq_install_gaps).</div>';
  if (typeof window !== 'undefined') {
    // Vendos → 🆕 New installs (dash.19 calls this when the sub-tab opens)
    window.newVendosTabShown = async function(){
      const h = document.getElementById('newvendos-host'); if (!h) return;
      addCss(); st.host.newvendo = h; st.gap = null;
      if (!(await switchOn())) { h.innerHTML = OFF_MSG; return; }
      load('newvendo', false);
    };
    // Subscribers → 🆕 New (dash.15 stGo('new') hands over its #st-body)
    window.newSubsTabLoad = async function(body){
      if (!body) return;
      addCss(); st.host.newsub = body; st.gap = null;
      if (!(await switchOn())) { body.innerHTML = OFF_MSG; return; }
      load('newsub', false);
    };
  }
  // Learn the switch, then let the two bars add or drop the tab. Before login the read fails → try again.
  async function syncSwitch(){
    const on = await switchOn();
    if (on === window.__installGapsOn) return;
    window.__installGapsOn = on;
    const nb = document.getElementById('nav-newinstalls'); if (nb) nb.style.display = on ? '' : 'none';   // top-bar 🆕 New installs button
    try {
      const act = document.querySelector('.panel.active');
      if (act && typeof window.subnavRender === 'function') window.subnavRender(act.id.replace('panel-', ''));
      if (typeof window.stBarRefresh === 'function') window.stBarRefresh();
      if (!on && act && act.id === 'panel-newvendos' && typeof window.showP === 'function') window.showP('vendos', null);
    } catch (_) {}
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.addEventListener) {
    window.__installGapsOn = false;
    const start = () => { [500, 5000, 20000, 60000].forEach(t => setTimeout(syncSwitch, t)); setInterval(syncSwitch, 5 * 60 * 1000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }

  // For tests (node): the pure parts.
  if (typeof module !== 'undefined' && module.exports) module.exports = { VENDO_GAPS, SUB_GAPS, gapsOf, keysByVendo, readSwitches };
})();
