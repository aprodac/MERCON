import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, TRIAL_GRACE_DAYS, TRIAL_WARN_DAYS, accessInfo, limitLevel, planDef, roomFor } from '@mercon/shared-types';

const DAY = 86_400_000;
const now = new Date('2026-12-01T12:00:00Z');
const at = (days: number) => new Date(now.getTime() + days * DAY).toISOString();

test('no trial and full access: everything works (existing companies)', () => {
  const a = accessInfo('full', null, now);
  assert.equal(a.state, 'full'); assert.ok(a.canWrite && a.canSignIn); assert.equal(a.daysLeft, null);
  assert.equal(accessInfo(undefined, undefined, now).state, 'full');
});

test('trial: normal, then a warning in the last week', () => {
  assert.equal(accessInfo('full', at(20), now).state, 'trial');
  const ending = accessInfo('full', at(TRIAL_WARN_DAYS), now);
  assert.equal(ending.state, 'trial_ending'); assert.equal(ending.daysLeft, TRIAL_WARN_DAYS); assert.ok(ending.canWrite);
});

test('after the trial: a week of grace with everything working, then read-only', () => {
  const grace = accessInfo('full', at(-1), now);
  assert.equal(grace.state, 'grace'); assert.ok(grace.canWrite); assert.equal(grace.daysLeft, TRIAL_GRACE_DAYS - 1);
  const ro = accessInfo('full', at(-TRIAL_GRACE_DAYS), now);
  assert.equal(ro.state, 'read_only'); assert.equal(ro.canWrite, false); assert.ok(ro.canSignIn); assert.ok(ro.trialOver);
});

test('Linaul settings win: read-only and suspended', () => {
  assert.equal(accessInfo('read_only', null, now).canWrite, false);
  // Read-only set by Linaul during a running trial is not "trial over".
  assert.equal(accessInfo('read_only', at(10), now).trialOver, false);
  const s = accessInfo('suspended', at(20), now);
  assert.equal(s.state, 'suspended'); assert.equal(s.canSignIn, false);
});

test('limits: warning at 80 %, full at the limit, null means no limit', () => {
  assert.equal(limitLevel(7, 10), 'ok'); assert.equal(limitLevel(8, 10), 'near');
  assert.equal(limitLevel(10, 10), 'full'); assert.equal(limitLevel(11, 10), 'over');
  assert.equal(limitLevel(999, null), 'ok');
  assert.ok(roomFor(9, 10)); assert.ok(!roomFor(10, 10)); assert.ok(roomFor(10_000, null));
});

test('plans: Starter < Business < Enterprise (no limits)', () => {
  assert.deepEqual(PLANS.map((p) => p.key), ['starter', 'business', 'enterprise']);
  assert.deepEqual(planDef('starter')?.limits, { drivers: 10, users: 3 });
  assert.deepEqual(planDef('business')?.limits, { drivers: 50, users: 10 });
  assert.deepEqual(planDef('enterprise')?.limits, { drivers: null, users: null });
});
