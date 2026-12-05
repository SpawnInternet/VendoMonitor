import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SJ = require('../jobs/js/sj-core.js');
const SJStore = require('../jobs/js/sj-store.js');
const SJApi = require('../jobs/js/sj-api.js');
const { SJGps, SJPush } = require('../jobs/js/sj-gps.js');

const MON_10 = Date.parse('2026-12-07T02:00:00Z');  // Monday 10:00 Manila
const SUN_12 = Date.parse('2026-12-06T04:00:00Z');  // Sunday 12:00 Manila
let n = 0;
const uuid = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
const J1 = '11111111-1111-4111-8111-111111111111';

function mk(handler, clock) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const r = handler ? handler(body, calls.length) : { ok: true };
    if (r instanceof Error) throw r;
    return { ok: true, status: 200, json: async () => r };
  };
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch, uuid, now: () => new Date(clock.ms), url: 'https://gw.test/fn' });
  return { api, store, calls };
}
async function logged(m, name = 'Ana') {
  await m.store.put('kv', 'session', 'S1');
  await m.store.put('kv', 'person', { name, role: 'lineman' });
}
function fakeGeo() {
  const g = { watches: [], cleared: [], current: null };
  let id = 0;
  g.watchPosition = (ok, err, opts) => { g.watches.push({ id: ++id, ok, err, opts }); return id; };
  g.clearWatch = (i) => { g.cleared.push(i); };
  g.getCurrentPosition = (ok, err) => { if (g.current) ok(g.current); else err({ code: 1 }); };
  g.emit = (ms, lat, lng, acc, which) => {
    const w = which || g.watches[g.watches.length - 1];
    w.ok({ timestamp: ms, coords: { latitude: lat, longitude: lng, accuracy: acc } });
  };
  return g;
}
const gpsItems = async (m) => (await m.store.all('queue')).filter((q) => q.kind === 'gps');
const settle = () => new Promise((r) => setTimeout(r, 5));

test('no points recorded on Sunday (and the watch is not even started)', async () => {
  const clock = { ms: SUN_12 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true });
  g.start();
  assert.equal(geo.watches.length, 0);
  assert.equal(g.state(), 'off');
  // a watch started on Monday keeps no point once the clock is on Sunday, and is cleared
  clock.ms = MON_10; g.evaluate();
  assert.equal(geo.watches.length, 1);
  assert.equal(geo.watches[0].opts.enableHighAccuracy, true);
  assert.equal(geo.watches[0].opts.maximumAge, 0);
  clock.ms = SUN_12; g.evaluate();
  assert.deepEqual(geo.cleared, [1]);
  geo.emit(SUN_12, 8.58, 123.34, 5, geo.watches[0]);
  await settle();
  assert.equal((await gpsItems(m)).length, 0);
});

test('Sunday with an in-progress job still records (R11); hidden app never watches', async () => {
  const clock = { ms: SUN_12 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  let vis = true;
  const jobs = [{ id: J1, status: 'in_progress' }];
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => jobs, visible: () => vis });
  g.start();
  assert.equal(geo.watches.length, 1);
  geo.emit(SUN_12, 8.58, 123.34, 5);
  await settle();
  const it = await gpsItems(m);
  assert.equal(it.length, 1);
  assert.equal(it[0].payload.job, J1);
  vis = false; g.evaluate();
  assert.equal(geo.cleared.length, 1);
  assert.equal(g.state(), 'off');
});

