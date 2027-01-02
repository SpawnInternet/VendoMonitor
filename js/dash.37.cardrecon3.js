/* VENDO CARD → RECONCILIATION TAB, EASY-READ LAYOUT v3 (2027-01-02, hub stage 3)
   Owner (screenshot of the tab, 2027-01-02): "this is the one that I tell you to enhance" — easy to read, little scrolling.
   SAME ROWS, SAME FIGURES, SAME BUTTONS as dash.32 (which lifts them from the Recon tab's own renderer). This file writes
   nothing and computes no money: once dash.32 has painted, it
     1. puts a SUMMARY STRIP on top — the latest harvest's date, collector, coins, sales, gap and verdict, the last rounds'
        verdicts in a row (newest first) and how many rows are confirmed — so the answer shows before any scrolling;
     2. re-orders every harvest block: verdict + gap FIRST, then coins, then the income lines, then the buttons (✅ OK,
        💳 Account, undo, note) — the same rcConfirmRow / rcAccountRow / rcClearConfirm / rcSaveNote calls, one tap, no hunting;
     3. lines the numbers up in one column (tabular figures, right-aligned) and folds the long lane line into a hover title.
   Needs dash.32 active (switch hq_card_recon_v2 or ?cardrecon2=1). Own switch hq_card_recon_v3 (v_hq_switches_v1), default off;
   test link ?cardrecon2=1&cardrecon3=1. Off → the v2 layout is untouched. */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const FORCED = /[?&]cardrecon3=1\b/.test(location.search);
  const st = { on: false, installed: false };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const php = v => typeof _php === 'function' ? _php(v) : '₱' + Math.round(Number(v) || 0).toLocaleString();
  const WORD = { ok: ['OK', '#0f8c43', '#d9f7e4'], warn: ['Surplus', '#b45309', '#fef3c7'], alert: ['Short', '#DF1A35', '#fee2e2'], check: ['Checking', '#0369a1', '#e0f2fe'], paused: ['Paused', '#5b21b6', '#ede9fe'], nodata: ['No sales', '#3b5b8c', '#e8eef9'] };

  function css() {
    if (document.getElementById('cr3-css')) return;
    const c = document.createElement('style'); c.id = 'cr3-css';
    c.textContent = [
      '.cr3 .cr2-head{grid-template-columns:190px 150px 130px 120px 220px minmax(220px,1fr);}',
      '.cr3 .cr2-row{grid-template-columns:190px 150px 130px 120px 220px minmax(220px,1fr);padding:10px 16px;}',
      '.cr3 .cr2-when{order:1;} .cr3 .cr2-flag{order:2;text-align:left;} .cr3 .cr2-gap{order:3;text-align:right;} .cr3 .cr2-coins{order:4;text-align:right;} .cr3 .cr2-inc{order:5;} .cr3 .cr2-act{order:6;}',
      '.cr3 .cr2-flag .rca-pill{font-size:13px;padding:6px 14px;border-radius:12px;}',
      '.cr3 .cr2-gap b{font-size:22px !important;font-variant-numeric:tabular-nums;}',
      '.cr3 .cr2-coins{font-size:17px;}',
      '.cr3 .cr2-inc .l b{min-width:74px;text-align:right;font-variant-numeric:tabular-nums;}',
      '.cr3 .cr2-inc div[title]{display:none;}',
      '.cr3 .cr2-act{flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px;}',
      '.cr3 .cr2-act .rca-ok,.cr3 .cr2-act .rca-acct{height:32px;padding:0 14px;border-radius:999px;font-size:12.5px;font-weight:800;}',
      '.cr3 .cr2-act .rca-note{flex:1;min-width:120px;}',
      '.cr3-sum{display:grid;grid-template-columns:auto 1fr;gap:6px 18px;align-items:center;padding:12px 16px;border-radius:14px;background:#fff;border:1px solid #e0e7ff;margin-bottom:12px;}',
      '.cr3-sum .big{font-size:26px;font-weight:900;font-variant-numeric:tabular-nums;line-height:1;}',
      '.cr3-sum .lbl{font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#64748b;}',
      '.cr3-sum .row{display:flex;gap:18px;flex-wrap:wrap;align-items:center;font-size:12.5px;color:#334155;}',
      '.cr3-sum .row b{font-variant-numeric:tabular-nums;color:#0f172a;}',
      '.cr3-chain{display:flex;gap:4px;align-items:center;} .cr3-chain span{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;}',
      '.cr3-verdict{display:inline-block;padding:6px 14px;border-radius:12px;font-size:14px;font-weight:900;}',
      '@media (max-width:1100px){.cr3 .cr2-row{grid-template-columns:1fr 1fr 1fr;} .cr3 .cr2-act{grid-column:1/-1;}}'
    ].join('\n');
    document.head.appendChild(c);
  }
  function gapOf(r) { return typeof _rcSurplus === 'function' ? _rcSurplus(r) : (r.total_income != null && r.coins_total != null ? Number(r.total_income) - Number(r.coins_total) : null); }
  function summary(rows) {
    const byDate = rows.slice().sort((a, b) => String(b.harvest_date).localeCompare(String(a.harvest_date)));
    const L = byDate[0]; if (!L) return '';
    const w = WORD[L.flag] || WORD.nodata, g = gapOf(L);
    const sales = L.total_income != null ? Number(L.total_income) : (L.tg_income != null || L.spawnfi_income != null ? Number(L.tg_income || 0) + Number(L.spawnfi_income || 0) + Number(L.cloud_income || 0) : null);
    const conf = rows.filter(r => r.reconcile_status === 'ok' || r.reconcile_status === 'auto' || r.reconcile_status === 'account').length;
    const chain = byDate.slice(0, 6).map(r => { const x = WORD[r.flag] || WORD.nodata; return '<span style="background:' + x[2] + ';color:' + x[1] + '" title="' + esc(r.harvest_date) + '">' + esc(String(r.harvest_date || '').slice(5)) + ' ' + x[0] + '</span>'; }).join('');
    const shorts = (() => { let n = 0; for (const r of byDate) { if (r.flag === 'alert') n++; else if (r.flag === 'ok' || r.flag === 'warn') break; } return n; })();
    return '<div class="cr3-sum">'
      + '<div><div class="lbl">Latest harvest · gap</div><div class="big" style="color:' + w[1] + '">' + (g == null ? '—' : (g > 0 ? '+' : g < 0 ? '−' : '') + php(Math.abs(g))) + '</div></div>'
      + '<div>'
      + '<div class="row"><span class="cr3-verdict" style="background:' + w[2] + ';color:' + w[1] + '">' + w[0] + (shorts > 1 ? ' · ' + shorts + ' rounds in a row' : '') + '</span>'
      + '<span>' + esc(L.harvest_date || '') + (L.collector && L.collector !== 'Unknown' ? ' · 👤 ' + esc(L.collector) : '') + '</span>'
      + '<span>Coins <b>' + php(L.coins_total) + '</b></span><span>Sales <b>' + (sales == null ? '—' : php(sales)) + '</b></span>'
      + '<span>☑ <b>' + conf + '/' + rows.length + '</b> confirmed</span></div>'
      + '<div class="row" style="margin-top:6px"><span class="lbl" style="letter-spacing:.04em">Last rounds</span><div class="cr3-chain">' + chain + '</div></div>'
      + '</div></div>';
  }
  function apply() {
    const body = document.getElementById('vp-body'); if (!body) return;
    const box = body.querySelector('.spw-rc.cr2'); if (!box || box.classList.contains('cr3')) return;
    const R = window.__cardRecon2 && window.__cardRecon2.st; const rows = (R && R.rows) || []; if (!rows.length) return;
    css(); box.classList.add('cr3');
    const top = box.querySelector('.cr2-top'); if (top) top.insertAdjacentHTML('beforebegin', summary(rows));
    const head = box.querySelector('.cr2-head');
    if (head) head.innerHTML = '<div>Harvested · collector</div><div>Verdict</div><div style="text-align:right">Gap</div><div style="text-align:right">Coins</div><div>Sales inside the window</div><div>Confirm / note</div>';
    box.querySelectorAll('.cr2-inc div[title]').forEach(d => { const inc = d.parentElement; if (inc && !inc.title) inc.title = d.getAttribute('title') || ''; });
  }
  function install() {
    if (st.installed) return; const body = document.getElementById('vp-body') || document.body; if (!body) return;
    st.installed = true;
    new MutationObserver(() => { if (window._vpTabNow === 'recon') apply(); }).observe(document.body, { childList: true, subtree: true });
  }
  async function start() {
    if (FORCED) st.on = true;
    else try { const r = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=eq.hq_card_recon_v3', { headers: H }); const rows = r.ok ? await r.json() : []; st.on = !!(rows[0] && String(rows[0].value).trim().toLowerCase() === 'on'); } catch (_) { st.on = false; }
    if (!st.on) return;
    install();
  }
  window.__cardRecon3 = { st, apply };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
