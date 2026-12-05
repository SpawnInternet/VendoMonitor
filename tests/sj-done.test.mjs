import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SJ = require('../jobs/js/sj-core.js');
const SJStore = require('../jobs/js/sj-store.js');
const SJApi = require('../jobs/js/sj-api.js');
const SJDone = require('../jobs/js/sj-done.js');

const J1 = '11111111-1111-4111-8111-111111111111';
let n = 0;
const uuid = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
const PIN = '7391';

function mk(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ body });
    const r = handler(body, calls.length);
    if (r instanceof Error) throw r;
    return { ok: true, status: 200, json: async () => r };
  };
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch, uuid, now: () => new Date('2026-12-07T01:00:00Z'), url: 'https://gw.test/fn' });
  return { api, store, calls };
}
async function logged(m) {
  await m.store.put('kv', 'session', 'S1');
  await m.store.put('kv', 'person', { name: 'Ana', role: 'lineman' });
}
async function dump(m) {
  let all = '';
  for (const s of ['kv', 'queue']) all += JSON.stringify(await m.store.all(s));
  return all;
}
const repairJob = { type: 'vendo_repair', record: { kind: 'vendo' } };
const pullJob = { type: 'vendo_pullout', record: { kind: 'vendo' } };
const noRecJob = { type: 'install', record: null };

// ---- pure helpers ----
test('stepsFor: photo step only when the job can need one; repeat skips parts', () => {
  assert.deepEqual(SJDone.stepsFor(repairJob, {}), ['materials', 'confirm']);
  assert.deepEqual(SJDone.stepsFor(noRecJob, {}), ['materials', 'photo', 'confirm']);
  assert.deepEqual(SJDone.stepsFor(pullJob, { repeat: true }), ['photo', 'confirm']);
  assert.deepEqual(SJDone.stepsFor(repairJob, { repeat: true }), ['confirm']);
});

test('parseQty matches the server regex (digits, optional .digits); comma is read as a point', () => {
  assert.equal(SJDone.parseQty(''), 0);
  assert.equal(SJDone.parseQty('12'), 12);
  assert.equal(SJDone.parseQty('12.5'), 12.5);
  assert.equal(SJDone.parseQty('12,5'), 12.5);
  for (const bad of ['abc', '1e3', '-2', '.5', '5.', '1.2.3', ' ']) assert.ok(Number.isNaN(SJDone.parseQty(bad)), bad);
});

test('buildMaterials: zero rows dropped, result passes the server rule; other needs a note', () => {
  const st = { qty: { connector: 2, clamp: 0, router: 1, other: 0 }, fiber: '12.5', otherNote: '' };
  const m = SJDone.buildMaterials(st);
  assert.deepEqual(m, [{ item: 'fiber_m', qty: 12.5 }, { item: 'connector', qty: 2 }, { item: 'router', qty: 1 }]);
  assert.ok(SJ.materialsValid(m));
  const o = SJDone.buildMaterials({ qty: { other: 1 }, fiber: '', otherNote: '' });
  assert.equal(SJ.materialsValid(o), false); // note missing: server would refuse
  assert.ok(SJ.materialsValid(SJDone.buildMaterials({ qty: { other: 1 }, fiber: '', otherNote: ' tape ' })));
  assert.equal(SJDone.buildMaterials({ qty: {}, fiber: 'x' }), null); // invalid fiber text
  assert.deepEqual(SJDone.buildMaterials({ qty: {}, fiber: '' }), []);
});

test('photo compression loop stops when nextQuality says stop; scales down only past the hard max', async () => {
  const sizes = { 0.8: 400000, 0.7: 250000, 0.6: 110000 };
  const tried = [];
  const r = await SJDone.compress(async (scale, q) => { tried.push([scale, q]); return { size: sizes[q] }; });
  assert.deepEqual(tried, [[1, 0.8], [1, 0.7], [1, 0.6]]);
  assert.equal(r.size, 110000);
  // stays above 300 KB even at the floor: scale shrinks, quality stays at the floor
  const t2 = [];
  const r2 = await SJDone.compress(async (scale, q) => { t2.push([scale, q]); return { size: 900000 * scale * scale * (q + 0.2) }; });
  assert.ok(r2.size <= 300000, 'ends at or under the gateway limit');
  assert.ok(t2.some((x) => x[0] < 1), 'scaled down');
  assert.equal(SJ.nextQuality(r2.size, t2[t2.length - 1][1]) === null || r2.size <= 300000, true);
  // small first try: done at once
  const t3 = [];
  await SJDone.compress(async (s, q) => { t3.push(q); return { size: 90000 }; });
  assert.deepEqual(t3, [0.8]);
});