test('points are filtered by keepPoint; job is the single in-progress job else null', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  let jobs = [];
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => jobs, visible: () => true });
  g.start();
  geo.emit(MON_10, 8.58, 123.34, 50);                 // too rough
  geo.emit(MON_10 + 1000, 8.58, 123.34, 10);          // kept (first)
  geo.emit(MON_10 + 31000, 8.58, 123.34, 10);         // same spot, 30 s -> dropped
  jobs = [{ id: J1, status: 'in_progress' }];
  geo.emit(MON_10 + 40000, 8.5803, 123.34, 8);        // ~33 m away -> kept
  jobs = [{ id: J1, status: 'in_progress' }, { id: 'J2', status: 'in_progress' }];
  geo.emit(MON_10 + 50000, 8.5810, 123.34, 8);        // kept, two open jobs -> null
  await settle();
  const it = (await gpsItems(m)).sort((a, b) => a.payload.t < b.payload.t ? -1 : 1);
  assert.equal(it.length, 3);
  assert.equal(it[0].payload.t, new Date(MON_10 + 1000).toISOString());
  assert.match(it[0].payload.t, /Z$/);
  assert.deepEqual(it.map((x) => x.payload.job), [null, J1, null]);
  assert.equal(it[0].payload.person, 'ana');
  assert.equal(it[0].payload.acc, 10);
  assert.equal(g.state(), 'on');
});

test('permission denied -> blocked state and the watch is cleared', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const states = [];
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, onState: (s) => states.push(s) });
  g.start();
  geo.watches[0].err({ code: 1 });
  assert.equal(g.state(), 'blocked');
  assert.deepEqual(geo.cleared, [1]);
  clock.ms += 60000; g.evaluate();
  assert.equal(geo.watches.length, 1, 'does not retry while blocked');
  assert.deepEqual(states, ['on', 'blocked']);
});

function seedGps(store, count, { t0 = MON_10, person = 'ana', step = 1000 } = {}) {
  const ps = [];
  for (let i = 0; i < count; i++) {
    const id = 'g' + String(i).padStart(5, '0') + '-' + person;
    ps.push(store.put('queue', id, { id, kind: 'gps', at: new Date(t0 + i * step).toISOString(), state: 'waiting', reason: null,
      payload: { t: new Date(t0 + i * step).toISOString(), lat: 8.58, lng: 123.34, acc: 9, job: null, person } }));
  }
  return Promise.all(ps);
}

test('batch split at 500: one trail upload per <=500, all dropped on ok', async () => {
  const clock = { ms: MON_10 + 3600000 };
  const m = mk((b) => ({ ok: true, received: b.body.p_points.length, saved: b.body.p_points.length, dropped: 0 }), clock);
  await logged(m);
  await seedGps(m.store, 1203);
  const s = await m.api.flush();
  assert.equal(m.calls.length, 2, 'at most 2 batches per flush');
  await m.api.flush();
  const g = m.calls.filter((c) => c.fn === 'sj_gps_push_v2');
  assert.deepEqual(g.map((c) => c.body.p_points.length), [500, 500, 203]);
  assert.equal(g[0].body.p_session, 'S1');
  assert.deepEqual(Object.keys(g[0].body.p_points[0]).sort(), ['acc', 'job', 'lat', 'lng', 't']);
  assert.equal((await gpsItems(m)).length, 0);
  assert.equal(s.stopped, null);
  assert.equal(s.sent, 0, 'telemetry is not counted as sent work');
});

test('points older than 7 days are dropped before sending', async () => {
  const clock = { ms: MON_10 };
  const m = mk((b) => ({ ok: true }), clock); await logged(m);
  await seedGps(m.store, 3, { t0: MON_10 - 8 * 86400000 });
  await m.store.put('queue', 'fresh', { id: 'fresh', kind: 'gps', at: new Date(MON_10 - 1000).toISOString(), state: 'waiting', reason: null,
    payload: { t: new Date(MON_10 - 1000).toISOString(), lat: 8.58, lng: 123.34, acc: 9, job: null, person: 'ana' } });
  await m.api.flush();
  const g = m.calls.filter((c) => c.fn === 'sj_gps_push_v2');
  assert.equal(g.length, 1);
  assert.equal(g[0].body.p_points.length, 1);
  assert.equal((await gpsItems(m)).length, 0);
});

test('storage cap: at most 5000 gps items kept, oldest dropped (even when offline)', async () => {
  const clock = { ms: MON_10 + 3600000 };
  const m = mk(() => new Error('offline'), clock); await logged(m);
  await seedGps(m.store, 5100);
  const s = await m.api.flush();
  assert.equal(s.stopped, null, 'telemetry failing never reports a stop for the real work');
  const it = await gpsItems(m);
  assert.equal(it.length, 5000);
  const times = it.map((x) => x.payload.t).sort();
  assert.equal(times[0], new Date(MON_10 + 100 * 1000).toISOString(), 'the 100 oldest are gone');
});

