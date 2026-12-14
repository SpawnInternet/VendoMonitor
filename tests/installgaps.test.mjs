// Reports → New Vendos / New Subscribers: "save first, fill in later" list (js/dash.26.installgaps.js, switch hq_install_gaps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '..', 'js', 'dash.26.installgaps.js');
const src = readFileSync(file, 'utf8');
const { VENDO_GAPS, SUB_GAPS, gapsOf, keysByVendo, readSwitches } = createRequire(import.meta.url)(file);

test('a vendo saved with only name + area shows every gap', () => {
  const v = { id: 1, sheet_name: 'Test Vendo', area: 'DIPOLOG', _keys: false };
  assert.deepEqual(gapsOf(v, VENDO_GAPS), ['keys', 'vlan', 'server', 'gps', 'owner', 'contact', 'agr']);
});

test('a complete vendo shows no gap; blanks made of spaces still count as missing', () => {
  const v = { _keys: true, vlan: 12, server_name: 'Dicayas', lat: 8.5, owner_name: 'Ana', contact_number: '0917', agreement_path: 'vendo_1/a.jpg' };
  assert.deepEqual(gapsOf(v, VENDO_GAPS), []);
  assert.deepEqual(gapsOf({ ...v, owner_name: '  ' }, VENDO_GAPS), ['owner']);
  assert.deepEqual(gapsOf({ ...v, vlan: 0 }, VENDO_GAPS), [], 'VLAN 0 is a value, not a blank');
});

test('keys count only when an install row ticks at least one key', () => {
  const k = keysByVendo([
    { vendo_id: 5, key_coin_original: false, key_coin_duplicate: false, key_board: false },
    { vendo_id: 6, key_coin_original: false, key_coin_duplicate: false, key_board: true },
    { vendo_id: 5, key_coin_original: false, key_coin_duplicate: true, key_board: false },
    { vendo_id: 7, key_coin_original: false, key_coin_duplicate: false, key_board: false },
  ]);
  assert.equal(!!k[5], true, 'a later install row with a key counts');
  assert.equal(!!k[6], true);
  assert.equal(!!k[7], false, 'install logged with no keys = still missing');
  assert.equal(!!k[8], false, 'no install row = still missing');
});

test('subscriber: UNKNOWN area is missing; PPPoE OR VLAN is enough', () => {
  const s = { area: 'UNKNOWN', phone: '0917', address: 'Sta. Filomena', lat: 8.6, pppoe_username: null, vlan: 30, installer: 'Joi', agreement_path: 'sub_1/a.jpg' };
  assert.deepEqual(gapsOf(s, SUB_GAPS), ['area']);
  assert.deepEqual(gapsOf({ ...s, area: 'unknown' }, SUB_GAPS), ['area']);
  assert.deepEqual(gapsOf({ ...s, area: 'DAPITAN', vlan: null, pppoe_username: 'juan' }, SUB_GAPS), []);
  assert.deepEqual(gapsOf({ ...s, area: 'DAPITAN', vlan: null }, SUB_GAPS), ['pppoe']);
});

test('only a name is needed to quick-add; same-name check runs before the POST', () => {
  const qa = src.split('async function qaSave(')[1].split('\n  function wire(')[0];
  assert.match(qa, /name\.length < 3/);
  assert.ok(qa.indexOf('Checking for the same name') < qa.indexOf("method: 'POST'"), 'name check comes before the save');
  assert.match(qa, /status: 'active'/);
  assert.match(qa, /last_updated_by: 'office:quick-add'/);
  assert.doesNotMatch(qa, /required[^\n]*(phone|address|area)/i);
});

