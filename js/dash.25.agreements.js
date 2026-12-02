/* ── Vendos → vendo page: 📄 Signed agreement box (2026-12-02) ──────────────────────────────────────────────────────
   Shows the vendo's Kasabutan No. (DIP-014…), when / who / GPS, a 👁 View button (5-minute link from spawn-gw-admin v103,
   kind "agreement_view") and ⬆ Upload for an agreement the office has on paper. Photos live in the PRIVATE bucket
   vendo-agreements (they show a government ID) — never a public URL, nothing cached in the browser.
   Switch spawn_settings.hq_agreements (read through v_hq_switches_v1), default off → the box stays hidden.
   Test link while off: add ?agr=1 to the dashboard URL.
   The number is given by the database when the first photo is saved (agreement_numbers_20261202, switch agreement_numbering).
   Hooks openVendoDetail (dash.4.map.js) without changing it. ── */
(function(){
  const SB = window.__SPAWN_SB || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', 'x-spawn-gw': '1' };
  const BUCKET = 'vendo-agreements';
  let swOn = null, swAt = 0, seq = 0;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = ts => { try { return new Date(ts).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };
  const box = () => document.getElementById('agr-box');

  async function switchOn(){
    if (/[?&]agr=1\b/.test(location.search)) return true;
    if (swOn !== null && Date.now() - swAt < 5 * 60 * 1000) return swOn;
    try {
      const r = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=eq.hq_agreements', { headers: H });
      const j = r.ok ? await r.json() : [];
      swOn = !!(Array.isArray(j) && j[0] && String(j[0].value).trim().toLowerCase() === 'on');
    } catch (_) { swOn = false; }
    swAt = Date.now();
    return swOn;
  }

  const COLS = 'id,sheet_name,tg_name,area,status,agreement_no,agreement_path,agreement_at,agreement_by,agreement_lat,agreement_lng';
  async function findVendos(name){
    const q = '"' + String(name).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    const url = SB + '/rest/v1/vendos?or=' + encodeURIComponent('(tg_name.eq.' + q + ',sheet_name.eq.' + q + ')') +
                '&status=neq.merged&select=' + COLS + '&order=id.asc&limit=5';
    const r = await fetch(url, { headers: H });
    if (!r.ok) throw new Error(r.status === 400 ? 'agreement columns not in the database yet (migration vendo_agreements_20261202)' : 'read ' + r.status);
    return r.json();
  }

  function rowHtml(v){
    const gps = (v.agreement_lat != null && v.agreement_lng != null)
      ? ` · <a href="https://maps.google.com/?q=${v.agreement_lat},${v.agreement_lng}" target="_blank" rel="noopener" style="color:#0369a1">📍 where signed</a>` : '';
    const who = v.agreement_by ? ' · 👤 ' + esc(v.agreement_by) : '';
    const name = esc(v.sheet_name || v.tg_name || ('vendo ' + v.id)) + (v.status && v.status !== 'active' ? ` <span style="color:#b91c1c">(${esc(v.status)})</span>` : '');
    const head = v.agreement_path
      ? `<b style="color:#15803d">✅ ${v.agreement_no ? esc(v.agreement_no) : 'On file · number not given yet'}</b> <span style="color:var(--mu)">${esc(fmtDate(v.agreement_at))}${who}${gps}</span>`
      : `<b style="color:#b91c1c">⚠️ No agreement photo yet</b>`;
    const btn = 'padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;';
    return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;margin-bottom:6px;font-size:12px">
      <span style="font-weight:700;color:#1e3a8a">📄 Agreement</span>
      <span style="color:var(--mu)">${name}</span>
      <span style="flex:1;min-width:200px">${head}</span>
      ${v.agreement_path ? `<button data-agr-view="${v.id}" style="${btn}background:#fff;border:1px solid #bfdbfe;color:#1d4ed8">👁 View</button>` : ''}
      <button data-agr-up="${v.id}" style="${btn}background:#1d4ed8;border:none;color:#fff">⬆ ${v.agreement_path ? 'Replace' : 'Upload'}</button>
      <span data-agr-msg="${v.id}" style="font-size:11px;color:var(--mu)"></span>
    </div>`;
  }

  let rows = [];
  async function render(name){
    const el = box(); if (!el) return;
    const my = ++seq;
    if (!(await switchOn())) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    el.innerHTML = '<div style="font-size:11px;color:var(--mu)">📄 Agreement: checking…</div>';
    try {
      const list = await findVendos(name);
      if (my !== seq) return;   // another vendo was opened meanwhile
      rows = Array.isArray(list) ? list : [];
      el.innerHTML = rows.length ? rows.map(rowHtml).join('')
        : `<div style="font-size:11px;color:var(--mu)">📄 Agreement: no vendo record named “${esc(name)}” (link it first).</div>`;
    } catch (e) {
      if (my !== seq) return;
      el.innerHTML = `<div style="font-size:11px;color:#b91c1c">📄 Agreement: ${esc(e.message || e)}</div>`;
    }
  }

  function msg(id, text, color){
    const m = document.querySelector(`[data-agr-msg="${id}"]`);
    if (m) { m.textContent = text; m.style.color = color || 'var(--mu)'; }
  }

  async function view(id){
    const v = rows.find(x => String(x.id) === String(id)); if (!v || !v.agreement_path) return;
    msg(id, 'Opening…');
    // Open the window first (inside the click) so pop-up blockers allow it; fill it when the link arrives.
    const w = window.open('', '_blank');
    try {
      const r = await fetch(SB + '/functions/v1/spawn-gw-admin', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-gw-token': window.__ADMIN_GW_TOKEN || '' },
        body: JSON.stringify({ kind: 'agreement_view', path: v.agreement_path }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(/unknown kind/i.test(j.error || '') ? 'View needs gateway v103' : (j.error || 'could not open (' + r.status + ')'));
      if (w) w.location.href = j.url; else location.assign(j.url);
      msg(id, 'Link works for 5 minutes');
    } catch (e) {
      if (w) w.close();
      msg(id, e.message || String(e), '#b91c1c');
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

  function upload(id){
    const v = rows.find(x => String(x.id) === String(id)); if (!v) return;
    if (v.agreement_path && !confirm('Replace the agreement photo of ' + (v.sheet_name || v.tg_name) + '?\nThe old photo stays in storage; the number ' + (v.agreement_no || '') + ' stays the same.')) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      msg(id, 'Uploading…');
      try {
        const blob = await shrink(f);
        const ts = Date.now();
        const path = `vendo_${v.id}/${new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })}_${ts}.jpg`;
        const up = await fetch(`${SB}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { ...H, 'Content-Type': 'image/jpeg' }, body: blob });
        if (!up.ok) {
          const t = await up.text().catch(() => '');
          throw new Error(/bucket not allowed/i.test(t) ? 'Upload needs gateway v103' : 'upload ' + up.status);
        }
        const r = await fetch(`${SB}/rest/v1/vendos?id=eq.${v.id}`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ agreement_path: path, agreement_at: new Date(ts).toISOString(), agreement_by: 'office' }) });
        if (!r.ok) throw new Error('save ' + r.status);
        await render(currentName);   // re-read → shows the number the database just gave
      } catch (e) { msg(id, e.message || String(e), '#b91c1c'); }
    };
    inp.click();
  }

  document.addEventListener('click', e => {
    const t = e.target && e.target.closest && e.target.closest('[data-agr-view],[data-agr-up]');
    if (!t || !box() || !box().contains(t)) return;
    if (t.hasAttribute('data-agr-view')) view(t.getAttribute('data-agr-view'));
    else upload(t.getAttribute('data-agr-up'));
  });

  let currentName = '';
  const orig = window.openVendoDetail;
  if (typeof orig === 'function') {
    window.openVendoDetail = function(vendo, area){
      currentName = vendo;
      const el = box(); if (el) { el.style.display = 'none'; el.innerHTML = ''; }
      const p = orig.apply(this, arguments);
      render(vendo).catch(() => {});
      return p;
    };
  } else {
    console.warn('[agreements] openVendoDetail not found — box disabled');
  }
  window.spawnAgreementRefresh = () => currentName && render(currentName);
})();
