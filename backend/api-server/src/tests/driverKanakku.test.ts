import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidDriverLicence, isValidDriverPhone, tripBataDays } from '@mercon/shared-types';

test('bata days: whole days rounded up, actual times before planned, at least 1', () => {
  assert.equal(tripBataDays({ planned_start: '2026-12-08T05:00:00Z', planned_end: '2026-12-10T14:00:00Z' }), 3);
  assert.equal(tripBataDays({ actual_start: '2026-12-08T05:00:00Z', actual_end: '2026-12-09T05:00:00Z', planned_end: '2026-12-20T00:00:00Z' }), 1);
  assert.equal(tripBataDays({ actual_start: '2026-12-08T05:00:00Z', actual_end: '2026-12-09T06:00:00Z' }), 2);
  assert.equal(tripBataDays({}), 1);
  // A running trip counts to now
  assert.equal(tripBataDays({ actual_start: '2026-12-08T00:00:00Z' }, new Date('2026-12-11T12:00:00Z')), 4);
});

test('driver phone: Saudi and Indian mobiles', () => {
  for (const ok of ['0512345678', '+966 51 234 5678', '9876543210', '+91 98765 43210', '09876543210']) assert.ok(isValidDriverPhone(ok), ok);
  for (const bad of ['12345', '+91 12345 67890', '4123456789', '']) assert.ok(!isValidDriverPhone(bad), bad);
});

test('driver licence: Saudi ID and Indian DL', () => {
  for (const ok of ['1012345678', 'TN01 20110012345', 'TN-0120110012345', 'KA0519990001234']) assert.ok(isValidDriverLicence(ok), ok);
  for (const bad of ['3012345678', 'hello', '12', '']) assert.ok(!isValidDriverLicence(bad), bad);
});
