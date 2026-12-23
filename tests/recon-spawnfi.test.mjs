// Recon tab: SpawnFi sales in the income (switch hq_recon_spawnfi, default off).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'js', 'dash.1.harvest.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };

function load({ sw = 'off', search = '', fail = false, older = [], snap = null } = {}) {
  const calls = [];
  const lanes = [
    { vendo_id: 1, router_name: 'Router-Good', vlan: 11, site_name: 'One' }, { vendo_id: 2, router_name: 'Router-Good', vlan: 12, site_name: 'Two' },
    { vendo_id: 3, router_name: 'Router-Unproven', vlan: 13, site_name: 'Three' }, { vendo_id: 7, router_name: 'Router-Unproven', vlan: 17, site_name: 'Seven' } ];
  const own = { 8: 2, 12: 3 };
  const sfi = [[1, 1000], [2, 1300], [3, 1300], [7, 400], [8, 1300], [12, 1300]].map(([id, v]) => ({ id, vendo_id: own[id] || id, harvest_date: '2026-12-10',
    harvested_at: '2026-12-10T0' + (id === 12 ? 9 : id) + ':00:00+00:00', coins_total: 1000, tg_income: null, spawnfi_income: v, recon_window_start: '2026-11-20T08:15:00' })).concat(older);
  const ctx = {
    _SB: 'x', _HDR: {}, location: { search }, AbortController, setTimeout, clearTimeout, Date, console: { warn() {} }, rcBypassCache: false,
    document: { getElementById: () => null }, _rcEsc: s => String(s),
    fetch: async url => { calls.push(url);
      if (url.includes('v_hq_switches_v1')) return { ok: true, json: async () => [{ key: 'hq_recon_spawnfi', value: sw }, { key: 'hq_recon_spawnfi_routers', value: 'Router-Good' }] };
      if (fail) return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
      return { ok: true, json: async () => url.includes('v_spawnfi_sites_v2') ? lanes : sfi }; } };
  vm.createContext(ctx);
  vm.runInContext(cut('const _rcS = {', 'async function rcRun(){') + 'let _rcSharedFeeds={};\n' + cut('function _rcFeedLast(', 'function _rcComputeSharedFeeds(')
    .replace(/let _rcSharedFeeds = \{\};/, '') + cut('function _rcIsSharedFeed(', 'function _rcLongWindowShort(') + cut('function _rcStats(', 'const _RC_FILTERS') + cut('function _rcLongWindowShort(', 'function _rcStats(') + 'let _stPacks={},_stRecons={};' + cut('function _stBuild(', '// Day-by-day lines')
    + ';this.api={prep:_rcSfiPrep,apply:_rcSfiApply,on:_rcSfiOn,stats:_rcStats,name:_rcSfiName,S:_rcS,build:_stBuild,repeat:_rcIsRepeatShort};', Object.assign(ctx, { window: { _rcSnap: snap } }));
  return { ...ctx.api, calls };
}
const row = (id, vendo_id, coins, tg, extra = {}) => ({ id, vendo_id, harvest_date: '2026-12-10', harvested_at: '2026-12-10T0' + (id % 10) + ':00:00Z', coins_total: coins,
  tg_income: tg, cloud_income: null, total_income: tg, gap: tg == null ? null : tg - coins, flag: tg == null ? 'nodata' : Math.abs(tg - coins) <= 20 ? 'ok' : tg > coins ? 'alert' : 'warn', ...extra });

test('switch off: one switch read, rows come back untouched', async () => {
  const a = load(); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.calls.length, 1);
  const rows = [row(1, 1, 1000, 0)], before = JSON.stringify(rows);
  assert.equal(a.apply(rows), rows); assert.equal(JSON.stringify(rows), before);
});

test('switch on: Telegram + SpawnFi against coins, one case each', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  const r = a.apply([row(1, 1, 1000, null), row(2, 2, 1000, null), row(3, 3, 1000, null), row(4, 4, 1000, 0), row(5, 5, 1000, 1300), row(6, 6, 1000, null), row(7, 7, 1000, 200)]);
  assert.deepEqual(Array.from(r, x => x.flag), ['ok', 'alert', 'check', 'nodata', 'alert', 'nodata', 'warn']);
  assert.equal(r[6].total_income, 600); assert.equal(r[6].gap, -400);
  assert.equal(r[3].gap, null);
  assert.equal(r[0].rpc_window_start, '2026-11-20 08:15');
  assert.equal(a.name(r[2]), 'Three · Router-Unproven VLAN 13');
  assert.deepEqual({ ...r[3]._tgOnly }, { gap: -1000, flag: 'warn' });
});