test('gps items of another person are never sent under this session', async () => {
  const clock = { ms: MON_10 + 3600000 };
  const m = mk((b) => ({ ok: true }), clock); await logged(m, 'Ana');
  await seedGps(m.store, 4, { person: 'bob' });
  await m.api.flush();
  assert.equal(m.calls.filter((c) => c.fn === 'sj_gps_push_v2').length, 0);
  assert.equal((await gpsItems(m)).length, 0, 'dropped, not kept');
});

test('gps answers: off:true drops, network keeps, bad_session keeps and asks for login', async () => {
  const clock = { ms: MON_10 + 3600000 };
  let mode = 'off';
  const m = mk(() => mode === 'off' ? { ok: true, received: 2, saved: 0, dropped: 2, off: true }
    : mode === 'net' ? new Error('x') : { ok: false, error: 'bad_session' }, clock);
  await logged(m);
  await seedGps(m.store, 2);
  await m.api.flush();
  assert.equal((await gpsItems(m)).length, 0);
  await seedGps(m.store, 2); mode = 'net';
  await m.api.flush();
  assert.equal((await gpsItems(m)).length, 2);
  mode = 'bad';
  await m.api.flush();
  assert.equal((await gpsItems(m)).length, 2);
  assert.equal(await m.store.get('kv', 'needs_login'), true);
});

test('gps items never block logout or another person logging in, and are not counted', async () => {
  const clock = { ms: MON_10 };
  const m = mk((b) => b.fn === 'sj_login_v1'
    ? { ok: true, session: 'S2', person: { name: 'Bob', role: 'lineman' }, pin_check: { salt: 's', hash: 'h' } } : { ok: true }, clock);
  await logged(m, 'Ana');
  await seedGps(m.store, 3);
  assert.deepEqual(await m.api.counts(), { waiting: 0, flagged: [] });
  const li = await m.api.login('Bob', '1234');
  assert.equal(li.ok, true, 'other person can log in with Ana gps pending');
  const lo = await m.api.logout();
  assert.equal(lo.ok, true);
});

test('pin: stops early once 5 readings reach acc <= 8, then queues one pin item', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const prog = [];
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 5000 });
  const p = g.pin({ id: J1, dispatched_at: 'D1' }, { onProgress: (x) => prog.push(x) });
  for (let i = 0; i < 5; i++) geo.emit(MON_10 + i * 1000, 8.58 + i * 1e-7, 123.34, 6);
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(r.n, 5);
  assert.ok(geo.cleared.length >= 1, 'pin watch is cleared');
  const pins = (await m.store.all('queue')).filter((q) => q.kind === 'pin');
  assert.equal(pins.length, 1);
  const a = pins[0].payload.args;
  assert.equal(a.p_job_id, J1);
  assert.equal(a.p_client_id, pins[0].id);
  assert.equal(a.p_samples, 5);
  assert.ok(a.p_accuracy <= 8 && a.p_accuracy > 0);
  assert.equal(pins[0].payload.fn, 'sj_pin_location_v1');
  assert.ok(prog.length >= 5 && prog[prog.length - 1].n === 5);
});

test('pin: too rough (preciseFix null) enqueues nothing', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 30 });
  const p = g.pin({ id: J1, dispatched_at: 'D1' });
  for (let i = 0; i < 6; i++) geo.emit(MON_10 + i * 1000, 8.58, 123.34, 22);
  const r = await p;
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too_rough');
  assert.equal((await m.store.all('queue')).length, 0);
});

