
// ── OVERVIEW TAB (rebuilt: Telegram sales + Harvest spawn share, brand colors) ──
let _overviewChart = null;
let _ovLastApiData = {};   // last apiLoad payload, reused so phase 1 isn't blank
let _areaChart = null;

// Brand palette
const BRAND = {
  blue:'#025AC6', gold:'#FFB725', teal:'#028867', magenta:'#C01176',
  red:'#DF1A35', purple:'#311A8E', sky:'#0EA5E9', slate:'#475569'
};
const BRAND_SERIES = [BRAND.blue, BRAND.gold, BRAND.teal, BRAND.magenta, BRAND.purple, BRAND.red, BRAND.sky, BRAND.slate];

// The overview RPC is ~300 ms warm but several seconds cold, and it used to be
// awaited on every refresh with nothing cached — so the dashboard sat on
// "Loading..." each time. Now: paint immediately from the last payload, then
// refresh in the background and repaint. Cache is short-lived (10 min) and the
// network result always wins.
const OV_CACHE_TTL = 10 * 60 * 1000;

function _ovCacheGet(){
  try {
    if (typeof lsGet === 'function') return lsGet('overview_v2', OV_CACHE_TTL);
    const raw = localStorage.getItem('spawn_overview_v2');
    if (!raw) return null;
    const o = JSON.parse(raw);
    return (Date.now() - o.ts > OV_CACHE_TTL) ? null : o.data;
  } catch(e){ return null; }
}
function _ovCacheGetAny(){
  // Same as _ovCacheGet but with no expiry, for the instant first paint.
  try {
    if (typeof lsGet === 'function') return lsGet('overview_v2', 1e12);
    const raw = localStorage.getItem('spawn_overview_v2');
    if (!raw) return null;
    return JSON.parse(raw).data || null;
  } catch(e){ return null; }
}
function _ovCacheSet(d){
  try {
    if (typeof lsSet === 'function') { lsSet('overview_v2', d); return; }
    localStorage.setItem('spawn_overview_v2', JSON.stringify({ ts: Date.now(), data: d }));
  } catch(e){}
}

// dashboard_overview_v2() scans the 847MB transactions table ~10x and takes
// ~6s cold. Making every page view pay that is why the cards sat blank, worst
// on mobile. A cron (refresh-overview-cache, every 5 min) now precomputes the
// same payload into a public Storage bucket, so the normal path is a ~5KB CDN
// GET with no database involvement at all. The live RPC stays as the fallback
// and as the "force" path behind the Refresh button.
// The cache lives in the PRIVATE admin-cache bucket and is read back through
// spawn-gw-admin (kind:"cacheread"), which requires the admin gateway token —
// the same door as every other call on this dashboard. It is deliberately NOT
// a public CDN object: the payload carries revenue, expenses, net income and
// per-collector performance.
const OV_BUCKET  = 'admin-cache';
const OV_OBJECT  = 'overview.json';
const OV_BUCKET_MAX_AGE = 20 * 60 * 1000;   // older than this -> distrust, go live

async function _ovFetchBucket(){
  try {
    const TOKEN = window.__ADMIN_GW_TOKEN;
    if (!TOKEN) return null;                 // not logged in -> no cached figures
    const base = (typeof _SB!=='undefined'?_SB:'https://cviraqfhphhsonjmrtvu.supabase.co');
    const ctl = new AbortController();
    const kill = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(base + '/functions/v1/spawn-gw-admin', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'x-gw-token': TOKEN },
      body: JSON.stringify({ kind:'cacheread', bucket: OV_BUCKET, path: OV_OBJECT }),
      signal: ctl.signal,
      cache: 'no-store'
    });
    clearTimeout(kill);
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || typeof j !== 'object' || !Object.keys(j).length || j.error) return null;
    const age = Date.now() - new Date(j.generated_at || 0).getTime();
    if (!isFinite(age) || age < 0 || age > OV_BUCKET_MAX_AGE) return null;
    window.__ovSource = 'bucket';
    window.__ovAgeMs = age;
    return j;
  } catch(e){ return null; }
}

async function _ovFetchLive(){
  const base = (typeof _SB!=='undefined'?_SB:(typeof SB_URL!=='undefined'?SB_URL:'https://cviraqfhphhsonjmrtvu.supabase.co'));
  const hdr = (typeof _HDR!=='undefined'?_HDR:{apikey:'gw',Authorization:'Bearer gw','Content-Type':'application/json','x-spawn-gw':'1'});
  const r = await fetch(`${base}/rest/v1/rpc/dashboard_overview_v2`, { method:'POST', headers:hdr, body:'{}' });
  let j = await r.json();
  if (Array.isArray(j)) j = j[0];
  if (j && j.dashboard_overview_v2) j = j.dashboard_overview_v2;
  window.__ovSource = 'live';
  window.__ovAgeMs = 0;
  return j || {};
}

async function _ovFetch(force){
  if (!force) {
    const cached = await _ovFetchBucket();
    if (cached) return cached;
  }
  return await _ovFetchLive();
}

