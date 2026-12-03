/* ── 📄 Signed agreements in Vendo Monitor (2026-12-02) ─────────────────────────────────────────────────────────────
   Vendo page (Vendos → a vendo): box under the title — Kasabutan No. (DIP-014…), when / who / GPS, 👁 View, ⬆ Upload.
   Subscriber page (window.subDetail, Info tab): the same box under the subscriber photo — number S-DIP-014…, path sub_<id>/….
   Photos live in the PRIVATE bucket vendo-agreements (they show a government ID): 👁 View asks spawn-gw-admin v103
   (kind "agreement_view") for a 5-minute signed link; never a public URL, nothing cached in the browser.
   Switch spawn_settings.hq_agreements (read through v_hq_switches_v1), default off → both boxes stay hidden.
   Test link while off: add ?agr=1 to the dashboard URL.
   The number is given by the database when the first photo is saved (agreement_numbers_20261202, switch agreement_numbering).
   2026-12-03: ✍ "Signed for Spawn by" name + position, typed by the office (columns agreement_rep_name / agreement_rep_position,
   migration agreement_signer_20261203; the line hides itself until that migration is applied).
   Hooks openVendoDetail (dash.4.map.js) and subDetail (dash.15.subcol.js) without changing them. ── */
(function(){
  const SB = window.__SPAWN_SB || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', 'x-spawn-gw': '1' };
  const BUCKET = 'vendo-agreements';
  const KINDS = {
    vendo: { table: 'vendos',      prefix: 'vendo', label: 'vendo' },
    sub:   { table: 'subscribers', prefix: 'sub',   label: 'subscriber' }
  };
  let swOn = null, swAt = 0;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = ts => { try { return new Date(ts).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };

  async function switchOn(){
    if (/[?&]agr=1\b/.test(location.search)) return true;
    if (swOn !== null && Date.now() - swAt < 5 * 60 * 1000) return swOn;
    try {
      const r = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=eq.hq_agreements', { headers: H });
      if (!r.ok) return swOn === true;          // not logged in yet / server trouble: don't cache "off" for 5 minutes
      const j = await r.json();
      swOn = !!(Array.isArray(j) && j[0] && String(j[0].value).trim().toLowerCase() === 'on');
      swAt = Date.now();
    } catch (_) { return swOn === true; }
    return swOn;
  }

  const AGR_COLS = 'agreement_no,agreement_path,agreement_at,agreement_by,agreement_lat,agreement_lng';
  // 2026-12-03: who signed for Spawn + their position (migration agreement_signer_20261203). Until that migration is
  // applied the columns do not exist → PostgREST answers 400 → read again without them and hide the ✍ line.
  const REP_COLS = ',agreement_rep_name,agreement_rep_position';
  let repCols = true;
  const colsErr = r => new Error(r.status === 400 ? 'agreement columns not in the database yet' : 'read ' + r.status);
  async function readRows(urlFor){
    let r = await fetch(urlFor(repCols ? REP_COLS : ''), { headers: H });
    if (r.status === 400 && repCols) { repCols = false; r = await fetch(urlFor(''), { headers: H }); }
    if (!r.ok) throw colsErr(r);
    return r.json();
  }
  function findVendos(name){
    const q = '"' + String(name).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    return readRows(extra => SB + '/rest/v1/vendos?or=' + encodeURIComponent('(tg_name.eq.' + q + ',sheet_name.eq.' + q + ')') +
                '&status=neq.merged&select=id,sheet_name,tg_name,area,status,' + AGR_COLS + extra + '&order=id.asc&limit=5');
  }
  function findSub(id){
    return readRows(extra => SB + '/rest/v1/subscribers?id=eq.' + Number(id) + '&select=id,name,area,status,' + AGR_COLS + extra + '&limit=1');
  }
  function findVendoById(id){
    return readRows(extra => SB + '/rest/v1/vendos?id=eq.' + Number(id) + '&select=id,sheet_name,tg_name,area,status,' + AGR_COLS + extra + '&limit=1');
  }

  // One row per record. `kind` = 'vendo' | 'sub'; the row keeps its kind and id for the click handler.
  const rows = {};   // key kind:id → record
  function rowHtml(kind, v){
    rows[kind + ':' + v.id] = v;
    const gps = (v.agreement_lat != null && v.agreement_lng != null)
      ? ` · <a href="https://maps.google.com/?q=${Number(v.agreement_lat)},${Number(v.agreement_lng)}" target="_blank" rel="noopener" style="color:#0369a1">📍 where signed</a>` : '';
    const who = v.agreement_by ? ' · 👤 ' + esc(v.agreement_by) : '';
    const nm = kind === 'vendo' ? (v.sheet_name || v.tg_name || ('vendo ' + v.id)) : (v.name || ('subscriber ' + v.id));
    const name = esc(nm) + (kind === 'vendo' && v.status && v.status !== 'active' ? ` <span style="color:#b91c1c">(${esc(v.status)})</span>` : '');
    const head = v.agreement_path
      ? `<b style="color:#15803d">✅ ${v.agreement_no ? esc(v.agreement_no) : 'On file · number not given yet'}</b> <span style="color:var(--mu,#6b7280)">${esc(fmtDate(v.agreement_at))}${who}${gps}</span>`
      : `<b style="color:#b91c1c">⚠️ No agreement photo yet</b>`;
    const btn = 'padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;';
    // 🔢 Kasabutan No. — the number on the row, or the one the database would give next (spawn_agreement_suggest, read-only);
    // ✎ lets the office type it, letters included (spawn_agreement_set_no, switch agreement_manual_no). Filled in by fillSuggest().
    const noLine = `<div data-agr-noline="1" style="flex-basis:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px dashed #bfdbfe">
        <span style="color:var(--mu,#6b7280)">🔢 Kasabutan No.:</span>
        <span data-agr-sugg="1">${v.agreement_no ? `<b style="color:#15803d">${esc(v.agreement_no)}</b>` : suggHtml(kind + ':' + v.id)}</span>
        <button type="button" data-agr-no="1" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">✎ ${v.agreement_no ? 'Edit number' : 'Set number'}</button>
      </div>`;
    // ✍ Signed for Spawn by … (position) — typed by the office; shown only once the columns exist in the database.
    let signed = '';
    if (repCols) {
      const hasRep = !!(v.agreement_rep_name || v.agreement_rep_position);
      const repTxt = hasRep
        ? `<b>${esc(v.agreement_rep_name || '—')}</b>${v.agreement_rep_position ? ' · ' + esc(v.agreement_rep_position) : ''}`
        : '<span style="color:#b45309">not filled in yet</span>';
      signed = `<div data-agr-signed="1" style="flex-basis:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px dashed #bfdbfe">
        <span style="color:var(--mu,#6b7280)">✍ Signed for Spawn by:</span><span>${repTxt}</span>
        <button type="button" data-agr-sign="1" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">✎ ${hasRep ? 'Edit' : 'Fill in'}</button>
      </div>`;
    }
    return `<div class="agr-row" data-agr-kind="${kind}" data-agr-id="${v.id}" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;margin-bottom:6px;font-size:12px">
      <span style="font-weight:700;color:#1e3a8a">📄 Agreement</span>
      <span style="color:var(--mu,#6b7280)">${name}</span>
      <span style="flex:1;min-width:200px">${head}</span>
      ${v.agreement_path ? `<button type="button" data-agr-view="1" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">👁 View</button>` : ''}
      <button type="button" data-agr-up="1" style="${btn}background:#1d4ed8;border:none;color:#fff">⬆ ${v.agreement_path ? 'Replace' : 'Upload'}</button>
      <span data-agr-msg="1" style="font-size:11px;color:var(--mu,#6b7280)"></span>
      ${noLine}
      ${signed}
    </div>`;
  }

  // ── Kasabutan number: suggestion + manual set (gateway v104: spawn_agreement_suggest / spawn_agreement_set_no) ──
  const sugg = {};   // key kind:id → last suggestion answer {code, suggested, reason, manual_on} (or {error})
  function suggHtml(key){
    const j = sugg[key];
    const none = '<span style="color:#b45309">not given yet</span> ';
    if (!j) return none + '<span style="color:var(--mu,#6b7280)">· checking the next number…</span>';
    if (j.error) return none + `<span style="color:#b91c1c">· ${esc(j.error)}</span>`;
    return j.suggested
      ? none + `<span style="color:var(--mu,#6b7280)">· next would be</span> <b>${esc(j.suggested)}</b>`
      : none + `<span style="color:var(--mu,#6b7280)">· ${esc(j.reason || 'no suggestion')}</span>`;
  }
  async function rpc(fn, body){
    const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (j && j.error && /rpc not allowed/i.test(j.error)) throw new Error('needs gateway v104');
    if (j && j.error && /Could not find the function|function .* does not exist/i.test(j.error + ' ' + (j.message || ''))) throw new Error('needs migration agreement_manual_no_20261203');
    if (!r.ok) throw new Error((j && (j.error || j.message)) || ('rpc ' + r.status));
    return j;
  }
  // After a box is drawn: ask the database what number each row without a number would get next. Rows with a number: nothing to ask.
  function fillSuggest(container){
    if (!container || !container.querySelectorAll) return;
    container.querySelectorAll('.agr-row').forEach(async rowEl => {
      const kind = rowEl.getAttribute('data-agr-kind'), id = rowEl.getAttribute('data-agr-id');
      const v = rows[kind + ':' + id]; if (!v || v.agreement_no) return;
      const span = rowEl.querySelector('[data-agr-sugg]'); if (!span) return;
      const key = kind + ':' + id;
      try { sugg[key] = await rpc('spawn_agreement_suggest', { p_kind: kind, p_id: Number(id) }); }
      catch (e) { sugg[key] = { error: e.message || String(e) }; }
      if (span.isConnected) span.innerHTML = suggHtml(key);
    });
  }
  function noForm(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    const line = rowEl.querySelector('[data-agr-noline]'); if (!line) return;
    const s = sugg[kind + ':' + id] || {};
    const inp = 'padding:4px 6px;border:1px solid #bfdbfe;border-radius:6px;font-size:12px;font-family:inherit;';
    const btn = 'padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;';
    const hint = kind === 'sub' ? 'S-DIP-015' : 'DIP-015';
    line.innerHTML = `<span style="color:var(--mu,#6b7280)">🔢 Kasabutan No.:</span>
      <input data-agr-no-input="1" placeholder="${hint}" maxlength="14" value="${esc(v.agreement_no || s.suggested || '')}" style="${inp}width:130px;text-transform:uppercase;font-weight:700">
      <span style="color:var(--mu,#6b7280);font-size:11px">letters = town (DIP · DAP · ROX · POL · SIND${kind === 'sub' ? ', with S-' : ''})${s.suggested ? ' · next free: ' + esc(s.suggested) : ''}</span>
      <button type="button" data-agr-no-save="1" style="${btn}background:#1d4ed8;border:none;color:#fff">Save</button>
      <button type="button" data-agr-no-cancel="1" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">Cancel</button>`;
    const first = line.querySelector('[data-agr-no-input]'); if (first) { first.focus(); first.select && first.select(); }
  }
  async function noSave(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    const inpEl = rowEl.querySelector('[data-agr-no-input]');
    const typed = (inpEl && inpEl.value || '').trim().toUpperCase();
    if (!typed) { msg(rowEl, 'Type the number first, e.g. DIP-015', '#b45309'); return; }
    if (!/^(S-)?[A-Z]{2,5}-\d{1,6}$/.test(typed)) { msg(rowEl, 'Format: LETTERS-NUMBER, e.g. ' + (kind === 'sub' ? 'S-DIP-015' : 'DIP-015'), '#b45309'); return; }
    if (v.agreement_no && v.agreement_no !== typed && !confirm('Change the Kasabutan number ' + v.agreement_no + ' → ' + typed + '?\nThe old number is logged and the counter moves forward.')) return;
    msg(rowEl, 'Saving…');
    try {
      const j = await rpc('spawn_agreement_set_no', { p_kind: kind, p_id: Number(v.id), p_no: typed, p_by: 'office' });
      if (j && j.error) throw new Error(/agreement_manual_no is off/.test(j.error) ? 'switch agreement_manual_no is off — ask Claude chat to turn it on' : j.error);
      v.agreement_no = j.agreement_no || typed;
      rowEl.outerHTML = rowHtml(kind, v);          // the new number shows at once; nothing else on the row changes
    } catch (e) { msg(rowEl, e.message || String(e), '#b91c1c'); }
  }
  function noCancel(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    rowEl.outerHTML = rowHtml(kind, v);
  }

  // ✎ Fill in / Edit → two inputs in place of the ✍ line; Save PATCHes the two columns (admin gateway: vendos / subscribers PATCH).
  function signForm(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    const line = rowEl.querySelector('[data-agr-signed]'); if (!line) return;
    const inp = 'padding:4px 6px;border:1px solid #bfdbfe;border-radius:6px;font-size:12px;font-family:inherit;';
    const btn = 'padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;';
    line.innerHTML = `<span style="color:var(--mu,#6b7280)">✍ Signed for Spawn by:</span>
      <input data-agr-rep-name="1" placeholder="Name of the representative" maxlength="80" value="${esc(v.agreement_rep_name || '')}" style="${inp}min-width:180px">
      <input data-agr-rep-pos="1" placeholder="Position (Collector / Lineman / Office)" maxlength="60" value="${esc(v.agreement_rep_position || '')}" style="${inp}min-width:200px">
      <button type="button" data-agr-sign-save="1" style="${btn}background:#1d4ed8;border:none;color:#fff">Save</button>
      <button type="button" data-agr-sign-cancel="1" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">Cancel</button>`;
    const first = line.querySelector('[data-agr-rep-name]'); if (first) first.focus();
  }
  async function signSave(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    const K = KINDS[kind];
    const nameEl = rowEl.querySelector('[data-agr-rep-name]'), posEl = rowEl.querySelector('[data-agr-rep-pos]');
    const rep = (nameEl && nameEl.value || '').trim(), pos = (posEl && posEl.value || '').trim();
    if (!rep && !pos) { msg(rowEl, 'Type the name (and position) first', '#b45309'); return; }
    msg(rowEl, 'Saving…');
    try {
      const r = await fetch(`${SB}/rest/v1/${K.table}?id=eq.${Number(v.id)}`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ agreement_rep_name: rep || null, agreement_rep_position: pos || null }) });
      if (!r.ok) throw new Error(r.status === 400 ? 'needs migration agreement_signer_20261203' : 'save ' + r.status);
      v.agreement_rep_name = rep || null; v.agreement_rep_position = pos || null;
      rowEl.outerHTML = rowHtml(kind, v);        // redraw this row only — the photo, number and the other rows stay
    } catch (e) { msg(rowEl, e.message || String(e), '#b91c1c'); }
  }
  function signCancel(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    rowEl.outerHTML = rowHtml(kind, v);
  }
  function msg(rowEl, text, color){
    const m = rowEl && rowEl.querySelector('[data-agr-msg]');
    if (m) { m.textContent = text; m.style.color = color || 'var(--mu,#6b7280)'; }
  }

  async function view(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v || !v.agreement_path) return;
    msg(rowEl, 'Opening…');
    // Open the window first (inside the click) so pop-up blockers allow it; fill it when the link arrives.
    const w = window.open('', '_blank');
    try {
      const r = await fetch(SB + '/functions/v1/spawn-gw-admin', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-gw-token': window.__ADMIN_GW_TOKEN || '' },
        body: JSON.stringify({ kind: 'agreement_view', path: v.agreement_path }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(/unknown kind/i.test(j.error || '') ? 'View needs gateway v103' : (j.error || 'could not open (' + r.status + ')'));
      if (w) { w.location.href = j.url; msg(rowEl, 'Link works for 5 minutes'); }
      else {   // pop-up blocked: never navigate the dashboard away — offer the link instead
        const m = rowEl.querySelector('[data-agr-msg]');
        if (m) { m.style.color = '#b45309'; m.innerHTML = 'Pop-up blocked — <a href="' + esc(j.url) + '" target="_blank" rel="noopener" style="color:#1d4ed8;font-weight:700">open the photo</a> (5 min)'; }
      }
    } catch (e) {
      if (w) w.close();
      msg(rowEl, e.message || String(e), '#b91c1c');
    }
  }

  function shrink(file){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const s = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        const tryQ = q => c.toBlob(b => { if (!b) return reject(new Error('could not read the photo')); if (b.size > 3.5 * 1048576 && q > 0.5) return tryQ(q - 0.15); resolve(b); }, 'image/jpeg', q);
        tryQ(0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a photo the browser can read')); };
      img.src = url;
    });
  }

  function upload(rowEl, kind, id){
    const v = rows[kind + ':' + id]; if (!v) return;
    const K = KINDS[kind];
    const nm = kind === 'vendo' ? (v.sheet_name || v.tg_name) : v.name;
    if (v.agreement_path && !confirm('Replace the agreement photo of ' + nm + '?\nThe old photo stays in storage; the number ' + (v.agreement_no || '') + ' stays the same.')) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      msg(rowEl, 'Uploading…');
      try {
        const blob = await shrink(f);
        const ts = Date.now();
        const path = `${K.prefix}_${v.id}/${new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })}_${ts}.jpg`;
        const up = await fetch(`${SB}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { ...H, 'Content-Type': 'image/jpeg' }, body: blob });
        if (!up.ok) {
          const t = await up.text().catch(() => '');
          throw new Error(/bucket not allowed/i.test(t) ? 'Upload needs gateway v103' : 'upload ' + up.status);
        }
        const r = await fetch(`${SB}/rest/v1/${K.table}?id=eq.${v.id}`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ agreement_path: path, agreement_at: new Date(ts).toISOString(), agreement_by: 'office' }) });
        if (!r.ok) throw new Error('save ' + r.status);
        // re-read this one row → shows the number the database just gave (works in the vendo page, the vendo card and the subscriber page)
        const fresh = await (kind === 'vendo' ? findVendoById(v.id) : findSub(v.id));
        if (!rowEl.isConnected) return;
        const parent = rowEl.parentElement;
        if (Array.isArray(fresh) && fresh[0]) { rowEl.outerHTML = rowHtml(kind, fresh[0]); fillSuggest(parent); }
        else msg(rowEl, 'Saved ✓ (reload to see it)', '#15803d');
      } catch (e) { msg(rowEl, e.message || String(e), '#b91c1c'); }
    };
    inp.click();
  }

  document.addEventListener('click', e => {
    const t = e.target && e.target.closest && e.target.closest('[data-agr-view],[data-agr-up],[data-agr-sign],[data-agr-sign-save],[data-agr-sign-cancel],[data-agr-no],[data-agr-no-save],[data-agr-no-cancel]');
    if (!t) return;
    const rowEl = t.closest('.agr-row'); if (!rowEl) return;
    const kind = rowEl.getAttribute('data-agr-kind'), id = rowEl.getAttribute('data-agr-id');
    if (t.hasAttribute('data-agr-view')) view(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-up')) upload(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-sign')) signForm(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-sign-save')) signSave(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-sign-cancel')) signCancel(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-no')) noForm(rowEl, kind, id);
    else if (t.hasAttribute('data-agr-no-save')) noSave(rowEl, kind, id);
    else noCancel(rowEl, kind, id);
  });
  // Enter in a ✍ or 🔢 input = Save
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const t = e.target && e.target.closest && e.target.closest('[data-agr-rep-name],[data-agr-rep-pos],[data-agr-no-input]'); if (!t) return;
    const rowEl = t.closest('.agr-row'); if (!rowEl) return;
    e.preventDefault();
    const kind = rowEl.getAttribute('data-agr-kind'), id = rowEl.getAttribute('data-agr-id');
    if (t.hasAttribute('data-agr-no-input')) noSave(rowEl, kind, id); else signSave(rowEl, kind, id);
  });

  // ── Vendo page ──
  const vbox = () => document.getElementById('agr-box');
  let vendoName = '', vseq = 0;
  async function renderVendo(name){
    const el = vbox(); if (!el) return;
    const my = ++vseq;
    if (!(await switchOn())) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    el.innerHTML = '<div style="font-size:11px;color:var(--mu)">📄 Agreement: checking…</div>';
    try {
      const list = await findVendos(name);
      if (my !== vseq) return;   // another vendo was opened meanwhile
      el.innerHTML = (Array.isArray(list) && list.length) ? list.map(v => rowHtml('vendo', v)).join('')
        : `<div style="font-size:11px;color:var(--mu)">📄 Agreement: no vendo record named “${esc(name)}” (link it first).</div>`;
      fillSuggest(el);
    } catch (e) {
      if (my !== vseq) return;
      el.innerHTML = `<div style="font-size:11px;color:#b91c1c">📄 Agreement: ${esc(e.message || e)}</div>`;
    }
  }
  const origV = window.openVendoDetail;
  if (typeof origV === 'function') {
    window.openVendoDetail = function(vendo, area){
      vendoName = vendo;
      const el = vbox(); if (el) { el.style.display = 'none'; el.innerHTML = ''; }
      const p = origV.apply(this, arguments);
      renderVendo(vendo).catch(() => {});
      return p;
    };
  } else {
    console.warn('[agreements] openVendoDetail not found — vendo box disabled');
  }
  window.spawnAgreementRefresh = () => vendoName && renderVendo(vendoName);

  // ── Subscriber page (window.subDetail draws #sd-page; the Info tab holds the photo card .sd-ph-up) ──
  let subId = null, sseq = 0;
  async function renderSub(box, id){
    if (!box) return;
    const my = ++sseq;
    box.innerHTML = '<div style="font-size:11px;color:#6b7280;padding:4px 0">📄 Agreement: checking…</div>';
    try {
      const list = await findSub(id);
      if (my !== sseq || !box.isConnected) return;
      box.innerHTML = (Array.isArray(list) && list[0]) ? rowHtml('sub', list[0])
        : '<div style="font-size:11px;color:#6b7280">📄 Agreement: subscriber not found.</div>';
      fillSuggest(box);
    } catch (e) {
      if (my !== sseq || !box.isConnected) return;
      box.innerHTML = `<div style="font-size:11px;color:#b91c1c">📄 Agreement: ${esc(e.message || e)}</div>`;
    }
  }
  async function placeSubBox(){
    if (subId == null) return;
    const pg = document.getElementById('sd-page'); if (!pg) return;
    const photoBtn = pg.querySelector('.sd-ph-up'); if (!photoBtn) return;          // Info tab (not the edit form) is drawn
    const card = photoBtn.closest('.sd-card'); if (!card || pg.querySelector('#agr-sub-box')) return;
    if (!(await switchOn())) return;
    if (!card.isConnected || pg.querySelector('#agr-sub-box')) return;             // redrawn while we checked the switch
    const box = document.createElement('div'); box.id = 'agr-sub-box'; box.className = 'sd-card'; box.style.padding = '8px 10px';
    card.insertAdjacentElement('afterend', box);
    renderSub(box, subId);
  }
  // ── Vendo card pop-up (htShowVendoProfile in dash.1.harvest.js, loaded lazily — so no wrapping; we watch the DOM).
  //    Its Info tab draws the "📷 Vendo Photo" block (#vp-photo-file) first; the agreement box goes right under it.
  let vpSeq = 0;
  async function placeVpBox(){
    const body = document.getElementById('vp-body'); if (!body) return;
    const fileInp = body.querySelector('#vp-photo-file'); if (!fileInp) return;           // Info tab is drawn
    const vendo = window._vpVendo; if (!vendo || !vendo.id) return;
    const have = body.querySelector('#agr-vp-box');
    if (have && have.getAttribute('data-agr-vendo') === String(vendo.id)) return;        // already there for this vendo
    if (have) have.remove();
    if (!(await switchOn())) return;
    if (!fileInp.isConnected || body.querySelector('#agr-vp-box')) return;              // redrawn while we checked the switch
    // the photo block = the child of #vp-body that contains the file input
    let block = fileInp; while (block.parentElement && block.parentElement !== body) block = block.parentElement;
    const box = document.createElement('div'); box.id = 'agr-vp-box'; box.setAttribute('data-agr-vendo', String(vendo.id)); box.style.marginBottom = '14px';
    block.insertAdjacentElement('afterend', box);
    const my = ++vpSeq;
    box.innerHTML = '<div style="font-size:11px;color:#6b7280;padding:4px 0">📄 Agreement: checking…</div>';
    try {
      const list = await findVendoById(vendo.id);
      if (my !== vpSeq || !box.isConnected) return;
      box.innerHTML = (Array.isArray(list) && list[0]) ? rowHtml('vendo', list[0])
        : '<div style="font-size:11px;color:#6b7280">📄 Agreement: vendo not found.</div>';
      fillSuggest(box);
    } catch (e) {
      if (my !== vpSeq || !box.isConnected) return;
      box.innerHTML = `<div style="font-size:11px;color:#b91c1c">📄 Agreement: ${esc(e.message || e)}</div>`;
    }
  }

  const origS = window.subDetail;
  if (typeof origS === 'function') {
    window.subDetail = function(id){ subId = id; return origS.apply(this, arguments); };
  } else {
    console.warn('[agreements] subDetail not found — subscriber box disabled');
  }
  // The subscriber Info tab and the vendo card are redrawn on every tab click / edit; put the boxes back whenever their anchors appear.
  const mo = new MutationObserver(() => { placeSubBox().catch(() => {}); placeVpBox().catch(() => {}); });
  mo.observe(document.body, { childList: true, subtree: true });
})();