test('pin: server answers map to drop / flag with plain reasons', async () => {
  const clock = { ms: MON_10 };
  const item = { kind: 'pin', payload: {} };
  assert.equal(SJ.onServerResult(item, { ok: true, result: 'filled' }), 'drop');
  assert.equal(SJ.onServerResult(item, { ok: true, result: 'suggested' }), 'drop');
  assert.equal(SJ.onServerResult(item, { ok: true, result: 'too_rough' }), 'keep_flag');
  assert.equal(SJ.onServerResult(item, { ok: false, error: 'not_your_job' }), 'keep_flag');
  assert.equal(SJ.onServerResult(item, { ok: false, error: 'no_record' }), 'keep_flag');
  assert.equal(SJ.onServerResult(item, { ok: false, error: 'bad_session' }), 'keep_relogin');
  assert.equal(SJ.onServerResult(item, { networkError: true }), 'keep');
  assert.equal(SJ.onServerResult({ kind: 'event' }, { ok: true, result: 'ok' }), 'drop');
  assert.match(SJ.flagReason({ ok: false, error: 'not_your_job' }), /not your job/i);
  assert.match(SJ.flagReason({ ok: false, error: 'no_record' }), /record/i);
  assert.match(SJ.flagReason({ ok: true, result: 'too_rough' }), /rough/i);

  // end to end through flush
  for (const [ans, expectLeft, expectFlag] of [[{ ok: true, result: 'filled' }, 0, 0], [{ ok: true, result: 'suggested' }, 0, 0], [{ ok: false, error: 'no_record' }, 1, 1]]) {
    const m = mk(() => ans, clock); await logged(m);
    const geo = fakeGeo();
    const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 30 });
    const p = g.pin({ id: J1, dispatched_at: 'D1' });
    for (let i = 0; i < 5; i++) geo.emit(MON_10 + i * 1000, 8.58, 123.34, 6);
    await p;
    const s = await m.api.flush();
    const left = (await m.store.all('queue')).filter((q) => q.kind === 'pin');
    assert.equal(left.length, expectLeft);
    assert.equal(s.flagged, expectFlag);
    const sent = m.calls.find((c) => c.fn === 'sj_pin_location_v1');
    assert.equal(sent.body.p_session, 'S1');
    assert.equal(sent.body.p_job_id, J1);
    if (!expectLeft) {
      const pinned = await m.store.get('kv', 'pinned:ana');
      assert.equal(pinned[J1 + '|D1'], ans.result);
    } else assert.equal(left[0].state, 'flag');
  }
});

// ---- job alerts (web push) ----
function fakeNav({ permission = 'default' } = {}) {
  const calls = { subscribe: [], request: 0 };
  const sub = { toJSON: () => ({ endpoint: 'https://push.test/abc', keys: { p256dh: 'P256', auth: 'AUTH' } }) };
  const nav = {
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
    serviceWorker: { ready: Promise.resolve({ pushManager: {
      getSubscription: async () => null,
      subscribe: async (o) => { calls.subscribe.push(o); return sub; } } }) }
  };
  const N = { permission, requestPermission: async () => { calls.request++; N.permission = 'granted'; return 'granted'; } };
  return { nav, N, calls };
}

test('alerts: register sends endpoint, keys and a short UA with the right argument names', async () => {
  const clock = { ms: MON_10 };
  const fx = fakeNav({ permission: 'granted' });
  const m = mk((b) => b.fn === 'sj_push_config_v1' ? { key: 'BPA-test_key' } : { ok: true }, clock); await logged(m);
  const push = SJPush.create({ api: m.api, nav: fx.nav, Notification: fx.N, hasPush: true });
  const r = await push.register();
  assert.equal(r.ok, true);
  const cfg = m.calls.find((c) => c.fn === 'sj_push_config_v1');
  assert.deepEqual(cfg.body, {});
  const sub = m.calls.find((c) => c.fn === 'sj_push_subscribe_v1');
  assert.deepEqual(Object.keys(sub.body).sort(), ['p_endpoint', 'p_keys', 'p_session', 'p_ua']);
  assert.equal(sub.body.p_session, 'S1');
  assert.equal(sub.body.p_endpoint, 'https://push.test/abc');
  assert.deepEqual(sub.body.p_keys, { p256dh: 'P256', auth: 'AUTH' });
  assert.ok(sub.body.p_ua.length <= 80 && sub.body.p_ua.length > 0);
  const o = fx.calls.subscribe[0];
  assert.equal(o.userVisibleOnly, true);
  assert.ok(o.applicationServerKey instanceof Uint8Array);
});

