import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const O = createRequire(import.meta.url)('../jobs/js/sj-office.js');
const people = [
  { name: 'Rex', role: 'lineman', partner: 'Jayson' },
  { name: 'Jayson', role: 'lineman', partner: null },
  { name: 'Ben', role: 'field', partner: null }
];

test('pickable hides linemen for key jobs', () => {
  const r = O.pickable({ needs_key: true }, people);
  assert.deepEqual(r.map((p) => p.name), ['Ben']);
});
test('pickable shows everyone for non-key jobs', () => {
  assert.equal(O.pickable({ needs_key: false }, people).length, 3);
  assert.equal(O.pickable({}, people).length, 3);
});
test('deliveryTicks', () => {
  assert.equal(O.deliveryTicks({ sent_at: 'a' }), 'sent');
  assert.equal(O.deliveryTicks({ sent_at: 'a', received_at: 'b' }), 'received');
  assert.equal(O.deliveryTicks({ sent_at: 'a', received_at: 'b', seen_at: 'c' }), 'seen');
  assert.equal(O.deliveryTicks({ sent_at: 'a', seen_at: 'c' }), 'seen');
});
test('ageLabel', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const ago = (s) => new Date(now.getTime() - s * 1000).toISOString();
  assert.equal(O.ageLabel(ago(59), now), 'just now');
  assert.equal(O.ageLabel(ago(60), now), '1 min ago');
  assert.equal(O.ageLabel(ago(38 * 60), now), '38 min ago');
  assert.equal(O.ageLabel(ago(3 * 3600), now), '3 h ago');
  assert.equal(O.ageLabel(ago(50 * 3600), now), '2 d ago');
  assert.equal(O.ageLabel(null, now), '');
});
test('errorText maps codes to plain words', () => {
  assert.match(O.errorText('not_enabled'), /sj_v3/);
  assert.match(O.errorText('forbidden'), /Steph is not set up/);
  assert.match(O.errorText('key_job_needs_field'), /field personnel only/);
  assert.match(O.errorText('bad_status'), /refreshing/);
  assert.match(O.errorText('weird'), /weird/);
});
test('readAuth: ok, missing, old, not ok', () => {
  const now = 1000000000000;
  const mk = (v) => ({ getItem: () => v });
  assert.equal(O.readAuth(mk(JSON.stringify({ ok: true, token: 't', ts: now - 1000, user: 'Steph' })), now).token, 't');
  assert.equal(O.readAuth(mk(null), now), null);
  assert.equal(O.readAuth(mk('garbage'), now), null);
  assert.equal(O.readAuth(mk(JSON.stringify({ ok: false, token: 't', ts: now })), now), null);
  assert.equal(O.readAuth(mk(JSON.stringify({ ok: true, token: 't', ts: now - 25 * 3600 * 1000 })), now), null);
});
test('outByPerson: pair job appears under both', () => {
  const jobs = [
    { id: 1, status: 'dispatched', crew: ['Rex', 'Jayson'] },
    { id: 2, status: 'in_progress', crew: ['Rex'] },
    { id: 3, status: 'approved', crew: [] }
  ];
  const g = O.outByPerson(jobs);
  assert.deepEqual(g.Rex.map((j) => j.id), [1, 2]);
  assert.deepEqual(g.Jayson.map((j) => j.id), [1]);
  assert.equal(g.undefined, undefined);
});
test('partnerOffers: offers partner not already picked', () => {
  assert.deepEqual(O.partnerOffers(['Rex'], people, [people[2]].concat(people)).map((p) => p.name), ['Jayson']);
  assert.deepEqual(O.partnerOffers(['Rex', 'Jayson'], people, people), []);
});
test('buildPairs drops empty rows and sends the server shape {person, partner}', () => {
  assert.deepEqual(O.buildPairs([['Rex', 'Jayson'], ['', '']]), [{ person: 'Rex', partner: 'Jayson' }]);
  assert.deepEqual(O.buildPairs([['Rex', '']]), []);
});

test('lineFlagView uses the server strings line_still_down / line_back', () => {
  assert.deepEqual(O.lineFlagView('line_still_down'), { cls: 'flag down', text: 'Line still down' });
  assert.deepEqual(O.lineFlagView('line_back'), { cls: 'flag back', text: 'Line is back' });
  assert.equal(O.lineFlagView('still_down'), null);
  assert.equal(O.lineFlagView(null), null);
});

test('noMaterialsText: name, Manila h:mm AM/PM and the (offline) tag', () => {
  assert.equal(O.noMaterialsText({}), null);
  assert.equal(O.noMaterialsText({ no_materials_by: null }), null);
  // 06:14 UTC = 2:14 PM Manila
  assert.equal(O.noMaterialsText({ no_materials_by: 'Rex', no_materials_at: '2026-12-07T06:14:00Z', no_materials_offline: true }),
    'No materials — confirmed by Rex 2:14 PM (offline)');
  assert.equal(O.noMaterialsText({ no_materials_by: 'Rex', no_materials_at: '2026-12-07T06:14:00Z', no_materials_offline: false }),
    'No materials — confirmed by Rex 2:14 PM');
  assert.equal(O.noMaterialsText({ no_materials_by: 'Rex' }), 'No materials — confirmed by Rex');
  assert.equal(O.noMaterialsText({ no_materials_by: 'Rex', no_materials_at: 'garbage' }), 'No materials — confirmed by Rex');
  assert.equal(O.clockTime('2026-12-07T16:05:00Z'), '12:05 AM');
});

