/* ════════════════════════════════════════════════════════════════════════
   HEALTH STRIP — TWO MORE LIGHTS (2026-12-28, owner: "add spawn vendo gc poller here the health status and the
   spawn fi sales also health is that possible?" — stage C of the 17:30 ask)
   Adds to the Health strip at the top of the dashboard, next to Telegram / Sheet bridge / pollers:
     • SpawnFi sales   — newest SpawnFi sale saved (v_spawnfi_feed_v2.newest_sale). Day (06–23): green <30 min,
                         amber <2 h, red ≥2 h; night: green <6 h, else amber. Red as well when the panel sync reports
                         an error or its last OK is over 30 min old. Tooltip: today's pesos and sales, sync last OK.
     • Vendo GC reader — the reader of the SPAWN VENDO group chat (spawn-fb-bridge ingest, fb_reader_status), through
                         the new view v_hq_fb_reader_v1: green <5 min since its last call, amber <15, red ≥15 or an
                         error state. Tooltip: state, version, items read / stored, newest SPAWN VENDO post.
   dash.0's healthLoad() redraws the strip every 2 min with innerHTML, so a MutationObserver puts the two chips back
   each time; this file fetches its own two rows every 2 min. Same chip markup as dash.0.
   Switch spawn_settings.hq_health_more (read through v_hq_switches_v1), default off → nothing runs.
   Test link while off: add ?healthmore=1 to the dashboard URL.
   Reads only: v_spawnfi_feed_v2 (already allowed by spawn-gw-admin), v_hq_fb_reader_v1 (needs the one ALLOW line of
   gateway v110 — until then the chip is grey "n/a" with the reason in its tooltip), v_hq_switches_v1.
   ════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const EVERY = 120 * 1000;
  const FORCED = /[?&]healthmore=1\b/.test(location.search);
  const COLOR = { green: '#16a34a', amber: '#d97706', red: '#dc2626', grey: '#94a3b8' };
  const st = { on: false, html: '', at: 0, timer: null, busy: false, obs: false };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hhmm = ts => { try { return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' }); } catch (e) { return '?'; } };
  const minsAgo = ts => ts ? (Date.now() - new Date(ts).getTime()) / 60000 : Infinity;
  const phHour = () => Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Manila' }));
  const level = (m, g, a) => m < g ? 'green' : m < a ? 'amber' : 'red';
  const php = n => '₱' + Math.round(Number(n) || 0).toLocaleString();
  const mins = m => m === Infinity ? 'never' : m < 60 ? Math.round(m) + ' min' : m < 48 * 60 ? (m / 60).toFixed(1) + ' h' : Math.round(m / 1440) + ' d';

  function chip(label, lvl, when, tip) {
    const c = COLOR[lvl] || COLOR.grey;
    return '<span class="hm-chip" title="' + esc(tip) + '" style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap">'
         + '<span style="width:9px;height:9px;border-radius:50%;background:' + c + ';display:inline-block"></span>'
         + '<b style="color:#334155">' + esc(label) + '</b><span style="color:' + c + ';font-weight:700">' + esc(when) + '</span></span>';
  }
  const sep = '<span class="hm-sep" style="color:#cbd5e1">·</span>';

  async function get(path) {
    const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
    if (!r.ok) { let t = ''; try { t = (await r.json()).error || ''; } catch (e) {} throw new Error('HTTP ' + r.status + (t ? ' · ' + t : '')); }
    return r.json();
  }

  async function spawnfiChip() {
    try {
      const f = (await get('v_spawnfi_feed_v2?select=newest_sale,last_ok_at,last_error,today_pesos,today_n&limit=1'))[0] || {};
      const ts = f.newest_sale, m = minsAgo(ts), h = phHour(), day = h >= 6 && h < 23;
      let lvl = !ts ? 'red' : day ? level(m, 30, 120) : (m < 360 ? 'green' : 'amber');
      const syncOld = minsAgo(f.last_ok_at) >= 30;
      if (f.last_error || syncOld) lvl = 'red';
      const tip = 'Newest SpawnFi sale saved' + (ts ? ' at ' + hhmm(ts) + ' (' + mins(m) + ' ago)' : ': none')
        + '. Today ' + php(f.today_pesos) + ' in ' + (Number(f.today_n) || 0).toLocaleString() + ' sales'
        + '. Panel sync last OK ' + (f.last_ok_at ? hhmm(f.last_ok_at) : 'never') + (syncOld ? ' — over 30 min ago' : '')
        + (f.last_error ? '. Sync error: ' + f.last_error : '')
        + '. Day (06–23): green <30 min, amber <2 h, red ≥2 h. Night: amber after 6 h.';
      return chip('SpawnFi sales', lvl, ts ? hhmm(ts) : 'no data', tip);
    } catch (e) { return chip('SpawnFi sales', 'grey', 'n/a', 'Could not read v_spawnfi_feed_v2: ' + e.message); }
  }

  async function readerChip() {
    try {
      const r = (await get('v_hq_fb_reader_v1?select=last_call_at,last_state,last_items,last_stored,total_calls,version,newest_vendo_post,newest_post&limit=1'))[0];
      if (!r) return chip('Vendo GC reader', 'red', 'no data', 'fb_reader_status has no row: the SPAWN VENDO group-chat reader has never reported.');
      const ts = r.last_call_at, m = minsAgo(ts);
      const bad = /error|fail|down|stopped/i.test(String(r.last_state || ''));
      const lvl = !ts ? 'red' : bad ? 'red' : level(m, 5, 15);
      const tip = 'Reader of the SPAWN VENDO group chat (spawn-fb-bridge ' + (r.version || '?') + '). Last call' + (ts ? ' at ' + hhmm(ts) + ' (' + mins(m) + ' ago)' : ': never')
        + ', state "' + (r.last_state || '?') + '", ' + (r.last_items == null ? '?' : r.last_items) + ' items read, ' + (r.last_stored == null ? '?' : r.last_stored) + ' stored'
        + '. Newest SPAWN VENDO post ' + (r.newest_vendo_post ? hhmm(r.newest_vendo_post) + ' (' + mins(minsAgo(r.newest_vendo_post)) + ' ago)' : 'none')
        + '; newest post in any group ' + (r.newest_post ? hhmm(r.newest_post) : 'none')
        + '. Green <5 min since its last call, amber <15 min, red ≥15 min or an error state.';
      return chip('Vendo GC reader', lvl, ts ? hhmm(ts) : 'no data', tip);
    } catch (e) {
      const gw = /not allowed/i.test(e.message);
      return chip('Vendo GC reader', 'grey', 'n/a', gw ? 'The gateway does not serve v_hq_fb_reader_v1 yet (spawn-gw-admin v110 not deployed).' : 'Could not read v_hq_fb_reader_v1: ' + e.message);
    }
  }

  async function tick() {
    if (!(st.on || FORCED) || st.busy || !window.__ADMIN_GW_TOKEN) return;
    st.busy = true;
    try {
      const [a, b] = await Promise.all([spawnfiChip(), readerChip()]);
      st.html = a + sep + b + sep;
      st.at = Date.now();
      place();
    } finally { st.busy = false; }
  }

  // Put the chips before the "checked HH:MM" span (the one pushed to the right), after dash.0's own chips.
  function place() {
    const strip = document.getElementById('health-strip');
    if (!strip || !st.html || !(st.on || FORCED)) return;
    strip.querySelectorAll('.hm-chip,.hm-sep,.hm-wrap').forEach(n => n.remove());
    const wrap = document.createElement('span');
    wrap.className = 'hm-wrap';
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:12px';
    wrap.innerHTML = st.html;
    // after the pollers, before the grey "no poller" note; else before the "checked" span pushed to the right
    const kids = [...strip.children];
    const tail = kids.find(n => /no MikroTik poller/i.test(n.getAttribute('title') || ''))
              || kids.find(n => /margin-left:\s*auto/.test(n.getAttribute('style') || ''));
    if (tail) strip.insertBefore(wrap, tail); else strip.appendChild(wrap);
  }

  function observe() {
    if (st.obs) return;
    const strip = document.getElementById('health-strip');
    if (!strip) return;
    st.obs = true;
    new MutationObserver(() => { if (st.html && !strip.querySelector('.hm-wrap')) place(); }).observe(strip, { childList: true });
  }

  async function readSwitch() {
    try {
      const r = await get('v_hq_switches_v1?select=key,value&key=eq.hq_health_more');
      st.on = !!(r && r[0] && String(r[0].value).toLowerCase() === 'on');
    } catch (e) { st.on = false; }
  }

  async function start() {
    if (!window.__ADMIN_GW_TOKEN) { setTimeout(start, 3000); return; }
    await readSwitch();
    observe();
    if (st.on || FORCED) { tick(); st.timer = setInterval(tick, EVERY); }
    else setTimeout(start, 5 * 60 * 1000);   // ask again every 5 min while the switch is off
  }

  window.__healthMore = { st, tick, place };
  setTimeout(start, 2500);
})();