async function overviewLoad(force) {
  // ── Fast path: repaint from the last good payload before touching the network.
  // Ignore the TTL here: a 3-hour-old paint marked "stale" beats an empty page
  // while the network is in flight. The fresh result always overwrites it.
  const cached = _ovCacheGet() || _ovCacheGetAny();
  if (cached) {
    try {
      overviewRender(cached, {});
      const st = document.getElementById('dash-stale');
      if (st) st.style.display = '';
    } catch(e){ console.warn('overview cache render', e); }
  } else {
    document.getElementById("dash-stats").innerHTML =
      '<div style="padding:20px;color:var(--mu);font-size:13px">Loading...</div>';
  }

  // fetch the combined overview (TG sales + harvest spawn) via gateway RPC
  let ov = null;
  try {
    ov = await _ovFetch(force);
    if (ov && Object.keys(ov).length) _ovCacheSet(ov);
  } catch(e){
    console.warn('overview rpc failed', e && e.message);
    // Keep whatever the cache already painted rather than blanking the page.
    ov = cached || {};
  }

  // ── PHASE 1: paint NOW from the overview payload ──
  // This used to sit behind `await Promise.race([apiLoad(), 4000ms])`, so even
  // when the overview arrived in 200ms the page still showed "Loading..." for
  // up to four more seconds waiting on apiLoad's 158KB summary.json. Nothing in
  // the main render actually needs it: overviewRender only pulls `stats` and
  // `suspicious` from that payload and both already default safely. So paint
  // immediately and let the rest arrive late.
  const paint = (o, d) => {
    try { overviewRender(o||{}, d||{}); }
    catch(e){
      console.error('overviewRender error', e);
      const el = document.getElementById("dash-stats");
      if (el) el.innerHTML =
        '<div style="padding:20px;color:#dc2626;font-size:12px">Overview error: '+(e&&e.message||e)+'</div>';
    }
  };

  paint(ov, _ovLastApiData);

  try { overdueCardLoad(); systemCheckLoad(); } catch(e){ console.warn('side cards', e); }

  // ── PHASE 2: apiLoad in the background, repaint only if it adds something ──
  try {
    if (typeof apiLoad === 'function') {
      Promise.resolve(apiLoad()).then(d => {
        if (d && typeof d === 'object' && Object.keys(d).length) {
          _ovLastApiData = d;
          paint(ov, d);
        }
      }).catch(e => console.warn('apiLoad failed', e && e.message));
    }
  } catch(e){ console.warn('apiLoad dispatch failed', e && e.message); }
}

// _php is already defined globally in dash.1.harvest.js (loads first) — reuse it.
// safe fallbacks in case fmt helpers load later or are missing
const _fmtNum = (v)=> (typeof fmtNum==='function'? fmtNum(v) : Number(v||0).toLocaleString());
const _curMonthLabel = ()=>{
  try {
    const d = new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Manila'}));
    return d.toLocaleDateString('en-US',{month:'long'}) + ' ' + d.getFullYear();
  } catch(e){ return 'This Month'; }
};
const _fmtDateShort = (d)=>{ try{ return (typeof fmtDateShort==='function')? fmtDateShort(d) : String(d).slice(5); }catch(e){ return String(d); } };
const _fmtTime = (t)=>{ try{ return (typeof fmtTime==='function')? fmtTime(t) : ''; }catch(e){ return ''; } };

// ── Net income helpers ────────────────────────────────────────────
// Net = Harvested Spawn + Subscriber Collections - Daily Expense - Admin Expense.
// Telegram Sales and Spawn Cloud are sales figures for money not yet harvested,
// so they are shown as cards but MUST NOT be added to net (would double-count).
// Since 2026-12-08 the Net Income figure comes from SPAWN Finance → Books (books_month / books_prev):
// Income = cash handed in + subscriber payments + other; Expense = Daily + Admin expense books. One number everywhere.
function _expTotal(ov){
  const b = ov.books_month; if (b) return Number(b.expense||0);
  return Number(ov.exp_daily_month||0) + Number(ov.exp_admin_month||0);
}
function _netTotal(ov){
  const b = ov.books_month; if (b) return Number(b.net||0);
  return Number(ov.harvest_month||0) + Number(ov.sub_month||0) - _expTotal(ov);
}
function _netCardHtml(ov, mlbl){
  const net = _netTotal(ov);
  const pos = net >= 0;
  const col = pos ? BRAND.teal : BRAND.red;
  const b = ov.books_month;
  const sub = b ? `Books: income ${_php(b.income)} &minus; expense ${_php(b.expense)}`
                : `Harvest + Subscribers &minus; expense: ${_php(ov.harvest_month)} + ${_php(ov.sub_month)} &minus; ${_php(_expTotal(ov))}`;
  return `
    <div class="stat" style="border-bottom-color:${col};border-width:0 0 3px 0;background:linear-gradient(135deg,rgba(2,136,103,.05),rgba(2,90,198,.05))" title="${b?'From SPAWN Finance Books. Income = cash handed in + subscriber payments + other. Expense = Daily + Admin expense books.':'Harvest + Subscriber - Daily - Admin.'}">
      <div class="sl" style="font-weight:800">Net Income &middot; ${mlbl}</div>
      <div class="sv" style="color:${col}">${_php(net)}</div>
      <div style="font-size:9px;color:var(--mu);margin-top:1px;font-weight:600">${sub}</div>
    </div>`;
}