test('alerts: never prompts unless asked; denied/unsupported are quiet', async () => {
  const clock = { ms: MON_10 };
  const fx = fakeNav({ permission: 'default' });
  const m = mk((b) => b.fn === 'sj_push_config_v1' ? { key: 'BPA-test_key' } : { ok: true }, clock); await logged(m);
  const push = SJPush.create({ api: m.api, nav: fx.nav, Notification: fx.N, hasPush: true });
  assert.equal(push.status(), 'default');
  let r = await push.register();
  assert.equal(r.ok, false); assert.equal(r.reason, 'needs_permission');
  assert.equal(fx.calls.request, 0); assert.equal(m.calls.length, 0);
  r = await push.register({ ask: true });
  assert.equal(r.ok, true); assert.equal(fx.calls.request, 1);

  const den = SJPush.create({ api: m.api, nav: fx.nav, Notification: { permission: 'denied' }, hasPush: true });
  assert.equal(den.status(), 'denied');
  assert.equal((await den.register({ ask: true })).reason, 'denied');
  const uns = SJPush.create({ api: m.api, nav: {}, Notification: undefined, hasPush: false });
  assert.equal(uns.status(), 'unsupported');
  assert.equal((await uns.register({ ask: true })).reason, 'unsupported');
});

test('alerts: network failure and empty key are reported, nothing thrown', async () => {
  const clock = { ms: MON_10 };
  const fx = fakeNav({ permission: 'granted' });
  let m = mk(() => new Error('offline'), clock); await logged(m);
  let push = SJPush.create({ api: m.api, nav: fx.nav, Notification: fx.N, hasPush: true });
  assert.equal((await push.register()).reason, 'network');
  m = mk((b) => b.fn === 'sj_push_config_v1' ? { key: '' } : { ok: true }, clock); await logged(m);
  push = SJPush.create({ api: m.api, nav: fx.nav, Notification: fx.N, hasPush: true });
  assert.equal((await push.register()).reason, 'not_configured');
});

// ---- service worker ----
test('service worker: click URL resolves against the scope; show and click handlers', async () => {
  const handlers = {}; const shown = []; const opened = []; let clientsList = [];
  const scope = 'https://spawninternet.github.io/VendoMonitor/jobs/';
  globalThis.self = {
    addEventListener: (t, f) => { handlers[t] = f; },
    registration: { scope, showNotification: (title, o) => { shown.push({ title, o }); return Promise.resolve(); } },
    location: { origin: 'https://spawninternet.github.io' },
    clients: { matchAll: async () => clientsList, openWindow: async (u) => { opened.push(u); }, claim: async () => {} },
    skipWaiting: () => {}
  };
  const sw = require('../jobs/sw-jobs.js');
  assert.equal(sw.clickUrl('./?job=abc', scope), scope + '?job=abc');
  assert.equal(sw.clickUrl(undefined, scope), scope);
  assert.equal(sw.clickUrl('https://example.org/x', scope), 'https://example.org/x');
  assert.equal(sw.CACHE, 'spawn-jobs-v0.3');
  assert.ok(sw.FILES.includes('js/sj-gps.js'));

  let waited = null;
  handlers.push({ data: { json: () => ({ title: 'New job', body: 'Check vendo 12', url: './?job=abc', tag: 'job-abc' }) }, waitUntil: (p) => { waited = p; } });
  await waited;
  assert.equal(shown[0].title, 'New job');
  assert.equal(shown[0].o.tag, 'job-abc');
  assert.match(shown[0].o.icon, /spawn-jobs-192\.png$/);
  assert.equal(shown[0].o.data.url, './?job=abc');

  // no open window -> open the resolved URL
  let closed = 0;
  handlers.notificationclick({ notification: { close: () => closed++, data: { url: './?job=abc' } }, waitUntil: (p) => { waited = p; } });
  await waited;
  assert.equal(closed, 1);
  assert.deepEqual(opened, [scope + '?job=abc']);

  // an open jobs window -> focus it and tell it which job
  const msgs = []; let focused = 0;
  clientsList = [{ url: scope + 'index.html', focus: async () => { focused++; }, postMessage: (m) => msgs.push(m) }];
  handlers.notificationclick({ notification: { close() {}, data: { url: './?job=xyz' } }, waitUntil: (p) => { waited = p; } });
  await waited;
  assert.equal(focused, 1);
  assert.deepEqual(msgs, [{ type: 'sj-open', url: scope + '?job=xyz' }]);
  assert.equal(opened.length, 1);
  delete globalThis.self;
});

