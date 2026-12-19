import test from 'node:test';
import assert from 'node:assert/strict';
import { planFromEvent, kindOf } from './plan.js';

const base = { app_user_id: 'fam1', event_timestamp_ms: 1000, expiration_at_ms: 5000 };
test('first purchase of an annual product sets annual until the expiration', () => {
  const r = planFromEvent({ ...base, type: 'INITIAL_PURCHASE', product_id: 'nidito_annual_2999' });
  assert.deepEqual(r, { familyId: 'fam1', patch: { plan: 'annual', planEndsAt: 5000, planEventMs: 1000 } });
});
test('renewal of a monthly product keeps monthly and moves the end date', () => {
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', product_id: 'nidito_monthly_499' }).patch.plan, 'monthly');
});
test('expiration marks the plan expired', () => {
  assert.equal(planFromEvent({ ...base, type: 'EXPIRATION', product_id: 'x' }).patch.plan, 'expired');
});
test('cancellation keeps access until the end date (no plan change)', () => {
  const r = planFromEvent({ ...base, type: 'CANCELLATION', product_id: 'x' });
  assert.equal(r.patch.plan, undefined); assert.equal(r.patch.planEndsAt, 5000);
});
test('anonymous ids are ignored, aliases are used', () => {
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', app_user_id: '$RCAnonymousID:abc', aliases: ['$RCAnonymousID:abc', 'fam9'] }).familyId, 'fam9');
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', app_user_id: '$RCAnonymousID:abc', aliases: [] }), null);
});
test('unknown event types and empty input are ignored', () => {
  assert.equal(planFromEvent({ ...base, type: 'TEST' }), null);
  assert.equal(planFromEvent(null), null);
});
test('kindOf recognises annual product names', () => {
  assert.equal(kindOf('premium_yearly'), 'annual'); assert.equal(kindOf('premium_monthly'), 'monthly');
});