function overviewRender(ov, data) {
  const stats = (data && data.stats) || {};
  // 2026-10-31: during a refresh stats can be empty for a moment — keep the last known count instead of flashing 0
  const hackedCnt = (stats.suspicious_count != null) ? (window._lastHackedCnt = stats.suspicious_count) : (window._lastHackedCnt || 0);
  const _MLBL = _curMonthLabel();

  // ── Stat cards: TG month · Harvest month · TG today · Harvest today · Suspicious ──
  document.getElementById("dash-stats").innerHTML = `
    <div class="stat" style="border-bottom-color:${BRAND.blue};cursor:pointer" onclick="anlGoto('tg')" title="View Telegram analytics">
      <div class="sl">Telegram Sales &middot; ${_MLBL}</div>
      <div class="sv" style="color:${BRAND.blue}">${_php(ov.tg_month)}</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.teal};cursor:pointer" onclick="anlGoto('harvest')" title="View harvested spawn analytics">
      <div class="sl">🪙 Harvested Spawn &middot; ${_MLBL}</div>
      <div class="sv" style="color:${BRAND.teal}">${_php(ov.harvest_month)}</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.gold};cursor:pointer" onclick="anlGoto('tg')" title="View Telegram analytics">
      <div class="sl">Telegram Sales · Today</div>
      <div class="sv" style="color:#B47F00">${_php(ov.tg_today)}</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.teal};cursor:pointer" onclick="showTodayHarvestPopup()" title="Today's harvest breakdown">
      <div class="sl">🪙 Harvest Spawn · Today</div>
      <div class="sv" style="color:${BRAND.teal}">${_php(ov.harvest_today)}</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.purple};cursor:pointer" onclick="showP('spawncloud')" title="Spawn Cloud coin income this month">
      <div class="sl">Spawn Cloud &middot; ${_MLBL}</div>
      <div class="sv" style="color:${BRAND.purple}">${_php(ov.cloud_month)}</div>
      <div style="font-size:9px;color:var(--mu);margin-top:1px;font-weight:600">${_fmtNum(ov.cloud_machines||0)} machines &middot; ${_php(ov.cloud_today)} today</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.red};border-color:rgba(223,26,53,.15);cursor:pointer" onclick="showP('suspicious')">
      <div class="sl" style="color:${BRAND.red}">Suspicious Txns · all time</div>
      <div class="sv" style="color:${BRAND.red}">${_fmtNum(hackedCnt)}</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.sky};cursor:pointer" onclick="showP('subscribers')" title="Subscriber payments received this month">
      <div class="sl">📶 Subscriber Collections &middot; ${_MLBL}</div>
      <div class="sv" style="color:${BRAND.sky}">${_php(ov.sub_month)}</div>
      <div style="font-size:9px;color:var(--mu);margin-top:1px;font-weight:600">${_fmtNum(ov.sub_count_month||0)} payments &middot; ${_php(ov.sub_today)} today</div>
    </div>
    <div class="stat" style="border-bottom-color:${BRAND.magenta};cursor:pointer" onclick="showP('reports')" title="Expenses this month by book">
      <div class="sl">Expenses &middot; ${_MLBL}</div>
      <div class="sv" style="color:${BRAND.magenta}">${_php(_expTotal(ov))}</div>
      <div style="font-size:9px;color:var(--mu);margin-top:1px;font-weight:600">Daily ${_php(ov.exp_daily_month)} &middot; Admin ${_php(ov.exp_admin_month)}</div>
    </div>
    ${_netCardHtml(ov, _MLBL)}`;

  // ── Last month strip + collector performance ──
  try { lastMonthRender(ov); } catch(e){ console.warn('lastMonthRender', e); }
  try { _CP_DATA = ov.collector_perf || []; cpRender(); } catch(e){ console.warn('cpRender', e); }

  // nav badge + alert
  const nb = document.getElementById("nav-sus-badge");
  if (nb) { nb.textContent = hackedCnt > 0 ? hackedCnt : ""; nb.style.display = hackedCnt > 0 ? "" : "none"; }
  const alertEl = document.getElementById("suspicious-alert");
  if (alertEl) {
    if (hackedCnt > 0) {
      alertEl.style.display = "flex";
      const ad=document.getElementById("alert-detail"); if(ad) ad.textContent = `${hackedCnt} suspicious transactions detected`;
      const sc=document.getElementById("susp-count"); if(sc) sc.textContent = hackedCnt;
    } else alertEl.style.display = "none";
  }

  // ── 7-day trend: Telegram sales only ──
  const trend = ov.tg_trend || [];
  const tLabels = trend.map(r => _fmtDateShort(r.date));
  const tData = trend.map(r => parseFloat(r.tg_sales || 0));
  const tEl = document.getElementById("trend-chart");
  if (tEl) {
    if (_overviewChart) { _overviewChart.destroy(); _overviewChart = null; }
    Chart.getChart(tEl)?.destroy();
    _overviewChart = new Chart(tEl.getContext("2d"), {
      type: "line",
      data: { labels: tLabels, datasets: [{ data: tData, borderColor: BRAND.blue, backgroundColor: "rgba(2,90,198,.10)", tension: 0.4, fill: true, pointRadius: 3, pointBackgroundColor: BRAND.blue }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { ticks: { font: { size: 9 } } }, y: { ticks: { font: { size: 9 }, callback: v => "₱" + (v >= 1000 ? (v/1000).toFixed(0)+"K" : v) } } } }
    });
  }

  // ── Spawn share by group (this month) — bar chart ──
  const groups = ov.harvest_by_group || [];
  const aEl = document.getElementById("area-chart");
  if (aEl) {
    if (_areaChart) { _areaChart.destroy(); _areaChart = null; }
    Chart.getChart(aEl)?.destroy();
    _areaChart = new Chart(aEl.getContext("2d"), {
      type: "bar",
      data: { labels: groups.map(g => g.grp), datasets: [{ data: groups.map(g => parseFloat(g.spawn || 0)), backgroundColor: groups.map((g,i)=>BRAND_SERIES[i%BRAND_SERIES.length]), borderRadius:4 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { ticks: { font: { size: 8 } }, grid:{display:false} }, y: { ticks: { font: { size: 9 }, callback: v => "₱" + (v >= 1000 ? (v/1000).toFixed(0)+"K" : v) } } } }
    });
  }

  // ── group grid (replaces area grid) ──
  const gGrid = document.getElementById("area-grid");
  if (gGrid) {
    const ICONS = { Dipolog:"🏙", Dapitan:"🌊", Sindangan:"🏝", Polanco:"🌿", Roxas:"🌺", "Pre-v3 / Admin":"🗂" };
    gGrid.innerHTML = groups.map((g,i) => `
      <div class="area-card" style="border-left:3px solid ${BRAND_SERIES[i%BRAND_SERIES.length]};cursor:pointer" onclick="showGroupVendosPopup('${g.grp.replace(/'/g,"\\'")}')" title="View ${g.grp} vendos">
        <div style="font-size:16px">${ICONS[g.grp]||"📍"}</div>
        <div style="font-size:10px;font-weight:700;color:var(--tx)">${g.grp}</div>
        <div style="font-size:11px;font-weight:700;color:${BRAND.teal}">${_php(g.spawn)}</div>
      </div>`).join("");
  }
  // ── spawn-by-group list (today-strip column) ──
  const strip = document.getElementById("today-strip");
  if (strip) {
    const gTot = groups.reduce((s,g)=>s+Number(g.spawn||0),0)||1;
    strip.innerHTML = groups.map((g,i)=>`
      <div style="padding:4px 0;border-bottom:1px solid #f0f4ff;">
        <div style="display:flex;justify-content:space-between;font-size:11px;">
          <span style="color:var(--tx);font-weight:600;">${g.grp}</span>
          <span style="font-weight:700;color:${BRAND.teal};">${_php(g.spawn)}</span>
        </div>
        <div style="height:5px;background:#eef2ff;border-radius:3px;margin-top:3px;overflow:hidden;">
          <div style="height:100%;width:${Math.round(Number(g.spawn||0)/gTot*100)}%;background:${BRAND_SERIES[i%BRAND_SERIES.length]};"></div>
        </div>
      </div>`).join("");
  }

  // ── telegram-sales-by-group list ──
  const tgGroups = ov.tg_by_group || [];
  const tgStrip = document.getElementById("tg-group-strip");
  if (tgStrip) {
    const tTot = tgGroups.reduce((s,g)=>s+Number(g.tg_sales||0),0)||1;
    tgStrip.innerHTML = tgGroups.map((g,i)=>`
      <div style="padding:4px 0;border-bottom:1px solid #f0f4ff;">
        <div style="display:flex;justify-content:space-between;font-size:11px;">
          <span style="color:var(--tx);font-weight:600;">${g.grp}</span>
          <span style="font-weight:700;color:${BRAND.blue};">${_php(g.tg_sales)}</span>
        </div>
        <div style="height:5px;background:#eef2ff;border-radius:3px;margin-top:3px;overflow:hidden;">
          <div style="height:100%;width:${Math.round(Number(g.tg_sales||0)/tTot*100)}%;background:${BRAND_SERIES[i%BRAND_SERIES.length]};"></div>
        </div>
      </div>`).join("");
  }

  // ── Top 10 strongest / weakest by this month's spawn share ──
  const top = ov.top_spawn || [], bot = ov.bottom_spawn || [];
  const mkRow = (v,i,low) => `
    <div style="display:flex;align-items:center;gap:9px;padding:8px 9px 8px 5px;border-bottom:1px solid #f1f5f9;">
      <div style="width:22px;text-align:center;font-weight:800;font-size:13px;color:${low?BRAND.red:BRAND.gold};">${i+1}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:600;color:var(--tx);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${v.vendo||'—'}</div>
        <div style="font-size:10px;color:var(--mu);">${v.area||''}</div>
      </div>
      <div style="font-weight:800;font-size:14px;color:${low?BRAND.red:BRAND.teal};white-space:nowrap;">${_php(v.spawn)}</div>
    </div>`;
  const th=document.getElementById("top10-high"); if(th) th.innerHTML = top.map((v,i)=>mkRow(v,i,false)).join("") || '<div style="padding:10px;color:var(--mu);font-size:11px;">No data</div>';
  const tl=document.getElementById("top10-low");  if(tl) tl.innerHTML = bot.map((v,i)=>mkRow(v,i,true)).join("") || '<div style="padding:10px;color:var(--mu);font-size:11px;">No data</div>';

  // ── Live feed is owned by refreshRecentTxns() (map.js, own 10s poller) ──
  // Do NOT render recent-txns here — kick the dedicated live-feed refresh instead.
  if (typeof refreshRecentTxns === 'function') { try { refreshRecentTxns(); } catch(e){} }
  const susp = (data && data.suspicious) || [];
  const ssb=document.getElementById("suspicious-sidebar");
  if(ssb) ssb.innerHTML = susp.slice(0, 10).map(h => `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;padding:7px 0;border-bottom:1px solid #fee2e2">
      <span style="color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0">${h.vendo||"—"}</span>
      <span style="color:${BRAND.red};font-weight:700;white-space:nowrap;font-size:13px">${_fmtNum(h.txn_count)} skip</span>
    </div>`).join("") || '<div style="font-size:11px;color:var(--mu);padding:8px">No suspicious transactions</div>';
}

// Retained as a harmless stub — live feed is owned by refreshRecentTxns() in map.js.
function overviewRenderRecent(recent) { /* no-op: do not overwrite the live feed */ }

// ── Navigate to Analytics with a specific view (tg | harvest) ──
function anlGoto(view){
  try { _anlView = view; } catch(e){ window._anlView = view; }
  showP('analytics', document.querySelector('[data-panel=analytics]'));
}

// ── Popup: today's harvests with spawn share, grouped by group ──
async function showTodayHarvestPopup(){
  const old=document.getElementById('th-modal'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='th-modal';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
  ov.innerHTML=`<div style="background:#fff;border-radius:16px;max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.4);overflow:hidden;">
    <div style="background:linear-gradient(135deg,#C01176,#311A8E);color:#fff;padding:16px 20px;display:flex;align-items:center;gap:12px;">
      <div style="font-size:17px;font-weight:800;">💰 Today's Harvest — Spawn Share</div>
      <span style="flex:1"></span>
      <button onclick="document.getElementById('th-modal').remove()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>
    </div>
    <div id="th-body" style="overflow-y:auto;flex:1;padding:14px 16px;background:#fbfcff;"><div style="padding:24px;text-align:center;color:#6b7280;font-size:13px;">Loading…</div></div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) ov.remove(); });
  document.body.appendChild(ov);
  try{
    const base=(typeof _SB!=='undefined'?_SB:SB_URL);
    const hdr=(typeof _HDR!=='undefined'?_HDR:{apikey:'gw',Authorization:'Bearer gw','Content-Type':'application/json','x-spawn-gw':'1'});
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}); // YYYY-MM-DD Manila
    const r=await fetch(`${base}/rest/v1/harvests?harvest_date=eq.${today}&select=sheet_name,tg_name,vendo_name,area,route_code,coins_total,spawn_share,collector&order=spawn_share.desc`,{headers:hdr});
    const rows=await r.json();
    const body=document.getElementById('th-body');
    if(!Array.isArray(rows)||!rows.length){ body.innerHTML='<div style="padding:24px;text-align:center;color:#6b7280;font-size:13px;">No harvests recorded today.</div>'; return; }
    const grp=(rc)=>{ rc=(rc||'').toUpperCase();
      if(['GRP-A1','GRP-A2','GRP-A3'].includes(rc)) return 'Dipolog';
      if(['GRP-B1','GRP-B2','GRP-B3'].includes(rc)) return 'Dapitan';
      if(rc==='GRP-A4') return 'Sindangan'; if(rc==='GRP-A5') return 'Polanco'; if(rc==='GRP-A6') return 'Roxas';
      return 'Other'; };
    const groups={};
    rows.forEach(h=>{ const g=grp(h.route_code); (groups[g]=groups[g]||[]).push(h); });
    const grand=rows.reduce((s,h)=>s+Number(h.spawn_share||0),0);
    const order=Object.keys(groups).sort((a,b)=>groups[b].reduce((s,h)=>s+Number(h.spawn_share||0),0)-groups[a].reduce((s,h)=>s+Number(h.spawn_share||0),0));
    let H=`<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px;padding:10px 14px;background:linear-gradient(135deg,#028867,#025AC6);color:#fff;border-radius:10px;">
      <span style="font-size:12px;font-weight:600;">${rows.length} harvests today</span>
      <span style="font-size:20px;font-weight:800;">${_php(grand)}</span></div>`;
    order.forEach(g=>{
      const items=groups[g];
      const gt=items.reduce((s,h)=>s+Number(h.spawn_share||0),0);
      H+=`<div style="margin-bottom:12px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
        <div style="background:#eef2ff;padding:8px 12px;display:flex;justify-content:space-between;align-items:center;">
          <span style="font-weight:800;color:#311A8E;font-size:13px;">${g}</span>
          <span style="font-weight:800;color:#028867;font-size:13px;">${_php(gt)}</span>
        </div>
        <div>` + items.map(h=>{
          const nm=h.sheet_name||h.tg_name||h.vendo_name||'(unnamed)';
          return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 12px;border-top:1px solid #f1f5f9;font-size:12px;">
            <div style="min-width:0;"><div style="font-weight:600;color:#111827;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${nm}</div>
              <div style="font-size:9px;color:#9ca3af;">${h.area||''}${h.collector?' · '+h.collector:''}</div></div>
            <div style="text-align:right;white-space:nowrap;margin-left:10px;">
              <div style="font-weight:800;color:#028867;">${_php(h.spawn_share)}</div>
              <div style="font-size:9px;color:#6b7280;">coins ${_php(h.coins_total)}</div></div>
          </div>`; }).join('') + `</div></div>`;
    });
    body.innerHTML=H;
  }catch(e){ const body=document.getElementById('th-body'); if(body) body.innerHTML='<div style="padding:24px;text-align:center;color:#dc2626;font-size:12px;">Error: '+(e&&e.message||e)+'</div>'; }
}