test('switch hq_install_gaps (or ?gaps=1) decides window.__installGapsOn; off hides both tabs', () => {
  assert.match(src, /v_hq_switches_v1\?select=key,value&key=in\.\(hq_install_gaps,hq_install_form_v2\)/);   // 2026-12-14: both switches in one read
  assert.match(src, /\[\?&\]gaps=1\b/);
  assert.match(src, /window\.__installGapsOn = on;/);
  assert.match(src, /window\.subnavRender\(/);
  assert.match(src, /window\.stBarRefresh\(\)/);
  assert.doesNotMatch(src, /rpRenderTodo/, 'no longer in Reports');
});

test('Vendos sub-bar shows 🆕 New installs only while the switch is on, and opens it', () => {
  const emp = readFileSync(join(here, '..', 'js', 'dash.19.employee.js'), 'utf8');
  assert.match(emp, /\['vendos', '📟 Telegram vendos'\], \['newvendos', '🆕 New installs'\]/);
  assert.match(emp, /pid !== 'newvendos' \|\| window\.__installGapsOn === true/);
  assert.match(emp, /id === 'newvendos' && typeof window\.newVendosTabShown === 'function'/);
  const html = readFileSync(join(here, '..', 'dashboard.html'), 'utf8');
  assert.match(html, /<div id="panel-newvendos" class="panel"><div id="newvendos-host"/);
  assert.match(html, /js\/dash\.26\.installgaps\.js\?v=/);
});

test('Subscribers bar gets 🆕 New only while on; a remembered "new" tab falls back to Payments when off', () => {
  const sub = readFileSync(join(here, '..', 'js', 'dash.15.subcol.js'), 'utf8');
  assert.match(sub, /concat\(window\.__installGapsOn === true \? \[\['new', '🆕 New'\]\] : \[\]\)/);
  assert.match(sub, /k === 'new'\) \{ if \(typeof window\.newSubsTabLoad === 'function'\) window\.newSubsTabLoad\(body\)/);
  assert.match(sub, /if \(stTab === 'new' && window\.__installGapsOn !== true\) stTab = 'pck';/);
  assert.match(src, /window\.newSubsTabLoad = async function\(body\)/);
});

test('reads only active rows and pages vendo_installs ids in chunks', () => {
  assert.match(src, /vendos\?select=\$\{cols\}&status=eq\.active/);
  assert.match(src, /subscribers\?select=\$\{cols\}&status=eq\.active/);
  assert.match(src, /i \+= 150/);
});

test('top bar: 🆕 New installs button beside Vendos, hidden until the switch is on; the two lists link to each other', () => {
  const html = readFileSync(join(here, '..', 'dashboard.html'), 'utf8');
  const btn = html.split('id="nav-newinstalls"')[1].split('</button>')[0];
  assert.match(btn, /onclick="showP\('newvendos',this\)" data-panel="newvendos"/);
  assert.match(btn, /display:none/);
  assert.ok(html.indexOf('id="nav-newinstalls"') > html.indexOf('data-hub="vendos"'), 'sits after the Vendos hub button');
  assert.match(src, /getElementById\('nav-newinstalls'\); if \(nb\) nb\.style\.display = on \? '' : 'none'/);
  assert.match(src, /data-ig="go-subs"/);
  assert.match(src, /window\.subGoTab\('new'\)/);
  assert.match(src, /data-ig="go-vendos"/);
});

test('＋ New vendo is a form in the list (not the Keys app): name + area only, keys optional, checked before it is created', () => {
  assert.doesNotMatch(src, /keys\/spawn-keys\.html/, 'no link to the Keys app any more');
  assert.match(src, /data-ig="qv">＋ New vendo<\/button>/);
  const qv = src.split('async function qvSave(')[1].split('\n  function qaFormHtml(')[0];
  assert.match(qv, /name\.length < 3/);
  assert.match(qv, /if \(!area\)/);
  assert.ok(qv.indexOf("rpc('spawn_check_new_vendo'") < qv.indexOf("rpc('spawn_log_install_and_create_vendo'"), 'check comes before create');
  assert.match(qv, /p_key_coin_original: false, p_key_coin_duplicate: false, p_key_board: false/);
  assert.match(qv, /p_no_tg: !tg/);
  assert.match(qv, /if \(qvBusy\) return;/, 'double tap cannot create two vendos');
  assert.match(qv, /owner_name/);
  assert.match(qv, /contact_number/);
});

// 2026-12-14: hq_install_form_v2 — ＋ New vendo opens the Keys-tab install form (keys, fob codes, GPS, photo).
test('readSwitches: both switches from one read; missing or off rows stay false; "on" is case/space tolerant', () => {
  assert.deepEqual(readSwitches([{ key: 'hq_install_gaps', value: 'on' }, { key: 'hq_install_form_v2', value: 'off' }]), { gaps: true, form2: false });
  assert.deepEqual(readSwitches([{ key: 'hq_install_gaps', value: 'on' }]), { gaps: true, form2: false }, 'no form2 row = old small form');
  assert.deepEqual(readSwitches([{ key: 'hq_install_gaps', value: 'on' }, { key: 'hq_install_form_v2', value: ' ON ' }]), { gaps: true, form2: true });
  assert.deepEqual(readSwitches(null), { gaps: false, form2: false });
  assert.deepEqual(readSwitches([{ key: 'hq_install_form_v2', value: 'on' }]), { gaps: false, form2: true }, 'form2 alone never shows the tab');
});
