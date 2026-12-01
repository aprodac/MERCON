import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IQAMA_WARN_DAYS, daysUntilIqama, iqamaStatus } from '@mercon/shared-types';

const now = new Date('2026-12-01T09:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();

test('Iqama status: none, valid, due within the warning window, expired', () => {
  assert.equal(iqamaStatus(null, now), 'none');
  assert.equal(iqamaStatus('not a date', now), 'none');
  assert.equal(iqamaStatus(inDays(IQAMA_WARN_DAYS + 5), now), 'valid');
  assert.equal(iqamaStatus(inDays(IQAMA_WARN_DAYS), now), 'due');
  assert.equal(iqamaStatus(inDays(1), now), 'due');
  assert.equal(iqamaStatus(inDays(-1), now), 'expired');
});

test('days until expiry are whole days, negative once expired', () => {
  assert.equal(daysUntilIqama(inDays(10), now), 10);
  assert.equal(daysUntilIqama(inDays(-3), now), -3);
  assert.equal(daysUntilIqama(null, now), null);
});