// ── Popup: vendos in a group with their spawn share (this month) ──
const _GRP_ROUTES = {
  'Dipolog':['GRP-A1','GRP-A2','GRP-A3'],
  'Dapitan':['GRP-B1','GRP-B2','GRP-B3'],
  'Sindangan':['GRP-A4'],
  'Polanco':['GRP-A5'],
  'Roxas':['GRP-A6']
};
async function showGroupVendosPopup(grp){
  const old=document.getElementById('gv-modal'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='gv-modal';
  ov.style.cssText='position:fixed;inset:0;background:rgba(17,10,60,.55);backdrop-filter:blur(3px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
  const ICONS={Dipolog:'🏙',Dapitan:'🌊',Sindangan:'🏝',Polanco:'🌿',Roxas:'🌺'};
  ov.innerHTML=`<div style="background:#fff;border-radius:16px;max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.4);overflow:hidden;">
    <div style="background:linear-gradient(135deg,#028867,#025AC6);color:#fff;padding:16px 20px;display:flex;align-items:center;gap:12px;">
      <div style="font-size:22px;">${ICONS[grp]||'📍'}</div>
      <div><div style="font-size:18px;font-weight:800;">${grp}</div><div style="font-size:11px;opacity:.85;">Vendos · Spawn Share (this month)</div></div>
      <span style="flex:1"></span>
      <button onclick="document.getElementById('gv-modal').remove()" style="background:rgba(255,255,255,.2);border:none;color:#fff;width:30px;height:30px;border-radius:8px;font-size:17px;cursor:pointer;font-family:inherit;">✕</button>
    </div>
    <div style="padding:8px 14px;border-bottom:1px solid #f1f5f9;background:#fbfcff;">
      <input id="gv-search" oninput="_gvFilter(this.value)" placeholder="🔍 Search vendo…" style="width:100%;padding:7px 10px;border:1px solid #e5e7eb;border-radius:8px;font-size:12px;font-family:inherit;outline:none;">
    </div>
    <div id="gv-body" style="overflow-y:auto;flex:1;padding:6px 14px 14px;background:#fbfcff;"><div style="padding:24px;text-align:center;color:#6b7280;font-size:13px;">Loading…</div></div>
  </div>`;
  ov.addEventListener('click',e=>{ if(e.target===ov) ov.remove(); });
  document.body.appendChild(ov);
  try{
    const base=(typeof _SB!=='undefined'?_SB:SB_URL);
    const hdr=(typeof _HDR!=='undefined'?_HDR:{apikey:'gw',Authorization:'Bearer gw','Content-Type':'application/json','x-spawn-gw':'1'});
    const routes=_GRP_ROUTES[grp]||[];
    // build route_code filter (in.(GRP-A1,GRP-A2,...))
    const inList = routes.length ? `&route_code=in.(${routes.join(',')})` : '';
    // this month start
    const now=new Date(); const mStart=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-01';
    const r=await fetch(`${base}/rest/v1/harvests?harvest_date=gte.${mStart}${inList}&select=sheet_name,tg_name,vendo_name,coins_total,spawn_share,harvest_date,collector&order=spawn_share.desc&limit=1000`,{headers:hdr});
    const rows=await r.json();
    const body=document.getElementById('gv-body');
    if(!Array.isArray(rows)||!rows.length){ body.innerHTML='<div style="padding:24px;text-align:center;color:#6b7280;font-size:13px;">No harvests this month for '+grp+'.</div>'; return; }
    // aggregate by vendo (a vendo may be harvested multiple times in the month)
    const agg={};
    rows.forEach(h=>{ const nm=h.sheet_name||h.tg_name||h.vendo_name||'(unnamed)';
      if(!agg[nm]) agg[nm]={name:nm,spawn:0,coins:0,count:0,last:h.harvest_date};
      agg[nm].spawn+=Number(h.spawn_share||0); agg[nm].coins+=Number(h.coins_total||0); agg[nm].count++;
      if(h.harvest_date>agg[nm].last) agg[nm].last=h.harvest_date;
    });
    window._gvRows=Object.values(agg).sort((a,b)=>b.spawn-a.spawn);
    _gvRender(window._gvRows, grp);
  }catch(e){ const body=document.getElementById('gv-body'); if(body) body.innerHTML='<div style="padding:24px;text-align:center;color:#dc2626;font-size:12px;">Error: '+(e&&e.message||e)+'</div>'; }
}
function _gvRender(list, grp){
  const body=document.getElementById('gv-body'); if(!body) return;
  const total=list.reduce((s,v)=>s+v.spawn,0);
  let H=`<div style="display:flex;justify-content:space-between;align-items:baseline;margin:8px 0 10px;padding:9px 12px;background:linear-gradient(135deg,#028867,#025AC6);color:#fff;border-radius:10px;">
    <span style="font-size:12px;font-weight:600;">${list.length} vendos</span>
    <span style="font-size:19px;font-weight:800;">${_php(total)}</span></div>`;
  H+=list.map((v,i)=>`
    <div style="display:flex;align-items:center;gap:8px;padding:7px 4px;border-bottom:1px solid #f1f5f9;">
      <div style="width:20px;text-align:center;font-weight:800;font-size:12px;color:#94a3b8;">${i+1}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:600;color:#111827;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${v.name}</div>
        <div style="font-size:9px;color:#9ca3af;">${v.count} harvest${v.count!==1?'s':''} · last ${v.last||'—'}</div>
      </div>
      <div style="text-align:right;white-space:nowrap;">
        <div style="font-weight:800;font-size:13px;color:#028867;">${_php(v.spawn)}</div>
        <div style="font-size:9px;color:#6b7280;">coins ${_php(v.coins)}</div>
      </div>
    </div>`).join('');
  body.innerHTML=H;
}
function _gvFilter(q){
  q=(q||'').toLowerCase();
  const list=(window._gvRows||[]).filter(v=>v.name.toLowerCase().includes(q));
  _gvRender(list);
}


// ── Front-page Overdue Vendos + System Check ───────────────────────────────
// Both read one RPC each; fired from overviewLoad so they never block the
// main render. Failures degrade to a dash, never an exception.
const OVD_COLORS = { '31–60d':'#FFB725', '61–90d':'#C01176', '91–180d':'#DF1A35', '180d+':'#8B0F22', 'never':'#311A8E' };

async function _sysRpc(fn){
  const base = (typeof _SB!=='undefined'?_SB:'https://cviraqfhphhsonjmrtvu.supabase.co');
  const hdr  = (typeof _HDR!=='undefined'?_HDR:{apikey:'gw','Content-Type':'application/json','x-spawn-gw':'1'});
  const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method:'POST', headers:hdr, body:'{}' });
  if(!r.ok) throw new Error(await r.text());
  let j = await r.json();
  if (Array.isArray(j) && j.length===1 && (Array.isArray(j[0]) || typeof j[0]==='object')) j = j[0];
  if (j && j[fn]) j = j[fn];
  return j;
}

