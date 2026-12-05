import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const SJ = createRequire(import.meta.url)('../jobs/js/sj-core.js');

test('jobStage walks Sent, Seen, On the way, Arrived, Done', () => {
  assert.equal(SJ.jobStage({}, {}), 0);
  assert.equal(SJ.jobStage({}, { seen: true }), 1);
  assert.equal(SJ.jobStage({}, { seen: true, did: ['onway'] }), 2);
  assert.equal(SJ.jobStage({}, { did: ['onway', 'arrived'] }), 3);
  assert.equal(SJ.jobStage({ arrived_at: '2026-12-07T01:00:00Z' }, {}), 3);
  assert.equal(SJ.jobStage({ status: 'completed' }, {}), 4);
});

test('nextStep shows only the next action', () => {
  assert.equal(SJ.nextStep(0), 'onway');
  assert.equal(SJ.nextStep(1), 'onway');
  assert.equal(SJ.nextStep(2), 'arrived');
  assert.equal(SJ.nextStep(3), 'done');
  assert.equal(SJ.nextStep(4), null);
});