test("Can't fix needs a note; pull-out has no photo fallback", () => {
  assert.equal(SJDone.buildCantFix(J1, '   ', 'dk'), null);
  assert.equal(SJDone.buildCantFix(J1, '', 'dk'), null);
  assert.deepEqual(SJDone.buildCantFix(J1, ' no power at pole ', 'dk'), { job_id: J1, action: 'cantfix', dk: 'dk', note: 'no power at pole' });
  assert.equal(SJDone.canSkipPhoto(pullJob), false);
  assert.equal(SJDone.canSkipPhoto(noRecJob), true);
  assert.equal(SJDone.canSkipPhoto(repairJob), true);
});

test('resultLine: plain words from what the server answered', () => {
  const j = { id: J1, dispatched_at: 'D' };
  const r = (line, extra) => SJDone.resultLine(j, { [J1 + '|D']: { action: 'done', line, ...extra } }, []);
  assert.equal(r('confirmed').text, 'Done · line confirmed');
  assert.equal(r('still_down').text, 'Done · line still down — office notified');
  assert.equal(r(undefined).text, 'Done · waiting for line check');
  assert.equal(SJDone.resultLine({ ...j, line_flag: 'line_still_down' }, {}, []).text, 'Done · line still down — office notified');
  const fl = (code, reason) => [{ state: 'flag', code, reason, payload: { job_id: J1, action: 'done', dk: 'D' } }];
  assert.equal(SJDone.resultLine(j, {}, fl('photo_required', 'x')).text, 'Photo needed');
  assert.equal(SJDone.resultLine(j, {}, fl('not_yours', 'x')).text, 'This job was moved');
  assert.equal(SJDone.resultLine(j, {}, fl('weird', 'Server said: weird')).text, 'Server said: weird');
  assert.equal(SJDone.resultLine(j, {}, [{ state: 'flag', code: 'not_yours', payload: { job_id: 'other', action: 'done', dk: 'D' } }]), null);
  assert.equal(SJDone.resultLine(j, {}, []), null);
});

// ---- PIN handling in SJApi.sendEvent ----
test('online with PIN: sent at once with p_pin; the PIN is not in any stored record', async () => {
  const m = mk(() => ({ ok: true, result: 'ok', line: 'confirmed', proof: 'line_confirmed' }));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'sent');
  assert.equal(out.res.line, 'confirmed');
  assert.equal(m.calls.length, 1);
  const a = m.calls[0].body.body;
  assert.equal(a.p_pin, PIN);
  assert.equal(a.p_pin_offline, false);
  assert.equal((await m.store.all('queue')).length, 0);
  assert.ok(!(await dump(m)).includes(PIN));
  // the answer is remembered for the card, and the step is remembered per dispatch
  const res = await m.store.get('kv', 'res:ana');
  assert.equal(res[J1 + '|D'].line, 'confirmed');
  assert.deepEqual((await m.store.get('kv', 'did:ana'))[J1 + '|D'], ['done']);
});

test('offline with PIN: queued with p_pin_offline=true and no PIN anywhere; nothing sent now', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: false });
  assert.equal(out.mode, 'queued');
  assert.equal(m.calls.length, 0);
  assert.ok(!(await dump(m)).includes(PIN));
  await m.api.flush();
  const a = m.calls[0].body.body;
  assert.equal(a.p_pin, null);
  assert.equal(a.p_pin_offline, true);
});

test('online-direct falls back to the queue on a network error: same client id, p_pin_offline, no PIN', async () => {
  let first = true;
  const m = mk(() => { if (first) { first = false; return new Error('down'); } return { ok: true, result: 'ok' }; });
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'queued');
  assert.equal(m.calls[0].body.body.p_pin, PIN); // the one attempt carried it in memory only
  const q = await m.store.all('queue');
  assert.equal(q.length, 1);
  assert.equal(q[0].payload.pin_offline, true);
  assert.ok(!('pin' in q[0].payload));
  assert.equal(q[0].id, m.calls[0].body.body.p_client_id); // replay is recognised by the server
  assert.ok(!(await dump(m)).includes(PIN));
  await m.api.flush();
  const b = m.calls[1].body.body;
  assert.equal(b.p_pin, null);
  assert.equal(b.p_pin_offline, true);
  assert.equal(b.p_client_id, m.calls[0].body.body.p_client_id);
});

