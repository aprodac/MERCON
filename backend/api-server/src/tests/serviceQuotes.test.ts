/** Service quotes (Multi-service round 2, phase 3): line amounts, totals, wording, state. Run: npm run test:service-quotes */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteLineAmount, quoteLook, quoteQtyText, quoteState, quoteTotals } from '@mercon/shared-types';

test('line amount: quantity × units × price; a trip or whole job counts once', () => {
  assert.equal(quoteLineAmount({ quantity: 2, rate_unit: 'Trip', planned_units: null, unit_price: 1800 }), 3600);
  assert.equal(quoteLineAmount({ quantity: 1, rate_unit: 'Hour', planned_units: 10, unit_price: 650 }), 6500);
  assert.equal(quoteLineAmount({ quantity: 5, rate_unit: 'Day', planned_units: 3, unit_price: 280 }), 4200);
  assert.equal(quoteLineAmount({ quantity: 1, rate_unit: 'Job', planned_units: 99, unit_price: 12000 }), 12000);
  assert.equal(quoteLineAmount({ quantity: 2, rate_unit: 'Hour', planned_units: 7.5, unit_price: 333.33 }), 4999.95);
});

test('totals: VAT on the subtotal, cost and margin for the office', () => {
  const lines = [
    { quantity: 2, rate_unit: 'Trip' as const, planned_units: null, unit_price: 1800, unit_cost: 1100 },
    { quantity: 1, rate_unit: 'Hour' as const, planned_units: 10, unit_price: 650, unit_cost: 420 },
    { quantity: 5, rate_unit: 'Day' as const, planned_units: 3, unit_price: 280, unit_cost: 180 },
  ];
  assert.deepEqual(quoteTotals(lines, 15), { subtotal: 14300, tax_amount: 2145, total_amount: 16445, cost: 9100, margin_pct: 36.4 });
  assert.equal(quoteTotals(lines, 0).total_amount, 14300);
  assert.equal(quoteTotals([], 15).margin_pct, null);
});

test('quantity wording', () => {
  assert.equal(quoteQtyText({ service: 'Manpower', quantity: 5, rate_unit: 'Day', planned_units: 3 }), '3 days × 5 people');
  assert.equal(quoteQtyText({ service: 'Manpower', quantity: 1, rate_unit: 'Day', planned_units: 1 }), '1 day');
  assert.equal(quoteQtyText({ service: 'Equipment', quantity: 2, rate_unit: 'Hour', planned_units: 8 }), '8 h × 2 machines');
  assert.equal(quoteQtyText({ service: 'Transport', quantity: 1, rate_unit: 'Trip', planned_units: null }), '1 trip');
  assert.equal(quoteQtyText({ service: 'Equipment', quantity: 1, rate_unit: 'Job', planned_units: null }), 'whole job');
});

test('state: a sent quote past its day is Expired; the others keep their status', () => {
  assert.equal(quoteState({ status: 'Sent', valid_until: '2026-11-30' }, '2026-12-01'), 'Expired');
  assert.equal(quoteState({ status: 'Sent', valid_until: '2026-12-01' }, '2026-12-01'), 'Sent');
  assert.equal(quoteState({ status: 'Draft', valid_until: '2020-01-01' }, '2026-12-01'), 'Draft');
  assert.equal(quoteState({ status: 'Accepted', valid_until: '2020-01-01' }, '2026-12-01'), 'Accepted');
  assert.equal(quoteLook('Accepted', true).label, 'Ordered');
  assert.equal(quoteLook('Expired').cue, 'warn');
});