function _ago(ts){
  if(!ts) return '—';
  const t = (typeof ts==='string' && !/[zZ]|[+-]\d\d:?\d\d$/.test(ts)) ? new Date(ts.replace(' ','T')+'+08:00') : new Date(ts);
  const mins = Math.max(0, Math.round((Date.now()-t.getTime())/60000));
  if (mins < 60) return mins + 'm ago';
  if (mins < 1440) return Math.round(mins/60) + 'h ago';
  return Math.round(mins/1440) + 'd ago';
}
function _fresh(ts, okMins){
  if(!ts) return false;
  const t = (typeof ts==='string' && !/[zZ]|[+-]\d\d:?\d\d$/.test(ts)) ? new Date(ts.replace(' ','T')+'+08:00') : new Date(ts);
  return (Date.now()-t.getTime())/60000 <= okMins;
}

async function overdueCardLoad(){
  const el = document.getElementById('ovd-body'); if(!el) return;
  try{
    const d = await _sysRpc('spawn_overdue_by_group');
    const gs = (d && d.groups) || [];
    const tEl = document.getElementById('ovd-total');
    if(tEl) tEl.textContent = _fmtNum(d.total_overdue) + ' of ' + _fmtNum(d.total_active) + ' on route';
    const max = Math.max(1, ...gs.map(g=>Number(g.overdue||0)));
    el.innerHTML = gs.map(g=>{
      const n = Number(g.overdue||0), pct = Number(g.pct||0), un = Number(g.gid) === -1;
      const c = un ? '#DF1A35' : (pct>=50 ? '#C01176' : pct>=30 ? '#FFB725' : '#028867');
      const oldest = g.oldest_days!=null ? (' · oldest '+_fmtNum(g.oldest_days)+'d') : '';
      return '<div onclick="event.stopPropagation();ovdOpen('+g.gid+')" title="'+(g.area||'')+' · '
        + _fmtNum(g.total)+' active'+oldest+'" style="display:flex;align-items:center;gap:9px;margin-bottom:8px;font-size:13px;cursor:pointer">'
        + '<span style="width:126px;flex-shrink:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:'
        +   (un?'#DF1A35':'var(--tx)')+';font-weight:'+(un?'700':'600')+'">'+g.label+'</span>'
        + '<span style="flex:1;height:10px;background:#eef1f5;border-radius:5px;overflow:hidden">'
        +   '<span style="display:block;height:100%;border-radius:5px;width:'+Math.round(n/max*100)+'%;background:'+c+'"></span>'
        + '</span>'
        + '<span style="width:60px;text-align:right;font-weight:700;font-size:14px">'+_fmtNum(n)
        +   '<span style="color:var(--mu);font-weight:400;font-size:11px"> '+pct+'%</span></span></div>';
    }).join('');
  }catch(e){
    el.innerHTML = '<div style="padding:14px;color:var(--mu);font-size:11px">Overdue unavailable</div>';
    console.warn('overdueCardLoad', e && e.message);
  }
}