test('online-direct: a server refusal is flagged (kept, with a reason code) and the PIN is still not stored', async () => {
  const m = mk(() => ({ ok: false, result: 'photo_required' }));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'flagged');
  const q = await m.store.all('queue');
  assert.equal(q[0].state, 'flag');
  assert.equal(q[0].code, 'photo_required');
  assert.ok(!(await dump(m)).includes(PIN));
});

test('PIN + photo online: photo uploads first, then the event carries the path and p_pin', async () => {
  const m = mk((b) => b.kind === 'job_photo' ? { ok: true, path: 'p/1.jpg' } : { ok: true, result: 'ok' });
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(50)]) });
  assert.equal(out.mode, 'sent');
  assert.equal(m.calls[0].body.kind, 'job_photo');
  const a = m.calls[1].body.body;
  assert.equal(a.p_photo, 'p/1.jpg');
  assert.equal(a.p_pin, PIN);
  assert.equal((await m.store.all('queue')).length, 0);
  assert.equal((await m.store.all('photos')).length, 0);
});

test('PIN + photo, network drops mid-way: both queued (photo blob kept), event p_pin_offline, no PIN stored', async () => {
  const m = mk(() => new Error('down'));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(50)]) });
  assert.equal(out.mode, 'queued');
  const q = await m.store.all('queue');
  assert.equal(q.length, 2);
  assert.equal((await m.store.all('photos')).length, 1);
  const ev = q.find((x) => x.kind === 'event');
  assert.equal(ev.payload.pin_offline, true);
  assert.ok(ev.payload.photo_ref);
  assert.ok(!(await dump(m)).includes(PIN));
});

test('no PIN (materials path): just queued like any event, with materials, never p_pin_offline', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  const mats = [{ item: 'connector', qty: 2 }];
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D', materials: mats }, { online: true });
  assert.equal(out.mode, 'queued');
  assert.equal(m.calls.length, 0);
  await m.api.flush();
  const a = m.calls[0].body.body;
  assert.deepEqual(a.p_materials, mats);
  assert.equal(a.p_pin_offline, false);
  assert.equal(a.p_pin, null);
});

test('cantfix goes through the queue with its note', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.api.sendEvent(SJDone.buildCantFix(J1, 'pole fell', 'D'), {});
  await m.api.flush();
  const a = m.calls[0].body.body;
  assert.equal(a.p_action, 'cantfix');
  assert.equal(a.p_note, 'pole fell');
});

test('the pad component: digits, clear, delete, 8-digit cap', () => {
  assert.equal(SJDone.padApply('12', '3'), '123');
  assert.equal(SJDone.padApply('123', 'b'), '12');
  assert.equal(SJDone.padApply('123', 'x'), '');
  assert.equal(SJDone.padApply('12345678', '9'), '12345678');
  assert.ok(SJDone.padHtml().includes('data-pad="0"'));
});

// ---- fix round 1 ----
test('flagged direct-send None Done: Send again (resubmit) goes out with p_pin_offline=true and no PIN', async () => {
  let n1 = 0;
  const m = mk(() => (++n1 === 1 ? { ok: false, result: 'photo_required' } : { ok: true, result: 'ok' }));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'flagged');
  const q = await m.store.all('queue');
  assert.equal(q.length, 1);
  assert.equal(q[0].payload.pin_offline, true);
  assert.ok(!(await dump(m)).includes(PIN));
  await m.api.resubmit(q[0].id, {});
  await m.api.flush();
  const b = m.calls[1].body.body;
  assert.equal(b.p_pin_offline, true);
  assert.equal(b.p_pin, null);
});

test('flagged direct send with a photo: the uploaded path is kept for Send again, no stray photo item', async () => {
  let ev = 0;
  const m = mk((b) => b.kind === 'job_photo' ? { ok: true, path: 'p/9.jpg' } : (++ev === 1 ? { ok: false, result: 'not_yours' } : { ok: true, result: 'ok' }));
  await logged(m);
  const out = await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(20)]) });
  assert.equal(out.mode, 'flagged');
  const q = await m.store.all('queue');
  assert.equal(q.length, 1);
  assert.equal(q[0].payload.photo, 'p/9.jpg');
  assert.ok(!q[0].payload.photo_ref);
  assert.equal((await m.store.all('photos')).length, 0);
});

