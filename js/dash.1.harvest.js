
/* ══ HARVEST PANEL v8 — Harvest Table + Live Feed + Reconciliation ══ */
const DASH_VERSION = '2026-06-15-v1';
(function(){
  const saved = localStorage.getItem('dash_version');
  if(saved !== DASH_VERSION){
    Object.keys(localStorage).filter(k=>k.startsWith('spawn_')).forEach(k=>localStorage.removeItem(k));
    localStorage.setItem('dash_version', DASH_VERSION);
    if(saved) location.reload(true);
  }
})();

// Aliases — var to avoid redeclaration errors
// _SB moved to js/dash.5.fmt.js
// _KEY moved to js/dash.5.fmt.js

// ── Time-aware reconciliation helpers ──────────────────────────────
// Transactions store date (date) + time (text like "02:08:32 PM"), Manila local.
// Harvest submission (harvested_at) is UTC. We compare both as Manila-local ms.
function _rcParseAmpm(timeStr){
  // "02:08:32 PM" -> {h,m,s} in 24h; returns null if unparseable
  if(!timeStr) return null;
  var m=/^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\s*$/i.exec(timeStr);
  if(!m) return null;
  var h=parseInt(m[1],10), min=parseInt(m[2],10), s=m[3]?parseInt(m[3],10):0;
  var ap=(m[4]||'').toUpperCase();
  if(ap==='PM' && h<12) h+=12;
  if(ap==='AM' && h===12) h=0;
  return {h:h,m:min,s:s};
}
// Local (Manila) ms for a transaction row's date+time, treated as wall-clock.
function _rcTxnLocalMs(dateStr, timeStr){
  if(!dateStr) return null;
  var t=_rcParseAmpm(timeStr);
  var d=/^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if(!d) return null;
  // Use Date.UTC so it's a stable wall-clock number (no local-TZ drift on the viewer's machine)
  return Date.UTC(+d[1], +d[2]-1, +d[3], t?t.h:23, t?t.m:59, t?t.s:59);
}
// Submission cutoff as Manila wall-clock ms. harvested_at is UTC ISO; +8h -> Manila.
function _rcSubmitLocalMs(harvestedAt, harvestDate){
  if(harvestedAt){
    var utc=new Date(harvestedAt).getTime();
    if(!isNaN(utc)) return utc + 8*3600*1000; // shift to Manila wall-clock, comparable to _rcTxnLocalMs
  }
  // fallback: end of harvest_date
  var d=/^(\d{4})-(\d{2})-(\d{2})/.exec(harvestDate||'');
  if(d) return Date.UTC(+d[1], +d[2]-1, +d[3], 23,59,59);
  return null;
}
// _HDR moved to js/dash.5.fmt.js
// anon key — used ONLY for the realtime websocket (read-only live feed; cannot write data)
// _ANON moved to js/dash.5.fmt.js

// _php moved to js/dash.5.fmt.js (loads first) so this file can be deferred.
const _fmt = ts => ts ? new Date(ts).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}) : '—';
const _fmtT = ts => ts ? new Date(ts).toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit',hour12:true}) : '—';

let hvNewActiveTab = 'htable';

function hvNewTab(id, btn){
  document.querySelectorAll('#panel-harvest .hv-hvtab').forEach(b=>b.classList.remove('on'));
  ['htable','overdue','livefeed','recon','expected','receipt','settings','perf','progress','names','ledger','vbook','gps','keys','spawnkeys','harveststats'].forEach(t=>{
    const el = document.getElementById('hvt-'+t);
    if(el) el.style.display = t===id ? 'block' : 'none';
  });
  // destroy leaflet map when leaving progress tab
  const pmap = document.getElementById('progress-map');
  if(id !== 'progress'){
    if(typeof _progressMap !== 'undefined' && _progressMap){ _progressMap.remove(); _progressMap = null; }
    if(pmap) pmap.innerHTML = '';
  }
  btn.classList.add('on');
  hvNewActiveTab = id;
  // close any open Keys modals when leaving the keys sub-tab
  if(id!=='keys'){ ['kl-detail-modal','kl-return-modal','kl-lineman-modal','kc-remit-modal','ki-pw-modal','vi-give-modal','kt-modal'].forEach(m=>{ const e=document.getElementById(m); if(e) e.remove(); }); }
  if(id==='htable'){ htLoad(); }
  if(id==='overdue'){ if(typeof ovdLoad==='function') ovdLoad(); }
  if(id==='livefeed'){ lfConnect(); lfLoadToday(); lfSetMode('today'); }
  if(id==='recon'){ rcInitDates(); rcSetMode('recent'); setTimeout(rcRun, 50); }
  if(id==='receipt'){ rcptInit(); }
  if(id==='settings'){ csLoad(); daLoad(); oaLoad(); }
  if(id==='names'){ if(!_nmRows.length) nmLoad(); else nmRender(); }
  if(id==='progress'){ loadProgress(); }
  if(id==='ledger'){ elLoad(); }
  if(id==='gps'){ gpsTraceLoad(); }
  if(id==='keys'){ klLoad(); }
  if(id==='harveststats'){ hstLoad(); }
  if(id!=='progress'&&id!=='ledger'){ if(_progressMap){ _progressMap.remove(); _progressMap=null; } }
  if(id!=='gps'){ if(typeof _gpsMap!=='undefined'&&_gpsMap){ _gpsMap.remove(); _gpsMap=null; } }
}



async function vpTgSearch(q) {
  const el = document.getElementById('vp-tg-results');
  if (!el) return;
  q = (q || '').trim();
  if (!q) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = '<div style="padding:8px 10px;color:var(--mu);font-size:12px;">Searching…</div>';
  try {
    const r = await fetch(
      `${_SB}/rest/v1/vendos?tg_name=ilike.*${encodeURIComponent(q)}*&select=tg_name,sheet_name,area&limit=20&order=tg_name.asc`,
      {headers: _HDR}
    );
    const rows = await r.json();
    if (!rows.length) { el.innerHTML = '<div style="padding:8px 10px;color:var(--mu);font-size:12px;">No matches</div>'; return; }
    el.innerHTML = rows.map(v =>
      `<div onclick="vpTgSelect('${(v.tg_name||'').replace(/'/g,"\'")}')"
        style="padding:7px 10px;cursor:pointer;border-bottom:1px solid #f3f4f6;font-size:12px;"
        onmouseover="this.style.background='#f0f7ff'" onmouseout="this.style.background=''">
        <div style="font-weight:600">${v.tg_name}</div>
        <div style="font-size:10px;color:var(--mu)">${v.sheet_name||''} · ${v.area||''}</div>
      </div>`
    ).join('');
  } catch(e) {
    el.innerHTML = '<div style="padding:8px 10px;color:#dc2626;font-size:12px;">Search failed</div>';
  }
}
function vpTgSelect(tgName) {
  const inp = document.getElementById('vp-f-tg_name');
  const el = document.getElementById('vp-tg-results');
  if (inp) inp.value = tgName;
  if (el) el.style.display = 'none';
}
/* 2026-11-26: always opens on Info (startTab is ignored on purpose — the owner wants Info first), loads the vendo
   by id when one is given, and the harvests by vendo id, so two vendos with the same name never mix. */
async function htShowVendoProfile(name, area, startTab, vendoId) {
  let modal = document.getElementById('vp-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'vp-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = '<div id="vp-inner" style="background:#fff;border-radius:12px;width:100%;max-width:860px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 40px rgba(0,0,0,.18);position:relative;">'
      +'<div style="padding:14px 18px;background:linear-gradient(135deg,#1565c0,#1976d2);display:flex;justify-content:space-between;align-items:center;flex-shrink:0;">'
      +'<div><div id="vp-title" style="font-size:16px;font-weight:700;color:#fff;"></div><div id="vp-sub" style="font-size:11px;color:rgba(255,255,255,.75);margin-top:2px;"></div></div>'
      +'<div style="display:flex;gap:8px;align-items:center;">'
      +'<button id="vp-edit-btn" onclick="vpToggleEdit()" style="height:30px;padding:0 12px;font-size:12px;border:1px solid rgba(255,255,255,.4);border-radius:6px;background:rgba(255,255,255,.15);cursor:pointer;color:#fff;">Edit</button>'
      +'<button onclick="document.getElementById(\'vp-modal\').style.display=\'none\'" style="background:none;border:none;font-size:20px;cursor:pointer;color:rgba(255,255,255,.8);line-height:1;">&#x2715;</button>'
      +'</div></div>'
      +'<div id="vp-tabs" style="display:flex;border-bottom:1px solid #e5e7eb;flex-shrink:0;background:#f8faff;">'
      +'<button class="vp-tab" onclick="vpTab(\'info\',this)" style="padding:8px 18px;font-size:12px;border:none;background:none;cursor:pointer;border-bottom:2px solid #1565c0;color:#1565c0;font-weight:600;">Info</button>'
      +'<button class="vp-tab" id="vp-tab-links" onclick="vpTab(\'links\',this)" style="padding:8px 18px;font-size:12px;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;color:#6b7280;">🔑 Links &amp; keys</button>'
      +'<button class="vp-tab" onclick="vpTab(\'ledger\',this)" style="padding:8px 18px;font-size:12px;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;color:#6b7280;">Ledger</button>'
      +'<button class="vp-tab" onclick="vpTab(\'recon\',this)" style="padding:8px 18px;font-size:12px;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;color:#6b7280;">Reconciliation</button>'
      +'<button class="vp-tab" onclick="vpTab(\'names\',this)" id="vp-tab-names" style="padding:8px 18px;font-size:12px;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;color:#6b7280;">🔗 Names</button>'
      +'</div>'
      +'<div id="vp-body" style="overflow-y:auto;flex:1;padding:16px;"></div>'
      +'</div>';
    modal.addEventListener('click', e => { if(e.target===modal) modal.style.display='none'; });
    document.body.appendChild(modal);
  }
  modal.style.display='flex';
  window._vpName=name; window._vpArea=area; window._vpEditMode=false; window._vpVendo=null; window._vpHarvests=null; window._vpGpsOpen=false; window._vpGpsFile=null; window._vpTabNow='info';
  window._vpBook=null; window._vpX=null; window._vpEditing=null;   // never show the previous vendo's ledger / links
  const _myOpen = window._vpOpenSeq = (window._vpOpenSeq||0)+1;
  document.getElementById('vp-title').textContent=name||'—';
  document.getElementById('vp-sub').textContent=area||'';
  document.getElementById('vp-edit-btn').textContent='Edit';
  document.getElementById('vp-body').innerHTML='<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">Loading...</div>';
  document.querySelectorAll('.vp-tab').forEach((t,i)=>{t.style.borderBottomColor=i===0?'#1565c0':'transparent';t.style.color=i===0?'#1565c0':'#6b7280';t.style.fontWeight=i===0?'600':'';});
  try {
    const VSEL='id,sheet_name,owner_name,tg_name,area,vlan,address,contact_number,lat,lng,last_harvest_date,date_installed,installer,status,admin_notes,harvest_interval_days,photo_url,no_tg,server_name';
    const vr = vendoId ? await sb('vendos','id=eq.'+vendoId+'&select='+VSEL,1)
                       : await sb('vendos','sheet_name=eq.'+encodeURIComponent(name)+'&select='+VSEL,1);
    const v0 = Array.isArray(vr) ? vr[0] : null;
    const hr = v0 && v0.id ? await sb('harvests','vendo_id=eq.'+v0.id+'&select=id,harvest_date,harvest_window_start,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,customer_share,collector,source&order=harvest_date.desc',500)
                           : await sb('harvests','sheet_name=eq.'+encodeURIComponent(name)+'&select=id,harvest_date,harvest_window_start,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,customer_share,collector,source&order=harvest_date.desc',500);
    if (_myOpen !== window._vpOpenSeq) return;   // another card was opened meanwhile
    if (v0) { document.getElementById('vp-title').textContent=v0.sheet_name||v0.tg_name||name||'—'; document.getElementById('vp-sub').textContent=v0.area||area||''; window._vpName=v0.sheet_name||name; }
    window._vpVendo=vr[0]||null; window._vpHarvests=hr||[]; window._vpBook=null; window._vpX=null; window._vpEditing=null;
    vpLoadBook(); vpLoadExtras();
    vpRenderInfo();
    // always Info first (owner's choice, 2026-11-26)
  } catch(e){document.getElementById('vp-body').innerHTML='<div style="padding:20px;text-align:center;color:#dc2626;">Error: '+e.message+'</div>';}
}
function vpCancelPullout(){const ov=document.getElementById('vp-po-ov');if(ov)ov.remove();}
function vpTab(tab,btn){
  window._vpTabNow=tab;
  document.querySelectorAll('.vp-tab').forEach(t=>{t.style.borderBottomColor='transparent';t.style.color='#6b7280';t.style.fontWeight='';});
  btn.style.borderBottomColor='#1565c0';btn.style.color='#1565c0';btn.style.fontWeight='600';
  if(tab==='info')vpRenderInfo();else if(tab==='links')vpRenderLinksTab();else if(tab==='ledger')vpRenderLedger();else if(tab==='names')vpRenderNames();else vpRenderRecon();
}
// 2026-11-26: Links, keys & group live in their own tab (owner's ask) — Info stays short
function vpRenderLinksTab(){ const b=document.getElementById('vp-body'); if(!b)return; b.innerHTML='<div id="vp-links"></div>'; vpLinksRender(); }
function vpLinksBadge(){ const t=document.getElementById('vp-tab-links'); const X=window._vpX; if(!t)return;
  const n=X&&!X.loading?(X.same||[]).filter(m=>m.decision!=='different').length:0;
  t.innerHTML='🔑 Links &amp; keys'+(n?' <span style="background:#f59e0b;color:#fff;border-radius:999px;padding:0 6px;font-size:10px;font-weight:800;" title="same name seen on another vendo">⚠ '+n+'</span>':''); }
function vpSelTab(tab){ document.querySelectorAll('.vp-tab').forEach(t=>{const on=(t.getAttribute('onclick')||'').indexOf("'"+tab+"'")>=0; t.style.borderBottomColor=on?'#1565c0':'transparent'; t.style.color=on?'#1565c0':'#6b7280'; t.style.fontWeight=on?'600':'';}); window._vpTabNow=tab; }
function vpToggleEdit(){vpSelTab('info');window._vpEditMode=!window._vpEditMode;document.getElementById('vp-edit-btn').textContent=window._vpEditMode?'Cancel':'Edit';vpRenderInfo();}
function _vf(label,value,key,edit){
  if(edit&&key)return '<div style="margin-bottom:10px;"><div style="font-size:11px;color:#374151;font-weight:500;margin-bottom:3px;">'+label+'</div><input id="vp-f-'+key+'" value="'+(value||'').replace(/"/g,'&quot;').replace(/'/g,'&#39;')+'" style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;"></div>';
  return '<div style="margin-bottom:6px;display:flex;gap:8px;padding:5px 8px;border-radius:5px;background:#fff;border:0.5px solid #e5e7eb;"><div style="font-size:11px;color:#6b7280;width:110px;flex-shrink:0;padding-top:1px;font-weight:500;">'+label+'</div><div style="font-size:13px;color:#1e293b;flex:1;font-weight:500;">'+(value||'<span style="color:#d1d5db;">&#8212;</span>')+'</div></div>';
}
function _vfe(label,value,key,type,ph){
  const val=(value==null?'':String(value)).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  if(type==='textarea') return '<div style="margin-bottom:10px;"><div style="font-size:11px;color:#374151;font-weight:500;margin-bottom:3px;">'+label+'</div><textarea id="vp-f-'+key+'" rows="2" placeholder="'+(ph||'')+'" style="width:100%;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;box-sizing:border-box;font-family:inherit;resize:vertical;">'+val+'</textarea></div>';
  return '<div style="margin-bottom:10px;"><div style="font-size:11px;color:#374151;font-weight:500;margin-bottom:3px;">'+label+'</div><input id="vp-f-'+key+'" type="'+(type||'text')+'" value="'+val+'" placeholder="'+(ph||'')+'"'+(type==='number'?' inputmode="numeric"':'')+' style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;box-sizing:border-box;"></div>';
}
function vpRenderInfo(){
  const v=window._vpVendo,h=window._vpHarvests||[],edit=window._vpEditMode;
  const days=v&&v.last_harvest_date?Math.floor((Date.now()-new Date(v.last_harvest_date))/86400000):null;
  const dc=days===null?'#6b7280':days>46?'#dc2626':days>30?'#d97706':'#15803d';
  const noTg = !!(v && v.no_tg);
  const tgB=noTg?'<span style="background:#ede9fe;color:#5b21b6;padding:1px 6px;border-radius:4px;font-size:10px;margin-left:6px;">⚡ SpawnFi — no Telegram</span>':v&&v.tg_name?'<span style="background:#dcfce7;color:#15803d;padding:1px 6px;border-radius:4px;font-size:10px;margin-left:6px;">matched</span>':'<span style="background:#fef9c3;color:#b45309;padding:1px 6px;border-radius:4px;font-size:10px;margin-left:6px;">unmatched</span>';
  const gpsL=v&&v.lat&&v.lng?'&nbsp;<a href="https://www.google.com/maps?q='+v.lat+','+v.lng+'" target="_blank" style="color:#1565c0;font-size:11px;">Maps &#x2197;</a>':'';
  // Profile photo block
  const photoUrl = v&&v.photo_url ? v.photo_url : '';
  const photoBlock = '<div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;padding:12px;background:#f8faff;border-radius:10px;border:1px solid #e5e7eb;">'
    + (photoUrl
        ? '<img id="vp-photo-img" src="'+photoUrl+'" style="width:72px;height:72px;border-radius:10px;object-fit:cover;flex-shrink:0;border:1px solid #e5e7eb;cursor:zoom-in;" onclick="vpPhotoZoom(\''+photoUrl+'\')">'
        : '<div id="vp-photo-img" style="width:72px;height:72px;border-radius:10px;background:#eef2ff;display:flex;align-items:center;justify-content:center;font-size:30px;flex-shrink:0;border:1px solid #e5e7eb;">🏪</div>')
    + '<div style="flex:1;">'
    + '<div style="font-size:11px;color:#6b7280;font-weight:600;margin-bottom:6px;">📷 Vendo Photo</div>'
    + '<input type="file" id="vp-photo-file" accept="image/*" style="display:none;" onchange="vpUploadPhoto(this)">'
    + '<button onclick="document.getElementById(\'vp-photo-file\').click()" style="height:30px;padding:0 14px;background:#1565c0;color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">'+(photoUrl?'Change Photo':'Upload Photo')+'</button>'
    + (photoUrl?'<button onclick="vpRemovePhoto()" style="height:30px;padding:0 12px;margin-left:6px;background:#fff;color:#dc2626;border:1px solid #fca5a5;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">Remove</button>':'')
    + '<span id="vp-photo-msg" style="margin-left:8px;font-size:11px;"></span>'
    + '</div></div>';
  let h1=photoBlock+'<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 24px;background:#f8faff;border-radius:8px;padding:14px;">';
  h1+='<div><div style="font-size:10px;font-weight:600;color:#374151;margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em;">Identity</div>';
  h1+=edit?_vfe('Store / Vendo name',v&&v.sheet_name,'sheet_name','text','Name shown everywhere'):_vf('Store / Vendo name',v&&v.sheet_name,null,false);
  h1+=edit?_vf('Owner name',v&&v.owner_name,'owner_name',true):'<div style="margin-bottom:6px;display:flex;gap:8px;padding:5px 8px;border-radius:5px;background:#fff;border:0.5px solid #e5e7eb;"><div style="font-size:11px;color:#6b7280;width:110px;flex-shrink:0;padding-top:1px;font-weight:500;">Owner name</div><div style="font-size:13px;color:#1e293b;flex:1;font-weight:500;">'+(v&&v.owner_name||'<span style="color:#d1d5db;">&#8212;</span>')+'</div></div>';
  if(edit&&!noTg){
    h1+='<div style="margin-bottom:10px;"><div style="font-size:11px;color:#374151;font-weight:500;margin-bottom:3px;">TG name</div>'
      +'<div style="position:relative;">'
      +'<input id="vp-f-tg_name" value="'+(v&&v.tg_name||'').replace(/"/g,'&quot;').replace(/'/g,'&#39;')+'" placeholder="Search TG name..." oninput="vpTgSearch(this.value)" style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;box-sizing:border-box;">'
      +'<div id="vp-tg-results" style="display:none;position:absolute;top:34px;left:0;right:0;background:#fff;border:1px solid #1565c0;border-radius:6px;max-height:180px;overflow-y:auto;z-index:999;box-shadow:0 4px 12px rgba(0,0,0,.1);"></div>'
      +'</div></div>';
  } else {
    h1+='<div style="margin-bottom:8px;display:flex;gap:8px;"><div style="font-size:11px;color:#6b7280;width:110px;flex-shrink:0;">TG name</div><div style="font-size:13px;color:#1e293b;flex:1;">'+(noTg?'&#8212;':(v&&v.tg_name||'&#8212;'))+tgB+'</div></div>';
  }
  h1+=_vf('Area',v&&v.area,null,false)+(edit?_vfe('VLAN',v&&v.vlan,'vlan','number','e.g. 161')+_vfe('Server',v&&v.server_name,'server_name','text','router / server name'):_vf('VLAN',v&&v.vlan,null,false)+_vf('Server',v&&v.server_name,null,false))+_vf('Status',v&&v.status,null,false)+(edit?'<div style="font-size:10px;color:#6b7280;margin:-4px 0 8px;">Area &amp; harvest group: change them in the 🔑 Links &amp; keys tab.</div>':'');
  h1+='<div style="margin-top:12px;font-size:10px;font-weight:600;color:#7c3aed;margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em;padding:6px 10px;background:#f5f3ff;border-radius:6px;border-left:3px solid #7c3aed;">&#128205; Location &amp; Contact</div>';
  h1+=_vf('Address',v&&v.address,'address',edit)+(edit?_vfe('Contact',v&&v.contact_number,'contact_number','tel','09xx xxx xxxx'):_vf('Contact',v&&v.contact_number,null,false));
  h1+=edit?'':'<div style="margin-bottom:8px;display:flex;gap:8px;align-items:flex-start;"><div style="font-size:11px;color:#6b7280;width:110px;flex-shrink:0;padding-top:2px;">GPS</div><div style="font-size:13px;color:#1e293b;flex:1;">'+(v&&v.lat!=null?v.lat+', '+v.lng:'<span style="color:#b45309;">none yet</span>')+gpsL
    +(v&&v.id?' <button type="button" onclick="vpGpsTool()" style="margin-left:6px;height:24px;padding:0 10px;background:#eef2ff;color:#311A8E;border:1px solid #c7d2fe;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">📍 '+(v.lat!=null?'Check / fix GPS':'Add GPS from photo')+'</button>':'')
    +'</div></div><div id="vp-gps-tool"></div>';
  h1+='</div><div>';
  h1+='<div style="font-size:10px;font-weight:600;color:#15803d;margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em;padding:6px 10px;background:#f0fdf4;border-radius:6px;border-left:3px solid #15803d;">&#127806; Harvest</div>';
  h1+='<div style="margin-bottom:8px;display:flex;gap:8px;"><div style="font-size:11px;color:#6b7280;width:110px;flex-shrink:0;">Last harvest</div><div style="font-size:13px;color:#1e293b;flex:1;">'+(v&&v.last_harvest_date||'&#8212;')+(days!==null?' <span style="font-size:11px;color:'+dc+';">('+days+'d ago)</span>':'')+'</div></div>';
  h1+=edit?_vfe('Harvest every (days)',v&&v.harvest_interval_days,'harvest_interval_days','number','e.g. 30')+_vfe('Installed',v&&v.date_installed,'date_installed','date')+_vfe('Installer',v&&v.installer,'installer','text','who installed it')+_vfe('Notes',v&&v.admin_notes,'admin_notes','textarea','anything to remember')
      :_vf('Interval',v&&v.harvest_interval_days?v.harvest_interval_days+'d':null,null,false)+_vf('Installed',v&&v.date_installed,null,false)+_vf('Installer',v&&v.installer,null,false)+(v&&v.admin_notes?_vf('Notes',String(v.admin_notes).replace(/&/g,'&amp;').replace(/</g,'&lt;'),null,false):'');
  const L=vpLedgerRows();
  if(L.rows.length){const tn=L.net,ts=L.spawn;h1+='<div style="margin-top:12px;background:#f8faff;border-radius:8px;padding:12px;"><div style="font-size:10px;font-weight:600;color:#374151;margin-bottom:8px;">Lifetime ('+L.rows.length+' harvests'+(L.book?' · '+L.book+' from BASHANG only':'')+(L.loading?' · loading BASHANG…':'')+')</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><div><div style="font-size:17px;font-weight:700;color:#1565c0;">'+_php(tn)+'</div><div style="font-size:10px;color:#6b7280;">Total net'+(L.book?' (app harvests)':'')+'</div></div><div><div style="font-size:17px;font-weight:700;color:#15803d;">'+_php(ts)+'</div><div style="font-size:10px;color:#6b7280;">Spawn 75%'+(L.book?' (app + BASHANG)':'')+'</div></div></div></div>';}
  h1+='</div></div>';
  if(edit){h1+='<div style="margin-top:14px;padding-top:14px;border-top:1px solid #e5e7eb;display:flex;gap:8px;align-items:center;"><button id="vp-save-btn" onclick="vpSave()" style="height:34px;padding:0 18px;background:#1565c0;color:white;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;">Save</button><button onclick="vpToggleEdit()" style="height:34px;padding:0 14px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;cursor:pointer;background:white;color:#374151;">Cancel</button><div style="flex:1;"></div><button onclick="vpConfirmPullout()" style="height:34px;padding:0 14px;border:1px solid #dc2626;border-radius:6px;font-size:12px;cursor:pointer;background:white;color:#dc2626;font-weight:600;">&#x1F534; Pull out</button></div>';}
  else if(v&&v.status!=='pulled_out'){h1+='<div style="margin-top:12px;display:flex;justify-content:flex-end;"><button onclick="vpToggleEdit()" style="height:28px;padding:0 14px;border:1px solid #d1d5db;border-radius:6px;font-size:11px;cursor:pointer;background:white;color:#374151;">Edit info</button></div>';}
  document.getElementById('vp-body').innerHTML=h1;
  if(window._vpGpsOpen && !edit) vpGpsTool(window._vpGpsFile||null, true);
}
/* 2026-11-26: shared GPS reader (js/gps-reader.js) on the vendo card — reads the saved photo or a new one
   (EXIF → stamp OCR, two reads must agree), checks it against nearby vendos, saves with the admin password. */
function vpGpsTool(file, keepOpen){
  const host=document.getElementById('vp-gps-tool'); const v=window._vpVendo;
  if(!host||!v) return;
  if(host.innerHTML && !keepOpen && !file){ host.innerHTML=''; window._vpGpsOpen=false; return; }   // second tap closes it
  window._vpGpsOpen=true; window._vpGpsFile=null;
  if(!window.SpawnGps){ host.innerHTML='<div style="color:#dc2626;font-size:12px;padding:6px 0;">GPS reader did not load — refresh the page.</div>'; return; }
  SpawnGps.panel(host,{kind:'vendo', id:v.id, name:v.sheet_name, area:v.area, lat:v.lat, lng:v.lng, photoUrl:v.photo_url, file:file||null,
    onSaved:(g,out)=>{ v.lat=g.lat; v.lng=g.lng; if(out&&out.photoUrl) v.photo_url=out.photoUrl; window._vpGpsOpen=false; vpRenderInfo(); }});
}
/* ══ VENDO CARD: links, keys, area & group, same-name check (2026-11-26) ══
   Telegram link/unlink (spawn_link_apply / unlink_tg), SpawnFi line (spawn_card_spawnfi_set), address,
   area + harvest group (spawn_card_area_group_set), keys with holder colour + code (spawn_card_key_set,
   next code from the printed pool when none is typed), and a warning when another vendo has the same name
   (spawn_card_same_name → Different vendo / Merge request via spawn_card_name_decide).
   Every write asks for the admin password; the database checks it again. Inline — no pop-ups. */
const VP_KEYS=[['pungpung','🪙 Pungpung','coin key, collector copy'],['duplicate','🪙 Coins duplicate',''],['board','🔌 Board key','']];
const VP_AREAS=['DIPOLOG','DAPITAN','SINDANGAN','POLANCO','ROXAS','SINAMAN','MINAOG','MIX AREAS'];
async function vpRpc(fn, body){
  const r=await fetch(_SB+'/rest/v1/rpc/'+fn,{method:'POST',headers:_HDR,body:JSON.stringify(body||{})});
  let j=null; try{ j=await r.json(); }catch(_){}
  if(!r.ok) throw new Error((j&&(j.message||j.error))||('HTTP '+r.status));
  if(j&&j.ok===false) throw new Error(j.error||'refused');
  return j;
}
async function vpGet(q){
  const r=await fetch(_SB+'/rest/v1/'+q,{headers:_HDR}); const j=await r.json();
  if(!r.ok||!Array.isArray(j)) throw new Error((j&&j.message)||('HTTP '+r.status)); return j;
}
async function vpPw(what){
  const pw=await askAdminPw('Enter admin password to '+what+'.');
  if(pw===null) return null;
  if(pw!=='101510'){ if(typeof markAdminPwWrong==='function') markAdminPwWrong(); toast('Wrong password'); return null; }
  return pw;
}
async function vpLoadExtras(){
  const v=window._vpVendo; if(!v||!v.id) return;
  const id=v.id, X={loading:true};
  window._vpX=X;
  const safe=p=>p.catch(e=>({__err:String(e.message||e)}));
  const [same, keys, sfi, item, groups, palette, pool]=await Promise.all([
    safe(vpRpc('spawn_card_same_name',{p_vendo_id:id})),
    safe(vpGet('vendo_key_qr?vendo_id=eq.'+id+'&select=qr_code,key_type,holder_color,loan_status,borrowed_by,bound_at&order=bound_at.desc')),
    safe(vpGet('v_spawnfi_sales_v1?vendo_id=eq.'+id+'&link_status=eq.linked&select=router_name,vlan,site_name,d7_pesos,d30_pesos,last_sale')),
    safe(vpGet('harvest_group_items?vendo_id=eq.'+id+'&select=group_run_id&limit=5')),
    safe(vpGet('harvest_groups?select=id,group_id,group_label,area,collector,total_vendos&order=area.asc,group_id.asc')),
    safe(vpGet('install_color_palette?select=name,hex&order=sort.asc')),
    safe(vpRpc('spawn_next_fobs',{}))
  ]);
  if(!window._vpVendo||window._vpVendo.id!==id) return;   // another card opened meanwhile
  Object.assign(X,{loading:false, same:Array.isArray(same)?same:[], sameErr:same&&same.__err, keys:Array.isArray(keys)?keys:[],
    sfi:Array.isArray(sfi)?sfi:[], groupIds:Array.isArray(item)?item.map(x=>x.group_run_id):[], groups:Array.isArray(groups)?groups:[],
    palette:Array.isArray(palette)?palette:[], pool:(pool&&!pool.__err)?pool:{}});
  vpLinksBadge(); if(window._vpTabNow==='links') vpLinksRender();
}
function vpColorDot(name, X){
  if(!name) return '<span style="display:inline-block;width:12px;height:12px;border-radius:50%;border:1.5px dashed #cbd5e1;vertical-align:-2px;" title="no colour set"></span>';
  const p=(X&&X.palette||[]).find(c=>c.name===name); const hex=p?p.hex:name;
  return '<span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:'+klEsc(hex)+';border:1px solid #94a3b8;vertical-align:-2px;" title="'+klEsc(name)+'"></span>';
}
function vpLinksRender(){
  const host=document.getElementById('vp-links'); const v=window._vpVendo, X=window._vpX;
  if(!host||!v) return;
  if(!X||X.loading){ host.innerHTML='<div style="margin-top:12px;font-size:12px;color:#9ca3af;">Loading links, keys and group…</div>'; return; }
  const E=window._vpEditing||'';
  const btn=(t,on,kind)=>'<button type="button" onclick="'+on+'" style="height:26px;padding:0 10px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;'
    +(kind==='red'?'background:#fff;color:#b91c1c;border:1px solid #fca5a5;':kind==='solid'?'background:#311A8E;color:#fff;border:none;':'background:#eef2ff;color:#311A8E;border:1px solid #c7d2fe;')+'">'+t+'</button>';
  const row=(icon,label,val,acts,editor)=>'<div style="border:1px solid #e5e7eb;border-radius:10px;background:#fff;padding:8px 10px;margin-bottom:6px;">'
    +'<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><div style="width:120px;flex-shrink:0;font-size:11px;color:#6b7280;font-weight:700;">'+icon+' '+label+'</div>'
    +'<div style="flex:1;min-width:160px;font-size:13px;color:#1e293b;font-weight:600;">'+val+'</div><div style="display:flex;gap:5px;flex-wrap:wrap;">'+acts+'</div></div>'
    +(editor?'<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #e5e7eb;">'+editor+'</div>':'')+'</div>';
  const inp='height:32px;padding:0 9px;border:1.5px solid #d1d5db;border-radius:8px;font-size:13px;font-family:inherit;box-sizing:border-box;';
  let h='';

  // ── same-name warning ──
  const open=(X.same||[]).filter(m=>m.decision!=='different');
  if(open.length){
    h+='<div style="border:1.5px solid #fbbf24;background:#fffbeb;border-radius:10px;padding:9px 11px;margin-bottom:8px;">'
      +'<div style="font-size:12px;font-weight:800;color:#92400e;margin-bottom:6px;">⚠ Same name seen on '+open.length+' other vendo'+(open.length>1?'s':'')+' — the same vendo, or a different one?</div>'
      +open.map(m=>{
        const req=m.decision==='merge_requested';
        const facts=[m.area, m.vlan!=null?'VLAN '+m.vlan:'', m.vendo_code, m.tg_name?'TG '+m.tg_name:'no TG', m.harvests+' harvest'+(m.harvests==1?'':'s'), m.last_harvest?'last '+m.last_harvest:'', m.has_gps?'GPS':'no GPS', m.status!=='active'?m.status:''].filter(Boolean).map(klEsc).join(' · ');
        const ed=E==='merge:'+m.id;
        return '<div style="background:#fff;border:1px solid #fde68a;border-radius:8px;padding:7px 9px;margin-top:5px;">'
          +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><div style="flex:1;min-width:180px;"><b style="font-size:13px;color:#1e293b;cursor:pointer;text-decoration:underline;" onclick="htShowVendoProfile('+JSON.stringify(m.sheet_name||'').replace(/"/g,'&quot;')+','+JSON.stringify(m.area||'').replace(/"/g,'&quot;')+')">'+klEsc(m.sheet_name||m.owner_name||('#'+m.id))+'</b> <span style="font-size:10px;color:#9ca3af;">#'+m.id+' · match '+Math.round(m.score*100)+'%</span>'
          +'<div style="font-size:11px;color:#6b7280;margin-top:1px;">'+facts+'</div></div>'
          +(req?'<span style="font-size:11px;font-weight:800;color:#7c3aed;">🔀 Merge requested</span>':btn('Different vendo','vpNameDecide('+m.id+',\'different\')')+btn('🔀 Merge…','vpEdit(\'merge:'+m.id+'\')','solid'))+'</div>'
          +(ed?'<div style="margin-top:7px;font-size:12px;color:#374151;">Which record stays? The other one is merged into it (harvests, keys, links, GPS) — done carefully with a backup, not instantly.<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">'
              +btn('Keep this one ('+klEsc(v.sheet_name||'#'+v.id)+')','vpNameDecide('+m.id+',\'merge_requested\','+v.id+')','solid')+btn('Keep the other ('+klEsc(m.sheet_name||'#'+m.id)+')','vpNameDecide('+m.id+',\'merge_requested\','+m.id+')')+btn('Cancel','vpEdit(\'\')')+'</div></div>':'')
          +'</div>';
      }).join('')+'</div>';
  }

  h+='<div style="margin-top:12px;font-size:10px;font-weight:600;color:#311A8E;margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em;padding:6px 10px;background:#eef2ff;border-radius:6px;border-left:3px solid #311A8E;">🔗 Links, keys &amp; group</div>';

  // ── Telegram ──
  const noTgV = !!v.no_tg;
  h+=row('📶','Telegram', noTgV?'<span style="color:#5b21b6;">none — ⚡ SpawnFi vendo, sales come from its SpawnFi line</span>':v.tg_name?klEsc(v.tg_name)+' <span style="background:#dcfce7;color:#15803d;padding:1px 6px;border-radius:4px;font-size:10px;">linked</span>':'<span style="color:#b45309;">not linked</span>',
    btn(noTgV||!v.tg_name?'Link':'Change','vpEdit(\'tg\')')+(!noTgV&&v.tg_name?btn('Unlink','vpTgUnlink()','red'):''),
    E==='tg'?'<input id="vp-tg-q" placeholder="🔍 Type part of the Telegram name…" oninput="vpTgFind(this.value)" style="'+inp+'width:100%;"><div id="vp-tg-res" style="margin-top:6px;max-height:200px;overflow:auto;font-size:12px;color:#6b7280;">Type at least 2 letters.</div>':'');

  // ── SpawnFi ──
  const sfiVal=(X.sfi||[]).length?(X.sfi.map(l=>'⚡ '+klEsc(l.router_name)+' · VLAN '+klEsc(l.vlan)+' <span style="font-weight:500;color:#6b7280;font-size:11px;">'+klEsc((l.site_name||'').slice(0,60))+' · 7 d '+_php(l.d7_pesos)+'</span>').join('<br>')):'<span style="color:#9ca3af;font-weight:500;">no SpawnFi line</span>';
  h+=row('⚡','SpawnFi', sfiVal, btn((X.sfi||[]).length?'Change':'Link a line','vpEdit(\'sfi\')')+((X.sfi||[]).length?btn('Unlink','vpSfiSet(null,null)','red'):''),
    E==='sfi'?'<input id="vp-sfi-q" placeholder="🔍 VLAN, router or panel site name…" oninput="vpSfiFind(this.value)" style="'+inp+'width:100%;"><div id="vp-sfi-res" style="margin-top:6px;max-height:220px;overflow:auto;font-size:12px;color:#6b7280;">Loading lines…</div>':'');

  // ── Address ──
  h+=row('📍','Address', v.address?klEsc(v.address):'<span style="color:#9ca3af;font-weight:500;">no address</span>', btn('Edit','vpEdit(\'addr\')'),
    E==='addr'?'<div style="display:flex;gap:6px;"><input id="vp-addr-in" value="'+klEsc(v.address||'')+'" placeholder="Purok, barangay, town" style="'+inp+'flex:1;">'+btn('💾 Save','vpAddrSave()','solid')+btn('Cancel','vpEdit(\'\')')+'</div>':'');

  // ── Area & harvest group ──
  const gs=(X.groups||[]).filter(g=>(X.groupIds||[]).includes(g.id));
  const gTxt=gs.length?gs.map(g=>klEsc((g.group_id?g.group_id+' · ':'')+(g.group_label||''))+(g.collector?' <span style="font-weight:500;color:#6b7280;font-size:11px;">'+klEsc(g.collector)+'</span>':'')).join(', '):'<span style="color:#b45309;">not in any harvest group</span>';
  let agEd='';
  if(E==='ag'){
    const fam={'SINAMAN':'DIPOLOG','MINAOG':'DIPOLOG','MIX AREAS':'DIPOLOG'}, cur=String(v.area||'').toUpperCase(), ha=fam[cur]||cur;
    const byA={}; (X.groups||[]).forEach(g=>{ (byA[String(g.area||'—').toUpperCase()]=byA[String(g.area||'—').toUpperCase()]||[]).push(g); });
    const order=Object.keys(byA).sort((a,b)=>a===ha?-1:b===ha?1:a.localeCompare(b));
    agEd='<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><select id="vp-ag-area" style="'+inp+'">'+VP_AREAS.map(a=>'<option'+(a===cur?' selected':'')+'>'+a+'</option>').join('')+'</select>'
      +'<select id="vp-ag-grp" style="'+inp+'flex:1;min-width:220px;"><option value="">— keep the current group —</option>'+order.map(a=>'<optgroup label="'+klEsc(a)+(a===ha?' ★':'')+'">'+byA[a].map(g=>'<option value="'+g.id+'"'+((X.groupIds||[]).includes(g.id)?' selected':'')+'>'+klEsc((g.group_id?g.group_id+' · ':'')+(g.group_label||'')+(g.collector?' · '+g.collector:'')+' ('+(g.total_vendos||0)+')')+'</option>').join('')+'</optgroup>').join('')+'</select>'
      +btn('💾 Save','vpAgSave()','solid')+btn('Cancel','vpEdit(\'\')')+'</div><div style="font-size:11px;color:#9ca3af;margin-top:4px;">Changing the area is refused if this VLAN is already used by another vendo in that area.</div>';
  }
  h+=row('🧺','Area · group', klEsc(v.area||'—')+' · '+gTxt, btn('Change','vpEdit(\'ag\')'), agEd);

  // ── Keys ──
  const kv=VP_KEYS.map(([t,l])=>{
    const k=(X.keys||[]).find(x=>x.key_type===t);
    const st=k&&k.loan_status==='out'?' <span style="color:#b45309;font-size:10px;">out with '+klEsc(k.borrowed_by||'?')+'</span>':'';
    return '<div style="display:flex;align-items:center;gap:6px;margin:2px 0;"><span style="width:140px;font-size:12px;">'+l+'</span>'
      +(k?vpColorDot(k.holder_color,X)+' <span style="font-family:ui-monospace,monospace;font-size:12px;background:#311A8E;color:#fff;padding:1px 6px;border-radius:4px;">'+klEsc(k.qr_code)+'</span>'+(k.holder_color?' <span style="font-size:11px;color:#6b7280;font-weight:500;">'+klEsc(k.holder_color)+'</span>':'')+st
         :'<span style="color:#9ca3af;font-size:12px;font-weight:500;">none</span>')
      +'<span style="flex:1"></span>'+btn(k?'Edit':'➕ Create','vpEdit(\'key:'+t+'\')')+'</div>';
  }).join('');
  let kEd='';
  if(E.indexOf('key:')===0){
    const t=E.slice(4), lab=(VP_KEYS.find(x=>x[0]===t)||[])[1]||t, k=(X.keys||[]).find(x=>x.key_type===t), next=X.pool&&X.pool[t];
    kEd='<div style="font-size:12px;font-weight:800;color:#311A8E;margin-bottom:5px;">'+lab+(k?' — '+klEsc(k.qr_code):' — new')+'</div>'
      +'<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><input id="vp-key-code" placeholder="'+(k?'keep '+klEsc(k.qr_code)+' (or type a new fob code)':(next?'empty = next printed code '+klEsc(next.qr)+' ('+next.left+' left)':'type the fob code'))+'" style="'+inp+'width:250px;font-family:ui-monospace,monospace;text-transform:uppercase;">'
      +'<select id="vp-key-color" style="'+inp+'"><option value="">holder colour…</option>'+(X.palette||[]).map(c=>'<option value="'+klEsc(c.name)+'"'+(k&&k.holder_color===c.name?' selected':'')+'>'+klEsc(c.name)+'</option>').join('')+'</select>'
      +btn('💾 Save','vpKeySave(\''+t+'\')','solid')+btn('Cancel','vpEdit(\'\')')+'</div>';
  }
  h+=row('🔑','Keys', kv, '', kEd);
  host.innerHTML=h;
  if(E==='tg'){ const q=document.getElementById('vp-tg-q'); if(q) q.focus(); }
  if(E==='sfi'){ vpSfiFind(''); const q=document.getElementById('vp-sfi-q'); if(q) q.focus(); }
}
function vpEdit(what){ window._vpEditing = (window._vpEditing===what ? '' : what); vpLinksRender(); }
async function vpAfterSave(msg, patch){
  if(patch) Object.assign(window._vpVendo, patch);
  window._vpEditing=''; toast(msg);
  await vpLoadExtras(); if(window._vpTabNow==='links') vpLinksRender(); else vpRenderInfo();
}
/* Telegram */
let _vpTgT=null;
function vpTgFind(q){
  clearTimeout(_vpTgT); const box=document.getElementById('vp-tg-res'); if(!box) return;
  q=(q||'').trim(); if(q.length<2){ box.textContent='Type at least 2 letters.'; return; }
  _vpTgT=setTimeout(async()=>{
    try{
      const rows=await vpGet('summary_by_vendo?vendo=ilike.*'+encodeURIComponent(q.replace(/[*,()]/g,' '))+'*&select=vendo,area,sheet_name,last_date,sales&order=last_date.desc.nullslast&limit=25');
      const vs=await vpGet('vendos?tg_name=in.('+rows.map(r=>'"'+String(r.vendo).replace(/"/g,'')+'"').join(',')+')&select=id,tg_name,sheet_name').catch(()=>[]);
      const own={}; vs.forEach(x=>own[x.tg_name]=x);
      box.innerHTML=rows.length?rows.map(r=>{ const o=own[r.vendo], mine=o&&o.id===window._vpVendo.id;
        return '<div style="display:flex;gap:8px;align-items:center;padding:5px 2px;border-bottom:1px solid #f1f5f9;"><div style="flex:1;"><b style="color:#1e293b;">'+klEsc(r.vendo)+'</b> <span style="color:#9ca3af;">'+klEsc(r.area||'')+' · last sale '+klEsc(r.last_date||'—')+'</span>'
          +(o&&!mine?'<div style="color:#b91c1c;font-size:11px;">already linked to '+klEsc(o.sheet_name||'#'+o.id)+'</div>':'')+(mine?'<div style="color:#15803d;font-size:11px;">this vendo</div>':'')+'</div>'
          +(o?'':'<button type="button" onclick="vpTgLink('+JSON.stringify(r.vendo).replace(/"/g,'&quot;')+')" style="height:26px;padding:0 10px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;background:#311A8E;color:#fff;border:none;font-family:inherit;">Link</button>')+'</div>'; }).join('')
        :'No Telegram name matches.';
    }catch(e){ box.textContent='Search failed: '+e.message; }
  },300);
}
async function vpTgLink(tg){
  const v=window._vpVendo; const pw=await vpPw('link "'+tg+'" to this vendo'); if(!pw) return;
  try{ await vpRpc('spawn_link_apply',{p_vendo_id:v.id, p_tg:tg, p_pw:pw}); await vpAfterSave('✅ Telegram linked: '+tg, {tg_name:tg}); }
  catch(e){ toast('Not linked: '+e.message); }
}
async function vpTgUnlink(){
  const v=window._vpVendo; if(!v.tg_name) return;
  const pw=await vpPw('unlink "'+v.tg_name+'" from this vendo'); if(!pw) return;
  try{ await vpRpc('unlink_tg',{p_vendo_id:v.id, p_pwd:pw}); await vpAfterSave('Telegram unlinked', {tg_name:null}); }
  catch(e){ toast('Not unlinked: '+e.message); }
}
/* SpawnFi */
let _vpSfiAll=null;
async function vpSfiFind(q){
  const box=document.getElementById('vp-sfi-res'); if(!box) return;
  try{ if(!_vpSfiAll) _vpSfiAll=await vpGet('v_spawnfi_sales_v1?select=router_name,vlan,site_name,link_status,vendo_id,vendo_name,suggested_vendo_id,d7_pesos,last_sale&order=router_name.asc,vlan.asc'); }
  catch(e){ box.textContent='Could not load SpawnFi lines: '+e.message; return; }
  const me=window._vpVendo.id; q=String(q||'').trim().toLowerCase();
  let rows=_vpSfiAll.filter(r=>!q || String(r.vlan)===q || (r.router_name+' '+r.site_name+' '+(r.vendo_name||'')).toLowerCase().includes(q));
  rows.sort((a,b)=>(b.suggested_vendo_id===me)-(a.suggested_vendo_id===me) || (a.link_status==='linked')-(b.link_status==='linked'));
  box.innerHTML=rows.slice(0,40).map(r=>{ const mine=r.vendo_id===me, other=r.link_status==='linked'&&!mine;
    return '<div style="display:flex;gap:8px;align-items:center;padding:5px 2px;border-bottom:1px solid #f1f5f9;"><div style="flex:1;min-width:0;"><b style="color:#1e293b;">'+klEsc(r.router_name)+' · VLAN '+klEsc(r.vlan)+'</b>'
      +(r.suggested_vendo_id===me&&!mine?' <span style="background:#ede9fe;color:#5b21b6;padding:0 6px;border-radius:4px;font-size:10px;font-weight:800;">suggested</span>':'')
      +'<div style="color:#6b7280;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+klEsc(r.site_name||'')+' · 7 d '+_php(r.d7_pesos)+'</div>'
      +(other?'<div style="color:#b91c1c;font-size:11px;">linked to '+klEsc(r.vendo_name||'#'+r.vendo_id)+'</div>':'')+(mine?'<div style="color:#15803d;font-size:11px;">this vendo</div>':'')+'</div>'
      +(other||mine?'':'<button type="button" onclick="vpSfiSet('+JSON.stringify(r.router_name).replace(/"/g,'&quot;')+','+Number(r.vlan)+')" style="height:26px;padding:0 10px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer;background:#311A8E;color:#fff;border:none;font-family:inherit;">Link</button>')+'</div>'; }).join('')
    || 'No SpawnFi line matches.';
}
async function vpSfiSet(router, vlan){
  const v=window._vpVendo; const pw=await vpPw(vlan==null?'unlink the SpawnFi line':'link '+router+' VLAN '+vlan+' to this vendo'); if(!pw) return;
  try{ const r=await vpRpc('spawn_card_spawnfi_set',{p_vendo_id:v.id, p_router:router, p_vlan:vlan, p_pw:pw}); _vpSfiAll=null;
       await vpAfterSave(vlan==null?'SpawnFi line unlinked':'✅ SpawnFi linked'+(r.sales_relinked!=null?' · '+r.sales_relinked+' sales now counted for this vendo':'')); }
  catch(e){ toast('Not saved: '+e.message); }
}
/* Address */
async function vpAddrSave(){
  const v=window._vpVendo, el=document.getElementById('vp-addr-in'); if(!el) return;
  const a=el.value.trim()||null; const pw=await vpPw('change the address'); if(!pw) return;
  try{
    const r=await fetch(_SB+'/rest/v1/vendos?id=eq.'+v.id,{method:'PATCH',headers:{..._HDR,Prefer:'return=minimal'},body:JSON.stringify({address:a})});
    if(!r.ok) throw new Error('HTTP '+r.status);
    await fetch(_SB+'/rest/v1/harvest_group_items?vendo_id=eq.'+v.id,{method:'PATCH',headers:{..._HDR,Prefer:'return=minimal'},body:JSON.stringify({address:a})}).catch(()=>{});
    await vpAfterSave('✅ Address saved', {address:a});
  }catch(e){ toast('Not saved: '+e.message); }
}
/* Area + group */
async function vpAgSave(){
  const v=window._vpVendo, area=(document.getElementById('vp-ag-area')||{}).value, g=(document.getElementById('vp-ag-grp')||{}).value;
  const pw=await vpPw('change the area / harvest group'); if(!pw) return;
  try{ await vpRpc('spawn_card_area_group_set',{p_vendo_id:v.id, p_area:area||null, p_group_run_id:g?Number(g):null, p_pw:pw});
       await vpAfterSave('✅ Area / group saved', {area:area||v.area}); }
  catch(e){ toast('Not saved: '+e.message); }
}
/* Keys */
async function vpKeySave(t){
  const v=window._vpVendo, code=((document.getElementById('vp-key-code')||{}).value||'').trim().toUpperCase(), color=(document.getElementById('vp-key-color')||{}).value||null;
  const pw=await vpPw('save the '+t+' key'); if(!pw) return;
  try{ const r=await vpRpc('spawn_card_key_set',{p_vendo_id:v.id, p_key_type:t, p_qr:code||null, p_color:color, p_pw:pw});
       await vpAfterSave('✅ Key saved: '+(r.qr||'')+(r.color?' · '+r.color:'')); }
  catch(e){ toast('Not saved: '+e.message); }
}
/* Same name */
async function vpNameDecide(other, decision, keep){
  const v=window._vpVendo; const pw=await vpPw(decision==='different'?'mark these as different vendos':'request a merge'); if(!pw) return;
  try{ await vpRpc('spawn_card_name_decide',{p_vendo_id:v.id, p_other_id:other, p_decision:decision, p_keep:keep||null, p_note:null, p_pw:pw});
       await vpAfterSave(decision==='different'?'Marked as a different vendo — no more warning for this pair':'🔀 Merge requested — it will be merged carefully with a backup'); }
  catch(e){ toast('Not saved: '+e.message); }
}

/* 2026-11-26: the card's Ledger combines the app harvests and the BASHANG book (office_harvest_records)
   through spawn_vendo_harvest_history_v1 — one row per harvest: a harvest in both shows once as the
   app's record; one only in BASHANG shows as (book) with its date and Spawn 75% (the book has no coins). */
async function vpLoadBook(){
  const v=window._vpVendo; if(!v||!v.id) return;
  const vid=v.id;
  try{
    const r=await fetch(_SB+'/rest/v1/rpc/spawn_vendo_harvest_history_v1',{method:'POST',headers:_HDR,body:JSON.stringify({p_vendo_id:vid})});
    const rows=await r.json();
    if(!r.ok||!Array.isArray(rows)) throw new Error((rows&&rows.message)||('HTTP '+r.status));
    if(!window._vpVendo||window._vpVendo.id!==vid) return;   // another card opened meanwhile
    window._vpBook=rows;
  }catch(e){ if(window._vpVendo&&window._vpVendo.id===vid) window._vpBook={error:String(e.message||e)}; }
  if(!window._vpVendo||window._vpVendo.id!==vid) return;
  const t=window._vpTabNow||'info';
  if(t==='ledger') vpRenderLedger(); else if(t==='info' && !window._vpEditMode) vpRenderInfo();
}
function vpLedgerRows(){
  const h=window._vpHarvests||[], B=window._vpBook;
  const byId={}; h.forEach(r=>byId[r.id]=r);
  if(!Array.isArray(B)){
    // BASHANG not loaded (yet / failed): app rows only
    const rows=h.map(r=>({d:r.harvest_date, app:r}));
    return {rows, net:h.reduce((s,r)=>s+Number(r.net_collectible||0),0), spawn:h.reduce((s,r)=>s+Number(r.spawn_share||0),0), book:0, loading:B===null, error:B&&B.error};
  }
  const used={}, rows=[];
  B.forEach(x=>{
    if(x.app_id!=null){
      const a=byId[x.app_id]; used[x.app_id]=1;
      rows.push({d:x.d||x.app_date, app:a||{harvest_date:x.app_date, spawn_share:x.app_amount, collector:x.app_collector}, bookAmt:x.book_id!=null?Number(x.book_amount):null, gap:x.src==='both'?Number(x.amount_gap||0):0});
    } else if(x.book_id!=null){
      rows.push({d:x.book_date||x.d, book:{amount:Number(x.book_amount||0), collector:x.book_collector}});
    }
  });
  h.forEach(r=>{ if(!used[r.id]) rows.push({d:r.harvest_date, app:r}); });   // safety: an app harvest the function did not list
  rows.sort((a,b)=>String(b.d||'').localeCompare(String(a.d||'')));
  let net=0, spawn=0, book=0;
  rows.forEach(r=>{ if(r.app){ net+=Number(r.app.net_collectible||0); spawn+=Number(r.app.spawn_share||0); } else { spawn+=r.book.amount; book++; } });
  return {rows, net, spawn, book, loading:false};
}
function vpRenderLedger(){
  const L=vpLedgerRows();
  const body=document.getElementById('vp-body');
  if(!L.rows.length){ body.innerHTML='<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">'+(L.loading?'Loading harvests…':'No harvest records in the app or in BASHANG')+'</div>'; return; }
  const td='padding:6px 10px;border-bottom:1px solid #f3f4f6;', dash='<span style="color:#d1d5db;">&#8212;</span>';
  const th=(t,al,c)=>'<th style="padding:7px 10px;text-align:'+(al||'right')+';border-bottom:2px solid #e5e7eb;'+(c?'color:'+c+';':'')+'">'+t+'</th>';
  let tc=0, to=0;
  const trs=L.rows.map(r=>{
    if(r.app){
      const a=r.app, ex=a.source==='excel';
      tc+=Number(a.coins_total||0); to+=Number(a.customer_share||0);
      const mark = r.bookAmt!=null
        ? (Math.abs(r.gap)>20 ? ' <span title="app − BASHANG = '+_php(r.gap)+'" style="font-size:9.5px;color:#c2410c;font-weight:800;">≠ book '+_php(r.bookAmt)+'</span>' : ' <span title="also in BASHANG" style="font-size:9.5px;color:#047857;font-weight:800;">✓ book</span>')
        : ' <span title="not in BASHANG" style="font-size:9.5px;color:#1d4ed8;font-weight:700;">app only</span>';
      return '<tr style="'+(ex?'background:#f9fafb;':'')+'"><td style="'+td+(ex?'color:#9ca3af;font-style:italic;':'')+'white-space:nowrap;">'+(r.d||'&#8212;')+(ex?' <span style="font-size:9px;color:#9ca3af">Excel</span>':'')+mark+'</td>'
        +'<td style="'+td+'text-align:right;">'+(a.coins_total!=null?_php(a.coins_total):dash)+'</td>'
        +'<td style="'+td+'text-align:right;color:#6b7280;">'+(a.coins_free!=null?_php(a.coins_free):dash)+'</td>'
        +'<td style="'+td+'text-align:right;color:#6b7280;">'+(a.coins_saloy!=null?_php(a.coins_saloy):dash)+'</td>'
        +'<td style="'+td+'text-align:right;color:#6b7280;">'+(a.coins_old!=null?_php(a.coins_old):dash)+'</td>'
        +'<td style="'+td+'text-align:right;font-weight:700;color:#1565c0;">'+(a.net_collectible!=null?_php(a.net_collectible):dash)+'</td>'
        +'<td style="'+td+'text-align:right;color:#15803d;">'+_php(a.spawn_share)+'</td>'
        +'<td style="'+td+'text-align:right;color:#7c3aed;">'+(a.customer_share!=null?_php(a.customer_share):dash)+'</td>'
        +'<td style="'+td+'">'+(a.collector||'&#8212;')+'</td></tr>';
    }
    const b=r.book;
    return '<tr style="background:#fffbeb;"><td style="'+td+'white-space:nowrap;">'+(r.d||'&#8212;')+' <span title="only in the BASHANG book — not entered in the app" style="font-size:9.5px;color:#b45309;font-weight:800;">(book)</span></td>'
      +'<td style="'+td+'text-align:right;">'+dash+'</td><td style="'+td+'text-align:right;">'+dash+'</td><td style="'+td+'text-align:right;">'+dash+'</td><td style="'+td+'text-align:right;">'+dash+'</td><td style="'+td+'text-align:right;">'+dash+'</td>'
      +'<td style="'+td+'text-align:right;color:#15803d;">'+_php(b.amount)+'</td><td style="'+td+'text-align:right;">'+dash+'</td>'
      +'<td style="'+td+'color:#6b7280;">'+(b.collector||'BASHANG')+'</td></tr>';
  }).join('');
  const nApp=L.rows.length-L.book;
  const note = L.error ? '<div style="font-size:11px;color:#b91c1c;margin-bottom:8px;">⚠ Could not load the BASHANG book ('+L.error+') — showing app harvests only.</div>'
    : L.loading ? '<div style="font-size:11px;color:#6b7280;margin-bottom:8px;">⏳ Loading the BASHANG book…</div>'
    : '<div style="font-size:11px;color:#6b7280;margin-bottom:8px;">📱 App + 📒 BASHANG, one row per harvest · '+nApp+' from the app'+(L.book?' · <b style="color:#b45309;">'+L.book+' only in BASHANG</b> (date + Spawn 75% only — the book has no coins)':'')+'</div>';
  body.innerHTML=note+'<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="background:#f8faff;">'
    +th('Date','left')+th('Total')+th('Free')+th('Saloy')+th('Old')+th('Net',null,'#1565c0')+th('Spawn 75%',null,'#15803d')+th('Owner 25%',null,'#7c3aed')+th('Collector','left')+'</tr></thead><tbody>'
    +trs
    +'<tr style="background:#f0fdf4;font-weight:700;border-top:2px solid #e5e7eb;"><td style="padding:8px 10px;">TOTAL ('+L.rows.length+')</td><td style="padding:8px 10px;text-align:right;">'+_php(tc)+'</td><td colspan="3"></td><td style="padding:8px 10px;text-align:right;color:#1565c0;">'+_php(L.net)+'</td><td style="padding:8px 10px;text-align:right;color:#15803d;">'+_php(L.spawn)+'</td><td style="padding:8px 10px;text-align:right;color:#7c3aed;">'+_php(to)+'</td><td style="padding:8px 10px;font-size:10px;color:#6b7280;font-weight:600;">'+(L.book?'Total/Net/Owner: app only':'')+'</td></tr></tbody></table>';
}
// 2026-12-23: same rule as the Reconciliation screen. It reads the saved result of each harvest (Telegram + Cloud + SpawnFi,
// counted from submit time to submit time) instead of adding Telegram sales by date, which showed false shorts.
function vpReconRow(x,lanes,sfiOn,trusted){
  const n=v=>Number(v||0), sfi=sfiOn&&lanes.length?n(x.spawnfi_income):0;
  const coins=n(x.coins_total), sales=n(x.tg_income)+n(x.cloud_income)+sfi;
  const r={x,coins,sales,sfi,gap:Math.round((sales-coins)*100)/100};
  r.flag = !(sales>0) ? 'nodata' : x.recon_flag==='paused' ? 'paused' : Math.abs(r.gap)<=20 ? 'ok' : r.gap<0 ? 'warn'
    : (sfi>0 && !lanes.every(l=>trusted.includes(String(l.router_name).toLowerCase()))) ? 'check' : 'alert';
  return r;
}
async function vpRenderRecon(){
  const v=window._vpVendo, seq=window._vpOpenSeq, body=document.getElementById('vp-body');
  const mine=()=>seq===window._vpOpenSeq && window._vpTabNow==='recon';
  if(!v||!v.id){body.innerHTML='<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">This vendo has no record yet, so there is nothing to compare.</div>';return;}
  body.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;font-size:13px;">Loading...</div>';
  try{
    const sfiOn=await _rcSfiSwitch();
    if(!_rcS.swAt) throw new Error('the SpawnFi setting could not be read, please try again');
    const [all,lanes]=await Promise.all([
      _rcSfiGet('harvests?vendo_id=eq.'+v.id+'&select=id,harvest_date,harvested_at,harvest_window_start,recon_window_start,coins_total,tg_income,cloud_income,spawnfi_income,recon_flag,status,is_test&order=harvest_date.desc,id.desc&limit=500'),
      sfiOn ? _rcSfiGet('v_spawnfi_sites_v2?link_status=eq.linked&vendo_id=eq.'+v.id+'&select=router_name,vlan,site_name') : []
    ]);
    if(!mine()) return;   // another card or tab was opened meanwhile
    const rows=all.filter(x=>!x.is_test && x.status!=='duplicate' && Number(x.coins_total)>0).map(x=>vpReconRow(x,lanes,sfiOn,_rcS.trusted));
    if(!rows.length){body.innerHTML='<div style="padding:30px;text-align:center;color:#6b7280;font-size:13px;">No harvest in the app yet</div>';return;}
    const L={ok:['✅ OK','#f0fdf4','#15803d'],alert:['🔴 Short','#fef2f2','#dc2626'],warn:['🟡 Surplus','#fefce8','#b45309'],
      check:['🔎 Checking count','#f5f3ff','#6d28d9'],paused:['⏸ Paused','#f8fafc','#475569'],nodata:['No sales data','#f8fafc','#6b7280']};
    const cmp=rows.filter(r=>r.flag==='ok'||r.flag==='warn'||r.flag==='alert'), sum=k=>cmp.reduce((s,r)=>s+r[k],0);
    const totC=sum('coins'), totS=sum('sales'), totG=totS-totC, tf=!cmp.length?'nodata':Math.abs(totG)<=20?'ok':totG>0?'alert':'warn';
    const card=(bg,c,val,label)=>'<div style="background:'+bg+';border-radius:8px;padding:12px;"><div style="font-size:18px;font-weight:700;color:'+c+';">'+val+'</div><div style="font-size:11px;color:#6b7280;margin-top:2px;">'+label+'</div></div>';
    const th=(t,a)=>'<th style="padding:7px 10px;text-align:'+(a||'left')+';border-bottom:2px solid #e5e7eb;">'+t+'</th>';
    const td=(t,s)=>'<td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;'+(s||'')+'">'+t+'</td>';
    const left=rows.length-cmp.length;
    let html='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:8px;">'
      +card('#f8faff','#1565c0',_php(totC),'Coins total')+card('#f0fdf4','#15803d',_php(totS),'Sales income')+card(L[tf][1],L[tf][2],cmp.length?_php(Math.abs(totG)):'—',L[tf][0])+'</div>'
      +'<div style="font-size:11px;color:#6b7280;margin-bottom:14px;">Totals count '+cmp.length+' of '+rows.length+' harvests.'+(left?' The other '+left+' cannot be compared yet.':'')
      +' Sales = Telegram'+(sfiOn&&lanes.length?' + SpawnFi':'')+', as last saved by the reconciliation.</div>'
      +'<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="background:#f8faff;">'+th('Harvest date')+th('Counted from')+th('Coins total','right')+th('Sales income','right')+th('Difference','right')+th('Status','center')+'</tr></thead><tbody>';
    rows.forEach(r=>{
      const l=L[r.flag], from=String(r.x.recon_window_start||r.x.harvest_window_start||'').slice(0,16).replace('T',' '), has=r.flag!=='nodata';
      html+='<tr style="background:'+l[1]+'">'+td(r.x.harvest_date)+td(from||'—','font-size:10px;color:#6b7280;')+td(_php(r.coins),'text-align:right;color:#1565c0;')
        +td(has?_php(r.sales):'—','text-align:right;color:#15803d;')+td(has?_php(Math.abs(r.gap)):'—','text-align:right;font-weight:600;color:'+l[2]+';')
        +td(l[0],'text-align:center;font-weight:600;white-space:nowrap;color:'+l[2]+';')+'</tr>';
    });
    body.innerHTML=html+'</tbody></table>';
  }catch(e){ if(mine()) body.innerHTML='<div style="padding:20px;text-align:center;color:#dc2626;">Could not load: '+_rcEsc(e.message)+'</div>'; }
}
async function vpRenderNames(){
  const v=window._vpVendo;
  const body=document.getElementById('vp-body');
  body.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;font-size:13px;">Loading...</div>';

  // Load ALL vendos with same sheet_name OR tg_name to find duplicates/splits
  const sheetName = v&&v.sheet_name;
  const tgName = v&&v.tg_name;
  const matchStatus = tgName
    ? '<span style="background:#dcfce7;color:#15803d;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">✅ Matched</span>'
    : '<span style="background:#fef9c3;color:#b45309;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">⚠ Unmatched</span>';

  // Search for other vendos with similar names to help matching
  let suggestions = [];
  if(!tgName && sheetName){
    // Find TG-only vendos whose tg_name contains the sheet_name words
    const words = sheetName.split(/\s+/).filter(w=>w.length>3);
    const q = words.slice(0,2).join(' ');
    try{
      const r=await fetch(`${_SB}/rest/v1/vendos?tg_name=ilike.*${encodeURIComponent(q)}*&sheet_name=is.null&status=eq.active&select=id,tg_name,area,vlan&limit=10`,
        {headers:{apikey:_KEY,Authorization:'Bearer '+_KEY}});
      suggestions=await r.json();
    }catch(e){}
  }

  // Most recent harvest record for window editing
  const harvests = window._vpHarvests||[];
  const lastHarvestData = harvests.length ? harvests[0] : null;

  let html = `
  <div style="margin-bottom:16px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
      <div style="font-size:14px;font-weight:700;color:#1e293b;">Name Matching Status</div>
      ${matchStatus}
    </div>

    <!-- Current names -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">
      <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:14px;">
        <div style="font-size:10px;font-weight:700;color:#0369a1;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">📋 Excel / Sheet Name</div>
        <div style="font-size:14px;font-weight:700;color:#0c4a6e;word-break:break-word;">${sheetName||'<span style="color:#9ca3af;font-style:italic;font-weight:400;">Not set</span>'}</div>
        ${sheetName?'<div style="font-size:10px;color:#0369a1;margin-top:4px;">Used in dashboard display</div>':'<div style="font-size:10px;color:#d97706;margin-top:4px;">⚠ Vendo will show as unmatched</div>'}
      </div>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px;">
        <div style="font-size:10px;font-weight:700;color:#15803d;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">📡 TG Name</div>
        <div style="font-size:13px;font-weight:600;color:#14532d;word-break:break-word;">${tgName||'<span style="color:#9ca3af;font-style:italic;font-weight:400;">Not linked</span>'}</div>
        ${tgName?'<div style="font-size:10px;color:#15803d;margin-top:4px;">Used for TG income matching</div>':'<div style="font-size:10px;color:#d97706;margin-top:4px;">⚠ No TG income can be fetched</div>'}
      </div>
    </div>

    <!-- Edit section -->
    <div style="background:#f8faff;border:1px solid #e0e7ff;border-radius:10px;padding:14px;margin-bottom:12px;">
      <div style="font-size:12px;font-weight:600;color:#374151;margin-bottom:10px;">Edit Names</div>
      <div style="margin-bottom:8px;">
        <label style="font-size:11px;color:#6b7280;font-weight:500;">Excel / Sheet Name</label>
        <input id="vn-sheet" value="${(sheetName||'').replace(/"/g,'&quot;')}" placeholder="Name from Excel file..."
          style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
      </div>
      <div style="margin-bottom:10px;">
        <label style="font-size:11px;color:#6b7280;font-weight:500;">TG Name (for income matching)</label>
        <div style="position:relative;margin-top:3px;">
          <input id="vn-tg" value="${(tgName||'').replace(/"/g,'&quot;')}" placeholder="Search TG name..." oninput="vpTgSearch2(this.value)"
            style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;box-sizing:border-box;">
          <div id="vn-tg-results" style="display:none;position:absolute;top:34px;left:0;right:0;background:#fff;border:1px solid #1565c0;border-radius:6px;max-height:160px;overflow-y:auto;z-index:999;box-shadow:0 4px 12px rgba(0,0,0,.1);"></div>
        </div>
      </div>
      <button onclick="vpSaveNames()" style="height:32px;padding:0 16px;background:#1565c0;color:white;border:none;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">💾 Save Names</button>
    </div>

    <!-- Harvest Window editor -->
    <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px;margin-bottom:12px;">
      <div style="font-size:12px;font-weight:600;color:#c2410c;margin-bottom:6px;">🗓 Harvest Window</div>
      <div style="font-size:11px;color:#92400e;margin-bottom:10px;">If this vendo has an earlier harvest in the app, reconciliation counts from when that harvest was submitted. Window start is used only when there is none.</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
        <div>
          <label style="font-size:11px;color:#6b7280;font-weight:500;">Window Start</label>
          <input type="date" id="vn-window-start" value="${(lastHarvestData&&lastHarvestData.harvest_window_start)||''}"
            style="width:100%;height:32px;padding:0 8px;border:1px solid #fed7aa;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
        </div>
        <div>
          <label style="font-size:11px;color:#6b7280;font-weight:500;">Harvest Date</label>
          <input type="date" id="vn-harvest-date" value="${(lastHarvestData&&lastHarvestData.harvest_date)||''}"
            style="width:100%;height:32px;padding:0 8px;border:1px solid #fed7aa;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
        </div>
      </div>
      ${lastHarvestData?`<div style="font-size:10px;color:#92400e;margin-bottom:8px;">Harvest ID: <b>${lastHarvestData.id||'—'}</b> · Collector: <b>${lastHarvestData.collector||'—'}</b></div>`:'<div style="font-size:10px;color:#9ca3af;margin-bottom:8px;">No harvest records found.</div>'}
      <button onclick="vpSaveHarvestWindow()" style="height:32px;padding:0 16px;background:#ea580c;color:white;border:none;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">🗓 Update Harvest Window</button>
    </div>`;

  // Suggestions for unmatched vendos
  if(suggestions.length){
    html += `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px;">
      <div style="font-size:12px;font-weight:600;color:#b45309;margin-bottom:8px;">💡 Possible TG matches — click to link immediately</div>`;
    suggestions.forEach(s=>{
      const safeTg = JSON.stringify(s.tg_name);
      html += `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;background:#fff;border-radius:6px;margin-bottom:6px;border:1px solid #fde68a;font-size:12px;">
        <div><div style="font-weight:500;color:#1e293b;">${s.tg_name}</div><div style="font-size:10px;color:#6b7280;">${s.area||''} · VLAN ${s.vlan||'—'}</div></div>
        <button onclick="vpQuickLink(${safeTg.replace(/"/g,'&quot;')})" style="height:28px;padding:0 14px;background:#15803d;color:#fff;border:none;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">✅ Link & Save</button>
      </div>`;
    });
    html += '</div>';
  }

  html += '</div>';
  body.innerHTML = html;
}

// Saves the Telegram name on the vendo, then on its harvests: reconciliation reads the name kept on each harvest,
// and that update also makes the database count them again.
async function vpSetTg(v,tg,onVendo){
  const u={tg_name:tg||null}; if(tg) u.tg_match_confirmed=true;
  const save=(path,b)=>fetch(_SB+'/rest/v1/'+path,{method:'PATCH',headers:{..._HDR,Prefer:'return=minimal'},body:JSON.stringify(b)});
  const r=await save('vendos?id=eq.'+v.id,u);
  if(!r.ok) throw new Error('TG name not saved (HTTP '+r.status+')');
  Object.assign(v,u); onVendo();
  if(!tg) return;
  const r2=await save('harvests?vendo_id=eq.'+v.id,{tg_name:tg});
  if(!r2.ok) throw new Error('old harvests still have the old TG name (HTTP '+r2.status+')');
}
async function vpQuickLink(tgName){
  const v=window._vpVendo; if(!v)return;
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  let saved='';
  try{ await vpSetTg(v,tgName,()=>{ saved='TG name saved. '; }); toast('✅ Linked! TG name saved.'); }
  catch(e){ toast(saved+'Not finished: '+e.message); }
  if(saved){ htAllRows=[]; if(window._vpVendo===v && window._vpTabNow==='names') vpRenderNames(); }
}

let _tgSearchResults = [];
async function vpTgSearch2(q){
  const el=document.getElementById('vn-tg-results');
  if(!el)return;
  q=(q||'').trim();
  if(!q){el.style.display='none';return;}
  el.style.display='';
  el.innerHTML='<div style="padding:8px 10px;color:var(--mu);font-size:12px;">Searching…</div>';
  try{
    const r=await fetch(`${_SB}/rest/v1/vendos?tg_name=ilike.*${encodeURIComponent(q)}*&select=tg_name,sheet_name,area&limit=20&order=tg_name.asc`,
      {headers:{apikey:_KEY,Authorization:'Bearer '+_KEY}});
    if(!r.ok) throw new Error('HTTP '+r.status);
    _tgSearchResults=await r.json();
    if(!_tgSearchResults.length){el.innerHTML='<div style="padding:8px 10px;color:var(--mu);font-size:12px;">No matches</div>';return;}
    el.innerHTML=_tgSearchResults.map((v,i)=>`<div onclick="vpTgPick(${i})"
      style="padding:7px 10px;cursor:pointer;border-bottom:1px solid #f3f4f6;font-size:12px;"
      onmouseover="this.style.background='#f0f7ff'" onmouseout="this.style.background=''">
      <div style="font-weight:600">${v.tg_name}</div>
      <div style="font-size:10px;color:var(--mu)">${v.sheet_name||''} · ${v.area||''}</div>
    </div>`).join('');
  }catch(e){el.innerHTML='<div style="padding:8px 10px;color:#dc2626;font-size:12px;">Error</div>';}
}
function vpTgPick(i){
  const v=_tgSearchResults[i];
  if(!v)return;
  const inp=document.getElementById('vn-tg');
  if(inp) inp.value=v.tg_name;
  const el=document.getElementById('vn-tg-results');
  if(el) el.style.display='none';
}

async function vpSaveNames(){
  const v=window._vpVendo; if(!v)return;
  const sheet=((document.getElementById('vn-sheet')||{}).value||'').trim();
  const tg=((document.getElementById('vn-tg')||{}).value||'').trim();
  const sheetNew=sheet!==(v.sheet_name||''), tgNew=tg!==(v.tg_name||'');
  if(!sheetNew&&!tgNew){toast('Nothing changed');return;}
  if(sheetNew&&!sheet){toast('Vendo name cannot be blank');return;}
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  let saved='';
  try{
    if(sheetNew){
      const j=await vpRpc('spawn_card_details_set',{p_vendo_id:v.id,p_patch:{sheet_name:sheet},p_pw:pw});
      Object.assign(v,(j&&j.vendo)||{sheet_name:sheet}); saved='Vendo name saved. ';
    }
    if(tgNew){
      await vpSetTg(v,tg,()=>{ saved+='TG name saved. '; });
    }
    toast('✅ Names saved!');
  }catch(e){toast(saved+'Not finished: '+e.message); console.error('vpSaveNames:',e);}
  if(window._vpVendo!==v) return;   // another card was opened meanwhile
  htAllRows=[];
  if(saved){ document.getElementById('vp-title').textContent=v.sheet_name||v.tg_name||'—'; window._vpName=v.sheet_name||window._vpName; if(window._vpTabNow==='names') vpRenderNames(); }
}

async function vpSaveHarvestWindow(){
  const v=window._vpVendo; if(!v)return;
  const harvests=window._vpHarvests||[];
  const lastH=harvests.length?harvests[0]:null;
  if(!lastH||!lastH.id){toast('No harvest record to update');return;}
  const ws=(document.getElementById('vn-window-start')||{}).value||'';
  const hd=(document.getElementById('vn-harvest-date')||{}).value||'';
  if(!ws&&!hd){toast('Enter at least one date to update');return;}
  const u={};
  if(ws&&ws!==lastH.harvest_window_start) u.harvest_window_start=ws;
  if(hd&&hd!==lastH.harvest_date) u.harvest_date=hd;
  if(!Object.keys(u).length){toast('Nothing changed');return;}
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  try{
    const r=await fetch(_SB+'/rest/v1/harvests?id=eq.'+lastH.id,{method:'PATCH',
      headers:{apikey:_KEY,Authorization:'Bearer '+_KEY,'Content-Type':'application/json',Prefer:'return=minimal'},
      body:JSON.stringify(u)});
    if(r.ok){
      // Also update vendos.last_harvest_date if harvest_date changed
      if(u.harvest_date){
        const r2=await fetch(_SB+'/rest/v1/vendos?id=eq.'+v.id,{method:'PATCH',
          headers:{apikey:_KEY,Authorization:'Bearer '+_KEY,'Content-Type':'application/json',Prefer:'return=minimal'},
          body:JSON.stringify({last_harvest_date:hd})});
        if(!r2.ok){Object.assign(lastH,u);toast('Harvest date saved, but the vendo still shows the old last harvest date (HTTP '+r2.status+')');return;}
        Object.assign(window._vpVendo,{last_harvest_date:hd});
      }
      // Update local cache
      Object.assign(lastH,u);
      toast('✅ Harvest window updated!');
      vpRenderNames();
    } else {
      const errText=await r.text();
      toast('Update failed: '+errText.slice(0,80));
    }
  }catch(e){toast('Error: '+e.message);}
}

function vpPhotoZoom(url){
  document.getElementById('vp-photo-zoom-overlay')?.remove();
  const ov=document.createElement('div');
  ov.id='vp-photo-zoom-overlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:11000;display:flex;align-items:center;justify-content:center;touch-action:none;overflow:hidden;';
  ov.innerHTML=`
    <button onclick="document.getElementById('vp-photo-zoom-overlay').remove()" style="position:absolute;top:16px;right:16px;background:rgba(255,255,255,.15);border:none;color:#fff;font-size:22px;width:40px;height:40px;border-radius:50%;cursor:pointer;line-height:1;z-index:2;">✕</button>
    <div style="position:absolute;bottom:16px;left:50%;transform:translateX(-50%);color:#fff;font-size:12px;opacity:.7;z-index:2;">Scroll / pinch to zoom · drag to pan · double-tap to reset</div>
    <img id="vp-zoom-img" src="${url}" style="max-width:92vw;max-height:88vh;object-fit:contain;transform:scale(1) translate(0px,0px);transition:transform .05s;cursor:grab;user-select:none;-webkit-user-drag:none;">`;
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };
  document.body.appendChild(ov);
  const img=document.getElementById('vp-zoom-img');
  let scale=1, tx=0, ty=0, dragging=false, sx=0, sy=0, lastTap=0, pinchDist=0;
  const apply=()=>{ img.style.transform=`scale(${scale}) translate(${tx}px,${ty}px)`; img.style.cursor=scale>1?'grab':'zoom-in'; };
  // wheel zoom
  ov.addEventListener('wheel',e=>{ e.preventDefault(); scale=Math.min(6,Math.max(1, scale + (e.deltaY<0?0.25:-0.25))); if(scale===1){tx=0;ty=0;} apply(); },{passive:false});
  // drag to pan
  img.addEventListener('mousedown',e=>{ if(scale<=1)return; dragging=true; sx=e.clientX-tx*scale; sy=e.clientY-ty*scale; img.style.cursor='grabbing'; e.preventDefault(); });
  window.addEventListener('mousemove',e=>{ if(!dragging)return; tx=(e.clientX-sx)/scale; ty=(e.clientY-sy)/scale; apply(); });
  window.addEventListener('mouseup',()=>{ dragging=false; if(img)img.style.cursor=scale>1?'grab':'zoom-in'; });
  // double-click / double-tap reset or zoom
  img.addEventListener('dblclick',()=>{ scale=scale>1?1:2.5; tx=0;ty=0; apply(); });
  // touch: pinch zoom + drag
  img.addEventListener('touchstart',e=>{
    if(e.touches.length===2){ pinchDist=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY); }
    else if(e.touches.length===1){
      const now=Date.now();
      if(now-lastTap<300){ scale=scale>1?1:2.5; tx=0;ty=0; apply(); }
      lastTap=now;
      if(scale>1){ dragging=true; sx=e.touches[0].clientX-tx*scale; sy=e.touches[0].clientY-ty*scale; }
    }
  },{passive:false});
  img.addEventListener('touchmove',e=>{
    e.preventDefault();
    if(e.touches.length===2){
      const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
      if(pinchDist){ scale=Math.min(6,Math.max(1, scale*(d/pinchDist))); if(scale===1){tx=0;ty=0;} apply(); }
      pinchDist=d;
    } else if(e.touches.length===1 && dragging){
      tx=(e.touches[0].clientX-sx)/scale; ty=(e.touches[0].clientY-sy)/scale; apply();
    }
  },{passive:false});
  img.addEventListener('touchend',e=>{ if(e.touches.length===0){ dragging=false; pinchDist=0; } });
}

async function vpUploadPhoto(input){
  const v=window._vpVendo; if(!v||!v.id){toast('No vendo loaded');return;}
  const file=input.files&&input.files[0]; if(!file)return;
  const msg=document.getElementById('vp-photo-msg');
  if(msg){msg.textContent='Uploading…';msg.style.color='#6b7280';}
  try{
    const ext=(file.name.split('.').pop()||'jpg').toLowerCase();
    const path='vendo-'+v.id+'-'+Date.now()+'.'+ext;
    // Upload to harvest-photos bucket
    const up=await fetch(`${_SB}/storage/v1/object/harvest-photos/${path}`,{
      method:'POST',
      headers:{apikey:_KEY,Authorization:'Bearer '+_KEY,'Content-Type':file.type||'image/jpeg','x-upsert':'true'},
      body:file
    });
    if(!up.ok){const t=await up.text();if(msg){msg.textContent='Upload failed';msg.style.color='#dc2626';}console.error('upload',t);return;}
    const publicUrl=`${_SB}/storage/v1/object/public/harvest-photos/${path}`;
    // Save URL to vendos
    const r=await fetch(`${_SB}/rest/v1/vendos?id=eq.${v.id}`,{method:'PATCH',
      headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
      body:JSON.stringify({photo_url:publicUrl})});
    if(r.ok){
      window._vpVendo.photo_url=publicUrl;
      toast('✅ Photo uploaded — reading its GPS…');
      window._vpGpsOpen=true; window._vpGpsFile=file;   // read GPS from the original file
      vpRenderInfo();
    }else{if(msg){msg.textContent='Save failed';msg.style.color='#dc2626';}}
  }catch(e){if(msg){msg.textContent='Error: '+e.message;msg.style.color='#dc2626';}}
}
async function vpRemovePhoto(){
  const v=window._vpVendo; if(!v||!v.id)return;
  if(!confirm('Remove this vendo photo?'))return;
  try{
    const r=await fetch(`${_SB}/rest/v1/vendos?id=eq.${v.id}`,{method:'PATCH',
      headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
      body:JSON.stringify({photo_url:null})});
    if(r.ok){window._vpVendo.photo_url=null;toast('Photo removed');vpRenderInfo();}
    else toast('Remove failed');
  }catch(e){toast('Error: '+e.message);}
}

async function vpSave(){
  const v=window._vpVendo;if(!v)return;
  const F=['sheet_name','owner_name','contact_number','address','date_installed','installer','vlan','server_name','harvest_interval_days','admin_notes'];
  const patch={};
  F.forEach(f=>{const el=document.getElementById('vp-f-'+f); if(!el)return; const nv=el.value.trim(); const ov=v[f]==null?'':String(v[f]); if(nv!==ov) patch[f]=nv;});
  const tgEl=document.getElementById('vp-f-tg_name'); const tgNew=tgEl?tgEl.value.trim():null;
  const tgChanged = tgEl && !v.no_tg && tgNew!==(v.tg_name||'');
  if(!Object.keys(patch).length && !tgChanged){toast('Nothing changed');vpToggleEdit();return;}
  if(patch.sheet_name!==undefined && !patch.sheet_name){toast('Vendo name cannot be blank');return;}
  const pw=await askAdminPw('Enter admin password to save '+(Object.keys(patch).length+(tgChanged?1:0))+' change(s).'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  const btn=document.getElementById('vp-save-btn'); if(btn){btn.disabled=true;btn.textContent='Saving…';}
  try{
    if(Object.keys(patch).length){
      const j=await vpRpc('spawn_card_details_set',{p_vendo_id:v.id,p_patch:patch,p_pw:pw});
      if(j&&j.vendo) Object.assign(window._vpVendo,j.vendo);
    }
    if(tgChanged){
      const u={tg_name:tgNew||null}; if(tgNew)u.tg_match_confirmed=true;
      const r=await fetch(_SB+'/rest/v1/vendos?id=eq.'+v.id,{method:'PATCH',headers:{apikey:_KEY,Authorization:'Bearer '+_KEY,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(u)});
      if(!r.ok) throw new Error('TG name not saved (HTTP '+r.status+')');
      window._vpVendo.tg_name=u.tg_name;
    }
    const nv=window._vpVendo;
    window._vpEditMode=false;document.getElementById('vp-edit-btn').textContent='Edit';
    document.getElementById('vp-title').textContent=nv.sheet_name||nv.tg_name||'—';
    if(patch.sheet_name){window._vpName=nv.sheet_name; try{htAllRows=[];}catch(_){}}
    vpRenderInfo(); toast('✅ Saved');
  }catch(e){toast('Not saved: '+e.message); if(btn){btn.disabled=false;btn.textContent='Save';}}
}
function vpConfirmPullout(){
  const v=window._vpVendo;if(!v)return;
  const inner=document.getElementById('vp-inner');
  let ov=document.getElementById('vp-po-ov');if(ov)ov.remove();
  ov=document.createElement('div');ov.id='vp-po-ov';
  ov.style.cssText='position:absolute;inset:0;background:rgba(255,255,255,.97);display:flex;align-items:center;justify-content:center;border-radius:12px;z-index:20;';
  const btn1='<button onclick="vpExecutePullout()" style="height:36px;padding:0 20px;background:#dc2626;color:white;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;">Confirm Pull Out</button>';
  const btn2='<button onclick="vpCancelPullout()" style="height:36px;padding:0 14px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;cursor:pointer;background:white;color:#374151;">Cancel</button>';
  ov.innerHTML='<div style="max-width:320px;width:100%;padding:24px;text-align:center;">'
    +'<div style="font-size:36px;margin-bottom:12px;">&#9888;&#65039;</div>'
    +'<div style="font-size:15px;font-weight:700;color:#1e293b;margin-bottom:6px;">Pull out vendo?</div>'
    +'<div style="font-size:12px;color:#374151;margin-bottom:4px;font-weight:500;">'+(v.sheet_name||v.tg_name||'')+'</div>'
    +'<div style="font-size:11px;color:#6b7280;margin-bottom:18px;">Enter admin password to confirm.</div>'
    +'<input id="vp-po-pw" type="password" placeholder="Admin password" style="width:100%;height:36px;padding:0 12px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:8px;">'
    +'<input id="vp-po-reason" type="text" placeholder="Reason (optional)" style="width:100%;height:36px;padding:0 12px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:16px;">'
    +'<div style="display:flex;gap:8px;justify-content:center;">'+btn1+btn2+'</div>'
    +'<div id="vp-po-err" style="color:#dc2626;font-size:12px;margin-top:8px;"></div>'
    +'</div>';
  inner.appendChild(ov);
  setTimeout(()=>{const pw=document.getElementById('vp-po-pw');if(pw)pw.focus();},100);
}
async function vpExecutePullout(){
  const v=window._vpVendo;
  const pw=(document.getElementById('vp-po-pw')||{}).value||'';
  const reason=(document.getElementById('vp-po-reason')||{}).value||'';
  if(pw!=='101510'){const e=document.getElementById('vp-po-err');if(e)e.textContent='Incorrect password.';return;}
  try{
    const r=await fetch(_SB+'/rest/v1/vendos?id=eq.'+v.id,{method:'PATCH',headers:{apikey:_KEY,Authorization:'Bearer '+_KEY,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({status:'pulled_out',pulled_out_at:new Date().toISOString(),pulled_out_by:'admin',pullout_reason:reason||null})});
    if(r.ok){vpCancelPullout();window._vpVendo.status='pulled_out';toast('Vendo pulled out');vpRenderInfo();}
    else{const e=document.getElementById('vp-po-err');if(e)e.textContent='Save failed';}
  }catch(e2){const e=document.getElementById('vp-po-err');if(e)e.textContent='Error: '+e2.message;}
}

/* ── HARVEST TABLE ── */
let htAllRows = [];


async function htRebuildCache() {
  try {
    await fetch(`${_SB}/functions/v1/write-vendos-cache`, {
      method: 'POST',
      headers: { 'x-cache-secret': 'spawn-cache-2026', apikey: _KEY }
    });
    console.log('[htLoad] Cache rebuilt');
  } catch(e) { console.warn('[htLoad] Cache rebuild failed', e); }
}

async function htForceLoad(){
  // Skip bucket cache entirely, go straight to DB
  htAllRows=[];
  document.getElementById('ht-cache-age').textContent = 'refreshing…';
  document.getElementById('ht-tbody').innerHTML = '<tr><td colspan="6" style="padding:30px;text-align:center;color:var(--mu);"><span style="display:inline-block;width:18px;height:18px;border:2px solid var(--bd);border-top-color:var(--blue);border-radius:50%;animation:spin .7s linear infinite;vertical-align:middle;margin-right:8px;"></span>Loading from DB…</td></tr>';
  try {
    let offset = 0;
    while(true){
      const r = await fetch(
        `${_SB}/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area,vlan,last_harvest_date,status&status=eq.active&order=last_harvest_date.desc.nullslast&limit=1000&offset=${offset}`,
        {headers:{..._HDR,'Prefer':'count=none'}}
      );
      const batch = await r.json();
      if(!Array.isArray(batch)||!batch.length) break;
      htAllRows.push(...batch.map(v=>({...v,harvest_date:v.last_harvest_date||null,actual_collector:null,spawn_share:null})));
      if(batch.length<1000) break;
      offset+=1000;
    }
    // Enrich with last harvest
    const ids = htAllRows.filter(v=>v.last_harvest_date).map(v=>v.id).slice(0,500);
    if(ids.length){
      const rh = await fetch(`${_SB}/rest/v1/harvests?select=vendo_id,collector,spawn_share&vendo_id=in.(${ids.join(',')})&order=harvest_date.desc&limit=500`,{headers:_HDR});
      const hrows = await rh.json();
      const hmap={};
      (hrows||[]).forEach(h=>{if(!hmap[h.vendo_id])hmap[h.vendo_id]=h;});
      htAllRows=htAllRows.map(v=>({...v,actual_collector:hmap[v.id]?.collector||null,spawn_share:hmap[v.id]?.spawn_share||null}));
    }
    const collectors=[...new Set(htAllRows.map(r=>r.actual_collector||r.collector).filter(Boolean))].sort();
    const htSel=document.getElementById('ht-collector');
    const rcSel=document.getElementById('rc-collector');
    if(htSel){const prev=htSel.value;htSel.innerHTML='<option value="">All collectors</option>';collectors.forEach(c=>{htSel.innerHTML+=`<option${c===prev?' selected':''}>${c}</option>`;});}
    if(rcSel){rcSel.innerHTML='<option value="">All collectors</option>';collectors.forEach(c=>{rcSel.innerHTML+=`<option>${c}</option>`;});}
    document.getElementById('ht-cache-age').textContent = `${htAllRows.length} rows · live`;
    htFilter();
    htRebuildCache(); // update bucket cache with fresh data
  } catch(e){
    document.getElementById('ht-tbody').innerHTML='<tr><td colspan="6" style="padding:20px;text-align:center;color:#dc2626;">Error: '+e.message+'</td></tr>';
  }
}

// 2026-11-26 speed: the Harvest tab, the summary, the map and the live feed all call htLoad() at the same moment —
// run ONE load and share it, reuse rows fetched < 45 s ago, and paint the last saved copy at once while refreshing.
let _htLoadP=null, _htLoadAt=0;
function htLoad(force){
  if(_htLoadP) return _htLoadP;
  if(!force && htAllRows && htAllRows.length && Date.now()-_htLoadAt<45000){ htFilter(); return Promise.resolve(); }
  _htLoadP=_htLoadReal().finally(()=>{ _htLoadAt=Date.now(); _htLoadP=null; });
  return _htLoadP;
}
function _htSave(){ try{ localStorage.setItem('spawn_ht2', JSON.stringify({t:Date.now(), rows:htAllRows})); }catch(e){} }
async function _htLoadReal(){
  if(!htAllRows.length){ try{ const sv=JSON.parse(localStorage.getItem('spawn_ht2')||'null');
    if(sv && Array.isArray(sv.rows) && sv.rows.length>500){ htAllRows=sv.rows; htFilter(); const ca=document.getElementById('ht-cache-age'); if(ca) ca.textContent='saved copy · refreshing…'; } }catch(e){} }
  if(!htAllRows.length) document.getElementById('ht-tbody').innerHTML = '<tr><td colspan="6" style="padding:30px;text-align:center;color:var(--mu);"><span style="display:inline-block;width:18px;height:18px;border:2px solid var(--bd);border-top-color:var(--blue);border-radius:50%;animation:spin .7s linear infinite;vertical-align:middle;margin-right:8px;"></span>Loading…</td></tr>';
  
  localStorage.removeItem('spawn_ht'); // always fresh — harvests table is source of truth
  // Bucket cache with 5-min expiry
  const _HT_BUCKET = 'https://cviraqfhphhsonjmrtvu.supabase.co/storage/v1/object/public/harvest-history-cache/vendos_table.json';
  try {
    const rc = await fetch(_HT_BUCKET + '?t=' + Math.floor(Date.now()/60000));
    if (rc.ok) {
      const d = await rc.json();
      if (d.rows && d.rows.length && d.rows.length > 500) {
        htAllRows = d.rows;
        const age = Date.now() - new Date(d.generated_at||0).getTime();
        document.getElementById('ht-cache-age').textContent = 'cache ' + Math.round(age/60000) + 'min ago';
        const collectors = [...new Set(htAllRows.map(r=>r.actual_collector||r.collector).filter(Boolean))].sort();
        const htSel = document.getElementById('ht-collector');
        const rcSel = document.getElementById('rc-collector');
        if(htSel){ const prev=htSel.value; htSel.innerHTML='<option value="">All collectors</option>'; collectors.forEach(c=>{ htSel.innerHTML+=`<option${c===prev?' selected':''}>${c}</option>`; }); }
        if(rcSel){ rcSel.innerHTML='<option value="">All collectors</option>'; collectors.forEach(c=>{ rcSel.innerHTML+=`<option>${c}</option>`; }); }
        htFilter(); _htSave();
        loadTodaySummary(true);
        if(age > 60*60*1000) htRebuildCache();
        return;
      }
    }
  } catch(e) {}
  // 2. Fallback: direct DB
  try {
    document.getElementById('ht-cache-age').textContent = 'loading from DB…';
    htAllRows = [];
    let offset = 0;
    while(true){
      const r = await fetch(
        `${_SB}/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area,vlan,last_harvest_date,status&status=eq.active&order=last_harvest_date.desc.nullslast&limit=1000&offset=${offset}`,
        {headers:{..._HDR,'Prefer':'count=none'}}
      );
      const batch = await r.json();
      if(!Array.isArray(batch)||!batch.length) break;
      htAllRows.push(...batch.map(v=>({...v, harvest_date:v.last_harvest_date||null, actual_collector:null, spawn_share:null})));
      if(batch.length<1000) break;
      offset+=1000;
    }
    // Enrich with last harvest
    const ids = htAllRows.filter(v=>v.last_harvest_date).map(v=>v.id).slice(0,500);
    if(ids.length){
      const rh = await fetch(`${_SB}/rest/v1/harvests?select=vendo_id,collector,spawn_share&vendo_id=in.(${ids.join(',')})&order=harvest_date.desc&limit=500`,{headers:_HDR});
      const hrows = await rh.json();
      const hmap={};
      (hrows||[]).forEach(h=>{if(!hmap[h.vendo_id])hmap[h.vendo_id]=h;});
      htAllRows=htAllRows.map(v=>({...v,actual_collector:hmap[v.id]?.collector||null,spawn_share:hmap[v.id]?.spawn_share||null}));
    }
    document.getElementById('ht-cache-age').textContent = 'live';
    htRebuildCache(); // write to bucket for next time
  } catch(e){
    console.warn('htLoad error',e);
    document.getElementById('ht-tbody').innerHTML = '<tr><td colspan="6" style="padding:20px;text-align:center;color:#dc2626;">Error: '+e.message+'</td></tr>';
    return;
  }
  if(!htAllRows.length){
    document.getElementById('ht-tbody').innerHTML = '<tr><td colspan="6" style="padding:20px;text-align:center;color:var(--mu);">No harvest records found.</td></tr>';
    return;
  }
  const collectors = [...new Set(htAllRows.map(r=>r.actual_collector||r.collector).filter(Boolean))].sort();
  const htSel = document.getElementById('ht-collector');
  const rcSel = document.getElementById('rc-collector');
  if(htSel){
    const prev = htSel.value;
    htSel.innerHTML = '<option value="">All collectors</option>';
    collectors.forEach(c=>{ htSel.innerHTML += `<option${c===prev?' selected':''}>${c}</option>`; });
  }
  if(rcSel){
    rcSel.innerHTML = '<option value="">All collectors</option>';
    collectors.forEach(c=>{ rcSel.innerHTML += `<option>${c}</option>`; });
  }
  htFilter(); _htSave();
  loadTodaySummary(true);
}

let _todaySummaryLoading = false;
let _todaySummaryLoaded = false;
async function loadTodaySummary(force){
  const el = document.getElementById('harvest-collector-summary');
  if(!el) return;
  // Prevent concurrent/duplicate runs that cause the flash + unclickable cards
  if(_todaySummaryLoading) return;
  // If already loaded and not forcing, skip re-render (avoids blink)
  if(_todaySummaryLoaded && !force && el.querySelector('[onclick^="htShowCollectorPopup"]')) return;
  _todaySummaryLoading = true;
  if(!_todaySummaryLoaded) el.innerHTML = '<div style="font-size:11px;color:var(--mu);padding:4px 0"><span style="display:inline-block;width:14px;height:14px;border:2px solid var(--bd);border-top-color:var(--blue);border-radius:50%;animation:spin .7s linear infinite;vertical-align:middle;margin-right:6px;"></span>Loading today…</div>';
  try {
    const today = new Date().toISOString().slice(0,10);
    const r = await fetch(`${_SB}/rest/v1/harvests?harvest_date=eq.${today}&select=id,collector,vendo_name,sheet_name,tg_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,harvested_at,collector_note,photo_url&order=harvested_at.asc`,{headers:_HDR});
    const rows = await r.json();
    if(!Array.isArray(rows)||!rows.length){
      el.innerHTML = '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12px;color:var(--mu)">📭 No harvests recorded today yet</div>';
      return;
    }
    // Group by collector
    const byCol = {};
    rows.forEach(h=>{
      const c = h.collector||'Unknown';
      if(!byCol[c]) byCol[c]={count:0,spawn:0,coins:0,areas:new Set(),vendos:[]};
      byCol[c].count++;
      byCol[c].spawn += Number(h.spawn_share||0);
      byCol[c].coins += Number(h.coins_total||0);
      byCol[c].vendos.push(h);
      if(h.area) byCol[c].areas.add(h.area);
    });
    const totalCount = rows.length;
    const totalSpawn = rows.reduce((s,h)=>s+Number(h.spawn_share||0),0);
    const colColors = ['#1565c0','#15803d','#b45309','#7c3aed','#0d9488'];
    Object.values(byCol).forEach(d=>{if(d.areas instanceof Set)d.areas=[...d.areas];});
    window._htColByCol=byCol;
    const colEntries = Object.entries(byCol).sort((a,b)=>b[1].spawn-a[1].spawn);
    el.innerHTML = `
      <div style="background:#fff;border:1px solid var(--bd);border-radius:10px;padding:10px 14px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
          <div style="font-size:12px;font-weight:700;color:#1565c0;">📅 Today's Harvest Summary</div>
          <div style="display:flex;gap:10px;align-items:center;">
            <span style="font-size:11px;color:var(--mu);">${totalCount} vendos</span>
            <span style="font-size:14px;font-weight:700;color:#15803d;">${_php(totalSpawn)} spawn share</span>
            <button onclick="loadTodaySummary(true)" style="padding:2px 8px;border:1px solid var(--bd);border-radius:5px;background:#fff;font-size:11px;cursor:pointer;color:var(--mu)">↻</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${colEntries.map(([name,d],i)=>`
            <div onclick="htShowCollectorPopup(${JSON.stringify(name).replace(/"/g,'&quot;')})" style="background:#f8faff;border:1px solid #e0e7ff;border-radius:8px;padding:7px 12px;min-width:130px;cursor:pointer;" onmouseover="this.style.borderColor='#1565c0'" onmouseout="this.style.borderColor='#e0e7ff'">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                ${collectorAvatar(name, 26)}
                <span style="font-size:12px;font-weight:700;color:#1e293b;">${name}</span>
              </div>
              <div style="font-size:13px;font-weight:700;color:#15803d;">${_php(d.spawn)}</div>
              <div style="font-size:10px;color:var(--mu);margin-top:1px;">${d.count} vendo${d.count!==1?'s':''} · ${[...d.areas].join(', ')||'—'} <span style="color:#1565c0">▸</span></div>
            </div>`).join('')}
        </div>
      </div>`;
    _todaySummaryLoaded = true;
  } catch(e){
    el.innerHTML = '<div style="font-size:11px;color:#dc2626;padding:4px 0">Error loading today summary</div>';
  } finally {
    _todaySummaryLoading = false;
  }
}


async function htShowCollectorPopup(collectorName){
  const byCol = window._htColByCol||{};
  const d = byCol[collectorName];
  if(!d) return;
  let ov = document.getElementById('ht-col-popup');
  if(ov) ov.remove();
  ov = document.createElement('div');
  ov.id = 'ht-col-popup';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9000;display:flex;align-items:center;justify-content:center;padding:12px;';
  ov.onclick = e => { if(e.target===ov) ov.remove(); };

  // Fetch expenses
  const today = new Date().toISOString().slice(0,10);
  let expenses = [];
  try {
    const er = await fetch(`${_SB}/rest/v1/collector_expenses?collector=eq.${encodeURIComponent(collectorName)}&expense_date=eq.${today}&select=*`,{headers:_HDR});
    expenses = await er.json();
    if(!Array.isArray(expenses)) expenses=[];
  } catch(e){}
  const totalExp = expenses.reduce((s,e)=>s+Number(e.amount||0),0);

  const fmt = n => Math.round(n).toLocaleString();

  const vendoCards = (d.vendos||[]).map(h=>{
    const t = h.harvested_at ? new Date(h.harvested_at).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit'}) : '—';
    const net = Number(h.net_collectible||0);
    const free = Number(h.coins_free||0);
    const saloy = Number(h.coins_saloy||0);
    const old = Number(h.coins_old||0);
    const total = Number(h.coins_total||0);
    const spawn = Number(h.spawn_share||0);
    const photoHtml = h.photo_url ? `<img src="${h.photo_url}" style="width:52px;height:52px;border-radius:8px;object-fit:cover;flex-shrink:0;">` : `<div style="width:52px;height:52px;border-radius:8px;background:#f3f4f6;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">🏪</div>`;
    const nm = h.sheet_name||h.vendo_name||h.tg_name||'';
    return `
    <div onclick='htShowVendoProfile(${klArg(nm, h.area||"", "info")})' title="Open vendo"
         style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:12px;margin-bottom:8px;cursor:pointer;"
         onmouseover="this.style.borderColor='#1565c0';this.style.boxShadow='0 2px 10px rgba(21,101,192,.15)'" onmouseout="this.style.borderColor='#e5e7eb';this.style.boxShadow='none'">
      <div style="display:flex;gap:10px;align-items:flex-start;">
        ${photoHtml}
        <div style="flex:1;min-width:0;">
          <div style="font-size:13px;font-weight:800;color:#111;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${h.sheet_name||h.vendo_name||h.tg_name||'—'}</div>
          <div style="font-size:10px;color:#6b7280;margin-top:1px;">${h.area||'—'} · ${t}</div>
          ${h.tg_name&&h.tg_name!==(h.sheet_name||h.vendo_name)?`<div style="font-size:9px;color:#9ca3af;margin-top:1px;">${h.tg_name}</div>`:''}
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:16px;font-weight:900;color:#15803d;">₱${fmt(spawn)}</div>
          <div style="font-size:9px;color:#6b7280;">spawn share</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-top:10px;background:#f8faff;border-radius:8px;padding:8px;">
        <div style="text-align:center;">
          <div style="font-size:11px;font-weight:700;color:#1e293b;">₱${fmt(total)}</div>
          <div style="font-size:9px;color:#6b7280;">Total</div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:11px;font-weight:700;color:#1e293b;">₱${fmt(net)}</div>
          <div style="font-size:9px;color:#6b7280;">Net</div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:11px;font-weight:700;color:${free>0?'#b45309':'#9ca3af'};">₱${fmt(free)}</div>
          <div style="font-size:9px;color:#6b7280;">Free</div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:11px;font-weight:700;color:${saloy>0?'#7c3aed':'#9ca3af'};">₱${fmt(saloy)}</div>
          <div style="font-size:9px;color:#6b7280;">Saloy</div>
        </div>
      </div>
      ${h.collector_note?`<div style="margin-top:6px;background:#fffbeb;border-radius:6px;padding:5px 8px;font-size:11px;color:#92400e;">📝 ${h.collector_note}</div>`:''}
    </div>`;
  }).join('');

  const expHtml = expenses.length ? `
    <div style="margin-top:4px;">
      <div style="font-size:10px;font-weight:800;color:#ef4444;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px;">💸 Expenses</div>
      ${expenses.map(e=>`
        <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #fef2f2;font-size:12px;">
          <span style="color:#374151;">${e.description||e.category||'Expense'}</span>
          <span style="font-weight:700;color:#ef4444;">−₱${fmt(Number(e.amount||0))}</span>
        </div>`).join('')}
      <div style="display:flex;justify-content:space-between;padding:7px 0 0;font-size:13px;font-weight:800;">
        <span style="color:#ef4444;">Total Expenses</span>
        <span style="color:#ef4444;">−₱${fmt(totalExp)}</span>
      </div>
    </div>` : '';

  const netRemit = d.spawn - totalExp;

  ov.innerHTML = `
  <div style="background:#f9fafb;border-radius:16px;width:100%;max-width:420px;max-height:88vh;overflow-y:auto;box-shadow:0 24px 64px rgba(0,0,0,.4);">
    <!-- Header -->
    <div style="background:linear-gradient(135deg,#1565c0,#1976d2);color:#fff;padding:14px 16px;border-radius:16px 16px 0 0;display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;z-index:1;">
      <div style="display:flex;align-items:center;gap:10px;">
        ${collectorAvatar(collectorName, 40)}
        <div>
          <div style="font-size:16px;font-weight:900;">${collectorName}</div>
          <div style="font-size:11px;opacity:.8;">${d.count} vendo${d.count!==1?'s':''} · ${(d.areas||[]).join(', ')||'—'}</div>
        </div>
      </div>
      <button onclick="document.getElementById('ht-col-popup').remove()" style="background:rgba(255,255,255,.2);border:none;color:#fff;font-size:18px;width:32px;height:32px;border-radius:50%;cursor:pointer;line-height:1;">✕</button>
    </div>
    <!-- Totals bar -->
    <div style="display:grid;grid-template-columns:1fr 1fr ${totalExp>0?'1fr 1fr':'1fr'};background:#1565c0;border-bottom:3px solid #0d47a1;">
      <div style="padding:10px;text-align:center;border-right:1px solid rgba(255,255,255,.15);">
        <div style="font-size:9px;color:rgba(255,255,255,.7);text-transform:uppercase;letter-spacing:.05em;">Coins</div>
        <div style="font-size:15px;font-weight:800;color:#fff;">₱${fmt(d.coins)}</div>
      </div>
      <div style="padding:10px;text-align:center;border-right:1px solid rgba(255,255,255,.15);">
        <div style="font-size:9px;color:rgba(255,255,255,.7);text-transform:uppercase;letter-spacing:.05em;">Spawn</div>
        <div style="font-size:15px;font-weight:800;color:#4ade80;">₱${fmt(d.spawn)}</div>
      </div>
      ${totalExp>0?`
      <div style="padding:10px;text-align:center;border-right:1px solid rgba(255,255,255,.15);">
        <div style="font-size:9px;color:rgba(255,255,255,.7);text-transform:uppercase;letter-spacing:.05em;">Expenses</div>
        <div style="font-size:15px;font-weight:800;color:#fca5a5;">−₱${fmt(totalExp)}</div>
      </div>
      <div style="padding:10px;text-align:center;">
        <div style="font-size:9px;color:rgba(255,255,255,.7);text-transform:uppercase;letter-spacing:.05em;">Net Remit</div>
        <div style="font-size:15px;font-weight:800;color:#fff;">₱${fmt(netRemit)}</div>
      </div>`:''}
    </div>
    <!-- Vendo cards -->
    <div style="padding:12px;">
      ${vendoCards||'<div style="text-align:center;color:#9ca3af;padding:20px;font-size:12px;">No vendos yet</div>'}
      ${expHtml}
    </div>
  </div>`;
  document.body.appendChild(ov);
}

function progressFlyTo(name){
  const btn = document.getElementById('hbtn-progress');
  if(btn) hvNewTab('progress',btn);
  setTimeout(()=>{
    if(!_progressMap||!window._progressMarkers) return;
    const m = window._progressMarkers[name];
    if(m){ _progressMap.setView(m.getLatLng(),17); m.openPopup(); }
    else toast('No GPS pin for '+name);
  },350);
}

function htFilter(){
  const area = document.getElementById('ht-area').value;
  const col  = document.getElementById('ht-collector').value;
  const stat = document.getElementById('ht-status')?.value||'';
  const q    = (document.getElementById('ht-search').value||'').toLowerCase();
  const rows = htAllRows.filter(r=>{
    if(area && r.area!==area) return false;
    const actualCol = r.actual_collector||r.harvest_groups?.collector||'';
    if(col  && actualCol!==col) return false;
    // status filter not applicable for vendos table
    if(q){
      const hay = ((r.sheet_name||'')+(r.tg_name||'')+(r.owner_name||'')+(r.area||'')).toLowerCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
  const done = rows.filter(r=>r.harvest_date).length;
  const pend = rows.filter(r=>!r.harvest_date).length;
  const tCoins = rows.reduce((s,r)=>s+Number(r.coins_total||0),0);
  const tNet   = rows.reduce((s,r)=>s+Number(r.net_collectible||0),0);
  document.getElementById('ht-stats').innerHTML = [
    ['stat-blue', rows.length.toLocaleString(), 'Vendos shown'],
    ['stat-grn',  done.toLocaleString(), 'Harvested'],
    ['stat-amb',  pend.toLocaleString(), 'Never harvested'],
  ].map(([cl,v,l])=>`<div style="background:#fff;border:1px solid var(--bd);border-radius:8px;padding:10px 12px;">
    <div style="font-size:20px;font-weight:700;color:${cl==='stat-grn'?'#15803d':cl==='stat-amb'?'#b45309':'#1565c0'};line-height:1">${v}</div>
    <div style="font-size:10px;color:var(--mu);margin-top:3px;font-weight:500">${l}</div>
  </div>`).join('');
  document.getElementById('ht-count').textContent = rows.length.toLocaleString()+' rows';
  const tb = document.getElementById('ht-tbody');
  if(!rows.length){ tb.innerHTML='<tr><td colspan="6" style="padding:20px;text-align:center;color:var(--mu);">No results</td></tr>'; return; }
  const _seq=(window._htPaintSeq=(window._htPaintSeq||0)+1);   // 2026-11-26 speed: paint the first 150 rows now, the rest right after
  const _rowHtml = r=>{
    const col = r.collector||r.actual_collector||'—';
    const days = r.harvest_date ? Math.floor((Date.now()-new Date(r.harvest_date))/86400000) : null;
    const daysColor = days===null?'#9ca3af':days>30?'#dc2626':days>14?'#d97706':'#15803d';
    const daysStr = days===null?'—':`<span style="font-weight:700;color:${daysColor}">${days}d ago</span>`;
    const spawn = r.spawn_share!=null?'<span style="font-weight:700;color:#15803d;font-size:13px;">'+_php(r.spawn_share)+'</span>':'—';
    return `<tr data-id="${r.id||''}" data-tg="${(r.sheet_name||r.tg_name||'').replace(/"/g,'&quot;')}" data-area="${r.area||''}" style="cursor:pointer" onclick="htShowVendoFromRow(this)">
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;font-weight:500;">${r.sheet_name||`<span style="color:#9ca3af;font-style:italic;font-size:10px;">unmatched</span>`}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;">${r.area||'—'}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;">${r.harvest_date||'<span style="color:#d1d5db">never</span>'}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;"><span style="background:#ede9fe;color:#6d28d9;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;">${col||'—'}</span></td>
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;">${daysStr}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #f3f4f6;">${spawn}</td>
    </tr>`;
  };
  const _all=rows.slice(0,2000);
  tb.innerHTML=_all.slice(0,150).map(_rowHtml).join('');
  if(_all.length>150) setTimeout(()=>{ if(_seq!==window._htPaintSeq) return; tb.insertAdjacentHTML('beforeend', _all.slice(150).map(_rowHtml).join(''));
    if(rows.length>2000) tb.insertAdjacentHTML('beforeend',`<tr><td colspan="6" style="padding:8px;text-align:center;color:var(--mu);font-size:10px;">Showing 2,000 of ${rows.length} — use filters to narrow</td></tr>`); }, 0);
  if(false && rows.length>2000) tb.innerHTML+=`<tr><td colspan="6" style="padding:8px;text-align:center;color:var(--mu);font-size:10px;">Showing 2,000 of ${rows.length} — use filters to narrow</td></tr>`;
}

/* ── LIVE FEED ── */
let lfItems = [];
let lfWs = null;
let lfConnected = false;

let lfMode = 'today';
let lfHistItems = [];

function lfSetMode(mode){
  lfMode = mode;
  const isToday = mode==='today';
  document.getElementById('lf-panel-today').style.display = isToday?'':'none';
  document.getElementById('lf-panel-history').style.display = isToday?'none':'';
  document.getElementById('lf-mode-today').style.borderBottomColor = isToday?'#1565c0':'transparent';
  document.getElementById('lf-mode-today').style.color = isToday?'#1565c0':'#6b7280';
  document.getElementById('lf-mode-history').style.borderBottomColor = isToday?'transparent':'#1565c0';
  document.getElementById('lf-mode-history').style.color = isToday?'#6b7280':'#1565c0';
  if(mode==='history' && !document.getElementById('lf-hist-date').value){
    // Default to yesterday
    const d=new Date(); d.setDate(d.getDate()-1);
    document.getElementById('lf-hist-date').value=d.toISOString().slice(0,10);
  }
}

function lfRenderRows(items, elId, statsId, countId, searchId){
  const el=document.getElementById(elId);
  const stats=document.getElementById(statsId);
  const q=(document.getElementById(searchId)?.value||'').toLowerCase().trim();
  const filtered=q?items.filter(i=>(i.sheet_name||'').toLowerCase().includes(q)||(i.collector||'').toLowerCase().includes(q)||(i.area||'').toLowerCase().includes(q)):items;
  document.getElementById(countId).textContent=filtered.length+' records';
  if(!filtered.length){el.innerHTML='<div style="padding:30px;text-align:center;color:var(--mu);font-size:12px;">No records found.</div>';stats.innerHTML='';return;}
  const tC=filtered.reduce((s,i)=>s+Number(i.coins_total||0),0);
  const tN=filtered.reduce((s,i)=>s+Number(i.net_collectible||0),0);
  const cols=[...new Set(filtered.map(i=>i.collector).filter(Boolean))];
  stats.innerHTML=[
    ['#1565c0',filtered.length,'Total records'],
    ['#1565c0',_php(tC),'Coins collected'],
    ['#15803d',_php(tN),'Net collectible'],
    ['#1565c0',cols.length,'Collectors'],
  ].map(([c,v,l])=>`<div style="background:#fff;border:1px solid var(--bd);border-radius:8px;padding:10px 12px;">
    <div style="font-size:20px;font-weight:700;color:${c};line-height:1">${v}</div>
    <div style="font-size:10px;color:var(--mu);margin-top:3px;font-weight:500">${l}</div>
  </div>`).join('');

  const rowHtml = (item,i)=>{
    const timeStr=item.harvested_at?new Date(item.harvested_at).toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'}):'';
    return `<div onclick="lfShowDetail(${lfItems.indexOf(item)>=0?lfItems.indexOf(item):i})" style="display:flex;align-items:flex-start;gap:10px;padding:9px 12px;border-bottom:1px solid #f3f4f6;cursor:pointer;" onmouseover="this.style.background='#f8faff'" onmouseout="this.style.background=''">
      <div style="font-size:10px;color:var(--mu);white-space:nowrap;padding-top:2px;min-width:50px;">${timeStr}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:600;font-size:12px;">${item.sheet_name||'<span style="color:#9ca3af;font-style:italic;">unmatched</span>'}</div>
        <div style="font-size:11px;color:var(--mu);margin-top:1px;">
          <span style="background:#ede9fe;color:#6d28d9;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;">${item.collector||'—'}</span>
          &nbsp;${item.area||''}
        </div>
      </div>
      <div style="text-align:right;white-space:nowrap;">
        ${item.spawn_share!=null?`<div style="font-size:13px;font-weight:700;color:#15803d;">${_php(item.spawn_share)}</div>`:''}
        ${item.net_collectible!=null?`<div style="font-size:10px;color:var(--mu);">net ${_php(item.net_collectible)}</div>`:''}
      </div>
    </div>`;
  };

  if(window._lfGroupByCollector){
    // collapsed collector cards — tap opens a popup with that collector's harvests
    const feed = (elId==='lf-hist-list') ? 'hist' : 'today';
    const groups={};
    filtered.forEach(it=>{ const k=it.collector||'— No collector —'; (groups[k]=groups[k]||[]).push(it); });
    // keep only collectors that actually have harvests in THIS view
    const order=Object.keys(groups)
      .filter(name=>groups[name] && groups[name].length>0)
      .sort((a,b)=>
        groups[b].reduce((s,i)=>s+Number(i.spawn_share||0),0) - groups[a].reduce((s,i)=>s+Number(i.spawn_share||0),0));
    // store per-feed so Today and History don't overwrite each other
    if(feed==='hist'){ window._lfGroupsHist = groups; } else { window._lfGroupsToday = groups; }
    if(!order.length){
      el.innerHTML='<div style="padding:30px;text-align:center;color:var(--mu);font-size:12px;">No harvests to group in this view.</div>';
      return;
    }
    el.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;padding:10px;">' + order.map(name=>{
      const rows=groups[name];
      const gSpawn=rows.reduce((s,i)=>s+Number(i.spawn_share||0),0);
      const gCoins=rows.reduce((s,i)=>s+Number(i.coins_total||0),0);
      const areas=[...new Set(rows.map(r=>r.area).filter(Boolean))].join(', ');
      const initial=(name||'?').trim().charAt(0).toUpperCase();
      return `<div onclick="lfShowCollector('${name.replace(/'/g,"\\'")}','${feed}')" style="background:#fff;border:1.5px solid #e5e7eb;border-radius:12px;padding:14px;cursor:pointer;transition:.12s;" onmouseover="this.style.boxShadow='0 4px 14px rgba(0,0,0,.10)';this.style.borderColor='#6d28d9';" onmouseout="this.style.boxShadow='none';this.style.borderColor='#e5e7eb';">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <div style="width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#6d28d9,#025AC6);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;flex-shrink:0;">${initial}</div>
          <div style="min-width:0;">
            <div style="font-weight:800;font-size:14px;color:#4c1d95;">${name}</div>
            <div style="font-size:10px;color:var(--mu);">${rows.length} vendo${rows.length!==1?'s':''}${areas?' · '+areas:''}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;">
          <div>
            <div style="font-size:20px;font-weight:800;color:#15803d;line-height:1;">${_php(gSpawn)}</div>
            <div style="font-size:9px;color:var(--mu);margin-top:2px;">spawn share</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:12px;font-weight:700;color:#1565c0;">${_php(gCoins)}</div>
            <div style="font-size:9px;color:var(--mu);">coins</div>
          </div>
        </div>
        <div style="margin-top:10px;font-size:10px;color:#6d28d9;font-weight:700;text-align:center;border-top:1px solid #f1f5f9;padding-top:8px;">Tap to view harvests ›</div>
      </div>`;
    }).join('') + '</div>';
  } else {
    el.innerHTML=filtered.slice(0,500).map((item,i)=>rowHtml(item,i)).join('');
  }
}

function lfShowCollector(name, feed){
  const groups = (feed==='hist' ? window._lfGroupsHist : window._lfGroupsToday) || {};
  const rows = groups[name]||[];
  const src = feed==='hist' ? lfHistItems : lfItems;
  if(!rows.length){ toast('No harvests for '+name+' in this view'); return; }
  const gSpawn=rows.reduce((s,i)=>s+Number(i.spawn_share||0),0);
  const gCoins=rows.reduce((s,i)=>s+Number(i.coins_total||0),0);
  const gNet=rows.reduce((s,i)=>s+Number(i.net_collectible||0),0);
  const areas=[...new Set(rows.map(r=>r.area).filter(Boolean))].join(', ');
  const old=document.getElementById('lf-collector-modal'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='lf-collector-modal';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99998;display:flex;align-items:center;justify-content:center;padding:20px;';
  const rowsHtml = rows.map(it=>{
    const t=it.harvested_at?new Date(it.harvested_at).toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'}):'';
    const idx=src.indexOf(it);
    return `<div onclick="lfCloseCollector();lfShowDetail(${idx})" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid #f3f4f6;cursor:pointer;" onmouseover="this.style.background='#f8faff'" onmouseout="this.style.background=''">
      <div style="font-size:10px;color:var(--mu);min-width:48px;">${t}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:600;font-size:13px;">${it.sheet_name||'<span style="color:#9ca3af;font-style:italic;">unmatched</span>'}</div>
        <div style="font-size:10px;color:var(--mu);">${it.area||''}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:14px;font-weight:800;color:#15803d;">${_php(it.spawn_share)}</div>
        <div style="font-size:9px;color:var(--mu);">net ${_php(it.net_collectible)}</div>
      </div>
    </div>`;
  }).join('');
  const initial=(name||'?').trim().charAt(0).toUpperCase();
  ov.innerHTML=`<div style="background:#fff;border-radius:18px;max-width:460px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#6d28d9,#025AC6);padding:18px 22px;color:#fff;flex-shrink:0;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:19px;">${initial}</div>
          <div>
            <div style="font-size:19px;font-weight:800;">${name}</div>
            <div style="font-size:11px;opacity:.9;">${rows.length} harvest${rows.length!==1?'s':''}${areas?' · '+areas:''}</div>
          </div>
        </div>
        <button onclick="lfCloseCollector()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px;">
        <div style="background:rgba(255,255,255,.15);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;">${_php(gSpawn)}</div><div style="font-size:9px;opacity:.85;">spawn</div></div>
        <div style="background:rgba(255,255,255,.15);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;">${_php(gCoins)}</div><div style="font-size:9px;opacity:.85;">coins</div></div>
        <div style="background:rgba(255,255,255,.15);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:16px;font-weight:800;">${_php(gNet)}</div><div style="font-size:9px;opacity:.85;">net</div></div>
      </div>
    </div>
    <div style="overflow-y:auto;flex:1;">${rowsHtml}</div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) lfCloseCollector(); });
  document.body.appendChild(ov);
}
function lfCloseCollector(){ const o=document.getElementById('lf-collector-modal'); if(o) o.remove(); }

function lfFlyToCollector(collector){
  // Try progress map (has GPS from today's harvest_group_items)
  if(window._progressMap){
    // find a marker for this collector - search through the progress map layers
    let found = null;
    _progressMap.eachLayer(l=>{ if(l.getPopup && l.getPopup()){ const c=l.getPopup().getContent(); if(c&&c.includes&&c.includes(collector)&&!found) found=l; } });
    if(found){ _progressMap.flyTo(found.getLatLng(),16,{animate:true,duration:1}); found.openPopup(); return; }
  }
  // Fall back to vmap top
  if(window._vmtMap){
    let found=null;
    _vmtMap.eachLayer(l=>{ if(l.getPopup&&l.getPopup()){ const c=l.getPopup().getContent(); if(c&&c.includes&&c.includes(collector)&&!found) found=l; } });
    if(found){ _vmtMap.flyTo(found.getLatLng(),16,{animate:true,duration:1}); }
  }
  // Just scroll to map area in progress
  const pm=document.getElementById('progress-map');
  if(pm) pm.scrollIntoView({behavior:'smooth'});
}

function lfRender(){ lfRenderRows(lfItems,'lf-list','lf-stats','lf-count','lf-search'); }
function lfHistRender(){ lfRenderRows(lfHistItems,'lf-hist-list','lf-hist-stats','lf-hist-count','lf-hist-search'); }

function lfToggleGroup(){
  window._lfGroupByCollector = !window._lfGroupByCollector;
  document.querySelectorAll('.lf-group-btn').forEach(b=>{
    b.textContent = window._lfGroupByCollector ? '👥 Grouped by collector' : '☰ Group by collector';
    b.style.background = window._lfGroupByCollector ? '#6d28d9' : '#fff';
    b.style.color = window._lfGroupByCollector ? '#fff' : '#6d28d9';
  });
  lfRender(); lfHistRender();
}

async function lfLoadHistoryDate(){
  const date=document.getElementById('lf-hist-date').value;
  if(!date) return;
  document.getElementById('lf-hist-list').innerHTML='<div style="padding:30px;text-align:center;color:var(--mu);font-size:12px;">Loading…</div>';
  document.getElementById('lf-hist-stats').innerHTML='';
  try{
    const r=await fetch(`${_SB}/rest/v1/harvests?harvest_date=eq.${date}&select=id,sheet_name,tg_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,customer_share,harvested_at,harvest_date,collector,collector_note,photo_url&order=harvested_at.desc.nullslast&limit=500`,{headers:_HDR});
    lfHistItems=await r.json();
    lfHistRender();
  }catch(e){document.getElementById('lf-hist-list').innerHTML=`<div style="padding:20px;text-align:center;color:#dc2626;">Error: ${e.message}</div>`;}
}

async function lfLoadToday(){
  try{
    const r = await fetch(
      `${_SB}/rest/v1/harvests?harvest_date=eq.${new Date().toISOString().slice(0,10)}&select=id,sheet_name,tg_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,customer_share,harvested_at,harvest_date,collector,collector_note,photo_url&order=harvested_at.desc.nullslast&limit=500`,
      {headers:_HDR}
    );
    const rows = await r.json();
    if(Array.isArray(rows)){
      lfItems = rows.map(r=>({...r,group_label:''}));
      lfRender();
    }
  }catch(e){console.warn('lfLoadToday',e);}
}

function lfConnect(){
  if(lfConnected) return;
  lfLoadToday();
  try{
    const wsUrl = `wss://cviraqfhphhsonjmrtvu.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=${_ANON}`;
    lfWs = new WebSocket(wsUrl);
    lfWs.onopen = ()=>{
      lfWs.send(JSON.stringify({topic:'realtime:public:harvests',event:'phx_join',payload:{},ref:'1'}));
      lfConnected = true;
      document.getElementById('lf-dot').style.background='#16a34a';
      document.getElementById('lf-status').textContent='Live — updates as collectors submit';
    };
    lfWs.onmessage = async (e)=>{
      try{
        const msg = JSON.parse(e.data);
        if(msg.event==='INSERT' || msg.event==='UPDATE'){
          const rec = msg.payload?.record;
          if(!rec) return;
          // harvests table INSERT — has collector directly
          if(rec.collector && rec.harvest_date){
            lfItems.unshift({...rec, group_label:''});
            lfRender();
            if(hvNewActiveTab==='htable') htLoad(true);
          }
          // harvest_group_items UPDATE to harvested — refresh table
          else if(rec.status==='harvested'){
            if(hvNewActiveTab==='htable') htLoad(true);
          }
        }
      }catch(err){}
    };
    lfWs.onclose = ()=>{
      lfConnected=false;
      document.getElementById('lf-dot').style.background='#ef4444';
      document.getElementById('lf-status').textContent='Reconnecting…';
      setTimeout(lfConnect, 5000);
    };
    lfWs.onerror = ()=>{ try{lfWs.close();}catch(e){} };
  }catch(err){ console.warn('lfConnect',err); }
}

/* ── RECONCILIATION ── */

// ── RECONCILIATION CONFIRM / NOTES ───────────────────────────────
// Fixes vs the old version:
//  • ✅ OK used to rebuild its cell with an EMPTY note box — tabbing out of it
//    then saved "" and erased the note that was already there. Now the row is
//    re-rendered from data, so the note stays.
//  • ✕ undo changed the database but the popup never redrew — looked dead.
//  • Every failed save now says so (red toast) instead of silently "working".
//  • Notes only save when the text actually changed (no write on every blur).
function _rcRow(id){ return (rcAllRows||[]).find(r=>r.id===id); }
// After any recon edit, ask the server to rebuild the one-fetch snapshot so a
// page reload inside the 5-minute cron window still shows the edit. Debounced:
// one ping per burst of edits, fire-and-forget, never blocks the UI.
let _rcPingT=null;
function _rcPingCache(){
  clearTimeout(_rcPingT);
  _rcPingT=setTimeout(()=>{
    try{
      fetch(`${_SB}/functions/v1/write-recon-cache`,{method:'POST',
        headers:{'x-cache-secret':'spawn-cache-2026','Content-Type':'application/json'},
        body:'{}'}).catch(()=>{});
    }catch(e){}
  },8000);
}
function _rcWho(){ return (window.__ADMIN_USER||'').trim()||'admin'; }
async function _rcPatchHarvest(id, body){
  // Audit trail: any reconcile_status change records who pressed it and when.
  if(body && Object.prototype.hasOwnProperty.call(body,'reconcile_status')){
    body={...body, recon_by:_rcWho(), recon_marked_at:new Date().toISOString()};
  }
  const r = await fetch(`${_SB}/rest/v1/harvests?id=eq.${id}`, {
    method:'PATCH',
    headers:{..._HDR, 'Content-Type':'application/json', 'Prefer':'return=minimal'},
    body:JSON.stringify(body)
  });
  if(!r.ok){ let t=''; try{ t=await r.text(); }catch(e){} throw new Error('HTTP '+r.status+(t?' '+t.slice(0,60):'')); }
}
function _rcAfterRowChange(){
  if(document.getElementById('rc-modal')) rcRenderModal();
  else if(typeof rcFilter==='function') rcFilter();
}
async function rcConfirmRow(id, btn){
  if(btn){ btn.disabled=true; btn.textContent='…'; }
  try{
    await _rcPatchHarvest(id, { reconcile_status:'ok' });
    const row=_rcRow(id); if(row){ row.reconcile_status='ok'; row.recon_by=_rcWho(); row.recon_marked_at=new Date().toISOString(); }
    _rcAfterRowChange(); _rcPingCache();
  }catch(e){
    toast('❌ Confirm not saved: '+e.message);
    if(btn){ btn.disabled=false; btn.textContent='✅ OK'; }
  }
}
// Charge a SHORT row to the collector's account (utang). Snapshot the amount
// now — later TG re-matching must not silently change what was charged.
// Status-only + the new recon_account column: no existing money field is ever
// written. Fully reversible with ✕ undo.
async function rcAccountRow(id, btn){
  const row=_rcRow(id);
  const sv=row?_rcSurplus(row):null;
  if(sv==null||sv>=-20){ toast('This row is not short'); return; }
  if(row.flag==='check'){ toast('This SpawnFi router is still being checked — not charged to anyone yet'); return; }
  const amt=Math.round(Math.abs(sv)*100)/100;
  const _go=await askConfirm({
    title:'💳 Charge to '+_rcEsc((row&&row.collector)||'collector')+"'s account",
    body:'<div style="background:#fff1f2;border:1px solid #fecaca;border-radius:10px;padding:10px 12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">'
        +'<div><div style="font-size:13px;font-weight:900;color:#1a2250;">'+_rcEsc((row&&row.sheet_name)||'')+'</div><div style="font-size:10px;color:#8a93a9;">'+_rcEsc((row&&row.harvest_date)||'')+'</div></div>'
        +'<div style="font-size:18px;font-weight:900;color:#DF1A35;">−'+_php(amt)+'</div></div>'
        +'This records the shortage as <b>utang</b> on the collector\'s account. <span style="color:#8a93a9;">You can undo it anytime.</span>',
    ok:'Charge '+_php(amt), danger:true });
  if(!_go) return;
  if(btn){ btn.disabled=true; btn.textContent='…'; }
  try{
    await _rcPatchHarvest(id, { reconcile_status:'account', recon_account:amt });
    if(row){ row.reconcile_status='account'; row.recon_by=_rcWho(); row.recon_marked_at=new Date().toISOString(); row.recon_account=amt; }
    _rcAfterRowChange(); _rcPingCache();
  }catch(e){
    toast('❌ Account not saved: '+e.message);
    if(btn){ btn.disabled=false; btn.textContent='💳 Account'; }
  }
}
async function rcClearConfirm(id, btn){
  if(btn){ btn.disabled=true; btn.textContent='…'; }
  try{
    // Undoing an AUTO mark writes 'unauto' instead of NULL: the auto-marker
    // only ever touches NULL rows, so an undone auto row stays yours — it will
    // never be re-marked behind your back. Undoing a manual OK goes back to
    // NULL (and may be auto-marked later if it qualifies — it was clean).
    const row=_rcRow(id);
    const wasAccount = row && row.reconcile_status==='account';
    const next = (row && row.reconcile_status==='auto') ? 'unauto' : null;
    await _rcPatchHarvest(id, wasAccount ? { reconcile_status:null, recon_account:null } : { reconcile_status: next });
    if(row){ row.reconcile_status = wasAccount?null:next; if(wasAccount) row.recon_account=null; }
    _rcAfterRowChange(); _rcPingCache();
  }catch(e){
    toast('❌ Undo not saved: '+e.message);
    if(btn){ btn.disabled=false; btn.textContent='✕ undo'; }
  }
}
async function rcSaveNote(id, val, inp){
  inp = inp || document.getElementById('rcnote-'+id);
  const row=_rcRow(id);
  const next=(val||'').trim();
  const prev=((row&&row.admin_notes)||'').trim();
  if(next===prev){
    if(_rcRerenderPending) rcRenderModal();
    return;
  }
  if(inp) inp.style.borderColor='#f59e0b';
  try{
    await _rcPatchHarvest(id, { admin_notes: next||null });
    if(row) row.admin_notes = next||null;
    _rcPingCache();
    const box=document.getElementById('rcnote-'+id);
    if(box){ box.style.borderColor='#16a34a'; setTimeout(()=>{ if(box) box.style.borderColor='#e5e7eb'; }, 1200); }
  }catch(e){
    const box=document.getElementById('rcnote-'+id);
    if(box) box.style.borderColor='#dc2626';
    toast('❌ Note not saved: '+e.message);
  }
  if(_rcRerenderPending) rcRenderModal();
}

let rcAllRows = [];
let rcDatesInited = false;

// Date helpers — Manila dates, not UTC (toISOString flips the day before 8am).
function _rcDstr(d){
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function _rcMarkRange(preset){
  document.querySelectorAll('.rc-rangebtn').forEach(b=>{
    const on=b.dataset.r===preset;
    b.style.background=on?'linear-gradient(135deg,#1e3cb8,#025AC6)':'#fff';
    b.style.color=on?'#fff':'#44506b';
    b.style.borderColor=on?'transparent':'#e2e8f6';
  });
}
function rcInitDates(){
  // Default = last 30 days, matching the one-fetch snapshot window, so every
  // collector's recent harvests show without extra fetching.
  const to=new Date(), from=new Date();
  from.setDate(from.getDate()-30);
  document.getElementById('rc-to').value   = _rcDstr(to);
  document.getElementById('rc-from').value = _rcDstr(from);
  _rcMarkRange('30');
  rcDatesInited = true;
}
// Quick ranges: 7D / 30D / This month / All (All = everything since the
// 2026-03-01 system epoch — outside the snapshot, so it reads live, paginated).
function rcSetRange(preset){
  const to=new Date(); let from=new Date();
  if(preset==='7') from.setDate(to.getDate()-7);
  else if(preset==='30') from.setDate(to.getDate()-30);
  else if(preset==='month') from=new Date(to.getFullYear(),to.getMonth(),1);
  else if(preset==='all') from=new Date(2026,2,1);
  document.getElementById('rc-from').value=_rcDstr(from);
  document.getElementById('rc-to').value=_rcDstr(to);
  _rcMarkRange(preset);
  rcDatesInited=true;
  rcRun();
}
// Typed a custom date → clear the preset highlight and reload.
function rcCustomRange(){
  const f=document.getElementById('rc-from').value, t=document.getElementById('rc-to').value;
  if(!f||!t) return;
  _rcMarkRange('none');
  rcRun();
}

// ── 📶 SPAWNFI SALES IN RECON (2026-12-23) ─────────────────────────────
// Switch spawn_settings.hq_recon_spawnfi (read through v_hq_switches_v1), default off → every number, label and
// button below stays exactly as before. Test link: add ?rcsfi=1 to the dashboard URL.
// On: income = Telegram + Cloud + SpawnFi (harvests.spawnfi_income, filled by the database for the same window),
// and a vendo with no sales at all reads "No sales data" instead of a surplus.
// hq_recon_spawnfi_routers = routers whose sale count is proven against coins. On any other router a short is shown
// as "🔎 Checking count": no red, no 💳 Account, because that router still reports more than the coins.
const _rcS = { on:false, ok:false, swAt:0, sitesAt:0, trusted:[], lane:{}, byId:{}, hist:{}, err:'' };
let _rcRunSeq=0;   // newest rcRun wins when two ranges are clicked quickly
function _rcSfiOn(){ return _rcS.on && _rcS.ok; }
function _rcNoTgW(){ return _rcSfiOn() ? 'no sales data' : 'no TG'; }
async function _rcSfiGet(path){
  const ctl=new AbortController(); const t=setTimeout(()=>ctl.abort(),15000);
  try{
    const r=await fetch(`${_SB}/rest/v1/${path}`,{headers:_HDR,signal:ctl.signal});
    const j=await r.json();
    if(!r.ok||!Array.isArray(j)) throw new Error((j&&(j.error||j.message))||('HTTP '+r.status));
    return j;
  } finally { clearTimeout(t); }
}
async function _rcSfiSwitch(){
  const forced=/[?&]rcsfi=1\b/.test(location.search);
  if(Date.now()-_rcS.swAt<60000) return _rcS.on;
  try{
    const m={}; (await _rcSfiGet('v_hq_switches_v1?key=in.(hq_recon_spawnfi,hq_recon_spawnfi_routers)&select=key,value')).forEach(x=>{ m[x.key]=String(x.value||'').trim().toLowerCase(); });
    _rcS.on = forced || m.hq_recon_spawnfi==='on';
    _rcS.trusted=(m.hq_recon_spawnfi_routers||'').split(',').map(s=>s.trim()).filter(Boolean);
    _rcS.swAt=Date.now();
  }catch(e){ if(!_rcS.swAt) _rcS.on=forced; }   // cannot read the switch → keep what we had (off on first load)
  return _rcS.on;
}
async function _rcSfiPrep(from,to){
  if(!(await _rcSfiSwitch())) return;
  try{
    const jobs=[];
    if(rcBypassCache || Date.now()-_rcS.sitesAt>300000) jobs.push((async()=>{
      const lane={};
      for(let off=0;;off+=1000){
        const d=await _rcSfiGet(`v_spawnfi_sites_v2?link_status=eq.linked&vendo_id=not.is.null&select=vendo_id,router_name,vlan,site_name&order=router_name,vlan&limit=1000&offset=${off}`);
        d.forEach(s=>{ (lane[s.vendo_id]=lane[s.vendo_id]||[]).push(s); });
        if(d.length<1000) break;
      }
      _rcS.lane=lane; _rcS.sitesAt=Date.now();
    })());
    // 75 days earlier too: "repeat short" needs the round before, and that one is often older than the range on screen.
    const back=new Date(Date.parse(from)-75*86400000).toISOString().slice(0,10);
    jobs.push((async()=>{
      for(let off=0;;off+=1000){
        const d=await _rcSfiGet(`harvests?harvest_date=gte.${back}&harvest_date=lte.${to}&select=id,vendo_id,harvest_date,harvested_at,coins_total,tg_income,spawnfi_income,recon_flag,recon_window_start,is_test&order=id&limit=1000&offset=${off}`);
        d.forEach(h=>{ _rcS.byId[h.id]=h; });
        if(d.length<1000) break;
      }
    })());
    await Promise.all(jobs);
    const hist={};
    Object.values(_rcS.byId).forEach(h=>{ if(h.vendo_id!=null && h.harvested_at && !h.is_test && Number(h.coins_total)>0) (hist[h.vendo_id]=hist[h.vendo_id]||[]).push(h); });
    Object.values(hist).forEach(a=>a.sort((x,y)=>Date.parse(x.harvested_at)-Date.parse(y.harvested_at)));
    _rcS.hist=hist;
    _rcS.ok=true; _rcS.err='';
  }catch(e){ _rcS.ok=false; _rcS.err=String((e&&e.message)||e); console.warn('[recon] SpawnFi sales not loaded',e); }
}
function _rcSfiTrusted(r){ return !(r.sfi_lanes||[]).length || r.sfi_lanes.every(s=>_rcS.trusted.includes(String(s.router_name).toLowerCase())); }
// Adds SpawnFi to rows that already carry Telegram / Cloud income. Pure on the rows: off → same array back, untouched.
function _rcSfiApply(rows){
  if(!_rcSfiOn()) return rows;
  // The live read has no "book harvest inside the window" list; without it Refresh live turned paused rows into deficits.
  const snapIn={}; ((window._rcSnap&&window._rcSnap.rows)||[]).forEach(x=>{ if(Array.isArray(x.book_inside)&&x.book_inside.length) snapIn[x.id]=x.book_inside; });
  rows.forEach(r=>{
    if(!r.book_inside && snapIn[r.id]) r.book_inside=snapIn[r.id];
    const lanes=(r.vendo_id!=null && _rcS.lane[r.vendo_id])||[], d=_rcS.byId[r.id]||{};
    r._tgOnly={gap:r.gap, flag:r.flag};          // what the Telegram-only screen saves; used by the write-back
    r.sfi_lanes=lanes;
    r.spawnfi_income = lanes.length && d.spawnfi_income!=null ? Number(d.spawnfi_income) : null;
    if(!r.rpc_window_start && d.recon_window_start) r.rpc_window_start=String(d.recon_window_start).slice(0,16).replace('T',' ');
    const coins=Number(r.coins_total||0);
    const total=Number(r.tg_income||0)+Number(r.cloud_income||0)+Number(r.spawnfi_income||0);
    const paused=Array.isArray(r.book_inside) && r.book_inside.length>0;
    if(!(total>0)){ r.total_income=null; r.gap=null; r.gap_pct=null; r.flag='nodata'; return; }
    r.total_income=total; r.gap=Math.round((total-coins)*100)/100;
    r.gap_pct=coins>0?Math.abs(r.gap)/coins*100:null;
    r.flag = paused ? 'paused' : Math.abs(r.gap)<=20 ? 'ok' : r.gap<0 ? 'warn' : (r.spawnfi_income>0 && !_rcSfiTrusted(r)) ? 'check' : 'alert';
    // Auto-OK is given on Telegram sales alone. Short once SpawnFi is added → it needs a person again (nothing is saved here).
    if(r.reconcile_status==='auto' && r.spawnfi_income>0 && r.gap>20 && !paused) r.reconcile_status=null;
  });
  // "repeat short" must use the previous round's new verdict, not its Telegram-only one
  const onScreen={}; rows.forEach(r=>{ onScreen[r.id]=r; });
  rows.forEach(r=>{
    const t=Date.parse(r.harvested_at||''), a=(r.vendo_id!=null && _rcS.hist[r.vendo_id])||[];
    let p=null; for(const h of a){ if(Date.parse(h.harvested_at)<t) p=h; else break; }
    if(!p) return;   // no round before it in these 75 days: keep what the snapshot says
    const live=onScreen[p.id];
    const sfi=(r.sfi_lanes||[]).length ? Number(p.spawnfi_income||0) : 0;
    const short = live ? live.flag==='alert'
      : p.recon_flag!=='paused' && Number(p.tg_income||0)+sfi-Number(p.coins_total||0)>20 && !(sfi>0 && !_rcSfiTrusted(r));
    r.prev_harvest={...(r.prev_harvest||{}), date:p.harvest_date, coins:Number(p.coins_total||0), short};
  });
  return rows;
}
function _rcSfiName(r){ return (r&&r.sfi_lanes||[]).map(s=>(s.site_name||'(no name)')+' · '+s.router_name+' VLAN '+s.vlan).join(' + '); }
// The line under the filters: what is being compared, and a plain warning when SpawnFi did not load.
function _rcSfiFormula(){
  const el=document.getElementById('rc-formula'); if(!el) return;
  if(el.dataset.v1==null) el.dataset.v1=el.innerHTML;
  if(_rcS.on && !_rcS.ok){ el.innerHTML='<b style="color:#DF1A35;">⚠ SpawnFi sales did not load — this page is counting Telegram only. Press ↻ Refresh live.</b> <span style="color:#8a93a9;">'+_rcEsc(_rcS.err)+'</span>'; return; }
  el.innerHTML=_rcSfiOn()
    ? 'Formula: <b>Telegram + SpawnFi − Coins</b> · 🔴 Deficit = coins less than sales (money may be missing) &nbsp; 🟡 Surplus = coins more than sales &nbsp; ✅ OK &nbsp; 🔎 Checking count = this SpawnFi router still counts more than the coins, so a short is not proven'
    : el.dataset.v1;
}

async function rcRun(){
  console.log('[rcRun] called');
  try {
  // Auto-set dates if not set (last 30 days)
  if(!document.getElementById('rc-from').value || !document.getElementById('rc-to').value){ rcInitDates(); }
  const from = document.getElementById('rc-from').value;
  const to   = document.getElementById('rc-to').value;
  if(!from||!to) return;
  const fromISO = from+'T00:00:00+08:00';
  const toISO   = to  +'T23:59:59+08:00';
  const el = document.getElementById('rc-content');
  document.getElementById('rc-count').textContent='';
  rcAllRows=[];
  const seq=++_rcRunSeq;
  await _rcSfiPrep(from,to);   // returns at once while the switch is off
  if(seq!==_rcRunSeq) return;  // another range was picked while SpawnFi was loading
  // Try bucket cache first
  const _RC_BUCKET = 'https://cviraqfhphhsonjmrtvu.supabase.co/storage/v1/object/public/harvest-history-cache/recon_cache.json';
  if (!rcBypassCache) try {
    const rc = await fetch(_RC_BUCKET + '?t=' + Math.floor(Date.now()/120000));
    if (rc.ok) {
      const d = await rc.json();
      window._rcSnap = d;   // packs / recons / history ride along for Statement + History (v19)
      if(Array.isArray(d.aliases)) _rcSetAliases(d.aliases);
      if(d.feed && d.feed.names) window._rcFeed = d.feed;
      if(d.packs && typeof rcStUseSnapshot==='function') rcStUseSnapshot(d);
      // Cache hit if cache window COVERS requested window (superset) — filter client-side
      const cacheCovers = d.rows && d.rows.length && d.from && d.to && d.from <= from && d.to >= to;
      if (cacheCovers) {
        // The snapshot is now FULLY PRE-COMPUTED server-side every 5 minutes
        // (write-recon-cache v14): tg_income_live, cloud_income_live, RPC
        // windows and tg_name fills are already in the file. One fetch = the
        // same rows the live path would have built with 4+ requests.
        const mapCached = row=>{
          // same orphan guard as _rcFromSaved: no TG name → no saved income
          const tgInc = row.tg_income_live!=null ? Number(row.tg_income_live)
                      : (row.tg_income!=null && row.tg_name) ? Number(row.tg_income) : null;
          const cloudInc = row.cloud_income_live!=null ? Number(row.cloud_income_live) : null;
          const totalInc = (tgInc!=null||cloudInc!=null) ? Number(tgInc||0)+Number(cloudInc||0) : null;
          const coins = Number(row.coins_total||0);
          const gap = totalInc!=null ? totalInc-coins : (row.recon_gap!=null?Number(row.recon_gap):null);
          const gap_pct = (coins>0&&gap!=null)?Math.abs(gap)/coins*100:null;
          // Rule 1/2: a BASHANG harvest inside this window that is not in the app
          // means the window really ended earlier → TG check paused, not a verdict.
          const paused = Array.isArray(row.book_inside) && row.book_inside.length>0 && gap!=null;
          const flag = paused ? 'paused' : gap==null ? 'nodata' : Math.abs(gap)<=20 ? 'ok' : gap>20 ? 'alert' : 'warn';
          return {...row,
            _saved_tg:row.tg_income, _saved_gap:row.recon_gap, _saved_flag:row.recon_flag,
            collector:row.collector||'Unknown',
            tg_income:tgInc, cloud_income:cloudInc, total_income:totalInc, gap, gap_pct, flag,
            window_estimated:false,
            route_code:row.route_code||'ADMIN',
            is_admin:!row.route_code||row.route_code.toUpperCase()==='ADMIN'||row.route_code.toUpperCase()==='MANUAL'
          };
        };
        rcAllRows = _rcSfiApply(d.rows.filter(r=>{
          const hd = r.harvest_date || '';
          return hd >= from && hd <= to;
        }).map(mapCached));
        if(Array.isArray(d.suspicious_tx)) window._rcSuspiciousTx = d.suspicious_tx;
        const age = Math.round((Date.now() - new Date(d.generated_at||0).getTime())/60000);
        rcFilter();
        // Label AFTER rcFilter — rcFilter overwrites rc-count with a plain
        // count, which is why the old "cached Xmin ago" note never showed.
        const ageEl = document.getElementById('rc-count');
        if(ageEl){
          const stale = age >= 8;
          ageEl.innerHTML = rcAllRows.length + ' harvests · '
            + '<span style="color:' + (stale ? '#b45309' : '#6b7280') + ';" title="One-fetch snapshot, rebuilt every 5 minutes with live TG + Cloud income">'
            + (stale ? '⚠ snapshot ' : '⚡ snapshot ') + age + 'min ago</span>';
        }
        // The snapshot rebuilds every 5 min, so a background live read is only
        // needed when it is unexpectedly old or empty for this range.
        if (age > 10 || !rcAllRows.length) setTimeout(()=>rcRunFresh(from,to,fromISO,toISO,el), 100);
        return;
      }
    }
  } catch(e) {}
  el.innerHTML='<div style="padding:30px;text-align:center;color:var(--mu);"><span style="display:inline-block;width:18px;height:18px;border:2px solid var(--bd);border-top-color:var(--blue);border-radius:50%;animation:spin .7s linear infinite;vertical-align:middle;margin-right:8px;"></span>Loading harvests…</div>';
  let harvestRows=[], offset=0;
  while(true){
    const r=await fetch(
      `${_SB}/rest/v1/harvests?harvest_date=gte.${from}&harvest_date=lte.${to}`+
      `&select=id,vendo_id,tg_name,sheet_name,area,coins_total,coins_free,coins_saloy,coins_old,net_collectible,spawn_share,harvested_at,harvest_date,collector,harvest_window_start,route_code,admin_notes,reconcile_status,recon_account,tg_income,recon_gap,recon_flag,recon_at`+
      `&order=harvest_date.desc&limit=1000&offset=${offset}`,
      {headers:_HDR}
    );
    const batch=await r.json();
    if(!Array.isArray(batch)||!batch.length) break;
    harvestRows.push(...batch.map(r=>({...r, actual_collector:r.collector})));
    if(batch.length<1000) break;
    offset+=1000;
  }
  if(!harvestRows.length){
    el.innerHTML='<div style="padding:30px;text-align:center;color:var(--mu);">No harvests found for this date range</div>';
    return;
  }

  // ── PHASE 1: SHOW NOW, FROM SAVED COLUMNS ──────────────────────
  // Every previous run already wrote tg_income/recon_gap onto the harvests
  // rows, so the numbers are ALREADY in the one fetch we just did. Render them
  // immediately — no spinner, no waiting on TG. Phase 2 below reads live
  // income in the background and swaps the figures in when it lands.
  const _rcFromSaved = row=>{
    // ORPHAN GUARD: a saved tg_income with no TG name behind it is leftover
    // garbage from an old run (the ₱454k "Valles" case) — never display it.
    const tgInc=(row.tg_income!=null && row.tg_name)?Number(row.tg_income):null;
    const coins=Number(row.coins_total||0);
    const gap=tgInc!=null?tgInc-coins:(row.recon_gap!=null?Number(row.recon_gap):null);
    const gap_pct=(coins>0&&gap!=null)?Math.abs(gap)/coins*100:null;
    const flag = gap==null ? 'nodata' : Math.abs(gap)<=20 ? 'ok' : gap>20 ? 'alert' : 'warn';
    return {...row,
      _saved_tg:row.tg_income, _saved_gap:row.recon_gap, _saved_flag:row.recon_flag,
      collector:row.actual_collector||row.collector||'Unknown',
      tg_income:tgInc, gap, gap_pct, flag, cloud_income:null, total_income:tgInc,
      window_estimated:false,
      route_code:row.route_code||'ADMIN',
      is_admin:!row.route_code||row.route_code.toUpperCase()==='ADMIN'||row.route_code.toUpperCase()==='MANUAL'
    };
  };
  rcAllRows=_rcSfiApply(harvestRows.map(_rcFromSaved));
  const savedAt=harvestRows.map(r=>r.recon_at).filter(Boolean).sort().pop();
  const allSaved = harvestRows.every(r=>r.recon_at && r.tg_income!=null);
  rcFilter();
  const cnt=document.getElementById('rc-count');
  // Everything already carries saved figures and nothing forced a live read →
  // done in ONE request. (↻ Refresh sets rcBypassCache and gets the live path.)
  if(allSaved && !rcBypassCache){
    if(cnt) cnt.textContent=rcAllRows.length+' harvests · saved '+(savedAt?Math.round((Date.now()-new Date(savedAt).getTime())/60000)+'min ago':'');
    return;
  }
  if(cnt) cnt.innerHTML=rcAllRows.length+' harvests · <span style="color:#b45309;">⏳ updating live…</span>';

  // ── PHASE 2: LIVE INCOME, IN THE BACKGROUND ────────────────────
  // The table from phase 1 stays on screen and usable the whole time.

  // Build tg_name map: harvest id → tg_name
  const tgMap={};
  harvestRows.forEach(r=>{ if(r.tg_name) tgMap[r.id]=r.tg_name; });

  const rpcById={};      // harvest_id -> {tg_income, audited, submitted_at, window_start}
  const rpcTgByName={};  // fallback: tg_name -> tg_income
  const cloudById={};
  const vendoTgMap={}, sheetTgMap={};
  const officeByVendo={}; // vendo_id -> [{record_date, amount}] — BASHANG office book

  // Everything phase 2 needs, fired AT THE SAME TIME (was 4+ sequential waits):
  //   1. time-aware TG income RPC   2. cloud income RPC
  //   3. vendos tg_name by id       4. vendos tg_name by sheet_name
  const noTgIds=[...new Set(harvestRows.filter(r=>!tgMap[r.id]&&r.vendo_id).map(r=>r.vendo_id))];
  const noTgNames=[...new Set(harvestRows.filter(r=>!tgMap[r.id]&&!r.vendo_id&&r.sheet_name).map(r=>r.sheet_name))];
  const jobs=[];
  // spawn_tg_recon works one month at a time (p_month). Ask it for EVERY month
  // the loaded harvests fall in, so a harvest from last month gets its own
  // window's income — not a same-name figure borrowed from this month.
  const rpcMonths=[...new Set(harvestRows.map(r=>String(r.harvest_date||'').slice(0,7)).filter(m=>/^\d{4}-\d{2}$/.test(m)))].sort().slice(-4);
  const rpcCovered=new Set();
  rpcMonths.forEach(m=>jobs.push((async()=>{
    try{
      const rr=await fetch(`${_SB}/rest/v1/rpc/spawn_tg_recon`,{method:'POST', headers:{..._HDR}, body:JSON.stringify({p_month:m})});
      let rj=await rr.json();
      // RETURNS jsonb → PostgREST wraps the array: [[{...}]]. Unwrap before use.
      if(Array.isArray(rj) && rj.length===1 && Array.isArray(rj[0])) rj = rj[0];
      else if(rj && !Array.isArray(rj) && Array.isArray(rj.spawn_tg_recon)) rj = rj.spawn_tg_recon;
      if(Array.isArray(rj)){ rpcCovered.add(m); rj.forEach(o=>{
        if(o && o.harvest_id!=null) rpcById[o.harvest_id]={tg_income:Number(o.tg_income||0),audited:!!o.audited,submitted_at:o.submitted_at||null,window_start:o.window_start||null,has_chain:!!o.has_chain};
        if(o && o.tg_name && rpcTgByName[o.tg_name]===undefined) rpcTgByName[o.tg_name]=Number(o.tg_income||0);
      }); }
    }catch(e){ console.warn('[rcRun] time-aware RPC failed',m,e); }
  })()));
  jobs.push((async()=>{
    try{
      const cr=await fetch(`${_SB}/rest/v1/rpc/spawn_cloud_recon_income`,{method:'POST', headers:{..._HDR}, body:JSON.stringify({})});
      let cj=await cr.json();
      if(Array.isArray(cj) && cj.length===1 && Array.isArray(cj[0])) cj = cj[0];
      else if(cj && !Array.isArray(cj) && Array.isArray(cj.spawn_cloud_recon_income)) cj = cj.spawn_cloud_recon_income;
      if(Array.isArray(cj)) cj.forEach(o=>{ if(o && o.harvest_id!=null) cloudById[o.harvest_id]=Number(o.cloud_income||0); });
    }catch(e){ console.warn('[rcRun] cloud income RPC failed',e); }
  })());
  for(let i=0;i<noTgIds.length;i+=200){
    const ids=noTgIds.slice(i,i+200);
    jobs.push((async()=>{
      try{
        const rv=await fetch(`${_SB}/rest/v1/vendos?id=in.(${ids.join(',')})&select=id,tg_name&limit=200`,{headers:_HDR});
        (await rv.json()).forEach(v=>{ if(v.tg_name) vendoTgMap[v.id]=v.tg_name; });
      }catch(e){}
    })());
  }
  for(let i=0;i<noTgNames.length;i+=50){
    const names=noTgNames.slice(i,i+50);
    jobs.push((async()=>{
      try{
        const rv=await fetch(`${_SB}/rest/v1/vendos?or=(${names.map(n=>`sheet_name.eq.${encodeURIComponent(n)}`).join(',')})&select=sheet_name,tg_name&limit=50`,{headers:_HDR});
        (await rv.json()).forEach(v=>{ if(v.tg_name) sheetTgMap[v.sheet_name]=v.tg_name; });
      }catch(e){}
    })());
  }
  // BASHANG office book for the window (±5 days slack for late/early encoding).
  {
    const pad=(s,n)=>{ const d=new Date(s+'T00:00:00'); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); };
    jobs.push((async()=>{
      try{
        let off=0;
        while(off<=9000){
          const r=await fetch(`${_SB}/rest/v1/office_harvest_records?vendo_id=not.is.null&record_date=gte.${pad(from,-5)}&record_date=lte.${pad(to,5)}&select=vendo_id,record_date,amount&limit=1000&offset=${off}`,{headers:_HDR});
          const d=await r.json();
          if(!Array.isArray(d)||!d.length) break;
          d.forEach(o=>{ (officeByVendo[o.vendo_id]=officeByVendo[o.vendo_id]||[]).push({record_date:o.record_date, amount:Number(o.amount||0)}); });
          if(d.length<1000) break;
          off+=1000;
        }
      }catch(e){ console.warn('[rcRun] office/BASHANG fetch failed',e); }
    })());
  }
  await Promise.all(jobs);
  harvestRows.forEach(r=>{
    if(!tgMap[r.id]&&r.vendo_id&&vendoTgMap[r.vendo_id]) tgMap[r.id]=vendoTgMap[r.vendo_id];
    if(!tgMap[r.id]&&r.sheet_name&&sheetTgMap[r.sheet_name]) tgMap[r.id]=sheetTgMap[r.sheet_name];
  });

  // NO MORE PER-WINDOW TRANSACTION FETCHES. The old fallback fired one
  // paginated /transactions query PER vendo-window the RPCs did not cover —
  // the "Fetching TG income… 40/120" storm that froze the tab. Rows the RPCs
  // do not cover simply KEEP the value saved on their harvests row by the
  // last run / nightly cron — which phase 1 is already showing.

  // Build final rows with true deficit formula
  // True deficit = TG income - (coins_total + saloy)
  rcAllRows=harvestRows.map(row=>{
    const tg=tgMap[row.id]||null;
    // Prefer per-harvest RPC data (by harvest id — no tg_name collision);
    // then tg_name fallback; then the value already saved on the harvests row.
    let tgInc=null, rpcAudited=false, rpcWinStart=null, rpcSubmit=null, rpcHasChain=true;
    const byId=rpcById[row.id];
    if(byId){
      tgInc=byId.tg_income; rpcAudited=byId.audited;
      rpcWinStart=byId.window_start; rpcSubmit=byId.submitted_at;
      rpcHasChain=byId.has_chain;
    } else if(tg && rpcCovered.has(String(row.harvest_date||'').slice(0,7))){
      // month was recomputed and this harvest has no transactions in its window → honest ₱0
      tgInc=0;
    } else if(row.tg_income!=null && tg){
      // saved fallback only when a TG name actually stands behind the value
      tgInc=Number(row.tg_income);
    }
    const coins=Number(row.coins_total||0);
    const cloudInc=cloudById[row.id]!==undefined?Number(cloudById[row.id]):null;
    // Total expected income = Telegram feed + Spawn Cloud coin drops (cloud-linked vendos).
    // Without the cloud term a migrated vendo shows a false surplus.
    const totalInc=(tgInc!=null||cloudInc!=null)?Number(tgInc||0)+Number(cloudInc||0):null;
    // coins_total already includes saloy — compare directly with total income
    const gap=totalInc!=null?totalInc-coins:null; // gap = income - coins. positive=short, negative=surplus
    const gapPct=(coins>0&&gap!=null)?Math.abs(gap)/coins*100:null;
    // OK only within ±20 pesos. Beyond that: flag by direction.
    //   gap >  20  => TG more than coins   => SHORT (coins may be missing) => 'alert'
    //   gap < -20  => coins more than TG    => SURPLUS (extra coins)         => 'warn'
    const flag = gap==null ? 'nodata'
               : Math.abs(gap)<=20 ? 'ok'
               : gap>20 ? 'alert'
               : 'warn';
    const rc=row.route_code||'ADMIN';
    const isAdmin=!row.route_code||row.route_code.toUpperCase()==='ADMIN'||row.route_code.toUpperCase()==='MANUAL';
    // Nearest BASHANG office record for this vendo within ±3 days of the
    // harvest date. The office book records the SPAWN SHARE, so it is compared
    // against spawn_share in the popup — a cross-check that still holds when
    // the TG window is wrong.
    let bashang_amount=null, bashang_date=null;
    const recs=row.vendo_id!=null?officeByVendo[row.vendo_id]:null;
    if(recs && row.harvest_date){
      const hd=Date.parse(row.harvest_date);
      let bestD=4;
      recs.forEach(o=>{
        const dd=Math.abs(Math.round((Date.parse(o.record_date)-hd)/86400000));
        if(dd<bestD){ bestD=dd; bashang_amount=o.amount; bashang_date=o.record_date; }
      });
    }
    return {...row,
      bashang_amount, bashang_date,
      _saved_tg:row.tg_income, _saved_gap:row.recon_gap, _saved_flag:row.recon_flag,
      collector:row.actual_collector||row.collector||'Unknown',
      tg_name:tg,tg_income:tgInc,cloud_income:cloudInc,total_income:totalInc,gap,gap_pct:gapPct,flag,
      rpc_audited:rpcAudited,
      rpc_window_start:rpcWinStart,
      rpc_submitted_at:rpcSubmit,
      window_estimated:false,
      route_code:rc,is_admin:isAdmin
    };
  });
  _rcSfiApply(rcAllRows);

  // Phase 2 done — swap the live figures in and clear the "updating" badge.
  rcFilter();
  const cnt2=document.getElementById('rc-count');
  if(cnt2) cnt2.textContent=rcAllRows.length+' harvests · live just now';
  // Write back ONLY rows whose figures changed. The old code PATCHed every
  // matched row on every live read — hundreds of writes per Refresh click,
  // which is what made Refresh slow and the DB busy.
  const _num=v=>v==null?null:Math.round(Number(v)*100)/100;
  // SpawnFi on: a vendo with a SpawnFi line is never written here — the database (spawn_recon_one) owns its verdict,
  // and a Telegram-only gap would overwrite it. SpawnFi on but not loaded: nothing is saved at all. Every other row saves exactly what it saved before.
  const _v1=r=>_rcSfiOn()&&r._tgOnly ? r._tgOnly : r;
  const toSave = rcAllRows.filter(r=>r.tg_income!=null && !(_rcS.on && !_rcS.ok) && !(_rcSfiOn() && (r.sfi_lanes||[]).length) && (
    _num(r.tg_income)!==_num(r._saved_tg) || _num(_v1(r).gap)!==_num(r._saved_gap) || (_v1(r).flag||null)!==(r._saved_flag||null)));
  if(toSave.length){
    (async()=>{
      for(let i=0;i<toSave.length;i+=50){
        const batch=toSave.slice(i,i+50);
        try{
          await Promise.all(batch.map(r=>
            fetch(`${_SB}/rest/v1/harvests?id=eq.${r.id}`,{
              method:'PATCH',
              headers:{..._HDR,'Prefer':'return=minimal'},
              body:JSON.stringify({tg_income:r.tg_income,recon_gap:_v1(r).gap,recon_flag:_v1(r).flag,recon_at:new Date().toISOString()})
            })
          ));
        }catch(e){}
      }
      console.log('[rcRun] background save complete:',toSave.length,'rows');
      _rcPingCache();
    })();
  }
  } catch(e) { console.error('rcRun error',e); document.getElementById('rc-content').innerHTML='<div style="padding:20px;text-align:center;color:#dc2626;">Error: '+e.message+'</div>'; }
}

let rcBypassCache = false;
async function rcRunFresh(from,to,fromISO,toISO,el){ 
  if(!window._rcSnap || !Array.isArray(window._rcSnap.aliases)) _rcLoadAliasesLive();   // live path: aliases not in snapshot yet
  rcBypassCache = true;
  rcAllRows = [];
  await rcRun();
  rcBypassCache = false;
}

// Manual "read live, ignore the cache" refresh.
//
// WHY THIS EXISTS: recon reads recon_cache.json, rebuilt hourly by cron. On a
// cache hit it only auto-refreshes in the background when the cache is >10min
// old. So an edit made 3 minutes after a rebuild keeps showing the OLD value
// for the next 7 minutes with nothing on screen saying so — which reads as
// "my change didn't save". This forces a live read on demand.
async function rcForceFresh(){
  const btn = document.getElementById('rc-refresh-btn');
  if(btn){ btn.disabled = true; btn.textContent = '⏳ Reading live…'; }
  try{
    rcBypassCache = true;
    rcAllRows = [];
    await rcRun();
  }catch(e){
    toast('Refresh failed: '+e.message);
  }finally{
    rcBypassCache = false;
    if(btn){ btn.disabled = false; btn.textContent = '↻ Refresh live'; }
  }
}

// ── Extra Telegram names on one vendo (SIM change, 2nd router on one box) ──
// spawn_tg_recon sums income under the primary name AND every alias, so the
// vendo is checked once instead of showing two half-vendos / a shared feed.
let _rcAliases = {};          // vendo_id -> [{id,tg_name,note,created_by,created_at}]
function _rcSetAliases(list){
  _rcAliases={};
  (list||[]).forEach(a=>{ (_rcAliases[a.vendo_id]=_rcAliases[a.vendo_id]||[]).push(a); });
}
function _rcAliasesOf(vendoId){ return vendoId!=null ? (_rcAliases[vendoId]||[]) : []; }
async function _rcLoadAliasesLive(){
  try{
    const r=await fetch(`${_SB}/rest/v1/vendo_tg_aliases?select=id,vendo_id,tg_name,note,created_by,created_at&order=created_at.asc&limit=2000`,{headers:_HDR});
    const d=await r.json(); if(Array.isArray(d)) _rcSetAliases(d);
  }catch(e){}
}
function _rcAliasSectionHtml(vendoId){
  const list=_rcAliasesOf(vendoId);
  if(vendoId==null) return '';
  return `<div id="rcn-alias-box" style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:14px;margin-bottom:12px;">
    <div style="font-size:12px;font-weight:600;color:#5b21b6;margin-bottom:4px;">🔗 Extra TG names (same vendo)</div>
    <div style="font-size:11px;color:#6d28d9;margin-bottom:8px;">Use when one box reports under two Telegram names (SIM / router change). Income under every name here is <b>added together</b> for this vendo's window.</div>
    <div id="rcn-alias-list">${list.length?list.map(a=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:#fff;border:1px solid #ddd6fe;border-radius:6px;margin-bottom:6px;">
        <div><b style="color:#1e293b;">${_rcEsc(a.tg_name)}</b>${a.note?`<div style="font-size:10px;color:#6b7280;">${_rcEsc(a.note)}</div>`:''}<div style="font-size:9px;color:#9ca3af;">${a.created_by?'added by '+_rcEsc(a.created_by):''}${a.created_at?' · '+String(a.created_at).slice(0,10):''}</div></div>
        <button onclick="rcnAliasRemove(${a.id},${vendoId})" style="height:26px;padding:0 10px;background:#fff;color:#DF1A35;border:1px solid #fecaca;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">✕ remove</button>
      </div>`).join(''):'<div style="font-size:11px;color:#9ca3af;margin-bottom:6px;">No extra names yet.</div>'}</div>
    <div style="display:flex;gap:6px;margin-top:4px;">
      <input id="rcn-alias-new" placeholder="Second TG name exactly as the bot reports it" autocomplete="off" style="flex:1;height:32px;padding:0 8px;border:1px solid #ddd6fe;border-radius:6px;font-size:13px;box-sizing:border-box;" onkeydown="if(event.key==='Enter'){event.preventDefault();rcnAliasAdd(${vendoId});}">
      <button onclick="rcnAliasAdd(${vendoId})" style="height:32px;padding:0 14px;background:#6d28d9;color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;">+ Add</button>
    </div>
    <span id="rcn-alias-msg" style="font-size:11px;"></span>
  </div>`;
}
function _rcAliasRefreshBox(vendoId){
  const box=document.getElementById('rcn-alias-box'); if(!box) return;
  box.outerHTML=_rcAliasSectionHtml(vendoId);
}
async function rcnAliasAdd(vendoId){
  const inp=document.getElementById('rcn-alias-new'); const msg=document.getElementById('rcn-alias-msg');
  const name=(inp?inp.value:'').trim();
  if(!name){ if(msg) msg.textContent='Type the second TG name first.'; return; }
  const primary=(document.getElementById('rcn-tg')?.value||'').trim();
  if(name.toLowerCase()===primary.toLowerCase()){ if(msg) msg.textContent='That is already the primary TG name.'; return; }
  const other=(rcAllRows||[]).find(r=>r.tg_name===name && r.vendo_id!=null && r.vendo_id!==vendoId);
  if(other && !(await askConfirm({title:'⚠ Name already in use',body:`<b>${_rcEsc(name)}</b> is the primary TG name of another vendo (<b>${_rcEsc(other.sheet_name||'?')}</b>).<br><br>Adding it here means <b>both vendos claim its income</b>.`,ok:'Add anyway',danger:true}))) return;
  if(msg) msg.textContent='Saving…';
  try{
    const r=await fetch(`${_SB}/rest/v1/vendo_tg_aliases`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json','Prefer':'return=representation'},body:JSON.stringify({vendo_id:vendoId,tg_name:name,created_by:window.__ADMIN_USER||'admin'})});
    if(!r.ok){ const t=await r.text(); throw new Error(/duplicate|unique/i.test(t)?'That name is already an alias of a vendo':'HTTP '+r.status); }
    const d=await r.json(); const a=Array.isArray(d)?d[0]:d;
    (_rcAliases[vendoId]=_rcAliases[vendoId]||[]).push(a||{id:null,vendo_id:vendoId,tg_name:name});
    _rcAliasRefreshBox(vendoId);
    toast('🔗 Alias added — income will include "'+name+'" on the next refresh');
    _rcPingCache(); _rcAfterRowChange();
  }catch(e){ if(msg) msg.textContent='❌ '+e.message; }
}
async function rcnAliasRemove(id,vendoId){
  if(!(await askConfirm({title:'Remove extra TG name',body:'Its income will no longer count for this vendo.',ok:'Remove',danger:true}))) return;
  try{
    const r=await fetch(`${_SB}/rest/v1/vendo_tg_aliases?id=eq.${id}`,{method:'DELETE',headers:_HDR});
    if(!r.ok) throw new Error('HTTP '+r.status);
    _rcAliases[vendoId]=(_rcAliases[vendoId]||[]).filter(a=>a.id!==id);
    _rcAliasRefreshBox(vendoId);
    toast('Alias removed'); _rcPingCache(); _rcAfterRowChange();
  }catch(e){ toast('❌ Could not remove: '+e.message); }
}

// 🎯 Candidates by amount: which bot names earned ≈ the coins in this window?
// Makes a link EXACT instead of guessing a name that stopped reporting.
async function rcnFindByAmount(){
  const h=window._rcnHarvestRow; const box=document.getElementById('rcn-cand-list'); if(!h||!box) return;
  const from=(h.rpc_window_start||h.harvest_window_start||h.window_start||'').slice(0,10) || (()=>{ const d=new Date(h.harvest_date); d.setDate(d.getDate()-30); return d.toISOString().slice(0,10); })();
  const to=String(h.harvest_date||'').slice(0,10);
  const coins=Number(h.coins_total||0);
  box.innerHTML='<div style="font-size:11px;color:#047857;">⏳ Scanning bot income '+from+' → '+to+'…</div>';
  try{
    const r=await fetch(`${_SB}/rest/v1/rpc/spawn_tg_candidates`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_from:from,p_to:to,p_coins:coins,p_area:h.area||null,p_q:null,p_limit:10})});
    let d=await r.json();
    if(Array.isArray(d)&&d.length===1&&Array.isArray(d[0])) d=d[0];
    if(d&&!Array.isArray(d)&&Array.isArray(d.spawn_tg_candidates)) d=d.spawn_tg_candidates;
    if(!Array.isArray(d)||!d.length){ box.innerHTML='<div style="font-size:11px;color:#9ca3af;">No bot income found in this window.</div>'; return; }
    const cur=(document.getElementById('rcn-tg')?.value||'').trim();
    const curRow=d.find(c=>c.tg_name===cur);
    let html='';
    if(cur && !curRow) html+=`<div style="font-size:11px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:6px 8px;margin-bottom:6px;">⚠ The current name <b>${_rcEsc(cur)}</b> reported <b>₱0</b> in this window — it has probably been renamed. Pick the real one below.</div>`;
    html+='<table style="width:100%;border-collapse:collapse;font-size:11.5px;"><thead><tr style="color:#6b7280;font-size:9.5px;text-transform:uppercase;letter-spacing:.05em;"><th style="text-align:left;padding:4px 6px;">TG name</th><th style="text-align:right;padding:4px 6px;">Income</th><th style="text-align:right;padding:4px 6px;">vs coins</th><th style="text-align:right;padding:4px 6px;">Tx</th><th style="text-align:left;padding:4px 6px;">Last</th><th></th></tr></thead><tbody>';
    d.forEach(c=>{
      const diff=Number(c.diff||0), ad=Math.abs(diff);
      const col=ad<=20?'#0f8c43':ad<=150?'#b45309':'#6b7280', bg=ad<=20?'#d9f7e4':ad<=150?'#fef3c7':'#f3f4f6';
      const usedOther = c.used_by && !(h.vendo_id!=null && String(c.used_by).includes('vendo '+h.vendo_id+' '));
      html+=`<tr style="border-top:1px solid #d1fae5;${c.tg_name===cur?'background:#fff;':''}">
        <td style="padding:5px 6px;"><b style="color:#1e293b;">${_rcEsc(c.tg_name)}</b>${c.tg_name===cur?' <span style="font-size:9px;color:#059669;">current</span>':''}${c.area?`<div style="font-size:9px;color:#9ca3af;">${_rcEsc(c.area)}</div>`:''}${usedOther?`<div style="font-size:9px;color:#DF1A35;">⚠ already linked to ${_rcEsc(c.used_by)}</div>`:''}</td>
        <td style="padding:5px 6px;text-align:right;font-weight:700;">${_php(c.income)}</td>
        <td style="padding:5px 6px;text-align:right;"><span style="background:${bg};color:${col};font-weight:800;padding:1px 7px;border-radius:999px;">${ad<=20?'✅ exact':(diff>0?'+':'−')+_php(ad)}</span></td>
        <td style="padding:5px 6px;text-align:right;color:#6b7280;">${c.tx}</td>
        <td style="padding:5px 6px;color:#6b7280;white-space:nowrap;">${String(c.last_tx||'').slice(5)}</td>
        <td style="padding:5px 6px;text-align:right;"><button onclick="rcnUseCandidate(${klArg(c.tg_name)})" style="height:26px;padding:0 10px;background:${ad<=20?'#059669':'#1565c0'};color:#fff;border:none;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">Use</button></td>
      </tr>`;
    });
    html+='</tbody></table>';
    box.innerHTML=html;
  }catch(e){ box.innerHTML='<div style="font-size:11px;color:#dc2626;">❌ '+_rcEsc(e.message)+'</div>'; }
}
function rcnUseCandidate(name){
  const inp=document.getElementById('rcn-tg'); if(!inp) return;
  inp.value=name;
  const res=document.getElementById('rcn-tg-results'); if(res) res.style.display='none';
  const msg=document.getElementById('rcn-msg'); if(msg){ msg.textContent='Name filled — press 💾 Save Names'; msg.style.color='#059669'; }
  inp.focus();
}
function rcShowNamesById(harvestId){
  const row=(rcAllRows||[]).find(r=>r.id===harvestId);
  if(!row){toast('Row not found');return;}
  rcShowNames(row.vendo_name||row.sheet_name||'',row.sheet_name||'',row.tg_name||'',row.area||'',row);
}
async function rcShowNames(vendoName, sheetName, tgName, area, harvestRow){
  window._rcnHarvestRow = harvestRow || null;
  // Create overlay
  let overlay = document.getElementById('rc-names-overlay');
  if(overlay) overlay.remove();
  overlay = document.createElement('div');
  overlay.id = 'rc-names-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.6);backdrop-filter:blur(5px);z-index:100002;display:flex;align-items:center;justify-content:center;padding:16px;animation:rcaFade .16s ease;';
  overlay.onclick = e => { if(e.target===overlay) overlay.remove(); };

  const matchStatus = tgName
    ? '<span style="background:#dcfce7;color:#15803d;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">✅ Matched</span>'
    : '<span style="background:#fef9c3;color:#b45309;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">⚠ Unmatched</span>';

  overlay.innerHTML = `
  <div class="rca-modal" style="background:#fff;border-radius:20px;width:90%;max-width:520px;max-height:85vh;overflow-y:auto;box-shadow:0 30px 80px rgba(13,8,55,.5);">
    <div class="rca-headwrap" style="border-radius:20px 20px 0 0;display:flex;align-items:center;justify-content:space-between;">
      <div>
        <div style="font-size:14px;font-weight:700;">${sheetName||vendoName||'—'}</div>
        <div style="font-size:11px;opacity:.8;">${area||''}</div>
      </div>
      <button class="rca-hbtn" onclick="document.getElementById('rc-names-overlay').remove()" style="width:32px;height:32px;font-size:15px;position:relative;">✕</button>
    </div>
    <div style="padding:16px;" id="rcn-body">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
        <div style="font-size:13px;font-weight:700;color:#1e293b;">Name Matching Status</div>
        ${matchStatus}
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
        <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:12px;">
          <div style="font-size:10px;font-weight:700;color:#0369a1;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">📋 Excel / Sheet Name</div>
          <div style="font-size:13px;font-weight:700;color:#0c4a6e;">${sheetName||'<span style="color:#9ca3af;font-style:italic;font-weight:400;">Not set</span>'}</div>
          ${sheetName?'<div style="font-size:10px;color:#0369a1;margin-top:4px;">Used in dashboard display</div>':''}
        </div>
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:12px;">
          <div style="font-size:10px;font-weight:700;color:#15803d;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">📡 TG Name</div>
          <div style="font-size:13px;font-weight:600;color:#14532d;">${tgName||'<span style="color:#9ca3af;font-style:italic;font-weight:400;">Not linked</span>'}</div>
          ${tgName?'<div style="font-size:10px;color:#15803d;margin-top:4px;">Used for TG income matching</div>':'<div style="font-size:10px;color:#d97706;margin-top:4px;">⚠ No TG income can be fetched</div>'}
        </div>
      </div>
      ${harvestRow&&_rcSfiOn()?`<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:12px;margin-bottom:12px;">
        <div style="font-size:10px;font-weight:700;color:#5b21b6;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">📶 SpawnFi Name</div>
        <div style="font-size:13px;font-weight:600;color:#3b0764;">${_rcEsc(_rcSfiName(harvestRow))||'<span style="color:#9ca3af;font-style:italic;font-weight:400;">Not linked</span>'}</div>
        <div style="font-size:11px;color:#44506b;margin-top:6px;">Dates compared: <b>${_rcEsc(harvestRow.rpc_window_start||harvestRow.harvest_window_start||'—')}</b> → <b>${_rcEsc(harvestRow.rpc_submitted_at||harvestRow.harvest_date||'—')}</b></div>
      </div>`:''}
      <div style="background:#f8faff;border:1px solid #e0e7ff;border-radius:10px;padding:14px;margin-bottom:12px;">
        <div style="font-size:12px;font-weight:600;color:#374151;margin-bottom:10px;">Edit Names</div>
        <div style="margin-bottom:8px;">
          <label style="font-size:11px;color:#6b7280;font-weight:500;">Excel / Sheet Name</label>
          <input id="rcn-sheet" value="${(sheetName||'').replace(/"/g,'&quot;')}" placeholder="Name from Excel file..." autocomplete="off"
            style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
        </div>
        <div style="margin-bottom:10px;">
          <label style="font-size:11px;color:#6b7280;font-weight:500;">TG Name (for income matching)</label>
          <div style="position:relative;margin-top:3px;">
            <input id="rcn-tg" value="${(tgName||'').replace(/"/g,'&quot;')}" placeholder="Search TG name..." oninput="rcnTgSearch(this.value)" autocomplete="off"
              style="width:100%;height:32px;padding:0 8px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;box-sizing:border-box;">
            <div id="rcn-tg-results" style="display:none;position:absolute;top:34px;left:0;right:0;background:#fff;border:1px solid #1565c0;border-radius:6px;max-height:160px;overflow-y:auto;z-index:10;box-shadow:0 4px 12px rgba(0,0,0,.1);"></div>
          </div>
        </div>
        <button onclick="rcnSaveNames(${JSON.stringify(vendoName).replace(/"/g,'&quot;')})" style="height:32px;padding:0 16px;background:#1565c0;color:white;border:none;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">💾 Save Names</button>
        <span id="rcn-msg" style="margin-left:10px;font-size:11px;"></span>
      </div>
      ${harvestRow?`<div id="rcn-cand-box" style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px 14px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="font-size:12px;font-weight:700;color:#065f46;">🎯 Find the TG name by amount</div>
          <div style="font-size:11px;color:#047857;flex:1;min-width:200px;">Ranks every bot name by its income in <b>this harvest's window</b> vs the <b>${_php(harvestRow.coins_total)}</b> coins — pick the one that matches.</div>
          <button onclick="rcnFindByAmount()" style="height:30px;padding:0 14px;background:#059669;color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;">Find candidates</button>
        </div>
        <div id="rcn-cand-list" style="margin-top:8px;"></div>
      </div>`:''}
      ${_rcAliasSectionHtml(harvestRow?harvestRow.vendo_id:null)}
      <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px;margin-bottom:12px;">
        <div style="font-size:12px;font-weight:600;color:#c2410c;margin-bottom:6px;">🗓 Harvest Window</div>
        <div style="font-size:11px;color:#92400e;margin-bottom:10px;">Changes reconciliation window — TG income is fetched between window start and harvest date.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <div>
            <label style="font-size:11px;color:#6b7280;font-weight:500;">Window Start</label>
            <input type="date" id="rcn-window-start" value="${(harvestRow&&harvestRow.harvest_window_start)||''}"
              style="width:100%;height:32px;padding:0 8px;border:1px solid #fed7aa;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
          </div>
          <div>
            <label style="font-size:11px;color:#6b7280;font-weight:500;">Harvest Date</label>
            <input type="date" id="rcn-harvest-date" value="${(harvestRow&&harvestRow.harvest_date)||''}"
              style="width:100%;height:32px;padding:0 8px;border:1px solid #fed7aa;border-radius:6px;font-size:13px;margin-top:3px;box-sizing:border-box;">
          </div>
        </div>
        ${harvestRow?`<div style="font-size:10px;color:#92400e;margin-bottom:8px;">Harvest ID: <b>${harvestRow.id||'—'}</b> · Collector: <b>${harvestRow.collector||'—'}</b></div>`:'<div style="font-size:10px;color:#9ca3af;margin-bottom:8px;">No harvest record linked.</div>'}
        <button onclick="rcnSaveHarvestWindow()" style="height:32px;padding:0 16px;background:#ea580c;color:white;border:none;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;">🗓 Update Harvest Window</button>
        <span id="rcn-window-msg" style="margin-left:10px;font-size:11px;"></span>
      </div>
      <div id="rcn-suggestions"></div>
    </div>
  </div>`;
  document.body.appendChild(overlay);

  // Load suggestions if unmatched
  if(!tgName && sheetName){
    const words = sheetName.split(/\s+/).filter(w=>w.length>3);
    const q = words.slice(0,2).join(' ');
    if(q){
      try{
        const r = await fetch(`${_SB}/rest/v1/vendos?tg_name=ilike.*${encodeURIComponent(q)}*&sheet_name=is.null&status=eq.active&select=id,tg_name,area,vlan&limit=5&order=tg_name.asc`,{headers:_HDR});
        const suggestions = await r.json();
        if(suggestions.length){
          const sd = document.getElementById('rcn-suggestions');
          if(sd){
            let sh = `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px;">
              <div style="font-size:12px;font-weight:600;color:#b45309;margin-bottom:8px;">💡 Possible TG matches — click to link immediately</div>`;
            suggestions.forEach(s=>{
              const safeTg = JSON.stringify(s.tg_name);
              sh += `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;background:#fff;border-radius:6px;margin-bottom:6px;border:1px solid #fde68a;">
                <div><div style="font-weight:500;color:#1e293b;">${s.tg_name}</div><div style="font-size:10px;color:#6b7280;">${s.area||''} · VLAN ${s.vlan||'—'}</div></div>
                <button onclick="rcnQuickLink(${JSON.stringify(vendoName).replace(/"/g,'&quot;')},${safeTg.replace(/"/g,'&quot;')})" style="height:28px;padding:0 14px;background:#15803d;color:#fff;border:none;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;">✅ Link & Save</button>
              </div>`;
            });
            sh += '</div>';
            sd.innerHTML = sh;
          }
        }
      }catch(e){}
    }
  }
}

let _rcnTgResults = [];
async function rcnTgSearch(q){
  const el = document.getElementById('rcn-tg-results');
  if(!el) return;
  q = (q||'').trim();
  if(!q){el.style.display='none';return;}
  el.style.display='';
  el.innerHTML='<div style="padding:8px 10px;color:var(--mu);font-size:12px;">Searching…</div>';
  try{
    const r = await fetch(`${_SB}/rest/v1/vendos?tg_name=ilike.*${encodeURIComponent(q)}*&select=tg_name,sheet_name,area&limit=20&order=tg_name.asc`,{headers:_HDR});
    _rcnTgResults = await r.json();
    if(!_rcnTgResults.length){el.innerHTML='<div style="padding:8px 10px;color:var(--mu);font-size:12px;">No matches</div>';return;}
    el.innerHTML=_rcnTgResults.map((v,i)=>`<div onclick="rcnTgPick(${i})"
      style="padding:7px 10px;cursor:pointer;border-bottom:1px solid #f3f4f6;font-size:12px;"
      onmouseover="this.style.background='#f0f7ff'" onmouseout="this.style.background=''">
      <div style="font-weight:600">${v.tg_name}</div>
      <div style="font-size:10px;color:var(--mu)">${v.sheet_name||''} · ${v.area||''}</div>
    </div>`).join('');
  }catch(e){}
}
function rcnTgPick(i){
  const v=_rcnTgResults[i]; if(!v)return;
  const inp=document.getElementById('rcn-tg');
  if(inp){inp.value=v.tg_name;}
  const el=document.getElementById('rcn-tg-results');
  if(el)el.style.display='none';
}

async function rcnSaveNames(vendoName){
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  const sheet=(document.getElementById('rcn-sheet')?.value||'').trim();
  const tg=(document.getElementById('rcn-tg')?.value||'').trim();
  const msg=document.getElementById('rcn-msg');
  const row=window._rcnHarvestRow;
  try{
    // Prefer the exact vendo_id from the harvest row (avoids wrong-duplicate match);
    // fall back to name lookup only if vendo_id is missing.
    let id = row && row.vendo_id ? row.vendo_id : null;
    if(!id){
      const r=await fetch(`${_SB}/rest/v1/vendos?select=id&limit=1&or=(tg_name.eq.${encodeURIComponent(vendoName)},sheet_name.eq.${encodeURIComponent(vendoName)})`,{headers:_HDR});
      const rows=await r.json();
      if(!rows.length){if(msg){msg.textContent='Vendo not found';msg.style.color='#dc2626';}return;}
      id=rows[0].id;
    }
    const u={};
    if(sheet) u.sheet_name=sheet;
    if(tg){ u.tg_name=tg; u.tg_match_confirmed=true; }
    const r2=await fetch(`${_SB}/rest/v1/vendos?id=eq.${id}`,{method:'PATCH',headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(u)});
    if(r2.ok){
      // ALSO update the harvests rows for this vendo — the recon table & TG-income
      // matching read from harvests, so without this the change reverts on reload.
      const hu={};
      if(sheet) hu.sheet_name=sheet;
      if(tg) hu.tg_name=tg;
      if(Object.keys(hu).length){
        try{
          await fetch(`${_SB}/rest/v1/harvests?vendo_id=eq.${id}`,{method:'PATCH',
            headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
            body:JSON.stringify(hu)});
        }catch(e){ console.error('harvests tg_name sync failed:',e); }
      }
      // Three-table rule — the collector PWA reads harvest_group_items. Without
      // this the TG name "un-does" itself in the PWA (same as rcnQuickLink).
      if(tg){
        try{
          await fetch(`${_SB}/rest/v1/harvest_group_items?vendo_id=eq.${id}`,{method:'PATCH',
            headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
            body:JSON.stringify({tg_name:tg})});
        }catch(e){ console.error('harvest_group_items tg_name sync failed:',e); }
      }
      // New/changed TG link → income basis changed → clear any AUTO marks on
      // this vendo's rows (manual OKs are kept).
      if(tg){
        try{
          await fetch(`${_SB}/rest/v1/harvests?vendo_id=eq.${id}&reconcile_status=eq.auto`,{method:'PATCH',
            headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
            body:JSON.stringify({reconcile_status:null})});
          if(Array.isArray(rcAllRows)) rcAllRows.forEach(rr=>{ if(rr.vendo_id===id&&rr.reconcile_status==='auto') rr.reconcile_status=null; });
        }catch(e){ console.error('auto-clear on relink failed:',e); }
      }
      toast('✅ Names saved!');
      htAllRows=[];
      // update local cache row so reopening shows fresh values
      if(row){ if(sheet) row.sheet_name=sheet; if(tg) row.tg_name=tg; }
      // reflect the change in the loaded recon rows and re-render immediately
      if(Array.isArray(rcAllRows)){
        rcAllRows.forEach(rr=>{ if(rr.vendo_id && row && rr.vendo_id===row.vendo_id){ if(tg) rr.tg_name=tg; if(sheet) rr.sheet_name=sheet; } });
      }
      if(msg){msg.textContent='Saved';msg.style.color='#15803d';}
      const ov=document.getElementById('rc-names-overlay'); if(ov) ov.remove();
      // Re-run reconciliation fresh so TG income re-matches the new name (skip cache).
      if(typeof rcRun==='function'){
        try{ rcBypassCache=true; await rcRun(); }
        catch(e){ if(typeof rcFilter==='function') rcFilter(); }
        finally{ rcBypassCache=false; }
      } else if(typeof rcFilter==='function'){ rcFilter(); }
    }else{
      const errText=await r2.text();
      if(msg){msg.textContent='Save failed: '+errText.slice(0,40);msg.style.color='#dc2626';}
    }
  }catch(e){if(msg){msg.textContent='Error: '+e.message;msg.style.color='#dc2626';}}
}


async function rcnSaveHarvestWindow(){
  const row=window._rcnHarvestRow;
  const msg=document.getElementById('rcn-window-msg');
  if(!row||!row.id){ if(msg){msg.textContent='No harvest record linked';msg.style.color='#dc2626';} return; }
  const ws=(document.getElementById('rcn-window-start')?.value||'').trim();
  const hd=(document.getElementById('rcn-harvest-date')?.value||'').trim();
  if(!ws&&!hd){ if(msg){msg.textContent='Enter at least one date';msg.style.color='#dc2626';} return; }
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  const u={};
  if(ws) u.harvest_window_start=ws;
  if(hd) u.harvest_date=hd;
  try{
    const r=await fetch(`${_SB}/rest/v1/harvests?id=eq.${row.id}`,{method:'PATCH',
      headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
      body:JSON.stringify(u)});
    if(r.ok){
      // The window defines the income this row was auto-checked against — an
      // AUTO-OK made on the old window no longer stands. Manual OK is kept.
      try{
        await fetch(`${_SB}/rest/v1/harvests?id=eq.${row.id}&reconcile_status=eq.auto`,{method:'PATCH',
          headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
          body:JSON.stringify({reconcile_status:null})});
        if(row.reconcile_status==='auto') row.reconcile_status=null;
        const cr2=(rcAllRows||[]).find(x=>x.id===row.id);
        if(cr2&&cr2.reconcile_status==='auto') cr2.reconcile_status=null;
      }catch(e){ console.error('auto-clear on window edit failed:',e); }
      // keep vendos.last_harvest_date in sync if harvest_date changed
      if(hd && row.vendo_id){
        await fetch(`${_SB}/rest/v1/vendos?id=eq.${row.vendo_id}`,{method:'PATCH',
          headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
          body:JSON.stringify({last_harvest_date:hd})});
      }
      // update local cache row
      Object.assign(row,u);
      const cacheRow=(rcAllRows||[]).find(x=>x.id===row.id);
      if(cacheRow) Object.assign(cacheRow,u);
      toast('✅ Harvest window updated — recalculating…');
      if(msg){msg.textContent='Saved';msg.style.color='#15803d';}
      // TG income depends on the window — re-read so the gap is not stale.
      if(typeof rcRun==='function'){
        try{ rcBypassCache=true; await rcRun(); }
        catch(e){ if(typeof rcFilter==='function') rcFilter(); }
        finally{ rcBypassCache=false; }
      }
    }else{
      const errText=await r.text();
      if(msg){msg.textContent='Failed: '+errText.slice(0,40);msg.style.color='#dc2626';}
    }
  }catch(e){ if(msg){msg.textContent='Error: '+e.message;msg.style.color='#dc2626';} }
}

async function rcnQuickLink(vendoName, tgName){
  const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return; if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}
  try{
    // Same duplicate-name hazard as rcnUnlink — do not blind-pick with limit=1.
    const r=await fetch(`${_SB}/rest/v1/vendos?select=id,sheet_name,tg_name,area&or=(tg_name.eq.${encodeURIComponent(vendoName)},sheet_name.eq.${encodeURIComponent(vendoName)})`,{headers:_HDR});
    let rows=await r.json();
    if(!Array.isArray(rows)||!rows.length){toast('Vendo not found');return;}
    let id;
    if(rows.length===1){
      id=rows[0].id;
    }else{
      rows=await rcEnrichVendoRows(rows);
      rows.sort((a,b)=>b._harvests-a._harvests);
      id=await rcPickVendo(rows, 'Link TG name to which vendo?');
      if(id===null) return;
    }
    const r2=await fetch(`${_SB}/rest/v1/vendos?id=eq.${id}`,{method:'PATCH',headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({tg_name:tgName,tg_match_confirmed:true})});
    if(r2.ok){
      // Three-table rule: vendos + harvests + harvest_group_items must all carry
      // the TG name or the change silently reverts. recon reads harvests; the
      // collector PWA reads harvest_group_items. Patching only vendos looks like
      // it worked and then "un-does" itself on the next load.
      try{
        await fetch(`${_SB}/rest/v1/harvests?vendo_id=eq.${id}`,{method:'PATCH',
          headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
          body:JSON.stringify({tg_name:tgName})});
      }catch(e){ console.error('harvests tg sync failed:',e); }
      try{
        await fetch(`${_SB}/rest/v1/harvest_group_items?vendo_id=eq.${id}`,{method:'PATCH',
          headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
          body:JSON.stringify({tg_name:tgName})});
      }catch(e){ console.error('harvest_group_items tg sync failed:',e); }
      if(Array.isArray(rcAllRows)) rcAllRows.forEach(rr=>{ if(rr.vendo_id===id) rr.tg_name=tgName; });
      toast('✅ Linked! TG name saved.');
      htAllRows=[];
      document.getElementById('rc-names-overlay')?.remove();
      if(typeof rcRun==='function'){
        try{ rcBypassCache=true; await rcRun(); }
        catch(e){ if(typeof rcFilter==='function') rcFilter(); }
        finally{ rcBypassCache=false; }
      }
    }else toast('Save failed');
  }catch(e){toast('Error: '+e.message);}
}
// ── UNLINK TG NAME ──────────────────────────────────────────────
// Clears a wrong TG link, or marks a vendo as "no TG yet" (no bot in its GC).
//
// MONEY SAFETY: this only touches NAME columns. It never writes coins_total,
// tg_income, recon_gap or any money field. An unlink makes recon show "no
// match" for that vendo — which is the honest state — it does not erase or
// alter a single peso of what was already counted.
//
// Same three-table rule as linking: vendos + harvests + harvest_group_items.
// Pick which vendo row to act on when several share a name.
//
// The old code used confirm() with a pre-chosen row: OK or Cancel, no way to
// choose the OTHER one. Worse, it preferred the first sheet_name match, which
// is often an empty legacy row. Real case: "Sugabo" exists as #761 (POLANCO,
// no TG, 0 harvests — dead) and #2865 (SINDANGAN, VLAN213, 2 harvests — live).
// It proposed #761. Clicking OK would have unlinked nothing and looked fine.
//
// This shows the evidence — area, TG name, harvest count — and lets you pick.
function rcPickVendo(rows, title){
  return new Promise(resolve=>{
    const ov=document.createElement('div');
    ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.6);backdrop-filter:blur(5px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;animation:rcaFade .16s ease;';
    const cards=rows.map(r=>{
      const dead = (r._harvests===0);
      return `<div onclick="this.closest('[data-pick]').__pick(${r.id})" style="border:2px solid ${dead?'#e7ebf4':'#025AC6'};background:${dead?'#fafbfe':'linear-gradient(135deg,#f0f6ff,#eaf3ff)'};border-radius:14px;padding:12px 14px;margin-bottom:9px;cursor:pointer;transition:.14s;box-shadow:0 1px 3px rgba(26,34,78,.06);" onmouseover="this.style.transform='translateX(4px)';this.style.boxShadow='0 6px 18px rgba(2,90,198,.2)'" onmouseout="this.style.transform='';this.style.boxShadow='0 1px 3px rgba(26,34,78,.06)'">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="font-weight:800;font-size:14px;color:#111;">#${r.id} · ${r.sheet_name||'(no sheet name)'}</div>
          ${dead?'<span style="background:#e5e7eb;color:#6b7280;font-size:9px;font-weight:800;padding:2px 7px;border-radius:99px;">EMPTY</span>'
                :'<span style="background:#025AC6;color:#fff;font-size:9px;font-weight:800;padding:2px 7px;border-radius:99px;">HAS DATA</span>'}
        </div>
        <div style="font-size:11px;color:#4b5563;margin-top:4px;line-height:1.5;">
          ${r.area?`<b>${r.area}</b> · `:''}${r._harvests} harvest${r._harvests===1?'':'s'}${r._last?` · last ${r._last}`:''}<br>
          TG: ${r.tg_name?`<span style="color:#15803d;font-weight:600;">${r.tg_name}</span>`:'<span style="color:#b45309;">none</span>'}
        </div>
      </div>`;
    }).join('');
    ov.innerHTML=`<div data-pick class="rca-modal" style="background:#fff;border-radius:20px;max-width:440px;width:100%;box-shadow:0 30px 80px rgba(13,8,55,.5);overflow:hidden;">
      <div class="rca-headwrap">
        <div style="font-size:15.5px;font-weight:900;position:relative;">${title||'Which vendo?'}</div>
        <div style="font-size:11px;opacity:.88;margin-top:2px;position:relative;">${rows.length} rows share this name — pick the right one</div>
      </div>
      <div style="padding:14px;max-height:60vh;overflow-y:auto;background:linear-gradient(180deg,#f6f8fd,#fff);">${cards}</div>
      <div style="padding:0 14px 14px;background:#fff;"><button style="width:100%;padding:10px;border:1.5px solid #e2e8f6;background:#fff;border-radius:11px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;color:#6b7280;transition:.14s;" onmouseover="this.style.background='#f6f8fd'" onmouseout="this.style.background='#fff'">Cancel</button></div>
    </div>`;
    const box=ov.querySelector('[data-pick]');
    box.__pick=(id)=>{ ov.remove(); resolve(id); };
    ov.querySelector('button').onclick=()=>{ ov.remove(); resolve(null); };
    ov.addEventListener('click',e=>{ if(e.target===ov){ ov.remove(); resolve(null); } });
    document.body.appendChild(ov);
  });
}

// Fetch harvest counts so the picker can show which row is real.
async function rcEnrichVendoRows(rows){
  const ids=rows.map(r=>r.id);
  const counts={}, lasts={};
  try{
    const r=await fetch(`${_SB}/rest/v1/harvests?vendo_id=in.(${ids.join(',')})&select=vendo_id,harvest_date&limit=1000`,{headers:_HDR});
    const d=await r.json();
    if(Array.isArray(d)) d.forEach(h=>{
      counts[h.vendo_id]=(counts[h.vendo_id]||0)+1;
      if(!lasts[h.vendo_id]||h.harvest_date>lasts[h.vendo_id]) lasts[h.vendo_id]=h.harvest_date;
    });
  }catch(e){}
  return rows.map(r=>({...r, _harvests:counts[r.id]||0, _last:lasts[r.id]||null}));
}

async function rcnUnlink(vendoName, opts){
  opts = opts || {};
  const markNoTg = !!opts.noTg;
  try{
    // DUPLICATE NAMES ARE REAL: the same name can sit on more than one vendos
    // row (e.g. an empty legacy row alongside the live one). A bare limit=1
    // would silently act on whichever came back first — often the empty one —
    // and report success while the real vendo kept its name.
    const r=await fetch(`${_SB}/rest/v1/vendos?select=id,tg_name,sheet_name,area&or=(tg_name.eq.${encodeURIComponent(vendoName)},sheet_name.eq.${encodeURIComponent(vendoName)})`,{headers:_HDR});
    let rows=await r.json();
    if(!Array.isArray(rows)||!rows.length){toast('Vendo not found');return;}
    let id;
    if(rows.length===1){
      id=rows[0].id;
    }else{
      rows=await rcEnrichVendoRows(rows);
      rows.sort((a,b)=>b._harvests-a._harvests);   // real rows first
      id=await rcPickVendo(rows, markNoTg?'Mark which as NO TG?':'Unlink which vendo?');
      if(id===null) return;
    }
    const chosen = rows.find(x=>x.id===id) || {};
    const label = markNoTg ? 'mark as NO TG NAME' : 'unlink the TG name';
    const _go=await askConfirm({
      title: markNoTg?'🚫 Mark as NO TG name':'✕ Unlink TG name',
      body: '<div style="background:#f6f8ff;border:1px solid #e3e9f8;border-radius:10px;padding:10px 12px;margin-bottom:10px;">'
          + '<div style="font-size:10px;color:#8a93a9;font-weight:800;letter-spacing:.06em;">VENDO #'+id+'</div>'
          + '<div style="font-size:14px;font-weight:900;color:#1a2250;">'+_rcEsc(chosen.sheet_name||vendoName)+'</div>'
          + (chosen.tg_name?'<div style="font-size:11px;color:#0f8c43;margin-top:2px;">🔗 '+_rcEsc(chosen.tg_name)+'</div>':'')
          + '</div>'
          + 'This will <b>'+label+'</b> for this vendo.<br><span style="color:#8a93a9;">Money figures are not touched — only the name link.</span>',
      ok: markNoTg?'Mark NO TG':'Unlink', danger:true });
    if(!_go) return;
    const pw=await askAdminPw('Enter admin password to confirm this change.'); if(pw===null)return;
    if(pw!=='101510'){markAdminPwWrong();toast('Wrong password');return;}

    const vendoPatch = markNoTg
      ? {tg_name:null, tg_match_confirmed:false, no_tg:true}
      : {tg_name:null, tg_match_confirmed:false};

    const r2=await fetch(`${_SB}/rest/v1/vendos?id=eq.${id}`,{method:'PATCH',
      headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
      body:JSON.stringify(vendoPatch)});
    if(!r2.ok){ toast('Unlink failed'); return; }

    // Clear the name everywhere it is mirrored — AND clear the recon figures
    // derived from it. tg_income/recon_gap/recon_flag were computed FROM the
    // TG match; once the match is gone they are orphaned. Leaving them behind
    // means the row keeps reconciling against income it is no longer linked to,
    // and the deficit/surplus cards keep counting it. Only NAME-DERIVED recon
    // fields are cleared here — coins_total, spawn_share and every other money
    // column the collector actually counted are never touched.
    try{
      await fetch(`${_SB}/rest/v1/harvests?vendo_id=eq.${id}`,{method:'PATCH',
        headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
        body:JSON.stringify({tg_name:null, tg_income:null, recon_gap:null, recon_flag:null, recon_at:null})});
    }catch(e){ console.error('harvests unlink sync failed:',e); }
    // An AUTO-OK that was based on this TG link no longer stands — clear it.
    // (Manual ✅ OK is your judgment and is left alone.)
    try{
      await fetch(`${_SB}/rest/v1/harvests?vendo_id=eq.${id}&reconcile_status=eq.auto`,{method:'PATCH',
        headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
        body:JSON.stringify({reconcile_status:null})});
      if(Array.isArray(rcAllRows)) rcAllRows.forEach(rr=>{ if(rr.vendo_id===id&&rr.reconcile_status==='auto') rr.reconcile_status=null; });
    }catch(e){ console.error('auto-clear on unlink failed:',e); }
    try{
      await fetch(`${_SB}/rest/v1/harvest_group_items?vendo_id=eq.${id}`,{method:'PATCH',
        headers:{..._HDR,'Content-Type':'application/json',Prefer:'return=minimal'},
        body:JSON.stringify({tg_name:null})});
    }catch(e){ console.error('harvest_group_items unlink sync failed:',e); }

    // Patch the in-memory rows so the table updates before any refetch.
    if(Array.isArray(rcAllRows)) rcAllRows.forEach(rr=>{
      if(rr.vendo_id===id){ rr.tg_name=null; rr.tg_income=null; rr.recon_gap=null; rr.recon_flag='nodata'; }
    });
    if(typeof rcFilter==='function') rcFilter();

    toast(markNoTg ? '✅ Marked: no TG name' : '✅ TG name unlinked');
    htAllRows=[];
    document.getElementById('rc-names-overlay')?.remove();

    // If the collector drill-down popup is open, refresh IT — otherwise
    // rcRun() rebuilds the table underneath while the popup keeps showing
    // the old snapshot, which reads as "my unlink did nothing".
    const openModal = document.getElementById('rc-modal');
    if(openModal && typeof rcRefreshCollector==='function'){
      const who = (Array.isArray(rcAllRows)
        ? (rcAllRows.find(rr=>rr.vendo_id===id)||{}).collector
        : null) || _rcOpenCollector;
      if(who){ await rcRefreshCollector(who); return; }
    }

    if(typeof rcRun==='function'){
      try{ rcBypassCache=true; await rcRun(); }
      catch(e){ if(typeof rcFilter==='function') rcFilter(); }
      finally{ rcBypassCache=false; }
    }
  }catch(e){toast('Error: '+e.message);}
}

function rcFilter(){
  _rcEnsureCss();
  _rcSfiFormula();
  _rcComputeSharedFeeds(rcAllRows);
  if(typeof rcMode!=='undefined' && rcMode==='statement' && typeof rcStRender==='function') rcStRender();
  const area=document.getElementById('rc-area').value;
  const col =document.getElementById('rc-collector').value;
  const rows=rcAllRows.filter(r=>{
    if(area&&r.area!==area) return false;
    if(col&&r.collector!==col) return false;
    return true;
  });

  // Populate collector dropdown
  const collectors=[...new Set(rcAllRows.map(r=>r.collector).filter(Boolean))].sort();
  const rcSel=document.getElementById('rc-collector');
  if(rcSel){
    const prev=rcSel.value;
    rcSel.innerHTML='<option value="">All collectors</option>';
    collectors.forEach(c=>{ rcSel.innerHTML+=`<option${c===prev?' selected':''}>${c}</option>`; });
  }

  document.getElementById('rc-count').textContent=rows.length+' harvests';
  const el=document.getElementById('rc-content');
  if(!rows.length){el.innerHTML='<div style="padding:20px;text-align:center;color:var(--mu);">No results</div>';return;}

  // ── Group: Collector → Date → Route → Vendos ──────────────────
  const byCollector={};
  rows.forEach(r=>{
    const c=r.collector;
    if(!byCollector[c]) byCollector[c]={rows:[],dates:{}};
    byCollector[c].rows.push(r);
    const dt=r.harvest_date||'unknown';
    if(!byCollector[c].dates[dt]) byCollector[c].dates[dt]={rows:[],routes:{}};
    byCollector[c].dates[dt].rows.push(r);
    const rc=r.route_code||'ADMIN';
    if(!byCollector[c].dates[dt].routes[rc]) byCollector[c].dates[dt].routes[rc]={rows:[],is_admin:r.is_admin};
    byCollector[c].dates[dt].routes[rc].rows.push(r);
  });

  const fmtP=v=>_php(v);
  const flagBadge=(f,est)=>{
    // Muted style for estimated (first-harvest) rows — don't present a guess as a verdict.
    if(est){
      const lbl = f==='alert'?'🔴 Short?' : f==='warn'?'🟡 Surplus?' : f==='nodata'?'🔗 needs match' : '✅ OK';
      if(f==='nodata') return '<span style="background:#e8eef7;color:#3b5b8c;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:700;">🔗 needs match</span>';
      return `<span style="background:#f1f3f5;color:#868e96;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:600;">${lbl}</span>`;
    }
    return f==='alert'
    ?'<span style="background:#fee2e2;color:#dc2626;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:700;">🔴 Short</span>'
    :f==='warn'
    ?'<span style="background:#fef9c3;color:#b45309;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:700;">🟡 Surplus</span>'
    :f==='nodata'
    ?'<span style="background:#e8eef7;color:#3b5b8c;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:700;">🔗 needs match</span>'
    :'<span style="background:#dcfce7;color:#15803d;padding:2px 6px;border-radius:10px;font-size:10px;font-weight:700;">✅ OK</span>';
  };
  const diffStr=(gap,pct)=>{
    if(gap==null) return '<span style="color:#9ca3af">—</span>';
    // gap = TG income - coins_total.  >20 TG>coins (short, red); <-20 coins>TG (surplus, amber); else OK green
    const c=gap>20?'#dc2626':gap<-20?'#b45309':'#15803d';
    const bg=gap>20?'#fee2e2':gap<-20?'#fefce8':'#dcfce7';
    return `<span style="color:${c};font-weight:700;background:${bg};padding:1px 6px;border-radius:4px;">${fmtP(Math.abs(gap))}</span>`;
  };

  let html='';
  window._rcDetail = {};  // collector -> full detail HTML for popup
  const cardData = [];
  Object.entries(byCollector).sort((a,b)=>a[0].localeCompare(b[0])).forEach(([collector,cd])=>{
    // One counting rule for card, popup header, chips and row flags (_rcStats).
    // Unmatched (no TG/Cloud income) is a naming gap, NOT missing money — it is
    // shown as "NO TG" and kept out of the coins/TG/deficit totals.
    const st=_rcStats(cd.rows);
    const colCoins=st.coins, colTG=st.tg, colGap=st.gap;
    const unmatchedN=st.unmatchedN, unmatchedCoins=st.unmatchedCoins;
    const exactN=st.exactN, surplusN=st.surplusN, deficitN=st.deficitN;
    const surplusAmt=st.surplusAmt, deficitAmt=st.deficitAmt;
    const colConfirmed=st.confirmed;
    // The popup is built on demand when opened (rcShowCollector) — not for
    // every collector on every filter change. That was the slow part.
    window._rcDetail[collector] = { rows: cd.rows, ...st };

    // build the collapsed card (redesigned — classes in #rca-css / .rcg-*)
    const initial=(collector||'?').trim().charAt(0).toUpperCase();
    // stable per-collector color from the name, from the Spawn palette
    const _pal=[['#311A8E','#025AC6'],['#025AC6','#0ea5e9'],['#C01176','#DF1A35'],['#028867','#10b981'],['#b45309','#FFB725'],['#4338ca','#7c3aed']];
    let _h=0; for(const ch of collector) _h=(_h*31+ch.charCodeAt(0))>>>0;
    const _grad=_pal[_h%_pal.length];
    const allDone = st.count>0 && colConfirmed===st.count;
    cardData.push({collector, sortKey:collector, html:`
      <div class="rcg-card" onclick="rcShowCollector('${collector.replace(/'/g,"\\'")}')">
        <div style="display:flex;align-items:center;gap:11px;margin-bottom:13px;">
          <div class="rcg-ava" style="background:linear-gradient(135deg,${_grad[0]},${_grad[1]});">${initial}</div>
          <div style="min-width:0;flex:1;">
            <div style="font-weight:900;font-size:15.5px;color:#1a2250;letter-spacing:-.01em;">${collector}</div>
            <div style="font-size:10px;color:#8a93a9;margin-top:1px;">${cd.rows.length} harvests${colConfirmed?` · ☑ ${colConfirmed} confirmed`:''}${st.autoN?` · ⚡ ${st.autoN}`:''}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px;align-items:flex-end;">
            ${deficitN?`<span class="rcg-pill" style="background:#fee2e2;color:#DF1A35;">${deficitN} DEFICIT</span>`:''}
            ${surplusN?`<span class="rcg-pill" style="background:#fef3c7;color:#b45309;">${surplusN} SURPLUS</span>`:''}
            ${st.accountN?`<span class="rcg-pill" title="Shortages charged to this collector's account in this date range" style="background:#fde8e8;color:#DF1A35;border:1px dashed #fca5a5;">💳 ${st.accountN} · ${fmtP(st.accountAmt)}</span>`:''}
            ${st.checkN?`<span class="rcg-pill" title="Sales are higher than the coins, but this SpawnFi router still counts more than the coins everywhere. Not proven short, not counted as deficit." style="background:#e0f2fe;color:#0369a1;">🔎 ${st.checkN} CHECKING COUNT</span>`:''}
            ${unmatchedN&&_rcSfiOn()?`<span class="rcg-pill" title="${unmatchedN} harvests have no Telegram and no SpawnFi sales in their dates, holding ${fmtP(unmatchedCoins)} in coins. Not counted as surplus or deficit." style="background:#e4e9fb;color:#4338ca;">${unmatchedN} NO SALES DATA</span>`:unmatchedN?`<span class="rcg-pill" title="${unmatchedN} harvests have no TG name linked, holding ${fmtP(unmatchedCoins)} in coins. Not counted as deficit — they need a TG match first." style="background:#e4e9fb;color:#4338ca;">🔗 ${unmatchedN} NO TG</span>`:''}
            ${(!deficitN&&!surplusN&&!st.checkN&&!(_rcSfiOn()&&unmatchedN===st.count))?`<span class="rcg-pill" style="background:#d9f7e4;color:#0f8c43;">✅ OK</span>`:''}
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
          <div class="rcg-tile" style="background:#eff5ff;"><div class="v" style="color:#025AC6;">${fmtP(colCoins)}</div><div class="l" style="color:#7a86a5;">Coins${unmatchedN?(_rcSfiOn()?' (with sales data)':' (matched)'):''}</div></div>
          ${_rcSfiOn()?`<div class="rcg-tile" style="background:#eef9f5;"><div class="v" style="color:#028867;">${fmtP(st.tg+st.cloud+st.sfi)}</div><div class="l" style="color:#7a86a5;">Total sales</div></div>
          <div class="rcg-tile" style="background:#edfbf3;"><div class="v" style="color:#0f8c43;">${fmtP(colTG)}</div><div class="l" style="color:#7a86a5;">Telegram</div></div>
          <div class="rcg-tile" style="background:#f3efff;"><div class="v" style="color:#5b21b6;">${fmtP(st.sfi)}</div><div class="l" style="color:#7a86a5;">SpawnFi</div>${st.cloud?`<div style="font-size:9.5px;color:#7a86a5;">+ ${fmtP(st.cloud)} Cloud</div>`:''}</div>`
          :`<div class="rcg-tile" style="background:#edfbf3;"><div class="v" style="color:#0f8c43;">${fmtP(colTG)}</div><div class="l" style="color:#7a86a5;">TG Income</div></div>`}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:7px;">
          <div class="rcg-tile" style="background:#edfbf3;"><div class="v" style="color:#0f8c43;">${exactN}</div><div class="l" style="color:#0f8c43;">✅ Exact</div></div>
          <div class="rcg-tile" style="background:#fff8e6;"><div class="v" style="color:#b45309;">${surplusN}</div><div class="l" style="color:#b45309;">🟡 Surplus</div><div style="font-size:9.5px;font-weight:800;color:#b45309;margin-top:1px;font-variant-numeric:tabular-nums;">${surplusN?fmtP(surplusAmt):'—'}</div></div>
          <div class="rcg-tile" style="background:#fff0f0;"><div class="v" style="color:#DF1A35;">${deficitN}</div><div class="l" style="color:#DF1A35;">🔴 Deficit</div><div style="font-size:9.5px;font-weight:800;color:#DF1A35;margin-top:1px;font-variant-numeric:tabular-nums;">${deficitN?fmtP(deficitAmt):'—'}</div></div>
        </div>
        <div class="rcg-foot">${allDone?'All confirmed — audit done ✓':'Tap to reconcile ›'}</div>
      </div>`});
  });

  el.innerHTML='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;">'
    + cardData.map(c=>c.html).join('') + '</div>';
  // Keep an open popup in step with the data (confirm, undo, link, unlink,
  // window edit, background cache refresh all land here).
  if(_rcOpenCollector && document.getElementById('rc-modal')) rcRenderModal();
}

// ══════════════════════════════════════════════════════════
// RECON POPUP — AUDIT MODE
// ══════════════════════════════════════════════════════════
// Built ON DEMAND for the one collector you open, always rendered from the
// live rows in rcAllRows, re-rendered after every action. Same arrangement as
// before — this version is the visual redesign (classes in #rca-css).
//
// MONEY SAFETY: nothing here writes money. Counting rules are unchanged:
//   gap = income − coins   (income = TG + Cloud)
//   |gap| ≤ 20 → EXACT · gap > 20 → DEFICIT (short) · gap < −20 → SURPLUS
// Header counts, chip counts and row flags all use that one rule.
let _rcOpenCollector = null;
let _rcView = { filter:'all', sort:'date', q:'' };
let _rcLedgerOpen = {};   // vendo key -> true when its ledger card is expanded
let _rcRerenderPending = false;
let _rcSearchT = null;

function _rcEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
// coins − income:  + = surplus (extra coins), − = short. null = no income match.
function _rcSurplus(r){ return r.gap==null ? null : -Number(r.gap); }
// TG name is linked but the bot reported ₱0 for the whole window while coins
// came in. Usually a dead bot / renamed hotspot / wrong link — not real surplus.
// 📡 Feed silent: the vendo IS linked, but its bot name has not reported since
// before this harvest's window started — the Telegram feed for it is dead, so
// "no match" / "TG ₱0" here is not a money finding. Needs the snapshot feed map.
function _rcFeedLast(name){ const f=window._rcFeed; return (f && f.names && name) ? (f.names[name]||null) : null; }
function _rcFeedSilent(r){
  if(!r.tg_name || !window._rcFeed) return false;
  if(Number(r.tg_income)>0 || Number(r.cloud_income)>0 || Number(r.spawnfi_income)>0) return false;
  const last=_rcFeedLast(r.tg_name);
  const ws=String(r.rpc_window_start||r.harvest_window_start||r.window_start||'').slice(0,10);
  if(!last) return true;                 // not seen in the last 120 days at all
  return !!ws && last < ws;              // last report is before this window began
}
// Rule 7: short this round AND short the round before, both with a clean window.
function _rcIsRepeatShort(r){ return r.flag==='alert' && !!(r.prev_harvest && r.prev_harvest.short) && !_rcFeedSilent(r) && !_rcIsSharedFeed(r); }
function _rcIsPaused(r){ return r.flag==='paused'; }
function _rcIsZeroTg(r){ return !!r.tg_name && r.tg_income===0 && !(Number(r.cloud_income)>0) && !(Number(r.spawnfi_income)>0) && Number(r.coins_total||0)>0; }
// One coin vendo cannot take >₱2,000/day. A value like that means a bad
// transaction in the feed (a parsed "total" message) or a wrong link.
// One TG name feeding MORE THAN ONE machine: every machine on that name
// claims the same income, so their gaps are double-counted and meaningless
// until the wrong one is relinked. Computed over the loaded rows.
let _rcSharedFeeds = {};
function _rcComputeSharedFeeds(rows){
  const byName={};
  (rows||[]).forEach(r=>{
    if(!r.tg_name) return;
    const key=r.vendo_id!=null?('v'+r.vendo_id):('s'+(r.sheet_name||''));
    (byName[r.tg_name]=byName[r.tg_name]||new Set()).add(key);
  });
  _rcSharedFeeds={};
  Object.keys(byName).forEach(n=>{ if(byName[n].size>1) _rcSharedFeeds[n]=byName[n].size; });
}
function _rcIsSharedFeed(r){ return !!(r.tg_name && _rcSharedFeeds[r.tg_name]); }

// A SHORT row whose window spans more than 45 days usually means a missed /
// undigitized harvest inside the window (paper era) — the TG income covers
// months while the coins are only the latest box. Not proven utang.
function _rcLongWindowShort(r){
  if(r.flag!=='alert') return false;
  const d=_rcDays(r);
  return !!d && d>45;
}
function _rcImpossible(r){
  if(r.total_income==null) return false;
  const d=_rcDays(r)||1;
  return Number(r.total_income)/d > 2000;
}
function _rcDays(r){
  const a=String(r.rpc_window_start||r.harvest_window_start||'').slice(0,10);
  const b=String(r.rpc_submitted_at||r.harvest_date||'').slice(0,10);
  if(!/^\d{4}-\d\d-\d\d$/.test(a)||!/^\d{4}-\d\d-\d\d$/.test(b)) return null;
  const d=Math.round((Date.parse(b)-Date.parse(a))/86400000);
  return d>0?d:1;
}
function _rcStats(rows){
  const s={count:rows.length, coins:0, tg:0, cloud:0, gap:0, exactN:0, surplusN:0, deficitN:0,
           surplusAmt:0, deficitAmt:0, unmatchedN:0, unmatchedCoins:0, zeroN:0, confirmed:0, autoN:0, accountN:0, accountAmt:0, pausedN:0, repeatN:0, repeatAmt:0, sfi:0, checkN:0, checkAmt:0};
  rows.forEach(r=>{
    // 'auto' counts as confirmed work done — but stays its own kind, and is
    // always reversible (undo, unlink, window edit all clear it).
    // 'account' = shortage charged to the collector's utang: handled, counted
    // separately so the amount owed is always visible.
    if(r.reconcile_status==='ok'||r.reconcile_status==='auto'||r.reconcile_status==='account') s.confirmed++;
    if(r.reconcile_status==='auto') s.autoN++;
    if(r.reconcile_status==='account'){ s.accountN++; s.accountAmt+=Number(r.recon_account!=null?r.recon_account:Math.max(0,Number(r.gap||0))); }
    if(_rcIsZeroTg(r)) s.zeroN++;
    if(r.flag==='paused'){ s.pausedN++; return; }
    if(r.gap==null){ s.unmatchedN++; s.unmatchedCoins+=Number(r.coins_total||0); return; }
    if(_rcIsRepeatShort(r)){ s.repeatN++; s.repeatAmt+=Number(r.gap); }
    s.coins+=Number(r.coins_total||0);
    s.tg+=Number(r.tg_income||0);
    s.cloud+=Number(r.cloud_income||0);
    s.sfi+=Number(r.spawnfi_income||0);
    if(r.flag==='check'){ s.checkN++; s.checkAmt+=Number(r.gap); return; }   // not a verdict: kept out of net / deficit
    s.gap+=Number(r.gap);
    const v=-Number(r.gap);
    if(Math.abs(v)<=20) s.exactN++;
    else if(v>0){ s.surplusN++; s.surplusAmt+=v; }
    else { s.deficitN++; s.deficitAmt+=-v; }
  });
  return s;
}
// BASHANG office book vs the harvest's spawn share (the book records share,
// not gross coins). ±20 tolerance, same as the recon rule.
function _rcBookState(r){
  if(r.bashang_amount==null) return 'none';
  const d=Number(r.bashang_amount)-Number(r.spawn_share||0);
  return Math.abs(d)<=20 ? 'match' : 'diff';
}
const _RC_FILTERS = [
  ['all',     'All',           r=>true],
  ['deficit', '🔴 Deficit',    r=>r.flag==='alert'],
  ['repeat',  '🔁 Repeat short', r=>_rcIsRepeatShort(r)],
  ['check',   '🔎 Checking count', r=>r.flag==='check'],
  ['paused',  '📱 Not in app',  r=>_rcIsPaused(r)],
  ['surplus', '🟡 Surplus',    r=>r.flag==='warn'],
  ['exact',   '✅ Exact',      r=>r.flag==='ok'],
  ['zero',    '⚠ TG ₱0',      r=>_rcIsZeroTg(r)],
  ['longwin', '⏳ Long window', r=>_rcLongWindowShort(r)],
  ['shared',  '🔀 Shared feed', r=>_rcIsSharedFeed(r)],
  ['nomatch', '🔗 No TG',      r=>r.flag==='nodata' && !_rcFeedSilent(r)],
  ['feed',    '📡 Feed silent', r=>_rcFeedSilent(r)],
  ['book',    '📒 Not in book', r=>_rcBookState(r)==='none'],
  ['bookdiff','📒 Book differs', r=>_rcBookState(r)==='diff'],
  ['todo',    '⏳ Needs me',    r=>r.reconcile_status!=='ok'&&r.reconcile_status!=='auto'&&r.reconcile_status!=='account'],
  ['auto',    '⚡ Auto-OK',     r=>r.reconcile_status==='auto'],
  ['account', '💳 On account', r=>r.reconcile_status==='account'],
  ['done',    '☑ Confirmed',   r=>r.reconcile_status==='ok'||r.reconcile_status==='auto'||r.reconcile_status==='account'],
];
function _rcSearchHit(r,q){
  if(!q) return true;
  return [r.sheet_name,r.tg_name,_rcSfiName(r),r.area,r.route_code,r.admin_notes,r.harvest_date].some(x=>x&&String(x).toLowerCase().includes(q));
}

// ── DESIGN SYSTEM (scoped: #rc-modal …, global: .rcg-… collector cards) ──
function _rcEnsureCss(){
  if(document.getElementById('rca-css')) return;
  const st=document.createElement('style');
  st.id='rca-css';
  st.textContent=`
  @keyframes rcaFade{from{opacity:0}to{opacity:1}}
  @keyframes rcaPop{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
  @keyframes rcaRow{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}

  .spw-rc{animation:rcaFade .16s ease;}
  .spw-rc .rca-modal{animation:rcaPop .22s cubic-bezier(.2,.9,.3,1.1);}
  .spw-rc *{-webkit-tap-highlight-color:transparent;}

  /* header */
  .spw-rc .rca-headwrap{background:linear-gradient(130deg,#311A8E 0%,#1e3cb8 45%,#025AC6 100%);color:#fff;padding:16px 20px 14px;flex-shrink:0;position:relative;overflow:hidden;}
  .spw-rc .rca-headwrap::after{content:'';position:absolute;top:-70px;right:-50px;width:230px;height:230px;border-radius:50%;background:radial-gradient(circle,rgba(255,183,37,.28),transparent 62%);pointer-events:none;}
  .spw-rc .rca-avatar{width:46px;height:46px;border-radius:15px;background:linear-gradient(135deg,#FFB725,#f59e0b);color:#311A8E;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;flex-shrink:0;box-shadow:0 6px 16px rgba(0,0,0,.25), inset 0 1px 0 rgba(255,255,255,.5);}
  .spw-rc .rca-glass{background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.22);border-radius:12px;padding:6px 12px;backdrop-filter:blur(6px);text-align:right;min-width:72px;}
  .spw-rc .rca-glass .l{font-size:9px;opacity:.78;letter-spacing:.05em;text-transform:uppercase;font-weight:700;}
  .spw-rc .rca-glass .v{font-size:14px;font-weight:800;font-variant-numeric:tabular-nums;margin-top:1px;white-space:nowrap;}
  .spw-rc .rca-stat{cursor:pointer;transition:.15s;}
  .spw-rc .rca-stat:hover{background:rgba(255,255,255,.24);transform:translateY(-1px);}
  .spw-rc .rca-hbtn{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.26);color:#fff;height:34px;border-radius:10px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;transition:.15s;backdrop-filter:blur(6px);}
  .spw-rc .rca-hbtn:hover{background:rgba(255,255,255,.3);}
  .spw-rc .rca-hbtn:disabled{opacity:.55;cursor:wait;}
  .spw-rc .rca-prog{height:5px;background:rgba(255,255,255,.22);border-radius:99px;margin-top:6px;overflow:hidden;}
  .spw-rc .rca-prog>div{height:100%;background:linear-gradient(90deg,#4ade80,#FFB725);border-radius:99px;transition:width .4s ease;}

  /* toolbar */
  .spw-rc .rca-tools{flex-shrink:0;padding:10px 16px;border-bottom:1px solid #e7ebf6;display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#fff;}
  .spw-rc .rca-chip{border:1.5px solid #e2e8f6;background:#fff;color:#44506b;border-radius:99px;padding:5px 12px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;transition:.14s;}
  .spw-rc .rca-chip b{margin-left:5px;font-variant-numeric:tabular-nums;background:#eef2fb;border-radius:99px;padding:1px 6px;font-size:10px;color:#44506b;}
  .spw-rc .rca-chip:hover{border-color:#b9c6ef;transform:translateY(-1px);box-shadow:0 2px 8px rgba(30,60,184,.1);}
  .spw-rc .rca-chip.on{background:linear-gradient(135deg,#1e3cb8,#025AC6);border-color:transparent;color:#fff;box-shadow:0 4px 12px rgba(30,60,184,.3);}
  .spw-rc .rca-chip.on b{background:rgba(255,255,255,.22);color:#fff;}
  .spw-rc .rca-chip:disabled{opacity:.35;cursor:default;transform:none;box-shadow:none;}
  .spw-rc #rca-q{padding:7px 12px;border:1.5px solid #e2e8f6;border-radius:10px;font-size:12px;font-family:inherit;width:195px;background:#f8faff;transition:.14s;outline:none;}
  .spw-rc #rca-q:focus{border-color:#025AC6;background:#fff;box-shadow:0 0 0 3px rgba(2,90,198,.12);}
  .spw-rc #rca-sort{padding:7px 10px;border:1.5px solid #e2e8f6;border-radius:10px;font-size:12px;font-weight:600;font-family:inherit;background:#f8faff;color:#44506b;cursor:pointer;outline:none;}
  .spw-rc #rca-sort:focus{border-color:#025AC6;box-shadow:0 0 0 3px rgba(2,90,198,.12);}

  /* body */
  .spw-rc #rca-body{overflow-y:auto;flex:1;background:linear-gradient(180deg,#f3f6fd, #eef2fb);scrollbar-width:thin;scrollbar-color:#c3cdeb transparent;}
  .spw-rc #rca-body::-webkit-scrollbar{width:9px;}
  .spw-rc #rca-body::-webkit-scrollbar-thumb{background:#c3cdeb;border-radius:99px;border:2px solid #f3f6fd;}
  .spw-rc .rca-day{margin-top:14px;border:1px solid #e3e9f8;border-radius:16px;background:#fff;overflow:hidden;box-shadow:0 1px 3px rgba(26,34,78,.05), 0 8px 24px -18px rgba(26,34,78,.25);}
  .spw-rc .rca-date{position:sticky;top:0;z-index:2;background:linear-gradient(90deg,#eef2ff,#f6f8ff);padding:9px 14px;display:flex;align-items:center;gap:9px;flex-wrap:wrap;border-bottom:1px solid #e3e9f8;backdrop-filter:blur(4px);}
  .spw-rc .rca-audit{flex-shrink:0;display:flex;align-items:center;gap:8px;padding:9px 14px;border-top:1px solid #e3e9f8;background:linear-gradient(90deg,#f6f8ff,#fff);box-shadow:0 -8px 20px -16px rgba(26,34,78,.4);}
  .spw-rc .rca-ab-mid{flex:1;min-width:0;line-height:1.3;}
  .spw-rc .rca-ab-btn{height:36px;padding:0 13px;border:1.5px solid #c7d2fe;border-radius:10px;background:#fff;color:#311A8E;font-size:12px;font-weight:900;cursor:pointer;font-family:inherit;white-space:nowrap;}
  .spw-rc .rca-ab-btn:disabled{opacity:.35;cursor:default;}
  .spw-rc .rca-ab-btn.ok{background:linear-gradient(135deg,#028867,#10b981);color:#fff;border-color:transparent;}
  .spw-rc .rca-ab-btn.acct{background:#fee2e2;color:#DF1A35;border-color:#fecaca;}
  .spw-rc .rca-ab-btn.next{background:linear-gradient(135deg,#311A8E,#025AC6);color:#fff;border-color:transparent;padding:0 16px;}
  .spw-rc tr.rca-cur td{background:#fffbe6 !important;box-shadow:inset 3px 0 0 #311A8E;}
  .spw-rc tr.rca-cur td:first-child{box-shadow:inset 4px 0 0 #311A8E;}
  .spw-rc .rca-keys{font-size:9.5px;color:#8a93a9;white-space:nowrap;}
  .spw-rc .rca-keys b{color:#311A8E;background:#eef2ff;border:1px solid #c7d2fe;border-radius:4px;padding:0 4px;font-weight:800;}
  @media (max-width:900px){ .spw-rc .rca-keys{display:none;} }
  .spw-rc .rca-vl-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 4px 2px;}
  .spw-rc .rca-vl-head{cursor:pointer;user-select:none;}
  .spw-rc .rca-vl-head:hover{background:linear-gradient(90deg,#e4e9fb,#eef2ff);}
  .spw-rc .rca-vl-caret{width:14px;color:#311A8E;font-weight:900;}
  .spw-rc .rca-vl{margin-top:8px;}
  .spw-rc .rca-vl.done{opacity:.62;}
  .spw-rc .rca-vl.done:hover,.spw-rc .rca-vl.done.open{opacity:1;}
  .spw-rc .rca-route{background:#fbfcff;padding:7px 14px;display:flex;align-items:center;gap:9px;flex-wrap:wrap;border-bottom:1px solid #eef1f9;}
  .spw-rc .rca-sum{margin-left:auto;font-size:11px;display:flex;gap:12px;flex-wrap:wrap;font-variant-numeric:tabular-nums;color:#44506b;}
  .spw-rc .rca-sum b{font-variant-numeric:tabular-nums;}

  /* table */
  .spw-rc table.rca{width:100%;border-collapse:collapse;font-size:11.5px;table-layout:auto;}
  .spw-rc table.rca th{padding:6px 8px;text-align:left;color:#8a93a9;font-weight:800;font-size:9px;letter-spacing:.07em;text-transform:uppercase;border-bottom:1px solid #edf0f8;background:#fafbff;white-space:nowrap;}
  .spw-rc table.rca td{padding:6px 8px;border-bottom:1px solid #f2f4fa;vertical-align:middle;white-space:nowrap;}
  .spw-rc table.rca td.rca-vcell{white-space:normal;min-width:150px;max-width:220px;}
  .spw-rc .rca-ell{display:inline-block;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom;}
  .spw-rc .rca-tgline{font-size:9px;margin-top:1px;line-height:1.3;display:flex;align-items:center;gap:4px;min-width:0;}
  .spw-rc .rca-tgline .rca-ell{max-width:150px;}
  .spw-rc .rca-win{font-size:10px;color:#8a93a9;white-space:nowrap;}
  .spw-rc .rca-win b{color:#44506b;font-weight:800;}
  .spw-rc td.rca-ccell{white-space:normal;min-width:150px;}
  .spw-rc td.rca-ccell .rca-note{width:100%;max-width:150px;margin-top:3px;display:block;}
  @media (max-width:1200px){ .spw-rc .rca-ell{max-width:120px;} .spw-rc table.rca{font-size:11px;} .spw-rc table.rca td,.spw-rc table.rca th{padding:5px 6px;} }
  .spw-rc table.rca tbody tr{transition:background .12s;animation:rcaRow .18s ease both;}
  .spw-rc table.rca tbody tr:hover{background:#f3f7ff;}
  .spw-rc table.rca .r{text-align:right;font-variant-numeric:tabular-nums;}
  .spw-rc table.rca .c{text-align:center;}
  .spw-rc tr.f-paused{background:#faf8ff;box-shadow:inset 3px 0 0 #8b5cf6;}
  .spw-rc tr.f-alert{background:#fff6f6;box-shadow:inset 3px 0 0 #DF1A35;}
  .spw-rc tr.f-alert:hover{background:#ffefef;}
  .spw-rc tr.f-warn{background:#fffcf0;box-shadow:inset 3px 0 0 #FFB725;}
  .spw-rc tr.f-warn:hover{background:#fff8e1;}
  .spw-rc tr.f-nodata{background:#f5f8fd;box-shadow:inset 3px 0 0 #93a7d4;}
  .spw-rc tr.is-done td{opacity:.55;}
  .spw-rc tr.is-done td:last-child{opacity:1;}

  /* pills + actions */
  .spw-rc .rca-pill{padding:2px 8px;border-radius:99px;font-size:10px;font-weight:800;white-space:nowrap;display:inline-block;letter-spacing:.01em;}
  .spw-rc .rca-ok{border:none;background:linear-gradient(135deg,#19b355,#0f8c43);color:#fff;padding:5px 13px;border-radius:9px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;box-shadow:0 3px 10px rgba(16,140,67,.3), inset 0 1px 0 rgba(255,255,255,.25);transition:.14s;}
  .spw-rc .rca-ok:hover{transform:translateY(-1px);box-shadow:0 5px 14px rgba(16,140,67,.4), inset 0 1px 0 rgba(255,255,255,.25);}
  .spw-rc .rca-ok:disabled{opacity:.55;cursor:wait;transform:none;}
  .spw-rc .rca-acct{border:1.5px solid #fca5a5;background:#fff5f5;color:#DF1A35;padding:4px 10px;border-radius:9px;font-size:10.5px;font-weight:800;cursor:pointer;font-family:inherit;margin-left:5px;transition:.14s;}
  .spw-rc .rca-acct:hover{background:#DF1A35;color:#fff;transform:translateY(-1px);box-shadow:0 4px 12px rgba(223,26,53,.3);}
  .spw-rc .rca-acct:disabled{opacity:.55;cursor:wait;transform:none;}
  .spw-rc .rca-undo{border:none;background:none;cursor:pointer;font-size:10.5px;color:#9aa3b8;padding:2px 5px;font-family:inherit;border-radius:6px;transition:.12s;}
  .spw-rc .rca-undo:hover{color:#DF1A35;background:#fee2e2;}
  .spw-rc .rca-note{width:100%;box-sizing:border-box;padding:4px 8px;border:1.5px solid #e9edf6;border-radius:8px;font-size:10.5px;font-family:inherit;margin-top:5px;background:#fafbff;transition:.14s;outline:none;}
  .spw-rc .rca-note:focus{border-color:#025AC6;background:#fff;box-shadow:0 0 0 3px rgba(2,90,198,.1);}
  .spw-rc .rca-link{cursor:pointer;font-weight:800;margin-left:6px;border-radius:5px;padding:0 3px;transition:.12s;}
  .spw-rc .rca-link:hover{background:#fee2e2;}
  .spw-rc .rca-iconbtn{border:none;background:#eef2fb;cursor:pointer;font-size:11px;padding:2px 5px;line-height:1.4;border-radius:7px;transition:.12s;}
  .spw-rc .rca-iconbtn:hover{background:#dbe5fa;transform:scale(1.08);}
  .spw-rc .rca-empty{padding:52px 20px;text-align:center;color:#7d879f;font-size:13px;}
  .spw-rc .rca-empty a{color:#025AC6;font-weight:800;text-decoration:none;}

  /* collector cards on the main recon tab */
  .rcg-card{background:#fff;border:1.5px solid #e2e8fa;border-radius:18px;padding:16px;cursor:pointer;transition:.16s;box-shadow:0 1px 3px rgba(26,34,78,.05);}
  .rcg-card:hover{transform:translateY(-3px);border-color:#025AC6;box-shadow:0 14px 30px -14px rgba(2,90,198,.4);}
  .rcg-ava{width:44px;height:44px;border-radius:14px;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:19px;flex-shrink:0;box-shadow:inset 0 1px 0 rgba(255,255,255,.35), 0 4px 10px rgba(26,34,78,.18);}
  .rcg-tile{border-radius:11px;padding:9px 8px;text-align:center;}
  .rcg-tile .v{font-size:14px;font-weight:900;font-variant-numeric:tabular-nums;}
  .rcg-tile .l{font-size:8px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-top:2px;}
  .rcg-pill{padding:2px 8px;border-radius:99px;font-size:10px;font-weight:800;white-space:nowrap;}
  .rcg-foot{margin-top:12px;font-size:10.5px;font-weight:800;text-align:center;border-top:1px solid #f0f3fb;padding-top:9px;background:linear-gradient(90deg,#311A8E,#025AC6);-webkit-background-clip:text;background-clip:text;color:transparent;}
  `;
  document.head.appendChild(st);
}

function _rcFlagPill(f, h){
  if(f==='paused'){
    const bi=(h&&Array.isArray(h.book_inside))?h.book_inside:[];
    const t=bi.map(b=>String(b.date).slice(5)+' ₱'+Math.round(b.amount)).join(', ');
    return `<span class="rca-pill" style="background:#ede9fe;color:#5b21b6;" title="BASHANG shows a harvest on ${_rcEsc(t)} that is not in the app. The income window really ends there, so coins vs TG is not comparable until the collector enters it in the app.">📱 book ${_rcEsc(t)} not in app</span>`;
  }
  if(f==='check') return '<span class="rca-pill" style="background:#e0f2fe;color:#0369a1;" title="Sales are higher than the coins, but this SpawnFi router counts more than the coins on most vendos. Not proven short yet.">🔎 Checking count</span>';
  if(f==='nodata' && _rcSfiOn()) return '<span class="rca-pill" style="background:#e8eef9;color:#3b5b8c;" title="No Telegram and no SpawnFi sale inside these dates">No sales data</span>';
  if(f==='alert' && h && _rcIsRepeatShort(h)) return '<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;" title="Short this round and the round before (both clean windows)">🔴 Short · 🔁 repeat</span>';
  return f==='alert' ? '<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;">🔴 Short</span>'
       : f==='warn'  ? '<span class="rca-pill" style="background:#fef3c7;color:#b45309;">🟡 Surplus</span>'
       : f==='nodata'? '<span class="rca-pill" style="background:#e8eef9;color:#3b5b8c;">🔗 needs match</span>'
       :               '<span class="rca-pill" style="background:#d9f7e4;color:#0f8c43;">✅ OK</span>';
}
// Signed money: + surplus (amber) / − short (red) / within ±20 (green).
function _rcSigned(v){
  if(v==null) return '<span style="color:#b6bdcf">—</span>';
  const c = v>20?'#b45309' : v<-20?'#DF1A35' : '#0f8c43';
  const sign = v>0?'+' : v<0?'−' : '';
  return `<b style="color:${c};font-variant-numeric:tabular-nums;">${sign}${_php(Math.abs(v))}</b>`;
}
function _rcSumHtml(rows){
  const s=_rcStats(rows);
  const net=-s.gap;
  const word = Math.abs(net)<=20 ? '' : net>0 ? ' surplus' : ' short';
  return `<span>Coins: <b>${_php(s.coins)}</b></span><span>TG: <b>${_php(s.tg)}</b></span>`
    + (_rcSfiOn()?`<span style="color:#5b21b6;">SpawnFi: <b>${_php(s.sfi)}</b></span>`:'')
    + (s.cloud?`<span style="color:#028867;">Cloud: <b>${_php(s.cloud)}</b></span>`:'')
    + `<span>Net: ${_rcSigned(net)}<span style="color:#8a93a9;">${word}</span></span>`
    + (s.unmatchedN?`<span style="color:#4338ca;" title="Coins from harvests with ${_rcSfiOn()?'no sales data':'no TG match'} — not counted above">+${_php(s.unmatchedCoins)} ${_rcNoTgW()}</span>`:'')
    + (s.checkN?`<span style="color:#0369a1;" title="Not part of Net">🔎 ${s.checkN} checking</span>`:'');
}
function _rcCountPills(rows){
  const s=_rcStats(rows);
  return (s.deficitN?`<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;">${s.deficitN} DEFICIT</span>`:'')
       + (s.surplusN?`<span class="rca-pill" style="background:#fef3c7;color:#b45309;">${s.surplusN} SURPLUS</span>`:'')
       + (s.unmatchedN?`<span class="rca-pill" style="background:#e4e9fb;color:#4338ca;">${s.unmatchedN} ${_rcNoTgW().toUpperCase()}</span>`:'')
       + (s.checkN?`<span class="rca-pill" style="background:#e0f2fe;color:#0369a1;">🔎 ${s.checkN}</span>`:'')
       + `<span class="rca-pill" style="background:${s.confirmed===s.count?'#d9f7e4':'#eef1f8'};color:${s.confirmed===s.count?'#0f8c43':'#64748b'};">☑ ${s.confirmed}/${s.count}</span>`;
}

// 📒 Bashang cell: the office amount, compared against this harvest's spawn
// share. When the TG window is wrong and income looks lacking, this is the
// office book's independent proof of what was collected.
function _rcBookCell(h){
  const st=_rcBookState(h);
  if(st==='none') return `<span style="color:#b6bdcf;font-size:10px;" title="No BASHANG office record found for this vendo within ±3 days of the harvest date">— not in book</span>`;
  const amt=Number(h.bashang_amount);
  const share=Number(h.spawn_share||0);
  const dateNote=(h.bashang_date&&h.bashang_date!==h.harvest_date)?`<div style="font-size:8.5px;color:#8a93a9;">📅 ${_rcEsc(h.bashang_date)}</div>`:'';
  if(st==='match'){
    return `<b style="color:#0f8c43;font-variant-numeric:tabular-nums;" title="BASHANG office record matches this harvest's spawn share (±₱20)">${_php(amt)} ✓</b>
      <div style="font-size:8.5px;color:#8a93a9;">= share</div>${dateNote}`;
  }
  const d=amt-share;
  return `<b style="color:#b45309;font-variant-numeric:tabular-nums;" title="BASHANG office record differs from this harvest's spawn share">${_php(amt)}</b>
    <div style="font-size:8.5px;color:#b45309;font-weight:800;">Δ ${d>0?'+':'−'}${_php(Math.abs(d))} vs share ${_php(share)}</div>${dateNote}`;
}
function _rcRowHtml(h, showCloud, flat){
  const fcls = h.flag==='alert'?'f-alert':h.flag==='warn'?'f-warn':h.flag==='nodata'?'f-nodata':h.flag==='paused'?'f-paused':'';
  const done = h.reconcile_status==='ok' || h.reconcile_status==='auto' || h.reconcile_status==='account';
  const name = h.sheet_name ? _rcEsc(h.sheet_name) : '<span style="color:#9ca3af;font-style:italic;">unmatched</span>';
  const sfiN = _rcSfiOn() ? _rcSfiName(h) : '';
  const noTg = (!h.tg_name && !sfiN) ? '<span class="rca-pill" style="background:#fef3c7;color:#b45309;font-size:9px;padding:0 6px;margin-left:5px;">no TG</span>' : '';
  const unlinkKey = h.sheet_name||h.tg_name;
  const _al=_rcAliasesOf(h.vendo_id);
  const aliasChip=_al.length?`<span class="rca-pill" style="background:#ede9fe;color:#5b21b6;font-size:8.5px;padding:0 5px;margin-left:4px;" title="Income also counted from: ${_rcEsc(_al.map(a=>a.tg_name).join(', '))}">+${_al.length} alias</span>`:'';
  const sfiLine = sfiN ? `<div class="rca-tgline" style="color:#5b21b6;"><span class="rca-ell" title="SpawnFi name: ${_rcEsc(sfiN)}">📶 ${_rcEsc(sfiN)}</span></div>` : '';
  const tgLine = (!h.tg_name && sfiN) ? '<div class="rca-tgline" style="color:#8a93a9;"><span class="rca-ell">no Telegram name</span></div>' : h.tg_name
    ? `<div class="rca-tgline" style="color:#0f8c43;"><span class="rca-ell" title="${_rcEsc(h.tg_name)}">🔗 ${_rcEsc(h.tg_name)}</span>${aliasChip}${unlinkKey?`<span class="rca-link" style="color:#DF1A35;" onclick='rcnUnlink(${klArg(unlinkKey)})' title="Unlink this TG name">✕</span>`:''}</div>`
    : `<div class="rca-tgline" style="color:#b45309;"><span class="rca-ell">⚠ no TG linked</span>${unlinkKey?`<span class="rca-link" style="color:#6b7280;" onclick='rcnUnlink(${klArg(unlinkKey)},{noTg:true})' title="Mark this vendo as having no TG name yet">🚫 none yet</span>`:''}</div>`;
  const time = h.rpc_submitted_at ? String(h.rpc_submitted_at).split(' ').slice(1).join(' ') : '';
  const ws = h.rpc_window_start || h.harvest_window_start || '—';
  const we = h.rpc_submitted_at || h.harvest_date || '—';
  const days = _rcDays(h);
  const sv = _rcSurplus(h);
  const perDay = (sv!=null && days && Math.abs(sv)>20) ? `<div style="font-size:9px;color:#8a93a9;margin-top:1px;font-variant-numeric:tabular-nums;">${_php(Math.abs(sv)/days)}/day</div>` : '';
  const zero = _rcIsSharedFeed(h) ? `<div style="font-size:9px;color:#9d174d;font-weight:800;margin-top:3px;" title="The TG name '${_rcEsc(h.tg_name)}' is linked to ${_rcSharedFeeds[h.tg_name]} different machines — each one is claiming the SAME income, so this gap is double-counted and not real. Open 🔗 and relink the wrong machine first.">🔀 shared feed — ${_rcSharedFeeds[h.tg_name]} machines</div>`
    : _rcIsZeroTg(h) ? '<div style="font-size:9px;color:#b45309;font-weight:800;margin-top:3px;" title="TG name is linked but the bot reported ₱0 for this whole window. Check the TG link / bot before treating this as surplus.">⚠ TG ₱0 — check link</div>'
    : _rcImpossible(h) ? '<div style="font-size:9px;color:#DF1A35;font-weight:800;margin-top:3px;" title="This income is more than ₱2,000 per day — impossible for one coin vendo. Usually one bad transaction in the TG feed (a parsed total message) or a wrong link. Do not treat this gap as real money before checking.">🚫 impossible income — check feed</div>'
    : _rcLongWindowShort(h) ? `<div style="font-size:9px;color:#4338ca;font-weight:800;margin-top:3px;" title="This short covers a ${_rcDays(h)}-day window. A window that long usually hides a missed or undigitized harvest in between — the TG income spans months but the coins are only the latest box. Check the paper ledger or fix the window (🔗 button) BEFORE charging this to anyone's account.">⏳ ${_rcDays(h)}-day window — history gap?</div>` : '';
  return `<tr class="${fcls}${done?' is-done':''}" data-id="${h.id}">
    <td class="rca-vcell">
      <div style="display:flex;align-items:center;gap:5px;min-width:0;"><span class="rca-ell" style="font-weight:800;color:#1a2250;" title="${_rcEsc(h.sheet_name||'')}">${name}</span>${noTg}
        <button class="rca-iconbtn" onclick="rcShowNamesById(${h.id})" title="View / edit names and harvest window">🔗</button></div>
      ${tgLine}${sfiLine}
    </td>
    <td style="color:#44506b;">${_rcEsc(h.area||'—')}</td>
    <td style="white-space:nowrap;"><b style="color:#1a2250;">${_rcEsc(h.harvest_date||'—')}</b>${time?`<div style="font-size:9px;color:#8a93a9;">🕒 ${_rcEsc(time)}</div>`:''}${flat?`<div style="font-size:9px;color:#025AC6;font-family:monospace;font-weight:700;">${_rcEsc(h.route_code||'')}</div>`:''}</td>
    <td class="rca-win" title="${_rcEsc(ws)} → ${_rcEsc(we)}">${days?`<b>${days}d</b> `:''}<span>${_rcEsc(String(ws).slice(5,10))} → ${_rcEsc(String(we).slice(5,10))}</span></td>
    <td class="r" style="font-weight:700;color:#1a2250;">${_php(h.coins_total)}</td>
    <td class="r">${_rcBookCell(h)}</td>
    <td class="r" style="color:#44506b;">${_rcFeedSilent(h)
      ? `<span class="rca-pill" style="background:#fdf2f8;color:#9d174d;font-size:9px;" title="This bot name last reported ${_rcEsc(_rcFeedLast(h.tg_name)||'never (120d)')} — nothing inside this harvest's window. The Telegram feed is down for it; not a money finding.">📡 silent${_rcFeedLast(h.tg_name)?' since '+_rcEsc(String(_rcFeedLast(h.tg_name)).slice(5)):''}</span>`
      : h.tg_income!=null?_php(h.tg_income):_rcSfiOn()?'<span style="color:#d7dcea;">—</span>':'<span style="color:#9ca3af;font-style:italic;">no match</span>'}</td>
    ${_rcSfiOn()?`<td class="r" style="color:#5b21b6;">${h.spawnfi_income!=null?_php(h.spawnfi_income):'<span style="color:#d7dcea;">—</span>'}</td>`:''}
    ${showCloud?`<td class="r" style="color:#028867;">${h.cloud_income!=null?_php(h.cloud_income):'<span style="color:#d7dcea;">—</span>'}</td>`:''}${showCloud||_rcSfiOn()?`
    <td class="r" style="font-weight:700;color:#1a2250;">${h.total_income!=null?_php(h.total_income):'<span style="color:#d7dcea;">—</span>'}</td>`:''}
    <td class="r" style="white-space:nowrap;">${h.flag==='check'?`<b style="color:#0369a1;font-variant-numeric:tabular-nums;" title="Sales are this much higher than the coins — not proven short">−${_php(Math.abs(sv))}</b>`:_rcSigned(sv)+perDay}</td>
    <td class="c">${_rcFlagPill(h.flag,h)}${zero}</td>
    <td class="rca-ccell">
      ${h.reconcile_status==='ok'
        ? `<span class="rca-pill" style="background:#d9f7e4;color:#0f8c43;" title="${h.recon_by?'Confirmed by '+_rcEsc(h.recon_by):''}${h.recon_marked_at?' · '+_rcEsc(String(h.recon_marked_at).slice(0,16).replace('T',' ')):''}">☑ Confirmed${h.recon_by?` <span style="opacity:.75;font-weight:600;">· ${_rcEsc(h.recon_by)}</span>`:''}</span><button class="rca-undo" onclick="rcClearConfirm(${h.id},this)" title="Undo confirm">✕ undo</button>`
        : h.reconcile_status==='auto'
        ? `<span class="rca-pill" style="background:#e0f2fe;color:#0369a1;" title="Auto-confirmed by the system: real TG chain, gap within ±₱20, BASHANG book agrees or absent. You can still unlink the TG name or edit the window — doing so removes this mark.">⚡ Auto-OK</span><button class="rca-undo" onclick="rcClearConfirm(${h.id},this)" title="Remove auto-OK — the row goes back to ⏳ Needs me and will NOT be auto-marked again">✕ undo</button>`
        : h.reconcile_status==='account'
        ? `<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;" title="Shortage charged to ${_rcEsc(h.collector||'the collector')}'s account${h.recon_by?' by '+_rcEsc(h.recon_by):''}${h.recon_marked_at?' · '+_rcEsc(String(h.recon_marked_at).slice(0,16).replace('T',' ')):''}">💳 On account · ${_php(h.recon_account!=null?h.recon_account:Math.max(0,Number(h.gap||0)))}${h.recon_by?` <span style="opacity:.75;font-weight:600;">· ${_rcEsc(h.recon_by)}</span>`:''}</span><button class="rca-undo" onclick="rcClearConfirm(${h.id},this)" title="Remove from account — the row goes back to ⏳ Needs me">✕ undo</button>`
        : `<button class="rca-ok" onclick="rcConfirmRow(${h.id},this)">✅ OK</button>${(_rcSurplus(h)!=null&&_rcSurplus(h)<-20&&h.flag!=='check')?`<button class="rca-acct" onclick="rcAccountRow(${h.id},this)" title="Charge this shortage to ${_rcEsc(h.collector||'the collector')}'s account (utang) — the amount is fixed at today's figure and can be undone">💳 Account</button>`:''}`}
      <input id="rcnote-${h.id}" class="rca-note" placeholder="note…" value="${_rcEsc(h.admin_notes)}"
        onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}" onblur="rcSaveNote(${h.id},this.value,this)">
    </td>
  </tr>`;
}

function _rcTable(rows, showCloud, flat){
  return `<div style="overflow-x:auto;"><table class="rca"><thead><tr>
    <th>Vendo</th><th>Area</th><th>Harvested</th><th>Window</th>
    <th class="r">Coins</th><th class="r" title="BASHANG office book — records the SPAWN SHARE. Compared against this harvest's spawn share, not gross coins.">📒 Bashang</th><th class="r">${_rcSfiOn()?'Telegram':'TG Income'}</th>
    ${_rcSfiOn()?'<th class="r" style="color:#5b21b6;">📶 SpawnFi</th>':''}${showCloud?'<th class="r" style="color:#028867;">☁ Cloud</th>':''}${showCloud||_rcSfiOn()?`<th class="r">${_rcSfiOn()?'Total sales':'Total Income'}</th>`:''}
    <th class="r" title="Coins minus income. + = extra coins (surplus), − = coins short">Coins − Income</th>
    <th class="c">Flag</th><th>Confirm / Note</th>
  </tr></thead><tbody>${rows.map(h=>_rcRowHtml(h,showCloud,flat)).join('')}</tbody></table></div>`;
}

function _rcVisibleRows(all){
  const f=(_RC_FILTERS.find(x=>x[0]===_rcView.filter)||_RC_FILTERS[0])[2];
  const q=(_rcView.q||'').trim().toLowerCase();
  return all.filter(r=>f(r) && _rcSearchHit(r,q));
}

function _rcRenderHead(d, collector){
  const s=_rcStats(d.rows);
  const pct = s.count ? Math.round(s.confirmed/s.count*100) : 0;
  const head=document.getElementById('rca-head'); if(!head) return;
  head.innerHTML=`
    <div class="rca-avatar">${_rcEsc((collector||'?').trim().charAt(0).toUpperCase())}</div>
    <div style="min-width:160px;position:relative;">
      <div style="font-size:19px;font-weight:900;letter-spacing:-.01em;">${_rcEsc(collector)}</div>
      <div style="font-size:11px;opacity:.9;margin-top:1px;">${s.count} harvests · ☑ ${s.confirmed} confirmed (${pct}%)${s.autoN?` · ⚡ ${s.autoN} auto`:''}</div>
      <div class="rca-prog"><div style="width:${pct}%;"></div></div>
    </div>
    <div style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;position:relative;">
      <div class="rca-glass"><div class="l">Coins</div><div class="v">${_php(s.coins)}</div></div>
      <div class="rca-glass"><div class="l">${_rcSfiOn()?'Telegram':'TG Income'}</div><div class="v">${_php(s.tg)}</div></div>
      ${_rcSfiOn()?`<div class="rca-glass"><div class="l">📶 SpawnFi</div><div class="v">${_php(s.sfi)}</div></div>`:''}
      ${s.cloud?`<div class="rca-glass"><div class="l">☁ Cloud</div><div class="v">${_php(s.cloud)}</div></div>`:''}
      <div class="rca-glass rca-stat" onclick="rcSetView('filter','exact')" title="Show exact rows"><div class="l">✅ Exact</div><div class="v">${s.exactN}</div></div>
      <div class="rca-glass rca-stat" onclick="rcSetView('filter','surplus')" title="Show surplus rows"><div class="l">🟡 Surplus</div><div class="v">${s.surplusN}${s.surplusN?` · ${_php(s.surplusAmt)}`:''}</div></div>
      <div class="rca-glass rca-stat" onclick="rcSetView('filter','deficit')" title="Show deficit rows"><div class="l">🔴 Deficit</div><div class="v">${s.deficitN}${s.deficitN?` · ${_php(s.deficitAmt)}`:''}</div></div>
      ${s.checkN?`<div class="rca-glass rca-stat" onclick="rcSetView('filter','check')" title="Sales higher than coins on a SpawnFi router whose count is not proven yet"><div class="l">🔎 Checking</div><div class="v">${s.checkN}</div></div>`:''}
      ${s.accountN?`<div class="rca-glass rca-stat" onclick="rcSetView('filter','account')" title="Shortages charged to this collector's account in this date range"><div class="l">💳 Account</div><div class="v">${s.accountN} · ${_php(s.accountAmt)}</div></div>`:''}
      <button class="rca-hbtn" style="width:34px;" onclick="rcNextCollector(-1)" title="Previous collector (Shift+← or [)">‹</button>
      <button class="rca-hbtn" style="width:34px;" onclick="rcNextCollector(1)" title="Next collector (Shift+→ or ])">›</button>
      <button id="rc-modal-refresh" class="rca-hbtn" style="padding:0 13px;" onclick='rcRefreshCollector(${klArg(collector)})' title="Re-read live from the database — use after linking or unlinking a TG name">↻ Refresh</button>
      <button class="rca-hbtn" style="width:34px;font-size:16px;" onclick="rcCloseCollector()" title="Close (Esc)">✕</button>
    </div>`;
}

function _rcRenderChips(d){
  const box=document.getElementById('rca-chips'); if(!box) return;
  const q=(_rcView.q||'').trim().toLowerCase();
  const base=d.rows.filter(r=>_rcSearchHit(r,q));
  box.innerHTML=_RC_FILTERS.filter(f=>f[0]!=='check'||_rcSfiOn()).map(([k,label,fn])=>{
    if(k==='nomatch'&&_rcSfiOn()) label='No sales data';
    const n=base.filter(fn).length;
    const on=_rcView.filter===k;
    return `<button class="rca-chip${on?' on':''}" ${(!n&&!on&&k!=='all')?'disabled':''} onclick="rcSetView('filter','${k}')">${label}<b>${n}</b></button>`;
  }).join('');
}

function _rcRenderBody(d){
  const body=document.getElementById('rca-body'); if(!body) return;
  const _top=body.scrollTop;
  try{ _rcRenderBodyInner(d,body); } finally { body.scrollTop=_top; }
}
function _rcRenderBodyInner(d,body){
  const rows=_rcVisibleRows(d.rows);
  const showCloud=d.rows.some(r=>r.cloud_income!=null);
  if(!rows.length){
    body.innerHTML=`<div class="rca-empty">🎉 Nothing here for this filter.${_rcView.filter!=='all'||_rcView.q?` <a href="#" onclick="rcSetView('reset');return false;">Show all</a>`:''}</div>`;
    return;
  }
  if(_rcView.sort==='gap'){
    // Flat audit list: biggest money difference first, unmatched last.
    const sorted=rows.slice().sort((a,b)=>{
      const av=a.gap==null?-1:Math.abs(a.gap), bv=b.gap==null?-1:Math.abs(b.gap);
      return bv-av;
    });
    body.innerHTML=`<div style="padding:12px 14px;"><div class="rca-day" style="margin-top:0;">${_rcTable(sorted,showCloud,true)}</div></div>`;
    return;
  }
  if(_rcView.sort==='vendo'){
    body.innerHTML=_rcLedgerHtml(rows,showCloud);
    return;
  }
  // By date → route
  const byDate={};
  rows.forEach(r=>{ const dt=r.harvest_date||'unknown'; (byDate[dt]=byDate[dt]||[]).push(r); });
  let html='<div style="padding:0 14px 14px;">';
  Object.keys(byDate).sort((a,b)=>b.localeCompare(a)).forEach(dt=>{
    const dRows=byDate[dt];
    const byRoute={};
    dRows.forEach(r=>{ const rc=r.route_code||'ADMIN'; (byRoute[rc]=byRoute[rc]||[]).push(r); });
    html+=`<div class="rca-day">
      <div class="rca-date"><span style="font-size:12.5px;font-weight:900;color:#311A8E;">📅 ${_rcEsc(dt)}</span>
        <span style="font-size:11px;color:#8a93a9;">${dRows.length} vendo${dRows.length===1?'':'s'}</span>${_rcCountPills(dRows)}
        <div class="rca-sum">${_rcSumHtml(dRows)}</div></div>`;
    Object.keys(byRoute).sort().forEach(rc=>{
      const rRows=byRoute[rc];
      const isAdmin=rRows[0]&&rRows[0].is_admin;
      html+=`<div class="rca-route"><span style="font-family:monospace;font-size:12px;font-weight:800;color:#025AC6;">🧾 ${_rcEsc(rc)}</span>
        ${isAdmin?'<span class="rca-pill" style="background:#fef3c7;color:#b45309;font-size:9px;">🔧 Admin</span>':'<span class="rca-pill" style="background:#e7f1ff;color:#025AC6;font-size:9px;">📱 PWA</span>'}
        <span style="font-size:11px;color:#8a93a9;">${rRows.length} vendo${rRows.length===1?'':'s'}</span>
        <div class="rca-sum">${_rcSumHtml(rRows)}</div></div>
        ${_rcTable(rRows,showCloud,false)}`;
    });
    html+='</div>';
  });
  html+='</div>';
  body.innerHTML=html;
}


// ══════════════════════════════════════════════════════════
// 📒 VENDO LEDGER — one card per vendo, all its harvests inside, passbook
// style. Same rows / buttons / filters as the date view; only the grouping
// changes. Vendos with work left sort first; fully confirmed ones sink and
// grey out. Cards are collapsed unless a filter/search is active.
// ══════════════════════════════════════════════════════════
function _rcVendoKey(r){ return r.vendo_id!=null ? 'v'+r.vendo_id : 's'+String(r.sheet_name||'unmatched').toLowerCase(); }
function _rcLedgerGroups(rows){
  const by={};
  rows.forEach(r=>{ const k=_rcVendoKey(r); (by[k]=by[k]||{key:k,rows:[]}).rows.push(r); });
  const todo=_RC_FILTERS.find(f=>f[0]==='todo')[2];
  const out=Object.values(by).map(g=>{
    g.rows.sort((a,b)=>String(b.harvest_date||'').localeCompare(String(a.harvest_date||'')));
    g.st=_rcStats(g.rows);
    g.todo=g.rows.filter(todo).length;
    g.net=-g.st.gap;
    const last=g.rows[0];
    g.name=last.sheet_name||'';
    g.area=last.area||'';
    g.routes=[...new Set(g.rows.map(r=>r.route_code||'ADMIN'))];
    g.collectors=[...new Set(g.rows.map(r=>r.collector).filter(Boolean))];
    g.done=g.st.count>0 && g.st.confirmed===g.st.count;
    return g;
  });
  // work first: most pending rows, then biggest money difference; done last
  out.sort((a,b)=> (b.todo-a.todo) || (Math.abs(b.net)-Math.abs(a.net)) || a.name.localeCompare(b.name));
  return out;
}
function _rcLedgerHtml(rows, showCloud){
  const groups=_rcLedgerGroups(rows);
  const forceOpen = _rcView.filter!=='all' || !!(_rcView.q||'').trim();
  const pending=groups.filter(g=>!g.done).length;
  let html=`<div style="padding:0 14px 14px;">
    <div class="rca-vl-bar">
      <span style="font-weight:900;color:#311A8E;">📒 ${groups.length} vendo${groups.length===1?'':'s'}</span>
      <span style="color:#8a93a9;font-size:11px;">${pending} need work · ${groups.length-pending} all confirmed</span>
      <span style="margin-left:auto;display:flex;gap:6px;">
        <button class="rca-chip" onclick="rcLedgerAll(true)">Expand all</button>
        <button class="rca-chip" onclick="rcLedgerAll(false)">Collapse all</button>
      </span>
    </div>`;
  groups.forEach(g=>{
    const open = forceOpen || !!_rcLedgerOpen[g.key];
    const s=g.st;
    const netWord = Math.abs(g.net)<=20 ? '' : g.net>0 ? ' surplus' : ' short';
    const name = g.name ? _rcEsc(g.name) : '<span style="color:#9ca3af;font-style:italic;">unmatched</span>';
    html+=`<div class="rca-day rca-vl${g.done?' done':''}${open?' open':''}" data-vkey="${_rcEsc(g.key)}">
      <div class="rca-date rca-vl-head" onclick="rcLedgerToggle(${klArg(g.key)})" title="${open?'Collapse':'Expand'} this vendo's harvests">
        <span class="rca-vl-caret">${open?'▾':'▸'}</span>
        <span style="font-size:12.5px;font-weight:900;color:#1a2250;">${name}</span>
        <span style="font-size:10.5px;color:#44506b;">${_rcEsc(g.area)}</span>
        <span style="font-family:monospace;font-size:10px;font-weight:800;color:#025AC6;">${_rcEsc(g.routes.join(' · '))}</span>
        <span style="font-size:11px;color:#8a93a9;">${s.count} harvest${s.count===1?'':'s'}</span>
        ${g.todo?`<span class="rca-pill" style="background:#ede9fe;color:#4338ca;">⏳ ${g.todo} needs me</span>`:''}
        ${_rcCountPills(g.rows)}
        <div class="rca-sum">${_rcSumHtml(g.rows)}</div>
      </div>
      ${open?_rcTable(g.rows,showCloud,true):''}
    </div>`;
  });
  html+='</div>';
  return html;
}
function rcLedgerToggle(key){
  _rcLedgerOpen[key]=!_rcLedgerOpen[key];
  const d=(window._rcDetail||{})[_rcOpenCollector]; if(!d) return;
  _rcRenderBody(d);   // keeps the popup's scroll — only the body re-renders
}
function rcLedgerAll(open){
  const d=(window._rcDetail||{})[_rcOpenCollector]; if(!d) return;
  _rcLedgerOpen={};
  if(open) _rcLedgerGroups(_rcVisibleRows(d.rows)).forEach(g=>{ _rcLedgerOpen[g.key]=true; });
  _rcRenderBody(d);
}

// Re-render the open popup from live rows. Keeps scroll position. If you are
// typing a note, waits until you leave the box so your typing is never lost.
function rcRenderModal(opts){
  opts=opts||{};
  const collector=_rcOpenCollector;
  if(!collector || !document.getElementById('rc-modal')) return;
  const ae=document.activeElement;
  if(!opts.force && ae && ae.classList && ae.classList.contains('rca-note') && document.getElementById('rc-modal').contains(ae)){
    _rcRerenderPending=true; return;
  }
  _rcRerenderPending=false;
  const d=(window._rcDetail||{})[collector];
  if(!d){
    const body=document.getElementById('rca-body');
    if(body) body.innerHTML='<div class="rca-empty">No rows for this collector in the current date / area filter.</div>';
    return;
  }
  const body=document.getElementById('rca-body');
  const top=body?body.scrollTop:0;
  _rcRenderHead(d, collector);
  _rcRenderChips(d);
  _rcRenderBody(d);
  if(body && opts.keepScroll!==false) body.scrollTop=top;
  if(_rcCurId!=null) _rcHighlight(_rcCurId, false); else _rcRenderAuditBar();
}

function rcSetView(key,val){
  if(key==='reset'){ _rcView.filter='all'; _rcView.q=''; const s=document.getElementById('rca-q'); if(s) s.value=''; }
  else if(key==='q'){
    _rcView.q=val||'';
    clearTimeout(_rcSearchT);
    _rcSearchT=setTimeout(()=>{ const d=(window._rcDetail||{})[_rcOpenCollector]; if(d){ _rcRenderChips(d); _rcRenderBody(d); } },150);
    return;
  }
  else _rcView[key]=val;
  const sortSel=document.getElementById('rca-sort'); if(sortSel) sortSel.value=_rcView.sort;
  rcRenderModal({force:true, keepScroll:false});
  const body=document.getElementById('rca-body'); if(body) body.scrollTop=0;
}

// ── Keyboard driving of the popup ─────────────────────────────────────
// ↑ ↓  move between vendo rows        ← →  previous / next collector
// Enter / O  ✅ OK the current row     A  💳 account (if short)
// U  undo     L  open 🔗 names        N  focus the note      Esc  close
let _rcCurId = null;
function _rcRowEls(){ return [...document.querySelectorAll('#rca-body tr[data-id]')]; }
function _rcHighlight(id, scroll){
  _rcCurId = id;
  _rcRowEls().forEach(tr=>tr.classList.toggle('rca-cur', Number(tr.dataset.id)===Number(id)));
  if(scroll!==false){ const tr=document.querySelector('#rca-body tr.rca-cur'); if(tr) tr.scrollIntoView({block:'center',behavior:'smooth'}); }
  _rcRenderAuditBar();
}
// First row that still needs work (else the first row) — where an audit starts.
function _rcFirstTodoId(){
  const els=_rcRowEls(); if(!els.length) return null;
  const todo=els.find(tr=>!tr.classList.contains('is-done'));
  return Number((todo||els[0]).dataset.id);
}
// ── Audit bar: sticky footer with the current vendo + Prev / OK / Next ──
// Lets the owner step through every harvest of one collector, vendo by vendo,
// without hunting for the row or leaving the popup. Mirrors the row buttons.
function _rcRenderAuditBar(){
  const bar=document.getElementById('rca-audit'); if(!bar) return;
  const els=_rcRowEls();
  const i=els.findIndex(tr=>Number(tr.dataset.id)===Number(_rcCurId));
  const h=_rcCurId!=null?_rcRow(_rcCurId):null;
  if(i<0||!h){ bar.innerHTML=`<div class="rca-ab-mid" style="color:#8a93a9;">${els.length?'Press → or tap a row to start stepping through '+_rcEsc(_rcOpenCollector||'')+'\'s harvests':'No rows for this filter'}</div><button class="rca-ab-btn" onclick="_rcMoveRow(1)">Start ›</button>`; return; }
  const sv=_rcSurplus(h);
  const done=h.reconcile_status==='ok'||h.reconcile_status==='auto'||h.reconcile_status==='account';
  const gapTxt = h.flag==='paused'?'<span style="color:#5b21b6;">📱 book harvest inside window, not in app — paused</span>':sv==null?`<span style="color:#4338ca;">${_rcNoTgW()}</span>`:h.flag==='check'?`<span style="color:#0369a1;">🔎 checking count (sales ${_php(-sv)} above coins)</span>`:Math.abs(sv)<=20?'<span style="color:#0f8c43;">exact</span>':sv>0?`<span style="color:#b45309;">+${_php(sv)} surplus</span>`:`<span style="color:#DF1A35;">−${_php(-sv)} short</span>${_rcIsRepeatShort(h)?' <b style="color:#DF1A35;">🔁 repeat</b>':''}`;
  const todoLeft=els.filter(tr=>!tr.classList.contains('is-done')).length;
  bar.innerHTML=`
    <button class="rca-ab-btn" onclick="_rcMoveRow(-1)" ${i===0?'disabled':''} title="Previous harvest (←)">‹ Prev</button>
    <div class="rca-ab-mid">
      <div style="font-size:10px;color:#8a93a9;font-weight:800;letter-spacing:.05em;">${i+1} / ${els.length} · ${todoLeft} left${h.harvest_date?' · '+_rcEsc(h.harvest_date):''}${h.route_code?' · <span style="font-family:monospace;color:#025AC6;">'+_rcEsc(h.route_code)+'</span>':''}</div>
      <div style="font-size:13px;font-weight:900;color:#1a2250;">${_rcEsc(h.sheet_name||'unmatched')} <span style="font-weight:600;color:#44506b;">· ${_rcEsc(h.area||'')}</span></div>
      <div style="font-size:11px;color:#44506b;">Coins <b>${_php(h.coins_total)}</b> · ${_rcSfiOn()?'Sales':'TG'} <b>${h.total_income!=null?_php(h.total_income):'—'}</b> · ${gapTxt}${_rcBookState(h)==='none'?' · <span style="color:#b45309;">not in book</span>':''}${done?' · <b style="color:#0f8c43;">☑ '+(h.reconcile_status==='account'?'on account':'confirmed')+'</b>':''}</div>
    </div>
    <button class="rca-ab-btn" onclick="rcShowNamesById(${h.id})" title="Names / window / alias (L)">🔗</button>
    ${done
      ? `<button class="rca-ab-btn" onclick="rcClearConfirm(${h.id});" title="Undo (U)">✕ undo</button>`
      : `<button class="rca-ab-btn ok" onclick="rcConfirmRow(${h.id});setTimeout(()=>_rcMoveRow(1),250)" title="OK and go to next (Enter)">✅ OK ›</button>${(sv!=null&&sv<-20&&h.flag!=='check')?`<button class="rca-ab-btn acct" onclick="rcAccountRow(${h.id})" title="Charge to account (A)">💳</button>`:''}`}
    <button class="rca-ab-btn next" onclick="_rcMoveRow(1)" ${i>=els.length-1?'disabled':''} title="Next harvest (→)">Next ›</button>`;
}
function _rcMoveRow(delta){
  const els=_rcRowEls(); if(!els.length) return;
  let i=els.findIndex(tr=>Number(tr.dataset.id)===Number(_rcCurId));
  i = i<0 ? (delta>0?0:els.length-1) : Math.max(0, Math.min(els.length-1, i+delta));
  _rcHighlight(Number(els[i].dataset.id));
}
function _rcCollectorList(){ return Object.keys(window._rcDetail||{}).sort((a,b)=>a.localeCompare(b)); }
function rcNextCollector(delta){
  const list=_rcCollectorList(); if(!list.length) return;
  let i=list.indexOf(_rcOpenCollector); if(i<0) i=0;
  const next=list[(i+delta+list.length)%list.length];
  const keep={filter:_rcView.filter, sort:_rcView.sort, q:_rcView.q};
  rcShowCollector(next);
  // keep the same chip / sort / search so the audit continues where it was
  _rcView={..._rcView, ...keep};
  const q=document.getElementById('rca-q'); if(q) q.value=keep.q||'';
  rcRenderModal({force:true, keepScroll:false});
  const f=_rcFirstTodoId(); if(f!=null) _rcHighlight(f);
}
function _rcEscKey(e){
  if(!document.getElementById('rc-modal')) return;
  // Let the dialogs that sit on top of the popup handle their own keys.
  if(document.getElementById('rc-names-overlay') || document.getElementById('spawn-pw-modal') || document.getElementById('spawn-confirm-modal') || document.querySelector('[data-pick]')) return;
  const inInput = e.target && (e.target.tagName==='INPUT' || e.target.tagName==='SELECT' || e.target.tagName==='TEXTAREA');
  if(e.key==='Escape'){
    if(e.target && e.target.id==='rca-q' && e.target.value){ e.target.value=''; rcSetView('q',''); return; }
    if(inInput && e.target.classList && e.target.classList.contains('rca-note')){ e.target.blur(); return; }
    rcCloseCollector(); return;
  }
  if(inInput) return;                       // typing in search / note — leave keys alone
  if(e.altKey||e.ctrlKey||e.metaKey) return;
  const cur = _rcCurId!=null ? document.querySelector('#rca-body tr[data-id="'+_rcCurId+'"]') : null;
  const k=e.key;
  // Shift+→ / Shift+← (or ] / [ , PageDown / PageUp) switch collector;
  // plain arrows always stay on the SAME collector and walk the harvests.
  if((k==='ArrowRight'&&e.shiftKey)||k===']'||k==='PageDown'){ e.preventDefault(); rcNextCollector(1); return; }
  if((k==='ArrowLeft'&&e.shiftKey)||k==='['||k==='PageUp'){ e.preventDefault(); rcNextCollector(-1); return; }
  if(k==='ArrowDown'||k==='ArrowRight'||k==='j'){ e.preventDefault(); _rcMoveRow(1); return; }
  if(k==='ArrowUp'||k==='ArrowLeft'||k==='k'){ e.preventDefault(); _rcMoveRow(-1); return; }
  if(!cur) { if(['Enter','o','O','a','A','u','U','l','L','n','N'].includes(k)){ e.preventDefault(); _rcMoveRow(1); } return; }
  const id=Number(cur.dataset.id);
  if(k==='Enter'||k==='o'||k==='O'){ e.preventDefault(); const b=cur.querySelector('.rca-ok'); if(b){ b.click(); setTimeout(()=>_rcMoveRow(1),250); } else toast('Already confirmed — U to undo'); return; }
  if(k==='a'||k==='A'){ e.preventDefault(); const b=cur.querySelector('.rca-acct'); if(b) b.click(); else toast('This row is not short'); return; }
  if(k==='u'||k==='U'){ e.preventDefault(); const b=cur.querySelector('.rca-undo'); if(b) b.click(); else toast('Nothing to undo on this row'); return; }
  if(k==='l'||k==='L'){ e.preventDefault(); rcShowNamesById(id); return; }
  if(k==='n'||k==='N'){ e.preventDefault(); const n=cur.querySelector('.rca-note'); if(n){ n.focus(); n.select&&n.select(); } return; }
}

function rcShowCollector(collector){
  const d=(window._rcDetail||{})[collector];
  if(!d) return;
  if(_rcOpenCollector!==collector){ _rcView={ filter:'all', sort:_rcView.sort||'date', q:'' }; _rcCurId=null; }
  _rcOpenCollector = collector;
  _rcEnsureCss();
  const old=document.getElementById('rc-modal'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='rc-modal';
  ov.className='spw-rc';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.6);backdrop-filter:blur(5px);z-index:99997;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
  ov.innerHTML=`<div class="rca-modal" style="background:#fff;border-radius:20px;max-width:1340px;width:100%;max-height:94vh;display:flex;flex-direction:column;box-shadow:0 30px 80px rgba(13,8,55,.5);overflow:hidden;">
    <div id="rca-head" class="rca-headwrap" style="display:flex;align-items:center;gap:13px;flex-wrap:wrap;"></div>
    <div class="rca-tools">
      <div id="rca-chips" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
      <div style="margin-left:auto;display:flex;gap:7px;align-items:center;">
        <input id="rca-q" type="search" placeholder="🔍 Find vendo / TG / note" value="${_rcEsc(_rcView.q)}" oninput="rcSetView('q',this.value)">
        <span class="rca-keys" title="Keyboard: ← → ↑ ↓ move between this collector's harvests · Shift+← / Shift+→ (or [ ]) previous / next collector · Enter OK · A account · U undo · L link · N note · Esc close">⌨ <b>←→↑↓</b> harvests <b>⇧←→</b> collector <b>↵</b> OK <b>A</b> acct <b>U</b> undo <b>L</b> link <b>N</b> note</span>
        <select id="rca-sort" onchange="rcSetView('sort',this.value)">
          <option value="date">By date → route</option>
          <option value="vendo">📒 Vendo ledger</option>
          <option value="gap">Biggest difference first</option>
        </select>
      </div>
    </div>
    <div id="rca-body"></div>
    <div id="rca-audit" class="rca-audit"></div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) rcCloseCollector(); });
  ov.addEventListener('click',e=>{ const tr=e.target.closest&&e.target.closest('#rca-body tr[data-id]'); if(tr) _rcHighlight(Number(tr.dataset.id), false); });
  document.body.appendChild(ov);
  document.removeEventListener('keydown',_rcEscKey);
  document.addEventListener('keydown',_rcEscKey);
  const sortSel=document.getElementById('rca-sort'); if(sortSel) sortSel.value=_rcView.sort;
  rcRenderModal({force:true, keepScroll:false});
  if(_rcCurId==null){ const f=_rcFirstTodoId(); if(f!=null) _rcHighlight(f, false); }
}
function rcCloseCollector(){
  const o=document.getElementById('rc-modal'); if(o) o.remove();
  _rcOpenCollector = null;
  document.removeEventListener('keydown',_rcEscKey);
}


// ══════════════════════════════════════════════════════════
// 📊 COLLECTOR STATEMENT — one row per collector, four sources across.
//   Coins   = Spawn Harvest PWA (what the collector declared)
//   Income  = Telegram bot (+ Cloud) for each harvest window
//   Bashang = office book (records the SPAWN SHARE, ±₱20 vs share)
//   Count   = Spawn Count office hand-in count (packs vs SPAWN SHARE)
// Rows reuse the same recon rows (rcAllRows / snapshot); only the Spawn Count
// packs are fetched here, for the same date range. Sorted worst-first so the
// collectors that need an audit are at the top.
// ══════════════════════════════════════════════════════════
let _stPacks = null;        // harvest_id -> {counted, bugi}
let _stPackRange = '';      // "from..to" the packs were fetched for
let _stRecons = null;       // "collector|date" -> confirmed_at
let _stLoading = false;
let _stRange = 'month';

function _stDstr(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function rcStSetRange(preset){
  _stRange=preset;
  const to=new Date(); let from=new Date();
  if(preset==='week'){ const dow=(to.getDay()+6)%7; from.setDate(to.getDate()-dow); }      // Monday
  else if(preset==='month') from=new Date(to.getFullYear(),to.getMonth(),1);
  else if(preset==='lastmonth'){ from=new Date(to.getFullYear(),to.getMonth()-1,1); to.setDate(0); }
  else if(preset==='30') from.setDate(to.getDate()-30);
  const f=document.getElementById('st-from'), t=document.getElementById('st-to');
  if(f) f.value=_stDstr(from); if(t) t.value=_stDstr(to);
  rcStApplyDates();
}
function rcStApplyDates(){
  const f=document.getElementById('st-from')?.value, t=document.getElementById('st-to')?.value;
  if(!f||!t) return;
  // The statement shares the recon rows: push the range into the recon date
  // inputs and let rcRun do its one-fetch snapshot / live read as usual.
  const rf=document.getElementById('rc-from'), rt=document.getElementById('rc-to');
  if(rf) rf.value=f; if(rt) rt.value=t;
  if(typeof _rcMarkRange==='function') _rcMarkRange('none');
  rcDatesInited=true;
  _stMarkRange();
  rcStRender();            // shows "loading…" immediately from whatever is there
  rcRun();                 // → rcFilter → rcStRender when rows arrive
}
function _stMarkRange(){
  document.querySelectorAll('#rc-panel-statement [data-strange]').forEach(b=>{
    const on=b.dataset.strange===_stRange;
    b.style.background=on?'#311A8E':'#fff'; b.style.color=on?'#fff':'#311A8E'; b.style.borderColor=on?'#311A8E':'#c7d2fe';
  });
}
function rcStInit(){
  const f=document.getElementById('st-from');
  if(f && !f.value) rcStSetRange('month'); else rcStApplyDates();
}
// Spawn Count packs for the range. counted = all packs except bugi (old /
// damaged coins, Spawn absorbs them), kept separately so the office's
// "(counted + bugi) − share" rule is reproduced exactly as in office.html.
// v19 snapshot carries ALL office packs + day closures → no live reads.
function rcStUseSnapshot(d){
  if(!d || !d.packs) return;
  const packs={}; Object.keys(d.packs).forEach(k=>{ packs[k]={counted:Number(d.packs[k].c||0),bugi:Number(d.packs[k].b||0)}; });
  const recons={}; (d.recons||[]).forEach(x=>{ recons[x.collector+'|'+x.recon_date]=x; });
  _stPacks=packs; _stRecons=recons; _stPackRange='*'; _stLoading=false;
}
async function _stLoadPacks(from,to){
  const key=from+'..'+to;
  if(_stPacks && (_stPackRange===key || _stPackRange==='*')) return;
  _stLoading=true;
  try{
    const packs={}, recons={};
    for(let off=0; off<=20000; off+=1000){
      const r=await fetch(`${_SB}/rest/v1/harvest_pack_items?harvest_date=gte.${from}&harvest_date=lte.${to}&saved_by=eq.office&select=harvest_id,pack_type,amount&limit=1000&offset=${off}`,{headers:_HDR});
      const d=await r.json(); if(!Array.isArray(d)) break;
      d.forEach(p=>{ const o=(packs[p.harvest_id]=packs[p.harvest_id]||{counted:0,bugi:0}); if(p.pack_type==='bugi') o.bugi+=Number(p.amount||0); else o.counted+=Number(p.amount||0); });
      if(d.length<1000) break;
    }
    try{
      const r=await fetch(`${_SB}/rest/v1/harvest_reconciliations?recon_date=gte.${from}&recon_date=lte.${to}&select=collector,recon_date,confirmed_at&limit=2000`,{headers:_HDR});
      const d=await r.json(); if(Array.isArray(d)) d.forEach(x=>{ recons[x.collector+'|'+x.recon_date]=x.confirmed_at||true; });
    }catch(e){}
    _stPacks=packs; _stRecons=recons; _stPackRange=key;
  }catch(e){ console.error('statement packs',e); _stPacks=_stPacks||{}; _stRecons=_stRecons||{}; }
  _stLoading=false;
}
// Build one statement line per collector from the recon rows.
function _stBuild(rows){
  const from=document.getElementById('st-from')?.value||'0000', to=document.getElementById('st-to')?.value||'9999';
  const by={};
  rows.forEach(r=>{ const c=r.collector||'Unknown'; (by[c]=by[c]||[]).push(r); });
  const packs=_stPacks||{}, recons=_stRecons||{};
  const out=Object.keys(by).map(c=>{
    const rs=by[c], st=_rcStats(rs);
    const o={collector:c, rows:rs, n:rs.length, st,
      days:new Set(rs.map(r=>r.harvest_date)).size,
      coins:0, share:0,
      incCoins:st.coins, income:st.tg+st.cloud+st.sfi, vsTg:-st.gap, deficitN:st.deficitN, deficitAmt:st.deficitAmt, surplusN:st.surplusN, surplusAmt:st.surplusAmt, noTgN:st.unmatchedN,
      book:0, bookShare:0, bookN:0, bookDiffN:0, bookDiffAmt:0, notInBookN:0,
      counted:0, bugi:0, countShare:0, countedN:0, notCountedN:0, notCountedShare:0, cashShortN:0, cashShortAmt:0, cashOverN:0,
      closedDays:0, pendingN:0};
    const dayset=new Set();
    rs.forEach(r=>{
      o.coins+=Number(r.coins_total||0); o.share+=Number(r.spawn_share||0);
      if(r.reconcile_status!=='ok'&&r.reconcile_status!=='auto'&&r.reconcile_status!=='account') o.pendingN++;
      const bs=_rcBookState(r);
      if(bs==='none') o.notInBookN++;
      else { o.bookN++; o.book+=Number(r.bashang_amount||0); o.bookShare+=Number(r.spawn_share||0); if(bs==='diff'){ o.bookDiffN++; o.bookDiffAmt+=Number(r.bashang_amount||0)-Number(r.spawn_share||0); } }
      const p=packs[r.id];
      if(p && (p.counted>0||p.bugi>0)){
        o.countedN++; o.counted+=p.counted; o.bugi+=p.bugi; o.countShare+=Number(r.spawn_share||0);
        const g=Math.round((p.counted+p.bugi-Number(r.spawn_share||0))*100)/100;
        if(g<-20){ o.cashShortN++; o.cashShortAmt+=-g; } else if(g>20) o.cashOverN++;
      } else { o.notCountedN++; o.notCountedShare+=Number(r.spawn_share||0); }
      if(r.harvest_date && recons[c+'|'+r.harvest_date] && !dayset.has(r.harvest_date)){ dayset.add(r.harvest_date); }
    });
    o.closedDays=dayset.size;
    // data-quality warnings that make a verdict unreliable until fixed
    o.sharedN=rs.filter(r=>_rcIsSharedFeed(r)).length;
    o.impossibleN=rs.filter(r=>_rcImpossible(r)).length;
    o.longwinN=rs.filter(r=>_rcLongWindowShort(r)).length;
    o.zeroTgN=rs.filter(r=>_rcIsZeroTg(r)).length;
    o.feedSilentN=rs.filter(r=>_rcFeedSilent(r)).length;
    o.pausedN=st.pausedN; o.checkN=st.checkN; o.repeatN=st.repeatN; o.repeatAmt=st.repeatAmt;
    // book-only harvests (in BASHANG, not in the app) guessed to this collector
    const gh=((window._rcSnap&&window._rcSnap.ghosts)||[]).filter(g=>g.collector_guess===c && g.record_date>=from && g.record_date<=to);
    o.ghostN=gh.length; o.ghostAmt=gh.reduce((a,g)=>a+Number(g.amount||0),0); o.ghosts=gh;
    o.warnN=o.sharedN+o.impossibleN+o.longwinN+o.zeroTgN;
    o.vsBook=o.bookN?o.book-o.bookShare:null;
    o.vsCash=o.countedN?(o.counted+o.bugi-o.countShare):null;
    // verdict
    // Audit = a short that repeated on a clean window, or cash short at the office.
    // A first-time short is only a Check until the next round confirms it.
    const audit = o.repeatN>0 || o.cashShortN>0 || (o.vsCash!=null && o.vsCash<-20);
    const check = o.deficitN>0 || o.surplusN>0 || o.bookDiffN>0 || o.notCountedN>0 || o.noTgN>0 || o.notInBookN>0 || o.pausedN>0 || o.checkN>0 || o.ghostN>0;
    o.status = audit?'audit':check?'check':'clean';
    o.severity = (audit?1e9:check?1e6:0) + o.repeatAmt*2 + o.deficitAmt + o.cashShortAmt + Math.abs(o.bookDiffAmt) + o.surplusAmt*0.1;
    return o;
  });
  out.sort((a,b)=>b.severity-a.severity || a.collector.localeCompare(b.collector));
  return out;
}
// Day-by-day lines for one collector (same rules as the collector line).
function _stDays(line){
  const by={};
  line.rows.forEach(r=>{ const d=r.harvest_date||'?'; (by[d]=by[d]||[]).push(r); });
  return Object.keys(by).sort((a,b)=>b.localeCompare(a)).map(d=>{
    const l=_stBuild(by[d].map(r=>({...r,collector:line.collector})))[0];
    l.date=d; l.routes=[...new Set(by[d].map(r=>r.route_code||'ADMIN'))];
    const rc=(_stRecons||{})[line.collector+'|'+d];
    l.closed=rc&&typeof rc==='object'?rc:null;
    return l;
  });
}
let _stOpen={};
function rcStToggle(collector){ _stOpen[collector]=!_stOpen[collector]; rcStRender(); }
function _stDayRows(line){
  const days=_stDays(line);
  return days.map(d=>`<tr class="st-day" onclick="event.stopPropagation();document.getElementById('rc-from').value='${d.date}';document.getElementById('rc-to').value='${d.date}';rcShowCollectorOnDate(${klArg(line.collector)},'${d.date}')" title="Open ${_rcEsc(line.collector)} on ${d.date}">
      <td style="padding-left:44px;"><b style="color:#311A8E;">📅 ${d.date}</b><div style="font-size:9px;color:#025AC6;font-family:monospace;font-weight:700;">${_rcEsc(d.routes.join(' · '))}</div></td>
      <td class="r">${d.closed?`<span class="rca-pill" style="background:#d9f7e4;color:#0f8c43;font-size:9px;" title="Office closed this hand-in in Spawn Count${d.closed.confirmed_by?' — '+_rcEsc(d.closed.confirmed_by):''}">closed</span>`:'<span style="font-size:9px;color:#b45309;">open</span>'}</td>
      <td class="r">${d.n}</td>
      <td class="r" style="font-weight:700;color:#1a2250;">${_php(d.coins)}<div style="font-size:9px;color:#8a93a9;">share ${_php(d.share)}</div></td>
      <td class="r">${_php(d.income)}${d.noTgN?`<div style="font-size:9px;color:#4338ca;font-weight:700;">${d.noTgN} ${_rcNoTgW()}</div>`:''}</td>
      <td class="r">${d.bookN?_php(d.book):'<span style="color:#b6bdcf;">—</span>'}${d.notInBookN?`<div style="font-size:9px;color:#b45309;font-weight:700;">${d.notInBookN} not in book</div>`:''}</td>
      <td class="r">${d.countedN?_php(d.counted)+(d.bugi?`<div style="font-size:9px;color:#b45309;">+ bugi ${_php(d.bugi)}</div>`:''):'<span style="color:#b6bdcf;">—</span>'}${d.notCountedN?`<div style="font-size:9px;color:#6b7280;font-weight:700;">${d.notCountedN} not counted</div>`:''}</td>
      ${_stGapCell(d.vsTg, d.n-d.noTgN-d.checkN-(_rcSfiOn()?d.pausedN:0), (d.deficitN?`<b style="color:#DF1A35;">${d.deficitN} deficit</b>`:(d.surplusN?`${d.surplusN} surplus`:''))+(d.checkN?` <b style="color:#0369a1;">🔎 ${d.checkN} checking</b>`:''))}
      ${_stGapCell(d.vsBook, d.bookN, d.bookDiffN?`<b style="color:#b45309;">${d.bookDiffN} differ</b>`:'')}
      ${_stGapCell(d.vsCash, d.countedN, d.cashShortN?`<b style="color:#DF1A35;">${d.cashShortN} short</b>`:(d.cashOverN?`${d.cashOverN} over`:''))}
      <td class="c">${d.warnN?`<span title="shared feed ${d.sharedN} · impossible ${d.impossibleN} · long window ${d.longwinN} · TG ₱0 ${d.zeroTgN}" style="color:#9d174d;font-weight:800;">⚠ ${d.warnN}</span>`:''}</td>
      <td class="c">${d.status==='audit'?'🔎':d.status==='check'?'👀':'✅'}</td>
      <td class="r">${d.pendingN?`<b style="color:#4338ca;">⏳ ${d.pendingN}</b>`:'☑'}</td>
    </tr>`).join('');
}
// Open the collector popup limited to one hand-in day (used by day lines).
function rcShowCollectorOnDate(collector,date){
  rcShowCollector(collector);
  const q=document.getElementById('rca-q'); if(q) q.value=date;
  _rcView.q=date; _rcView.filter='all'; _rcCurId=null;
  rcRenderModal({force:true, keepScroll:false});
  const f=_rcFirstTodoId(); if(f!=null) _rcHighlight(f, false);
}
// Plain-text statement for Messenger / notes.
function rcStCopy(){
  const from=document.getElementById('st-from')?.value, to=document.getElementById('st-to')?.value;
  const rows=(rcAllRows||[]).filter(r=>(r.harvest_date||'')>=from && (r.harvest_date||'')<=to);
  const lines=_stBuild(rows);
  const f=v=>v==null?'—':(Math.abs(v)<=20?'ok':(v>0?'+':'-')+'₱'+Math.round(Math.abs(v)).toLocaleString());
  let t=`SPAWN COLLECTOR STATEMENT ${from} → ${to}\n`;
  lines.forEach(l=>{
    t+=`\n${l.status==='audit'?'🔎':l.status==='check'?'👀':'✅'} ${l.collector} — ${l.n} harvests / ${l.days} days\n`;
    t+=`  Coins ₱${Math.round(l.coins).toLocaleString()} · ${_rcSfiOn()?'Sales':'TG'} ₱${Math.round(l.income).toLocaleString()} · Book ₱${Math.round(l.book).toLocaleString()} · Count ₱${Math.round(l.counted).toLocaleString()}\n`;
    t+=`  vs ${_rcSfiOn()?'Sales':'TG'} ${f(l.n-l.noTgN-l.pausedN-l.checkN>0||!_rcSfiOn()?l.vsTg:null)}${l.deficitN?` (${l.deficitN} deficit)`:''} · vs Book ${f(l.vsBook)}${l.bookDiffN?` (${l.bookDiffN} differ)`:''} · vs Cash ${f(l.vsCash)}${l.cashShortN?` (${l.cashShortN} short)`:''}\n`;
    const miss=[l.noTgN?`${l.noTgN} ${_rcNoTgW()}`:'',l.checkN?`${l.checkN} checking count`:'',l.notInBookN?`${l.notInBookN} not in book`:'',l.notCountedN?`${l.notCountedN} not counted`:'',l.pendingN?`${l.pendingN} needs confirm`:'',l.warnN?`${l.warnN} data warnings`:''].filter(Boolean);
    if(miss.length) t+=`  Gaps: ${miss.join(', ')}\n`;
  });
  (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>{ if(typeof toast==='function') toast('📋 Statement copied'); }).catch(()=>{ window.prompt('Copy the statement:',t); });
}
function _stGapCell(v, n, sub, opts){
  opts=opts||{};
  if(v==null||!n) return `<td class="r" style="color:#b6bdcf;font-size:10px;">—${sub?`<div style="font-size:9px;">${sub}</div>`:''}</td>`;
  const bad = v<-20, warn = v>20;
  const col = bad?'#DF1A35':warn?'#b45309':'#0f8c43', bg = bad?'#fee2e2':warn?'#fef3c7':'#d9f7e4';
  const icon = bad?'🔴':warn?'🟡':'✅';
  const txt = Math.abs(v)<=20 ? 'match' : (v>0?'+':'−')+_php(Math.abs(v));
  return `<td class="r"><span style="display:inline-block;background:${bg};color:${col};font-weight:800;padding:2px 8px;border-radius:999px;font-variant-numeric:tabular-nums;white-space:nowrap;">${icon} ${txt}</span>${sub?`<div style="font-size:9px;color:#8a93a9;margin-top:2px;">${sub}</div>`:''}</td>`;
}
function rcStRender(){
  const el=document.getElementById('st-content'); if(!el) return;
  const from=document.getElementById('st-from')?.value, to=document.getElementById('st-to')?.value;
  const rows=(rcAllRows||[]).filter(r=>(r.harvest_date||'')>=from && (r.harvest_date||'')<=to);
  if(!rows.length){
    el.innerHTML=`<div style="padding:30px;text-align:center;color:#8a93a9;">${_stLoading||!rcAllRows||!rcAllRows.length?'⏳ Loading harvests…':'No harvests in this period.'}</div>`;
    return;
  }
  if(!_stPacks || (_stPackRange!=='*' && _stPackRange!==from+'..'+to)){
    if(!_stLoading) _stLoadPacks(from,to).then(()=>rcStRender());
  }
  _rcComputeSharedFeeds(rows);
  const lines=_stBuild(rows);
  const tot=_stBuild(rows.map(r=>({...r,collector:'ALL'})))[0];
  const nAudit=lines.filter(l=>l.status==='audit').length, nCheck=lines.filter(l=>l.status==='check').length, nClean=lines.length-nAudit-nCheck;
  const pill=(s)=> s==='audit'?'<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;font-size:10px;">🔎 Audit</span>'
                  : s==='check'?'<span class="rca-pill" style="background:#fef3c7;color:#b45309;font-size:10px;">👀 Check</span>'
                  : '<span class="rca-pill" style="background:#d9f7e4;color:#0f8c43;font-size:10px;">✅ Clean</span>';
  const packsNote = _stLoading || !_stPacks ? '<span style="color:#b45309;">⏳ loading Spawn Count…</span>' : '';
  // Coverage = how much of the period each source actually covers. A verdict
  // is only as reliable as its coverage, so it is shown before the table.
  const pct=(a,b)=>b?Math.round(a/b*100):0;
  const covTg=pct(tot.n-tot.noTgN,tot.n), covBook=pct(tot.bookN,tot.n), covCount=pct(tot.countedN,tot.n), covConf=pct(tot.n-tot.pendingN,tot.n);
  const covBar=(label,p,col,sub)=>`<div class="st-cov"><div class="st-cov-l"><span>${label}</span><b style="color:${p>=90?'#0f8c43':p>=60?'#b45309':'#DF1A35'};">${p}%</b></div><div class="st-cov-bar"><div style="width:${p}%;background:${col};"></div></div><div class="st-cov-s">${sub}</div></div>`;
  const snapAge = window._rcSnap&&window._rcSnap.generated_at ? Math.round((Date.now()-new Date(window._rcSnap.generated_at).getTime())/60000) : null;
  const totWarn = tot.warnN;
  const feed=window._rcFeed;
  let feedStrip='';
  if(feed && Array.isArray(feed.areas) && feed.areas.length){
    feedStrip='<div class="st-feed"><span class="st-feed-l">📡 Telegram feed · bot names reporting in the last 3 days / seen in 120 days</span>'+feed.areas.map(a=>{
      // baseline = names seen in 120 days, so a feed that died weeks ago still reads DOWN
      const base=Number(a.names_120d||0), now=Number(a.active_3d||0);
      const p=base?Math.round(now/base*100):0;
      const dead=base>=10 && now<=base*0.25;
      const col=dead?'#DF1A35':p>=60?'#0f8c43':'#b45309';
      return `<span class="st-feed-a" style="border-color:${col};" title="${_rcEsc(a.area)}: ${now} bot names reported in the last 3 days · ${a.active_30d} in 30 days · ${base} seen in 120 days">${_rcEsc(a.area)} <b style="color:${col};">${now}/${base}</b>${dead?' <span style="color:#DF1A35;font-weight:900;">DOWN</span>':''}</span>`;
    }).join('')+'</div>';
  }
  let html=feedStrip+`<div class="st-covwrap">
      ${covBar(_rcSfiOn()?'🔗 With sales data':'🔗 TG linked',covTg,'#025AC6',(tot.feedSilentN?`📡 ${tot.feedSilentN} linked but feed silent · `:'')+(tot.noTgN?`${tot.noTgN} cannot be checked against income`:(_rcSfiOn()?'every harvest has sales data':'every harvest has a TG name')))}
      ${covBar('📒 In Bashang',covBook,'#b45309',tot.notInBookN?`${tot.notInBookN} not found in the office book (±3 days)`:'every harvest is in the book')}
      ${covBar('🧮 Counted',covCount,'#028867',_stPacks?(tot.notCountedN?`${tot.notCountedN} not yet counted by the office`:'every harvest counted'):'loading…')}
      ${covBar('☑ Confirmed',covConf,'#311A8E',tot.pendingN?`${tot.pendingN} still need confirmation`:'all confirmed')}
      <div class="st-cov" style="justify-content:center;gap:6px;">
        <button onclick="rcStCopy()" class="st-range" style="width:100%;">📋 Copy statement</button>
        <div class="st-cov-s" style="text-align:center;">${snapAge!=null?`⚡ snapshot ${snapAge} min ago`:'live read'}${totWarn?` · <b style="color:#9d174d;">⚠ ${totWarn} data warnings</b>`:''}</div>
      </div>
    </div>
    <div class="st-summary">
      <div class="st-card"><div class="l">Collectors</div><div class="v">${lines.length}</div><div class="s">${nAudit?`<b style="color:#DF1A35;">${nAudit} audit</b> · `:''}${nCheck?`<b style="color:#b45309;">${nCheck} check</b> · `:''}<b style="color:#0f8c43;">${nClean} clean</b></div></div>
      <div class="st-card"><div class="l">Coins (PWA)</div><div class="v">${_php(tot.coins)}</div><div class="s">${tot.n} harvests · share ${_php(tot.share)}</div></div>
      <div class="st-card"><div class="l">${_rcSfiOn()?'Total sales (Telegram + SpawnFi)':'TG + Cloud income'}</div><div class="v">${_php(tot.income)}</div><div class="s">${tot.noTgN?`${tot.noTgN} ${_rcNoTgW()}`:'all matched'}</div></div>
      <div class="st-card"><div class="l">📒 Bashang</div><div class="v">${_php(tot.book)}</div><div class="s">${tot.notInBookN?`${tot.notInBookN} not in book`:'all in book'}</div></div>
      <div class="st-card"><div class="l">🧮 Spawn Count</div><div class="v">${_stPacks?_php(tot.counted):'…'}</div><div class="s">${packsNote||(tot.notCountedN?`${tot.notCountedN} not counted${tot.bugi?` · bugi ${_php(tot.bugi)}`:''}`:`all counted${tot.bugi?` · bugi ${_php(tot.bugi)}`:''}`)}</div></div>
    </div>
    <div style="overflow-x:auto;"><table class="rca st-table"><thead><tr>
      <th>Collector</th><th class="r">Days</th><th class="r">Harvests</th>
      <th class="r" title="Coins declared in Spawn Harvest">Coins</th>
      <th class="r" title="${_rcSfiOn()?'Telegram + SpawnFi':'Telegram + Cloud'} income for the matched harvests">${_rcSfiOn()?'Total sales':'TG income'}</th>
      <th class="r" title="BASHANG office book (spawn share)">📒 Bashang</th>
      <th class="r" title="Spawn Count office hand-in (packs incl. bugi)">🧮 Count</th>
      <th class="r" title="Coins − income on matched harvests. − = short${_rcSfiOn()?'. Harvests on routers still being checked are left out':''}">${_rcSfiOn()?'vs Sales':'vs TG'}</th>
      <th class="r" title="Bashang − spawn share on harvests that are in the book">vs Book</th>
      <th class="r" title="(Counted + bugi) − spawn share on harvests the office has counted. − = cash short">vs Cash</th>
      <th class="c" title="Data-quality warnings: shared TG feed, impossible income, long window, TG ₱0 — fix these before trusting the verdict">⚠</th>
      <th class="c">Status</th><th class="r">To do</th>
    </tr></thead><tbody>`;
  lines.forEach(l=>{
    const open=!!_stOpen[l.collector];
    html+=`<tr class="st-row st-${l.status}${open?' open':''}" onclick='rcStToggle(${klArg(l.collector)})' title="${open?'Hide':'Show'} day-by-day">
      <td><div style="display:flex;align-items:center;gap:8px;"><span style="width:10px;color:#311A8E;font-weight:900;">${open?'▾':'▸'}</span><span class="st-av">${_rcEsc(l.collector.trim().charAt(0).toUpperCase())}</span><b style="color:#1a2250;">${_rcEsc(l.collector)}</b><button class="rca-iconbtn" onclick='event.stopPropagation();rcShowCollector(${klArg(l.collector)})' title="Open full reconciliation popup">↗</button></div></td>
      <td class="r">${l.days}${l.closedDays?`<div style="font-size:9px;color:#8a93a9;">${l.closedDays} closed</div>`:''}</td>
      <td class="r">${l.n}</td>
      <td class="r" style="font-weight:700;color:#1a2250;">${_php(l.coins)}<div style="font-size:9px;color:#8a93a9;">share ${_php(l.share)}</div></td>
      <td class="r">${_php(l.income)}${l.feedSilentN?`<div style="font-size:9px;color:#9d174d;font-weight:700;">📡 ${l.feedSilentN} feed silent</div>`:''}${(l.noTgN-l.feedSilentN)>0?`<div style="font-size:9px;color:#4338ca;font-weight:700;">${l.noTgN-l.feedSilentN} ${_rcNoTgW()}</div>`:''}</td>
      <td class="r">${l.bookN?_php(l.book):'<span style="color:#b6bdcf;">—</span>'}${l.notInBookN?`<div style="font-size:9px;color:#b45309;font-weight:700;">${l.notInBookN} not in book</div>`:''}</td>
      <td class="r">${!_stPacks?'<span style="color:#b6bdcf;">…</span>':l.countedN?_php(l.counted)+(l.bugi?`<div style="font-size:9px;color:#b45309;">+ bugi ${_php(l.bugi)}</div>`:''):'<span style="color:#b6bdcf;">—</span>'}${_stPacks&&l.notCountedN?`<div style="font-size:9px;color:#6b7280;font-weight:700;">${l.notCountedN} not counted</div>`:''}</td>
      ${_stGapCell(l.vsTg, l.n-l.noTgN-l.pausedN-l.checkN, (l.repeatN?`<b style="color:#DF1A35;">🔁 ${l.repeatN} repeat short</b> · `:'')+(l.deficitN?`<b style="color:${l.repeatN?'#b45309':'#DF1A35'};">${l.deficitN} deficit</b>`:'')+(l.deficitN&&l.surplusN?' · ':'')+(l.surplusN?`${l.surplusN} surplus`:'')+(l.pausedN?` · <b style="color:#5b21b6;">📱 ${l.pausedN} paused</b>`:'')+(l.checkN?` · <b style="color:#0369a1;">🔎 ${l.checkN} checking</b>`:''))}
      ${_stGapCell(l.vsBook, l.bookN, l.bookDiffN?`<b style="color:#b45309;">${l.bookDiffN} differ</b>`:'')}
      ${_stPacks?_stGapCell(l.vsCash, l.countedN, (l.cashShortN?`<b style="color:#DF1A35;">${l.cashShortN} short</b>`:'')+(l.cashShortN&&l.cashOverN?' · ':'')+(l.cashOverN?`${l.cashOverN} over`:'')):'<td class="r" style="color:#b6bdcf;">…</td>'}
      <td class="c">${l.warnN?`<span title="shared feed ${l.sharedN} · impossible income ${l.impossibleN} · long window ${l.longwinN} · TG ₱0 ${l.zeroTgN}" style="color:#9d174d;font-weight:800;">⚠ ${l.warnN}</span>`:''}</td>
      <td class="c">${pill(l.status)}</td>
      <td class="r">${l.pendingN?`<b style="color:#4338ca;">⏳ ${l.pendingN}</b>`:'<span style="color:#0f8c43;">☑ all</span>'}${l.ghostN?`<div style="font-size:9px;color:#5b21b6;font-weight:700;" title="In BASHANG, not entered in the app yet">📱 ${l.ghostN} not in app</div>`:''}</td>
    </tr>`;
    if(open){
      html+=_stDayRows(l);
      if(l.ghostN) html+=`<tr class="st-day"><td colspan="12" style="padding-left:44px;color:#5b21b6;font-size:11px;"><b>📱 In BASHANG, not in the app</b> (${l.ghostN} · share ${_php(l.ghostAmt)}): ${l.ghosts.map(g=>`${_rcEsc(String(g.record_date).slice(5))} ${_rcEsc(g.raw_name||'')} ₱${Math.round(g.amount)}`).join(' · ')}</td></tr>`;
    }
  });
  html+=`</tbody></table></div>
    <div style="font-size:10.5px;color:#8a93a9;padding:10px 4px 0;line-height:1.5;">
      ${_rcSfiOn()?'<b>vs Sales</b> = coins − (Telegram + SpawnFi) sales (harvests with sales data only; routers still being checked are left out)':'<b>vs TG</b> = coins − Telegram/Cloud income (matched harvests only)'} · <b>vs Book</b> = Bashang − spawn share · <b>vs Cash</b> = Spawn Count (counted + bugi) − spawn share.
      Gaps outside ±₱20 are red (short) or amber (over). <b>Audit</b> = 🔁 short two rounds in a row (clean window) or cash short at the office · <b>Check</b> = first-time deficit, surplus, book differs, not counted, ${_rcNoTgW()}${_rcSfiOn()?', checking count':''}, or 📱 paused (book harvest not yet in the app).
      Click a collector for day-by-day; click a day to open those vendos; ↗ opens the full popup. <b>⚠</b> = data warnings (shared feed, impossible income, long window, TG ₱0) — fix those links first, the verdict is not reliable until they are cleared.
    </div>`;
  el.innerHTML=html;
}
function _stEnsureCss(){
  if(document.getElementById('st-css')) return;
  const s=document.createElement('style'); s.id='st-css';
  s.textContent=`
  #rc-panel-statement .st-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:12px;}
  #rc-panel-statement .st-card{background:linear-gradient(135deg,#311A8E,#025AC6);color:#fff;border-radius:14px;padding:10px 12px;box-shadow:0 8px 20px -14px rgba(49,26,142,.6);}
  #rc-panel-statement .st-card .l{font-size:9.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;opacity:.8;}
  #rc-panel-statement .st-card .v{font-size:18px;font-weight:900;margin-top:2px;font-variant-numeric:tabular-nums;}
  #rc-panel-statement .st-card .s{font-size:10px;opacity:.9;margin-top:1px;}
  #rc-panel-statement .st-card .s b{color:#fff;}
  #rc-panel-statement .st-table{width:100%;border-collapse:separate;border-spacing:0;font-size:12px;}
  #rc-panel-statement .st-table th{font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;color:#8a93a9;padding:8px 9px;border-bottom:1px solid #e3e9f8;white-space:nowrap;text-align:left;background:#fbfcff;position:sticky;top:0;}
  #rc-panel-statement .st-table td{padding:9px 9px;border-bottom:1px solid #eef1f9;vertical-align:middle;font-variant-numeric:tabular-nums;}
  #rc-panel-statement .st-table .r{text-align:right;} #rc-panel-statement .st-table .c{text-align:center;}
  #rc-panel-statement .st-row{cursor:pointer;transition:background .12s;}
  #rc-panel-statement .st-row:hover{background:#f3f6ff;}
  #rc-panel-statement .st-row.st-audit td:first-child{box-shadow:inset 4px 0 0 #DF1A35;}
  #rc-panel-statement .st-row.st-check td:first-child{box-shadow:inset 4px 0 0 #FFB725;}
  #rc-panel-statement .st-row.st-clean{opacity:.75;}
  #rc-panel-statement .st-av{width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#311A8E,#025AC6);color:#fff;font-weight:900;font-size:12px;display:inline-flex;align-items:center;justify-content:center;}
  #rc-panel-statement .st-feed{display:flex;align-items:center;gap:6px;flex-wrap:wrap;background:#fff;border:1px solid #e3e9f8;border-radius:12px;padding:8px 11px;margin-bottom:8px;font-size:11px;}
  #rc-panel-statement .st-feed-l{color:#8a93a9;font-size:10px;font-weight:800;margin-right:4px;}
  #rc-panel-statement .st-feed-a{border:1.5px solid #e3e9f8;border-radius:999px;padding:2px 9px;font-weight:700;color:#1a2250;white-space:nowrap;}
  #rc-panel-statement .st-covwrap{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:10px;}
  #rc-panel-statement .st-cov{background:#fff;border:1px solid #e3e9f8;border-radius:12px;padding:8px 11px;display:flex;flex-direction:column;}
  #rc-panel-statement .st-cov-l{display:flex;justify-content:space-between;font-size:11px;font-weight:800;color:#1a2250;}
  #rc-panel-statement .st-cov-bar{height:6px;background:#eef1f9;border-radius:999px;margin:5px 0 4px;overflow:hidden;}
  #rc-panel-statement .st-cov-bar div{height:100%;border-radius:999px;}
  #rc-panel-statement .st-cov-s{font-size:9.5px;color:#8a93a9;line-height:1.3;}
  #rc-panel-statement .st-row.open td{background:#f3f6ff;}
  #rc-panel-statement .st-day{cursor:pointer;background:#fbfcff;font-size:11px;}
  #rc-panel-statement .st-day:hover{background:#eef2ff;}
  #rc-panel-statement .st-day td{padding:6px 9px;border-bottom:1px dashed #e3e9f8;}
  #rc-panel-statement .st-range{padding:5px 11px;border:1.5px solid #c7d2fe;border-radius:999px;background:#fff;color:#311A8E;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;}`;
  document.head.appendChild(s);
}

// ══════════════════════════════════════════════════════════
// SUSPICIOUS TRANSACTIONS REVIEW — mid-size (₱1k–₱10k) "coins"
// ══════════════════════════════════════════════════════════
// A piso vendo takes ₱1–₱20 coins. A ₱7,300 "coin" is a mis-parsed bot
// message, and it inflates TG income → a FALSE SHORT on some collector.
// This popup lists every live mid-size transaction with evidence (how many
// other vendos share the exact same amount), lets the owner skip them one by
// one or by identical-amount group, then re-syncs the affected harvests'
// saved figures server-side (derived columns only — spawn_resync_recon).
// Everything is reversible: skip is a flag, and ↩ undo un-skips.
async function rcReviewTx(){
  _rcEnsureCss();
  const old=document.getElementById('rctx-modal'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='rctx-modal';
  ov.className='spw-rc';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.6);backdrop-filter:blur(5px);z-index:99998;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
  ov.innerHTML=`<div class="rca-modal" style="background:#fff;border-radius:20px;max-width:900px;width:100%;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 80px rgba(13,8,55,.5);">
    <div class="rca-headwrap">
      <div style="font-size:16px;font-weight:900;position:relative;">🧾 Suspicious transactions — ₱1,000 to ₱10,000</div>
      <div style="font-size:11px;opacity:.88;margin-top:2px;position:relative;">A coin vendo takes ₱1–₱20. Big "coins" are mis-parsed bot messages that create FALSE SHORTS. Skipping is reversible.</div>
    </div>
    <div id="rctx-body" style="overflow-y:auto;flex:1;background:#f6f8fd;padding:12px;">
      <div style="padding:30px;text-align:center;color:#8a93a9;">Loading…</div>
    </div>
    <div style="padding:10px 14px;border-top:1px solid #e7ebf6;display:flex;gap:8px;background:#fff;">
      <span id="rctx-note" style="font-size:11px;color:#8a93a9;align-self:center;"></span>
      <span style="flex:1"></span>
      <button onclick="document.getElementById('rctx-modal').remove()" style="padding:8px 16px;border:1.5px solid #e2e8f6;background:#fff;border-radius:10px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;color:#6b7280;">Close</button>
    </div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) ov.remove(); });
  document.body.appendChild(ov);
  await rcTxLoad();
}
let _rctxRows=[];
let _rctxHiddenIds={};   // skipped this session — kept out of the snapshot view until it rebuilds
async function rcTxLoad(opts){
  opts=opts||{};
  const body=document.getElementById('rctx-body'); if(!body) return;
  // FAST PATH: the 5-minute bucket snapshot already carries this list
  // (suspicious_tx) — render instantly with no fetch at all.
  if(!opts.live && Array.isArray(window._rcSuspiciousTx)){
    _rctxRows=window._rcSuspiciousTx.filter(t=>!_rctxHiddenIds[t.id]);
  }else{
    try{
      const r=await fetch(`${_SB}/rest/v1/transactions?is_skipped=eq.false&amount=gt.1000&amount=lte.10000&select=id,vendo,date,time,amount&order=amount.desc,date.desc&limit=400`,{headers:_HDR});
      _rctxRows=await r.json();
      if(!Array.isArray(_rctxRows)) throw new Error('bad response');
      _rctxRows=_rctxRows.filter(t=>!_rctxHiddenIds[t.id]);
      window._rcSuspiciousTx=_rctxRows.slice();
    }catch(e){ body.innerHTML='<div style="padding:30px;text-align:center;color:#DF1A35;">Could not load: '+_rcEsc(e.message)+'</div>'; return; }
  }
  // evidence: identical amount across how many different vendos?
  const byAmt={};
  _rctxRows.forEach(t=>{ (byAmt[t.amount]=byAmt[t.amount]||new Set()).add(t.vendo); });
  if(!_rctxRows.length){ body.innerHTML='<div style="padding:40px;text-align:center;color:#0f8c43;font-weight:700;">🎉 Clean — no live mid-size transactions left.</div>'; return; }
  // group rows by amount when that amount is shared by 3+ vendos (parser signature)
  const groups={}; const singles=[];
  _rctxRows.forEach(t=>{ if(byAmt[t.amount].size>=3) (groups[t.amount]=groups[t.amount]||[]).push(t); else singles.push(t); });
  let html='';
  Object.keys(groups).sort((a,b)=>b-a).forEach(amt=>{
    const g=groups[amt];
    html+=`<div class="rca-day" style="margin-top:10px;">
      <div class="rca-date"><span style="font-weight:900;color:#9d174d;">🚩 ${_php(amt)} × ${g.length}</span>
        <span style="font-size:11px;color:#8a93a9;">same exact amount on ${byAmt[amt].size} different vendos — parser signature, almost surely NOT coins</span>
        <span style="margin-left:auto;"><button class="rca-ok" style="background:linear-gradient(135deg,#be123c,#9d174d);box-shadow:0 3px 10px rgba(157,23,77,.3);" onclick="rcTxSkip([${g.map(t=>t.id).join(',')}],this)">🚫 Skip all ${g.length}</button></span></div>
      ${_rcTxTable(g)}</div>`;
  });
  if(singles.length){
    html+=`<div class="rca-day" style="margin-top:10px;">
      <div class="rca-date"><span style="font-weight:900;color:#1a2250;">Review one by one</span>
        <span style="font-size:11px;color:#8a93a9;">unique amounts — could be real (GCash / e-load) or junk; your call per row</span></div>
      ${_rcTxTable(singles)}</div>`;
  }
  body.innerHTML=html;
  const note=document.getElementById('rctx-note');
  if(note) note.textContent=_rctxRows.length+' live transactions · skipping re-syncs the affected harvests automatically';
}
function _rcTxTable(rows){
  return `<div style="overflow-x:auto;"><table class="rca"><thead><tr><th>Vendo (TG name)</th><th>Date</th><th>Time</th><th class="r">Amount</th><th></th></tr></thead><tbody>`
    + rows.map(t=>`<tr data-txid="${t.id}"><td style="font-weight:700;color:#1a2250;">${_rcEsc(t.vendo)}</td><td>${_rcEsc(t.date)}</td><td style="color:#8a93a9;">${_rcEsc(t.time)}</td><td class="r" style="font-weight:800;">${_php(t.amount)}</td>
      <td class="c"><button class="rca-acct" onclick="rcTxSkip([${t.id}],this)">🚫 Skip</button></td></tr>`).join('')
    + '</tbody></table></div>';
}
async function rcTxSkip(ids, btn){
  if(btn){ btn.disabled=true; btn.textContent='…'; }
  try{
    const names=[...new Set(_rctxRows.filter(t=>ids.includes(t.id)).map(t=>t.vendo))];
    const r=await fetch(`${_SB}/rest/v1/rpc/spawn_skip_tx`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_ids:ids,p_skip:true})});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const n=await r.json();
    ids.forEach(id=>{ _rctxHiddenIds[id]=true; });
    // re-sync the harvests those names feed (derived columns only, server-side)
    let synced=0;
    try{
      const r2=await fetch(`${_SB}/rest/v1/rpc/spawn_resync_recon`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_names:names})});
      if(r2.ok) synced=await r2.json();
    }catch(e){}
    toast(`🚫 ${n} skipped · ${synced} harvest row${synced===1?'':'s'} re-synced`+` — ↩ undo available`);
    _rcPingCache();
    await rcTxLoad();
    // offer one-shot undo in the footer (AFTER reload, so the reload can't wipe it)
    const note=document.getElementById('rctx-note');
    if(note) note.innerHTML=`<button class="rca-undo" style="font-size:11px;" onclick='rcTxUnskip(${JSON.stringify(ids)},${JSON.stringify(names)})'>↩ undo last skip (${ids.length})</button>`;
    if(typeof rcRunFresh==='function' && document.getElementById('rc-content')){ rcBypassCache=true; try{ await rcRun(); }catch(e){} rcBypassCache=false; }
  }catch(e){
    toast('❌ Skip failed: '+e.message);
    if(btn){ btn.disabled=false; btn.textContent='🚫 Skip'; }
  }
}
async function rcTxUnskip(ids, names){
  try{
    await fetch(`${_SB}/rest/v1/rpc/spawn_skip_tx`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_ids:ids,p_skip:false})});
    try{ await fetch(`${_SB}/rest/v1/rpc/spawn_resync_recon`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_names:names})}); }catch(e){}
    ids.forEach(id=>{ delete _rctxHiddenIds[id]; });
    toast('↩ restored '+ids.length+' transaction(s)');
    _rcPingCache();
    await rcTxLoad();
  }catch(e){ toast('❌ Undo failed: '+e.message); }
}

// ══════════════════════════════════════════════════════════
// 🩺 LINK DOCTOR — approve TG-feed ↔ vendo links, one tap each
// ══════════════════════════════════════════════════════════
// Server builds suggestions every 15 min (spawn_link_doctor_refresh, ~40s —
// too slow for a phone) and this popup reads the cached result instantly
// (spawn_link_doctor_get). NOTHING is auto-applied: every link is the owner's
// tap, server-side, history-aware (old harvests keep the old feed name),
// logged, and undoable. Password asked once per popup session.
let _ldData=null, _ldView='high', _ldPw=null;
async function rcLinkDoctor(){
  _rcEnsureCss();
  const old=document.getElementById('ld-modal'); if(old) old.remove();
  _ldPw=null; _ldView='high';
  const ov=document.createElement('div');
  ov.id='ld-modal'; ov.className='spw-rc';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.6);backdrop-filter:blur(5px);z-index:99998;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
  ov.innerHTML=`<div class="rca-modal" style="background:#fff;border-radius:20px;max-width:980px;width:100%;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 80px rgba(13,8,55,.5);">
    <div class="rca-headwrap" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
      <div class="rca-avatar" style="font-size:22px;">🩺</div>
      <div style="position:relative;min-width:200px;">
        <div style="font-size:18px;font-weight:900;">Link Doctor</div>
        <div id="ld-sub" style="font-size:11px;opacity:.9;margin-top:1px;">Loading…</div>
      </div>
      <div id="ld-stats" style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;position:relative;"></div>
      <button class="rca-hbtn" style="width:34px;font-size:16px;position:relative;" onclick="document.getElementById('ld-modal').remove()" title="Close">✕</button>
    </div>
    <div class="rca-tools"><div id="ld-chips" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
      <span style="margin-left:auto;font-size:10.5px;color:#8a93a9;">Nothing links until you tap ✅ — every link can be undone</span></div>
    <div id="ld-body" style="overflow-y:auto;flex:1;background:linear-gradient(180deg,#f3f6fd,#eef2fb);padding:12px 14px;"></div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) ov.remove(); });
  document.body.appendChild(ov);
  await ldLoad();
}
async function ldLoad(){
  try{
    const r=await fetch(`${_SB}/rest/v1/rpc/spawn_link_doctor_get`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:'{}'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    _ldData=await r.json();
  }catch(e){
    const b=document.getElementById('ld-body'); if(b) b.innerHTML='<div class="rca-empty" style="color:#DF1A35;">Could not load: '+_rcEsc(e.message)+'</div>';
    return;
  }
  ldRender();
}
function ldRender(){
  const d=_ldData||{}; const items=d.items||[]; const st=d.stats||{};
  const sub=document.getElementById('ld-sub');
  if(sub) sub.textContent=`Scanned ${d.age_min!=null?d.age_min+' min ago':'—'} · rescans every 15 min`;
  const stats=document.getElementById('ld-stats');
  if(stats) stats.innerHTML=
    `<div class="rca-glass"><div class="l">Unlinked feeds</div><div class="v">${st.orphan_feeds??'—'}</div></div>`+
    `<div class="rca-glass"><div class="l">Invisible income · 30d</div><div class="v">${st.orphan_amt!=null?_php(st.orphan_amt):'—'}</div></div>`+
    `<div class="rca-glass"><div class="l">Linked this week</div><div class="v">${(d.log||[]).length}</div></div>`;
  const cnt=k=>items.filter(i=>i.confidence===k).length;
  const chips=[['high','✅ Strong match',cnt('high')],['medium','🔍 Check',cnt('medium')],['conflict','⚠ Conflict',cnt('conflict')],['done','↩ Linked',(d.log||[]).length]];
  const ch=document.getElementById('ld-chips');
  if(ch) ch.innerHTML=chips.map(([k,l,n])=>`<button class="rca-chip${_ldView===k?' on':''}" onclick="_ldView='${k}';ldRender()">${l}<b>${n}</b></button>`).join('');
  const body=document.getElementById('ld-body'); if(!body) return;
  if(_ldView==='done'){
    const log=d.log||[];
    body.innerHTML=log.length? log.map(l=>`<div class="rca-day" style="margin-top:8px;padding:11px 14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <b style="color:#1a2250;">${_rcEsc(l.label)}</b>
        <span style="font-size:11px;color:#8a93a9;">${l.old_tg?`<s>${_rcEsc(l.old_tg)}</s> → `:''}<b style="color:#0f8c43;">${_rcEsc(l.new_tg)}</b></span>
        <span style="font-size:10px;color:#8a93a9;">${_rcEsc(l.applied_at)}</span>
        <button class="rca-undo" style="margin-left:auto;font-size:11px;" onclick="ldUndo(${l.id},this)">↩ undo</button></div>`).join('')
      : '<div class="rca-empty">No links applied yet.</div>';
    return;
  }
  const list=items.filter(i=>i.confidence===_ldView);
  if(!list.length){ body.innerHTML='<div class="rca-empty">🎉 Nothing here.</div>'; return; }
  // how many vendos each feed is suggested for (competing suggestions)
  const perFeed={}; items.forEach(i=>{ (perFeed[i.tg]=perFeed[i.tg]||[]).push(i.label); });
  body.innerHTML=list.map(i=>ldCard(i, perFeed[i.tg])).join('');
}
function ldCard(i, rivals){
  const pill = i.confidence==='high' ? '<span class="rca-pill" style="background:#d9f7e4;color:#0f8c43;">✅ Strong</span>'
             : i.confidence==='medium' ? '<span class="rca-pill" style="background:#fef3c7;color:#b45309;">🔍 Check</span>'
             : '<span class="rca-pill" style="background:#fee2e2;color:#DF1A35;">⚠ Conflict</span>';
  // fit bar: feed income in the vendo's last harvest window vs its coins
  let fit='';
  if(i.fit_ratio!=null && i.last_coins){
    const pct=Math.min(100, Math.round(Number(i.fit_ratio)*100));
    const good=Number(i.fit_ratio)>=0.8 && Number(i.fit_ratio)<=1.25;
    fit=`<div style="margin-top:8px;">
      <div style="display:flex;justify-content:space-between;font-size:10px;color:#8a93a9;"><span>Last harvest ${_rcEsc(i.last_harvest||'')}${i.last_collector?' · '+_rcEsc(i.last_collector):''}</span>
        <span>feed <b style="color:#1a2250;">${_php(i.fit_income)}</b> vs coins <b style="color:#1a2250;">${_php(i.last_coins)}</b> · <b style="color:${good?'#0f8c43':'#b45309'};">${Math.round(Number(i.fit_ratio)*100)}%</b></span></div>
      <div style="height:6px;background:#eef1f8;border-radius:99px;overflow:hidden;margin-top:3px;"><div style="height:100%;width:${pct}%;background:${good?'linear-gradient(90deg,#19b355,#0f8c43)':'linear-gradient(90deg,#FFB725,#f59e0b)'};"></div></div></div>`;
  }
  const why=(i.why||[]).map(w=>`<div style="font-size:10.5px;color:#44506b;margin-top:3px;">• ${_rcEsc(w)}</div>`).join('');
  const rival=(rivals&&rivals.length>1)?`<div style="font-size:10.5px;color:#9d174d;font-weight:700;margin-top:4px;">🔀 This feed is also suggested for: ${_rcEsc(rivals.filter(x=>x!==i.label).join(', '))} — link only the right one</div>`:'';
  const key=encodeURIComponent(JSON.stringify([i.vendo_id,i.tg]));
  return `<div class="rca-day" style="margin-top:10px;padding:13px 15px;" data-ld="${key}">
    <div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;">
      <div style="flex:1;min-width:240px;">
        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
          <b style="font-size:14px;color:#1a2250;">${_rcEsc(i.label)}</b>
          <span style="font-size:10.5px;color:#8a93a9;">${_rcEsc(i.area||'')}${i.n_harvests?` · ${i.n_harvests} harvests`:''}</span>${pill}</div>
        <div style="font-size:11.5px;margin-top:5px;line-height:1.5;">
          ${i.old_tg?`<span style="color:#9aa3b8;"><s>${_rcEsc(i.old_tg)}</s> <span style="font-size:10px;">silent since ${_rcEsc(i.old_last||'?')}</span></span><br>`:'<span style="color:#b45309;font-size:10.5px;">no TG name linked yet</span><br>'}
          → <b style="color:#025AC6;">${_rcEsc(i.tg)}</b>
          <span style="font-size:10.5px;color:#8a93a9;">· ${_php(i.feed_per_day)}/day · active since ${_rcEsc(i.new_first||'?')}</span>
        </div>
        ${why}${rival}${fit}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:stretch;min-width:120px;">
        <button class="rca-ok" onclick="ldApply('${key}',this)">✅ Link</button>
        <button class="rca-undo" style="border:1.5px solid #e2e8f6;border-radius:9px;padding:5px 8px;" onclick="ldReject('${key}',this)">✕ Not this one</button>
      </div>
    </div></div>`;
}
async function ldGetPw(){
  if(_ldPw) return _ldPw;
  const pw=await askAdminPw('Admin password — asked once for this Link Doctor session.');
  if(pw===null) return null;
  _ldPw=pw; return pw;
}
async function ldApply(key, btn){
  const [vid,tg]=JSON.parse(decodeURIComponent(key));
  const pw=await ldGetPw(); if(pw===null) return;
  btn.disabled=true; btn.textContent='Linking…';
  try{
    const r=await fetch(`${_SB}/rest/v1/rpc/spawn_link_apply`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},
      body:JSON.stringify({p_vendo_id:vid,p_tg:tg,p_pw:pw})});
    const j=await r.json();
    if(!r.ok){
      const msg=(j&&(j.message||j.hint))||('HTTP '+r.status);
      if(/password/i.test(msg)){ _ldPw=null; if(typeof markAdminPwWrong==='function') markAdminPwWrong(); }
      throw new Error(msg);
    }
    toast(`✅ Linked · ${j.resynced} harvest row${j.resynced===1?'':'s'} recalculated`+(j.old_tg?` · history before ${j.split_at} kept on the old feed`:''));
    _rcPingCache();
    await ldLoad();
    // refresh the recon view behind the popup so the new numbers show
    if(document.getElementById('rc-content')){ rcBypassCache=true; try{ await rcRun(); }catch(e){} rcBypassCache=false; }
  }catch(e){
    toast('❌ Not linked: '+e.message);
    btn.disabled=false; btn.textContent='✅ Link';
  }
}
async function ldReject(key, btn){
  const [vid,tg]=JSON.parse(decodeURIComponent(key));
  btn.disabled=true;
  try{
    await fetch(`${_SB}/rest/v1/rpc/spawn_link_reject`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_vendo_id:vid,p_tg:tg})});
    // remove locally — no need to wait for a reload
    _ldData.items=(_ldData.items||[]).filter(i=>!(i.vendo_id===vid&&i.tg===tg));
    ldRender();
  }catch(e){ toast('❌ '+e.message); btn.disabled=false; }
}
async function ldUndo(id, btn){
  const pw=await ldGetPw(); if(pw===null) return;
  btn.disabled=true; btn.textContent='…';
  try{
    const r=await fetch(`${_SB}/rest/v1/rpc/spawn_link_undo`,{method:'POST',headers:{..._HDR,'Content-Type':'application/json'},body:JSON.stringify({p_log_id:id,p_pw:pw})});
    const j=await r.json();
    if(!r.ok) throw new Error((j&&j.message)||('HTTP '+r.status));
    toast('↩ Link undone · '+j.resynced+' rows restored');
    _rcPingCache();
    await ldLoad();
  }catch(e){ toast('❌ Undo failed: '+e.message); btn.disabled=false; btn.textContent='↩ undo'; }
}

// Live re-read for the open popup. rcRun() → rcFilter() rebuilds the rows and
// rcFilter() re-renders this popup in place, keeping your filter and scroll.
async function rcRefreshCollector(collector){
  const btn = document.getElementById('rc-modal-refresh');
  if(btn){ btn.disabled = true; btn.textContent = '⏳ Reading…'; }
  _rcOpenCollector = collector || _rcOpenCollector;
  try{
    rcBypassCache = true;
    rcAllRows = [];
    await rcRun();
    if(document.getElementById('rc-modal')){
      rcRenderModal({force:true});
      if(!(window._rcDetail||{})[_rcOpenCollector]) toast('No rows for '+_rcOpenCollector+' in the current filter');
      else toast('✅ Refreshed');
    }
  }catch(e){
    toast('Refresh failed: '+e.message);
  }finally{
    rcBypassCache = false;
    const b2=document.getElementById('rc-modal-refresh');
    if(b2){ b2.disabled=false; b2.textContent='↻ Refresh'; }
  }
}

// ══════════════════════════════════════════════════════════
// HARVEST STATS — per-area, per-month comparison (analytics-style)
// ══════════════════════════════════════════════════════════
let _hstData = null;        // [{area, ym, harvests, coins, spawn}]
let _hstMetric = 'spawn';
let _hstChart = null;
const _HST_MONTHS = {'01':'Jan','02':'Feb','03':'Mar','04':'Apr','05':'May','06':'Jun','07':'Jul','08':'Aug','09':'Sep','10':'Oct','11':'Nov','12':'Dec'};
const _HST_COLORS = ['#025AC6','#FFB725','#028867','#C01176','#DF1A35','#311A8E','#0EA5E9','#F97316','#84CC16','#EC4899'];

// map a harvest's route_code to a combined group name (v3 groups; G1-3 merged)
function _hstGroupOf(route){
  const rc=(route||'').toUpperCase();
  if(rc==='GRP-A1'||rc==='GRP-A2'||rc==='GRP-A3') return 'Dipolog';
  if(rc==='GRP-B1'||rc==='GRP-B2'||rc==='GRP-B3') return 'Dapitan';
  if(rc==='GRP-A4') return 'Sindangan';
  if(rc==='GRP-A5') return 'Polanco';
  if(rc==='GRP-A6') return 'Roxas';
  return 'Pre-v3 / Admin';
}

async function hstLoad(){
  const load=document.getElementById('hst-loading');
  if(load){ load.style.display='block'; load.textContent='Loading harvest stats…'; }
  try{
    // pull all harvests this year (route_code, date, coins, spawn) via gateway
    const year=new Date().getFullYear();
    const rows=[]; let off=0;
    while(true){
      const r=await fetch(`${_SB}/rest/v1/harvests?harvest_date=gte.${year}-01-01&select=route_code,harvest_date,coins_total,spawn_share&limit=1000&offset=${off}`,{headers:_HDR});
      if(!r.ok) throw new Error('harvests '+r.status);
      const d=await r.json();
      if(!Array.isArray(d)||!d.length) break;
      rows.push(...d);
      if(d.length<1000) break;
      off+=1000;
    }
    // aggregate GROUP (from route_code) × month
    const agg={};
    rows.forEach(h=>{
      const area=_hstGroupOf(h.route_code);   // 'area' key reused as the group name
      const ym=(h.harvest_date||'').slice(0,7);
      if(!ym) return;
      const k=area+'|'+ym;
      if(!agg[k]) agg[k]={area, ym, harvests:0, coins:0, spawn:0};
      agg[k].harvests++;
      agg[k].coins += Number(h.coins_total||0);
      agg[k].spawn += Number(h.spawn_share||0);
    });
    _hstData = Object.values(agg);
    if(load) load.style.display='none';
    hstRender();
  }catch(e){
    if(load){ load.style.display='block'; load.textContent='Error: '+e.message; }
  }
}

function hstSetMetric(m, btn){
  _hstMetric=m;
  document.querySelectorAll('.hst-mbtn').forEach(b=>{
    const on=b.dataset.m===m;
    b.classList.toggle('on',on);
    b.style.background=on?'#025AC6':'#fff';
    b.style.color=on?'#fff':'#025AC6';
  });
  hstRender();
}

function hstRender(){
  if(!_hstData) return;
  const metric=_hstMetric;
  const metricLabel = metric==='spawn'?'Spawn Share':metric==='coins'?'Coins':'Harvests';
  const isMoney = metric!=='harvests';
  const titleEl=document.getElementById('hst-chart-title');
  if(titleEl) titleEl.textContent=metricLabel+' by Group · per Month';

  // axes
  const months=[...new Set(_hstData.map(d=>d.ym))].sort();
  const areas=[...new Set(_hstData.map(d=>d.area))].sort();
  // lookup
  const val=(area,ym)=>{ const d=_hstData.find(x=>x.area===area&&x.ym===ym); return d?Number(d[metric]||0):0; };
  const fmtV=v=> isMoney ? _php(v) : v.toLocaleString();

  // ── summary cards: total per area (across all months) ──
  const areaTotals=areas.map(a=>({area:a, total:months.reduce((s,m)=>s+val(a,m),0)})).sort((a,b)=>b.total-a.total);
  const grand=areaTotals.reduce((s,a)=>s+a.total,0);
  const sumEl=document.getElementById('hst-summary');
  if(sumEl){
    sumEl.innerHTML =
      `<div style="background:linear-gradient(135deg,#025AC6,#311A8E);color:#fff;border-radius:10px;padding:12px;">
        <div style="font-size:20px;font-weight:800;">${fmtV(grand)}</div>
        <div style="font-size:10px;opacity:.9;margin-top:2px;">Total ${metricLabel} (${months.length} mo)</div>
      </div>` +
      areaTotals.slice(0,7).map((a,i)=>`<div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px;border-left:3px solid ${_HST_COLORS[i%_HST_COLORS.length]};">
        <div style="font-size:17px;font-weight:800;color:#111827;">${fmtV(a.total)}</div>
        <div style="font-size:10px;color:var(--mu);margin-top:2px;">${a.area}</div>
      </div>`).join('');
  }

  // ── grouped bar chart: months on X, one bar-series per area ──
  const ctx=document.getElementById('hst-chart');
  if(ctx && window.Chart){
    if(_hstChart){ _hstChart.destroy(); _hstChart=null; }
    _hstChart=new Chart(ctx,{
      type:'bar',
      data:{
        labels: months.map(m=>{ const [y,mm]=m.split('-'); return (_HST_MONTHS[mm]||mm)+' '+y.slice(2); }),
        datasets: areas.map((a,i)=>({
          label:a,
          data: months.map(m=>val(a,m)),
          backgroundColor:_HST_COLORS[i%_HST_COLORS.length],
          borderRadius:4,
        }))
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        plugins:{
          legend:{position:'bottom', labels:{boxWidth:12, font:{size:11}}},
          tooltip:{callbacks:{label:c=>c.dataset.label+': '+fmtV(c.parsed.y)}}
        },
        scales:{
          x:{grid:{display:false}},
          y:{beginAtZero:true, ticks:{callback:v=> isMoney ? '₱'+(v/1000)+'k' : v}}
        }
      }
    });
  }

  // ── pivot table: rows=area, cols=month, with totals ──
  let H='<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="background:#025AC6;color:#fff;">'
    +'<th style="padding:8px 12px;text-align:left;">Group</th>'
    + months.map(m=>{ const [y,mm]=m.split('-'); return `<th style="padding:8px 12px;text-align:right;">${_HST_MONTHS[mm]||mm} ${y.slice(2)}</th>`; }).join('')
    +'<th style="padding:8px 12px;text-align:right;background:#0d47a1;">TOTAL</th></tr></thead><tbody>';
  const colTotals={}; months.forEach(m=>colTotals[m]=0);
  areaTotals.forEach((at,idx)=>{
    const a=at.area;
    H+=`<tr style="background:${idx%2?'#f8faff':'#fff'};"><td style="padding:7px 12px;font-weight:700;">${a}</td>`;
    months.forEach(m=>{ const v=val(a,m); colTotals[m]+=v; H+=`<td style="padding:7px 12px;text-align:right;color:${v?'#111827':'#d1d5db'};">${v?fmtV(v):'—'}</td>`; });
    H+=`<td style="padding:7px 12px;text-align:right;font-weight:800;color:#025AC6;">${fmtV(at.total)}</td></tr>`;
  });
  H+='<tr style="background:#e8f0fe;font-weight:800;border-top:2px solid #025AC6;"><td style="padding:8px 12px;">TOTAL</td>'
    + months.map(m=>`<td style="padding:8px 12px;text-align:right;color:#025AC6;">${fmtV(colTotals[m])}</td>`).join('')
    + `<td style="padding:8px 12px;text-align:right;color:#0d47a1;">${fmtV(grand)}</td></tr>`;
  H+='</tbody></table>';
  const tEl=document.getElementById('hst-table'); if(tEl) tEl.innerHTML=H;
}

/* ── AUTO-LOAD on panel activation ── */
(function(){
  const origShowP = window.showP;
  window.showP = function(panel, btn){
    if(origShowP) origShowP(panel, btn);
    if(panel==='dash') loadDashboard();
    if(panel==='harvest'){ htLoad(); lfConnect(); }
    if(panel==='vmap-top'){ setTimeout(()=>{ if(window._vmtMap) _vmtMap.invalidateSize(); },300); setTimeout(()=>{ if(window._vmtMap) _vmtMap.invalidateSize(); },700); }
  };
})();

setInterval(()=>{ if(hvNewActiveTab==='htable' && document.getElementById('panel-harvest')?.classList.contains('active')) htLoad(); }, 60000);
// auto-refresh removed — user clicks Refresh manually

async function loadProgress(){
  const el = document.getElementById('progress-content');
  el.innerHTML = '<div style="padding:30px;text-align:center;color:#6b7280;">Loading…</div>';
  document.getElementById('progress-updated').textContent = '';
  try {
    const phNow = new Date(Date.now() + (8*60*60*1000));
    const today = phNow.toISOString().slice(0,10);

    const [rH, rGPS] = await Promise.all([
      fetch(`${_SB}/rest/v1/harvests?harvest_date=eq.${today}&select=id,vendo_name,sheet_name,tg_name,area,collector,coins_total,net_collectible,spawn_share,harvested_at,collector_note&order=harvested_at.desc&limit=300`,{headers:_HDR}),
      Promise.resolve([])  // GPS built from vendo table below
    ]);
    const rows = await rH.json();
    // Build GPS points from vendos table using today's harvested vendo names
    let gpsRows = [];
    if(rows.length){
      const names = [...new Set(rows.map(h=>h.tg_name||h.sheet_name||h.vendo_name).filter(Boolean))];
      // fetch GPS from vendos for these names
      const nameChunks = [];
      for(let i=0;i<names.length;i+=20) nameChunks.push(names.slice(i,i+20));
      const gpsVendos = [];
      for(const chunk of nameChunks){
        const q = chunk.map(n=>`tg_name.eq.${encodeURIComponent(n)},sheet_name.eq.${encodeURIComponent(n)}`).join(',');
        try{
          const rv = await fetch(`${_SB}/rest/v1/vendos?or=(${q})&select=tg_name,sheet_name,lat,lng&lat=not.is.null`,{headers:_HDR});
          const vd = await rv.json();
          if(Array.isArray(vd)) gpsVendos.push(...vd);
        }catch(e){}
      }
      // Match harvest rows with vendo GPS
      const vendoGpsMap = {};
      gpsVendos.forEach(v=>{ const k=v.tg_name||v.sheet_name; if(k&&v.lat) vendoGpsMap[k]={lat:v.lat,lng:v.lng}; });
      gpsRows = rows.map(h=>{
        const key = h.tg_name||h.sheet_name||h.vendo_name;
        const gps = vendoGpsMap[key];
        if(!gps) return null;
        return {...h, lat_captured:gps.lat, lng_captured:gps.lng};
      }).filter(Boolean);
    }

    const totalCoins = rows.reduce((s,h)=>s+(parseFloat(h.coins_total)||0),0);
    const totalSpawn = rows.reduce((s,h)=>s+(parseFloat(h.spawn_share)||0),0);
    const collectors = [...new Set(rows.map(h=>h.collector).filter(Boolean))];

    let html = `<div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;">
      <div style="background:#fff;border:1.5px solid #e0e7ff;border-radius:10px;padding:10px 18px;flex:1;min-width:100px;text-align:center;">
        <div style="font-size:10px;color:#6b7280;margin-bottom:2px;text-transform:uppercase;letter-spacing:.5px;">Harvests</div>
        <div style="font-size:26px;font-weight:700;color:#1565c0;">${rows.length}</div>
      </div>
      <div style="background:#fff;border:1.5px solid #bbf7d0;border-radius:10px;padding:10px 18px;flex:1;min-width:100px;text-align:center;">
        <div style="font-size:10px;color:#6b7280;margin-bottom:2px;text-transform:uppercase;letter-spacing:.5px;">Coins</div>
        <div style="font-size:26px;font-weight:700;color:#15803d;">₱${Math.round(totalCoins).toLocaleString()}</div>
      </div>
      <div style="background:#fff;border:1.5px solid #bbf7d0;border-radius:10px;padding:10px 18px;flex:1;min-width:100px;text-align:center;">
        <div style="font-size:10px;color:#6b7280;margin-bottom:2px;text-transform:uppercase;letter-spacing:.5px;">Spawn Share</div>
        <div style="font-size:26px;font-weight:700;color:#15803d;">₱${Math.round(totalSpawn).toLocaleString()}</div>
      </div>
      <div style="background:#fff;border:1.5px solid #e0e7ff;border-radius:10px;padding:10px 18px;flex:1;min-width:100px;text-align:center;">
        <div style="font-size:10px;color:#6b7280;margin-bottom:2px;text-transform:uppercase;letter-spacing:.5px;">Collectors</div>
        <div style="font-size:26px;font-weight:700;color:#1565c0;">${collectors.length}</div>
      </div>
    </div>`;

    // Map
    if(window.L){
      html += `<div style="background:#fff;border:1.5px solid #e5e7eb;border-radius:12px;margin-bottom:14px;overflow:hidden;">
        <div style="background:#1e293b;color:#fff;padding:10px 16px;font-size:13px;font-weight:700;display:flex;align-items:center;gap:8px;">
          🗺 Live Field Map — Zamboanga del Norte
          <span style="font-size:10px;font-weight:400;opacity:.6;">${Array.isArray(gpsRows)?gpsRows.length:0} GPS points today</span>
          <div style="margin-left:auto;display:flex;gap:12px;font-size:10px;font-weight:400;">
            <span>🟢 &lt;30min</span><span>🟡 30–60min</span><span>🔴 &gt;1hr</span>
          </div>
        </div>
        <div id="progress-map" style="height:300px;width:100%;"></div>
      </div>`;
    }

    if(!rows.length){
      html += '<div style="padding:40px;text-align:center;color:#6b7280;font-size:13px;background:#fff;border-radius:10px;border:1px solid #e5e7eb;">No harvests today yet.</div>';
      el.innerHTML = html;
      if(window.L) _initProgressMap(gpsRows);
      document.getElementById('progress-updated').textContent = 'Updated ' + new Date().toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'});
      return;
    }

    const byCollector = {};
    rows.forEach(h => { const c=h.collector||'Unknown'; if(!byCollector[c]) byCollector[c]=[]; byCollector[c].push(h); });

    Object.entries(byCollector).forEach(([collector, harvests]) => {
      const cCoins = harvests.reduce((s,h)=>s+(parseFloat(h.coins_total)||0),0);
      const cSpawn = harvests.reduce((s,h)=>s+(parseFloat(h.spawn_share)||0),0);
      html += `<div style="background:#fff;border:1.5px solid #e5e7eb;border-radius:12px;margin-bottom:14px;overflow:hidden;">
        <div style="background:linear-gradient(135deg,#1565c0,#1976d2);color:#fff;padding:11px 16px;display:flex;align-items:center;gap:10px;">
          <div style="font-size:16px;font-weight:700;cursor:pointer;" onclick="lfFlyToCollector('${collector}')" title="Click to locate on map">👤 ${collector}</div>
          <span style="background:rgba(255,255,255,.2);padding:2px 10px;border-radius:10px;font-size:11px;">${harvests.length} harvested</span>
          <div style="margin-left:auto;display:flex;gap:18px;text-align:right;">
            <div><div style="font-size:10px;opacity:.7;">Coins</div><div style="font-weight:700;">₱${Math.round(cCoins).toLocaleString()}</div></div>
            <div><div style="font-size:10px;opacity:.7;">Spawn</div><div style="font-weight:700;">₱${Math.round(cSpawn).toLocaleString()}</div></div>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr style="background:#f8faff;border-bottom:1px solid #e5e7eb;">
            <th style="padding:7px 12px;text-align:left;color:#6b7280;font-weight:600;font-size:11px;">Time</th>
            <th style="padding:7px 12px;text-align:left;color:#6b7280;font-weight:600;font-size:11px;">Vendo</th>
            <th style="padding:7px 12px;text-align:left;color:#6b7280;font-weight:600;font-size:11px;">Area</th>
            <th style="padding:7px 12px;text-align:right;color:#6b7280;font-weight:600;font-size:11px;">Coins</th>
            <th style="padding:7px 12px;text-align:right;color:#6b7280;font-weight:600;font-size:11px;">Spawn</th>
          </tr></thead><tbody>`;
      harvests.forEach((h,i) => {
        const t = h.harvested_at?new Date(h.harvested_at).toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'}):'—';
        const name = h.sheet_name||h.vendo_name||h.tg_name||'—';
        const bg = i%2===0?'#fff':'#f9fafb';
        const sn = (name).replace(/'/g,"\'");
        html += `<tr style="background:${bg};cursor:pointer;" onmouseover="this.style.background='#eff6ff'" onmouseout="this.style.background='${bg}'" onclick="vmZoomToProgress('${sn}')">
          <td style="padding:7px 12px;border-bottom:1px solid #f3f4f6;color:#6b7280;white-space:nowrap;">${t}</td>
          <td style="padding:7px 12px;border-bottom:1px solid #f3f4f6;font-weight:500;color:#1e293b;cursor:pointer;" onclick="progressFlyTo(${JSON.stringify(sn).replace(/"/g,'&quot;')})" title="Show on map">${name} <span style="font-size:9px;color:#1565c0;">📍</span></td>
          <td style="padding:7px 12px;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:11px;">${h.area||'—'}</td>
          <td style="padding:7px 12px;border-bottom:1px solid #f3f4f6;text-align:right;font-weight:600;color:#1e293b;">₱${Math.round(h.coins_total||0).toLocaleString()}</td>
          <td style="padding:7px 12px;border-bottom:1px solid #f3f4f6;text-align:right;font-weight:600;color:#15803d;">₱${Math.round(h.spawn_share||0).toLocaleString()}</td>
        </tr>`;
      });
      html += `</tbody></table></div>`;
    });

    el.innerHTML = html;
    if(window.L) _initProgressMap(gpsRows);
    document.getElementById('progress-updated').textContent = 'Updated ' + new Date().toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'});
  } catch(e){
    el.innerHTML = `<div style="padding:20px;text-align:center;color:#dc2626;">Error: ${e.message}</div>`;
  }
}

let _progressMap = null;
function _initProgressMap(gpsRows){
  if(!window.L) return;
  setTimeout(()=>{
    const mapEl = document.getElementById('progress-map');
    if(!mapEl) return;
    if(_progressMap){ _progressMap.remove(); _progressMap=null; }
    _progressMap = L.map('progress-map').setView([8.15,123.27],10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap',maxZoom:19}).addTo(_progressMap);
    if(!Array.isArray(gpsRows)||!gpsRows.length) return;
    window._progressMarkers={};
    const now=Date.now(), bounds=[];
    gpsRows.forEach(row=>{
      if(!row.lat_captured||!row.lng_captured) return;
      const lat=parseFloat(row.lat_captured),lng=parseFloat(row.lng_captured);
      if(isNaN(lat)||isNaN(lng)) return;
      const minsAgo=row.harvested_at?(now-new Date(row.harvested_at).getTime())/60000:999;
      const color=minsAgo<30?'#16a34a':minsAgo<60?'#d97706':'#dc2626';
      const name=row.sheet_name||row.tg_name||'?';
      const t=row.harvested_at?new Date(row.harvested_at).toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'}):'—';
      const collector=row.collector||row.harvest_groups?.collector||'';
      const icon=L.divIcon({className:'',html:`<div style="text-align:center;"><div style="width:14px;height:14px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.4);margin:0 auto;"></div>${collector?`<div style="background:#1e293b;color:#fff;font-size:9px;font-weight:700;padding:1px 5px;border-radius:5px;white-space:nowrap;margin-top:2px;display:inline-block;">👤 ${collector}</div>`:''}<div style="background:${color};color:#fff;font-size:10px;font-weight:700;padding:2px 7px;border-radius:8px;white-space:nowrap;margin-top:2px;display:inline-block;">${name}</div><div style="color:#555;font-size:9px;">${t}</div></div>`,iconAnchor:[7,7]});
      const _m=L.marker([lat,lng],{icon}).addTo(_progressMap).bindPopup(`<b>${name}</b><br>${collector?'👤 '+collector+'<br>':''}${t}`); window._progressMarkers[name]=_m;
      _m.on('click',function(){ _progressMap.flyTo([lat,lng],18,{animate:true,duration:0.8}); });
      bounds.push([lat,lng]);
    });
    if(bounds.length===1)_progressMap.setView(bounds[0],15);
    else if(bounds.length>1)_progressMap.fitBounds(bounds,{padding:[40,40],maxZoom:15});
  },200);
}

function vmZoomToProgress(name){
  if(!_progressMap||!window._progressMarkers){ toast('Map loading…'); return; }
  const m=window._progressMarkers[name];
  if(m){
    _progressMap.flyTo(m.getLatLng(),18,{animate:true,duration:0.8});
    m.openPopup();
    // scroll map into view so user sees the zoom
    document.getElementById('progress-map')?.scrollIntoView({behavior:'smooth',block:'center'});
  } else {
    toast('No GPS pin for '+name);
  }
}

// Auto-refresh every 30 seconds when tab is active
setInterval(()=>{ if(hvNewActiveTab==='progress') loadProgress(); }, 30000);


// ═══════════════ RECONCILIATION RECEIPT TAB ═══════════════
function rcptInit(){
  const d=document.getElementById('rcpt-date');
  if(d && !d.value){ const n=new Date(); d.value=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'); }
  rcptLoad();
}
const _RCPT_PACK_LABELS={mix:'₱1k',peso:'₱300',bungkig:'Bungkig',bugi:'Bugi',bills:'Cash'};
const _RCPT_PACK_COLORS={mix:'#3B6FD4',peso:'#7B4FA6',bungkig:'#2BA89A',bugi:'#b45309',bills:'#F5A623'};
let _rcptData=null;
async function rcptLoad(){
  const date=document.getElementById('rcpt-date')?.value;
  if(!date) return;
  const listEl=document.getElementById('rcpt-list');
  if(listEl) listEl.innerHTML='<div style="padding:30px;text-align:center;color:#9ca3af;">Loading…</div>';
  try{
    const [harvests,packs,recons,expenses]=await Promise.all([
      fetch(`${_SB}/rest/v1/harvests?harvest_date=eq.${date}&select=id,collector,vendo_name,sheet_name,area,coins_total,spawn_share,harvested_at&order=collector.asc,harvested_at.asc&limit=2000`,{headers:_HDR}).then(r=>r.json()),
      fetch(`${_SB}/rest/v1/harvest_pack_items?harvest_date=eq.${date}&saved_by=eq.office&select=harvest_id,pack_type,amount&limit=5000`,{headers:_HDR}).then(r=>r.json()),
      fetch(`${_SB}/rest/v1/harvest_reconciliations?recon_date=eq.${date}&select=collector,confirmed_by,confirmed_at,spawn_share,expenses,net_to_remit,vendo_count&limit=200`,{headers:_HDR}).then(r=>r.json()),
      // NOT best-effort: expenses feed totalExp -> netRemit. A swallowed
      // failure here silently OVERSTATES "Net to Remit" by the whole expense
      // amount, so this must fail the load rather than default to [].
      _klFetch(`/rest/v1/collector_expenses?expense_date=eq.${date}&select=collector,category,description,amount&limit=500`).then(r=>r.json())
    ]);
    // pack map per harvest
    const packMap={};
    (packs||[]).forEach(p=>{ if(!packMap[p.harvest_id])packMap[p.harvest_id]={}; packMap[p.harvest_id][p.pack_type]=(packMap[p.harvest_id][p.pack_type]||0)+Number(p.amount||0); });
    const reconMap={}; (recons||[]).forEach(r=>reconMap[r.collector]=r);
    // group by collector
    const byCol={};
    (harvests||[]).forEach(h=>{ if(!byCol[h.collector])byCol[h.collector]=[]; byCol[h.collector].push(h); });
    const expByCol={}; (expenses||[]).forEach(e=>{ if(!expByCol[e.collector])expByCol[e.collector]=[]; expByCol[e.collector].push(e); });
    _rcptData={date,byCol,packMap,reconMap,expByCol};
    rcptRender();
  }catch(e){
    if(listEl) listEl.innerHTML='<div style="padding:24px;text-align:center;color:#dc2626;">Error: '+e.message+'</div>';
  }
}
function rcptRender(){
  const {date,byCol,packMap,reconMap,expByCol}=_rcptData;
  const cols=Object.keys(byCol).sort();
  let daySpawn=0, dayNet=0, dayShort=0, daySurplus=0;
  const cards=cols.map(col=>{
    const harvests=byCol[col];
    const recon=reconMap[col];
    const exps=expByCol[col]||[];
    let counted=0, spawn=0, bugi=0, shortT=0, surplusT=0;
    const rows=harvests.map(h=>{
      const pm=packMap[h.id]||{};
      const b=Number(pm.bugi||0);
      const cnt=Object.entries(pm).filter(([k])=>k!=='bugi').reduce((s,[,v])=>s+v,0);
      const sp=parseFloat(h.spawn_share||0);
      const gap=cnt>0?cnt-sp:null;
      counted+=cnt; spawn+=sp; bugi+=b;
      if(gap!=null){ if(gap<0)shortT+=Math.abs(gap); else if(gap>0)surplusT+=gap; }
      const hasP=cnt>0||b>0;
      const stCol=!hasP?'#9ca3af':gap===0?'#0F6E56':gap<0?'#dc2626':'#854F0B';
      const stTxt=!hasP?'⏳ Pending':gap===0?'✓ Match':gap<0?'Short '+fmt(Math.abs(gap)):'Surplus '+fmt(gap);
      const code=h.vendo_name?(h.vendo_name.substring(0,4).toUpperCase()):(h.sheet_name?h.sheet_name.substring(0,4).toUpperCase():'—');
      return `<div style="display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:0.5px solid #f1f5f9;">
        <span><b style="color:#1565c0;">${code}</b> · ${(h.vendo_name||h.sheet_name||'—')}</span>
        <span style="color:${stCol};font-weight:600;">${stTxt}</span></div>`;
    }).join('');
    const totalExp=exps.reduce((s,e)=>s+Number(e.amount||0),0);
    const netRemit=recon?parseFloat(recon.net_to_remit||0):(spawn-totalExp-bugi);
    const overallGap=counted>0?surplusT-shortT:null;
    daySpawn+=spawn; dayNet+=netRemit; dayShort+=shortT; daySurplus+=surplusT;
    const initial=col.charAt(0).toUpperCase();
    const isRecon=!!recon;
    const statusPill=isRecon
      ? `<span style="font-size:11px;background:#E1F5EE;color:#0F6E56;padding:2px 8px;border-radius:6px;margin-left:6px;">✓ Reconciled ${recon.confirmed_at?new Date(recon.confirmed_at).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit'}):''}</span>`
      : `<span style="font-size:11px;background:#f1f5f9;color:#6b7280;padding:2px 8px;border-radius:6px;margin-left:6px;">⏳ Pending</span>`;
    const countedBy=isRecon
      ? `👤 Counted by <b style="color:#1e293b;">${recon.confirmed_by||'—'}</b>`
      : 'not yet counted';
    const ov=overallGap===null?{c:'#6b7280',bg:'#f3f4f6',bd:'#e5e7eb',t:'Pending'}
      :overallGap===0?{c:'#0F6E56',bg:'#E1F5EE',bd:'#9FE1CB',t:'✓ Balanced'}
      :overallGap>0?{c:'#854F0B',bg:'#FAEEDA',bd:'#FAC775',t:'+'+fmt(overallGap)+' Surplus'}
      :{c:'#dc2626',bg:'#fef2f2',bd:'#fca5a5',t:'-'+fmt(Math.abs(overallGap))+' Deficit'};
    return `<div class="rcpt-card" style="background:#fff;border:0.5px solid #e5e7eb;border-radius:12px;padding:14px 16px;margin-bottom:10px;">
      <div onclick="rcptOpenModal(this)" style="display:flex;align-items:center;gap:12px;cursor:pointer;">
        <div style="width:40px;height:40px;border-radius:50%;background:${isRecon?'#E6F1FB':'#f1f5f9'};display:flex;align-items:center;justify-content:center;font-weight:700;color:${isRecon?'#1565c0':'#6b7280'};">${initial}</div>
        <div style="flex:1;">
          <div style="font-weight:700;font-size:15px;color:#1e293b;">${col}${statusPill}</div>
          <div style="font-size:12px;color:#6b7280;">${harvests.length} vendos · ${countedBy}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:18px;font-weight:800;color:#1565c0;">${fmt(netRemit)}</div>
          <div style="font-size:11px;color:#6b7280;">net remit</div>
        </div>
        <span class="rcpt-chev" style="color:#cbd5e1;font-size:18px;">▸</span>
      </div>
      <div class="rcpt-modal-title" style="display:none;">${col} · ${date} · ${harvests.length} vendos</div>
      <div class="rcpt-detail" style="display:none;margin-top:14px;border-top:0.5px solid #e5e7eb;padding-top:12px;">
        <div style="font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px;">Per Vendo</div>
        ${rows||'<div style="color:#9ca3af;font-size:13px;padding:8px 0;">No vendos</div>'}
        <div style="margin-top:12px;background:#E1F5EE;border:1px solid #9FE1CB;border-radius:8px;padding:12px;">
          <div style="font-size:11px;font-weight:700;color:#0F6E56;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">📋 Remittance Summary</div>
          <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;"><span style="color:#6b7280;">Total Spawn Share</span><span style="font-weight:700;">${fmt(spawn)}</span></div>
          ${shortT>0?`<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;"><span style="color:#dc2626;">Total Short</span><span style="color:#dc2626;font-weight:700;">−${fmt(shortT)}</span></div>`:''}
          ${surplusT>0?`<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;"><span style="color:#854F0B;">Total Surplus</span><span style="color:#854F0B;font-weight:700;">+${fmt(surplusT)}</span></div>`:''}
          ${bugi>0?`<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;"><span style="color:#b45309;">Bugi (Old Coins)</span><span style="color:#b45309;font-weight:700;">−${fmt(bugi)}</span></div>`:''}
          ${totalExp>0?`<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;"><span style="color:#dc2626;">Expenses</span><span style="color:#dc2626;font-weight:700;">−${fmt(totalExp)}</span></div>`:''}
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;padding:8px 0 0;border-top:0.5px solid #9FE1CB;margin-top:4px;"><span>Net to Remit</span><span style="color:#1565c0;">${fmt(netRemit)}</span></div>
          <div style="text-align:center;margin-top:10px;padding:8px;border-radius:8px;background:${ov.bg};border:1px solid ${ov.bd};">
            <div style="font-size:16px;font-weight:800;color:${ov.c};">${ov.t}</div>
            <div style="font-size:11px;color:#6b7280;">per-vendo pack count vs spawn share</div>
          </div>
          ${isRecon?`<div style="text-align:center;margin-top:8px;font-size:11px;color:#6b7280;">👤 Counted &amp; confirmed by <b style="color:#1e293b;">${recon.confirmed_by||'—'}</b>${recon.confirmed_at?' · '+new Date(recon.confirmed_at).toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):''}</div>`:''}
        </div>
      </div>
    </div>`;
  }).join('');
  // summary stats
  const dayOverall=daySurplus-dayShort;
  const ovc=dayOverall===0?{c:'#0F6E56',bg:'#E1F5EE'}:dayOverall>0?{c:'#854F0B',bg:'#FAEEDA'}:{c:'#dc2626',bg:'#fef2f2'};
  const sumEl=document.getElementById('rcpt-summary');
  if(sumEl) sumEl.innerHTML=`
    <div style="background:#f8faff;border-radius:8px;padding:12px;"><div style="font-size:12px;color:#6b7280;">Collectors</div><div style="font-size:22px;font-weight:800;">${cols.length}</div></div>
    <div style="background:#f8faff;border-radius:8px;padding:12px;"><div style="font-size:12px;color:#6b7280;">Total Spawn</div><div style="font-size:22px;font-weight:800;">${fmt(daySpawn)}</div></div>
    <div style="background:#f8faff;border-radius:8px;padding:12px;"><div style="font-size:12px;color:#6b7280;">Net to Remit</div><div style="font-size:22px;font-weight:800;color:#1565c0;">${fmt(dayNet)}</div></div>
    <div style="background:${ovc.bg};border-radius:8px;padding:12px;"><div style="font-size:12px;color:${ovc.c};">Overall</div><div style="font-size:22px;font-weight:800;color:${ovc.c};">${dayOverall>0?'+':''}${dayOverall===0?'₱0':(dayOverall<0?'−'+fmt(Math.abs(dayOverall)):''+fmt(dayOverall))}</div></div>`;
  const listEl=document.getElementById('rcpt-list');
  if(listEl) listEl.innerHTML=cols.length?cards:'<div style="padding:30px;text-align:center;color:#9ca3af;">No harvests for this date</div>';
}
function rcptOpenModal(hdr){
  const card=hdr.closest('.rcpt-card');
  const detail=card.querySelector('.rcpt-detail');
  const title=card.querySelector('.rcpt-modal-title');
  if(!detail) return;
  // remove any existing modal
  document.getElementById('rcpt-modal-overlay')?.remove();
  const ov=document.createElement('div');
  ov.id='rcpt-modal-overlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };
  ov.innerHTML=`<div style="background:#fff;border-radius:14px;width:100%;max-width:520px;max-height:88vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.3);">
    <div style="position:sticky;top:0;background:linear-gradient(135deg,#1565c0,#1e3cb8);color:#fff;padding:14px 18px;border-radius:14px 14px 0 0;display:flex;justify-content:space-between;align-items:center;">
      <div style="font-size:15px;font-weight:700;">🧾 ${title?title.textContent:'Receipt'}</div>
      <button onclick="document.getElementById('rcpt-modal-overlay').remove()" style="background:rgba(255,255,255,.2);border:none;color:#fff;font-size:18px;width:30px;height:30px;border-radius:50%;cursor:pointer;line-height:1;">✕</button>
    </div>
    <div style="padding:16px;">${detail.innerHTML}</div>
  </div>`;
  document.body.appendChild(ov);
}

/* ══ KEYS — Key Monitoring (taken / returned) ══ */
let _klRows = [];
const KL_AREAS = ['POLANCO','BANDERA','ROXAS','KATIPUNAN','SANGKOL','COGON','SINAMAN','DICAYAS','MINAOG','PUNTA','EGOT/ESTAKA','GULAYON/GALAS','TURNO','SANTA ISABEL','MIPUTAK','DAPITAN AREAS'];

function klBuildAreas(){
  const box = document.getElementById('kl-area-box');
  if(!box || box.children.length) return;
  box.innerHTML = KL_AREAS.map(a=>
    '<label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#374151;cursor:pointer;">'
    + '<input type="checkbox" class="kl-area-cb" value="'+klEsc(a)+'" style="width:15px;height:15px;cursor:pointer;">'+klEsc(a)+'</label>'
  ).join('');
}

function klSelectedAreas(){
  return Array.from(document.querySelectorAll('#kl-area-box .kl-area-cb:checked')).map(c=>c.value);
}

function klClearAreas(){
  document.querySelectorAll('#kl-area-box .kl-area-cb').forEach(c=>c.checked=false);
}

function klEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Build JSON arguments for an inline handler that lives inside a SINGLE-quoted
// HTML attribute (onclick='fn(...)'). Raw JSON.stringify breaks the attribute
// as soon as a value contains an apostrophe — e.g. "Dodong's Eatery" — which
// silently kills the click. Encode to HTML entities; the browser decodes them
// back to valid JS before the handler is parsed.
function klArg(){
  return Array.prototype.map.call(arguments, function(a){ return JSON.stringify(a===undefined?null:a); }).join(',')
    .replace(/&/g,'&amp;').replace(/'/g,'&#39;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// TRIAL applies ONLY to the automatic scanned entries coming from v4 and
// spawn-keys (they stamp is_test=true). Manual entries logged here are real.
// So there is NO tab-wide trial banner — instead each scanned/trial row is
// badged individually in klRender(). This just clears any old tab banner.
function klCheckTrial(){
  const badge = document.getElementById('keys-trial-badge');
  if(badge) badge.style.display = 'none';
  const ban = document.getElementById('keys-trial-banner');
  if(ban) ban.remove();
}

/* ── Keys pane: gateway-aware fetch ───────────────────────────────────────
   All /rest/v1/* calls are rewritten to spawn-gw-admin by the interceptor in
   dash.0.core.js. That edge worker can return a transient 502/503/504/429 when
   it is cold or at its concurrency limit. Reads retry with backoff; writes
   never auto-retry (a duplicate custody record costs more than one manual
   press). Every non-OK response throws a readable error so callers can no
   longer swallow a failure into an empty list. */
async function _klFetch(path, opts, tries){
  const o    = opts || {};
  const max  = (tries == null) ? 3 : tries;
  const meth = (o.method || 'GET').toUpperCase();
  let lastErr = null;
  for(let a = 1; a <= max; a++){
    let r;
    try{
      r = await fetch(_SB + path, Object.assign({}, o, {
        headers: Object.assign({}, _HDR, o.headers || {})
      }));
    }catch(e){
      lastErr = new Error('network error — ' + ((e && e.message) || e));
      if(meth === 'GET' && a < max){ await new Promise(s=>setTimeout(s, 400*a)); continue; }
      throw lastErr;
    }
    if(r.ok) return r;
    const transient = (r.status===502 || r.status===503 || r.status===504 || r.status===429);
    if(transient && meth === 'GET' && a < max){
      console.warn('[KEYS] HTTP '+r.status+' on '+path+' — retry '+a+'/'+(max-1));
      await new Promise(s=>setTimeout(s, 400*a));
      continue;
    }
    let t = '';
    try{ t = await r.text(); }catch(e){}
    throw new Error('HTTP ' + r.status + (t ? (' — ' + String(t).slice(0,200)) : ''));
  }
  throw lastErr || new Error('request failed');
}

/* Non-blocking warning strip above the Keys list. Pass '' to clear. */
/* Non-blocking warning strip above a keys list. Pass '' to clear.
   anchorId/warnId default to the Borrow Log pane so existing calls are unchanged. */
function klWarn(msg, anchorId, warnId){
  const aId = anchorId || 'kl-list';
  const wId = warnId || (aId === 'kl-list' ? 'kl-warn' : aId + '-warn');
  let el = document.getElementById(wId);
  if(!msg){ if(el) el.remove(); return; }
  if(!el){
    const list = document.getElementById(aId);
    if(!list || !list.parentNode) return;
    el = document.createElement('div');
    el.id = wId;
    el.style.cssText = 'margin:10px 14px;padding:10px 14px;background:#FEF3C7;border:1.5px solid #FFB725;border-radius:10px;color:#92400E;font-size:12px;font-weight:700;line-height:1.5;';
    list.parentNode.insertBefore(el, list);
  }
  el.textContent = '⚠️ ' + msg;
}

function klLoad(){
  const list = document.getElementById('kl-list');
  if(list) list.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;">Loading…</div>';
  klCheckTrial();
  klBuildAreas();
  // default date to today
  const dEl = document.getElementById('kl-date');
  if(dEl && !dEl.value){ const n=new Date(); dEl.value = n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'); }
  // populate collector dropdown (rebuild each load to avoid duplicates)
  const sel = document.getElementById('kl-name');
  if(sel){
    const cur = sel.value;
    _klFetch('/rest/v1/collectors?select=name&active=eq.true&order=name.asc')
      .then(r=>r.json())
      .then(cs=>{
        sel.innerHTML = '<option value="">— Select Collector —</option>';
        if(Array.isArray(cs)){ cs.forEach(c=>{ const o=document.createElement('option'); o.value=c.name; o.textContent=c.name; sel.appendChild(o); }); }
        if(cur) sel.value = cur;
        klWarn('');
      })
      .catch(e=>{ klWarn('Collector list did not load ('+e.message+'). Reload the tab before logging any key.'); });
  }
  Promise.all([
    _klFetch('/rest/v1/key_logs?select=*&order=taken_at.desc&limit=500').then(r=>r.json()),
    _klFetch('/rest/v1/key_items?select=*&order=id.asc&limit=2000').then(r=>r.json())
  ])
    .then(([rows, items])=>{ _klRows = Array.isArray(rows)?rows:[]; _klItems = Array.isArray(items)?items:[]; klRender(); })
    .catch(e=>{
      // Previously key_items failures fell back to [] — that renders a custody
      // list with zero keys attached, which reads as "nothing is out". Show the
      // error instead of wrong data.
      if(list) list.innerHTML = '<div style="padding:20px;color:#DF1A35;font-weight:700;line-height:1.6;">Load error: '+klEsc(e.message)
        + '<div style="font-weight:600;color:#6b7280;font-size:12px;margin-top:6px;">The list below may be incomplete — do not rely on it until this loads.</div>'
        + '<button onclick="klLoad()" style="margin-top:12px;padding:9px 18px;background:#025AC6;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">↻ Retry</button></div>';
    });
}

let _klItems = [];
const KI_VAR = { original:'Original', duplicate:'Duplicate', pungpung:'Pungpung' };
const KI_LBL = it => it.key_kind==='board' ? '🔌 BOARD KEY' : ('🪙 Coins ('+(KI_VAR[it.coin_variant]||it.coin_variant||'?')+')');

/* per-key checkbox: mark a single key_items row returned (password 101510) */
function kiToggle(itemId, makeReturned){
  const it = _klItems.find(x=>x.id===itemId); if(!it) return;
  const verb = makeReturned ? 'RETURNED' : 'NOT returned';
  const old = document.getElementById('ki-pw-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'ki-pw-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:380px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,'+(makeReturned?'#028867':'#DF1A35')+',#311A8E);padding:18px 22px;color:#fff;">'
    +   '<div style="font-size:17px;font-weight:800;">🔑 Mark '+verb+'</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:3px;">'+klEsc(it.vendo_name)+' · '+KI_LBL(it)+'</div>'
    + '</div>'
    + '<div style="padding:18px 22px;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">🔒 Password</label>'
    +   '<input id="ki-pw" type="password" inputmode="numeric" placeholder="Enter password" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" onkeydown="if(event.key===\'Enter\')kiConfirm('+itemId+','+(makeReturned?'true':'false')+')">'
    +   '<div id="ki-pw-err" style="color:#DF1A35;font-size:12px;font-weight:700;margin-top:8px;display:none;">❌ Wrong password.</div>'
    +   '<div style="display:flex;gap:8px;margin-top:18px;">'
    +     '<button onclick="kiClosePw()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="kiConfirm('+itemId+','+(makeReturned?'true':'false')+')" style="flex:2;padding:11px;background:'+(makeReturned?'#028867':'#DF1A35')+';color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Confirm</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) kiClosePw(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const p=document.getElementById('ki-pw'); if(p) p.focus(); }, 60);
}

function kiClosePw(){ const ov=document.getElementById('ki-pw-modal'); if(ov) ov.remove(); klRender(); }

function kiConfirm(itemId, makeReturned){
  const pw = (document.getElementById('ki-pw')||{}).value || '';
  const err = document.getElementById('ki-pw-err');
  if(pw !== KL_RETURN_PW){ if(err) err.style.display='block'; const p=document.getElementById('ki-pw'); if(p){p.value='';p.focus();} return; }
  const body = makeReturned
    ? { returned:true, returned_at:new Date().toISOString() }
    : { returned:false, returned_at:null };
  fetch(_SB+'/rest/v1/key_items?id=eq.'+itemId, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});}
      const ov=document.getElementById('ki-pw-modal'); if(ov) ov.remove();
      // auto-close parent log when all its items are returned
      const it = _klItems.find(x=>x.id===itemId);
      if(it && it.key_log_id){
        const sibs = _klItems.filter(x=>x.key_log_id===it.key_log_id);
        sibs.forEach(s=>{ if(s.id===itemId) s.returned = makeReturned; });
        const allBack = sibs.every(s=>s.returned);
        return fetch(_SB+'/rest/v1/key_logs?id=eq.'+it.key_log_id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR),
          body:JSON.stringify(allBack ? {returned:true, returned_at:new Date().toISOString()} : {returned:false, returned_at:null})});
      }
    })
    .then(()=>klLoad())
    .catch(e=>alert('Update failed: '+e.message));
}

function klAdd(){
  const name = document.getElementById('kl-name').value.trim();
  const areas = klSelectedAreas();
  const area = areas.join(', ');
  const count = parseInt(document.getElementById('kl-count').value,10)||0;
  const kdate = document.getElementById('kl-date').value || null;
  const notes = document.getElementById('kl-notes').value.trim();
  if(!name){ alert('Select collector name'); return; }
  if(!areas.length){ alert('Check at least one area'); return; }
  const body = { record_type:'collector', collector_name:name, area:area||null, keys_taken:count, key_date:kdate, notes:notes||null, returned:false };
  const btn = document.querySelector('[onclick="klAdd()"]');
  if(btn){ btn.disabled = true; btn.dataset.klLbl = btn.textContent; btn.textContent = 'Saving…'; }
  // tries=1 on purpose: a write is never auto-retried. A silent duplicate
  // custody row is worse than asking the keeper to press Save again.
  _klFetch('/rest/v1/key_logs', {method:'POST', headers:{'Prefer':'return=minimal'}, body:JSON.stringify(body)}, 1)
    .then(()=>{
      document.getElementById('kl-name').value='';
      document.getElementById('kl-notes').value='';
      document.getElementById('kl-count').value='1';
      klClearAreas();
      klWarn('');
      klLoad();
    })
    .catch(e=>{
      const busy = /HTTP (502|503|504|429)\b/.test(e.message) || /network error/.test(e.message);
      alert(busy
        ? '⚠️ NOT SAVED — server busy.\n\nNothing was written. Your entries are still on the form. Press "Log Keys" again.'
        : '❌ NOT SAVED.\n\n' + e.message + '\n\nYour entries are still on the form.');
      klWarn('Last save did not go through — the key was NOT logged.');
    })
    .finally(()=>{ if(btn){ btn.disabled = false; btn.textContent = btn.dataset.klLbl || '✓ Log Keys'; } });
}

function klOpenLineman(){
  const old = document.getElementById('kl-lineman-modal'); if(old) old.remove();
  _lmVendos = [];
  const now = new Date();
  const today = now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
  const ov = document.createElement('div');
  ov.id = 'kl-lineman-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99998;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:480px;width:100%;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,#025AC6,#311A8E);padding:18px 22px;color:#fff;display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;z-index:2;">'
    +   '<div style="font-size:18px;font-weight:800;">🛠️ Lineman WiFi Key</div>'
    +   '<button onclick="klCloseLineman()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>'
    + '</div>'
    + '<div style="padding:18px 22px;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Lineman Name</label>'
    +   '<input id="kl-lm-name" list="kc-by-list" placeholder="e.g. Jericho" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:14px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Add vendo he took keys for</label>'
    +   '<div style="position:relative;margin-bottom:12px;">'
    +     '<input id="kl-lm-vq" placeholder="🔍 Search vendo then click to add..." oninput="lmVendoInput()" autocomplete="off" style="width:100%;padding:10px 12px;border:1.5px solid #025AC6;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;">'
    +     '<div id="kl-lm-vres" style="position:absolute;top:100%;left:0;right:0;background:#fff;border:1.5px solid #025AC6;border-radius:8px;max-height:200px;overflow-y:auto;z-index:60;display:none;box-shadow:0 8px 20px rgba(0,0,0,.15);"></div>'
    +   '</div>'
    +   '<div id="kl-lm-vlist" style="margin-bottom:12px;"></div>'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Reason (why the wifi key was taken)</label>'
    +   '<input id="kl-lm-reason" placeholder="e.g. move the box, repair..." style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:12px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Date</label>'
    +   '<input id="kl-lm-date" type="date" value="'+today+'" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:12px;outline:none;">'
    +   '<div id="kl-lm-preview" style="display:none;background:#f0f7ff;border:1.5px dashed #025AC6;border-radius:9px;padding:11px 13px;margin-bottom:16px;font-size:12px;color:#1e3a8a;font-weight:700;white-space:pre-line;line-height:1.6;"></div>'
    +   '<div style="display:flex;gap:8px;">'
    +     '<button onclick="klCloseLineman()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="klAddLineman()" style="flex:2;padding:11px;background:#025AC6;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Log Lineman Key</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) klCloseLineman(); });
  document.body.appendChild(ov);
  kcEnsureNames();
  lmRenderVendos();
  setTimeout(()=>{ const n=document.getElementById('kl-lm-name'); if(n) n.focus(); }, 60);
}

// multiple vendos per lineman borrow record
let _lmVendos = [], _lmVT = null, _lmSeq = 0;

const LM_KEYS = [
  {k:'coin_duplicate', lbl:'🪙 Coin Key — Duplicate'},
  {k:'coin_pungpung',  lbl:'🪙 Coin Key sa Pungpung'},
  {k:'board',          lbl:'🔌 Board Key'}
];
const LM_SHORT = { coin_original:'Coins (Original)', coin_duplicate:'Coins (Duplicate)', coin_pungpung:'Coins (Pungpung)', board:'Board' };


/* Vendo name lookups are plain reads and must not depend on the admin gateway
   token. _HDR uses apikey 'gw', which dash.0.core.js reroutes through
   spawn-gw-admin; with no token in the session it 401s and the search box
   silently showed "No vendo found." _VS_HDR talks straight to PostgREST with
   the anon key, exactly like the Fobs pane already does. */
var _VS_HDR = {'apikey':_ANON,'Authorization':'Bearer '+_ANON,'Content-Type':'application/json'};

function lmVendoInput(){
  clearTimeout(_lmVT);
  const q = (document.getElementById('kl-lm-vq')||{}).value.trim();
  const box = document.getElementById('kl-lm-vres');
  if(!box) return;
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  _lmVT = setTimeout(()=>{
    const enc = encodeURIComponent('*'+q+'*');
    fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area&or=(sheet_name.ilike.'+enc+',tg_name.ilike.'+enc+',owner_name.ilike.'+enc+')&limit=12', {headers:_VS_HDR})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(rows=>{
        if(!Array.isArray(rows) || !rows.length){ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#6b7280;">No vendo found.</div>'; box.style.display='block'; return; }
        box.innerHTML = rows.map(v=>{
          const nm = v.sheet_name || v.tg_name || v.owner_name || ('#'+v.id);
          return '<div onclick=\'lmAddVendo('+klArg(v.id,nm,v.area||'')+')\' '
            + 'style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;" '
            + 'onmouseover="this.style.background=\'#f0f7ff\'" onmouseout="this.style.background=\'#fff\'">'
            + '<b style="color:#311A8E;">'+klEsc(nm)+'</b>'
            + (v.area?' · <span style="color:#025AC6;font-weight:700;">'+klEsc(v.area)+'</span>':'')
            + '</div>';
        }).join('');
        box.style.display='block';
      })
      .catch(e=>{ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#DF1A35;font-weight:700;">Search failed \u2014 '+(e&&e.message||'error')+'</div>'; box.style.display='block'; });
  }, 300);
}

function lmAddVendo(id, name, area){
  const box = document.getElementById('kl-lm-vres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const vq = document.getElementById('kl-lm-vq'); if(vq) vq.value='';
  if(_lmVendos.some(v=>v.id===id)){ alert('This vendo is already added: '+name); return; }
  _lmVendos.push({row:++_lmSeq, id:id, name:name, area:area||null, keys:{}});
  lmRenderVendos();
}

function lmRemoveVendo(row){
  _lmVendos = _lmVendos.filter(v=>v.row!==row);
  lmRenderVendos();
}

function lmSetKey(row, k, on){
  const v = _lmVendos.find(x=>x.row===row); if(!v) return;
  v.keys[k] = on;
  lmCompile();
}

function lmRenderVendos(){
  const el = document.getElementById('kl-lm-vlist');
  if(!el) return;
  if(!_lmVendos.length){
    el.innerHTML = '<div style="padding:14px;text-align:center;color:#9ca3af;font-size:12px;border:1.5px dashed #e5e7eb;border-radius:9px;">No vendo yet. Search above to add.</div>';
    lmCompile();
    return;
  }
  el.innerHTML = _lmVendos.map(v=>
    '<div style="border:1.5px solid #025AC6;border-radius:9px;padding:10px 12px;margin-bottom:8px;background:#f8fbff;">'
    + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:7px;">'
    +   '<div style="font-size:13px;font-weight:800;color:#311A8E;">'+klEsc(v.name)+(v.area?' <span style="font-size:10px;color:#025AC6;">· '+klEsc(v.area)+'</span>':'')+'</div>'
    +   '<button onclick="lmRemoveVendo('+v.row+')" style="background:#fff;border:1.5px solid #fca5a5;color:#DF1A35;width:26px;height:26px;border-radius:7px;font-size:13px;cursor:pointer;font-family:inherit;flex-shrink:0;">✕</button>'
    + '</div>'
    + LM_KEYS.map(kk=>
        '<label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:#374151;cursor:pointer;padding:2px 0;">'
        + '<input type="checkbox" '+(v.keys[kk.k]?'checked':'')+' onchange="lmSetKey('+v.row+',\''+kk.k+'\',this.checked)" style="width:15px;height:15px;cursor:pointer;">'
        + kk.lbl + '</label>'
      ).join('')
    + '</div>'
  ).join('');
  lmCompile();
}

// auto-compiled message of everything clicked
function lmCompile(){
  const pv = document.getElementById('kl-lm-preview');
  if(!pv) return;
  if(!_lmVendos.length){ pv.style.display='none'; return; }
  const lines = _lmVendos.map(v=>{
    const picked = LM_KEYS.filter(kk=>v.keys[kk.k]).map(kk=>LM_SHORT[kk.k]);
    if(!picked.length) return '⚠️ '+v.name+' — no key checked';
    const only = (picked.length===1 && picked[0]==='Board') ? ' Key only' : '';
    return '• '+v.name+' — '+picked.join(', ')+only;
  });
  const total = _lmVendos.reduce((s,v)=>s+LM_KEYS.filter(kk=>v.keys[kk.k]).length, 0);
  pv.style.display='block';
  pv.textContent = '📝 Compiled ('+total+' key'+(total===1?'':'s')+' · '+_lmVendos.length+' vendo'+(_lmVendos.length===1?'':'s')+'):\n'+lines.join('\n');
}

function klCloseLineman(){ const ov=document.getElementById('kl-lineman-modal'); if(ov) ov.remove(); _lmVendos=[]; }

function klAddLineman(){
  const lineman = ((document.getElementById('kl-lm-name')||{}).value||'').trim();
  const reason  = ((document.getElementById('kl-lm-reason')||{}).value||'').trim();
  const kdate   = (document.getElementById('kl-lm-date')||{}).value || null;
  if(!lineman){ alert('Enter lineman name'); return; }
  if(!_lmVendos.length){ alert('Search and pick a vendo first'); return; }
  const items = [];
  const bad = [];
  _lmVendos.forEach(v=>{
    const picked = LM_KEYS.filter(kk=>v.keys[kk.k]);
    if(!picked.length){ bad.push(v.name); return; }
    picked.forEach(kk=>{
      items.push({
        vendo_id: v.id, vendo_name: v.name, area: v.area,
        key_kind: kk.k==='board' ? 'board' : 'coin',
        coin_variant: kk.k==='board' ? null : kk.k.replace('coin_',''),
        returned: false
      });
    });
  });
  if(bad.length){ alert('No keys checked for:\n\n'+bad.map(b=>'  • '+b).join('\n')+'\n\nCheck a key or remove them.'); return; }
  if(!items.length){ alert('Check at least one key'); return; }
  const areas = Array.from(new Set(_lmVendos.map(v=>v.area).filter(Boolean))).join(', ');
  const compiled = (document.getElementById('kl-lm-preview')||{}).textContent || '';
  const body = { record_type:'lineman', collector_name:lineman, lineman:lineman,
                 wifi_key: compiled.split('\n').slice(1).join(' · ').replace(/^• /,'').replace(/ · • /g,' · '),
                 lineman_reason:reason||null, key_date:kdate, keys_taken:items.length,
                 area:areas||null, returned:false };
  fetch(_SB+'/rest/v1/key_logs', {method:'POST', headers:Object.assign({'Prefer':'return=representation'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} return r.json(); })
    .then(rows=>{
      const logId = Array.isArray(rows)&&rows[0] ? rows[0].id : null;
      if(!logId) throw new Error('no log id returned');
      items.forEach(it=>{ it.key_log_id = logId; });
      return fetch(_SB+'/rest/v1/key_items', {method:'POST', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(items)});
    })
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} klCloseLineman(); klLoad(); })
    .catch(e=>alert('Save failed: '+e.message));
}

const KL_RETURN_PW = '101510';

function klMarkReturned(id){
  const rec = _klRows.find(r=>r.id===id) || {};
  const stamp = new Date();
  const stampStr = stamp.toLocaleString('en-PH',{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true});
  // remove any existing modal
  const old = document.getElementById('kl-return-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'kl-return-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,#028867,#025AC6);padding:20px 22px;color:#fff;">'
    +   '<div style="font-size:19px;font-weight:800;display:flex;align-items:center;gap:8px;">🔑 Return Keys</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:3px;">'+klEsc(rec.collector_name||'')+' · '+klEsc(rec.area||'—')+'</div>'
    + '</div>'
    + '<div style="padding:20px 22px;">'
    +   '<div style="background:#f0fdf9;border:1.5px solid #028867;border-radius:10px;padding:10px 12px;margin-bottom:16px;font-size:12px;color:#065f46;">'
    +     '📅 Return stamp: <b>'+stampStr+'</b> <span style="color:#059669;">(auto)</span>'
    +   '</div>'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Return notes (optional)</label>'
    +   '<input id="kl-rt-note" placeholder="remarks..." style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:14px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">🔒 Password</label>'
    +   '<input id="kl-rt-pw" type="password" inputmode="numeric" placeholder="Enter password to confirm" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" onkeydown="if(event.key===\'Enter\')klConfirmReturn('+id+')">'
    +   '<div id="kl-rt-err" style="color:#DF1A35;font-size:12px;font-weight:700;margin-top:8px;display:none;">❌ Wrong password.</div>'
    +   '<div style="display:flex;gap:8px;margin-top:20px;">'
    +     '<button onclick="klCloseReturn()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="klConfirmReturn('+id+')" style="flex:2;padding:11px;background:#028867;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Confirm Return</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) klCloseReturn(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const p=document.getElementById('kl-rt-pw'); if(p) p.focus(); }, 60);
}

function klCloseReturn(){
  const ov = document.getElementById('kl-return-modal'); if(ov) ov.remove();
}

function klConfirmReturn(id){
  const pw = (document.getElementById('kl-rt-pw')||{}).value || '';
  const err = document.getElementById('kl-rt-err');
  if(pw !== KL_RETURN_PW){ if(err) err.style.display='block'; const p=document.getElementById('kl-rt-pw'); if(p){p.value='';p.focus();} return; }
  const note = (document.getElementById('kl-rt-note')||{}).value.trim();
  const body = { returned:true, returned_at:new Date().toISOString(), returned_notes:note||null };
  fetch(_SB+'/rest/v1/key_logs?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} klCloseReturn(); klLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function klUndoReturn(id){
  if(!confirm('Mark this key as NOT returned again?')) return;
  const body = { returned:false, returned_at:null, returned_notes:null };
  fetch(_SB+'/rest/v1/key_logs?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} klCloseDetail(); klLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function klDelete(id){
  // custody-safe delete: never destroy return history
  const kids = _klItems.filter(x=>x.key_log_id===id);
  const back = kids.filter(x=>x.returned);
  if(back.length){
    alert('🔒 This record cannot be deleted.\n\n'
      + back.length+' of '+kids.length+' key(s) already marked returned:\n'
      + back.map(x=>'  ✅ '+x.vendo_name+' — '+KI_LBL(x)).join('\n')
      + '\n\nDeleting would lose the return history. Uncheck the returned key(s) first (password '+KL_RETURN_PW+') if you really want to delete.');
    return;
  }
  const warn = kids.length
    ? 'Delete this key record permanently?\n\nThis also deletes '+kids.length+' key(s) not yet returned:\n'
      + kids.map(x=>'  🔴 '+x.vendo_name+' — '+KI_LBL(x)).join('\n')
    : 'Delete this key record permanently?';
  if(!confirm(warn)) return;
  fetch(_SB+'/rest/v1/key_logs?id=eq.'+id, {method:'DELETE', headers:_HDR})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} klCloseDetail(); klLoad(); })
    .catch(e=>alert('Delete failed: '+e.message));
}

function klAgo(t){
  if(!t) return '';
  const sec=(Date.now()-new Date(t))/1000;
  if(sec<60) return 'just now';
  if(sec<3600) return Math.floor(sec/60)+'m ago';
  if(sec<86400) return Math.floor(sec/3600)+'h ago';
  return Math.floor(sec/86400)+'d ago';
}

/* fob_borrow rows carry "Fob CODE (type) - Vendo Name" in notes */
function klFobParse(r){
  if(!r) return null;
  const m = /^Fob\s+(\S+)\s*\(([^)]+)\)\s*[\u2014\u2013-]\s*(.+)$/.exec(r.notes||'');
  if(!m) return null;
  return { code:m[1], type:(m[2]||'').toLowerCase().trim(), vendo:m[3].trim() };
}
const KL_KT = {
  board:['Board','#028867','#E6F7F0'], duplicate:['Duplicate','#C01176','#FBE9F3'],
  pungpung:['Pungpung','#311A8E','#EEEAF7'], coin:['Coin','#025AC6','#EEF1FA']
};
function klKtChip(t){
  const k = KL_KT[(t||'').toLowerCase()] || [(t||'Key'),'#5F5E5A','#F1EFE8'];
  return '<span style="font-size:11px;font-weight:700;padding:2px 9px;border-radius:99px;color:'
    + k[1]+';background:'+k[2]+';flex:none;white-space:nowrap;">'+klEsc(k[0])+'</span>';
}

/* tick a fob key back in. Routes through spawn_key_return so the fob itself
   flips to loan_status=in and can be borrowed again. */
async function klFobReturn(logId, cb){
  const r = _klRows.find(x=>x.id===logId);
  const f = klFobParse(r);
  if(!r || !f){ if(cb) cb.checked=false; return; }
  if(r.returned){ if(cb) cb.checked=true; return; }
  if(!confirm('Mark this key RETURNED?\n\n'+f.vendo+'\nFob '+f.code+' ('+f.type+')\nHeld by '+(r.collector_name||'-'))){
    if(cb) cb.checked=false; return;
  }
  try{
    const res = await fetch(_SB+'/rest/v1/rpc/spawn_key_return', {
      method:'POST', headers:_HDR,
      body: JSON.stringify({ p_qr:f.code, p_account:'dashboard' })
    });
    const d = await res.json().catch(()=>null);
    if(!res.ok || !d || d.ok===false){
      const msg = (d && (d.error||d.message)) || ('HTTP '+res.status);
      alert('Return failed: '+msg+'\n\nIf this mentions the RPC not being allowed, spawn_key_return must be added to the spawn-gw-admin RPC_ALLOW list.');
      if(cb) cb.checked=false;
      return;
    }
    klLoad();
  }catch(e){
    alert('Return failed: '+e.message);
    if(cb) cb.checked=false;
  }
}

function klRender(){
  const list = document.getElementById('kl-list');
  const lbl  = document.getElementById('kl-count-lbl');
  if(!list) return;
  const filt = (document.getElementById('kl-filter')||{}).value || 'out';
  const q = ((document.getElementById('kl-search')||{}).value||'').toLowerCase().trim();
  let rows = _klRows.slice();
  if(filt==='out')      rows = rows.filter(r=>!r.returned);
  else if(filt==='returned') rows = rows.filter(r=>r.returned);
  else if(filt==='collector') rows = rows.filter(r=>r.record_type!=='lineman');
  else if(filt==='lineman') rows = rows.filter(r=>r.record_type==='lineman');
  if(q) rows = rows.filter(r=>((r.collector_name||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.lineman||'')+' '+(r.wifi_key||'')+' '+(r.lineman_reason||'')).toLowerCase().includes(q));

  const out = _klRows.filter(r=>!r.returned).length;
  const outKeys = _klRows.filter(r=>!r.returned).reduce((s,r)=>s+(r.keys_taken||0),0);
  if(lbl) lbl.textContent = rows.length+' record(s) shown \u00b7 '+out+' out ('+outKeys+' keys not yet returned)';
  if(!rows.length){ list.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;">No records.</div>'; return; }

  /* one card per person: the name is printed once, not once per key */
  const groups = new Map();
  rows.forEach(r=>{
    const who = String(r.collector_name || r.lineman || '\u2014').trim();
    const k = who.toLowerCase();
    if(!groups.has(k)) groups.set(k, { who:who, rows:[] });
    groups.get(k).rows.push(r);
  });

  const glist = Array.from(groups.values());
  glist.forEach(g=>{
    g.openN = g.rows.filter(r=>!r.returned).reduce((s,r)=>s+(r.keys_taken==null?1:Number(r.keys_taken)||0),0);
    g.areas = Array.from(new Set(g.rows.map(r=>r.area).filter(Boolean)));
    g.last  = Math.max.apply(null, g.rows.map(r=>+new Date(r.taken_at||0)));
    /* area first, then key type, so a collector working two areas still reads cleanly */
    g.rows.sort((a,b)=>{
      const A = String(a.area||'').localeCompare(String(b.area||'')); if(A) return A;
      const fa = klFobParse(a), fb = klFobParse(b);
      const ta = (fa&&fa.type)||'zz', tb = (fb&&fb.type)||'zz';
      if(ta!==tb) return ta.localeCompare(tb);
      return (+new Date(b.taken_at||0)) - (+new Date(a.taken_at||0));
    });
  });
  glist.sort((a,b)=> (b.openN>0)-(a.openN>0) || b.last-a.last);

  list.innerHTML = glist.map(g=>{
    const hot = g.openN > 0;
    const bd  = hot ? '#DF1A35' : '#028867';
    const ini = (g.who.charAt(0)||'?').toUpperCase();
    const areaTxt = g.areas.length ? klEsc(g.areas.join(' \u00b7 ')) : '\u2014';
    const pill = hot
      ? '<span style="background:#DF1A35;color:#fff;padding:3px 10px;border-radius:99px;font-size:10px;font-weight:800;flex:none;">'+g.openN+' OUT</span>'
      : '<span style="background:#028867;color:#fff;padding:3px 10px;border-radius:99px;font-size:10px;font-weight:800;flex:none;">ALL BACK</span>';

    let body = '';
    g.rows.forEach(r=>{
      const f = klFobParse(r);
      if(f){
        const done = !!r.returned;
        body += '<div style="display:flex;align-items:center;gap:9px;padding:7px 13px;border-top:1px solid #f4f5f7;">'
          + '<input type="checkbox" '+(done?'checked disabled':'')+' onclick="event.stopPropagation();klFobReturn('+r.id+',this)" style="width:15px;height:15px;flex:none;cursor:'+(done?'default':'pointer')+';">'
          + '<div style="flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
          +   (done?'color:#9ca3af;text-decoration:line-through;':'font-weight:600;color:#111;')+'">'+klEsc(f.vendo)+'</div>'
          + klKtChip(f.type)
          + '<span style="font-family:monospace;font-size:11px;color:#9ca3af;flex:none;">'+klEsc(f.code)+'</span>'
          + '<span onclick="event.stopPropagation();klDetail('+r.id+')" style="font-size:12px;color:#025AC6;cursor:pointer;flex:none;padding:0 2px;" title="Details">\u203a</span>'
          + '</div>';
      } else if(r.record_type==='lineman'){
        body += '<div onclick="klDetail('+r.id+')" style="padding:8px 13px;border-top:1px solid #f4f5f7;cursor:pointer;">'
          + '<div style="font-size:12px;color:#025AC6;font-weight:600;">\ud83d\udcf6 '+klEsc(r.wifi_key||'\u2014')+(r.key_date?(' \u00b7 '+klEsc(r.key_date)):'')+'</div>'
          + (r.lineman_reason?'<div style="font-size:11px;color:#C01176;margin-top:2px;">\ud83d\udcac '+klEsc(r.lineman_reason)+'</div>':'')
          + klItemBoxes(r.id)
          + '</div>';
      } else {
        body += '<div onclick="klDetail('+r.id+')" style="display:flex;align-items:center;gap:9px;padding:7px 13px;border-top:1px solid #f4f5f7;cursor:pointer;">'
          + '<span style="font-size:12px;color:#374151;flex:1;min-width:0;">\ud83d\udccd '+klEsc(r.area||'\u2014')+' \u00b7 \ud83d\udd11 '+(r.keys_taken||0)+(r.key_date?(' \u00b7 '+klEsc(r.key_date)):'')+'</span>'
          + '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;flex:none;background:'+(r.returned?'#E6F7F5;color:#028867':'#fde8ea;color:#DF1A35')+';">'+(r.returned?'BACK':'OUT')+'</span>'
          + '</div>';
      }
    });

    return '<div style="background:#fff;border:1.5px solid #e5e7eb;border-left:4px solid '+bd+';border-radius:0 10px 10px 0;margin-bottom:9px;overflow:hidden;">'
      + '<div style="display:flex;align-items:center;gap:10px;padding:10px 13px;background:'+(hot?'#fffafa':'#f8fbfa')+';">'
      +   '<div style="width:32px;height:32px;border-radius:50%;background:#EEF1FA;color:#025AC6;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;flex:none;">'+klEsc(ini)+'</div>'
      +   '<div style="flex:1;min-width:0;">'
      +     '<div style="font-size:14px;font-weight:800;color:#311A8E;">'+klEsc(g.who)+'</div>'
      +     '<div style="font-size:11px;color:#6b7280;margin-top:2px;">'+areaTxt+' \u00b7 '+g.rows.length+' entr'+(g.rows.length===1?'y':'ies')+' \u00b7 '+klAgo(g.last)+'</div>'
      +   '</div>'
      +   pill
      + '</div>'
      + body
      + '</div>';
  }).join('');
}

function klDetail(id){
  const r = _klRows.find(x=>x.id===id); if(!r) return;
  const returned = !!r.returned;
  const bd = returned ? '#028867' : '#DF1A35';
  const old = document.getElementById('kl-detail-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'kl-detail-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99998;display:flex;align-items:center;justify-content:center;padding:20px;';
  const row = (icon,label,val)=> val ? '<div style="display:flex;gap:8px;padding:8px 0;border-bottom:1px solid #f1f5f9;"><div style="width:120px;font-size:12px;color:#6b7280;font-weight:700;flex-shrink:0;">'+icon+' '+label+'</div><div style="font-size:13px;color:#111827;font-weight:600;flex:1;">'+klEsc(val)+'</div></div>' : '';
  const actions = returned
    ? '<button onclick="klUndoReturn('+r.id+')" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">↩ Undo Return</button>'
    : '<button onclick="klCloseDetail();klMarkReturned('+r.id+')" style="flex:2;padding:11px;background:#028867;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Mark Returned</button>';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:440px;width:100%;max-height:88vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,'+bd+',#311A8E);padding:18px 22px;color:#fff;display:flex;justify-content:space-between;align-items:flex-start;">'
    +   '<div><div style="font-size:19px;font-weight:800;">'+klEsc(r.collector_name)+'</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:2px;">'+(returned?'✅ Returned':'🔴 Keys Out')+'</div></div>'
    +   '<button onclick="klCloseDetail()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>'
    + '</div>'
    + '<div style="padding:16px 22px;">'
    +   row('📍','Areas',r.area||'—')
    +   row('🔑','No. of Keys',String(r.keys_taken||0))
    +   row('📅','Date',r.key_date||'—')
    +   row('📝','Notes',r.notes)
    +   row('🛠️','Lineman',r.lineman)
    +   row('📶','WiFi Key',r.wifi_key)
    +   row('💬','Reason',r.lineman_reason)
    +   row('🕐','Logged',_fmt(r.taken_at))
    +   (returned?row('↩','Returned At',_fmt(r.returned_at)):'')
    +   (returned&&r.returned_notes?row('🗒️','Return Notes',r.returned_notes):'')
    +   '<div style="display:flex;gap:8px;margin-top:18px;">'+actions
    +     '<button onclick="klEdit('+r.id+')" style="padding:11px 14px;background:#fff;color:#025AC6;border:1.5px solid #93c5fd;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">✏️ Edit</button>'
    +     '<button onclick="klCloseDetail();klDelete('+r.id+')" style="padding:11px 14px;background:#fff;color:#DF1A35;border:1.5px solid #fca5a5;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">🗑</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) klCloseDetail(); });
  document.body.appendChild(ov);
}

function klCloseDetail(){ const ov=document.getElementById('kl-detail-modal'); if(ov) ov.remove(); }

// ── Edit a key-custody record (password 101510 required to save) ──
function klEdit(id){
  const r = _klRows.find(x=>x.id===id); if(!r) return;
  klCloseDetail();
  const old = document.getElementById('kl-edit-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'kl-edit-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit;';
  const fld = (id,label,val,ph)=>
      '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin:12px 0 5px;">'+label+'</label>'
    + '<input id="'+id+'" type="text" value="'+klEsc(val==null?'':val)+'" placeholder="'+(ph||'')+'" style="width:100%;padding:11px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:14px;box-sizing:border-box;outline:none;font-family:inherit;">';
  const numFld = (id,label,val)=>
      '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin:12px 0 5px;">'+label+'</label>'
    + '<input id="'+id+'" type="number" min="0" value="'+(val||0)+'" style="width:100%;padding:11px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:14px;box-sizing:border-box;outline:none;font-family:inherit;">';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:440px;width:100%;max-height:88vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.35);">'
    + '<div style="background:linear-gradient(135deg,#025AC6,#311A8E);padding:18px 22px;color:#fff;display:flex;justify-content:space-between;align-items:center;">'
    +   '<div style="font-size:18px;font-weight:800;">✏️ Edit Key Record</div>'
    +   '<button onclick="klCloseEdit()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>'
    + '</div>'
    + '<div style="padding:16px 22px 20px;">'
    +   fld('kl-e-collector','👤 Lineman / Collector', r.collector_name, 'Name')
    +   fld('kl-e-area','📍 Areas', r.area, '—')
    +   numFld('kl-e-keys','🔑 No. of Keys', r.keys_taken)
    +   fld('kl-e-date','📅 Date', r.key_date, 'YYYY-MM-DD')
    +   fld('kl-e-lineman','🛠️ Lineman', r.lineman, '')
    +   fld('kl-e-wifikey','📶 WiFi Key', r.wifi_key, '')
    +   fld('kl-e-reason','💬 Reason', r.lineman_reason, '')
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin:12px 0 5px;">📝 Notes</label>'
    +   '<textarea id="kl-e-notes" rows="2" placeholder="Optional" style="width:100%;padding:11px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:14px;box-sizing:border-box;outline:none;font-family:inherit;resize:vertical;">'+klEsc(r.notes||'')+'</textarea>'
    +   '<div style="display:flex;gap:8px;margin-top:20px;">'
    +     '<button onclick="klCloseEdit()" style="flex:1;padding:12px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="klSaveEdit('+r.id+')" style="flex:2;padding:12px;background:#028867;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">💾 Save changes</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) klCloseEdit(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const i=document.getElementById('kl-e-collector'); if(i) i.focus(); }, 60);
}

function klCloseEdit(){ const ov=document.getElementById('kl-edit-modal'); if(ov) ov.remove(); }

async function klSaveEdit(id){
  const gv = k => { const el=document.getElementById(k); return el? el.value : ''; };
  const body = {
    collector_name: (gv('kl-e-collector').trim())||null,
    area:           (gv('kl-e-area').trim())||null,
    keys_taken:     parseInt(gv('kl-e-keys'),10)||0,
    key_date:       (gv('kl-e-date').trim())||null,
    lineman:        (gv('kl-e-lineman').trim())||null,
    wifi_key:       (gv('kl-e-wifikey').trim())||null,
    lineman_reason: (gv('kl-e-reason').trim())||null,
    notes:          (gv('kl-e-notes').trim())||null
  };
  // password gate (101510) using the shared pretty popup
  const pw = await askAdminPw('Enter admin password to save these changes.');
  if(pw===null) return;
  if(pw!=='101510'){ markAdminPwWrong(); return; }
  const pwModal = document.getElementById('spawn-pw-modal'); if(pwModal) pwModal.remove();
  try{
    const r = await fetch(_SB+'/rest/v1/key_logs?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)});
    if(!r.ok){ const t=await r.text(); throw new Error(t); }
    klCloseEdit();
    if(typeof toast==='function') toast('✓ Key record updated'); else alert('Key record updated');
    klLoad();
  }catch(e){ alert('Update failed: '+e.message); }
}


/* ══ KEYS SUB-PANES — Borrow Log / Overview / Padlock Changes ══ */
let _kvPane = 'borrow';

function kvPane(p, btn){
  _kvPane = p;
  ['borrow','overview','changes','installs','transfer','genqr','fobs'].forEach(t=>{
    const el = document.getElementById('kv-pane-'+t);
    if(el) el.style.display = (t===p) ? (t==='overview'?'flex':'block') : 'none';
    const b = document.getElementById('kvp-'+t);
    if(b){
      const on = (t===p);
      b.style.background = on ? '#025AC6' : '#fff';
      b.style.color      = on ? '#fff'    : '#374151';
      b.style.borderColor= on ? '#025AC6' : '#e5e7eb';
    }
  });
  if(p==='borrow')   klLoad();
  if(p==='overview') kvoLoad();
  if(p==='changes')  kcLoad();
  if(p==='installs') { viFormHome(); viLoad(); }   // 2026-12-14: bring the form back if the New installs panel borrowed it
  if(p==='transfer') { kcEnsureNames(); ktLoad(); }
  if(p==='genqr')    gqLoad();
  if(p==='fobs')     fobsLoad();
}

/* ── GENERATE FOBS: self-serve batch of vendo key fobs ─────────────────────
   Random 4-letter codes (no I/O/Q), 3 per vendo in a fixed Pung → Board → Dup
   order, registered in vendo_key_qr via the anon path, then a print page opens
   in a new tab. Letters only — no QR image. The code is printed large so it
   can be read off the plastic and typed into Spawn Keys → Bind, with the key
   type on a colored chip directly below it. */
const GQ_ALPHA = 'ABCDEFGHJKLMNPRSTUVWXYZ'; // no I, no O, no Q — typed by hand
const GQ_BAD   = ['SEX','ASS','FUC','CUM','PIS','TIT','GAY','FAG','JIZ','POO','PEE'];

function gqLoad(){
  // counters: available (blank + unwritten), written-not-bound, total
  fetch(_SB+'/rest/v1/vendo_key_qr?select=id,vendo_id,issued_at', {headers:{apikey:_ANON,Authorization:'Bearer '+_ANON}})
    .then(r=>r.json())
    .then(rows=>{
      const arr = Array.isArray(rows)?rows:[];
      const avail   = arr.filter(x=>x.vendo_id==null && !x.issued_at).length;
      const written = arr.filter(x=>x.vendo_id==null &&  x.issued_at).length;
      const t=document.getElementById('gq-total');   if(t) t.textContent=arr.length;
      const u=document.getElementById('gq-unbound'); if(u) u.textContent=avail;
      const w=document.getElementById('gq-written'); if(w) w.textContent=written;
    })
    .catch(e=>{ console.warn('[KEYS] fob counters did not refresh:', e.message); });
  // Paint the three bind slots once, then populate the code list
  const host=document.getElementById('gw-slots');
  if(host && !host.innerHTML) host.innerHTML=gwSlotsHtml();
  const pw=document.getElementById('gq-mode-write');
  if(pw && pw.style.display !== 'none' && !(document.getElementById('gw-list')||{}).innerHTML) gwLoad();
}

/* ── Mode switch: print sheet vs write by hand ─────────────────────────── */
function gqMode(m){
  const on  = {border:'1.5px solid #025AC6', background:'#025AC6', color:'#fff'};
  const off = {border:'1.5px solid #e5e7eb', background:'#fff',    color:'#374151'};
  const tp=document.getElementById('gq-tab-print'), tw=document.getElementById('gq-tab-write');
  const pp=document.getElementById('gq-mode-print'), pw=document.getElementById('gq-mode-write');
  if(!tp||!tw||!pp||!pw) return;
  Object.assign(tp.style, m==='print'?on:off);
  Object.assign(tw.style, m==='write'?on:off);
  pp.style.display = m==='print' ? '' : 'none';
  pw.style.display = m==='write' ? '' : 'none';
  if(m==='write') gwLoad();
}

/* ── WRITE BY HAND ────────────────────────────────────────────────────────
   Shows codes that are registered but not yet written on a fob, grouped into
   sets of three (one vendo). Tapping a code stamps issued_at so it leaves the
   available pool immediately — that is what stops the same code being written
   onto two different fobs. Binding still happens later in Spawn Keys. */
const GW_TYPES = [['pungpung','Pungpung','#311A8E'],['board','Board','#028867'],['duplicate','Duplicate','#C01176']];

function gwChip(code, ktype, label, color, issued){
  const dim = issued ? 'opacity:.45;text-decoration:line-through;' : '';
  const bg  = issued ? '#f1f5f9' : '#fff';
  // codes are strictly [A-Z]{4,5}, so single-quoted args need no escaping
  const act = issued ? 'gwToggle(\''+code+'\',true)' : 'gwPutCode(\''+code+'\',\''+ktype+'\')';
  return '<button onclick="'+act+'" title="'+(issued?'Written — tap to undo':'Tap to load into the '+label+' box')+'" '
    +'onmouseover="this.style.transform=\'translateY(-1px)\';this.style.boxShadow=\'0 3px 8px rgba(16,32,64,.13)\'" '
    +'onmouseout="this.style.transform=\'\';this.style.boxShadow=\'0 1px 2px rgba(16,32,64,.05)\'" '
    +'style="flex:1;min-width:96px;padding:9px 6px;border-radius:10px;border:1.5px solid '+(issued?'#e5e7eb':color)+';background:'+bg+';cursor:pointer;font-family:inherit;box-shadow:0 1px 2px rgba(16,32,64,.05);transition:transform .12s,box-shadow .12s;'+dim+'">'
    +'<div style="font-size:17px;font-weight:800;letter-spacing:1.6px;color:#111;line-height:1;">'+code+'</div>'
    +'<div style="font-size:9px;font-weight:800;color:'+color+';margin-top:4px;letter-spacing:.3px;">'+label+'</div>'
    +'</button>';
}

async function gwLoad(){
  const list=document.getElementById('gw-list'), st=document.getElementById('gw-status');
  const sets=parseInt((document.getElementById('gw-count')||{}).value,10)||25;
  if(list) list.innerHTML='<div style="padding:18px;text-align:center;color:#6b7280;">Loading…</div>';
  try{
    // pull available codes per key type, oldest first so batches get used in order
    const per={};
    for(const [ktype] of GW_TYPES){
      const url=_SB+'/rest/v1/vendo_key_qr?select=qr_code,key_type,issued_at'
        +'&vendo_id=is.null&issued_at=is.null&key_type=eq.'+ktype
        +'&order=created_at.asc,qr_code.asc&limit='+sets;
      per[ktype]=await fetch(url,{headers:{apikey:_ANON,Authorization:'Bearer '+_ANON}}).then(r=>r.json());
      if(!Array.isArray(per[ktype])) per[ktype]=[];
    }
    const n=Math.min(sets, per.pungpung.length, per.board.length, per.duplicate.length);
    if(!n){ list.innerHTML='<div style="padding:18px;text-align:center;color:#6b7280;">No complete sets available. Generate a batch from the Print sheet tab.</div>'; st.textContent=''; return; }
    let html='';
    for(let i=0;i<n;i++){
      const trio=GW_TYPES.map(([k,l,c])=>[per[k][i].qr_code,k,l,c]);
      const codes=trio.map(t=>t[0]);
      html+='<div id="gwrow-'+i+'" style="display:flex;gap:7px;align-items:center;padding:7px 2px;border-bottom:1px solid #f3f5f9;">'
        +'<div style="width:20px;font-size:11px;font-weight:800;color:#b6bdcc;flex-shrink:0;">'+(i+1)+'</div>'
        +'<div style="display:flex;gap:6px;flex:1;flex-wrap:wrap;">'
        + trio.map(([code,k,l,c])=>gwChip(code,k,l,c,false)).join('')
        +'</div>'
        +'<div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">'
        +'<button onclick="gwPick([\''+codes.join("','")+'\'])" title="Load all three into the bind boxes" '
        +'style="padding:5px 8px;border-radius:7px;border:1.5px solid #cdd8f0;background:#EEF4FF;color:#025AC6;font-size:10.5px;font-weight:800;cursor:pointer;font-family:inherit;">⇢ all</button>'
        +'<button onclick="gwMarkSet([\''+codes.join("','")+'\'])" title="Mark all three as written, without binding" '
        +'style="padding:5px 8px;border-radius:7px;border:1.5px solid #e5e7eb;background:#fff;color:#6b7280;font-size:10.5px;font-weight:800;cursor:pointer;font-family:inherit;">✓ set</button>'
        +'</div>'
        +'</div>';
    }
    list.innerHTML=html;
    st.innerHTML=n+' set'+(n===1?'':'s')+' available. Tap any single code to load it into that key\'s box on the right.';
  }catch(e){
    if(list) list.innerHTML='<div style="padding:18px;text-align:center;color:#b91c1c;">Could not load codes: '+(e.message||e)+'</div>';
  }
}

async function gwStamp(codes, undo){
  const body = undo ? {issued_at:null, issued_by:null}
                    : {issued_at:new Date().toISOString(), issued_by:(window.ME&&ME.name)||'dashboard'};
  const qs = 'qr_code=in.('+codes.map(c=>'"'+c+'"').join(',')+')';
  // NOTE: direct PostgREST, NOT _HDR. The admin gateway keeps a table allowlist
  // and vendo_key_qr is not on it ("table not allowed"). The anon RLS policy
  // permits UPDATE on unbound rows, which is exactly what this is.
  const r = await fetch(_SB+'/rest/v1/vendo_key_qr?'+qs, {
    method:'PATCH',
    headers:Object.assign({'Prefer':'return=minimal'},_VS_HDR),
    body:JSON.stringify(body)
  });
  if(!r.ok){ const t=await r.text(); throw new Error(t.slice(0,140)); }
}

async function gwToggle(code, issued){
  const st=document.getElementById('gw-status');
  try{
    await gwStamp([code], issued);
    if(st) st.textContent = issued ? ('↩ '+code+' put back in the pool.') : ('✓ '+code+' marked as written.');
    gwLoad(); gqLoad();
  }catch(e){ if(st) st.textContent='❌ '+(e.message||e); }
}

async function gwMarkSet(codes){
  const st=document.getElementById('gw-status');
  try{
    await gwStamp(codes, false);
    if(st) st.textContent='✓ Set marked as written: '+codes.join(' · ');
    gwLoad(); gqLoad();
  }catch(e){ if(st) st.textContent='❌ '+(e.message||e); }
}

async function gwShowWritten(){
  const list=document.getElementById('gw-list'), st=document.getElementById('gw-status');
  if(list) list.innerHTML='<div style="padding:18px;text-align:center;color:#6b7280;">Loading…</div>';
  try{
    const rows=await fetch(_SB+'/rest/v1/vendo_key_qr?select=qr_code,key_type,issued_at,issued_by'
      +'&vendo_id=is.null&issued_at=not.is.null&order=issued_at.desc&limit=300',
      {headers:{apikey:_ANON,Authorization:'Bearer '+_ANON}}).then(r=>r.json());
    const arr=Array.isArray(rows)?rows:[];
    if(!arr.length){ list.innerHTML='<div style="padding:18px;text-align:center;color:#6b7280;">Nothing written yet.</div>'; st.textContent=''; return; }
    const LB={pungpung:['Pungpung','#311A8E'],board:['Board','#028867'],duplicate:['Duplicate','#C01176']};
    list.innerHTML = arr.map(r=>{
      const [lab,col]=LB[r.key_type]||['?','#6b7280'];
      return '<div style="display:flex;gap:9px;align-items:center;padding:8px 2px;border-bottom:1px solid #f0f2f7;">'
        +'<div style="font-size:16px;font-weight:800;letter-spacing:1.4px;min-width:66px;">'+r.qr_code+'</div>'
        +'<div style="font-size:9.5px;font-weight:800;color:#fff;background:'+col+';padding:2px 6px;border-radius:4px;">'+lab+'</div>'
        +'<div style="flex:1;font-size:11px;color:#8a93a8;">'+gqAgo(r.issued_at)+(r.issued_by?' · '+r.issued_by:'')+'</div>'
        +'<button onclick="gwToggle(\''+r.qr_code+'\',true)" style="padding:6px 9px;border-radius:7px;border:1.5px solid #e5e7eb;background:#fff;color:#b91c1c;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">↩ undo</button>'
        +'</div>';
    }).join('');
    st.textContent=arr.length+' written, waiting to be bound in Spawn Keys.';
  }catch(e){
    if(list) list.innerHTML='<div style="padding:18px;text-align:center;color:#b91c1c;">Could not load: '+(e.message||e)+'</div>';
  }
}

function gqAgo(t){
  if(!t) return '';
  const sec=(Date.now()-new Date(t))/1000;
  if(sec<60) return 'just now';
  if(sec<3600) return Math.floor(sec/60)+'m ago';
  if(sec<86400) return Math.floor(sec/3600)+'h ago';
  return Math.floor(sec/86400)+'d ago';
}

/* ── BIND PANEL (right column) ────────────────────────────────────────────
   One slot per key type. Wendell types the 4 letters he penned on the fob, or
   taps a chip on the left to fill that slot. Each slot is checked against the
   DB as it is typed: exists / still free / correct key type. Only slots that
   pass green are submitted, so a typo cannot silently bind the wrong fob.   */
const GW_SLOTS=[['pungpung','Pungpung','#311A8E'],['board','Board','#028867'],['duplicate','Duplicate','#C01176']];
let _gwCode={pungpung:null, board:null, duplicate:null};   // {code, ok, msg}
let _gwVendo=null;
let _gwSearchT=null, _gwSlotT={};

function gwVName(v){ return v.sheet_name || v.tg_name || v.owner_name || ('Vendo '+v.id); }

function gwSlotsHtml(){
  return GW_SLOTS.map(([k,lab,col])=>
    '<div style="display:flex;align-items:center;gap:8px;padding:5px 0;">'
    +'<span style="width:74px;flex-shrink:0;font-size:9.5px;font-weight:800;color:#fff;background:'+col+';padding:4px 0;border-radius:5px;text-align:center;letter-spacing:.3px;">'+lab+'</span>'
    +'<input id="gw-in-'+k+'" type="text" maxlength="5" placeholder="ABCD" autocomplete="off" '
    +'oninput="gwSlotType(\''+k+'\')" '
    +'style="flex:1;min-width:0;padding:9px 10px;border:1.5px solid #e8edf6;border-radius:8px;font-size:16px;font-weight:800;letter-spacing:2px;text-transform:uppercase;font-family:inherit;box-sizing:border-box;">'
    +'<span id="gw-chk-'+k+'" style="width:19px;flex-shrink:0;text-align:center;font-size:14px;"></span>'
    +'</div>'
    +'<div id="gw-msg-'+k+'" style="font-size:10.5px;margin:0 0 3px 82px;min-height:12px;color:#8a93a8;"></div>'
  ).join('');
}

function gwSlotType(k){
  const el=document.getElementById('gw-in-'+k);
  if(!el) return;
  let v=(el.value||'').toUpperCase().replace(/[^A-Z]/g,'');
  el.value=v;
  _gwCode[k]=null; gwBindBtn();
  const chk=document.getElementById('gw-chk-'+k), msg=document.getElementById('gw-msg-'+k);
  if(v.length<4){ if(chk) chk.textContent=''; if(msg){msg.textContent=''; msg.style.color='#8a93a8';} return; }
  if(chk) chk.textContent='⏳';
  clearTimeout(_gwSlotT[k]);
  _gwSlotT[k]=setTimeout(()=>gwSlotCheck(k,v), 260);
}

async function gwSlotCheck(k, code){
  const chk=document.getElementById('gw-chk-'+k), msg=document.getElementById('gw-msg-'+k);
  const set=(icon,text,color,ok)=>{
    if(chk) chk.textContent=icon;
    if(msg){ msg.textContent=text; msg.style.color=color; }
    _gwCode[k]= ok ? {code:code} : null;
    gwBindBtn();
  };
  try{
    const rows=await fetch(_SB+'/rest/v1/vendo_key_qr?select=qr_code,key_type,vendo_id,issued_at&qr_code=eq.'+encodeURIComponent(code),{headers:_VS_HDR}).then(r=>r.json());
    const row=Array.isArray(rows)&&rows[0];
    if(!row)                    return set('✗','Not a registered code.','#b91c1c',false);
    if(row.vendo_id!=null)      return set('⚠','Already bound to vendo '+row.vendo_id+'.','#b91c1c',false);
    if(row.key_type!==k)        return set('⚠','That is a '+row.key_type+' code, not '+k+'.','#C77700',false);
    return set('✓', row.issued_at ? 'Free — already marked written.' : 'Free.', '#028867', true);
  }catch(e){ set('✗','Check failed: '+(e.message||e),'#b91c1c',false); }
}

/* Fill one slot from a chip on the left */
function gwPutCode(code, ktype){
  const el=document.getElementById('gw-in-'+ktype);
  if(el){ el.value=code; gwSlotType(ktype); el.focus(); }
}
/* Fill all three from one row */
function gwPick(codes){
  GW_SLOTS.forEach(([k],i)=>{ const el=document.getElementById('gw-in-'+k); if(el&&codes[i]){ el.value=codes[i]; gwSlotType(k); } });
}

function gwClearPick(){
  _gwCode={pungpung:null,board:null,duplicate:null}; _gwVendo=null;
  GW_SLOTS.forEach(([k])=>{
    const el=document.getElementById('gw-in-'+k); if(el) el.value='';
    const c=document.getElementById('gw-chk-'+k); if(c) c.textContent='';
    const m=document.getElementById('gw-msg-'+k); if(m) m.textContent='';
  });
  const p=document.getElementById('gw-vpick'); if(p) p.style.display='none';
  const s=document.getElementById('gw-vsearch'); if(s) s.value='';
  const r=document.getElementById('gw-vresults'); if(r) r.innerHTML='';
  const st=document.getElementById('gw-bind-status'); if(st) st.textContent='';
  gwBindBtn();
}

function gwVendoSearch(){
  clearTimeout(_gwSearchT);
  _gwSearchT=setTimeout(()=>{
    const q=(document.getElementById('gw-vsearch')||{}).value||'';
    const box=document.getElementById('gw-vresults');
    if(!box) return;
    if(q.trim().length<2){ box.innerHTML=''; return; }
    const enc='*'+encodeURIComponent(q.trim())+'*';
    // direct PostgREST; the admin gateway 401s on plain vendo lookups
    fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area,vlan&or=(sheet_name.ilike.'+enc+',tg_name.ilike.'+enc+',owner_name.ilike.'+enc+')&order=sheet_name.asc&limit=15',{headers:_VS_HDR})
      .then(r=>r.json())
      .then(rows=>{
        const arr=Array.isArray(rows)?rows:[];
        if(!arr.length){ box.innerHTML='<div style="padding:9px;font-size:12px;color:#8a93a8;">No vendo found.</div>'; return; }
        box.innerHTML=arr.map(v=>{
          // sheet_name is the authoritative BASHANG label — lead with it
          const main=v.sheet_name || '<i style="color:#C77700;">(no sheet name)</i>';
          const sub=[v.area, v.vlan?('VLAN '+v.vlan):''].filter(Boolean).join(' · ');
          return '<div onclick="gwSetVendo('+v.id+')" onmouseover="this.style.background=\'#EEF4FF\'" onmouseout="this.style.background=\'#fff\'" '
            +'style="padding:9px 10px;border:1px solid #eef1f6;border-radius:8px;margin-bottom:5px;cursor:pointer;background:#fff;">'
            +'<div style="font-size:12.5px;font-weight:700;color:#111;">'+main+'</div>'
            +(sub?'<div style="font-size:10.5px;color:#8a93a8;margin-top:2px;">'+sub+'</div>':'')
            +'</div>';
        }).join('');
      })
      .catch(e=>{ box.innerHTML='<div style="padding:9px;font-size:12px;color:#b91c1c;">Search failed: '+e.message+'</div>'; });
  }, 280);
}

async function gwSetVendo(id){
  const box=document.getElementById('gw-vresults'); if(box) box.innerHTML='';
  const p=document.getElementById('gw-vpick');
  try{
    const rows=await fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area,vlan&id=eq.'+id,{headers:_VS_HDR}).then(r=>r.json());
    const v=(Array.isArray(rows)&&rows[0])||{id:id};
    _gwVendo={id:id, name:gwVName(v)};
    const s=document.getElementById('gw-vsearch'); if(s) s.value=v.sheet_name||gwVName(v);
    // show what this vendo already has, so nothing gets double-bound
    const have=await fetch(_SB+'/rest/v1/vendo_key_qr?select=qr_code,key_type&vendo_id=eq.'+id,{headers:_VS_HDR}).then(r=>r.json()).catch(()=>[]);
    const list=Array.isArray(have)?have:[];
    if(p){
      p.style.display='';
      p.innerHTML='<div style="font-size:13px;font-weight:800;color:#028867;">✓ '+(v.sheet_name||gwVName(v))+'</div>'
        +'<div style="font-size:10.5px;color:#8a93a8;margin-top:2px;">id '+id+(v.area?' · '+v.area:'')+(v.vlan?' · VLAN '+v.vlan:'')+'</div>'
        +(list.length
          ? '<div style="font-size:10.5px;color:#C77700;margin-top:6px;font-weight:700;">Already has '+list.length+' fob'+(list.length===1?'':'s')+': '+list.map(x=>x.qr_code+' ('+x.key_type+')').join(', ')+'</div>'
          : '<div style="font-size:10.5px;color:#8a93a8;margin-top:6px;">No fobs bound yet.</div>');
    }
  }catch(e){
    _gwVendo={id:id, name:'vendo '+id};
    if(p){ p.style.display=''; p.innerHTML='<b style="color:#028867;">✓ vendo '+id+'</b>'; }
  }
  gwBindBtn();
}

function gwBindBtn(){
  const n=GW_SLOTS.filter(([k])=>_gwCode[k]).length;
  const ready = n>0 && !!_gwVendo;
  const label = !n ? 'Bind fobs'
    : ready ? ('Bind '+n+' fob'+(n===1?'':'s')+' → '+_gwVendo.name)
            : ('Bind '+n+' fob'+(n===1?'':'s')+' — pick a vendo');
  ['gw-bind-btn','gw-bind-btn2'].forEach(id=>{
    const b=document.getElementById(id); if(!b) return;
    b.disabled=!ready;
    b.style.background = ready ? 'linear-gradient(135deg,#028867,#025AC6)' : '#c9d2e3';
    b.style.cursor     = ready ? 'pointer' : 'not-allowed';
    b.textContent = label;
  });
}

async function gwBind(){
  const picked=GW_SLOTS.filter(([k])=>_gwCode[k]).map(([k])=>_gwCode[k].code);
  if(!picked.length || !_gwVendo) return;
  const st=document.getElementById('gw-bind-status');
  ['gw-bind-btn','gw-bind-btn2'].forEach(id=>{ const b=document.getElementById(id); if(b){b.disabled=true;b.style.opacity='.6';} });
  if(st) st.textContent='Binding…';
  const failed=[];
  try{
    // Stamp issued_at FIRST. The anon UPDATE policy is USING (vendo_id IS NULL),
    // so once a row is bound it can no longer be stamped from the browser. These
    // codes are penned on real fobs either way, so "written" is true regardless
    // of whether the bind that follows succeeds.
    try{ await gwStamp(picked,false); }catch(e){ console.warn('[FOB] issued_at stamp failed:', e.message); }

    for(const code of picked){
      const r=await fetch(_SB+'/rest/v1/rpc/spawn_qr_bind',{
        method:'POST', headers:_VS_HDR,
        body:JSON.stringify({p_qr:code, p_vendo_id:_gwVendo.id, p_account:(window.ME&&ME.name)||'dashboard', p_force:false})
      });
      let j=null; try{ j=await r.json(); }catch(_){}
      if(!(r.ok && j && (j.ok || j.already_bound))) failed.push(code+' ('+((j&&j.error)||('HTTP '+r.status))+')');
    }
    // read back: only trust what the DB actually says is bound
    const q='qr_code=in.('+picked.map(c=>'"'+c+'"').join(',')+')';
    const rows=await fetch(_SB+'/rest/v1/vendo_key_qr?select=qr_code,vendo_id&'+q,{headers:_VS_HDR}).then(r=>r.json());
    const bound=(Array.isArray(rows)?rows:[]).filter(x=>String(x.vendo_id)===String(_gwVendo.id)).map(x=>x.qr_code);
    const name=_gwVendo.name;
    gwClearPick();
    if(st) st.innerHTML = failed.length
      ? '<span style="color:#b91c1c;">⚠ Bound '+bound.length+' of '+picked.length+'. Failed: '+failed.join(', ')+'</span>'
      : '<span style="color:#028867;font-weight:700;">✅ '+bound.length+' bound to '+name+' — '+bound.join(' · ')+'</span>';
    gwLoad(); gqLoad();
  }catch(e){
    if(st) st.innerHTML='<span style="color:#b91c1c;">❌ '+(e.message||e)+'</span>';
  }finally{
    ['gw-bind-btn','gw-bind-btn2'].forEach(id=>{ const b=document.getElementById(id); if(b) b.style.opacity='1'; });
    gwBindBtn();
  }
}

function gqPrintPage(fobs, n){
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Spawn Vendo Key Fobs</title><style>'
    +'@page{size:A4;margin:8mm}'
    +"body{font-family:'Plus Jakarta Sans',-apple-system,Segoe UI,sans-serif;background:#eef1fa;margin:0;padding:16px;color:#111}"
    +'h1{color:#025AC6;font-size:19px;margin:0 0 3px}.sub{color:#5a6478;font-size:12px;margin:0 0 14px}'
    +'.sheet{background:#fff;border-radius:13px;padding:15px;box-shadow:0 4px 18px rgba(2,90,198,.1)}'
    +'.grid{display:flex;flex-wrap:wrap;gap:4mm}'
    +'.fob{width:19mm;height:37mm;border:0.25mm dashed #b9c4dc;display:flex;flex-direction:column;align-items:center;padding:0.5mm;box-sizing:border-box;background:#fff}'
    +'.code{font-size:14pt;font-weight:800;color:#000;letter-spacing:1.4px;margin-top:3mm;line-height:1}'
    +'.tag{font-size:5.5pt;font-weight:800;color:#fff;padding:0.4mm 1.4mm;border-radius:1mm;line-height:1;margin-top:1.6mm;letter-spacing:.3px}'
    +'.free{flex:1}'
    +'@media print{body{background:#fff;padding:0}h1,.sub{display:none}.sheet{box-shadow:none;padding:0}}'
    +'</style></head><body>'
    +'<h1>🔑 Spawn Vendo Key Fobs — blank, bind later</h1>'
    +'<div class="sub">'+n+' vendos × 3 = '+(n*3)+' fobs, in Pungpung → Board → Duplicate order. Write the vendo name in the free space. Print at 100% / Actual size. Cut on the dashed line.</div>'
    +'<div class="sheet"><div class="grid">'+fobs.join('')+'</div></div>'
    +'<script>setTimeout(function(){window.print();},600);<\/script>'
    +'</body></html>';
}

/* ── OVERVIEW: merged view of key_logs + key_changes, search per day or by name ── */
let _kvoLogs = [], _kvoChanges = [], _kvoItems = [], _kvoInstalls = [];

function kvoLoad(){
  const list = document.getElementById('kvo-list');
  if(list) list.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;">Loading…</div>';
  // key_logs / key_changes / key_items define the custody picture — if any of
  // them fail we must NOT render, because a missing key_items leaves every row
  // with a blank key label, which reads as "no keys outstanding".
  // vendo_installs is supplementary context only, so it degrades to [] with a
  // visible warning rather than blocking the whole view.
  let installsFailed = '';
  Promise.all([
    _klFetch('/rest/v1/key_logs?select=*&order=taken_at.desc&limit=800').then(r=>r.json()),
    _klFetch('/rest/v1/key_changes?select=*&order=created_at.desc&limit=800').then(r=>r.json()),
    _klFetch('/rest/v1/key_items?select=*&limit=2000').then(r=>r.json()),
    _klFetch('/rest/v1/vendo_installs?select=*&order=created_at.desc&limit=800').then(r=>r.json())
      .catch(e=>{ installsFailed = e.message; return []; })
  ]).then(([logs, changes, items, installs])=>{
    _kvoLogs = Array.isArray(logs)?logs:[];
    _kvoChanges = Array.isArray(changes)?changes:[];
    _kvoItems = Array.isArray(items)?items:[];
    _kvoInstalls = Array.isArray(installs)?installs:[];
    kvoRender();
    klWarn(installsFailed ? ('Install history did not load ('+installsFailed+'). Key custody below is accurate; install details are missing.') : '', 'kvo-list');
  }).catch(e=>{
    klWarn('', 'kvo-list');
    if(list) list.innerHTML = '<div style="padding:20px;color:#DF1A35;font-weight:700;line-height:1.6;">Load error: '+klEsc(e.message)
      + '<div style="font-weight:600;color:#6b7280;font-size:12px;margin-top:6px;">Key details could not be loaded — do not treat this list as a record of what is out.</div>'
      + '<button onclick="kvoLoad()" style="margin-top:12px;padding:9px 18px;background:#025AC6;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">↻ Retry</button></div>';
  });
}

function kvoItemLbl(logId){
  const its = _kvoItems.filter(x=>x.key_log_id===logId);
  if(!its.length) return '';
  return its.map(it=>{
    const k = it.key_kind==='board' ? '🔌 BOARD KEY' : ('🪙 Coins ('+(KI_VAR[it.coin_variant]||it.coin_variant||'?')+')');
    return it.vendo_name+' — '+k+' '+(it.returned?'✅':'🔴');
  }).join(' · ');
}

function kvoRender(){
  const list = document.getElementById('kvo-list');
  const lbl  = document.getElementById('kvo-lbl');
  if(!list) return;
  const day  = (document.getElementById('kvo-date')||{}).value || '';
  const type = (document.getElementById('kvo-type')||{}).value || 'all';
  const q    = ((document.getElementById('kvo-q')||{}).value||'').toLowerCase().trim();

  const KT_LBL = { coin_original:'🪙 Coin Key — Original', coin_duplicate:'🪙 Coin Key — Duplicate', board:'🔌 Board Key' };

  // normalize into one event list
  let evs = [];
  _kvoLogs.forEach(r=>{
    const isLM = (r.record_type==='lineman');
    evs.push({
      kind: isLM ? 'lineman' : 'borrow',
      date: r.key_date || (r.taken_at||'').slice(0,10),
      ts:   r.taken_at || '',
      title: r.collector_name || '—',
      sub:  isLM ? (kvoItemLbl(r.id) || ('📶 '+(r.wifi_key||'—')))+(r.lineman_reason?(' · 💬 '+r.lineman_reason):'')
                 : ('📍 '+(r.area||'—')+' · 🔑 '+(r.keys_taken||0)+(r.notes?(' · 📝 '+r.notes):'')),
      badge: r.returned ? {t:'✅ Returned',c:'#028867'} : {t:'🔴 OUT',c:'#DF1A35'},
      blob: ((r.collector_name||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.lineman||'')+' '+(r.wifi_key||'')+' '+(r.lineman_reason||'')+' '+kvoItemLbl(r.id)).toLowerCase()
    });
  });
  _kvoInstalls.forEach(r=>{
    evs.push({
      kind: 'install',
      date: r.install_date || (r.created_at||'').slice(0,10),
      ts:   r.created_at || '',
      title: r.vendo_name || '—',
      sub:  viKeysLbl(r)+' · 👷 '+(r.installed_by||'—')+(r.area?(' · 📍 '+r.area):'')+(r.notes?(' · 📝 '+r.notes):''),
      badge: r.given_to_office ? {t:'✅ Given'+(r.received_by?(' · '+r.received_by):''),c:'#028867'} : {t:'🔴 NOT GIVEN',c:'#DF1A35'},
      blob: ((r.vendo_name||'')+' '+(r.installed_by||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.received_by||'')+' '+viKeysLbl(r)).toLowerCase()
    });
  });
  _kvoChanges.forEach(r=>{
    evs.push({
      kind: 'change',
      date: r.change_date || (r.created_at||'').slice(0,10),
      ts:   r.created_at || '',
      title: r.vendo_name || '—',
      sub:  (KT_LBL[r.key_type]||r.key_type)+' · 👷 '+(r.changed_by||'—')+(r.area?(' · 📍 '+r.area):'')+(r.notes?(' · 📝 '+r.notes):''),
      badge: r.remitted ? {t:'✅ Remitted'+(r.remitted_by?(' · '+r.remitted_by):''),c:'#028867'} : {t:'🔴 NOT REMITTED',c:'#DF1A35'},
      blob: ((r.vendo_name||'')+' '+(r.changed_by||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(KT_LBL[r.key_type]||'')+' '+(r.remitted_by||'')).toLowerCase()
    });
  });

  if(day)  evs = evs.filter(e=>e.date===day);
  if(type!=='all') evs = evs.filter(e=>e.kind===type);
  if(q)    evs = evs.filter(e=>e.blob.includes(q));
  evs.sort((a,b)=> (b.date||'').localeCompare(a.date||'') || (b.ts||'').localeCompare(a.ts||''));

  if(lbl) lbl.textContent = evs.length+' record(s)'+(day?(' on '+day):'')+(q?(' matching "'+q+'"'):'');
  if(!evs.length){ list.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;">No records found.</div>'; return; }

  // group per day
  const KIND_ICON = { borrow:'🔑', lineman:'🛠️', change:'🔁', install:'📦' };
  let html = '', curDay = null;
  evs.forEach(e=>{
    if(e.date!==curDay){
      curDay = e.date;
      const d = curDay ? new Date(curDay+'T00:00:00') : null;
      const dLbl = d && !isNaN(d) ? d.toLocaleDateString('en-PH',{weekday:'short',month:'short',day:'numeric',year:'numeric'}) : (curDay||'No date');
      html += '<div style="font-size:12px;font-weight:800;color:#311A8E;margin:14px 0 8px;padding-bottom:4px;border-bottom:2px solid #e5e7eb;">📅 '+klEsc(dLbl)+'</div>';
    }
    html += '<div style="background:#fff;border:1.5px solid #e5e7eb;border-left:4px solid '+e.badge.c+';border-radius:9px;padding:10px 13px;margin-bottom:7px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">'
      +   '<div style="font-size:13px;font-weight:800;color:#311A8E;">'+KIND_ICON[e.kind]+' '+klEsc(e.title)+'</div>'
      +   '<span style="background:'+e.badge.c+';color:#fff;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:800;white-space:nowrap;">'+klEsc(e.badge.t)+'</span>'
      + '</div>'
      + '<div style="font-size:12px;color:#374151;margin-top:3px;">'+klEsc(e.sub)+'</div>'
      + '</div>';
  });
  list.innerHTML = html;
}

/* ── PADLOCK / KEY CHANGES (who last changed the key + remit checker) ── */
let _kcRows = [], _kcPicked = null, _kcVT = null;

const KC_TYPE_LBL = { coin_original:'🪙 Coin — Original', coin_duplicate:'🪙 Coin — Duplicate', board:'🔌 Board Key' };
const KC_TYPE_CLR = { coin_original:'#FFB725', coin_duplicate:'#C01176', board:'#025AC6' };

function kcLoad(){
  const list = document.getElementById('kc-list');
  if(list) list.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;">Loading…</div>';
  // default date today
  const dEl = document.getElementById('kc-date');
  if(dEl && !dEl.value){ const n=new Date(); dEl.value = n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'); }
  // datalist of collectors + technicians
  kcEnsureNames();
  fetch(_SB+'/rest/v1/key_changes?select=*&order=created_at.desc&limit=500', {headers:_HDR})
    .then(r=>r.json())
    .then(rows=>{ _kcRows = Array.isArray(rows)?rows:[]; kcRender(); })
    .catch(e=>{ if(list) list.innerHTML = '<div style="padding:20px;color:#DF1A35;">Load error: '+klEsc(e.message)+'</div>'; });
}

function kcVendoInput(){
  clearTimeout(_kcVT);
  const q = (document.getElementById('kc-vq')||{}).value.trim();
  const box = document.getElementById('kc-vres');
  if(!box) return;
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  _kcVT = setTimeout(()=>{
    const enc = encodeURIComponent('*'+q+'*');
    fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area&or=(sheet_name.ilike.'+enc+',tg_name.ilike.'+enc+',owner_name.ilike.'+enc+')&limit=12', {headers:_VS_HDR})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(rows=>{
        if(!Array.isArray(rows) || !rows.length){ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#6b7280;">No vendo found.</div>'; box.style.display='block'; return; }
        box.innerHTML = rows.map(v=>{
          const nm = v.sheet_name || v.tg_name || v.owner_name || ('#'+v.id);
          return '<div onclick=\'kcPickVendo('+klArg(v.id,nm,v.area||'')+')\' '
            + 'style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;" '
            + 'onmouseover="this.style.background=\'#f0f7ff\'" onmouseout="this.style.background=\'#fff\'">'
            + '<b style="color:#311A8E;">'+klEsc(nm)+'</b>'
            + (v.tg_name && v.tg_name!==nm ? ' <span style="color:#6b7280;">('+klEsc(v.tg_name)+')</span>':'')
            + (v.area?' · <span style="color:#025AC6;font-weight:700;">'+klEsc(v.area)+'</span>':'')
            + '</div>';
        }).join('');
        box.style.display='block';
      })
      .catch(e=>{ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#DF1A35;font-weight:700;">Search failed \u2014 '+(e&&e.message||'error')+'</div>'; box.style.display='block'; });
  }, 300);
}

function kcPickVendo(id, name, area){
  _kcPicked = {id:id, name:name, area:area||null};
  const box = document.getElementById('kc-vres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const vq = document.getElementById('kc-vq'); if(vq) vq.value = name;
  const p = document.getElementById('kc-picked');
  if(p){ p.style.display='block'; p.textContent = '✓ '+name+(area?(' · '+area):''); }
}

function kcAdd(){
  if(!_kcPicked){ alert('Search and pick a vendo first'); return; }
  const type  = (document.getElementById('kc-type')||{}).value;
  const by    = ((document.getElementById('kc-by')||{}).value||'').trim();
  const kdate = (document.getElementById('kc-date')||{}).value || null;
  const notes = ((document.getElementById('kc-notes')||{}).value||'').trim();
  if(!by){ alert('Who changed it? Enter a name'); return; }
  const body = { vendo_id:_kcPicked.id, vendo_name:_kcPicked.name, area:_kcPicked.area, key_type:type, changed_by:by, change_date:kdate, notes:notes||null, remitted:false, source:'dashboard' };
  fetch(_SB+'/rest/v1/key_changes', {method:'POST', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{
      if(!r.ok){ return r.text().then(t=>{throw new Error(t);}); }
      _kcPicked = null;
      const vq=document.getElementById('kc-vq'); if(vq) vq.value='';
      const p=document.getElementById('kc-picked'); if(p) p.style.display='none';
      const by2=document.getElementById('kc-by'); if(by2) by2.value='';
      const nt=document.getElementById('kc-notes'); if(nt) nt.value='';
      if(typeof toast==='function') toast('✓ Key change logged');
      kcLoad();
    })
    .catch(e=>alert('Save failed: '+e.message));
}

function kcRender(){
  const list = document.getElementById('kc-list');
  const lbl  = document.getElementById('kc-lbl');
  if(!list) return;
  const filt = (document.getElementById('kc-filter')||{}).value || 'pending';
  const q = ((document.getElementById('kc-q')||{}).value||'').toLowerCase().trim();
  let rows = _kcRows.slice();
  if(filt==='pending')       rows = rows.filter(r=>!r.remitted);
  else if(filt==='remitted') rows = rows.filter(r=>r.remitted);
  else if(filt==='coin_original'||filt==='coin_duplicate'||filt==='board') rows = rows.filter(r=>r.key_type===filt);
  if(q) rows = rows.filter(r=>((r.vendo_name||'')+' '+(r.changed_by||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.remitted_by||'')).toLowerCase().includes(q));

  const pend = _kcRows.filter(r=>!r.remitted).length;
  if(lbl) lbl.textContent = rows.length+' record(s) shown · '+pend+' not yet remitted to office';
  if(!rows.length){ list.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;">No records.</div>'; return; }

  // mark latest change per vendo+type = who changed it last
  const latest = {};
  _kcRows.forEach(r=>{
    const k = (r.vendo_id||r.vendo_name)+'|'+r.key_type;
    if(!latest[k] || (r.created_at||'')>(latest[k].created_at||'')) latest[k]=r;
  });

  list.innerHTML = rows.map(r=>{
    const bd = r.remitted ? '#028867' : '#DF1A35';
    const isLatest = latest[(r.vendo_id||r.vendo_name)+'|'+r.key_type] && latest[(r.vendo_id||r.vendo_name)+'|'+r.key_type].id===r.id;
    const tClr = KC_TYPE_CLR[r.key_type]||'#6b7280';
    const badge = r.remitted
      ? '<span style="background:#028867;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">✅ REMITTED</span>'
      : '<span style="background:#DF1A35;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">🔴 NOT REMITTED</span>';
    const actions = r.remitted
      ? '<button onclick="event.stopPropagation();kcUndoRemit('+r.id+')" style="padding:6px 10px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">↩ Undo</button>'
      : '<button onclick="event.stopPropagation();kcRemit('+r.id+')" style="padding:6px 12px;background:#028867;color:#fff;border:none;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Remit sa Office</button>';
    return '<div style="background:#fff;border:1.5px solid #e5e7eb;border-left:4px solid '+bd+';border-radius:9px;padding:11px 13px;margin-bottom:8px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">'
      +   '<div style="font-size:14px;font-weight:800;color:#311A8E;">'+klEsc(r.vendo_name)+(isLatest?' <span style="font-size:9px;background:#311A8E;color:#fff;padding:1px 6px;border-radius:5px;vertical-align:middle;">LAST</span>':'')+'</div>'
      +   badge
      + '</div>'
      + '<div style="font-size:12px;margin-top:4px;"><span style="background:'+tClr+'22;color:'+tClr+';border:1px solid '+tClr+';padding:1px 7px;border-radius:6px;font-weight:800;font-size:10px;">'+(KC_TYPE_LBL[r.key_type]||klEsc(r.key_type))+'</span>'
      +   ' <span style="color:#374151;">👷 '+klEsc(r.changed_by||'—')+' · 📅 '+klEsc(r.change_date||'—')+(r.area?(' · 📍 '+klEsc(r.area)):'')+'</span></div>'
      + (r.notes?'<div style="font-size:11px;color:#C01176;margin-top:2px;">📝 '+klEsc(r.notes)+'</div>':'')
      + (r.remitted?'<div style="font-size:11px;color:#028867;margin-top:2px;">🏢 Remitted'+(r.remitted_by?(' to '+klEsc(r.remitted_by)):'')+(r.remitted_at?(' · '+_fmt(r.remitted_at)):'')+'</div>':'')
      + '<div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end;">'
      +   actions
      +   '<button onclick="event.stopPropagation();kcDelete('+r.id+')" style="padding:6px 9px;background:#fff;color:#DF1A35;border:1.5px solid #fca5a5;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">🗑</button>'
      + '</div>'
      + '</div>';
  }).join('');
}

function kcRemit(id){
  const rec = _kcRows.find(r=>r.id===id) || {};
  const old = document.getElementById('kc-remit-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'kc-remit-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,#028867,#025AC6);padding:20px 22px;color:#fff;">'
    +   '<div style="font-size:19px;font-weight:800;">🏢 Remit Key to Office</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:3px;">'+klEsc(rec.vendo_name||'')+' · '+(KC_TYPE_LBL[rec.key_type]||'')+'</div>'
    + '</div>'
    + '<div style="padding:20px 22px;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Received by (office staff)</label>'
    +   '<input id="kc-rm-by" placeholder="e.g. Joi" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:14px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">🔒 Password</label>'
    +   '<input id="kc-rm-pw" type="password" inputmode="numeric" placeholder="Enter password to confirm" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" onkeydown="if(event.key===\'Enter\')kcConfirmRemit('+id+')">'
    +   '<div id="kc-rm-err" style="color:#DF1A35;font-size:12px;font-weight:700;margin-top:8px;display:none;">❌ Wrong password.</div>'
    +   '<div style="display:flex;gap:8px;margin-top:20px;">'
    +     '<button onclick="kcCloseRemit()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="kcConfirmRemit('+id+')" style="flex:2;padding:11px;background:#028867;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Confirm Remit</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) kcCloseRemit(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const p=document.getElementById('kc-rm-by'); if(p) p.focus(); }, 60);
}

function kcCloseRemit(){ const ov=document.getElementById('kc-remit-modal'); if(ov) ov.remove(); }

function kcConfirmRemit(id){
  const pw = (document.getElementById('kc-rm-pw')||{}).value || '';
  const err = document.getElementById('kc-rm-err');
  if(pw !== KL_RETURN_PW){ if(err) err.style.display='block'; const p=document.getElementById('kc-rm-pw'); if(p){p.value='';p.focus();} return; }
  const by = ((document.getElementById('kc-rm-by')||{}).value||'').trim();
  const body = { remitted:true, remitted_at:new Date().toISOString(), remitted_by:by||null };
  fetch(_SB+'/rest/v1/key_changes?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} kcCloseRemit(); kcLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function kcUndoRemit(id){
  if(!confirm('Mark this key as NOT yet remitted again?')) return;
  const body = { remitted:false, remitted_at:null, remitted_by:null };
  fetch(_SB+'/rest/v1/key_changes?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} kcLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function kcDelete(id){
  const r = _kcRows.find(x=>x.id===id);
  if(r && r.remitted){
    alert('🔒 This record cannot be deleted.\n\n'
      + r.vendo_name+' — '+(KC_TYPE_LBL[r.key_type]||r.key_type)+'\n'
      + 'Already remitted to office'+(r.remitted_by?(' to '+r.remitted_by):'')+(r.remitted_at?(' · '+_fmt(r.remitted_at)):'')+'.\n\n'
      + 'Deleting would lose the remit history. Undo the remit first if you are sure.');
    return;
  }
  if(!confirm('Delete this key-change record permanently?')) return;
  fetch(_SB+'/rest/v1/key_changes?id=eq.'+id, {method:'DELETE', headers:_HDR})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} kcLoad(); })
    .catch(e=>alert('Delete failed: '+e.message));
}


/* per-key checker boxes under a lineman record */
function klItemBoxes(logId){
  const items = _klItems.filter(x=>x.key_log_id===logId);
  if(!items.length) return '';
  return '<div style="margin-top:7px;border-top:1px dashed #e5e7eb;padding-top:7px;" onclick="event.stopPropagation()">'
    + items.map(it=>{
        const c = it.returned ? '#028867' : '#DF1A35';
        return '<label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;color:'+c+';cursor:pointer;padding:3px 0;">'
          + '<input type="checkbox" '+(it.returned?'checked':'')+' onclick="event.stopPropagation();kiToggle('+it.id+',this.checked)" style="width:15px;height:15px;cursor:pointer;">'
          + klEsc(it.vendo_name)+' — '+KI_LBL(it)+' '+(it.returned?'✅':'🔴')
          + '</label>';
      }).join('')
    + '</div>';
}

/* shared collector+technician datalist loader */
function kcEnsureNames(){
  const dl = document.getElementById('kc-by-list');
  if(!dl || dl.children.length) return;
  Promise.all([
    _klFetch('/rest/v1/collectors?select=name&active=eq.true&order=name.asc').then(r=>r.json()).catch(e=>{ console.warn('[KEYS] collectors datalist failed:', e.message); return []; }),
    _klFetch('/rest/v1/technicians?select=name&active=eq.true&order=name.asc').then(r=>r.json()).catch(e=>{ console.warn('[KEYS] technicians datalist failed:', e.message); return []; })
  ]).then(([cs,ts])=>{
    const names = new Set();
    (Array.isArray(cs)?cs:[]).forEach(c=>names.add(c.name));
    (Array.isArray(ts)?ts:[]).forEach(t=>names.add(t.name));
    dl.innerHTML = Array.from(names).sort().map(n=>'<option value="'+klEsc(n)+'">').join('');
  });
}

/* ══ NEW VENDO INSTALLS ══ */
let _viRows = [], _viPicked = null, _viVT = null, _viTgVT = null, _viTg = null, _viNoTg = false, _viGroups = [];

function viLoad(){
  const list = document.getElementById('vi-list');
  if(list) list.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;">Loading…</div>';
  const loc = document.getElementById('vi-gps-locate'); if(loc) loc.style.display = window.__installFormV2 ? '' : 'none';   // switch hq_install_form_v2 (dash.26 sets the flag)
  const dEl = document.getElementById('vi-date');
  if(dEl && !dEl.value){ const n=new Date(); dEl.value = n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'); }
  kcEnsureNames();
  ['vi-k-co','vi-k-cd','vi-k-bd'].forEach(id=>{ const e=document.getElementById(id); if(e && !e._wired){ e.addEventListener('change', ()=>{ viFobBoxes(); viFobPreview(); viCompile(); }); e._wired=true; } });
  viFobBoxes(); viFobPreview(true); viKcLoad();
  if(!_viGroups.length){
    fetch(_SB+'/rest/v1/harvest_groups?select=id,area,group_label,group_id,collector,team,barangays,total_vendos,status&status=eq.active&order=area.asc,group_id.asc', {headers:_HDR})
      .then(r=>r.json()).then(gs=>{ _viGroups = Array.isArray(gs)?gs:[]; viAreaChanged(); })
      .catch(e=>{ console.warn('[INSTALL] harvest_groups failed:', e.message);
                  klWarn('Group list did not load ('+e.message+'). Do not save an install until it does — the group would be blank.', 'vi-list'); });
  }
  viSrvLoadList();
  viSfiLoad().then(viSfiAreaDefault);
  fetch(_SB+'/rest/v1/vendo_installs?select=*&order=created_at.desc&limit=500', {headers:_HDR})
    .then(r=>r.json())
    .then(rows=>{ _viRows = Array.isArray(rows)?rows:[]; viRender(); })
    .catch(e=>{ if(list) list.innerHTML = '<div style="padding:20px;color:#DF1A35;">Load error: '+klEsc(e.message)+'</div>'; });
}

function viVendoInput(){
  clearTimeout(_viVT);
  const q = (document.getElementById('vi-vq')||{}).value.trim();
  const box = document.getElementById('vi-vres');
  if(!box) return;
  // free-typed name counts as picked (new vendo may not exist in `vendos` yet)
  _viPicked = q ? {id:null, name:q, area:null, typed:true} : null;
  const p = document.getElementById('vi-picked');
  if(p){
    if(q){ p.style.display='block'; p.innerHTML='✏️ <b>'+klEsc(q)+'</b> · <span style="color:#C01176;">new (not yet in vendos)</span>'; }
    else { p.style.display='none'; }
  }
  viCompile();
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  _viVT = setTimeout(()=>{
    const enc = encodeURIComponent('*'+q+'*');
    fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area,vlan,server_name&or=(sheet_name.ilike.'+enc+',tg_name.ilike.'+enc+',owner_name.ilike.'+enc+')&limit=12', {headers:_VS_HDR})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(rows=>{
        if(!Array.isArray(rows) || !rows.length){ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#028867;font-weight:700;">✏️ New vendo — just type the name, it will still save.</div>'; box.style.display='block'; return; }
        box.innerHTML = '<div style="padding:8px 12px;font-size:11px;color:#6b7280;background:#fafafa;border-bottom:1px solid #f1f5f9;">Click to link an existing vendo, or just type for a new one:</div>'
          + rows.map(v=>{
          const nm = v.sheet_name || v.tg_name || v.owner_name || ('#'+v.id);
          const sub = [];
          if(v.tg_name && v.tg_name!==nm) sub.push('📶 '+klEsc(v.tg_name));
          if(v.vlan) sub.push('VLAN '+v.vlan);
          if(v.server_name) sub.push('🖥️ '+klEsc(v.server_name));
          return '<div onclick=\'viPickVendo('+klArg(v.id,nm,v.area||'')+')\' '
            + 'style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;" '
            + 'onmouseover="this.style.background=\'#f0fdf9\'" onmouseout="this.style.background=\'#fff\'">'
            + '<b style="color:#311A8E;">'+klEsc(nm)+'</b>'
            + (v.area?' · <span style="color:#028867;font-weight:700;">'+klEsc(v.area)+'</span>':'')
            + (sub.length?'<div style="font-size:10px;color:#6b7280;margin-top:2px;">'+sub.join(' · ')+'</div>':'')
            + '</div>';
        }).join('');
        box.style.display='block';
      })
      .catch(e=>{ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#DF1A35;font-weight:700;">Search failed \u2014 '+(e&&e.message||'error')+'</div>'; box.style.display='block'; });
  }, 300);
}

function viPickVendo(id, name, area){
  _viPicked = {id:id, name:name, area:area||null, typed:false};
  const box = document.getElementById('vi-vres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const vq = document.getElementById('vi-vq'); if(vq) vq.value = name;
  const p = document.getElementById('vi-picked');
  if(p){ p.style.display='block'; p.innerHTML='✓ <b>'+klEsc(name)+'</b>'+(area?(' · '+klEsc(area)):'')+' <span style="color:#6b7280;font-weight:600;">(linked)</span>'; }
  viCompile();
}

function viCompile(){
  const pv = document.getElementById('vi-preview');
  if(!pv) return;
  if(!_viPicked){ pv.style.display='none'; return; }
  const parts = [];
  if((document.getElementById('vi-k-co')||{}).checked) parts.push('PUNGPUNG KEY');
  if((document.getElementById('vi-k-cd')||{}).checked) parts.push('COINS DUPLICATE KEY');
  if((document.getElementById('vi-k-bd')||{}).checked) parts.push('BOARD KEY');
  const area = (document.getElementById('vi-area')||{}).value || '';
  const vlan = (document.getElementById('vi-vlan')||{}).value || '';
  const gsel = document.getElementById('vi-group');
  const glbl = gsel && gsel.value ? gsel.options[gsel.selectedIndex].text : '';
  const bits = [];
  if(area) bits.push('📍 '+area);
  if(vlan) bits.push('VLAN '+vlan);
  if(glbl) bits.push('👥 '+glbl);
  if(_viNoTg) bits.push('🚫 no TG (sheet name)');
  else if(_viTg) bits.push('📶 '+_viTg);
  if(_viSrv) bits.push('🖥️ '+_viSrv);
  if(_viSfi) bits.push('⚡ SpawnFi '+_viSfi.router_name+' VLAN '+_viSfi.vlan);
  const _kc = (typeof viKcColors==='function') ? viKcColors() : {};
  Object.keys(_kc).forEach(t=>bits.push({pungpung:'🪙PP',duplicate:'🪙DUP',board:'🔌BD'}[t]+' '+_kc[t]));
  const _ad = (((document.getElementById('vi-addr')||{}).value)||'').trim();
  if(_ad) bits.push('🏠 '+_ad);
  if(_viGps) bits.push('📍 '+_viGps.lat+', '+_viGps.lng);
  const _ph = viPhoneNorm(((document.getElementById('vi-phone')||{}).value)||''); if(_ph) bits.push('📱 '+_ph);
  if(_viPhotoFile) bits.push('📷 photo');
  pv.style.display='block';
  pv.textContent = '📝 Compiled: '+_viPicked.name+' — '+(parts.length?parts.join(', '):'⚠️ no key checked')
    + (bits.length ? '\n🆕 ' + bits.join(' · ') : '');
}

let _viBusy = false;

async function viAdd(){
  if(_viBusy) return;                       // guard against double-click double-insert
  const btn = document.getElementById('vi-add-btn');
  const typedName = ((document.getElementById('vi-vq')||{}).value||'').trim();
  if(!_viPicked && !typedName){ viModal({ok:false, title:'Missing vendo name', lead:'Type or pick the vendo name first.'}); return; }
  if(!_viPicked) _viPicked = {id:null, name:typedName, area:null, typed:true};

  const co = (document.getElementById('vi-k-co')||{}).checked;
  const cd = (document.getElementById('vi-k-cd')||{}).checked;
  const bd = (document.getElementById('vi-k-bd')||{}).checked;
  // 2026-12-14: relaxed mode = the form is inside Vendos → 🆕 New installs ("save first, fill in later"):
  // no key, no installer and no TG name are fine there; the Keys tab keeps its stricter rules.
  const relaxed = !!window.__viRelaxed;
  if(!relaxed && !co && !cd && !bd){ viModal({ok:false, title:'No keys checked', lead:'Check at least one key that was received.'}); return; }
  const by = ((document.getElementById('vi-by')||{}).value||'').trim();
  if(!relaxed && !by){ viModal({ok:false, title:'Missing installer', lead:'Enter who installed this vendo.'}); return; }
  const noTg = !!_viNoTg || (relaxed && !_viTg);

  const area  = (document.getElementById('vi-area')||{}).value || '';
  const vlanS = ((document.getElementById('vi-vlan')||{}).value||'').trim();
  const vlan  = vlanS ? parseInt(vlanS,10) : null;
  const gsel  = document.getElementById('vi-group');
  const gid   = gsel && gsel.value ? parseInt(gsel.value,10) : null;
  const idate = (document.getElementById('vi-date')||{}).value || null;
  const notes = ((document.getElementById('vi-notes')||{}).value||'').trim() || null;
  const isNew = !_viPicked.id;

  _viBusy = true;
  if(btn){ btn.disabled = true; btn.style.opacity = '.6'; btn.textContent = '⏳ Saving…'; }
  try{
    // 1) validate BEFORE writing anything
    if(isNew){
      const chk = await fetch(_SB+'/rest/v1/rpc/spawn_check_new_vendo', {
        method:'POST', headers:_HDR,
        body: JSON.stringify({ p_sheet_name:_viPicked.name, p_area:area,
                               p_tg_name:noTg?null:_viTg, p_no_tg:noTg, p_vlan:vlan })
      }).then(r=>r.json());
      if(chk && chk.ok === false){ viProblems(chk.errors||[]); return; }
    }

    // 2) install + vendo in ONE transaction — both or neither
    // with a SpawnFi line: v2 links it in the SAME transaction (all or nothing);
    // without one: the original function, unchanged
    const sfi = _viSfi;
    const autoFobs = viFobsOn();
    const scanned = viFobScanned();
    for(const t in scanned){ if(_viFobBad[t]){ viModal({ok:false, title:'Fob problem', lead:_viFobBad[t]}); return; } }
    const colors = viKcColors();
    const useV5 = autoFobs || Object.keys(scanned).length || Object.keys(colors).length;
    const rpcName = useV5 ? 'spawn_log_install_v5' : (sfi ? 'spawn_log_install_v2' : 'spawn_log_install_and_create_vendo');
    const sfiArgs = Object.assign(
      sfi ? { p_spawnfi_router: sfi.router_name, p_spawnfi_vlan: sfi.vlan } : {},
      useV5 ? { p_auto_fobs: !!autoFobs, p_fob_codes: scanned, p_key_colors: colors } : {});
    const res = await fetch(_SB+'/rest/v1/rpc/'+rpcName, {
      method:'POST', headers:_HDR,
      body: JSON.stringify(Object.assign({
        p_sheet_name:_viPicked.name, p_area: area || _viPicked.area || '',
        p_tg_name: noTg ? null : _viTg, p_no_tg: noTg,
        p_vlan: vlan, p_group_id: gid,
        p_installed_by: by || null, p_install_date: idate,
        p_key_coin_original: co, p_key_coin_duplicate: cd, p_key_board: bd,
        p_notes: notes, p_existing_vendo_id: _viPicked.id,
        p_server_name: _viSrv || null,
        p_address: (((document.getElementById('vi-addr')||{}).value)||'').trim() || null
      }, sfiArgs))
    }).then(async r=>{ const t = await r.text(); if(!r.ok) throw new Error(t); return JSON.parse(t); });

    const keys = [];
    if(co) keys.push('🪙 PUNGPUNG KEY');
    if(cd) keys.push('🪙 COINS DUPLICATE KEY');
    if(bd) keys.push('🔌 BOARD KEY');
    const gLbl = gsel && gsel.value ? gsel.options[gsel.selectedIndex].text : null;

    // GPS + photo are best-effort: the vendo already exists, so never fail the whole save
    let extraNote = '';
    const vid = res.vendo_id;
    if(_viGps && vid){
      try{
        const gpsBody = { lat:_viGps.lat, lng:_viGps.lng,
                          gps:_viGps.lat+', '+_viGps.lng,
                          gps_updated_at:new Date().toISOString() };
        const gr = await fetch(_SB+'/rest/v1/vendos?id=eq.'+vid, {method:'PATCH',
          headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(gpsBody)});
        if(!gr.ok) throw new Error(await gr.text());
        // the collector PWA reads lat/lng from harvest_group_items — keep both in sync
        await fetch(_SB+'/rest/v1/harvest_group_items?vendo_id=eq.'+vid, {method:'PATCH',
          headers:Object.assign({'Prefer':'return=minimal'},_HDR),
          body:JSON.stringify({lat:_viGps.lat, lng:_viGps.lng})})
        .then(gi=>{ if(!gi.ok) throw new Error('harvest_group_items HTTP '+gi.status); })
        .catch(err2=>{ extraNote += '<br><br>⚠️ GPS saved on the vendo but NOT synced to the collector app ('+klEsc(String(err2.message||err2))+'). The pin will look right here and wrong on the route.'; });
      }catch(err){ extraNote += '<br><br>⚠️ GPS not saved: '+klEsc(String(err.message||err)); }
    }
    const ownerPhone = viPhoneNorm(((document.getElementById('vi-phone')||{}).value)||'');
    if(ownerPhone && vid){
      try{
        const pr = await fetch(_SB+'/rest/v1/vendos?id=eq.'+vid+(isNew?'':'&contact_number=is.null'), {method:'PATCH',
          headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({contact_number: ownerPhone})});
        if(!pr.ok) throw new Error(await pr.text());
      }catch(err){ extraNote += '<br><br>⚠️ Owner number not saved: '+klEsc(String(err.message||err)); }
    }
    let photoUrl = null;
    if(_viPhotoFile && vid){
      try{
        photoUrl = await viUploadPhoto(vid);
        if(photoUrl){
          const pr = await fetch(_SB+'/rest/v1/vendos?id=eq.'+vid, {method:'PATCH',
            headers:Object.assign({'Prefer':'return=minimal'},_HDR),
            body:JSON.stringify({photo_url:photoUrl})});
          if(!pr.ok) throw new Error(await pr.text());
        }
      }catch(err){ photoUrl = null; extraNote += '<br><br>⚠️ Photo not saved: '+klEsc(String(err.message||err)); }
    }
    const savedGps = _viGps;
    const _wasNoTg = noTg;   // viResetForm clears it; the result window still needs it

    viResetForm();
    if(res.vendo_created){
      viModal({
        ok:true, title:'Vendo created', btn:'Done',
        lead:'The install was logged and the vendo now exists in the system.',
        rows:[
          ['Code',    res.vendo_code ? '<span style="background:#311A8E;color:#fff;padding:2px 9px;border-radius:6px;font-weight:800;letter-spacing:.5px;">'+klEsc(res.vendo_code)+'</span>' : '<span style="color:#9ca3af;">—</span>'],
          ['Vendo',   klEsc(res.sheet_name||'')+' <span style="color:#6b7280;font-weight:600;">#'+res.vendo_id+'</span>'],
          ['Area',    klEsc(res.area||'—')],
          ['VLAN',    vlan ? String(vlan) : '<span style="color:#9ca3af;">—</span>'],
          ['TG name', (_wasNoTg && res.spawnfi_router) ? '<span style="color:#311A8E;">⚡ none — SpawnFi vendo</span>' : (_wasNoTg ? '<span style="color:#C01176;">🚫 none — using sheet name</span>' : klEsc(res.tg_name||'—'))],
          ['Server',  res.server_name ? klEsc(res.server_name) : '<span style="color:#9ca3af;">—</span>'],
          ['SpawnFi', viSfiResult(res)],
          ['Fobs',    viFobResult(res)],
          ['Address',  res.address ? klEsc(res.address) : '<span style="color:#9ca3af;">—</span>'],
          ['Owner #',  ownerPhone ? '📱 '+klEsc(ownerPhone) : '<span style="color:#9ca3af;">—</span>'],
          ['Group',   gLbl ? klEsc(gLbl) : '<span style="color:#9ca3af;">—</span>'],
          ['GPS',     savedGps ? ('📍 '+savedGps.lat+', '+savedGps.lng) : '<span style="color:#9ca3af;">—</span>'],
          ['Photo',   photoUrl ? '<img src="'+photoUrl+'" style="width:100%;max-height:110px;object-fit:cover;border-radius:6px;">' : '<span style="color:#9ca3af;">—</span>'],
          ['Keys',    keys.join('<br>')]
        ],
        note: '✅ Live now in <b>Vendos</b>, <b>Spawn Harvest</b> (collector route), <b>Vendo Map</b>'
              + (savedGps ? ' with its GPS pin' : '') + ' and <b>Recon</b>. Caches rebuilt.'
              + ((_wasNoTg && !res.spawnfi_router) ? '<br><br>⚠️ No TG name yet — link it in <b>dicayas.html</b> when ready.' : '')
              + extraNote
      });
      // rebuild BOTH caches so the new vendo shows up everywhere immediately:
      //   write-vendo-cache  -> vendos.json       (collector PWA; cron only runs 21:00 daily)
      //   write-vendos-cache -> vendos_table.json (dashboard Vendos tab; cron hourly at :30)
      // Routed via the gateway: those functions are secret-auth'd and send no CORS headers.
      try{
        await fetch(_SB+'/functions/v1/spawn-gw-admin', {
          method:'POST',
          headers:{'Content-Type':'application/json','x-gw-token': window.__ADMIN_GW_TOKEN||''},
          body: JSON.stringify({ kind:'cache', fns:['write-vendo-cache','write-vendos-cache'] })
        });
      }catch(_){ /* cache refresh is best-effort; cron will catch up */ }
      // inside Vendos → 🆕 New installs: refresh that list and open the new vendo's card (dash.26)
      if(relaxed && typeof window.igAfterInstall === 'function'){ try{ window.igAfterInstall(vid, res.sheet_name, res.area); }catch(_){} }
    } else {
      viModal({ ok:true, title:'Install logged', btn:'Done',
        lead:'Logged against the existing vendo — no new vendo was created.',
        rows:[['Vendo', klEsc(res.sheet_name||'')], ['SpawnFi', viSfiResult(res)], ['Fobs', viFobResult(res)], ['Keys', keys.join('<br>')]] });
    }
    viLoad();
  }catch(e){
    let msg = String(e.message||e);
    try{ const j = JSON.parse(msg); msg = j.message || j.details || msg; }catch(_){}
    viModal({ ok:false, title:'Save failed', lead:'Nothing was saved — you can fix this and try again.',
              note: klEsc(msg) });
  }finally{
    _viBusy = false;
    if(btn){ btn.disabled = false; btn.style.opacity = '1'; btn.textContent = '✓ Log Install'; }
  }
}

function viResetForm(){
  _viPicked = null; _viTg = null; _viGps = null; _viPhotoFile = null; _viSrv = null; _viRt = null; _viSfi = null; _viSfiAutoNoTg = false;
  viSetNoTg(false);
  ['vi-vq','vi-by','vi-notes','vi-vlan','vi-tgq','vi-gps','vi-photo','vi-srvq','vi-rtq','vi-addr','vi-sfiq','vi-phone'].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=''; });
  const as=document.getElementById('vi-addr-state'); if(as){ as.style.color='#9ca3af'; as.textContent='Optional — shown to collectors on the route.'; }
  viRtEnable(true);
  const ss=document.getElementById('vi-srv-state'); if(ss){ ss.style.color='#9ca3af'; ss.textContent='Optional — which MikroTik server this vendo sits on.'; }
  const sfs=document.getElementById('vi-sfi-srv'); if(sfs) sfs.value='';
  _viNextFobs = null; _viFobBad = {};
  ['vi-f-co','vi-f-cd','vi-f-bd'].forEach(id=>{ const e=document.getElementById(id); if(e){ e.value=''; e._auto=null; e._userTyped=false; e.style.borderColor='#e5e7eb'; e.style.color='#111'; } });
  ['vi-c-co','vi-c-cd','vi-c-bd'].forEach(id=>{ const e=document.getElementById(id); if(e){ e.value=''; viKcPick(e); } });
  viFobBoxes(); viFobPreview(true);
  viSfiState();
  _viSfiList = null;   // reload so the line just linked shows as LINKED next time
  const pp=document.getElementById('vi-photo-prev'); if(pp){ pp.style.display='none'; pp.src=''; }
  const ps=document.getElementById('vi-photo-state'); if(ps){ ps.style.color='#9ca3af'; ps.textContent='Optional — uploaded after the vendo is created.'; }
  const gs=document.getElementById('vi-gps-state'); if(gs){ gs.style.color='#9ca3af'; gs.textContent='Paste coordinates — only real camera/Maps values, never estimated.'; }
  ['vi-k-co','vi-k-cd','vi-k-bd'].forEach(id=>{ const e=document.getElementById(id); if(e) e.checked=false; });
  const a=document.getElementById('vi-area'); if(a) a.value='';
  const gsel=document.getElementById('vi-group'); if(gsel) gsel.value='';   // 2026-11-26: do not carry the last install's group over
  _viGpsAuto=null;
  viAreaChanged();
  const p=document.getElementById('vi-picked'); if(p) p.style.display='none';
  const pv=document.getElementById('vi-preview'); if(pv) pv.style.display='none';
}

function viKeysLbl(r){
  const p = [], kc = r.key_colors || {}, fb = r.fob_codes || {};
  const tag = t => (kc[t] ? ' '+viKcDot(kc[t]) : '') + (fb[t] && fb[t].qr ? ' <span style="font-family:monospace;font-size:10px;background:#311A8E;color:#fff;padding:0 5px;border-radius:4px;">'+klEsc(fb[t].qr)+'</span>' : '');
  if(r.key_coin_original)  p.push('🪙 Pungpung'+tag('pungpung'));
  if(r.key_coin_duplicate) p.push('🪙 Coins Dup'+tag('duplicate'));
  if(r.key_board)          p.push('🔌 BOARD KEY'+tag('board'));
  return p.length ? p.join(', ') : '—';
}

function viRender(){
  const list = document.getElementById('vi-list');
  const lbl  = document.getElementById('vi-lbl');
  if(!list) return;
  const filt = (document.getElementById('vi-filter')||{}).value || 'pending';
  const q = ((document.getElementById('vi-q')||{}).value||'').toLowerCase().trim();
  let rows = _viRows.slice();
  if(filt==='pending')     rows = rows.filter(r=>!r.given_to_office);
  else if(filt==='given')  rows = rows.filter(r=>r.given_to_office);
  if(q) rows = rows.filter(r=>((r.vendo_name||'')+' '+(r.installed_by||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.received_by||'')).toLowerCase().includes(q));

  const pend = _viRows.filter(r=>!r.given_to_office).length;
  if(lbl) lbl.textContent = rows.length+' install(s) shown · '+pend+' not yet given to office';
  if(!rows.length){ list.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;">No installs.</div>'; return; }

  list.innerHTML = rows.map(r=>{
    const bd = r.given_to_office ? '#028867' : '#DF1A35';
    const badge = r.given_to_office
      ? '<span style="background:#028867;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">✅ GIVEN</span>'
      : '<span style="background:#DF1A35;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">🔴 NOT GIVEN</span>';
    const actions = r.given_to_office
      ? '<button onclick="viUndoGive('+r.id+')" style="padding:6px 10px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">↩ Undo</button>'
      : '<button onclick="viGive('+r.id+')" style="padding:6px 12px;background:#028867;color:#fff;border:none;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Given to Office</button>';
    return '<div style="background:#fff;border:1.5px solid #e5e7eb;border-left:4px solid '+bd+';border-radius:9px;padding:11px 13px;margin-bottom:8px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">'
      +   '<div style="font-size:14px;font-weight:800;color:#311A8E;">📦 '+klEsc(r.vendo_name)+'</div>'+badge
      + '</div>'
      + '<div style="font-size:12px;color:#374151;margin-top:4px;">'+viKeysLbl(r)+'</div>'
      + '<div style="font-size:11px;color:#6b7280;margin-top:3px;">👷 '+klEsc(r.installed_by||'—')+' · 📅 '+klEsc(r.install_date||'—')+(r.area?(' · 📍 '+klEsc(r.area)):'')+(r.vlan?(' · VLAN '+r.vlan):'')+'</div>'
      + (r.vendo_created
          ? '<div style="font-size:11px;color:#028867;margin-top:2px;font-weight:700;">🆕 Vendo created'+(r.vendo_id?(' #'+r.vendo_id):'')+(r.no_tg?' · <span style="color:#C01176;">🚫 no TG name — link in dicayas</span>':(r.tg_name?(' · 📶 '+klEsc(r.tg_name)):''))+'</div>'
          : '<div style="font-size:11px;color:#9ca3af;margin-top:2px;">Existing vendo (no new one created)</div>')
      + (r.notes?'<div style="font-size:11px;color:#C01176;margin-top:2px;">📝 '+klEsc(r.notes)+'</div>':'')
      + (r.given_to_office?'<div style="font-size:11px;color:#028867;margin-top:2px;">🏢 Given'+(r.received_by?(' to '+klEsc(r.received_by)):'')+(r.given_at?(' · '+_fmt(r.given_at)):'')+'</div>':'')
      + '<div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end;">'+actions
      +   '<button onclick="viDelete('+r.id+')" style="padding:6px 9px;background:#fff;color:#DF1A35;border:1.5px solid #fca5a5;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">🗑</button>'
      + '</div>'
      + '</div>';
  }).join('');
}

function viGive(id){
  const rec = _viRows.find(r=>r.id===id) || {};
  const old = document.getElementById('vi-give-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'vi-give-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,#028867,#025AC6);padding:20px 22px;color:#fff;">'
    +   '<div style="font-size:19px;font-weight:800;">🏢 Turnover to Office</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:3px;">'+klEsc(rec.vendo_name||'')+' · '+viKeysLbl(rec)+'</div>'
    + '</div>'
    + '<div style="padding:20px 22px;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Received by (office staff)</label>'
    +   '<input id="vi-g-by" placeholder="e.g. Joi" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:14px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">🔒 Password</label>'
    +   '<input id="vi-g-pw" type="password" inputmode="numeric" placeholder="Enter password to confirm" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" onkeydown="if(event.key===\'Enter\')viConfirmGive('+id+')">'
    +   '<div id="vi-g-err" style="color:#DF1A35;font-size:12px;font-weight:700;margin-top:8px;display:none;">❌ Wrong password.</div>'
    +   '<div style="display:flex;gap:8px;margin-top:20px;">'
    +     '<button onclick="viCloseGive()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="viConfirmGive('+id+')" style="flex:2;padding:11px;background:#028867;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Confirm</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) viCloseGive(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const p=document.getElementById('vi-g-by'); if(p) p.focus(); }, 60);
}

function viCloseGive(){ const ov=document.getElementById('vi-give-modal'); if(ov) ov.remove(); }

function viConfirmGive(id){
  const pw = (document.getElementById('vi-g-pw')||{}).value || '';
  const err = document.getElementById('vi-g-err');
  if(pw !== KL_RETURN_PW){ if(err) err.style.display='block'; const p=document.getElementById('vi-g-pw'); if(p){p.value='';p.focus();} return; }
  const by = ((document.getElementById('vi-g-by')||{}).value||'').trim();
  const body = { given_to_office:true, given_at:new Date().toISOString(), received_by:by||null };
  fetch(_SB+'/rest/v1/vendo_installs?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} viCloseGive(); viLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function viUndoGive(id){
  if(!confirm('Mark as NOT yet given to office again?')) return;
  fetch(_SB+'/rest/v1/vendo_installs?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({given_to_office:false, given_at:null, received_by:null})})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} viLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function viDelete(id){
  const r = _viRows.find(x=>x.id===id);
  if(r && r.given_to_office){
    alert('🔒 This record cannot be deleted.\n\n'
      + r.vendo_name+' — '+viKeysLbl(r)+'\n'
      + 'Already given to office'+(r.received_by?(' to '+r.received_by):'')+(r.given_at?(' · '+_fmt(r.given_at)):'')+'.\n\n'
      + 'Deleting would lose the turnover history. Undo the turnover first if you are sure.');
    return;
  }
  if(!confirm('Delete this install record permanently?')) return;
  fetch(_SB+'/rest/v1/vendo_installs?id=eq.'+id, {method:'DELETE', headers:_HDR})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} viLoad(); })
    .catch(e=>alert('Delete failed: '+e.message));
}


/* ── install: vendo detail fields (area / group / tg / vlan) ── */
/* Vendos in SINAMAN / MINAOG / MIX AREAS are harvested by DIPOLOG groups —
   those area labels have no groups of their own. Never hide a valid choice:
   show every group, grouped by area, with the suggested ones first. */
const VI_AREA_GROUPS = { 'SINAMAN':'DIPOLOG', 'MINAOG':'DIPOLOG', 'MIX AREAS':'DIPOLOG' };

function viAreaChanged(){
  const area = ((document.getElementById('vi-area')||{}).value || '').toUpperCase();
  viSfiAreaDefault();
  const sel  = document.getElementById('vi-group');
  if(!sel) return;
  const prev = sel.value;

  if(!_viGroups.length){ sel.innerHTML = '<option value="">— Loading groups… —</option>'; return; }

  // which area's groups actually harvest this vendo
  const harvestArea = VI_AREA_GROUPS[area] || area;

  const label = g => {
    const b = (g.barangays||'').trim();
    const t = g.group_label || ('Group '+g.id);
    const who = g.collector ? ' · '+g.collector : '';
    return b ? (t+who+' — '+b) : (t+who);
  };

  // bucket by area, suggested area first
  const byArea = {};
  _viGroups.forEach(g=>{
    const a = String(g.area||'—').toUpperCase();
    (byArea[a] = byArea[a] || []).push(g);
  });
  const areas = Object.keys(byArea).sort((a,b)=>{
    if(a===harvestArea) return -1;
    if(b===harvestArea) return 1;
    return a.localeCompare(b);
  });

  let html = '<option value="">— No group —</option>';
  areas.forEach(a=>{
    const suggested = (a === harvestArea);
    const note = suggested && VI_AREA_GROUPS[area] ? ' (harvests '+area+')' : '';
    html += '<optgroup label="'+klEsc(a + note + (suggested ? '  ★' : ''))+'">';
    byArea[a].sort((x,y)=>String(x.group_id||'').localeCompare(String(y.group_id||'')))
      .forEach(g=>{
        html += '<option value="'+g.id+'">'
             + klEsc((g.group_id?g.group_id+' · ':'') + label(g))
             + ' ('+(g.total_vendos||0)+')</option>';
      });
    html += '</optgroup>';
  });
  sel.innerHTML = html;
  if(prev && sel.querySelector('option[value="'+prev+'"]')) sel.value = prev;

  const hint = document.getElementById('vi-group-hint');
  if(hint){
    if(VI_AREA_GROUPS[area]){
      hint.style.color = '#025AC6';
      hint.innerHTML = 'ℹ️ <b>'+klEsc(area)+'</b> vendos are harvested by <b>'+VI_AREA_GROUPS[area]+'</b> groups (★).';
    } else if(area){
      hint.style.color = '#9ca3af';
      hint.textContent = '★ = groups for this area. Any group can still be picked.';
    } else {
      hint.style.color = '#9ca3af';
      hint.textContent = 'Pick an area to highlight its groups.';
    }
  }
  viCompile();
}

function viTgInput(){
  clearTimeout(_viTgVT);
  const q = ((document.getElementById('vi-tgq')||{}).value||'').trim();
  const box = document.getElementById('vi-tgres');
  if(!box) return;
  _viTg = q || null;
  if(q) viSetNoTg(false);
  viTgState();
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  _viTgVT = setTimeout(()=>{
    const enc = encodeURIComponent('*'+q+'*');
    fetch(_SB+'/rest/v1/tg_vendo_names?select=name&name=ilike.'+enc+'&limit=12', {headers:_HDR})
      .then(r=>r.json())
      .then(rows=>{
        if(!Array.isArray(rows) || !rows.length){
          box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#6b7280;">No TG name matched. Keep typing or use "No TG name yet".</div>';
          box.style.display='block'; return;
        }
        box.innerHTML = rows.map(v=>
          '<div onclick=\'viPickTg('+klArg(v.name)+')\' style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;font-weight:700;color:#311A8E;" '
          + 'onmouseover="this.style.background=\'#f0f7ff\'" onmouseout="this.style.background=\'#fff\'">📶 '+klEsc(v.name)+'</div>'
        ).join('');
        box.style.display='block';
      })
      .catch(e=>{ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#DF1A35;font-weight:700;">Search failed \u2014 '+(e&&e.message||'error')+'</div>'; box.style.display='block'; });
  }, 300);
}

function viPickTg(name){
  _viTg = name;
  viSetNoTg(false);
  const q = document.getElementById('vi-tgq'); if(q) q.value = name;
  const box = document.getElementById('vi-tgres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  viTgState();
}

function viToggleNoTg(){ if(typeof _viSfiAutoNoTg!=='undefined') _viSfiAutoNoTg = false; viSetNoTg(!_viNoTg); }

function viSetNoTg(on){
  _viNoTg = !!on;
  const btn = document.getElementById('vi-notg-btn');
  const q   = document.getElementById('vi-tgq');
  if(_viNoTg){
    _viTg = null;
    if(q){ q.value=''; q.disabled = true; q.style.background='#f3f4f6'; }
    if(btn){ btn.style.background='#C01176'; btn.style.color='#fff'; btn.textContent='✓ No TG name — sheet name will be used'; }
    const box = document.getElementById('vi-tgres'); if(box){ box.style.display='none'; }
  } else {
    if(q){ q.disabled = false; q.style.background='#fff'; }
    if(btn){ btn.style.background='#fff'; btn.style.color='#C01176'; btn.textContent='🚫 No TG name yet — use the sheet name'; }
  }
  viTgState();
}

function viTgState(){
  const el = document.getElementById('vi-tg-state');
  if(!el) return;
  const nm = ((document.getElementById('vi-vq')||{}).value||'').trim();
  if(_viNoTg && typeof _viSfi !== 'undefined' && _viSfi){
    el.style.color = '#311A8E';
    el.textContent = '⚡ SpawnFi vendo — no Telegram needed. Sales come from '+_viSfi.router_name+' VLAN '+_viSfi.vlan+'.';
  } else if(_viNoTg){
    el.style.color = '#C01176';
    el.textContent = '🚫 no_tg = true · tg_name = "'+(nm||'(sheet name)')+'" · link it in dicayas.html later';
  } else if(_viTg){
    el.style.color = '#028867';
    el.textContent = '✅ TG name: '+_viTg;
  } else {
    el.style.color = '#6b7280';
    el.textContent = 'Pick a TG name or tap "No TG name yet".';
  }
  viCompile();
}

/* ══ INSTALL: SpawnFi line (2026-11-25) ══
   SpawnFi server = panel router_name, SpawnFi vendo = its VLAN line (site_name).
   Picking one links spawnfi_links(router, vlan) -> this vendo inside the same
   save (spawn_log_install_v2), so the box-to-collector audit counts its sales.
   A line already linked to a different vendo cannot be picked.                */
let _viSfi = null, _viSfiList = null, _viSfiLoading = null, _viSfiAutoNoTg = false;
const VI_SFI_AREA = { DAPITAN:'dapitan', SINDANGAN:'sindangan', SINAMAN:'sinaman', DIPOLOG:'dicayas' };

function viSfiLoad(force){
  if(_viSfiList && !force) return Promise.resolve(_viSfiList);
  if(_viSfiLoading) return _viSfiLoading;
  _viSfiLoading = fetch(_SB+'/rest/v1/v_spawnfi_sales_v1?select=router_name,vlan,site_name,link_status,vendo_id,vendo_name,vendo_code,last_sale,d7_pesos,all_n&order=router_name.asc,vlan.asc', {headers:_HDR})
    .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
    .then(rows=>{
      _viSfiList = Array.isArray(rows) ? rows : [];
      const sel = document.getElementById('vi-sfi-srv');
      if(sel){
        const prev = sel.value;
        const srvs = [...new Set(_viSfiList.map(r=>r.router_name))].sort();
        sel.innerHTML = '<option value="">🖥️ All SpawnFi servers</option>'
          + srvs.map(s=>{
              const n = _viSfiList.filter(r=>r.router_name===s && r.link_status!=='linked').length;
              return '<option value="'+klEsc(s)+'">🖥️ '+klEsc(s)+' · '+n+' not yet linked</option>';
            }).join('');
        if(prev && srvs.includes(prev)) sel.value = prev;
      }
      return _viSfiList;
    })
    .catch(e=>{
      const st = document.getElementById('vi-sfi-state');
      if(st){ st.style.color='#DF1A35'; st.textContent='SpawnFi list did not load ('+e.message+'). Tap ✕ then search again.'; }
      _viSfiList = null; return [];
    })
    .finally(()=>{ _viSfiLoading = null; });
  return _viSfiLoading;
}

function viSfiAreaDefault(){
  // when the area is picked and no server is chosen yet, pre-pick that area's SpawnFi server
  const sel = document.getElementById('vi-sfi-srv');
  if(!sel || sel.value || !_viSfiList) return;
  const key = VI_SFI_AREA[((document.getElementById('vi-area')||{}).value||'').toUpperCase()];
  if(!key) return;
  const hit = [...sel.options].find(o=>o.value && o.value.toLowerCase().indexOf(key)>=0);
  if(hit) sel.value = hit.value;
}

function viSfiAgo(ts){
  if(!ts) return 'no sales yet';
  const d = (Date.now() - new Date(ts).getTime())/86400000;
  if(d < 1) return 'sold today';
  if(d < 2) return 'sold yesterday';
  return 'last sale '+Math.floor(d)+'d ago';
}

async function viSfiInput(){
  const box = document.getElementById('vi-sfires');
  if(!box) return;
  const list = await viSfiLoad();
  if(!list.length){ box.style.display='none'; return; }
  const srv = (document.getElementById('vi-sfi-srv')||{}).value || '';
  const q = ((document.getElementById('vi-sfiq')||{}).value||'').trim().toLowerCase();
  const qNum = /^\d+$/.test(q) ? parseInt(q,10) : null;
  const words = q.split(/\s+/).filter(Boolean);

  let rows = list.filter(r=>{
    if(srv && r.router_name !== srv) return false;
    if(qNum !== null) return r.vlan === qNum;
    if(words.length){
      const hay = ((r.site_name||'')+' '+r.router_name+' vlan '+r.vlan+' '+(r.vendo_name||'')).toLowerCase();
      return words.every(w=>hay.indexOf(w)>=0);
    }
    // nothing typed: show the server's lines that are not linked yet
    return !!srv && r.link_status !== 'linked';
  });
  const pickedId = _viPicked && _viPicked.id;
  const free = r => r.link_status !== 'linked' || !r.vendo_id || r.vendo_id === pickedId;
  rows.sort((a,b)=> (free(b)-free(a))
                 || (new Date(b.last_sale||0) - new Date(a.last_sale||0)));
  rows = rows.slice(0, 30);

  if(!rows.length){
    box.innerHTML = '<div style="padding:10px 12px;font-size:12px;color:#6b7280;">'
      + (q || srv ? 'No SpawnFi line matched. Try the owner name, the VLAN, or another server.'
                              : 'Pick a SpawnFi server or type the SpawnFi vendo name / VLAN.')
      + '</div>';
    box.style.display='block'; return;
  }
  box.innerHTML = rows.map(r=>{
    const ok = free(r);
    const same = r.vendo_id && r.vendo_id === pickedId;
    const badge = !ok
      ? '<span style="font-size:9px;background:#DF1A35;color:#fff;padding:1px 6px;border-radius:5px;font-weight:800;">LINKED</span>'
      : (same ? '<span style="font-size:9px;background:#025AC6;color:#fff;padding:1px 6px;border-radius:5px;font-weight:800;">THIS VENDO</span>'
              : '<span style="font-size:9px;background:#028867;color:#fff;padding:1px 6px;border-radius:5px;font-weight:800;">FREE</span>');
    return '<div onclick=\'viPickSfi('+klArg(r.router_name, r.vlan)+')\' '
      + 'style="padding:8px 12px;border-bottom:1px solid #f1f5f9;cursor:'+(ok?'pointer':'not-allowed')+';font-size:12px;'+(ok?'':'background:#fafafa;opacity:.7;')+'" '
      + 'onmouseover="this.style.background=\''+(ok?'#f5f3ff':'#fafafa')+'\'" onmouseout="this.style.background=\''+(ok?'#fff':'#fafafa')+'\'">'
      + '<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">'
      +   '<b style="color:#311A8E;">⚡ VLAN '+r.vlan+'</b>'+badge
      + '</div>'
      + '<div style="font-size:11px;color:#374151;margin-top:2px;">'+klEsc(r.site_name||'(no name on panel)')+'</div>'
      + '<div style="font-size:10px;color:#6b7280;margin-top:2px;">🖥️ '+klEsc(r.router_name)+' · '+viSfiAgo(r.last_sale)
      +   (r.d7_pesos ? ' · ₱'+Math.round(r.d7_pesos).toLocaleString()+' this week' : '')+'</div>'
      + (!ok ? '<div style="font-size:10px;color:#DF1A35;margin-top:2px;font-weight:700;">Already linked to: '+klEsc(r.vendo_name||('#'+r.vendo_id))+(r.vendo_code?' ('+klEsc(r.vendo_code)+')':'')+'</div>' : '')
      + '</div>';
  }).join('');
  box.style.display='block';
}

function viPickSfi(router, vlan){
  const r = (_viSfiList||[]).find(x=>x.router_name===router && x.vlan===vlan);
  if(!r) return;
  const pickedId = _viPicked && _viPicked.id;
  if(r.link_status === 'linked' && r.vendo_id && r.vendo_id !== pickedId){
    viModal({ok:false, title:'SpawnFi line already linked',
      lead:'VLAN '+r.vlan+' on '+r.router_name+' already feeds another vendo’s sales audit.',
      rows:[['Linked to', klEsc(r.vendo_name||('#'+r.vendo_id))+(r.vendo_code?' ('+klEsc(r.vendo_code)+')':'')],
            ['SpawnFi name', klEsc(r.site_name||'—')]],
      note:'Pick a FREE line. If the old link is wrong, unlink it first.'});
    return;
  }
  _viSfi = r;
  const box = document.getElementById('vi-sfires'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const q = document.getElementById('vi-sfiq');
  if(q) q.value = 'VLAN '+r.vlan+' — '+String(r.site_name||'').slice(0,40);
  const sel = document.getElementById('vi-sfi-srv'); if(sel) sel.value = r.router_name;
  // the SpawnFi server IS the vendo's server; the JuanFi/MikroTik router search is not for this vendo
  viRtClear(); viRtEnable(false);
  _viSrv = r.router_name;
  const sq = document.getElementById('vi-srvq'); if(sq) sq.value = r.router_name;
  const ss = document.getElementById('vi-srv-state'); if(ss){ ss.style.color='#028867'; ss.innerHTML='✅ Server = SpawnFi router <b>'+klEsc(r.router_name)+'</b>'; }
  // SpawnFi VLAN is its own system: it is NOT copied into the VLAN box above (that one is the JuanFi / MikroTik VLAN)
  // A SpawnFi vendo has no Telegram: a NEW vendo goes to "No TG" automatically (sales come from SpawnFi)
  if(!(_viPicked && _viPicked.id) && !_viNoTg){ _viSfiAutoNoTg = true; viSetNoTg(true); }
  else viTgState();
  viSfiState();
}

function viSfiState(){
  const st = document.getElementById('vi-sfi-state');
  if(!st) return;
  if(!_viSfi){
    st.style.color = '#9ca3af';
    st.textContent = 'Leave empty if this vendo is JuanFi / Telegram only. SpawnFi VLANs are separate from the VLAN box above.';
  } else {
    const r = _viSfi;
    st.style.color = '#028867';
    st.innerHTML = '✅ SpawnFi: <b>'+klEsc(r.router_name)+'</b> · VLAN <b>'+r.vlan+'</b> · '+viSfiAgo(r.last_sale)
      + (r.all_n ? ' · '+Number(r.all_n).toLocaleString()+' sales so far will be linked' : '')
      + '<br><span style="color:#6b7280;font-weight:600;">SpawnFi VLAN is separate — it can share a number with a JuanFi vendo.</span>';
  }
  viCompile();
}

function viSfiClear(){
  viRtEnable(true);
  if(_viSfi && _viSrv === _viSfi.router_name){ _viSrv = null; const sq=document.getElementById('vi-srvq'); if(sq) sq.value=''; viSrvState(); }
  _viSfi = null;
  if(_viSfiAutoNoTg){ _viSfiAutoNoTg = false; viSetNoTg(false); }
  const q = document.getElementById('vi-sfiq'); if(q) q.value='';
  const box = document.getElementById('vi-sfires'); if(box){ box.style.display='none'; box.innerHTML=''; }
  viSfiLoad(true).then(viSfiAreaDefault);
  viSfiState();
}

/* ══ INSTALL: auto fob codes (2026-11-25) ══
   Ticking a key takes the next unused PRINTED fob of that type from the pool
   (vendo_key_qr, lowest id first) and binds it on save, in the same transaction.
   The office picks THAT fob from the drawer and hangs it on the key.           */
let _viNextFobs = null, _viFobsOff = false;
const VI_FOB_TYPE = { 'vi-k-co':['pungpung','🪙 PUNGPUNG KEY'], 'vi-k-cd':['duplicate','🪙 COINS DUPLICATE KEY'], 'vi-k-bd':['board','🔌 BOARD KEY'] };
function viFobsOn(){ return !_viFobsOff && ['vi-k-co','vi-k-cd','vi-k-bd'].some(id=>(document.getElementById(id)||{}).checked); }
function viFobToggle(){ _viFobsOff = !_viFobsOff; viFobPreview(); viCompile(); }
function viFobPreview(reload){
  let el = document.getElementById('vi-fob-prev');
  if(!el){
    const bd = document.getElementById('vi-k-bd'); const wrap = bd && bd.closest('div[style*="flex-direction:column"]');
    if(!wrap) return;
    el = document.createElement('div'); el.id='vi-fob-prev';
    el.style.cssText='margin-top:4px;padding:8px 10px;border-radius:8px;border:1.5px dashed #025AC6;background:#f0f7ff;font-size:11px;font-weight:700;color:#1e3a8a;display:none;';
    wrap.appendChild(el);
  }
  const ticked = Object.keys(VI_FOB_TYPE).filter(id=>(document.getElementById(id)||{}).checked);
  if(!ticked.length){ el.style.display='none'; return; }
  el.style.display='block';
  const draw = ()=>{
    if(_viFobsOff){
      el.innerHTML = '🏷️ Fob codes: <span style="color:#6b7280;">off — bind fobs later in Fobs tab</span> · <button type="button" onclick="viFobToggle()" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">turn on</button>';
      return;
    }
    if(!_viNextFobs){ el.innerHTML='🏷️ Fob codes: loading next free fobs…'; return; }
    // put the pool code straight into the empty scan boxes — scanning a different fob just overwrites it
    for(const id of ticked){
      const [t] = VI_FOB_TYPE[id]; const b = document.getElementById(VI_FOB_BOX[t][1]); const n = _viNextFobs[t];
      if(b && !b.value && n && n.qr && !b._userTyped){ b.value = n.qr; b._auto = n.qr; b.style.borderColor='#025AC6'; b.style.color='#025AC6'; }
    }
    const codes = viFobCodes();
    const lines = ticked.map(id=>{
      const [t,label] = VI_FOB_TYPE[id]; const n = _viNextFobs[t];
      const b = document.getElementById(VI_FOB_BOX[t][1]);
      if(codes[t] && !(b && b._auto === codes[t])) return label+' → <span style="font-family:monospace;font-size:13px;background:#028867;color:#fff;padding:1px 7px;border-radius:5px;letter-spacing:1px;">'+klEsc(codes[t])+'</span> <span style="color:#028867;font-weight:600;">scanned</span>';
      return label+' → '+(n && n.qr ? '<span style="font-family:monospace;font-size:13px;background:#311A8E;color:#fff;padding:1px 7px;border-radius:5px;letter-spacing:1px;">'+klEsc(n.qr)+'</span> <span style="color:#6b7280;font-weight:600;">('+n.left+' left)</span>'
                                       : '<span style="color:#DF1A35;">none left in pool — print more tags</span>');
    });
    el.innerHTML = '🏷️ Fobs on save — take these from the printed pool, or scan the one you used:<br>'+lines.join('<br>')
      + '<div style="margin-top:5px;color:#6b7280;font-weight:600;">'
      + '<button type="button" onclick="viFobToggle()" style="padding:2px 8px;background:#fff;color:#6b7280;border:1px solid #cbd5e1;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">don\'t bind fobs</button></div>';
  };
  draw();
  if(reload || !_viNextFobs){
    fetch(_SB+'/rest/v1/rpc/spawn_next_fobs', {method:'POST', headers:_HDR, body:'{}'})
      .then(r=>r.json()).then(j=>{ _viNextFobs = (j && typeof j==='object' && !Array.isArray(j)) ? j : {}; draw(); })
      .catch(()=>{ _viNextFobs = {}; draw(); });
  }
}
/* scan box per ticked key — the fob the office actually hung on it (2026-11-25) */
const VI_FOB_BOX = { pungpung:['vi-k-co','vi-f-co'], duplicate:['vi-k-cd','vi-f-cd'], board:['vi-k-bd','vi-f-bd'] };
let _viFobBad = {}, _viFobVT = {};
function viFobBoxes(){
  for(const t in VI_FOB_BOX){
    const [cb,bx] = VI_FOB_BOX[t]; const c=document.getElementById(cb), b=document.getElementById(bx);
    if(!c||!b) continue;
    b.style.display = c.checked ? 'block' : 'none';
    const cs = document.getElementById(VI_KC_BOX[t]); if(cs){ cs.style.display = c.checked ? 'block' : 'none'; if(!c.checked){ cs.value=''; viKcPick(cs); } }
    if(!c.checked){ b.value=''; b._auto=null; b._userTyped=false; b.style.borderColor='#e5e7eb'; b.style.color='#111'; delete _viFobBad[t]; }
  }
  viFobState();
}
function viFobCodes(){
  const out = {};
  for(const t in VI_FOB_BOX){ const b=document.getElementById(VI_FOB_BOX[t][1]); const v=b && b.style.display!=='none' ? String(b.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'') : ''; if(v.length>=4) out[t]=v; }
  return out;
}
function viFobScanned(){   // only codes the office typed/scanned — auto-filled pool codes are left to the DB to take
  const out = viFobCodes();
  for(const t in out){ const b=document.getElementById(VI_FOB_BOX[t][1]); if(b && b._auto === out[t]) delete out[t]; }
  return out;
}
function viFobScan(el, t){
  el.value = String(el.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
  el._userTyped = !!el.value; el._auto = null; el.style.color='#111';
  el.style.borderColor='#e5e7eb'; delete _viFobBad[t];
  if(!el.value){ el._userTyped = false; viFobPreview(); viFobState(); return; }
  clearTimeout(_viFobVT[t]);
  const code = el.value;
  viFobPreview(); viFobState();
  if(code.length < 4) return;
  _viFobVT[t] = setTimeout(async ()=>{
    try{
      const rows = await fetch(_SB+'/rest/v1/vendo_key_qr?select=qr_code,key_type,vendo_id&qr_code=eq.'+encodeURIComponent(code), {headers:_HDR}).then(r=>r.json());
      if(el.value !== code) return;
      const f = Array.isArray(rows) && rows[0];
      const label = {pungpung:'PUNGPUNG', duplicate:'COINS DUPLICATE', board:'BOARD'};
      const dup = Object.keys(VI_FOB_BOX).find(o=>o!==t && (document.getElementById(VI_FOB_BOX[o][1])||{}).value===code);
      if(dup){ _viFobBad[t] = code+' is already in the '+label[dup]+' box — one fob cannot be on two keys.'; }
      else if(!f){ _viFobBad[t] = code+' is not a Spawn fob code.'; }
      else if(f.key_type !== t){ _viFobBad[t] = code+' is a '+label[f.key_type]+' tag — it cannot go on the '+label[t]+' key.'; }
      else if(f.vendo_id && !(_viPicked && _viPicked.id === f.vendo_id)){
        let nm = '#'+f.vendo_id;
        try{ const v = await fetch(_SB+'/rest/v1/vendos?select=sheet_name,tg_name&id=eq.'+f.vendo_id, {headers:_HDR}).then(r=>r.json()); if(v&&v[0]) nm = v[0].sheet_name||v[0].tg_name||nm; }catch(_){}
        _viFobBad[t] = code+' is already bound to '+nm+'. Unbind it in the Fobs tab first.';
      }
      el.style.borderColor = _viFobBad[t] ? '#DF1A35' : '#028867';
    }catch(e){ _viFobBad[t] = 'Could not check '+code+' ('+(e&&e.message||'error')+').'; el.style.borderColor='#DF1A35'; }
    viFobPreview(); viFobState();
  }, 300);
}
function viFobState(){
  const el = document.getElementById('vi-fob-state'); if(!el) return;
  const bad = Object.values(_viFobBad).filter(Boolean);
  const any = Object.values(VI_FOB_BOX).some(([cb])=>(document.getElementById(cb)||{}).checked);
  if(!any){ el.style.display='none'; return; }
  el.style.display='block';
  if(bad.length){ el.style.color='#DF1A35'; el.textContent='❌ '+bad.join(' '); }
  else { el.style.color='#9ca3af'; el.textContent='Blue code = next fob from the printed pool. Scan the fob you used to replace it.'; }
}

/* holder colour per key, per vendo (2026-11-25) — the 9 colours the office uses */
let VI_KC = [['black','#111827'],['red','#dc2626'],['yellow','#eab308'],['white','#f9fafb'],['violet','#7c3aed'],['blue','#2563eb'],['orange','#f97316'],['skyblue','#38bdf8'],['green','#16a34a'],['pink','#ec4899']];
const VI_KC_BOX = { pungpung:'vi-c-co', duplicate:'vi-c-cd', board:'vi-c-bd' };
function viKcLight(hex){ const h=(hex||'').replace('#',''); if(h.length<6) return false; const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16); return (r*299+g*587+b*114)/1000 > 150; }
function viKcFill(){
  for(const t in VI_KC_BOX){
    const sel = document.getElementById(VI_KC_BOX[t]); if(!sel) continue;
    const prev = sel.value;
    sel.innerHTML = '<option value="">colour…</option>' + VI_KC.map(([n,h])=>'<option value="'+klEsc(n)+'" style="background:'+h+';color:'+(viKcLight(h)?'#111':'#fff')+'">● '+klEsc(n)+'</option>').join('')
      + '<option value="__add">＋ add a colour…</option>';
    if(prev && VI_KC.some(x=>x[0]===prev)) sel.value = prev;
    viKcPick(sel, true);
  }
}
function viKcLoad(){
  viKcFill();   // defaults first, so the form works even if the palette fetch is slow
  fetch(_SB+'/rest/v1/install_color_palette?select=name,hex&order=sort.asc,name.asc', {headers:_HDR}).then(r=>r.json())
    .then(rows=>{ if(Array.isArray(rows) && rows.length){ VI_KC = rows.map(r=>[r.name, r.hex]); viKcFill(); } }).catch(()=>{});
}
async function viKcAdd(sel){
  const name = prompt('New holder colour name (e.g. maroon, gold):'); if(!name){ sel.value=''; viKcPick(sel); return; }
  const nm = name.trim().toLowerCase(); if(!nm){ sel.value=''; viKcPick(sel); return; }
  if(VI_KC.some(x=>x[0]===nm)){ sel.value = nm; viKcPick(sel); return; }
  let hex = prompt('Its colour code (hex, e.g. #800000). Leave blank and I will pick a close one:', '') || '';
  hex = hex.trim();
  if(!/^#?[0-9a-fA-F]{6}$/.test(hex)){
    const guess = {maroon:'#7f1d1d',gold:'#d4af37',gray:'#9ca3af',grey:'#9ca3af',brown:'#92400e',silver:'#c0c0c0',teal:'#0d9488',navy:'#1e3a8a',lime:'#84cc16',cyan:'#06b6d4',magenta:'#d946ef',beige:'#e7d8b1',peach:'#fdba74',cream:'#fef3c7',purple:'#7c3aed',indigo:'#4f46e5'};
    hex = guess[nm] || '#6b7280';
  }
  if(hex[0] !== '#') hex = '#'+hex;
  try{
    const r = await fetch(_SB+'/rest/v1/install_color_palette', {method:'POST', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({name:nm, hex:hex, sort:50+VI_KC.length})});
    if(!r.ok) throw new Error(await r.text());
    VI_KC.push([nm, hex]); viKcFill(); sel.value = nm; viKcPick(sel);
  }catch(e){ sel.value=''; viKcPick(sel); viModal({ok:false, title:'Colour not added', lead:String(e.message||e)}); }
}
function viKcPick(sel, silent){
  if(sel.value === '__add'){ viKcAdd(sel); return; }
  const c = VI_KC.find(x=>x[0]===sel.value);
  sel.style.background = c ? c[1] : '#fff';
  sel.style.color = c ? (viKcLight(c[1])?'#111':'#fff') : '#374151';
  if(!silent) viCompile();
}
function viKcColors(){
  const out = {};
  for(const t in VI_KC_BOX){ const sel=document.getElementById(VI_KC_BOX[t]); if(sel && sel.style.display!=='none' && sel.value) out[t]=sel.value; }
  return out;
}
function viKcDot(name){ const c = VI_KC.find(x=>x[0]===name); return '<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:'+(c?c[1]:'#e5e7eb')+';border:1px solid rgba(0,0,0,.25);vertical-align:-1px;margin-right:3px;"></span>'+klEsc(name||''); }

function viFobResult(res){
  const f = res && res.fobs;
  const kc = (res && res.key_colors) || {};
  const label = {pungpung:'🪙 PUNGPUNG KEY', duplicate:'🪙 COINS DUPLICATE KEY', board:'🔌 BOARD KEY'};
  if(!f || !Object.keys(f).length){
    const ks = Object.keys(kc);
    return ks.length ? ks.map(t=>label[t]+' holder: '+viKcDot(kc[t])).join('<br>')+'<div style="font-size:11px;color:#9ca3af;">no fob bound</div>' : '<span style="color:#9ca3af;">— none bound</span>';
  }
  return Object.keys(f).map(t=>label[t]+(kc[t]?' '+viKcDot(kc[t]):'')+' → <span style="font-family:monospace;font-size:14px;background:#311A8E;color:#fff;padding:1px 8px;border-radius:5px;letter-spacing:1px;">'+klEsc(f[t].qr)+'</span>'+(f[t].existing?' <span style="color:#6b7280;font-size:11px;">(already on this vendo)</span>':(f[t].src==='pool'?' <span style="color:#6b7280;font-size:11px;">(from pool — take this one)</span>':' <span style="color:#028867;font-size:11px;">(scanned)</span>'))).join('<br>')
    + '<div style="font-size:11px;color:#028867;margin-top:3px;">✓ bound — hang these fobs on the keys</div>';
}

function viSfiResult(res){
  if(!res || !res.spawnfi_router) return '<span style="color:#9ca3af;">— (JuanFi / Telegram only)</span>';
  return '⚡ '+klEsc(res.spawnfi_router)+' · VLAN '+res.spawnfi_vlan
    + (res.spawnfi_site ? '<div style="font-size:11px;color:#6b7280;">'+klEsc(res.spawnfi_site)+'</div>' : '')
    + '<div style="font-size:11px;color:#028867;">✓ linked to the sales audit'
    + (res.spawnfi_sales_linked ? ' · '+Number(res.spawnfi_sales_linked).toLocaleString()+' past sales attached' : '')+'</div>';
}

document.addEventListener('click', function(e){
  const box = document.getElementById('vi-sfires');
  if(!box || box.style.display==='none') return;
  if(e.target.closest && (e.target.closest('#vi-sfires') || e.target.closest('#vi-sfiq') || e.target.closest('#vi-sfi-srv'))) return;
  box.style.display = 'none';
});

/* ══ PUNGPUNG TRANSFER — keys to move into a collector's bunch ══ */
let _ktRows = [], _ktVendos = [], _ktVT = null, _ktSeq = 0, _ktCustodians = [], _ktPending = [], _ktBusy = false, _ktDetails = {}
let _ktShowUnlinked = false;

function ktLoad(){
  const list = document.getElementById('kt-list');
  if(list) list.innerHTML = '<div style="padding:20px;text-align:center;color:#6b7280;">Loading…</div>';
  let ktSoft = [];
  Promise.all([
    _klFetch('/rest/v1/key_transfers?select=*&order=created_at.desc&limit=800').then(r=>r.json()),
    // custodian chips have their own empty state — degrade with a warning
    _klFetch('/rest/v1/key_custodians?select=name&active=eq.true&order=name.asc').then(r=>r.json())
      .catch(e=>{ ktSoft.push('saved custodian names'); return []; }),
    // pending pungpung IS custody data: empty reads as "nothing pending"
    _klFetch('/rest/v1/rpc/spawn_pungpung_pending', {method:'POST', body:'{}'}, 1).then(r=>r.json()),
    // per-vendo detail only decorates rows
    _klFetch('/rest/v1/rpc/spawn_kt_details', {method:'POST', body:'{}'}, 1).then(r=>r.json())
      .catch(e=>{ ktSoft.push('vendo details'); return []; })
  ]).then(([rows, cus, pend, det])=>{
    _ktRows = Array.isArray(rows)?rows:[];
    _ktCustodians = (Array.isArray(cus)?cus:[]).map(c=>c.name);
    _ktPending = Array.isArray(pend)?pend:[];
    _ktDetails = {};
    (Array.isArray(det)?det:[]).forEach(d=>{ _ktDetails[d.vendo_id]=d; });
    ktRenderCustodians();
    ktWireHolder();
    ktRenderVendos();
    ktRenderPending();
    ktRender();
    klWarn(ktSoft.length ? (ktSoft.join(' and ')+' did not load. Pending keys below are accurate; some labels are missing.') : '', 'kt-list');
  }).catch(e=>{
    klWarn('', 'kt-list');
    if(list) list.innerHTML = '<div style="padding:20px;color:#DF1A35;font-weight:700;line-height:1.6;">Load error: '+klEsc(e.message)
      + '<div style="font-weight:600;color:#6b7280;font-size:12px;margin-top:6px;">Pending pungpung could not be loaded — this list does NOT show what is outstanding.</div>'
      + '<button onclick="ktLoad()" style="margin-top:12px;padding:9px 18px;background:#025AC6;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">↻ Retry</button></div>';
  });
}

/* remembered custodian names — click a chip to reuse */
function ktRenderCustodians(){
  const dl = document.getElementById('kt-holder-list');
  if(dl) dl.innerHTML = _ktCustodians.map(n=>'<option value="'+klEsc(n)+'">').join('');
  // Chips removed — names live in the kt-holder-list datalist, which drops
  // down from the search box itself. ktPickHolder is kept for any old caller.
}

function ktWireHolder(){
  const el = document.getElementById('kt-holder');
  if(el && !el._wired){ el.addEventListener('input', ktCompile); el._wired = true; }
}

function ktPickHolder(n){
  const el = document.getElementById('kt-holder');
  if(el) el.value = n;
  ktCompile();
}

function ktRememberCustodian(name){
  const nm = (name||'').trim();
  if(!nm) return Promise.resolve();
  if(_ktCustodians.some(c=>c.toLowerCase()===nm.toLowerCase())) return Promise.resolve();
  return fetch(_SB+'/rest/v1/key_custodians', {method:'POST', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({name:nm, active:true})})
    .then(()=>{ _ktCustodians.push(nm); _ktCustodians.sort(); ktRenderCustodians(); })
    .catch(e=>{ console.warn('[KEYS] custodian name not remembered:', e.message); });
}

function ktVendoInput(){
  clearTimeout(_ktVT);
  const q = ((document.getElementById('kt-vq')||{}).value||'').trim();
  const box = document.getElementById('kt-vres');
  if(!box) return;
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  _ktVT = setTimeout(()=>{
    const enc = encodeURIComponent('*'+q+'*');
    fetch(_SB+'/rest/v1/vendos?select=id,sheet_name,tg_name,owner_name,area&or=(sheet_name.ilike.'+enc+',tg_name.ilike.'+enc+',owner_name.ilike.'+enc+')&limit=12', {headers:_VS_HDR})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(rows=>{
        if(!Array.isArray(rows) || !rows.length){ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#6b7280;">No vendo found.</div>'; box.style.display='block'; return; }
        box.innerHTML = rows.map(v=>{
          const nm = v.sheet_name || v.tg_name || v.owner_name || ('#'+v.id);
          return '<div onclick=\'ktAddVendo('+klArg(v.id,nm,v.area||'')+')\' '
            + 'style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;" '
            + 'onmouseover="this.style.background=\'#f5f3ff\'" onmouseout="this.style.background=\'#fff\'">'
            + '<b style="color:#311A8E;">'+klEsc(nm)+'</b>'
            + (v.area?' · <span style="color:#025AC6;font-weight:700;">'+klEsc(v.area)+'</span>':'')
            + '</div>';
        }).join('');
        box.style.display='block';
      })
      .catch(e=>{ box.innerHTML='<div style="padding:10px 12px;font-size:12px;color:#DF1A35;font-weight:700;">Search failed \u2014 '+(e&&e.message||'error')+'</div>'; box.style.display='block'; });
  }, 300);
}

function ktAddVendo(id, name, area){
  const box = document.getElementById('kt-vres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const vq = document.getElementById('kt-vq'); if(vq) vq.value='';
  if(_ktVendos.some(v=>v.id===id)){ alert('This vendo is already added: '+name); return; }
  _ktVendos.push({row:++_ktSeq, id:id, name:name, area:area||null});
  ktRenderVendos();
}

function ktRemoveVendo(row){ _ktVendos = _ktVendos.filter(v=>v.row!==row); ktRenderVendos(); ktRenderPending(); }

function ktRenderVendos(){
  const el = document.getElementById('kt-vlist');
  if(!el) return;
  if(!_ktVendos.length){
    el.innerHTML = '<div style="padding:12px;text-align:center;color:#9ca3af;font-size:12px;border:1.5px dashed #e5e7eb;border-radius:8px;">No vendo yet. Search above to add.</div>';
    ktCompile(); return;
  }
  el.innerHTML = _ktVendos.map(v=>
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border:1.5px solid #311A8E;border-radius:8px;padding:8px 11px;margin-bottom:6px;background:#faf9ff;">'
    + '<div style="font-size:12px;font-weight:800;color:#311A8E;">'+klEsc(v.name)
    +   (v.area?' <span style="font-size:10px;color:#025AC6;font-weight:700;">· '+klEsc(v.area)+'</span>':'<span style="font-size:10px;color:#DF1A35;font-weight:700;"> · no area</span>')
    + '</div>'
    + '<button onclick="ktRemoveVendo('+v.row+')" style="background:#fff;border:1.5px solid #fca5a5;color:#DF1A35;width:24px;height:24px;border-radius:6px;font-size:12px;cursor:pointer;font-family:inherit;flex-shrink:0;">✕</button>'
    + '</div>'
  ).join('');
  ktCompile();
}

function ktCompile(){
  // label both confirm buttons with what is actually staged
  const n = _ktVendos.length;
  ['kt-add-btn','kt-add-btn-top'].forEach(id=>{
    const b = document.getElementById(id); if(!b) return;
    b.textContent = n ? ('✓ Log '+n+' key'+(n===1?'':'s')+' for Transfer') : '✓ Log Keys for Transfer';
    b.style.background = n ? '#311A8E' : '#9ca3af';
  });
  const pv = document.getElementById('kt-preview');
  if(!pv) return;
  if(!_ktVendos.length){ pv.style.display='none'; return; }
  const holder = ((document.getElementById('kt-holder')||{}).value||'').trim();
  const byArea = {};
  _ktVendos.forEach(v=>{ const a=v.area||'(no area)'; (byArea[a]=byArea[a]||[]).push(v.name); });
  const lines = Object.keys(byArea).sort().map(a=>'📍 '+a+': '+byArea[a].join(', '));
  pv.style.display='block';
  pv.textContent = '📝 Compiled ('+_ktVendos.length+' key'+(_ktVendos.length===1?'':'s')+')'
    + (holder?'\n👤 Held by: '+holder:'\n⚠️ Who is holding them?')
    + '\n'+lines.join('\n');
}

function ktAdd(){
  if(_ktBusy) return;                       // guard: double-click duplicated every row before
  const holder = ((document.getElementById('kt-holder')||{}).value||'').trim();
  if(!holder){ alert('Who is holding the key? Enter staff custodian'); return; }
  if(!_ktVendos.length){ alert('Search and pick a vendo first'); return; }
  let notes = ((document.getElementById('kt-notes')||{}).value||'').trim() || null;
  // tie this transfer back to the free-text lineman log it resolves
  if(_ktForLog) notes = (notes ? notes+' · ' : '') + 'log#'+_ktForLog;
  const rows = _ktVendos.map(v=>({
    vendo_id:v.id, vendo_name:v.name, area:v.area,
    held_by:holder, added_to_pungpung:false, notes:notes,
    key_kind:v.coin_variant?'coin':null, coin_variant:v.coin_variant||null,
    destination:({pungpung:'pungpung', board:'board_box', duplicate:'duplicate_box'})[v.coin_variant] || null
  }));
  const btns = ['kt-add-btn','kt-add-btn-top'].map(i=>document.getElementById(i)).filter(Boolean);
  _ktBusy = true;
  btns.forEach(b=>{ b.disabled = true; b.style.opacity = '.6'; });
  ktRememberCustodian(holder)
    .then(()=>fetch(_SB+'/rest/v1/key_transfers', {method:'POST', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(rows)}))
    .then(r=>{
      if(!r.ok){ return r.text().then(t=>{throw new Error(t);}); }
      _ktVendos = [];
      const nt=document.getElementById('kt-notes'); if(nt) nt.value='';
      ktClearForLog();
      ktRenderVendos();
      if(typeof toast==='function') toast('✓ '+rows.length+' key(s) logged for transfer');
      ktLoad();
    })
    .catch(e=>{
      let m = String(e.message||e);
      if(/key_transfers_one_open_per_vendo/.test(m)) m = 'That vendo already has an open transfer for this custodian.';
      alert('Save failed: '+m);
    })
    .finally(()=>{ _ktBusy=false; btns.forEach(b=>{ b.disabled=false; b.style.opacity='1'; }); });
}

/* The 3 key kinds are segregated into 3 different boxes. destination says
   which box a key belongs in; added_to_pungpung says it is already in it. */
const KT_BOX = {
  pungpung:      {label:'Pungpung',      short:'PUNGPUNG',  icon:'🔗', color:'#311A8E', verb:'Added to the Pungpung'},
  board_box:     {label:'Board Box',     short:'BOARD',     icon:'📦', color:'#028867', verb:'Put in the Board Box'},
  duplicate_box: {label:'Duplicate Box', short:'DUPLICATE', icon:'📦', color:'#C01176', verb:'Put in the Duplicate Box'}
};
function ktBox(r){
  return KT_BOX[r && r.destination] ||
    {label:'Kind not set', short:'NOT SET', icon:'❓', color:'#92400e', verb:'Mark as placed'};
}

function ktClearFilters(){
  const a=document.getElementById('kt-area'); if(a) a.value='';
  const b=document.getElementById('kt-box');  if(b) b.value='';
  const q=document.getElementById('kt-q');    if(q) q.value='';
  ktRender();
}

function ktRender(){
  const list = document.getElementById('kt-list');
  const lbl  = document.getElementById('kt-lbl');
  if(!list) return;
  const filt = (document.getElementById('kt-filter')||{}).value || 'pending';
  const q = ((document.getElementById('kt-q')||{}).value||'').toLowerCase().trim();
  let rows = _ktRows.slice();
  if(filt==='pending')   rows = rows.filter(r=>!r.added_to_pungpung);
  else if(filt==='done') rows = rows.filter(r=>r.added_to_pungpung);

  // ── area dropdown: built from the rows in scope, so it only ever offers
  //    areas that actually have something in them, with live pending counts.
  const areaSel = document.getElementById('kt-area');
  const areaPick = areaSel ? (areaSel.value||'') : '';
  if(areaSel){
    const counts = {};
    rows.forEach(r=>{ const a = r.area || '(no area)';
      if(!counts[a]) counts[a] = {n:0, pend:0};
      counts[a].n++; if(!r.added_to_pungpung) counts[a].pend++; });
    const names = Object.keys(counts).sort();
    const opts = ['<option value="">📍 All areas ('+rows.length+')</option>'].concat(
      names.map(a=>'<option value="'+klEsc(a)+'"'+(a===areaPick?' selected':'')+'>'+klEsc(a)
        +' · '+counts[a].n+(counts[a].pend?' ('+counts[a].pend+' pending)':'')+'</option>'));
    // keep a vanished area selectable so the view doesn't silently reset
    if(areaPick && names.indexOf(areaPick)<0)
      opts.push('<option value="'+klEsc(areaPick)+'" selected>'+klEsc(areaPick)+' · 0</option>');
    const joined = opts.join('');
    if(areaSel.innerHTML !== joined) areaSel.innerHTML = joined;
  }
  if(areaPick) rows = rows.filter(r=>(r.area||'(no area)')===areaPick);

  // ── box filter: work one box at a time (board keys, duplicates, pungpung)
  const boxSel = document.getElementById('kt-box');
  const boxPick = boxSel ? (boxSel.value||'') : '';
  if(boxPick) rows = rows.filter(r=>(r.destination||'')===(boxPick==='unset'?'':boxPick));

  if(q) rows = rows.filter(r=>((r.vendo_name||'')+' '+(r.held_by||'')+' '+(r.area||'')+' '+(r.notes||'')+' '+(r.transferred_by||'')+' '+(r.transferred_to||'')).toLowerCase().includes(q));

  const pend = _ktRows.filter(r=>!r.added_to_pungpung).length;
  if(lbl) lbl.textContent = rows.length+' key(s) shown'+(areaPick?' in '+areaPick:'')+' · '+pend+' not yet in a pungpung';
  if(!rows.length){
    const why = (areaPick||q)
      ? 'Nothing matches'+(areaPick?' in '+klEsc(areaPick):'')+(q?' for "'+klEsc(q)+'"':'')+'.'
        +'<div style="margin-top:8px;"><button onclick="ktClearFilters()" style="padding:6px 12px;background:#311A8E;color:#fff;border:none;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">Clear filters</button></div>'
      : 'No records.';
    list.innerHTML='<div style="padding:20px;text-align:center;color:#6b7280;font-size:13px;">'+why+'</div>';
    return;
  }

  // group by area
  const byArea = {};
  rows.forEach(r=>{ const a = r.area || '(no area)'; (byArea[a]=byArea[a]||[]).push(r); });

  list.innerHTML = Object.keys(byArea).sort().map(area=>{
    const items = byArea[area];
    const outN = items.filter(r=>!r.added_to_pungpung).length;
    return '<div style="font-size:12px;font-weight:800;color:#311A8E;margin:12px 0 7px;padding-bottom:4px;border-bottom:2px solid #e5e7eb;">📍 '+klEsc(area)
      + ' <span style="color:#6b7280;font-weight:600;">· '+items.length+' key(s)'+(outN?' · <span style="color:#DF1A35;">'+outN+' pending</span>':'')+'</span></div>'
      + items.map(r=>{
          const done = !!r.added_to_pungpung;
          const bd = done ? '#028867' : '#DF1A35';
          const bxb = ktBox(r);
          const badge = done
            ? '<span style="background:#028867;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">✅ SA '+klEsc(bxb.short)+'</span>'
            : '<span style="background:#DF1A35;color:#fff;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:800;">🔴 PENDING</span>';
          const bx = ktBox(r);
          const actions = done
            ? '<button onclick="event.stopPropagation();ktUndo('+r.id+')" style="padding:6px 10px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">↩ Undo</button>'
            : '<button onclick="event.stopPropagation();ktTransfer('+r.id+')" style="padding:6px 12px;background:'+bx.color+';color:#fff;border:none;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">'+bx.icon+' '+bx.verb+'</button>';
          const det = _ktDetails[r.vendo_id];
          const kindChip = '<span style="background:#EBF0FB;color:'+bxb.color+';padding:1px 7px;border-radius:6px;font-size:10px;font-weight:800;margin-left:6px;">'+bxb.icon+' '+klEsc(bxb.short)+'</span>';
          return '<div onclick="ktDetail('+JSON.stringify(r.vendo_id)+','+r.id+')" style="cursor:pointer;background:#fff;border:1.5px solid #e5e7eb;border-left:4px solid '+bd+';border-radius:9px;padding:10px 13px;margin-bottom:7px;">'
            + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">'
            +   '<div style="font-size:13px;font-weight:800;color:#311A8E;">🔑 '+klEsc(r.vendo_name)+kindChip+'</div>'+badge
            + '</div>'
            + '<div style="font-size:11px;color:#374151;margin-top:3px;">👤 Held by: <b>'+klEsc(r.held_by||'—')+'</b></div>'
            + (det && det.address?'<div style="font-size:11px;color:#6b7280;margin-top:2px;">📍 '+klEsc(det.address)+'</div>':'')
            + (r.notes?'<div style="font-size:11px;color:#C01176;margin-top:2px;">📝 '+klEsc(r.notes)+'</div>':'')
            + (done
                ? '<div style="font-size:11px;color:#028867;margin-top:2px;">🔗 Transferred by <b>'+klEsc(r.transferred_by||'—')+'</b>'
                  + (r.transferred_to?(' → into <b>'+klEsc(r.transferred_to)+'</b>&#39;s pungpung'):'')
                  + (r.transferred_at?(' · '+_fmt(r.transferred_at)):'')+'</div>'
                : '')
            + '<div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end;">'+actions
            +   '<button onclick="event.stopPropagation();ktDelete('+r.id+')" style="padding:6px 9px;background:#fff;color:#DF1A35;border:1.5px solid #fca5a5;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">🗑</button>'
            + '</div>'
            + '</div>';
        }).join('');
  }).join('');
}

function ktDetailClose(){ const m=document.getElementById('kt-detail-modal'); if(m) m.remove(); }

function ktDetail(vendoId, transferId){
  const r = _ktRows.find(x=>x.id===transferId) || {};
  const d = _ktDetails[vendoId] || {};
  const done = !!r.added_to_pungpung;
  const cv = r.coin_variant || '';
  const kindLabel = cv
    ? (cv.charAt(0).toUpperCase()+cv.slice(1))
      + (r.key_kind && r.key_kind!=='coin' ? ' ('+r.key_kind+')' : ' key')
    : 'Not recorded — tap to set';
  const kindColor = cv==='pungpung' ? '#311A8E'
                  : cv==='duplicate' ? '#C01176'
                  : cv==='board' ? '#028867'
                  : '#9ca3af';
  const realName = d.real_name || r.vendo_name || '—';
  const addr = d.address || '';
  const hasGps = d.lat!=null && d.lng!=null;
  const pick = (val,label,col)=>
    '<button onclick="ktSetKind('+r.id+','+JSON.stringify(val)+')" '
    + 'style="flex:1;padding:8px 4px;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;border:1.5px solid '
    + (cv===val?col+';background:'+col+';color:#fff;':'#e5e7eb;background:#fff;color:'+col+';')+'">'+label+'</button>';
  const kindPicker =
    '<div style="display:flex;gap:6px;margin-top:6px;">'
    + pick('pungpung','Pungpung','#311A8E')
    + pick('duplicate','Duplicate','#C01176')
    + pick('board','Board','#028867')
    + '</div>';
  const row = (icon,label,val,color)=>
    '<div style="display:flex;gap:10px;padding:9px 0;border-bottom:1px solid #f1f5f9;">'
    + '<div style="font-size:16px;flex-shrink:0;width:22px;text-align:center;">'+icon+'</div>'
    + '<div style="flex:1;min-width:0;">'
    +   '<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#9ca3af;">'+label+'</div>'
    +   '<div style="font-size:13px;font-weight:700;color:'+(color||'#1f2937')+';margin-top:1px;word-break:break-word;">'+val+'</div>'
    + '</div></div>';

  const html =
    '<div id="kt-detail-modal" onclick="if(event.target===this)ktDetailClose()" '
    + 'style="position:fixed;inset:0;background:rgba(17,24,39,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;">'
    + '<div style="background:#fff;border-radius:16px;max-width:420px;width:100%;max-height:88vh;overflow-y:auto;box-shadow:0 20px 50px rgba(0,0,0,.3);">'
    +   '<div style="padding:16px 18px;border-bottom:1.5px solid #f1f5f9;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">'
    +     '<div><div style="font-size:17px;font-weight:800;color:#311A8E;">🔑 '+klEsc(realName)+'</div>'
    +       '<div style="font-size:12px;color:#6b7280;margin-top:2px;">'+klEsc(d.area||r.area||'')+'</div></div>'
    +     '<button onclick="ktDetailClose()" style="background:#f3f4f6;border:none;width:30px;height:30px;border-radius:8px;font-size:16px;cursor:pointer;color:#6b7280;flex-shrink:0;">✕</button>'
    +   '</div>'
    +   '<div style="padding:6px 18px 14px;">'
    +     row('🗝️','Key borrowed',
             '<span style="color:'+kindColor+';">'+klEsc(kindLabel)+'</span>' + kindPicker, kindColor)
    +     row('📍','Address', addr?klEsc(addr):'<span style="color:#9ca3af;font-weight:600;">No address on file</span>')
    +     row('👤','Held by', '<b>'+klEsc(r.held_by||'—')+'</b>')
    +     row('🔗','Pungpung status',
             done
               ? '<span style="color:#028867;">✅ Sa pungpung na'+(r.transferred_to?(' — '+klEsc(r.transferred_to)):'')+'</span>'
               : '<span style="color:#DF1A35;">🔴 Pending — not yet transferred</span>')
    +     (r.notes?row('📝','Notes','<span style="color:#C01176;">'+klEsc(r.notes)+'</span>'):'')
    +     (hasGps
             ? '<a href="https://www.google.com/maps?q='+d.lat+','+d.lng+'" target="_blank" rel="noopener" '
               + 'style="display:block;text-align:center;margin-top:12px;padding:11px;background:#025AC6;color:#fff;border-radius:10px;font-size:13px;font-weight:800;text-decoration:none;">🗺️ Open in Maps</a>'
             : '<div style="text-align:center;margin-top:12px;padding:10px;background:#f9fafb;border:1px dashed #e5e7eb;border-radius:10px;font-size:11px;color:#9ca3af;font-weight:600;">No GPS pin for this vendo yet</div>')
    +   '</div>'
    + '</div></div>';

  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap.firstChild);
}

function ktSetKind(id, variant){
  const r = _ktRows.find(x=>x.id===id);
  fetch(_SB+'/rest/v1/key_transfers?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({coin_variant:variant, key_kind:'coin'})})
    .then(res=>{
      if(!res.ok){ return res.text().then(t=>{throw new Error(t);}); }
      if(r){ r.coin_variant=variant; r.key_kind='coin'; }
      if(typeof toast==='function') toast('✓ Key set: '+variant);
      ktDetailClose();
      ktDetail(r?r.vendo_id:null, id);   // reopen with updated selection
      ktRender();                         // refresh card chip
    })
    .catch(e=>alert('Could not set key kind: '+String(e.message||e)));
}

function ktTransfer(id){
  const rec = _ktRows.find(r=>r.id===id) || {};
  const old = document.getElementById('kt-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'kt-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;font-family:inherit;">'
    + '<div style="background:linear-gradient(135deg,#311A8E,#025AC6);padding:20px 22px;color:#fff;">'
    +   '<div style="font-size:19px;font-weight:800;">'+ktBox(rec).icon+' '+klEsc(ktBox(rec).verb)+'</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:3px;">'+klEsc(rec.vendo_name||'')+(rec.area?(' · '+klEsc(rec.area)):'')+'</div>'
    + '</div>'
    + '<div style="padding:20px 22px;">'
    +   '<div style="background:#f5f3ff;border:1.5px solid #c4b5fd;border-radius:9px;padding:9px 12px;margin-bottom:14px;font-size:12px;color:#311A8E;">'
    +     '👤 Currently held by: <b>'+klEsc(rec.held_by||'—')+'</b></div>'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">Who did the transfer?</label>'
    +   '<input id="kt-m-by" list="kt-holder-list" placeholder="e.g. Joi" value="'+klEsc(rec.held_by||'')+'" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:12px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">'
    +     (rec.destination==='pungpung'||!rec.destination ? 'Into whose pungpung? (optional)' : 'Into whose keeping? (optional)')+'</label>'
    +   '<input id="kt-m-to" list="kc-by-list" placeholder="collector name" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:12px;outline:none;">'
    +   '<label style="font-size:12px;font-weight:700;color:#374151;display:block;margin-bottom:5px;">🔒 Password</label>'
    +   '<input id="kt-m-pw" type="password" inputmode="numeric" placeholder="Enter password to confirm" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" onkeydown="if(event.key===\'Enter\')ktConfirm('+id+')">'
    +   '<div id="kt-m-err" style="color:#DF1A35;font-size:12px;font-weight:700;margin-top:8px;display:none;">❌ Wrong password.</div>'
    +   '<div style="display:flex;gap:8px;margin-top:20px;">'
    +     '<button onclick="ktCloseModal()" style="flex:1;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>'
    +     '<button onclick="ktConfirm('+id+')" style="flex:2;padding:11px;background:#311A8E;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Confirm Transfer</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) ktCloseModal(); });
  document.body.appendChild(ov);
  setTimeout(()=>{ const p=document.getElementById('kt-m-by'); if(p) p.focus(); }, 60);
}

function ktCloseModal(){ const ov=document.getElementById('kt-modal'); if(ov) ov.remove(); }

function ktConfirm(id){
  const pw = (document.getElementById('kt-m-pw')||{}).value || '';
  const err = document.getElementById('kt-m-err');
  if(pw !== KL_RETURN_PW){ if(err) err.style.display='block'; const p=document.getElementById('kt-m-pw'); if(p){p.value='';p.focus();} return; }
  const by = ((document.getElementById('kt-m-by')||{}).value||'').trim();
  const to = ((document.getElementById('kt-m-to')||{}).value||'').trim();
  const body = { added_to_pungpung:true, transferred_at:new Date().toISOString(), transferred_by:by||null, transferred_to:to||null };
  ktRememberCustodian(by)
    .then(()=>fetch(_SB+'/rest/v1/key_transfers?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify(body)}))
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} ktCloseModal(); ktLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function ktUndo(id){
  if(!confirm('Mark as NOT yet added to the pungpung again?')) return;
  fetch(_SB+'/rest/v1/key_transfers?id=eq.'+id, {method:'PATCH', headers:Object.assign({'Prefer':'return=minimal'},_HDR), body:JSON.stringify({added_to_pungpung:false, transferred_at:null, transferred_by:null, transferred_to:null})})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} ktLoad(); })
    .catch(e=>alert('Update failed: '+e.message));
}

function ktDelete(id){
  const r = _ktRows.find(x=>x.id===id);
  if(r && r.added_to_pungpung){
    alert('🔒 This record cannot be deleted.\n\n'
      + r.vendo_name+' — already added to the pungpung'+(r.transferred_by?(' (transferred by '+r.transferred_by+')'):'')+'.\n\n'
      + 'Deleting would lose the transfer history. Undo it first if you are sure.');
    return;
  }
  if(!confirm('Delete this transfer record permanently?')) return;
  fetch(_SB+'/rest/v1/key_transfers?id=eq.'+id, {method:'DELETE', headers:_HDR})
    .then(r=>{ if(!r.ok){return r.text().then(t=>{throw new Error(t);});} ktLoad(); })
    .catch(e=>alert('Delete failed: '+e.message));
}

/* ══ Pretty result modals for installs (replaces raw alert JSON) ══ */
function viModal(opts){
  const old = document.getElementById('vi-result-modal'); if(old) old.remove();
  const ok    = !!opts.ok;
  const tint  = ok ? '#028867' : '#DF1A35';
  const icon  = ok ? '✅' : '⚠️';
  const ov = document.createElement('div');
  ov.id = 'vi-result-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:430px;width:100%;max-height:88vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.35);">'
    + '<div style="background:linear-gradient(135deg,'+tint+',#311A8E);padding:18px 22px;color:#fff;display:flex;justify-content:space-between;align-items:center;">'
    +   '<div style="font-size:18px;font-weight:800;">'+icon+' '+klEsc(opts.title||'')+'</div>'
    +   '<button onclick="viCloseModal()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>'
    + '</div>'
    + '<div style="padding:18px 22px;">'
    +   (opts.lead ? '<div style="font-size:13px;color:#374151;margin-bottom:14px;line-height:1.5;">'+opts.lead+'</div>' : '')
    +   (opts.rows && opts.rows.length
        ? '<div style="border:1.5px solid #e5e7eb;border-radius:10px;overflow:hidden;margin-bottom:14px;">'
          + opts.rows.map((r,i)=>
              '<div style="display:flex;gap:10px;padding:9px 12px;'+(i?'border-top:1px solid #f1f5f9;':'')+'background:'+(i%2?'#fafbfc':'#fff')+';">'
              + '<div style="width:104px;font-size:11px;color:#6b7280;font-weight:700;flex-shrink:0;">'+r[0]+'</div>'
              + '<div style="font-size:12px;color:#111827;font-weight:700;flex:1;word-break:break-word;">'+r[1]+'</div></div>'
            ).join('')
          + '</div>'
        : '')
    +   (opts.note ? '<div style="background:'+(ok?'#f0fdf9':'#fef2f2')+';border:1.5px solid '+tint+';border-radius:10px;padding:10px 12px;font-size:12px;color:'+(ok?'#065f46':'#991b1b')+';font-weight:600;line-height:1.5;margin-bottom:6px;">'+opts.note+'</div>' : '')
    +   '<button onclick="viCloseModal()" style="width:100%;margin-top:12px;padding:11px;background:'+tint+';color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">'+(opts.btn||'OK')+'</button>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) viCloseModal(); });
  document.body.appendChild(ov);
}

function viCloseModal(){ const ov=document.getElementById('vi-result-modal'); if(ov) ov.remove(); }

/* problems found before saving — shown per field, with a fix button for VLAN */
function viProblems(errors){
  const FIELD = { name:'📛 Vendo name', area:'📍 Area', tg:'📶 TG name', vlan:'🔌 VLAN' };
  let suggest = null, blockerId = null, blockerUnnamed = false;
  errors.forEach(e=>{
    if(e.field==='vlan' && e.suggest) suggest = e.suggest;
    if(e.vendo_id){ blockerId = e.vendo_id; blockerUnnamed = !!e.blocker_unnamed; }
  });
  const old = document.getElementById('vi-result-modal'); if(old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'vi-result-modal';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit;';
  ov.innerHTML =
    '<div style="background:#fff;border-radius:18px;max-width:430px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden;">'
    + '<div style="background:linear-gradient(135deg,#DF1A35,#311A8E);padding:18px 22px;color:#fff;display:flex;justify-content:space-between;align-items:center;">'
    +   '<div><div style="font-size:18px;font-weight:800;">⚠️ Cannot create this vendo</div>'
    +   '<div style="font-size:12px;opacity:.9;margin-top:2px;">Nothing was saved — fix these first</div></div>'
    +   '<button onclick="viCloseModal()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;flex-shrink:0;">✕</button>'
    + '</div>'
    + '<div style="padding:18px 22px;">'
    +   errors.map(e=>
          '<div style="border:1.5px solid #fca5a5;background:#fef2f2;border-radius:10px;padding:11px 13px;margin-bottom:9px;">'
          + '<div style="font-size:11px;font-weight:800;color:#991b1b;margin-bottom:3px;">'+(FIELD[e.field]||e.field)+'</div>'
          + '<div style="font-size:12px;color:#374151;font-weight:600;line-height:1.5;">'+klEsc(e.msg)+'</div>'
          + '</div>'
        ).join('')
    +   (blockerUnnamed && blockerId
        ? '<div style="background:#fffbeb;border:1.5px solid #FFB725;border-radius:10px;padding:11px 13px;margin-top:4px;">'
          + '<div style="font-size:12px;color:#92400e;font-weight:700;margin-bottom:5px;">⚠️ The vendo holding this VLAN has no name (#'+blockerId+').</div>'
          + '<div style="font-size:11px;color:#78350f;font-weight:600;line-height:1.5;">This is often the <b>same vendo</b> you\u2019re adding — already in the system but never named. '
          + 'Check it in the <b>Vendos</b> tab first. If it is the same one, rename that record instead of creating a new vendo.</div>'
          + '</div>'
        : '')
    +   (suggest
        ? '<div style="background:#f0f7ff;border:1.5px solid #025AC6;border-radius:10px;padding:11px 13px;margin-top:8px;">'
          + '<div style="font-size:12px;color:#1e3a8a;font-weight:700;margin-bottom:8px;">💡 Next free VLAN in this area: <b style="font-size:15px;">'+suggest+'</b></div>'
          + '<button onclick="viUseVlan('+suggest+')" style="width:100%;padding:9px;background:#025AC6;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;">✓ Use VLAN '+suggest+'</button>'
          + '<div style="font-size:10px;color:#6b7280;margin-top:6px;font-weight:600;">Only if this really is a different vendo.</div>'
          + '</div>'
        : '')
    +   '<button onclick="viCloseModal()" style="width:100%;margin-top:12px;padding:11px;background:#fff;color:#6b7280;border:1.5px solid #e5e7eb;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Close</button>'
    + '</div>'
    + '</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) viCloseModal(); });
  document.body.appendChild(ov);
}

function viUseVlan(v){
  const el = document.getElementById('vi-vlan');
  if(el){ el.value = v; el.style.borderColor = '#028867'; setTimeout(()=>{ el.style.borderColor='#e5e7eb'; }, 1500); }
  viCloseModal();
  viCompile();
}

/* ══ INSTALL: GPS parser + photo upload ══ */
let _viGps = null, _viPhotoFile = null;

/* Accepts:
     8.59408, 123.35089
     8.59408,123.35089
     Lat 8.59408 Long 123.35089
     8°35'38.7"N 123°21'03.2"E     (Conota / Maps DMS)
     8.59408N, 123.35089E
   Rejects anything outside Zamboanga del Norte's plausible box. */
function viGpsParseStr(raw){
  if(!raw) return null;
  if(window.SpawnGps){ const p = SpawnGps.parse(raw); return p ? {lat:p.lat, lng:p.lng} : null; }
  const s = String(raw).trim();
  if(!s) return null;

  // DMS first: 8°35'38.7"N 123°21'03.2"E
  const dms = s.match(/(\d+)\s*[°º]\s*(\d+)\s*['′]\s*([\d.]+)\s*["″]?\s*([NS])[,\s]+(\d+)\s*[°º]\s*(\d+)\s*['′]\s*([\d.]+)\s*["″]?\s*([EW])/i);
  if(dms){
    let la = (+dms[1]) + (+dms[2])/60 + (+dms[3])/3600;
    let ln = (+dms[5]) + (+dms[6])/60 + (+dms[7])/3600;
    if(dms[4].toUpperCase()==='S') la = -la;
    if(dms[8].toUpperCase()==='W') ln = -ln;
    return {lat:+la.toFixed(6), lng:+ln.toFixed(6)};
  }

  // decimal pair, tolerating labels and N/E suffixes
  const nums = s.replace(/[NnEe](?![\d.])/g,' ').match(/-?\d+\.\d+|-?\d+/g);
  if(!nums || nums.length < 2) return null;
  const lat = parseFloat(nums[0]), lng = parseFloat(nums[1]);
  if(isNaN(lat) || isNaN(lng)) return null;
  return {lat:+lat.toFixed(6), lng:+lng.toFixed(6)};
}

/* plausible box for Zamboanga del Norte — catches swapped lat/lng and typos */
function viGpsSane(g){
  if(!g) return {ok:false, why:'Could not read coordinates'};
  const inBox = (la,ln) => la > 7.5 && la < 9.5 && ln > 122.5 && ln < 124.0;
  if(inBox(g.lat, g.lng)) return {ok:true};
  // check the reverse before complaining about range — a swapped paste is the common case
  if(inBox(g.lng, g.lat)) return {ok:false, why:'Looks reversed — lat and lng are swapped', swapped:true};
  if(Math.abs(g.lat)>90 || Math.abs(g.lng)>180) return {ok:false, why:'Out of range for a coordinate'};
  return {ok:false, why:'Outside Zamboanga del Norte'};
}

function viGpsParse(){
  const raw = ((document.getElementById('vi-gps')||{}).value||'');
  const el = document.getElementById('vi-gps-state');
  if(!el) return;
  if(!raw.trim()){
    _viGps = null;
    el.style.color = '#9ca3af';
    el.textContent = 'Paste coordinates — only real camera/Maps values, never estimated.';
    viCompile(); return;
  }
  const g = viGpsParseStr(raw);
  const s = viGpsSane(g);
  if(!s.ok){
    _viGps = null;
    el.style.color = '#DF1A35';
    el.innerHTML = '❌ '+klEsc(s.why)
      + (s.swapped ? ' · <button type="button" onclick="viGpsSwap()" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">Swap them</button>' : '');
    viCompile(); return;
  }
  _viGps = g;
  el.style.color = '#028867';
  el.innerHTML = '✅ ' + g.lat + ', ' + g.lng
    + ' · <a href="https://www.google.com/maps?q='+g.lat+','+g.lng+'" target="_blank" rel="noopener" style="color:#025AC6;font-weight:800;">view on map ↗</a>';
  viCompile();
  viGpsArea(g);
}

/* 2026-11-26: Area + Harvest Group from the GPS — the nearest existing vendos (within 4 km)
   vote, closest counting most. Fills Area / Group only when they are still empty or were
   filled by an earlier GPS; a choice the user made is never overwritten, only flagged. */
let _viGpsAuto = null;
async function viGpsArea(g){
  if(!window.SpawnGps) return;
  const hint = document.getElementById('vi-group-hint');
  let n;
  try{ n = await SpawnGps.near(g.lat, g.lng); }catch(e){ return; }
  if(!_viGps || _viGps.lat !== g.lat || _viGps.lng !== g.lng) return;   // GPS changed meanwhile
  const asel = document.getElementById('vi-area'), gsel = document.getElementById('vi-group');
  if(!asel || !gsel) return;
  if(!n.count){
    if(hint){ hint.style.color='#b45309'; hint.innerHTML='⚠ No vendo within 4 km of this GPS'+(n.nearest?' (nearest '+klEsc(n.nearest.name)+', '+SpawnGps.fmtDist(n.nearestKm)+')':'')+' — pick the area yourself and double-check the GPS.'; }
    return;
  }
  const curA = asel.value, curG = gsel.value;
  const autoA = !curA || (_viGpsAuto && curA === _viGpsAuto.area);
  const autoG = !curG || (_viGpsAuto && String(curG) === String(_viGpsAuto.group||''));
  const areaOk = n.area && Array.from(asel.options).some(o => o.value === n.area);
  let did = [];
  if(autoA && areaOk && n.areaShare >= 0.5){ asel.value = n.area; viAreaChanged(); did.push('Area'); }
  const grp = n.group && n.groupShare >= 0.5 ? n.group : null;
  if(autoG && grp && gsel.querySelector('option[value="'+grp.id+'"]')){ gsel.value = String(grp.id); did.push('Group'); }
  _viGpsAuto = {area: did.includes('Area') ? n.area : (_viGpsAuto&&_viGpsAuto.area), group: did.includes('Group') ? grp.id : (_viGpsAuto&&_viGpsAuto.group)};
  if(hint){
    const why = n.areaVotes+' of '+n.count+' nearest vendos are <b>'+klEsc(n.area)+'</b>'
      + (grp ? ', group <b>'+klEsc((grp.group_id?grp.group_id+' · ':'')+(grp.group_label||''))+'</b>' : '')
      + ' · nearest '+SpawnGps.fmtDist(n.nearestKm);
    const clash = asel.value && SpawnGps.family(asel.value) !== SpawnGps.family(n.area) && n.areaShare >= 0.6;
    if(clash){ hint.style.color='#b91c1c'; hint.innerHTML='⚠ Area is '+klEsc(asel.value)+' but the GPS is among other vendos: '+why+'. Check the area or the GPS.'; }
    else { hint.style.color='#027e60'; hint.innerHTML='📍 '+(did.length ? did.join(' + ')+' picked from the GPS — ' : 'GPS check: ')+why+'. Change it if wrong.'; }
  }
  viCompile();
}

function viGpsSwap(){
  const el = document.getElementById('vi-gps');
  const g = viGpsParseStr(el ? el.value : '');
  if(g && el){ el.value = g.lng + ', ' + g.lat; viGpsParse(); }
}

function viGpsClear(){
  const el = document.getElementById('vi-gps'); if(el) el.value='';
  _viGps = null;
  viGpsParse();
}

/* 2026-12-14: GPS from this device (browser geolocation) — same as "Use my location" in the Keys app.
   Shown only while hq_install_form_v2 is on. The paste box stays the main way; this just fills it. */
function viGpsLocate(){
  const el = document.getElementById('vi-gps'), st = document.getElementById('vi-gps-state');
  const fail = why => { if(st){ st.style.color='#DF1A35'; st.textContent='❌ Location not available: '+why+' — paste the coordinates instead.'; } };
  if(!navigator.geolocation){ fail('this browser has no GPS'); return; }
  if(st){ st.style.color='#025AC6'; st.textContent='⏳ Asking this device for its position…'; }
  navigator.geolocation.getCurrentPosition(
    pos=>{
      if(!el) return;
      el.value = pos.coords.latitude.toFixed(6)+', '+pos.coords.longitude.toFixed(6);
      viGpsParse();
      if(st && _viGps && pos.coords.accuracy > 200) st.innerHTML += ' <span style="color:#b45309;">(±'+Math.round(pos.coords.accuracy)+' m — a PC guesses from its internet connection; check the pin)</span>';
    },
    err=>{ fail(err && err.message ? err.message : 'denied'); },
    {enableHighAccuracy:true, timeout:15000, maximumAge:0});
}

/* 2026-12-14: the same install form inside Vendos → 🆕 New installs (switch hq_install_form_v2).
   viFormInto(host) moves #vi-form-card into the panel and turns on relaxed mode (name + area only);
   viFormHome() puts it back where dashboard.html has it and resets the form. One form, one save path. */
let _viHome = null;
function viFormInto(host, again){   // again = re-attach after a panel re-render: no reload, no focus steal
  const card = document.getElementById('vi-form-card'); if(!card || !host) return false;
  if(!_viHome) _viHome = { parent: card.parentNode, next: card.nextSibling };
  if(card.parentNode !== host) host.appendChild(card);
  window.__viRelaxed = true;
  const h = document.getElementById('vi-relaxed-hint'); if(h) h.style.display = 'block';
  if(again) return true;
  viLoad();
  const n = document.getElementById('vi-vq'); if(n) n.focus();
  return true;
}
function viFormHome(keep){   // keep = park it for a moment (panel re-render) without clearing what was typed
  const card = document.getElementById('vi-form-card');
  const was = !!window.__viRelaxed;
  if(!keep){ window.__viRelaxed = false; const h = document.getElementById('vi-relaxed-hint'); if(h) h.style.display = 'none'; }
  if(!card || !_viHome || card.parentNode === _viHome.parent) return was;
  if(_viHome.next && _viHome.next.parentNode === _viHome.parent) _viHome.parent.insertBefore(card, _viHome.next); else _viHome.parent.appendChild(card);
  if(!keep){ try{ viResetForm(); }catch(_){} }
  return was;
}
window.viFormInto = viFormInto; window.viFormHome = viFormHome;

function viPhotoView(){
  const pv = document.getElementById('vi-photo-prev'); if(!pv || !pv.src) return;
  const ov = document.createElement('div');
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.9);z-index:99999;display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
  ov.innerHTML='<img src="'+pv.src+'" style="max-width:96vw;max-height:96vh;object-fit:contain;border-radius:6px;">'
    +'<div style="position:absolute;top:12px;right:16px;color:#fff;font-size:28px;font-weight:800;">✕</div>';
  ov.onclick=()=>ov.remove();
  document.body.appendChild(ov);
}
async function viPhotoPick(input){
  const f = input.files && input.files[0];
  const st = document.getElementById('vi-photo-state');
  const pv = document.getElementById('vi-photo-prev');
  if(!f){ _viPhotoFile=null; if(pv) pv.style.display='none'; if(st){st.style.color='#9ca3af';st.textContent='Optional — uploaded after the vendo is created.';} viCompile(); return; }
  if(!/^image\//.test(f.type)){ _viPhotoFile=null; if(st){st.style.color='#DF1A35';st.textContent='❌ Not an image file';} return; }
  if(f.size > 10*1024*1024){ _viPhotoFile=null; if(st){st.style.color='#DF1A35';st.textContent='❌ Too big (max 10MB)';} return; }
  _viPhotoFile = f;
  if(pv){ pv.src = URL.createObjectURL(f); pv.style.display='block'; }
  const size = Math.round(f.size/1024)+' KB';
  if(st){ st.style.color='#6b7280'; st.textContent='📷 '+f.name+' · '+size+' · reading GPS…'; }

  // 2026-11-26: shared reader first (EXIF → stamp OCR, two reads must agree); old path below stays as fallback
  if(window.SpawnGps){
    let o = null;
    try{ o = await SpawnGps.read(f, {onStatus: t => { if(_viPhotoFile===f && st){ st.style.color='#6b7280'; st.innerHTML='✅ '+klEsc(f.name)+' · '+size+'<br>🔎 '+klEsc(t); } }}); }
    catch(e){ o = {error:String(e&&e.message||e)}; }
    if(_viPhotoFile !== f || !st) return;   // user picked another photo meanwhile
    const box = document.getElementById('vi-gps');
    if(o && o.gps){
      const sane = SpawnGps.sane(o.gps);
      const src = o.how==='exif' ? 'camera GPS data (exact)' : (o.agree>=2 ? 'the stamp — '+o.agree+' reads agree' : 'the stamp — single read, compare with the picture');
      const extra = (o.place ? '<br>🏷 Stamp says: '+klEsc(o.place.line) : '')
        + (o.disagree && o.disagree.length ? '<br><span style="color:#b45309;">⚠ another read gave '+o.disagree.map(d=>d.lat+', '+d.lng).join(' / ')+' — check the digits</span>' : '');
      if(sane.ok && box && !box.value.trim()){
        box.value = o.gps.lat+', '+o.gps.lng; viGpsParse();
        st.style.color = (o.how==='exif'||o.agree>=2) ? '#028867' : '#b45309';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 <b>GPS from '+src+'</b> — filled in above.'+extra;
      } else if(sane.ok){
        st.style.color='#025AC6';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 Photo says '+o.gps.lat+', '+o.gps.lng+' ('+src+') · '
          + '<button type="button" onclick="viUsePhotoGps('+o.gps.lat+','+o.gps.lng+')" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">use it</button>'+extra;
      } else {
        st.style.color='#C01176';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>⚠️ Read as '+o.gps.lat+', '+o.gps.lng+' — '+klEsc(sane.why)+'. Not filled in; type it from the picture.';
      }
    } else {
      st.style.color='#6b7280';
      st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br><span style="color:#9ca3af;">📍 No readable GPS in the photo'+(o&&o.error?' ('+klEsc(o.error)+')':'')+' — type or paste the coordinates above.</span>';
    }
    viCompile();
    return;
  }

  // try to lift GPS straight out of the photo's EXIF
  const g = await viExifGps(f);
  if(!st){ viCompile(); return; }
  if(g){
    const sane = viGpsSane(g);
    if(sane.ok){
      const box = document.getElementById('vi-gps');
      const already = box && box.value.trim();
      if(!already){
        if(box) box.value = g.lat+', '+g.lng;
        viGpsParse();
        st.style.color='#028867';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 <b>GPS read from photo</b> — filled in above.';
      } else {
        st.style.color='#025AC6';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 Photo has GPS ('+g.lat+', '+g.lng+') · '
          + '<button type="button" onclick="viUsePhotoGps('+g.lat+','+g.lng+')" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">use it</button>';
      }
    } else {
      st.style.color='#C01176';
      st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>⚠️ Photo GPS looks wrong ('+g.lat+', '+g.lng+') — ignored.';
    }
  } else {
    // no EXIF — read the stamp printed on the picture (Conota / GPS Map Camera)
    st.style.color='#6b7280';
    st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>🔎 No GPS data in the file — reading the stamp on the picture…';
    viCompile();
    let o = null;
    try{ o = await viOcrGps(f); }catch(e){ o = {error:String(e&&e.message||e)}; }
    if(_viPhotoFile !== f || !st) return;   // user picked another photo meanwhile
    if(o && o.gps){
      const sane = viGpsSane(o.gps);
      const box = document.getElementById('vi-gps');
      if(sane.ok && box && !box.value.trim()){
        box.value = o.gps.lat+', '+o.gps.lng; viGpsParse();
        st.style.color='#028867';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 <b>GPS read from the stamp</b> ('+o.gps.lat+', '+o.gps.lng+') — filled in above. Check it against the picture.';
      } else if(sane.ok){
        st.style.color='#025AC6';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>📍 Stamp says '+o.gps.lat+', '+o.gps.lng+' · '
          + '<button type="button" onclick="viUsePhotoGps('+o.gps.lat+','+o.gps.lng+')" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">use it</button>';
      } else {
        st.style.color='#C01176';
        st.innerHTML = '✅ '+klEsc(f.name)+' · '+size+'<br>⚠️ Stamp read as '+o.gps.lat+', '+o.gps.lng+' — '+klEsc(sane.why)+'. Not filled in; type it from the picture.';
      }
    } else {
      st.style.color='#6b7280';
      st.innerHTML = '✅ '+klEsc(f.name)+' · '+size
        + '<br><span style="color:#9ca3af;">📍 No readable GPS stamp'+(o&&o.error?' ('+klEsc(o.error)+')':'')+' — type or paste the coordinates above.</span>';
    }
  }
  viCompile();
}

/* ══ INSTALL: OCR the GPS stamp burned into the picture (2026-11-25) ══
   Conota / GPS Map Camera print "Lat 8.594080° Long 123.350890°" (or DMS) in a
   strip at the bottom (sometimes top). Tesseract.js is loaded on first use only
   (~3 MB, cached by the browser). We OCR the bottom strip, then the top one,
   upscaled and greyscaled, and only accept numbers that pass viGpsSane().        */
let _viOcrWorker = null;
async function viOcrWorker(){
  if(_viOcrWorker) return _viOcrWorker;
  if(!window.Tesseract){
    await new Promise((ok,bad)=>{ const sc=document.createElement('script'); sc.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'; sc.onload=ok; sc.onerror=()=>bad(new Error('OCR library did not load — check internet')); document.head.appendChild(sc); });
  }
  const w = await Tesseract.createWorker('eng', 1, Object.assign({ logger: ()=>{} }, window._viOcrOpts||{}));   // _viOcrOpts: test hook only
  await w.setParameters({ tessedit_char_whitelist: '0123456789.,:-°\'"NSEWLatLongitude ', preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' });
  _viOcrWorker = w;
  return w;
}
function viOcrStrip(img, fromTop, frac){
  // crop a strip and blow it up so the small stamp text is readable
  const W = img.naturalWidth, H = img.naturalHeight;
  const h = Math.round(H*(frac||0.35)), y = fromTop ? 0 : H - h;
  const scale = Math.min(3, Math.max(1, 2200 / W));
  const c = document.createElement('canvas'); c.width = Math.round(W*scale); c.height = Math.round(h*scale);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, y, W, h, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0,0,c.width,c.height), px = d.data;
  // grey, then stretch contrast so white stamp text on a dark band (or black on light) becomes crisp
  let lo=255, hi=0; const g = new Float32Array(px.length/4);
  for(let i=0,j=0;i<px.length;i+=4,j++){ const v = px[i]*0.3+px[i+1]*0.59+px[i+2]*0.11; g[j]=v; if(v<lo) lo=v; if(v>hi) hi=v; }
  const span = Math.max(1, hi-lo);
  for(let i=0,j=0;i<px.length;i+=4,j++){ const v = Math.round((g[j]-lo)*255/span); px[i]=px[i+1]=px[i+2]=v; }
  ctx.putImageData(d,0,0);
  return c;
}
function viOcrParseGps(text){
  if(!text) return null;
  let t = String(text).replace(/[|]/g,'1').replace(/[Oo](?=\d)/g,'0').replace(/\s+/g,' ');
  // labelled: Lat 8.594080 ... Long 123.350890 (any order)
  const la = t.match(/Lat[a-z]*\s*[:\-]?\s*(-?\d{1,2}[.,]\d{3,})/i);
  const lo = t.match(/Lon[a-z]*\s*[:\-]?\s*(-?\d{2,3}[.,]\d{3,})/i);
  if(la && lo) return {lat:+parseFloat(la[1].replace(',','.')).toFixed(6), lng:+parseFloat(lo[1].replace(',','.')).toFixed(6)};
  // DMS or plain decimal pair — reuse the paste parser after dropping the Lat/Long labels and a trailing date/time
  const dms = viGpsParseStr(t.replace(/\b(Lat|Lon)[a-z]*\.?\s*[:\-]?/gi,' ').replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b.*$/,'').replace(/\b\d{1,2}:\d{2}\b.*$/,''));
  if(dms && viGpsSane(dms).ok) return dms;
  // scan every decimal number for one that looks like a ZN latitude and one like a longitude
  const nums = (t.match(/-?\d{1,3}[.,]\d{3,}/g)||[]).map(x=>parseFloat(x.replace(',','.')));
  const lat = nums.find(n=>n>7.5&&n<9.5), lng = nums.find(n=>n>122.5&&n<124);
  if(lat!==undefined && lng!==undefined) return {lat:+lat.toFixed(6), lng:+lng.toFixed(6)};
  return null;
}
async function viOcrGps(file){
  const img = await new Promise((ok,bad)=>{ const i=new Image(); i.onload=()=>ok(i); i.onerror=()=>bad(new Error('image did not decode')); i.src=URL.createObjectURL(file); });
  const w = await viOcrWorker();
  let allText = '';
  for(const [fromTop, frac] of [[false,0.22],[false,0.4],[true,0.22],[true,0.4]]){
    const c = viOcrStrip(img, fromTop, frac);
    const r = await w.recognize(c);
    const text = (r && r.data && r.data.text) || '';
    allText += text + ' ';
    const gps = viOcrParseGps(text);
    if(gps) return {gps, text};
  }
  URL.revokeObjectURL(img.src);
  return {gps:null, text:allText.trim()};
}

function viUsePhotoGps(lat, lng){
  const box = document.getElementById('vi-gps');
  if(box){ box.value = lat+', '+lng; viGpsParse(); }
}

/* upload to harvest-photos/vendo-profiles/vendo_{id}.jpg (existing convention).
   The core fetch interceptor rewrites this into a spawn-gw-admin storage call. */
async function viUploadPhoto(vendoId){
  if(!_viPhotoFile || !vendoId) return null;
  const path = 'vendo-profiles/vendo_' + vendoId + '.jpg';
  const up = await fetch(_SB+'/storage/v1/object/harvest-photos/'+path, {
    method:'POST',
    headers:{ apikey:_KEY, Authorization:'Bearer '+_KEY,
              'Content-Type': _viPhotoFile.type||'image/jpeg', 'x-upsert':'true' },
    body:_viPhotoFile
  });
  const txt = await up.text();
  if(!up.ok) throw new Error('Photo upload failed: '+txt);
  // gateway replies { ok, status, body, public_url }
  try{ const j = JSON.parse(txt); if(j && j.public_url) return j.public_url; }catch(_){}
  return _SB+'/storage/v1/object/public/harvest-photos/'+path;
}

/* ══ INSTALL: server name — searchable, free-type allowed ══ */
let _viSrv = null, _viSrvVT = null, _viSrvList = null;

/* known servers = distinct server_name from mikrotik_status (the live source) */
async function viSrvLoadList(){
  if(_viSrvList) return _viSrvList;
  try{
    const r = await fetch(_SB+'/rest/v1/mikrotik_status?select=server_name&limit=2000', {headers:_HDR});
    const rows = await r.json();
    const set = new Set();
    (Array.isArray(rows)?rows:[]).forEach(x=>{ if(x.server_name) set.add(x.server_name); });
    // include anything already used on vendos, in case a server has no router rows
    const r2 = await fetch(_SB+'/rest/v1/vendos?select=server_name&server_name=not.is.null&limit=2000', {headers:_HDR});
    const rows2 = await r2.json();
    (Array.isArray(rows2)?rows2:[]).forEach(x=>{ if(x.server_name) set.add(x.server_name); });
    _viSrvList = Array.from(set).sort();
  }catch(e){ _viSrvList = []; }
  return _viSrvList;
}

async function viSrvInput(){
  clearTimeout(_viSrvVT);
  const q = ((document.getElementById('vi-srvq')||{}).value||'').trim();
  const box = document.getElementById('vi-srvres');
  _viSrv = q || null;
  viSrvState();
  if(!box) return;
  if(!q){ box.style.display='none'; box.innerHTML=''; return; }
  _viSrvVT = setTimeout(async ()=>{
    const list = await viSrvLoadList();
    const hits = list.filter(s=>s.toLowerCase().includes(q.toLowerCase()));
    const exact = list.some(s=>s.toLowerCase()===q.toLowerCase());
    let html = '';
    if(hits.length){
      html += hits.map(s=>
        '<div onclick=\'viPickSrv('+klArg(s)+')\' style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;font-weight:700;color:#311A8E;" '
        + 'onmouseover="this.style.background=\'#f0fdf9\'" onmouseout="this.style.background=\'#fff\'">🖥️ '+klEsc(s)+'</div>'
      ).join('');
    }
    if(!exact){
      html += '<div style="padding:9px 12px;font-size:11px;color:#028867;font-weight:700;background:#f0fdf9;">'
            + '✏️ New server — "'+klEsc(q)+'" will be saved as typed.</div>';
    }
    box.innerHTML = html;
    box.style.display = 'block';
  }, 250);
}

function viPickSrv(name){
  _viSrv = name;
  const el = document.getElementById('vi-srvq'); if(el) el.value = name;
  const box = document.getElementById('vi-srvres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  viSrvState();
}

function viSrvState(){
  const el = document.getElementById('vi-srv-state');
  if(!el) return;
  if(!_viSrv){
    el.style.color = '#9ca3af';
    el.textContent = 'Optional — which MikroTik server this vendo sits on.';
  } else {
    const known = _viSrvList && _viSrvList.some(s=>s.toLowerCase()===_viSrv.toLowerCase());
    el.style.color = known ? '#028867' : '#C01176';
    el.textContent = known ? ('✅ '+_viSrv) : ('✏️ New server: '+_viSrv);
  }
  viCompile();
}

/* ══ INSTALL: router search — links VLAN + server from MikroTik ══ */
let _viRt = null, _viRtVT = null;

function viRtInput(){
  clearTimeout(_viRtVT);
  const q = ((document.getElementById('vi-rtq')||{}).value||'').trim();
  const box = document.getElementById('vi-rtres');
  if(!box) return;
  if(q.length < 2){ box.style.display='none'; box.innerHTML=''; return; }
  const area = (document.getElementById('vi-area')||{}).value || null;
  _viRtVT = setTimeout(()=>{
    fetch(_SB+'/rest/v1/rpc/spawn_search_routers', {
      method:'POST', headers:_HDR,
      body: JSON.stringify({ p_q:q, p_area:area, p_limit:12 })
    })
    .then(r=>r.json())
    .then(rows=>{
      if(!Array.isArray(rows) || !rows.length){
        box.innerHTML = '<div style="padding:10px 12px;font-size:12px;color:#6b7280;">No router found. Check the MikroTik comment, or leave this blank.</div>';
        box.style.display='block'; return;
      }
      box.innerHTML = rows.map(r=>{
        const dot = r.online ? '🟢' : '🔴';
        const taken = !!r.claimed_by;
        const cmt = (r.comment||'').replace(/[\r\n]+/g,' · ').trim();
        return '<div onclick=\'viPickRouter('+klArg(r)+')\' '
          + 'style="padding:9px 12px;border-bottom:1px solid #f1f5f9;cursor:'+(taken?'not-allowed':'pointer')+';font-size:12px;'+(taken?'background:#fafafa;opacity:.75;':'')+'" '
          + 'onmouseover="this.style.background=\''+(taken?'#fafafa':'#f5f3ff')+'\'" onmouseout="this.style.background=\''+(taken?'#fafafa':'#fff')+'\'">'
          + '<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">'
          +   '<b style="color:#311A8E;">'+dot+' VLAN '+r.vlan+'</b>'
          +   (taken ? '<span style="font-size:9px;background:#DF1A35;color:#fff;padding:1px 6px;border-radius:5px;font-weight:800;">TAKEN</span>'
                     : '<span style="font-size:9px;background:#028867;color:#fff;padding:1px 6px;border-radius:5px;font-weight:800;">FREE</span>')
          + '</div>'
          + '<div style="font-size:11px;color:#374151;margin-top:2px;">'+klEsc(cmt||'(no comment)')+'</div>'
          + (taken ? '<div style="font-size:10px;color:#DF1A35;margin-top:2px;font-weight:700;">Already used by: '+klEsc(r.claimed_by)+'</div>' : '')
          + '</div>';
      }).join('');
      box.style.display='block';
    })
    .catch(()=>{ box.style.display='none'; });
  }, 300);
}

function viPickRouter(r){
  if(r.claimed_by){
    viModal({ok:false, title:'Router already in use',
      lead:'VLAN '+r.vlan+' is already linked to another vendo.',
      rows:[['Used by', klEsc(r.claimed_by)], ['Comment', klEsc((r.comment||'').replace(/[\r\n]+/g,' · '))]],
      note:'Pick a FREE router, or fix the other vendo\u2019s VLAN first.'});
    return;
  }
  _viRt = r;
  const box=document.getElementById('vi-rtres'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const q=document.getElementById('vi-rtq');
  if(q) q.value = 'VLAN '+r.vlan+' — '+((r.comment||'').replace(/[\r\n]+/g,' ').slice(0,40));
  // auto-fill VLAN + server
  const vl = document.getElementById('vi-vlan');
  if(vl){ vl.value = r.vlan; vl.style.borderColor='#028867'; setTimeout(()=>{vl.style.borderColor='#e5e7eb';},1500); }
  if(r.server_name){
    _viSrv = r.server_name;
    const s = document.getElementById('vi-srvq'); if(s) s.value = r.server_name;
    viSrvState();
  }
  const st = document.getElementById('vi-rt-state');
  if(st){
    st.style.color = '#028867';
    st.innerHTML = '✅ Linked · VLAN <b>'+r.vlan+'</b> · '+klEsc(r.server_name||'—')
      + ' · '+(r.online?'🟢 online':'🔴 offline')
      + (r.ip?' · <span style="color:#6b7280;">'+klEsc(r.ip)+'</span>':'');
  }
  // offer the address hiding inside the router comment
  const guess = viAddrFromComment(r.comment);
  const ai = document.getElementById('vi-addr'), as = document.getElementById('vi-addr-state');
  if(guess && ai && as && !ai.value.trim()){
    as.style.color = '#025AC6';
    as.innerHTML = '💡 From router: "'+klEsc(guess)+'" · '
      + '<button type="button" onclick="viUseAddr('+JSON.stringify(guess)+')" style="padding:2px 8px;background:#025AC6;color:#fff;border:none;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;">use it</button>';
  }
  viCompile();
}

/* Router comments look like:
     "Gina Velasco\r\nPurok Santan 2\r\nSitio balabag\r\nBarangay Gulayon\r\nD.C. 12/13/25"
     "Bendong Purok Sidlakan upper turno 09709162679  9/19/25"
   Strip the vlan label, phone numbers and trailing dates; keep the location-ish remainder. */
function viAddrFromComment(cmt){
  if(!cmt) return null;
  let s = String(cmt).replace(/[\r\n]+/g, ', ');
  s = s.replace(/\bvlan\s*\d+\b/ig, ' ');       // "vlan201"
  s = s.replace(/\b09\d{9}\b/g, ' ');            // phone
  s = s.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' '); // dates
  s = s.replace(/\s*,\s*/g, ', ').replace(/\s{2,}/g, ' ');
  s = s.replace(/(^[\s,]+)|([\s,]+$)/g, '');
  // drop a leading person-name chunk if the rest still looks like an address
  const parts = s.split(', ').filter(Boolean);
  if(parts.length > 1 && /purok|sitio|barangay|brgy|street|st\.|road|rd|bypass|upper|lower|relocation|site/i.test(parts.slice(1).join(' '))){
    parts.shift();
    s = parts.join(', ');
  }
  s = s.replace(/(^[\s,]+)|([\s,]+$)/g, '');
  return s.length > 3 ? s : null;
}

/* owner cellphone (2026-11-25) — stored in vendos.contact_number as 09XXXXXXXXX */
function viPhoneNorm(v){
  let d = String(v||'').replace(/\D/g,'');
  if(d.startsWith('63') && d.length===12) d = '0'+d.slice(2);
  if(d.length===10 && d.startsWith('9')) d = '0'+d;
  return d;
}
function viPhoneInput(){
  const el = document.getElementById('vi-phone'), st = document.getElementById('vi-phone-state'); if(!el||!st) return;
  const raw = el.value.trim(), d = viPhoneNorm(raw);
  if(!raw){ st.style.color='#9ca3af'; st.textContent='Optional — the vendo owner\u2019s number (09XX XXX XXXX).'; }
  else if(/^09\d{9}$/.test(d)){ st.style.color='#028867'; st.textContent='✅ '+d.replace(/(\d{4})(\d{3})(\d{4})/,'$1 $2 $3'); }
  else { st.style.color='#B45309'; st.textContent='⚠️ Not a PH mobile number yet ('+d.length+' digits) — will be saved as typed.'; }
  viCompile();
}

function viUseAddr(a){
  const ai = document.getElementById('vi-addr');
  if(ai){ ai.value = a; ai.style.borderColor='#028867'; setTimeout(()=>{ai.style.borderColor='#e5e7eb';},1500); }
  const as = document.getElementById('vi-addr-state');
  if(as){ as.style.color='#9ca3af'; as.textContent='Optional — shown to collectors on the route.'; }
  viCompile();
}

function viRtEnable(on){
  const q = document.getElementById('vi-rtq'), st = document.getElementById('vi-rt-state');
  if(q){ q.disabled = !on; q.style.background = on ? '#fff' : '#f3f4f6'; q.placeholder = on ? '🔍 e.g. Gina Velasco, gulayon, 209...' : 'SpawnFi vendo — not on a JuanFi router'; }
  if(st && !on){ st.style.color='#9ca3af'; st.textContent='⚡ Off — this vendo is on SpawnFi, the MikroTik router link does not apply.'; }
  if(st && on && !_viRt){ st.style.color='#9ca3af'; st.textContent='Linking a router auto-fills VLAN + server.'; }
}
function viRtClear(){
  _viRt = null;
  const q=document.getElementById('vi-rtq'); if(q) q.value='';
  const st=document.getElementById('vi-rt-state');
  if(st){ st.style.color='#9ca3af'; st.textContent='Linking a router auto-fills VLAN + server.'; }
  viCompile();
}

/* ══ INSTALL: read GPS out of a photo's EXIF (no library) ══
   Only works if the camera wrote real GPS EXIF tags. Coordinates *burned into
   the pixels* (Conota-style stamps) are NOT readable this way — those must be
   typed or pasted. */
function viExifGps(file){
  return new Promise(resolve=>{
    const fr = new FileReader();
    fr.onerror = ()=>resolve(null);
    fr.onload = ()=>{
      try{
        const dv = new DataView(fr.result);
        if(dv.byteLength < 4 || dv.getUint16(0) !== 0xFFD8) return resolve(null); // not a JPEG
        let off = 2;
        // walk JPEG markers to find APP1/Exif
        while(off < dv.byteLength - 4){
          const marker = dv.getUint16(off);
          if(marker === 0xFFE1){
            const exifStart = off + 4;
            if(dv.getUint32(exifStart) !== 0x45786966) return resolve(null); // "Exif"
            return resolve(viExifWalk(dv, exifStart + 6));
          }
          if((marker & 0xFF00) !== 0xFF00) break;
          off += 2 + dv.getUint16(off + 2);
        }
        resolve(null);
      }catch(e){ resolve(null); }
    };
    fr.readAsArrayBuffer(file.slice(0, 256*1024)); // header only
  });
}

function viExifWalk(dv, tiff){
  const le = dv.getUint16(tiff) === 0x4949;           // II = little-endian
  const u16 = o => dv.getUint16(o, le);
  const u32 = o => dv.getUint32(o, le);
  if(u16(tiff + 2) !== 0x002A) return null;
  const ifd0 = tiff + u32(tiff + 4);
  let gpsOff = 0;
  const n = u16(ifd0);
  for(let i=0;i<n;i++){
    const e = ifd0 + 2 + i*12;
    if(u16(e) === 0x8825){ gpsOff = tiff + u32(e + 8); break; }  // GPSInfo pointer
  }
  if(!gpsOff) return null;

  const rat = (o) => u32(o) / (u32(o+4) || 1);
  const dms = (o) => rat(o) + rat(o+8)/60 + rat(o+16)/3600;
  let lat=null, lng=null, latR='N', lngR='E';
  const gn = u16(gpsOff);
  for(let i=0;i<gn;i++){
    const e = gpsOff + 2 + i*12;
    const tag = u16(e), cnt = u32(e+4);
    const valOff = (cnt*8 > 4) ? (tiff + u32(e+8)) : (e+8);
    if(tag === 1) latR = String.fromCharCode(dv.getUint8(e+8));
    if(tag === 3) lngR = String.fromCharCode(dv.getUint8(e+8));
    if(tag === 2) lat = dms(valOff);
    if(tag === 4) lng = dms(valOff);
  }
  if(lat==null || lng==null || isNaN(lat) || isNaN(lng)) return null;
  if(latR === 'S') lat = -lat;
  if(lngR === 'W') lng = -lng;
  return {lat:+lat.toFixed(6), lng:+lng.toFixed(6)};
}

/* ══ PUNGPUNG: auto-checker — keys now with the office, not yet in a pungpung ══
   Suggestions only. Nothing is written until staff taps Add. */
const KT_SRC = {
  lineman:      {icon:'🔧', label:'Lineman returned', color:'#025AC6'},
  lineman_text: {icon:'🔧', label:'Lineman returned', color:'#025AC6'},
  padlock:      {icon:'🔁', label:'Padlock remitted', color:'#C01176'},
  install:      {icon:'📦', label:'New install',      color:'#028867'}
};

function ktRenderPending(){
  const box = document.getElementById('kt-pending');
  if(!box) return;
  const all = _ktPending || [];
  // Hand-typed lineman returns have no vendo_id, so they can't be transferred
  // without someone picking the vendo first. They clutter the working list, so
  // they're folded away behind a one-line toggle rather than dropped entirely.
  const rows     = all.filter(r=>r.vendo_id);
  const unlinked = all.filter(r=>!r.vendo_id);
  if(!rows.length && !unlinked.length){
    box.innerHTML = '<div style="background:#f0fdf9;border:1.5px solid #028867;border-radius:10px;padding:11px 13px;font-size:12px;color:#065f46;font-weight:700;">'
      + '✅ Nothing waiting — every key given to the office is already logged for transfer.</div>';
    return;
  }
  const when = t => {
    if(!t) return '';
    const d = new Date(t); if(isNaN(d)) return '';
    const days = Math.floor((Date.now()-d.getTime())/86400000);
    return days<=0?'today':days===1?'1 day ago':days+' days ago';
  };
  box.innerHTML =
    '<div style="background:#fffbeb;border:1.5px solid #FFB725;border-radius:10px;padding:11px 13px;margin-bottom:9px;">'
    + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:9px;">'
    +   '<div style="font-size:12px;font-weight:800;color:#92400e;">📋 Waiting to be transferred · '+rows.length+'</div>'
    +   '<button type="button" onclick="ktAddAllPending()" style="padding:5px 11px;background:#92400e;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;">+ Add all</button>'
    + '</div>'
    + '<div style="font-size:10px;color:#78350f;font-weight:600;margin-bottom:9px;line-height:1.5;">Keys the office has received but that are not on a pungpung yet. Tap Add to move one across — nothing is saved until you do.</div>'
    + (rows.length ? '' : '<div style="font-size:11px;color:#065f46;font-weight:700;padding:4px 0 8px;">✅ Nothing linked is waiting.</div>')
    + rows.map(r=>{
        const s = KT_SRC[r.source] || {icon:'🔑', label:r.source, color:'#6b7280'};
        const already = _ktVendos.some(v=>v.id===r.vendo_id);
        return '<div style="background:#fff;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;margin-bottom:6px;">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">'
          +   '<div style="min-width:0;flex:1;">'
          +     '<div style="font-size:12px;font-weight:800;color:#311A8E;">'+klEsc(r.vendo_name||('#'+r.vendo_id))
          +       (r.vendo_code?' <span style="background:#311A8E;color:#fff;padding:1px 5px;border-radius:4px;font-size:9px;">'+klEsc(r.vendo_code)+'</span>':'')+'</div>'
          +     '<div style="font-size:10px;color:#6b7280;font-weight:600;margin-top:2px;">'
          +       '<span style="color:'+s.color+';font-weight:800;">'+s.icon+' '+s.label+'</span>'
          +       ' · '+klEsc(r.area||'—')
          +       (r.who?' · from '+klEsc(r.who):'')
          +       (r.when?' · '+when(r.when):'')
          +     '</div>'
          +     (r.detail?'<div style="font-size:10px;color:#9ca3af;font-weight:600;margin-top:1px;">'+klEsc(r.detail)+'</div>':'')
          +   '</div>'
          +   (already
              ? '<span style="font-size:10px;color:#028867;font-weight:800;white-space:nowrap;">✓ added</span>'
              : '<button type="button" onclick=\'ktAddPending('+klArg(r.vendo_id,r.vendo_name||'',r.area||'',r.detail||'')+')\' style="padding:5px 11px;background:#028867;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;">+ Add</button>')
          + '</div></div>';
      }).join('')
    + (unlinked.length
        ? '<div style="border-top:1px dashed #fcd34d;margin-top:4px;padding-top:8px;">'
          + '<button type="button" onclick="ktToggleUnlinked()" style="background:none;border:none;padding:0;color:#92400e;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;text-decoration:underline;">'
          + (_ktShowUnlinked ? '▾ Hide' : '▸ Show')+' '+unlinked.length+' hand-typed return'+(unlinked.length===1?'':'s')+' with no vendo linked'
          + '</button>'
          + (_ktShowUnlinked
              ? '<div style="margin-top:8px;">'
                + unlinked.map(r=>ktPendingUnlinked(r, KT_SRC[r.source] || {icon:'🔑', label:r.source, color:'#6b7280'})).join('')
                + '</div>'
              : '')
          + '</div>'
        : '')
    + '</div>';
}

function ktToggleUnlinked(){ _ktShowUnlinked = !_ktShowUnlinked; ktRenderPending(); }

/* move one suggestion into the manual basket — still not saved */
/* parse the lineman-return detail text into a stored key kind */
function ktParseVariant(detail){
  const s = String(detail||'').toLowerCase();
  if(s.indexOf('pungpung')>=0 || s.indexOf('pong pong')>=0 || s.indexOf('pongpong')>=0) return 'pungpung';
  if(s.indexOf('board')>=0) return 'board';
  if(s.indexOf('duplicate')>=0 && s.indexOf('not duplicate')<0) return 'duplicate';
  return null;
}

/* ── Add a vendo to the transfer list by typing its fob code ──────────────
   Resolves the 5-letter code through spawn_key_scan (same RPC the Spawn Keys
   app and the Quick Borrow bar use), so the key type on the fob decides the
   coin_variant instead of staff picking it by hand. Nothing is saved here —
   it just drops the vendo into the list below, same as clicking "+ Add". */
let _ktCodeBusy = false;

function ktCodeMsg(text, good){
  const el = document.getElementById('kt-code-msg');
  if(!el){ if(text) alert(text); return; }
  if(!text){ el.innerHTML = ''; return; }
  el.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;'
    + 'background:'+(good?'#E6F7F0':'#fef2f2')+';border:1.5px solid '+(good?'#028867':'#DF1A35')+';'
    + 'border-radius:8px;padding:8px 11px;font-size:12px;font-weight:800;color:'+(good?'#028867':'#DF1A35')+';">'
    + '<span>'+(good?'':'⚠ ')+klEsc(text)+'</span>'
    + '<button onclick="ktCodeMsg(\'\')" style="background:none;border:none;color:inherit;font-size:14px;font-weight:800;cursor:pointer;font-family:inherit;line-height:1;">✕</button>'
    + '</div>';
}

function ktCodeInput(el){
  // 4- and 5-letter fobs both exist; core works out when the code is complete.
  // Fallback covers a stale cached dash.0.core.js: still normalise + fire at 5.
  if(window.spawnFobAuto) return window.spawnFobAuto(el, ktCodeAdd);
  const v = String(el.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
  el.value = v;
  if(v.length === 5) ktCodeAdd();
}

function ktCodeAdd(){
  if(_ktCodeBusy) return;
  const el = document.getElementById('kt-code');
  const code = ((el||{}).value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').trim();
  if(code.length < 4 || code.length > 5){ ktCodeMsg('Fob codes are 4 or 5 letters.', false); if(el) el.focus(); return; }

  _ktCodeBusy = true;
  const btn = document.getElementById('kt-code-btn');
  if(btn){ btn.disabled = true; btn.style.opacity = '.6'; }
  if(el) el.disabled = true;
  ktCodeMsg('');

  // anon header — spawn_key_scan is SECURITY DEFINER and anon-executable
  fetch(_SB+'/rest/v1/rpc/spawn_key_scan', {method:'POST', headers:_VS_HDR, body:JSON.stringify({p_qr:code})})
    .then(r=>r.json())
    .then(d=>{
      if(!d || !d.ok) throw new Error((d && d.error) || 'Unknown fob code');
      if(!d.bound)    throw new Error('Fob '+code+' is not bound to a vendo yet');
      const id   = d.vendo_id;
      const name = d.vendo || d.tg_name || ('#'+id);
      if(_ktVendos.some(v=>v.id===id)){ ktCodeMsg(name+' is already in the list.', false); return; }
      // the fob itself tells us which key this is — no guessing
      const variant = (d.key_type==='board') ? 'board'
                    : (d.key_type==='pungpung') ? 'pungpung'
                    : (d.key_type==='duplicate') ? 'duplicate' : null;
      _ktVendos.push({row:++_ktSeq, id:id, name:name, area:d.area||'', coin_variant:variant});
      ktRenderVendos();
      ktRenderPending();
      ktCodeMsg('✓ '+code+' — '+name+(d.key_type?' ('+d.key_type+')':'')+' added below.', true);
      if(el) el.value = '';
    })
    .catch(e=>{ ktCodeMsg(code+' — '+(e && e.message || 'lookup failed'), false); })
    .finally(()=>{
      _ktCodeBusy = false;
      if(btn){ btn.disabled = false; btn.style.opacity = '1'; }
      const e2 = document.getElementById('kt-code');
      if(e2){ e2.disabled = false; e2.value = ''; e2.focus(); }
    });
}

function ktAddPending(id, name, area, detail){
  if(_ktVendos.some(v=>v.id===id)) return;
  _ktVendos.push({row:++_ktSeq, id:id, name:name, area:area, coin_variant:ktParseVariant(detail)});
  ktRenderVendos();
  ktRenderPending();
  if(typeof toast==='function') toast('Added to the list below — set the custodian, then save.');
}

function ktAddAllPending(){
  let n = 0;
  (_ktPending||[]).filter(r=>r.vendo_id).forEach(r=>{
    if(!_ktVendos.some(v=>v.id===r.vendo_id)){
      _ktVendos.push({row:++_ktSeq, id:r.vendo_id, name:r.vendo_name||('#'+r.vendo_id), area:r.area||'', coin_variant:ktParseVariant(r.detail)});
      n++;
    }
  });
  ktRenderVendos();
  ktRenderPending();
  if(typeof toast==='function') toast(n?('Added '+n+' to the list below — set the custodian, then save.'):'All already in the list.');
}


/* Free-text lineman return — vendo never linked, so staff must choose.
   Names like "ZAMORA" match several vendos; auto-matching would risk wrong custody. */
function ktPendingUnlinked(r, s){
  const when = (()=>{ if(!r.when) return ''; const d=new Date(r.when); if(isNaN(d)) return '';
    const days=Math.floor((Date.now()-d.getTime())/86400000);
    return days<=0?'today':days===1?'1 day ago':days+' days ago'; })();
  return '<div style="background:#fff;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;margin-bottom:6px;">'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">'
    +   '<div style="min-width:0;flex:1;">'
    +     '<div style="font-size:10px;color:#6b7280;font-weight:600;">'
    +       '<span style="color:'+s.color+';font-weight:800;">'+s.icon+' '+s.label+'</span>'
    +       (r.who?' · from '+klEsc(r.who):'') + (when?' · '+when:'')
    +       ' · <span style="color:#9ca3af;">log #'+r.log_id+'</span>'
    +     '</div>'
    +     '<div style="font-size:12px;font-weight:700;color:#311A8E;margin-top:3px;word-break:break-word;">🔑 '+klEsc(r.raw_text||'')+'</div>'
    +     (r.detail?'<div style="font-size:10px;color:#9ca3af;font-weight:600;margin-top:1px;">'+klEsc(r.detail)+'</div>':'')
    +     '<div style="font-size:10px;color:#C01176;font-weight:700;margin-top:3px;">⚠️ Typed by hand — no vendo linked. Pick which vendo this key belongs to.</div>'
    +   '</div>'
    +   '<button type="button" onclick=\'ktPickForLog('+klArg(r.log_id)+')\' style="padding:5px 11px;background:#025AC6;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;flex-shrink:0;">Pick vendo</button>'
    + '</div></div>';
}

/* focus the existing vendo search and remember which log we are resolving */
let _ktForLog = null;
function ktPickForLog(logId){
  _ktForLog = logId;
  const inp = document.getElementById('kt-vq');
  if(inp){ inp.focus(); inp.scrollIntoView({behavior:'smooth', block:'center'}); }
  const note = document.getElementById('kt-forlog');
  if(note){
    note.style.display = 'block';
    note.innerHTML = '🔗 Linking to <b>log #'+logId+'</b> — search the vendo above, then save. '
      + '<button type="button" onclick="ktClearForLog()" style="padding:1px 7px;background:#fff;border:1.5px solid #e5e7eb;border-radius:5px;font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;">cancel</button>';
  }
  if(typeof toast==='function') toast('Search the vendo, then Log Keys for Transfer.');
}

function ktClearForLog(){
  _ktForLog = null;
  const note = document.getElementById('kt-forlog');
  if(note){ note.style.display='none'; note.innerHTML=''; }
}

/* ══ FOBS PANE — bind fobs + view bound fobs (per-vendo) ═══════════════════
   Shares vendo_key_qr + spawn_qr_bind with the Spawn Keys app, so binds here
   reflect there and vice-versa. Uses the ANON key directly (these tables have
   anon RLS policies) — NOT the "gw" gateway placeholder _KEY, which only works
   through the spawn-gw-admin proxy. */
var _FB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN2aXJhcWZocGhoc29uam1ydHZ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2OTY2MTksImV4cCI6MjA5MTI3MjYxOX0.7xtCIZvwIOgYXvaj1fLokiOKXylnxhwbWC4PCwb_D1o';
var _FB_HDR = {'apikey':_FB_KEY,'Authorization':'Bearer '+_FB_KEY,'Content-Type':'application/json'};
var _fobRows = [];
var _fbVendo = null;
var _fbST = null;

async function _fbGet(path){
  const r = await fetch(_SB+'/rest/v1/'+path, {headers:_FB_HDR});
  if(!r.ok) throw new Error('HTTP '+r.status);
  return r.json();
}
function _fbEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function _fbAgo(t){ if(!t) return ''; const s=(Date.now()-new Date(t))/1000;
  if(s<3600) return Math.floor(s/60)+'m ago'; if(s<86400) return Math.floor(s/3600)+'h ago'; return Math.floor(s/86400)+'d ago'; }
function _fbKt(t){
  const m={board:['Board','#028867','#E6F7F0'],duplicate:['Dup','#C01176','#FBE9F3'],pungpung:['Pung','#311A8E','#EEEAF7'],coin:['Coin','#025AC6','#EEF1FA']};
  const c=m[t]||[t||'?','#6b7280','#f1f2f4'];
  return '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;text-transform:uppercase;letter-spacing:.4px;color:'+c[1]+';background:'+c[2]+';">'+_fbEsc(c[0])+'</span>';
}

async function fobsLoad(){
  const pane=document.getElementById('kv-pane-fobs');
  if(!pane) return;
  pane.innerHTML='<div style="padding:24px;color:#6b7280;">Loading fobs…</div>';
  try{
    const fobs=await _fbGet('vendo_key_qr?select=qr_code,key_type,vendo_id,loan_status,borrowed_by,borrowed_at,bound_at,bound_by&vendo_id=not.is.null&order=bound_at.desc.nullslast');
    const F=Array.isArray(fobs)?fobs:[];
    const ids=[]; F.forEach(f=>{ if(ids.indexOf(f.vendo_id)<0) ids.push(f.vendo_id); });
    const vmap={};
    for(let i=0;i<ids.length;i+=50){
      const chunk=ids.slice(i,i+50);
      const vs=await _fbGet('vendos?select=id,sheet_name,tg_name,vendo_code,area,address&id=in.('+chunk.join(',')+')');
      if(Array.isArray(vs)) vs.forEach(v=>vmap[v.id]=v);
    }
    const gmap={};
    if(ids.length){
      const gi=await _fbGet('harvest_group_items?select=vendo_id,group_run_id&vendo_id=in.('+ids.join(',')+')');
      const grpIds=[];
      if(Array.isArray(gi)) gi.forEach(x=>{ if(x.group_run_id!=null && grpIds.indexOf(x.group_run_id)<0) grpIds.push(x.group_run_id); });
      const gnames={};
      if(grpIds.length){
        const gs=await _fbGet('harvest_groups?select=id,area&id=in.('+grpIds.join(',')+')');
        if(Array.isArray(gs)) gs.forEach(g=>gnames[g.id]=g.area);
      }
      if(Array.isArray(gi)) gi.forEach(x=>{ if(!gmap[x.vendo_id]) gmap[x.vendo_id]=gnames[x.group_run_id]||('Group '+x.group_run_id); });
    }
    const byV={};
    F.forEach(f=>{ (byV[f.vendo_id]=byV[f.vendo_id]||[]).push(f); });
    _fobRows=Object.keys(byV).map(vid=>{
      const v=vmap[vid]||{};
      /* newest bind on this vendo drives its position in the list */
      const newest=byV[vid].reduce((mx,k)=>{
        const t=k.bound_at?new Date(k.bound_at).getTime():0;
        return t>mx?t:mx;
      },0);
      const keys=byV[vid].slice().sort((x,y)=>
        (y.bound_at?new Date(y.bound_at).getTime():0)-(x.bound_at?new Date(x.bound_at).getTime():0));
      return { vendo_id:+vid, name:v.sheet_name||v.tg_name||('#'+vid), area:v.area||'', code:v.vendo_code||'', address:v.address||'', group:gmap[vid]||'—', keys:keys, newest:newest };
    }).sort((a,b)=>b.newest-a.newest);
    fobsRender();
  }catch(err){
    pane.innerHTML='<div style="padding:20px;color:#DF1A35;font-size:13px;">Could not load fobs: '+_fbEsc(err&&err.message)+'</div>';
  }
}

function fobsRender(){
  const pane=document.getElementById('kv-pane-fobs');
  if(!pane) return;
  const total=_fobRows.reduce((n,r)=>n+r.keys.length,0);
  pane.innerHTML =
    '<div style="padding:12px 14px;display:flex;flex-direction:column;height:calc(100vh - 210px);min-height:380px;box-sizing:border-box;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px;flex:none;">'
    +   '<div style="font-size:13px;color:#6b7280;font-weight:700;">'+_fobRows.length+' vendo'+(_fobRows.length===1?'':'s')+' · '+total+' fob'+(total===1?'':'s')+' bound</div>'
    +   '<button onclick="fobsLoad()" style="padding:7px 14px;background:#025AC6;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">↻ Refresh</button>'
    + '</div>'

    /* ══ two-column split, mirroring the Borrow Log ══ */
    + '<div style="display:flex;gap:0;flex:1;min-height:0;border:1.5px solid #e5e7eb;border-radius:14px;overflow:hidden;background:#fff;">'

    /* ── LEFT: bind form ── */
    +   '<div style="flex:1;min-width:0;display:flex;flex-direction:column;border-right:2px solid #e5e7eb;">'
    +     '<div style="padding:12px 14px;border-bottom:1.5px solid #f1f5f9;flex:none;">'
    +       '<div style="font-size:15px;font-weight:800;color:#025AC6;">🏷️ Bind a Fob</div>'
    +       '<div style="font-size:11px;color:#6b7280;margin-top:2px;">Pick the vendo, type the code on the fob, press Bind</div>'
    +     '</div>'
    +     '<div style="flex:1;overflow-y:auto;padding:14px;">'
    +       '<div style="background:#fff;border:2px solid #025AC6;border-radius:12px;padding:14px;">'
    +         '<div style="position:relative;margin-bottom:14px;">'
    +           '<div style="font-size:11px;font-weight:800;color:#6b7280;margin-bottom:5px;">1 · VENDO</div>'
    +           '<input id="fb-vendo-q" placeholder="Search vendo name / code…" oninput="fbSearch()" autocomplete="off" style="width:100%;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:13px;font-family:inherit;box-sizing:border-box;outline:none;" />'
    +           '<div id="fb-vendo-res" style="display:none;position:absolute;z-index:20;left:0;right:0;top:100%;background:#fff;border:1.5px solid #025AC6;border-radius:9px;margin-top:3px;max-height:240px;overflow-y:auto;box-shadow:0 8px 20px rgba(0,0,0,.15);"></div>'
    +           '<div id="fb-vendo-picked" style="font-size:12px;color:#028867;font-weight:700;margin-top:5px;"></div>'
    +         '</div>'
    +         '<div style="margin-bottom:14px;">'
    +           '<div style="font-size:11px;font-weight:800;color:#6b7280;margin-bottom:5px;">2 · FOB CODE <span style="font-weight:600;color:#9ca3af;">— confirms by itself</span></div>'
    +           '<input id="fb-code" maxlength="5" placeholder="e.g. AXWJ" oninput="fbCodeInput(this)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();fbBind();}" style="width:100%;padding:11px 12px;border:2px solid #FFB725;border-radius:9px;font:800 19px/1.15 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-align:center;text-transform:uppercase;color:#311A8E;box-sizing:border-box;outline:none;" />'
    +         '</div>'
    +         '<button onclick="fbBind()" style="width:100%;padding:12px;background:#028867;color:#fff;border:none;border-radius:9px;font-size:14px;font-weight:800;cursor:pointer;font-family:inherit;">🔗 Bind</button>'
    +         '<div id="fb-bind-msg" style="margin-top:10px;font-size:13px;"></div>'
    +       '</div>'
    +     '</div>'
    +   '</div>'

    /* ── RIGHT: bound fobs list ── */
    +   '<div style="flex:1;min-width:0;display:flex;flex-direction:column;background:#fafbfc;">'
    +     '<div style="padding:12px 14px;border-bottom:1.5px solid #f1f5f9;flex:none;">'
    +       '<div style="font-size:15px;font-weight:800;color:#DF1A35;margin-bottom:8px;">🔑 Bound Fobs</div>'
    +       '<input id="fb-list-q" placeholder="🔍 Filter bound vendos…" oninput="fobsFilter()" style="width:100%;padding:8px 11px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:12px;font-family:inherit;box-sizing:border-box;outline:none;" />'
    +     '</div>'
    +     '<div id="fb-list" style="flex:1;overflow-y:auto;padding:12px 14px;"></div>'
    +   '</div>'

    + '</div>'
    + '</div>';
  fobsRenderList(_fobRows);
}

function fobsRenderList(rows){
  const el=document.getElementById('fb-list'); if(!el) return;
  if(!rows.length){ el.innerHTML='<div style="text-align:center;color:#9ca3af;font-size:13px;padding:24px;">No fobs bound yet. Bind one above.</div>'; return; }
  el.innerHTML=rows.map(r=>{
    const outN=r.keys.filter(k=>k.loan_status==='out').length;
    const chips=r.keys.map(k=>_fbKt(k.key_type)).join(' ');
    const outBadge=outN?'<span style="margin-left:8px;font-size:10px;font-weight:800;color:#DF1A35;background:#fde8ea;padding:2px 8px;border-radius:99px;">'+outN+' OUT</span>':'';
    const isNew=r.newest && (Date.now()-r.newest)<3600000;
    const newBadge=isNew?'<span style="margin-left:6px;font-size:10px;font-weight:800;color:#fff;background:#028867;padding:2px 8px;border-radius:99px;">NEW</span>':'';
    return '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;margin-bottom:8px;overflow:hidden;">'
      + '<div onclick="fobOpenModal('+r.vendo_id+')" style="padding:13px 15px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;">'
      +   '<div style="min-width:0;">'
      +     '<div style="font-weight:800;font-size:14px;color:#111827;">'+_fbEsc(r.name)+newBadge+outBadge+'</div>'
      +     '<div style="font-size:12px;color:#6b7280;margin-top:2px;">'+_fbEsc(r.area)+(r.code?' · '+_fbEsc(r.code):'')+' · '+r.keys.length+' key'+(r.keys.length===1?'':'s')+(r.newest?' · <span style="color:#025AC6;font-weight:700;">bound '+_fbAgo(new Date(r.newest).toISOString())+'</span>':'')+'</div>'
      +     '<div style="margin-top:5px;">'+chips+'</div>'
      +   '</div>'
      +   '<span style="color:#c7c7c7;font-size:18px;">›</span>'
      + '</div>'
      + '</div>';
  }).join('');
}

function fobsFilter(){
  const q=(document.getElementById('fb-list-q').value||'').trim().toLowerCase();
  if(!q){ fobsRenderList(_fobRows); return; }
  fobsRenderList(_fobRows.filter(r=>
    r.name.toLowerCase().indexOf(q)>=0 || (r.area||'').toLowerCase().indexOf(q)>=0
    || (r.code||'').toLowerCase().indexOf(q)>=0
    || r.keys.some(k=>(k.qr_code||'').toLowerCase().indexOf(q)>=0)));
}

function fobCloseModal(){ const m=document.getElementById('fob-modal'); if(m) m.remove(); }
function fobOpenModal(vid){
  fobCloseModal();
  const r=_fobRows.filter(x=>x.vendo_id===vid)[0];
  if(!r) return;
  const det=(l,v)=> v?('<div style="display:flex;padding:7px 0;border-bottom:1px solid #f0f2f6;"><div style="width:110px;flex-shrink:0;font-size:11px;font-weight:800;color:#9aa5b5;text-transform:uppercase;">'+l+'</div><div style="flex:1;font-size:13px;font-weight:600;color:#1f2937;">'+_fbEsc(v)+'</div></div>'):'';
  const keyRows=r.keys.map(k=>{
    const out=k.loan_status==='out';
    const note=out
      ? '<div style="font-size:11px;color:#DF1A35;font-weight:700;margin-top:2px;">🔴 Borrowed by '+_fbEsc(k.borrowed_by||'—')+' · '+_fbAgo(k.borrowed_at)+'</div>'
      : '<div style="font-size:11px;color:#028867;font-weight:700;margin-top:2px;">🟢 In office</div>';
    return '<div style="padding:9px 0;border-bottom:1px solid #f0f2f6;">'
      +'<div style="display:flex;align-items:center;gap:8px;">'+_fbKt(k.key_type)
      +'<span style="font-family:monospace;font-size:13px;font-weight:700;">'+_fbEsc(k.qr_code)+'</span></div>'+note+'</div>';
  }).join('');
  const outN=r.keys.filter(k=>k.loan_status==='out').length;
  const outBadge=outN?'<span style="margin-left:8px;font-size:10px;font-weight:800;color:#DF1A35;background:#fde8ea;padding:2px 8px;border-radius:99px;">'+outN+' OUT</span>':'';
  const ov=document.createElement('div');
  ov.id='fob-modal';
  ov.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML=
    '<div onclick="event.stopPropagation()" style="background:#fff;border-radius:16px;max-width:520px;width:100%;max-height:85vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.3);">'
    + '<div style="position:sticky;top:0;background:linear-gradient(135deg,#01408f,#025AC6);color:#fff;padding:16px 18px;border-radius:16px 16px 0 0;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">'
    +   '<div><div style="font-size:18px;font-weight:800;">'+_fbEsc(r.name)+outBadge+'</div>'
    +     '<div style="font-size:12px;opacity:.85;margin-top:2px;">'+_fbEsc(r.area)+(r.code?' · '+_fbEsc(r.code):'')+'</div></div>'
    +   '<button onclick="fobCloseModal()" style="background:rgba(255,255,255,.2);border:none;color:#fff;font-size:20px;line-height:1;width:30px;height:30px;border-radius:8px;cursor:pointer;flex-shrink:0;">✕</button>'
    + '</div>'
    + '<div style="padding:16px 18px;">'
    +   det('Vendo', r.name) + det('Area', r.area) + det('Code', r.code)
    +   det('Harvest group', r.group) + det('Address', r.address||'—')
    +   '<div style="font-size:11px;font-weight:800;color:#025AC6;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 4px;">Registered keys ('+r.keys.length+')</div>'
    +   keyRows
    + '</div>'
    + '</div>';
  ov.onclick=fobCloseModal;
  document.body.appendChild(ov);
}

function fbSearch(){ clearTimeout(_fbST); _fbST=setTimeout(fbRunSearch,260); }
async function fbRunSearch(){
  const q=(document.getElementById('fb-vendo-q').value||'').trim();
  const box=document.getElementById('fb-vendo-res');
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  const like='*'+q.replace(/[(),*]/g,'')+'*';
  const f='or=(sheet_name.ilike.'+like+',tg_name.ilike.'+like+',owner_name.ilike.'+like+')';
  try{
    const d=await _fbGet('vendos?'+f+'&select=id,sheet_name,tg_name,vendo_code,area&limit=20');
    if(!Array.isArray(d)||!d.length){ box.innerHTML='<div style="padding:9px 12px;color:#9ca3af;font-size:12px;">No match.</div>'; box.style.display='block'; return; }
    box.innerHTML=d.map(v=>{
      const nm=v.sheet_name||v.tg_name||('#'+v.id);
      return '<div onclick="fbPick('+v.id+','+JSON.stringify(nm).replace(/"/g,'&quot;')+')" style="padding:9px 12px;border-bottom:1px solid #f0f2f6;cursor:pointer;font-size:13px;">'
        +'<div style="font-weight:700;">'+_fbEsc(nm)+'</div><div style="font-size:11px;color:#9ca3af;">'+_fbEsc(v.area||'')+(v.vendo_code?' · '+_fbEsc(v.vendo_code):'')+'</div></div>';
    }).join('');
    box.style.display='block';
  }catch(e){ box.innerHTML='<div style="padding:9px 12px;color:#DF1A35;font-size:12px;">Search failed.</div>'; box.style.display='block'; }
}
function fbPick(id,name){
  _fbVendo={id:id,name:name};
  document.getElementById('fb-vendo-q').value=name;
  document.getElementById('fb-vendo-res').style.display='none';
  document.getElementById('fb-vendo-picked').textContent='✓ '+name;
}

/* ── BIND: confirm first, then verify the row actually changed ──
   The old fbBind fired spawn_qr_bind the moment Bind was clicked and trusted
   the RPC's reply. If the reply arrived but the write never landed, the green
   "Bound" line still appeared — so binds were lost silently and whoever did it
   walked away believing the fob was registered. Now: show what is about to be
   bound (vendo + code + key type), then read the row back before celebrating. */
function fbCloseBindModal(){ const m=document.getElementById('fb-bind-modal'); if(m) m.remove(); }
function fbBindModal(inner){
  fbCloseBindModal();
  const ov=document.createElement('div');
  ov.id='fb-bind-modal';
  ov.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
  ov.innerHTML='<div onclick="event.stopPropagation()" style="background:#fff;border-radius:18px;max-width:420px;width:100%;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;">'+inner+'</div>';
  ov.onclick=fbCloseBindModal;
  document.body.appendChild(ov);
}
function _fbBtn(label,color,onclick){
  return '<button onclick="'+onclick+'" style="flex:1;padding:11px 14px;background:'+color+';color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;">'+label+'</button>';
}
function _fbBigKt(kt){
  const c={pungpung:'#311A8E',duplicate:'#C01176',board:'#028867',coin:'#025AC6'}[kt]||'#6b7280';
  return '<span style="display:inline-block;background:'+c+';color:#fff;padding:4px 14px;border-radius:99px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;">'+_fbEsc(kt||'unknown')+' key</span>';
}

/* Fob codes are always 5 characters, so there is nothing to wait for once the
   5th lands — open the confirm modal straight away. The modal is still the
   thing that binds; this only saves the trip to the Bind button. */
let _fbAutoBusy = false;
function fbCodeInput(el){
  if(window.spawnFobAuto) return window.spawnFobAuto(el, ()=>fbCodeReady(el));
  const v = String(el.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
  el.value = v;
  if(v.length === 5) fbCodeReady(el);
}

function fbCodeReady(el){
  if(_fbAutoBusy) return;                                   // fbBind is async
  if(document.getElementById('fb-bind-modal')) return;       // already asking
  if(!_fbVendo){                                             // no vendo yet
    const m=document.getElementById('fb-bind-msg');
    if(m) m.innerHTML='<span style="color:#DF1A35;font-weight:700;">Pick the vendo first, then the code will confirm by itself.</span>';
    const q=document.getElementById('fb-vendo-q'); if(q) q.focus();
    return;
  }
  _fbAutoBusy = true;
  Promise.resolve(fbBind()).catch(()=>{}).finally(()=>{ _fbAutoBusy = false; });
}

async function fbBind(force){
  const msg=document.getElementById('fb-bind-msg');
  const code=(document.getElementById('fb-code').value||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!_fbVendo){ msg.innerHTML='<span style="color:#DF1A35;">Pick a vendo first.</span>'; return; }
  if(!code){ msg.innerHTML='<span style="color:#DF1A35;">Enter the fob code.</span>'; return; }
  msg.innerHTML='<span style="color:#6b7280;">Checking fob…</span>';

  let fob=null;
  try{
    const rows=await _fbGet('vendo_key_qr?select=qr_code,key_type,vendo_id,loan_status&qr_code=eq.'+encodeURIComponent(code));
    fob=Array.isArray(rows)&&rows.length?rows[0]:null;
  }catch(e){
    msg.innerHTML='<span style="color:#DF1A35;">Could not reach the server — nothing was bound. Try again.</span>';
    return;
  }
  if(!fob){ msg.innerHTML='<span style="color:#DF1A35;">❌ '+_fbEsc(code)+' is not a Spawn fob code.</span>'; return; }
  msg.innerHTML='';

  let warn='';
  if(fob.vendo_id && fob.vendo_id!==_fbVendo.id){
    let curName='vendo #'+fob.vendo_id;
    try{
      const cur=await _fbGet('vendos?select=sheet_name,tg_name,owner_name&id=eq.'+fob.vendo_id);
      if(Array.isArray(cur)&&cur.length) curName=cur[0].sheet_name||cur[0].owner_name||cur[0].tg_name||curName;
    }catch(e){}
    warn='<div style="background:#FEF3C7;border:1.5px solid #F59E0B;color:#92400E;border-radius:10px;padding:10px 12px;font-size:12px;font-weight:700;margin-bottom:12px;">⚠ Already bound to <b>'+_fbEsc(curName)+'</b>. Binding here will move it.</div>';
  } else if(fob.vendo_id===_fbVendo.id){
    warn='<div style="background:#E0F2FE;border:1.5px solid #0284C7;color:#075985;border-radius:10px;padding:10px 12px;font-size:12px;font-weight:700;margin-bottom:12px;">Already bound to this vendo. Confirming will just re-save it.</div>';
  }

  fbBindModal(
    '<div style="background:#025AC6;color:#fff;padding:18px;text-align:center;">'
    +   '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;opacity:.9;">Confirm bind</div>'
    + '</div>'
    + '<div style="padding:18px;">'
    +   warn
    +   '<div style="font-size:11px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.05em;">Vendo</div>'
    +   '<div style="font-size:17px;font-weight:800;margin-bottom:14px;">'+_fbEsc(_fbVendo.name)+'</div>'
    +   '<div style="font-size:11px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.05em;">Fob code</div>'
    +   '<div style="font-family:monospace;font-size:19px;font-weight:800;letter-spacing:.08em;margin-bottom:14px;">'+_fbEsc(code)+'</div>'
    +   '<div style="font-size:11px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.05em;margin-bottom:5px;">Key type</div>'
    +   '<div style="margin-bottom:18px;">'+_fbBigKt(fob.key_type)+'</div>'
    +   '<div style="display:flex;gap:9px;">'
    +     _fbBtn('Cancel','#9ca3af','fbCloseBindModal()')
    +     _fbBtn('Confirm bind','#028867','fbConfirmBind(\''+code+'\','+(force?'true':'false')+')')
    +   '</div>'
    + '</div>'
  );
}

async function fbConfirmBind(code,force){
  const vendo=_fbVendo;
  if(!vendo){ fbCloseBindModal(); return; }
  fbBindModal('<div style="padding:34px 20px;text-align:center;color:#6b7280;font-size:14px;font-weight:700;">Binding…</div>');

  let d=null;
  try{
    const body={p_qr:code, p_vendo_id:vendo.id, p_account:'dashboard', p_force:!!force};
    const r=await fetch(_SB+'/rest/v1/rpc/spawn_qr_bind',{method:'POST',headers:_FB_HDR,body:JSON.stringify(body)});
    const txt=await r.text();
    try{ d=JSON.parse(txt); }catch(e){ d={ok:false, error:'HTTP '+r.status+' — '+txt.slice(0,120)}; }
  }catch(e){ d={ok:false, error:'No connection — bind not saved.'}; }

  if(d && d.already_bound && !force){
    fbBindModal(
      '<div style="background:#F59E0B;color:#fff;padding:18px;text-align:center;"><div style="font-size:32px;line-height:1;">⚠</div>'
      + '<div style="font-weight:800;font-size:16px;margin-top:5px;">Already bound</div></div>'
      + '<div style="padding:18px;">'
      +   '<div style="font-size:13px;color:#4b5563;margin-bottom:16px;">'+_fbEsc(d.error||'')+'</div>'
      +   '<div style="display:flex;gap:9px;">'
      +     _fbBtn('Cancel','#9ca3af','fbCloseBindModal()')
      +     _fbBtn('Move it here','#028867','fbConfirmBind(\''+code+'\',true)')
      +   '</div>'
      + '</div>'
    );
    return;
  }

  // Read-back verification. The RPC saying ok is not proof; the row is.
  let saved=null;
  try{
    const chk=await _fbGet('vendo_key_qr?select=qr_code,key_type,vendo_id,bound_at,bound_by&qr_code=eq.'+encodeURIComponent(code));
    saved=Array.isArray(chk)&&chk.length?chk[0]:null;
  }catch(e){}

  if(!saved || saved.vendo_id!==vendo.id){
    fbBindModal(
      '<div style="background:#DF1A35;color:#fff;padding:20px;text-align:center;"><div style="font-size:36px;line-height:1;">❌</div>'
      + '<div style="font-weight:800;font-size:17px;margin-top:5px;">NOT SAVED</div></div>'
      + '<div style="padding:18px;">'
      +   '<div style="font-size:13px;color:#4b5563;margin-bottom:6px;">The database still does not show this fob on <b>'+_fbEsc(vendo.name)+'</b>.</div>'
      +   '<div style="font-size:12px;color:#9ca3af;margin-bottom:16px;">'+_fbEsc((d&&d.error)||'The write did not land. Do not assume it is bound — try again.')+'</div>'
      +   '<div style="display:flex;gap:9px;">'
      +     _fbBtn('Close','#9ca3af','fbCloseBindModal()')
      +     _fbBtn('Try again','#025AC6','fbConfirmBind(\''+code+'\','+(force?'true':'false')+')')
      +   '</div>'
      + '</div>'
    );
    return;
  }

  fbBindModal(
    '<div style="background:linear-gradient(135deg,#0f9d63,#16a34a);color:#fff;padding:22px 18px;text-align:center;">'
    +   '<div style="font-size:40px;line-height:1;">✅</div>'
    +   '<div style="font-weight:800;font-size:20px;margin-top:5px;">BOUND</div>'
    +   '<div style="font-size:14px;margin-top:5px;opacity:.95;"><b>'+_fbEsc((d&&d.vendo)||vendo.name)+'</b></div>'
    +   '<div style="margin-top:9px;">'+_fbBigKt(saved.key_type)+'</div>'
    +   '<div style="font-family:monospace;font-size:12px;margin-top:9px;opacity:.9;">'+_fbEsc(code)+'</div>'
    + '</div>'
    + '<div style="padding:16px 18px;">'
    +   '<div style="font-size:12px;color:#028867;font-weight:700;text-align:center;margin-bottom:14px;">✓ Verified saved in the database</div>'
    +   _fbBtn('Done','#025AC6','fbCloseBindModal()')
    + '</div>'
  );

  const msg=document.getElementById('fb-bind-msg');
  if(msg) msg.innerHTML='<span style="color:#028867;font-weight:800;">✅ '+_fbEsc(code)+' → '+_fbEsc(vendo.name)+'</span>';
  const ci=document.getElementById('fb-code'); if(ci) ci.value='';
  await fobsLoad();
}