test('errorText: forbidden does not name Wendell; PIN codes', () => {
  assert.equal(O.errorText('forbidden'), 'Steph is not set up as an office person');
  assert.equal(O.errorText('owner_only'), 'That is not the owner PIN');
  assert.equal(O.errorText('not_on_roster', 'Rex'), 'Rex is not on the Spawn Jobs roster');
  assert.equal(O.errorText('pin_must_be_4_to_6_digits'), 'PIN must be 4 to 6 digits');
  assert.equal(O.errorText('bad_pin'), 'Wrong owner PIN');
  assert.match(O.errorText('too_many_attempts'), /wait 10 minutes/);
  assert.match(O.errorText('locked'), /wait 10 minutes/);
  assert.match(O.errorText('person_not_found'), /no staff record/);
});
test('rpcError falls back to message, then http status', () => {
  assert.equal(O.rpcError(400, { message: 'owner_only' }), 'owner_only');
  assert.equal(O.rpcError(200, { error: 'bad_pin', message: 'x' }), 'bad_pin');
  assert.equal(O.rpcError(500, {}), 'http_500');
  assert.equal(O.rpcError(502, null), 'http_502');
});
test('makeGuard ignores a repeat while running, allows it after', async () => {
  const g = O.makeGuard();
  let n = 0, release;
  const slow = () => { n++; return new Promise((r) => { release = r; }); };
  const first = g.run('a', slow);
  const second = await g.run('a', slow);
  assert.equal(second, null);
  assert.equal(n, 1);
  assert.equal(g.busy('a'), true);
  await g.run('b', () => 1);
  release('x'); assert.equal(await first, 'x');
  assert.equal(g.busy('a'), false);
  g.run('a', slow); // runs again after release (not awaited)
  assert.equal(n, 2); release('y');
});
test('makeGuard frees the key when the call fails', async () => {
  const g = O.makeGuard();
  await assert.rejects(g.run('k', () => Promise.reject(new Error('boom'))));
  assert.equal(g.busy('k'), false);
});

// ---------- Task 13: live map helpers ----------
const M = createRequire(import.meta.url)('../jobs/js/sj-office-map.js');
test('staleness: >10 min marks stale', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const ago = (m) => new Date(now.getTime() - m * 60000).toISOString();
  assert.deepEqual(M.staleness(ago(9), now), { ageMin: 9, stale: false });
  assert.deepEqual(M.staleness(ago(10), now), { ageMin: 10, stale: false });
  assert.deepEqual(M.staleness(ago(11), now), { ageMin: 11, stale: true });
  assert.deepEqual(M.staleness(null, now), { ageMin: null, stale: true });
  assert.deepEqual(M.staleness(undefined, now), { ageMin: null, stale: true });
});
test('markerLabel formats name, age and signal', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const ago = (m) => new Date(now.getTime() - m * 60000).toISOString();
  assert.equal(M.markerLabel({ name: 'Jun', last_point: { at: ago(38) } }, now).startsWith('Jun · 38 min ago'), true);
  // 38 min is stale: 09:22 UTC = 17:22 Manila
  assert.equal(M.markerLabel({ name: 'Jun', last_point: { at: ago(38) } }, now), 'Jun · 38 min ago · no signal since 17:22');
  assert.equal(M.markerLabel({ name: 'Rex', last_point: { at: ago(4) } }, now), 'Rex · 4 min ago');
});
test('sjFrameSrc: only cc_tab \'on\' chooses the new page', () => {
  for (const cfg of [null, undefined, {}, { cc_tab: 'off' }, { cc_tab: 'ON' }, { cc_tab: ' on' }, 'on', 5]) assert.equal(M.sjFrameSrc(cfg), 'spawn-jobs.html');
  assert.equal(M.sjFrameSrc({ cc_tab: 'on' }), 'jobs/office.html');
});
test('sjFrameSrc: whitespace around on is not on', () => {
  assert.equal(M.sjFrameSrc({ cc_tab: ' on' }), 'spawn-jobs.html');
  assert.equal(M.sjFrameSrc({ cc_tab: 'on ' }), 'spawn-jobs.html');
});

// sj-09 (2026-12-11): field-only job types route like key jobs
test('fieldOnly: key jobs and the three field types', () => {
  assert.equal(O.fieldOnly({ needs_key: true }), true);
  assert.equal(O.fieldOnly({ type: 'harvest_request' }), true);
  assert.equal(O.fieldOnly({ type: 'coin_exchange' }), true);
  assert.equal(O.fieldOnly({ type: 'cash_pickup' }), true);
  assert.equal(O.fieldOnly({ type: 'vendo_repair' }), false);
  assert.equal(O.fieldOnly(null), false);
});
test('pickable hides linemen for field-only types', () => {
  assert.deepEqual(O.pickable({ type: 'cash_pickup' }, people).map((p) => p.name), ['Ben']);
  assert.equal(O.pickable({ type: 'vendo_transfer' }, people).length, 3);
});
test('typeLabel: chips only for the non-repair types', () => {
  assert.equal(O.typeLabel('harvest_request'), 'Pa-harvest');
  assert.equal(O.typeLabel('cash_pickup'), 'Cash pickup');
  assert.equal(O.typeLabel('vendo_repair'), null);
  assert.equal(O.typeLabel(undefined), null);
});