test('direct send times out: treated as a network error, the saved copy waits (same id)', async () => {
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch: () => new Promise(() => {}), uuid, now: () => new Date('2026-12-07T01:00:00Z'), url: 'x', directTimeoutMs: 20 });
  await store.put('kv', 'session', 'S1');
  await store.put('kv', 'person', { name: 'Ana', role: 'lineman' });
  const out = await api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(20)]) });
  assert.equal(out.mode, 'queued');
  const q = await store.all('queue');
  assert.equal(q.filter((x) => x.state === 'waiting').length, 2); // event + photo
  assert.equal((await store.all('photos')).length, 1);
  assert.ok(!JSON.stringify(await store.all('queue')).includes(PIN));
});

test('a kill after the store write but before the answer leaves a waiting item and the photo', async () => {
  let seen = null;
  const store = SJStore.memory();
  const fetch = async (u, init) => {
    const b = JSON.parse(init.body);
    if (b.kind === 'rpc') { // the app is "killed" here: look at what the store holds right now
      seen = { q: await store.all('queue'), photos: await store.all('photos'), id: b.body.p_client_id };
      return new Promise(() => {});
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, path: 'p/1.jpg' }) };
  };
  const api = SJApi.create({ store, fetch, uuid, now: () => new Date('2026-12-07T01:00:00Z'), url: 'x', directTimeoutMs: 30 });
  await store.put('kv', 'session', 'S1');
  await store.put('kv', 'person', { name: 'Ana', role: 'lineman' });
  await api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(20)]) });
  const ev = seen.q.find((x) => x.kind === 'event');
  assert.equal(ev.id, seen.id);
  assert.equal(ev.state, 'waiting');
  assert.equal(ev.payload.pin_offline, true);
  assert.ok(!JSON.stringify(seen.q).includes(PIN));
  assert.equal(seen.photos.length, 1);
});

test('isRepeat: only after a Done that carried parts; a prior "none" Done is asked again', () => {
  const j = { id: J1, dispatched_at: 'D' };
  const k = J1 + '|D';
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done', withMats: true } }, [], true), true);
  // A did "none"+PIN (still down), B did "none"+PIN (still down): nobody has parts recorded -> ask again
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done', withMats: false } }, [], true), false);
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done' } }, [], true), false); // older memory without the flag
  assert.equal(SJDone.isRepeat(j, {}, [], true), false);
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done', withMats: true } }, [], false), false); // not still down
  const fl = [{ state: 'flag', code: 'materials_required', payload: { job_id: J1, action: 'done', dk: 'D' } }];
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done', withMats: true } }, fl, true), false); // refused once: never a repeat
  const other = [{ state: 'flag', code: 'materials_required', payload: { job_id: J1, action: 'done', dk: 'OLD' } }];
  assert.equal(SJDone.isRepeat(j, { [k]: { action: 'done', withMats: true } }, other, true), true);
});

test('what kind of Done was accepted is remembered: parts -> withMats, none -> not, and a repeat keeps it', async () => {
  const m = mk(() => ({ ok: true, result: 'ok', line: 'still_down' }));
  await logged(m);
  await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal((await m.store.get('kv', 'res:ana'))[J1 + '|D'].withMats, false);
  await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D', materials: [{ item: 'clamp', qty: 1 }] }, {});
  await m.api.flush();
  assert.equal((await m.store.get('kv', 'res:ana'))[J1 + '|D'].withMats, true);
  await m.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, {}); // repeat without parts
  await m.api.flush();
  assert.equal((await m.store.get('kv', 'res:ana'))[J1 + '|D'].withMats, true);
});

// ---- fix round 2: in-flight guard ----
function mkRaw(fetch, extra = {}) {
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch, uuid, now: () => new Date('2026-12-07T01:00:00Z'), url: 'x', ...extra });
  return { store, api };
}
async function loggedRaw(r) {
  await r.store.put('kv', 'session', 'S1');
  await r.store.put('kv', 'person', { name: 'Ana', role: 'lineman' });
}
const ok200 = (o) => ({ ok: true, status: 200, json: async () => o });

