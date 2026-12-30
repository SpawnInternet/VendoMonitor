/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   VENDOS SUB-TAB STRIP, ARRANGED (2026-12-28, owner: "arrange it so that we can be able to navigate this easy")
   The strip under the Vendos hub grew one pill at a time: Telegram vendos · New installs · SpawnFi · Map · Cloud ·
   Suspicious · Not Sus · Skipped. This file re-arranges what dash.19's subnavRender draws, into three groups:
     VENDOS   Groups (the first pill, renamed while hq_vendos_groups is on) · SpawnFi · Cloud · Map
     INSTALLS New installs (only while hq_install_gaps is on, as before)
     CHECKS   Suspicious <count>  ▾  → a small menu with Not Sus and Skipped
   Nothing else changes: the same buttons, the same handlers, the same panels. When Not Sus or Skipped is open the
   Suspicious pill reads "Suspicious › Not Sus" so the place is clear.
   Switch spawn_settings.hq_vendos_strip (read through v_hq_switches_v1), default off → the flat strip, untouched.
   Test link while off: add ?strip=1 to the dashboard URL. Reads v_hq_switches_v1 only. Writes nothing.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  const SB = (typeof window !== 'undefined' && window.__SPAWN_SB) || 'https://cviraqfhphhsonjmrtvu.supabase.co';
  const H = { apikey: 'gw', Authorization: 'Bearer gw' };
  const FORCED = /[?&]strip=1\b/.test(location.search);
  const GROUPS_FORCED = /[?&]groups=1\b/.test(location.search);
  const st = { on: false, groupsOn: false, installed: false };
  const ORDER = [
    { label: 'Vendos', ids: ['vendos', 'spawnfi', 'spawncloud', 'vmap-top'] },
    { label: 'Installs', ids: ['newvendos'] },
    { label: 'Agents', ids: ['vagents'] },
    { label: 'Checks', ids: ['suspicious'], menu: ['notsus', 'skipped'] }
  ];
  const NAMES = { notsus: 'Not Sus', skipped: 'Skipped' };

  function css() {
    if (document.getElementById('vstrip-css')) return;
    const c = document.createElement('style'); c.id = 'vstrip-css';
    c.textContent = '#hub-vendos-badge{display:none !important;}'   /* the Suspicious count stays on its pill in the strip, not on the hub button */
      + '#subnav .vs-grp{display:flex;align-items:center;gap:6px;}'
      + '#subnav .vs-lab{font-size:9.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8a93a9;margin-right:2px;}'
      + '#subnav .vs-div{width:1px;height:22px;background:#dbe3f4;margin:0 8px;}'
      + '#subnav .vs-wrap{position:relative;display:inline-flex;align-items:center;}'
      + '#subnav .vs-caret{margin-left:-6px;padding:5px 8px 5px 9px;border:1px solid #dbe3f4;border-left:none;border-radius:0 999px 999px 0;background:#fff;color:#64708c;font-size:11px;font-weight:800;cursor:pointer;line-height:1.3;}'
      + '#subnav .vs-caret.on{background:#025AC6;color:#fff;border-color:#025AC6;}'
      + '#subnav .vs-menu{position:absolute;top:calc(100% + 6px);left:0;z-index:50;background:#fff;border:1px solid #dbe3f4;border-radius:12px;box-shadow:0 10px 30px rgba(20,27,46,.14);padding:6px;display:none;min-width:160px;}'
      + '#subnav .vs-menu.open{display:block;}'
      + '#subnav .vs-menu .subnav-btn{display:flex;width:100%;border-radius:8px;margin:2px 0;text-align:left;}'
      + '#subnav .subnav-btn.vs-main{border-radius:999px 0 0 999px;}';
    document.head.appendChild(c);
  }

  function arrange(bar) {
    const btn = {}; bar.querySelectorAll('[data-sub]').forEach(b => { btn[b.dataset.sub] = b; });
    if (!btn.vendos || !btn.suspicious) return;        // not the Vendos strip
    if (st.groupsOn) btn.vendos.innerHTML = btn.vendos.innerHTML.replace('📟 Telegram vendos', '🗂 Groups');
    const frag = document.createDocumentFragment();
    let first = true;
    ORDER.forEach(g => {
      const items = g.ids.map(id => btn[id]).filter(b => b && b.style.display !== 'none');
      const menuItems = (g.menu || []).map(id => btn[id]).filter(Boolean);
      if (!items.length) return;
      if (!first) { const d = document.createElement('span'); d.className = 'vs-div'; frag.appendChild(d); }
      first = false;
      const grp = document.createElement('div'); grp.className = 'vs-grp';
      const lab = document.createElement('span'); lab.className = 'vs-lab'; lab.textContent = g.label; grp.appendChild(lab);
      items.forEach(b => grp.appendChild(b));
      if (menuItems.length) {
        const main = items[items.length - 1];
        const open = menuItems.find(b => b.classList.contains('on'));
        if (open) { main.classList.add('on'); main.style.background = '#025AC6'; main.style.color = '#fff'; main.style.borderColor = '#025AC6'; main.innerHTML += ' <span style="opacity:.85;font-weight:600;">› ' + NAMES[open.dataset.sub] + '</span>'; }
        const wrap = document.createElement('span'); wrap.className = 'vs-wrap';
        main.classList.add('vs-main'); grp.replaceChild(wrap, main); wrap.appendChild(main);
        const caret = document.createElement('button'); caret.type = 'button'; caret.className = 'vs-caret' + (main.classList.contains('on') ? ' on' : ''); caret.textContent = '▾'; caret.title = 'Not Sus · Skipped';
        const menu = document.createElement('div'); menu.className = 'vs-menu';
        menuItems.forEach(b => { b.style.borderRadius = '8px'; menu.appendChild(b); });
        caret.onclick = e => { e.stopPropagation(); menu.classList.toggle('open'); };
        wrap.appendChild(caret); wrap.appendChild(menu);
      }
      frag.appendChild(grp);
    });
    bar.innerHTML = ''; bar.appendChild(frag);
    bar.style.alignItems = 'center';
  }
  document.addEventListener('click', () => { document.querySelectorAll('#subnav .vs-menu.open').forEach(m => m.classList.remove('open')); });

  // dash.19 draws the strip with a function of its own (not reachable by name), so watch the strip itself:
  // every redraw puts flat pills back; arrange them again (an arranged strip has .vs-grp, so no loop).
  function install() {
    const bar = document.getElementById('subnav');
    if (st.installed || !bar) return;
    st.installed = true; css();
    const go = () => { if (bar.style.display !== 'none' && !bar.querySelector('.vs-grp') && bar.querySelector('[data-sub]')) { try { arrange(bar); } catch (e) { console.warn('[vstrip]', e); } } };
    new MutationObserver(go).observe(bar, { childList: true });
    go();
  }

  async function start() {
    try {
      const rows = await fetch(SB + '/rest/v1/v_hq_switches_v1?select=key,value&key=in.(hq_vendos_strip,hq_vendos_groups)', { headers: H }).then(r => r.ok ? r.json() : []);
      const m = {}; (rows || []).forEach(x => { m[x.key] = String(x.value || '').trim().toLowerCase(); });
      st.on = FORCED || m.hq_vendos_strip === 'on';
      st.groupsOn = GROUPS_FORCED || m.hq_vendos_groups === 'on';
    } catch (_) { st.on = FORCED; st.groupsOn = GROUPS_FORCED; }
    if (!st.on) return;
    install();
    const iv = setInterval(() => { install(); if (st.installed) clearInterval(iv); }, 1000);
  }
  window.__vStrip = { arrange, st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