test('a short on an unproven router is never a deficit or a charge', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  const s = a.stats(a.apply([row(3, 3, 1000, null), row(2, 2, 1000, null)]));
  assert.equal(s.checkN, 1); assert.equal(s.deficitN, 1); assert.equal(s.deficitAmt, 300); assert.equal(s.gap, 300); assert.equal(s.sfi, 2600);
  assert.match(src, /if\(row\.flag==='check'\)\{ toast\(/);
  assert.equal(src.split("h.flag!=='check')?`<button class=\"rca-a").length - 1, 2);
});

test('repeat short uses the previous round new verdict', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  const r = a.apply([row(2, 2, 1000, null), row(8, 2, 1000, null), row(3, 3, 1000, null), row(12, 3, 1000, null, { harvested_at: '2026-12-10T09:00:00Z' })]);
  assert.equal(r[1].flag, 'alert'); assert.equal(r[1].prev_harvest.short, true);
  assert.equal(r[3].prev_harvest.short, false);
});

test('book harvest inside the window still pauses the check', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.apply([row(2, 2, 1000, null, { book_inside: [{ date: '2026-12-01', amount: 5 }] })])[0].flag, 'paused');
});

test('SpawnFi not loading: old numbers stay and the page is told', async () => {
  const a = load({ sw: 'on', fail: true }); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.on(), false); assert.equal(a.S.err, 'boom'); assert.equal(a.apply([row(1, 1, 1000, 0)])[0].flag, 'warn');
});

test('test link turns it on without the switch', async () => {
  const a = load({ search: '?rcsfi=1' }); await a.prep('2026-12-01', '2026-12-23'); assert.equal(a.on(), true);
});

test('Refresh live never saves over a vendo with a SpawnFi line', () => {
  assert.match(src, /!\(_rcS\.on && !_rcS\.ok\) && !\(_rcSfiOn\(\) && \(r\.sfi_lanes\|\|\[\]\)\.length\)/);
  assert.match(src, /recon_gap:_v1\(r\)\.gap,recon_flag:_v1\(r\)\.flag/);
});

test('repeat short: the round before may be older than the range on screen', async () => {
  const old = { id: 90, vendo_id: 2, harvest_date: '2026-11-15', harvested_at: '2026-11-15T02:00:00+00:00', coins_total: 1000, tg_income: 0, spawnfi_income: 1200, recon_flag: 'warn' };
  const go = async o => { const a = load({ sw: 'on', older: [o] }); await a.prep('2026-12-01', '2026-12-23'); return a.repeat(a.apply([row(2, 2, 1000, null, { prev_harvest: { short: false } })])[0]); };
  assert.equal(await go(old), true);
  assert.equal(await go({ ...old, recon_flag: 'paused' }), false);
  assert.equal(await go({ ...old, spawnfi_income: 900 }), false);
  assert.equal(await go({ ...old, is_test: true }), false);
});

test('no round before it in 75 days: the snapshot verdict is kept', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.apply([row(5, 5, 1000, 1300, { prev_harvest: { short: true } })])[0].prev_harvest.short, true);
});

test('Refresh live keeps a paused row paused (book harvest known from the snapshot)', async () => {
  const a = load({ sw: 'on', snap: { rows: [{ id: 2, book_inside: [{ date: '2026-12-01', amount: 5 }] }] } }); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.apply([row(2, 2, 1000, null)])[0].flag, 'paused');
});

test('Statement: only checking rows is never a match and never clean', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  const l = a.build(a.apply([row(3, 3, 1000, null, { collector: 'A', bashang_amount: 0, spawn_share: 0, reconcile_status: 'ok' })]))[0];
  assert.equal(l.checkN, 1); assert.equal(l.status, 'check'); assert.equal(l.n - l.noTgN - l.pausedN - l.checkN, 0);
  assert.equal(src.split('d.n-d.noTgN-d.checkN').length - 1, 1); assert.equal(src.split('l.n-l.noTgN-l.pausedN-l.checkN, ').length - 1, 1);
});

test('Auto-OK was given on Telegram alone: it does not count when SpawnFi makes the harvest short', async () => {
  const a = load({ sw: 'on' }); await a.prep('2026-12-01', '2026-12-23');
  const st = (coins, s) => a.apply([row(2, 2, coins, null, { reconcile_status: s })])[0];
  const sales = st(1000, null).total_income;
  assert.equal(st(sales - 100, 'auto').reconcile_status, null);       // short once SpawnFi is added
  assert.equal(st(sales, 'auto').reconcile_status, 'auto');           // still exact
  assert.equal(st(sales - 100, 'ok').reconcile_status, 'ok');         // his own decisions stay
  assert.equal(st(sales - 100, 'account').reconcile_status, 'account');
});

test('switch off: Auto-OK stays exactly as saved', async () => {
  const a = load({ sw: 'off' }); await a.prep('2026-12-01', '2026-12-23');
  assert.equal(a.apply([row(2, 2, 1, null, { reconcile_status: 'auto' })])[0].reconcile_status, 'auto');
});