test('a flush during a hanging direct send sends nothing for that event or its photo', async () => {
  const seen = [];
  let release;
  const fetch = async (u, init) => {
    const b = JSON.parse(init.body);
    seen.push(b.kind === 'job_photo' ? 'photo' : b.body.p_action + ':' + b.body.p_client_id);
    if (b.kind === 'job_photo') return ok200({ ok: true, path: 'p/1.jpg' });
    return new Promise((res) => { release = () => res(ok200({ ok: true, result: 'ok' })); });
  };
  const r = mkRaw(fetch, { directTimeoutMs: 5000 });
  await loggedRaw(r);
  const direct = r.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true, blob: new Blob([new Uint8Array(20)]) });
  await new Promise((x) => setTimeout(x, 20));
  assert.equal(seen.length, 2); // the direct photo and the direct event
  const s = await r.api.flush();
  assert.equal(seen.length, 2, 'flush added no request');
  assert.equal(s.sent, 0);
  release();
  const out = await direct;
  assert.equal(out.mode, 'sent');
  assert.equal((await r.store.all('queue')).length, 0);
  assert.equal((await r.store.all('photos')).length, 0);
});

test('after a timeout the ids stay held for the cool-off, then a normal flush replays the same id', async () => {
  const ids = [];
  const fetch = async (u, init) => {
    const b = JSON.parse(init.body);
    ids.push(b.body.p_client_id + ':' + b.body.p_pin_offline);
    if (ids.length === 1) return new Promise(() => {});
    return ok200({ ok: true, result: 'ok' });
  };
  const r = mkRaw(fetch, { directTimeoutMs: 20, coolOffMs: 120 });
  await loggedRaw(r);
  const out = await r.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'queued');
  assert.equal(out.held, true);
  await r.api.flush();
  assert.equal(ids.length, 1, 'held during cool-off');
  await new Promise((x) => setTimeout(x, 160));
  await r.api.flush();
  assert.equal(ids.length, 2);
  assert.equal(ids[1], ids[0].replace(':false', ':true')); // same id, now pin_offline
  assert.equal((await r.store.all('queue')).length, 0);
});

test('a refusal never re-creates an item that is already gone', async () => {
  let r;
  const fetch = async (u, init) => {
    await r.store.del('queue', JSON.parse(init.body).body.p_client_id); // someone else dropped it meanwhile
    return ok200({ ok: false, result: 'not_yours' });
  };
  r = mkRaw(fetch);
  await loggedRaw(r);
  const out = await r.api.sendEvent({ job_id: J1, action: 'done', dk: 'D' }, { pin: PIN, online: true });
  assert.equal(out.mode, 'flagged');
  assert.equal((await r.store.all('queue')).length, 0);
});

test('flush photo step does not bring back an event dropped during the upload', async () => {
  let r;
  const fetch = async (u, init) => {
    const b = JSON.parse(init.body);
    if (b.kind === 'job_photo') {
      for (const it of await r.store.all('queue')) if (it.kind === 'event') await r.store.del('queue', it.id);
      return ok200({ ok: true, path: 'p/2.jpg' });
    }
    return ok200({ ok: true, result: 'ok' });
  };
  r = mkRaw(fetch);
  await loggedRaw(r);
  await r.api.sendEvent({ job_id: J1, action: 'done', dk: 'D', materials: [{ item: 'clamp', qty: 1 }] }, { blob: new Blob([new Uint8Array(20)]) });
  const s = await r.api.flush();
  assert.equal(s.sent, 0);
  assert.equal((await r.store.all('queue')).length, 0);
  assert.equal((await r.store.all('photos')).length, 0);
});

test('a photo whose Blob is gone and whose event is already dropped is removed, not flagged', async () => {
  const r = mkRaw(async () => ok200({ ok: true, result: 'ok' }));
  await loggedRaw(r);
  await r.store.put('queue', 'ph1', { id: 'ph1', kind: 'photo', at: '2026-12-07T01:00:00Z', payload: { job_id: J1 }, state: 'waiting', reason: null });
  const s = await r.api.flush();
  assert.equal(s.flagged, 0);
  assert.equal((await r.store.all('queue')).length, 0);
});

test('a photo whose Blob is gone while its event still waits is still flagged (event too)', async () => {
  const r = mkRaw(async () => ok200({ ok: true, result: 'ok' }));
  await loggedRaw(r);
  await r.store.put('queue', 'ph1', { id: 'ph1', kind: 'photo', at: '2026-12-07T01:00:00Z', payload: { job_id: J1 }, state: 'waiting', reason: null });
  await r.store.put('queue', 'ev1', { id: 'ev1', kind: 'event', at: '2026-12-07T01:00:01Z', payload: { job_id: J1, action: 'done', photo_ref: 'ph1' }, state: 'waiting', reason: null });
  const s = await r.api.flush();
  assert.equal(s.flagged, 1);
  assert.equal((await r.store.get('queue', 'ev1')).state, 'flag');
});