// Jump to Harvest -> Overdue. Harvest JS loads late, so wait for it if needed.
function ovdOpen(gid){
  if (typeof ensureHarvestJs === 'function') ensureHarvestJs();
  showP('harvest', document.querySelector('[data-panel="harvest"]'));
  let tries = 0;
  (function go(){
    if (typeof hvNewTab === 'function') {
      hvNewTab('overdue', document.getElementById('hbtn-overdue'));
      if (gid != null && gid !== -1 && typeof window.ovdFocusGroup === 'function') window.ovdFocusGroup(gid);
    } else if (tries++ < 40) setTimeout(go, 100);
  })();
}

async function systemCheckLoad(){
  const el = document.getElementById('sys-body'); if(!el) return;
  try{
    const d = await _sysRpc('spawn_system_check');
    const row = (ok,label,val)=>
      '<div style="display:flex;align-items:center;gap:9px;font-size:13px;padding:8px 0;border-bottom:1px solid var(--bd)">'
      + '<span style="width:9px;height:9px;border-radius:50%;flex-shrink:0;background:'+(ok?'#028867':'#DF1A35')+'"></span>'
      + '<span style="flex:1;color:var(--mu)">'+label+'</span>'
      + '<span style="font-weight:700;color:'+(ok?'inherit':'#DF1A35')+'">'+val+'</span></div>';
    el.innerHTML =
        row(_fresh(d.tg_last,60),    'Telegram feed',      _fmtNum(d.tg_vendos)+' vendos · '+_ago(d.tg_last))
      + row(_fresh(d.mt_last,15),    'MikroTik poller',    _fmtNum(d.mt_routers)+' routers · '+_ago(d.mt_last))
      + row(!d.cloud_error && _fresh(d.cloud_last,30), 'Spawn Cloud sync', _fmtNum(d.cloud_devices)+' devices · '+_ago(d.cloud_last))
      + row(true,                    'Harvests today',     _fmtNum(d.harvests_today))
      + row(Number(d.open_jobs)===0, 'Open job orders',    _fmtNum(d.open_jobs))
      + row(false,                   'Unreconcilable',     _fmtNum(d.unmatched)+' this month');
    const w = document.getElementById('sys-when'); if(w) w.textContent = 'live';
  }catch(e){
    el.innerHTML = '<div style="padding:14px;color:var(--mu);font-size:11px">System check unavailable</div>';
    console.warn('systemCheckLoad', e && e.message);
  }
}