test('pin: a transient "no fix yet" error does not abort; only denied does', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 5000 });
  const p = g.pin({ id: J1, dispatched_at: 'D1' });
  geo.watches[0].err({ code: 2 });
  for (let i = 0; i < 5; i++) geo.emit(MON_10 + i * 1000, 8.58, 123.34, 5);
  assert.equal((await p).ok, true);
  const g2 = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 5000 });
  const p2 = g2.pin({ id: J1, dispatched_at: 'D2' });
  geo.watches[geo.watches.length - 1].err({ code: 1 });
  assert.equal((await p2).reason, 'denied');
});

test('R15: five 15 m readings do NOT early-stop a pin (they wait for the time limit)', async () => {
  const clock = { ms: MON_10 };
  const m = mk(null, clock); await logged(m);
  const geo = fakeGeo();
  const g = SJGps.create({ api: m.api, geo, now: () => new Date(clock.ms), jobs: () => [], visible: () => true, pinMs: 80 });
  let done = false;
  const p = g.pin({ id: J1, dispatched_at: 'D1' }).then((r) => { done = true; return r; });
  for (let i = 0; i < 6; i++) geo.emit(MON_10 + i * 1000, 8.58, 123.34, 15);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(done, false, 'still collecting');
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(r.acc, 15);
});

test('gps backlog never delays field work: <=2 batches per flush, new steps go first, 20 s style timeout', async () => {
  const clock = { ms: MON_10 + 3600000 };
  let m; let injected = false;
  const order = [];
  // custom handler: while the first gps batch is "in flight", the lineman queues a Done
  const handler = (b) => {
    order.push(b.fn === 'sj_job_event_v2' ? 'event:' + b.body.p_action : b.fn);
    if (b.fn === 'sj_gps_push_v2' && !injected) {
      injected = true;
      m.store.put('queue', 'done1', { id: 'done1', kind: 'event', at: new Date(clock.ms).toISOString(), state: 'waiting', reason: null,
        payload: { job_id: J1, action: 'done', dk: 'D' } });
    }
    return { ok: true, result: 'ok' };
  };
  m = mk(handler, clock); await logged(m);
  await seedGps(m.store, 1700);
  const s = await m.api.flush();
  assert.deepEqual(order, ['sj_gps_push_v2', 'event:done', 'sj_gps_push_v2'], 'Done is sent between the batches, then at most 2 batches');
  assert.equal((await gpsItems(m)).length, 700, 'the rest waits for the next flush');
  assert.equal(s.stopped, null);
  await m.api.flush();
  assert.equal((await gpsItems(m)).length, 0);
});

test('gps post has a timeout: a stalled batch frees the flush and keeps the points', async () => {
  const clock = { ms: MON_10 + 3600000 };
  const calls = [];
  const fetch = (url, init) => { calls.push(JSON.parse(init.body)); return new Promise((_, rej) => { init.signal.addEventListener('abort', () => rej(new Error('aborted'))); }); };
  const store = SJStore.memory();
  const api = SJApi.create({ store, fetch, uuid, now: () => new Date(clock.ms), url: 'https://gw.test/fn', gpsTimeoutMs: 30 });
  await store.put('kv', 'session', 'S1'); await store.put('kv', 'person', { name: 'Ana' });
  await seedGps(store, 3);
  const t0 = Date.now();
  const s = await api.flush();
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(calls.length, 1);
  assert.equal(s.stopped, null);
  assert.equal((await store.all('queue')).length, 3);
});
