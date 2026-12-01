/** Agreed rates (Multi-service round 2, phase 2): which is in force, and overlaps. Run: npm run test:service-rates */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreedRateText } from '@mercon/shared-types';
import { inForce, overlaps } from '../services/jobOrders/serviceRates';

const d = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

test('in force: inside the dates (inclusive, either end open), and switched on', () => {
  const r = { valid_from: d('2026-01-01'), valid_to: d('2026-12-31'), is_active: true };
  assert.equal(inForce(r, '2026-01-01'), true);
  assert.equal(inForce(r, '2026-12-31'), true);
  assert.equal(inForce(r, '2027-01-01'), false);
  assert.equal(inForce(r, '2025-12-31'), false);
  assert.equal(inForce({ valid_from: null, valid_to: null, is_active: true }, '2030-05-05'), true);
  assert.equal(inForce({ ...r, is_active: false }, '2026-06-01'), false);
});

test('overlaps: shared days only, open ends reach everything', () => {
  assert.equal(overlaps({ from: '2026-01-01', to: '2026-06-30' }, { from: '2026-07-01', to: null }), false);
  assert.equal(overlaps({ from: '2026-01-01', to: '2026-07-01' }, { from: '2026-07-01', to: null }), true);
  assert.equal(overlaps({ from: null, to: null }, { from: '2027-01-01', to: '2027-01-02' }), true);
  assert.equal(overlaps({ from: '2026-03-01', to: '2026-03-31' }, { from: null, to: '2026-02-28' }), false);
});

test('rate text', () => {
  assert.equal(agreedRateText({ unit_price: 450, rate_unit: 'Hour' }), 'SAR 450 / hour');
  assert.equal(agreedRateText({ unit_price: 12000, rate_unit: 'Job' }), 'SAR 12,000 / job');
});