// ══════════════════════════════════════════════════════════════
// LAST MONTH SUMMARY STRIP  +  COLLECTOR PERFORMANCE
// ══════════════════════════════════════════════════════════════
const CP_AREA_COLORS = {
  'Dipolog':'#025AC6', 'Dapitan':'#028867', 'Sindangan':'#C01176',
  'Polanco':'#FFB725', 'Roxas':'#311A8E', 'Minaog':'#0EA5E9',
  'Sinaman':'#DF1A35', 'Mix Areas':'#7F77DD', 'Pre-v3 / Admin':'#94a3b8'
};
const _cpColor = (g)=> CP_AREA_COLORS[g] || '#94a3b8';

function _cpShort(v){
  const n = Number(v||0);
  if (Math.abs(n) >= 1000000) return '\u20B1' + (n/1000000).toFixed(2) + 'M';
  if (Math.abs(n) >= 1000)    return '\u20B1' + Math.round(n/1000) + 'K';
  return '\u20B1' + Math.round(n);
}

function lastMonthRender(ov){
  const el = document.getElementById('lastmonth-strip');
  if (!el) return;
  const bp = ov.books_prev;
  const expTot = bp ? Number(bp.expense||0) : Number(ov.prev_exp_daily||0) + Number(ov.prev_exp_admin||0);
  const expDaily = bp ? bp.exp_daily : ov.prev_exp_daily, expAdmin = bp ? bp.exp_admin : ov.prev_exp_admin;
  // Net Income comes from SPAWN Finance → Books when available (income − expense, one number everywhere).
  const net    = bp ? Number(bp.net||0) : Number(ov.prev_harvest||0) + Number(ov.prev_sub||0) - expTot;
  const cell = (label, value, color, sub) =>
      '<div style="background:#f7f9fc;border-radius:8px;border-bottom:3px solid '+color+';padding:8px 10px;">'
    +   '<div style="font-size:9px;color:var(--mu);font-weight:700;text-transform:uppercase;letter-spacing:.3px;line-height:1.3">'+label+'</div>'
    +   '<div style="font-size:16px;font-weight:800;color:'+color+';margin-top:2px">'+value+'</div>'
    +   (sub ? '<div style="font-size:9px;color:var(--mu);margin-top:1px;font-weight:600">'+sub+'</div>' : '')
    + '</div>';

  el.innerHTML =
      '<div style="background:#fff;border:1px solid #e6ecf5;border-radius:9px;padding:10px 12px;">'
    +   '<div style="display:flex;align-items:center;gap:8px;margin-bottom:9px;">'
    +     '<span style="font-size:12px;font-weight:800;letter-spacing:.5px;color:var(--mu);text-transform:uppercase">Last Month Summary</span>'
    +     '<span style="background:#eef2ff;color:'+BRAND.purple+';font-size:15px;font-weight:800;padding:4px 14px;border-radius:20px;letter-spacing:.2px">'+(ov.prev_label||'')+'</span>'
    +     '<span style="flex:1"></span>'
    +     '<span style="font-size:9px;color:var(--mu);font-weight:600">1\u2013'+(ov.prev_days||'')+' \u00B7 full month closed</span>'
    +   '</div>'
    +   '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px;">'
    +     cell('Telegram Sales', _php(ov.prev_tg), BRAND.blue)
    +     cell('🪙 Harvested Spawn', _php(ov.prev_harvest), BRAND.teal)
    +     cell('Spawn Cloud', _php(ov.prev_cloud), BRAND.purple)
    +     cell('📶 Subscriber Collections', _php(ov.prev_sub), BRAND.sky)
    +     cell('Suspicious Txns', _fmtNum(ov.prev_sus_cnt), BRAND.red, _php(ov.prev_sus_amt))
    +     cell('Expense', _php(expTot), BRAND.magenta,
             'Daily '+_cpShort(expDaily)+' \u00B7 Admin '+(Number(expAdmin||0)?_cpShort(expAdmin):'\u2014'))
    +     cell('Net Income', _php(net), net < 0 ? BRAND.red : '#0F6E56',
             bp ? 'Books: income '+_cpShort(bp.income)+' \u2212 expense '+_cpShort(bp.expense)+(bp.closed?' \u00B7 closed':'') : 'Harvest + Subscribers \u2212 expense')
    +   '</div>'
    + '</div>';
}

