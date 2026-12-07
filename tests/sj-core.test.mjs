import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const SJ = createRequire(import.meta.url)('../jobs/js/sj-core.js');
const M = (s) => new Date(s + '+08:00'); // Asia/Manila wall time
// 2026-12-07 is a Monday, 2026-12-12 Saturday, 2026-12-13 Sunday

test('inDuty: Mon-Sat 09:00-18:00 Manila, open job extends', () => {
  assert.equal(SJ.inDuty(M('2026-12-07T08:59:00'), false), false);
  assert.equal(SJ.inDuty(M('2026-12-07T09:00:00'), false), true);
  assert.equal(SJ.inDuty(M('2026-12-12T17:59:00'), false), true);
  assert.equal(SJ.inDuty(M('2026-12-12T18:01:00'), false), false);
  assert.equal(SJ.inDuty(M('2026-12-12T18:01:00'), true), true);
  assert.equal(SJ.inDuty(M('2026-12-13T10:00:00'), false), false);
  assert.equal(SJ.inDuty(M('2026-12-07T18:00:00'), false), false); // 18:00 exclusive
});

test('inDuty: independent of machine timezone (UTC date rolls over)', () => {
  // Mon 00:30 Manila is still Sunday 16:30 UTC -> not duty; Sat 23:30 Manila = Sat 15:30 UTC
  assert.equal(SJ.inDuty(M('2026-12-07T00:30:00'), false), false);
  assert.equal(SJ.inDuty(M('2026-12-14T09:30:00'), false), true);
});

const P = (lat, lng, t, acc = 10) => ({ lat, lng, t, acc });
test('keepPoint rules', () => {
  const prev = { lat: 8.58, lng: 123.34, t: 0 };
  assert.equal(SJ.keepPoint(null, P(8.58, 123.34, 0, 10)), true);
  assert.equal(SJ.keepPoint(prev, P(8.58, 123.34, 1000, 31)), false);
  assert.equal(SJ.keepPoint(prev, P(8.58 + 15 / 111320, 123.34, 30000)), false);
  assert.equal(SJ.keepPoint(prev, P(8.58 + 25 / 111320, 123.34, 30000)), true);
  assert.equal(SJ.keepPoint(prev, P(8.58, 123.34, 121000)), true);
  assert.equal(SJ.keepPoint(prev, { lat: 8.58, lng: 123.34, t: 121000 }), false); // no accuracy
  assert.equal(SJ.keepPoint(null, P(40, 123.34, 0)), false); // outside server bounds
});

test('preciseFix', () => {
  assert.equal(SJ.preciseFix([{ lat: 1, lng: 1, acc: 5 }, { lat: 1, lng: 1, acc: 6 }]), null);
  const r = SJ.preciseFix([
    { lat: 8.58, lng: 123.34, acc: 8 }, { lat: 8.58, lng: 123.34, acc: 10 },
    { lat: 8.58, lng: 123.34, acc: 12 }, { lat: 9, lng: 124, acc: 40 }]);
  assert.equal(r.n, 3);
  assert.equal(r.acc, 10, 'R15: median accuracy of the accepted samples');
  const five = SJ.preciseFix([1, 2, 3, 4, 5].map(() => ({ lat: 8.58, lng: 123.34, acc: 15 })));
  assert.equal(five.acc, 15, 'five 15 m readings stay 15 m');
  assert.ok(Math.abs(r.lat - 8.58) < 1e-9);
});

const repair = { type: 'fiber_repair', record: { kind: 'subscriber' } };
const MAT = [{ item: 'connector', qty: 2 }];
test('doneGate', () => {
  assert.deepEqual(SJ.doneGate(repair, { materials: [], noMaterials: false, pinOk: false, photo: null }), { ok: false, need: 'materials' });
  assert.equal(SJ.doneGate(repair, { materials: [], noMaterials: true, pinOk: false }).need, 'materials');
  assert.equal(SJ.doneGate(repair, { materials: [], noMaterials: true, pinOk: true }).ok, true);
  assert.equal(SJ.doneGate({ type: 'vendo_pullout', record: { kind: 'vendo' } }, { materials: MAT }).need, 'photo');
  assert.equal(SJ.doneGate({ type: 'vendo_pullout', record: { kind: 'vendo' } }, { materials: MAT, photo: 'x' }).ok, true);
  assert.deepEqual(SJ.doneGate(repair, { materials: MAT }), { ok: true, need: null });
  // invalid materials rows
  assert.equal(SJ.doneGate(repair, { materials: [{ item: 'other', qty: 1 }] }).need, 'materials');
  assert.equal(SJ.doneGate(repair, { materials: [{ item: 'other', qty: 1, note: 'tape' }] }).ok, true);
  assert.equal(SJ.doneGate(repair, { materials: [{ item: 'wire', qty: 1 }] }).need, 'materials');
  assert.equal(SJ.doneGate(repair, { materials: [{ item: 'clamp', qty: 0 }] }).need, 'materials');
});

test('needsPhoto mirrors server', () => {
  assert.equal(SJ.needsPhoto({ type: 'vendo_pullout', record: { kind: 'vendo' } }), true);
  assert.equal(SJ.needsPhoto(repair), false);
  assert.equal(SJ.needsPhoto({ type: 'fiber_repair', record: null }), true); // no vendo/subscriber
  assert.equal(SJ.needsPhoto({ type: 'new_install', record: { kind: 'subscriber' } }), true); // not a repair
  assert.equal(SJ.needsPhoto({ type: 'vendo_repair', record: { kind: 'vendo' } }), false);
});

