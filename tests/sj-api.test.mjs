import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SJStore = require('../jobs/js/sj-store.js');
const SJApi = require('../jobs/js/sj-api.js');

const J1 = '11111111-1111-4111-8111-111111111111';
let n = 0;
const uuid = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');

// fake gateway: handler(body) -> object (JSON answer) | Error (network failure)
function mk(handler, opts = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const r = handler(body, calls.length);
    if (r instanceof Error) throw r;
    return { ok: true, status: r.__status || 200, json: async () => r };
  };
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch, uuid, now: () => opts.now || new Date('2026-12-07T01:00:00Z'), url: 'https://gw.test/fn' });
  return { api, store, calls };
}
async function logged(m) {
  await m.store.put('kv', 'session', 'S1');
  await m.store.put('kv', 'person', { name: 'Ana', role: 'lineman' });
}
const ev = (id, at, extra = {}) => ({ id, kind: 'event', at, state: 'waiting', payload: { job_id: J1, action: 'arrived', ...extra } });

test('flush sends in field-time order', async () => {
  const m = mk((b) => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('queue', 'b', ev('b', '2026-12-07T02:00:00Z'));
  await m.store.put('queue', 'a', ev('a', '2026-12-07T01:00:00Z'));
  await m.store.put('queue', 'c', ev('c', '2026-12-07T03:00:00Z'));
  const r = await m.api.flush();
  assert.deepEqual(m.calls.map((c) => c.body.body.p_client_id), ['a', 'b', 'c']);
  assert.equal(m.calls[0].body.kind, 'rpc');
  assert.equal(m.calls[0].body.fn, 'sj_job_event_v2');
  assert.equal(m.calls[0].body.body.p_session, 'S1');
  assert.equal(m.calls[0].init.headers['x-gw-token'], undefined);
  assert.equal((await m.store.all('queue')).length, 0);
  assert.equal(r.sent, 3);
});

test('flush drops ok and keeps network failures', async () => {
  let k = 0;
  const m = mk(() => (++k === 2 ? new TypeError('offline') : { ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('queue', 'a', ev('a', '2026-12-07T01:00:00Z'));
  await m.store.put('queue', 'b', ev('b', '2026-12-07T02:00:00Z'));
  await m.store.put('queue', 'c', ev('c', '2026-12-07T03:00:00Z'));
  const r = await m.api.flush();
  const left = (await m.store.all('queue')).map((x) => x.id).sort();
  assert.deepEqual(left, ['b', 'c']); // a sent; b hit the network failure; flush stopped, c untouched
  assert.equal(r.stopped, 'network');
  assert.equal(m.calls.length, 2);
});

test('flagged items stay with a reason; relogin pauses and keeps everything', async () => {
  const m = mk((b) => (b.body.p_client_id === 'a' ? { ok: false, result: 'not_yours' } : { ok: false, error: 'session_revoked' }));
  await logged(m);
  await m.store.put('queue', 'a', ev('a', '2026-12-07T01:00:00Z'));
  await m.store.put('queue', 'b', ev('b', '2026-12-07T02:00:00Z'));
  const r = await m.api.flush();
  const a = await m.store.get('queue', 'a');
  assert.equal(a.state, 'flag');
  assert.equal(a.reason, 'This job was moved');
  assert.equal(r.stopped, 'relogin');
  assert.equal(await m.store.get('kv', 'needs_login'), true);
  assert.ok(await m.store.get('queue', 'b'));
  // a paused queue does not send until login clears it
  m.calls.length = 0;
  await m.api.flush();
  assert.equal(m.calls.length, 0);
});

test('resubmit gives a flagged item a NEW client_id and marks the old one superseded', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('queue', 'a', { ...ev('a', '2026-12-07T01:00:00Z'), state: 'flag', reason: 'x' });
  const nu = await m.api.resubmit('a', { note: 'fixed' });
  assert.notEqual(nu.id, 'a');
  assert.equal(nu.payload.note, 'fixed');
  assert.equal((await m.store.get('queue', 'a')).state, 'superseded');
  await m.api.flush();
  assert.equal(m.calls.length, 1);
  assert.equal(m.calls[0].body.body.p_client_id, nu.id);
});

test('photo uploads before its event and the event carries the returned path', async () => {
  const m = mk((b) => (b.kind === 'job_photo' ? { ok: true, path: 'job-photos/2026-12/x.jpg' } : { ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('photos', 'p1', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' }));
  // the event is EARLIER than the photo item to prove photo-first is by dependency, not by time
  await m.store.put('queue', 'e1', ev('e1', '2026-12-07T01:00:00Z', { action: 'done', photo_ref: 'p1' }));
  await m.store.put('queue', 'p1', { id: 'p1', kind: 'photo', at: '2026-12-07T02:00:00Z', state: 'waiting', payload: { job_id: J1 } });
  await m.api.flush();
  assert.equal(m.calls.length, 2);
  assert.equal(m.calls[0].body.kind, 'job_photo');
  assert.equal(m.calls[0].body.session, 'S1');
  assert.equal(m.calls[0].body.job_id, J1);
  assert.match(m.calls[0].body.data_base64, /^\/9j\//);
  assert.equal(m.calls[1].body.fn, 'sj_job_event_v2');
  assert.equal(m.calls[1].body.body.p_photo, 'job-photos/2026-12/x.jpg');
  assert.equal((await m.store.all('queue')).length, 0);
  assert.equal((await m.store.all('photos')).length, 0);
});

test('failed photo upload: the event is not sent and stays waiting', async () => {
  const m = mk((b) => new TypeError('offline'));
  await logged(m);
  await m.store.put('photos', 'p1', new Blob([new Uint8Array([0xff, 0xd8, 0xff])]));
  await m.store.put('queue', 'e1', ev('e1', '2026-12-07T01:00:00Z', { action: 'done', photo_ref: 'p1' }));
  await m.store.put('queue', 'p1', { id: 'p1', kind: 'photo', at: '2026-12-07T01:00:00Z', state: 'waiting', payload: { job_id: J1 } });
  await m.api.flush();
  assert.equal(m.calls.length, 1);
  assert.equal((await m.store.get('queue', 'e1')).state, 'waiting');
  assert.equal((await m.store.get('queue', 'e1')).payload.photo, undefined);
});

test('loadDay online saves a snapshot; falls back to it when fetch rejects', async () => {
  let online = true;
  const day = { ok: true, person: { name: 'Ana', role: 'lineman' }, partner_today: 'Ben', banners: [], jobs: [{ id: J1 }], server_time: 'x' };
  const m = mk(() => (online ? day : new TypeError('offline')));
  await logged(m);
  const a = await m.api.loadDay();
  assert.equal(a.jobs.length, 1);
  assert.equal(a.offline, false);
  online = false;
  const b = await m.api.loadDay();
  assert.equal(b.offline, true);
  assert.equal(b.jobs[0].id, J1);
  assert.equal(b.partner_today, 'Ben');
});

test('login stores session and pin_check, never the PIN', async () => {
  const m = mk(() => ({ ok: true, session: 'S9', person: { name: 'Ana', role: 'lineman' }, pin_check: { salt: 's', hash: 'h' } }));
  const r = await m.api.login('Ana', '1234');
  assert.equal(r.ok, true);
  assert.equal(await m.store.get('kv', 'session'), 'S9');
  assert.deepEqual(await m.store.get('kv', 'pin_check'), { salt: 's', hash: 'h' });
  const dump = JSON.stringify([await m.store.all('kv'), await m.store.all('queue')]);
  assert.equal(dump.includes('1234'), false);
  assert.equal(m.calls[0].body.body.p_pin, '1234'); // sent to the server only
});

test('login refuses when another person has updates waiting on this phone', async () => {
  const m = mk(() => ({ ok: true, session: 'S9', person: { name: 'Ben', role: 'lineman' }, pin_check: {} }));
  await logged(m);
  await m.store.put('queue', 'a', ev('a', '2026-12-07T01:00:00Z'));
  const r = await m.api.login('Ben', '1111');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'pending_other');
  assert.equal(await m.store.get('kv', 'session'), 'S1');
});

test('markSeen enqueues exactly one seen event per job per person', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.api.markSeen(J1);
  await m.api.markSeen(J1);
  const q = await m.store.all('queue');
  assert.equal(q.length, 1);
  assert.equal(q[0].payload.action, 'seen');
  assert.equal(q[0].at, '2026-12-07T01:00:00.000Z');
});

test('enqueue event: payload maps to sj_job_event_v2 args with p_at = field time', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.api.enqueue('event', { job_id: J1, action: 'onway', lat: 8.5, lng: 123.3, accuracy: 9 });
  await m.api.flush();
  const a = m.calls[0].body.body;
  assert.equal(a.p_job_id, J1);
  assert.equal(a.p_action, 'onway');
  assert.equal(a.p_at, '2026-12-07T01:00:00.000Z');
  assert.equal(a.p_lat, 8.5);
  assert.equal(a.p_accuracy, 9);
  assert.equal(a.p_note, null);
  assert.equal(a.p_pin_offline, false);
});

// ---- fix round 1 ----
const flagged = (id) => ({ ...ev(id, '2026-12-07T01:00:00Z'), state: 'flag', reason: 'This job was moved' });

test('logout with only flagged items: asks to confirm, then marks them removed (kept, hidden, never sent)', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('queue', 'f1', flagged('f1'));
  await m.store.put('queue', 'f2', flagged('f2'));
  const ask = await m.api.logout();
  assert.deepEqual([ask.ok, ask.error, ask.count], [false, 'flagged', 2]);
  assert.equal(await m.store.get('kv', 'session'), 'S1');
  const r = await m.api.logout({ confirmRemove: true });
  assert.equal(r.ok, true);
  assert.equal((await m.store.get('queue', 'f1')).state, 'removed');
  assert.equal((await m.store.get('queue', 'f2')).state, 'removed');
  assert.equal(await m.store.get('kv', 'session'), undefined);
  await m.store.put('kv', 'session', 'S2');
  await m.api.flush();
  assert.equal(m.calls.length, 0); // removed items are never sent
});

test('logout with waiting items is still blocked, even with confirm', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.store.put('queue', 'a', ev('a', '2026-12-07T01:00:00Z'));
  await m.store.put('queue', 'f1', flagged('f1'));
  const r = await m.api.logout({ confirmRemove: true });
  assert.deepEqual([r.ok, r.error], [false, 'pending']);
  assert.equal((await m.store.get('queue', 'f1')).state, 'flag');
});

test('a second person can log in when only flagged or removed items remain', async () => {
  const m = mk(() => ({ ok: true, session: 'S9', person: { name: 'Ben', role: 'lineman' }, pin_check: {} }));
  await logged(m);
  await m.store.put('queue', 'f1', flagged('f1'));
  await m.store.put('queue', 'r1', { ...flagged('r1'), state: 'removed' });
  const r = await m.api.login('Ben', '1111');
  assert.equal(r.ok, true);
  assert.equal(await m.store.get('kv', 'session'), 'S9');
});

test('remove() takes one refused item (and its refused photo) off the phone', async () => {
  const m = mk(() => ({ ok: true }));
  await logged(m);
  await m.store.put('queue', 'p1', { id: 'p1', kind: 'photo', at: 'x', state: 'flag', reason: 'r', payload: { job_id: J1 } });
  await m.store.put('queue', 'e1', { ...flagged('e1'), payload: { job_id: J1, action: 'done', photo_ref: 'p1' } });
  assert.equal((await m.api.remove('e1')).ok, true);
  assert.equal((await m.store.get('queue', 'e1')).state, 'removed');
  assert.equal((await m.store.get('queue', 'p1')).state, 'removed');
  await m.store.put('queue', 'w', ev('w', 'x'));
  assert.equal((await m.api.remove('w')).ok, false); // waiting items cannot be removed
});

async function photoSetup(m) {
  await logged(m);
  await m.store.put('photos', 'p1', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]));
  await m.store.put('queue', 'p1', { id: 'p1', kind: 'photo', at: '2026-12-07T01:00:00Z', state: 'waiting', payload: { job_id: J1 } });
  await m.store.put('queue', 'e1', ev('e1', '2026-12-07T01:00:01Z', { action: 'done', photo_ref: 'p1' }));
}

test('photo upload: session_revoked pauses for login and keeps the photo and its event waiting', async () => {
  const m = mk(() => ({ ok: false, error: 'session_revoked' }));
  await photoSetup(m);
  const r = await m.api.flush();
  assert.equal(r.stopped, 'relogin');
  assert.equal(await m.store.get('kv', 'needs_login'), true);
  assert.equal((await m.store.get('queue', 'p1')).state, 'waiting');
  assert.equal((await m.store.get('queue', 'e1')).state, 'waiting');
});

test('photo upload: not_enabled keeps everything, stops, flags nothing', async () => {
  const m = mk(() => ({ ok: false, error: 'not_enabled' }));
  await photoSetup(m);
  const r = await m.api.flush();
  assert.equal(r.stopped, 'server');
  assert.equal((await m.store.get('queue', 'p1')).state, 'waiting');
  assert.equal((await m.store.get('queue', 'e1')).state, 'waiting');
  assert.equal(await m.store.get('kv', 'needs_login'), undefined);
});

test('refused photo flags its event too; Send again re-queues the photo and the event goes out after it', async () => {
  let refuse = true;
  const m = mk((b) => (b.kind === 'job_photo'
    ? (refuse ? { ok: false, error: 'too_large' } : { ok: true, path: 'job-photos/x.jpg' }) : { ok: true, result: 'ok' }));
  await photoSetup(m);
  await m.api.flush();
  const e1 = await m.store.get('queue', 'e1');
  assert.equal(e1.state, 'flag');
  assert.equal(e1.reason, 'The photo is too big to send');
  assert.equal((await m.api.counts()).flagged.length, 1); // only the event is listed, not the photo item
  refuse = false;
  const nu = await m.api.resubmit('e1', {});
  assert.notEqual(nu.payload.photo_ref, 'p1');
  assert.equal((await m.store.get('queue', 'p1')).state, 'superseded');
  m.calls.length = 0;
  await m.api.flush();
  assert.deepEqual(m.calls.map((c) => c.body.kind === 'job_photo' ? 'photo' : c.body.body.p_action), ['photo', 'done']);
  assert.equal(m.calls[1].body.body.p_photo, 'job-photos/x.jpg');
});

test('markSeen is per dispatch: a re-dispatch of the same job sends a new seen', async () => {
  const m = mk(() => ({ ok: true, result: 'ok' }));
  await logged(m);
  await m.api.markSeen(J1, '2026-12-07T01:00:00Z');
  await m.api.markSeen(J1, '2026-12-07T01:00:00Z');
  await m.api.markSeen(J1, '2026-12-07T05:00:00Z');
  assert.equal((await m.store.all('queue')).length, 2);
});

test('sent steps are remembered per dispatch only after the server accepts them', async () => {
  const m = mk((b) => (b.body.p_action === 'arrived' ? { ok: false, result: 'not_yours' } : { ok: true, result: 'ok' }));
  await logged(m);
  await m.api.enqueue('event', { job_id: J1, action: 'onway', dk: 'D1' });
  await m.api.enqueue('event', { job_id: J1, action: 'arrived', dk: 'D1' });
  await m.api.flush();
  const did = await m.store.get('kv', 'did:ana');
  assert.deepEqual(did[J1 + '|D1'], ['onway']); // the refused Arrived is not remembered as done
  assert.equal(did[J1 + '|D2'], undefined);
});

// ---- final review fix wave: logout drops the push subscription (best effort, never blocks) ----
function mkNav(m, nav) {
  return SJApi.create({ store: m.store, fetch: async () => ({ status: 200, json: async () => ({ ok: true }) }), uuid, nav, url: 'https://gw.test/fn' });
}
test('logout unsubscribes this phone from push (fire-and-forget)', async () => {
  const m = mk(() => ({ ok: true }));
  await logged(m);
  let unsub = 0;
  const nav = { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ unsubscribe: async () => { unsub++; return true; } }) } }) } };
  const api = mkNav(m, nav);
  const r = await api.logout();
  assert.equal(r.ok, true);
  assert.equal(await m.store.get('kv', 'session'), undefined);
  await new Promise((res) => setTimeout(res, 10));
  assert.equal(unsub, 1);
});
test('logout still succeeds when push unsubscribe throws, hangs or has no service worker', async () => {
  for (const nav of [
    { serviceWorker: { getRegistration: () => { throw new Error('boom'); } } },
    { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => { throw new Error('x'); } } }) } },
    { serviceWorker: { getRegistration: () => new Promise(() => {}) } },
    { serviceWorker: { getRegistration: async () => undefined } },
    {},
    null,
  ]) {
    const m = mk(() => ({ ok: true }));
    await logged(m);
    const r = await mkNav(m, nav).logout();
    assert.equal(r.ok, true);
    assert.equal(await m.store.get('kv', 'session'), undefined);
  }
});