let _CP_DATA = [];
let _CP_MONTH = null;

window.cpSetMonth = function(v){ _CP_MONTH = v; cpRender(); };

function cpRender(){
  const el = document.getElementById('collector-perf');
  if (!el) return;
  const all = _CP_DATA || [];
  if (!all.length){
    el.innerHTML = '<div style="background:#fff;border:1px solid #e6ecf5;border-radius:9px;padding:14px;font-size:11px;color:var(--mu)">No collector harvest data yet.</div>';
    return;
  }
  const months = Array.from(new Set(all.map(r=>r.ym))).sort().reverse();
  // default = last month if present, else newest month with data
  if (!_CP_MONTH || months.indexOf(_CP_MONTH) === -1){
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth()-1, 1);
    const prevYm = prev.getFullYear()+'-'+String(prev.getMonth()+1).padStart(2,'0');
    _CP_MONTH = months.indexOf(prevYm) !== -1 ? prevYm : months[0];
  }
  const rows = all.filter(r=>r.ym === _CP_MONTH).sort((a,b)=>Number(b.spawn)-Number(a.spawn));
  const maxSpawn = Math.max.apply(null, rows.map(r=>Number(r.spawn)||0)) || 1;
  const totSpawn = rows.reduce((s,r)=>s+Number(r.spawn||0),0);
  const totHarv  = rows.reduce((s,r)=>s+Number(r.harvests||0),0);

  const MN = ['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const mLabel = (ym)=> MN[parseInt(ym.slice(5,7),10)] + ' ' + ym.slice(0,4);
  const opts = months.map(m=>'<option value="'+m+'"'+(m===_CP_MONTH?' selected':'')+'>'+mLabel(m)+'</option>').join('');

  // legend from the areas actually present this month
  const seen = [];
  rows.forEach(r=>(r.by_area||[]).forEach(a=>{ if(seen.indexOf(a.grp)===-1) seen.push(a.grp); }));
  const legend = seen.map(g=>
      '<span style="font-size:9px;color:var(--mu);font-weight:600;white-space:nowrap">'
    + '<i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:'+_cpColor(g)+';vertical-align:0;margin-right:4px"></i>'+g+'</span>').join('');

  const bar = (r)=>{
    const tot = Number(r.spawn)||1;
    const scale = (Number(r.spawn)||0)/maxSpawn*100;
    const segs = (r.by_area||[]).map(a=>
        '<div title="'+a.grp+' \u2014 '+_php(a.spawn)+' \u00B7 '+_fmtNum(a.n)+' harvests" '
      + 'style="width:'+(Number(a.spawn)/tot*100)+'%;background:'+_cpColor(a.grp)+'"></div>').join('');
    return '<div style="width:'+scale.toFixed(1)+'%;min-width:2%;display:flex;height:24px;border-radius:5px;overflow:hidden">'+segs+'</div>';
  };

  el.innerHTML =
      '<div style="background:#fff;border:1px solid #e6ecf5;border-radius:9px;padding:10px 12px;">'
    +   '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">'
    +     '<span style="font-size:12px;font-weight:800;letter-spacing:.5px;color:var(--mu);text-transform:uppercase">Collector Performance</span>'
    +     '<select onchange="cpSetMonth(this.value)" style="font-family:inherit;font-size:15px;font-weight:800;color:'+BRAND.purple+';background:#eef2ff;border:none;border-radius:20px;padding:4px 12px;cursor:pointer">'+opts+'</select>'
    +     '<span style="flex:1"></span>'
    +     '<span style="font-size:9px;color:var(--mu);font-weight:600">'+_php(totSpawn)+' spawn \u00B7 '+_fmtNum(totHarv)+' harvests</span>'
    +   '</div>'
    +   '<div style="display:flex;flex-wrap:wrap;gap:9px;margin-bottom:10px">'+legend+'</div>'
    +   rows.map(r=>
          '<div style="display:flex;align-items:center;gap:10px;margin-bottom:9px">'
        +   '<div style="width:76px;flex:none">'
        +     '<div style="font-size:12px;font-weight:800;color:var(--tx)">'+r.collector+'</div>'
        +     '<div style="font-size:9px;color:var(--mu);font-weight:600">'+_fmtNum(r.harvests)+' \u00B7 '+_fmtNum(r.days)+' days</div>'
        +   '</div>'
        +   '<div style="flex:1;background:#f1f5f9;border-radius:5px;overflow:hidden">'+bar(r)+'</div>'
        +   '<div style="width:88px;flex:none;text-align:right">'
        +     '<div style="font-size:14px;font-weight:800;color:'+BRAND.teal+'">'+_php(r.spawn)+'</div>'
        +     '<div style="font-size:9px;color:var(--mu);font-weight:600">'+_php(r.avg_spawn)+' avg</div>'
        +   '</div>'
        + '</div>').join('')
    +   '<div style="border-top:1px solid #f0f4ff;padding-top:7px;font-size:9px;color:var(--mu);font-weight:600">Bar length = spawn share \u00B7 segments = area mix \u00B7 hover a segment for detail</div>'
    + '</div>';
}