test('pinHashMatches', async () => {
  const hash = createHash('sha256').update('abc123' + '4821').digest('hex');
  assert.equal(await SJ.pinHashMatches('abc123', '4821', hash), true);
  assert.equal(await SJ.pinHashMatches('abc123', '4821', hash.toUpperCase()), true);
  assert.equal(await SJ.pinHashMatches('abc123', '0000', hash), false);
});

test('photo sizing', () => {
  assert.equal(SJ.nextQuality(200000, 0.8), 0.7);
  assert.equal(SJ.nextQuality(100000, 0.8), null);
  assert.equal(SJ.nextQuality(500000, 0.4), null);
  assert.deepEqual(SJ.photoTarget(4000, 3000), { w: 1280, h: 960 });
  assert.deepEqual(SJ.photoTarget(3000, 4000), { w: 960, h: 1280 });
  assert.deepEqual(SJ.photoTarget(800, 600), { w: 800, h: 600 });
});

test('sortJobs', () => {
  const jobs = [
    { id: 'a', priority: 'normal', down_hours: 50, created_at: '2026-12-01' },
    { id: 'b', priority: 'urgent', down_hours: 2, created_at: '2026-12-02' },
    { id: 'c', priority: 'urgent', down_hours: 9, created_at: '2026-12-03' },
    { id: 'd', priority: 'normal', down_hours: 50, created_at: '2026-11-30' },
    { id: 'e', priority: 'normal', down_hours: null, created_at: '2026-11-01' }];
  const copy = JSON.stringify(jobs);
  assert.deepEqual(SJ.sortJobs(jobs).map((j) => j.id), ['c', 'b', 'd', 'a', 'e']);
  assert.equal(JSON.stringify(jobs), copy); // not mutated
});

test('queueOrder: by at, stable', () => {
  const q = [{ id: 1, at: '2026-12-07T10:00:00Z' }, { id: 2, at: '2026-12-07T09:00:00Z' }, { id: 3, at: '2026-12-07T10:00:00Z' }];
  assert.deepEqual(SJ.queueOrder(q).map((x) => x.id), [2, 1, 3]);
  assert.deepEqual(q.map((x) => x.id), [1, 2, 3]);
});

test('onServerResult mapping', () => {
  const it = {};
  const f = (res) => SJ.onServerResult(it, res);
  assert.equal(f({ ok: true, result: 'ok' }), 'drop');
  assert.equal(f({ ok: true, result: 'already_done' }), 'drop');
  assert.equal(f({ ok: true, result: 'ok', replay: true }), 'drop');
  assert.equal(f({ ok: false, error: 'session_revoked' }), 'keep_relogin');
  assert.equal(f({ ok: false, error: 'bad_session' }), 'keep_relogin');
  assert.equal(f({ ok: false, result: 'not_yours' }), 'keep_flag');
  assert.equal(SJ.flagReason({ ok: false, result: 'not_yours' }), 'This job was moved');
  for (const r of ['bad_status', 'bad_action', 'bad_materials']) {
    assert.equal(f({ ok: false, result: r }), 'keep_flag');
    assert.ok(SJ.flagReason({ ok: false, result: r }).length > 5);
  }
  assert.equal(f({ ok: false, error: 'client_id_required' }), 'keep_flag');
  assert.equal(SJ.flagReason({ ok: true, result: 'ok' }), null);
  assert.equal(f({ ok: false, error: 'not_enabled' }), 'keep');
  assert.equal(f(null), 'keep');
  assert.equal(f(undefined), 'keep');
  assert.equal(f({ networkError: true }), 'keep');
  // failed replay is not silently dropped
  assert.equal(f({ ok: false, result: 'not_yours', replay: true }), 'keep_flag');
  // unknown failure: keep and flag
  assert.equal(f({ ok: false, result: 'weird' }), 'keep_flag');
});

// ---- Task 10 ----
test('doneGate offline pin uses hash', async () => {
  const crypto = await import('node:crypto');
  const hash = crypto.createHash('sha256').update('salt1' + '4821').digest('hex');
  const good = await SJ.pinHashMatches('salt1', '4821', hash);
  assert.equal(good, true);
  assert.equal(await SJ.pinHashMatches('salt1', '0000', hash), false);
  const repair = { type: 'vendo_repair', record: { kind: 'vendo' } };
  assert.equal(SJ.doneGate(repair, { materials: [], noMaterials: true, pinOk: good }).ok, true);
  assert.equal(SJ.doneGate(repair, { materials: [], noMaterials: true, pinOk: false }).ok, false);
});

test('doneGate: repeat Done skips materials; no-photo fallback never for pull-outs', () => {
  const repair = { type: 'vendo_repair', record: { kind: 'vendo' } };
  const noRec = { type: 'install', record: null };
  const pull = { type: 'vendo_pullout', record: { kind: 'vendo' } };
  assert.equal(SJ.doneGate(repair, { repeat: true }).ok, true);
  assert.equal(SJ.doneGate(noRec, { repeat: true }).need, 'photo');
  assert.equal(SJ.doneGate(noRec, { repeat: true, noPhoto: true }).ok, true);
  assert.equal(SJ.doneGate(noRec, { materials: [{ item: 'clamp', qty: 1 }] }).need, 'photo');
  assert.equal(SJ.doneGate(noRec, { materials: [{ item: 'clamp', qty: 1 }], noPhoto: true }).ok, true);
  assert.equal(SJ.doneGate(pull, { materials: [{ item: 'clamp', qty: 1 }], noPhoto: true }).need, 'photo');
  assert.equal(SJ.doneGate(pull, { repeat: true, noPhoto: true }).need, 'photo');
});
