/** Partner bills from job order work (Multi-service phase 4): line text and totals. Run: npm run test:partner-bills */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billTotals, partnerLineText } from '../services/jobOrders/partnerBills';

test('a line says what the partner supplied, how much, at what rate, and who worked', () => {
  assert.equal(
    partnerLineText({ order_ref: 'ORD-0025', what: 'Labourer', work_no: 1, resource_label: null, rate_unit: 'Day', units: 2, unit_cost: 200, days_signed: 2, people_text: 'Suresh Kumar 2 days', site: null }),
    'ORD-0025 · Labourer 1 · 2 person-days at SAR 200 · 2 signed timesheets — Suresh Kumar 2 days',
  );
  assert.equal(
    partnerLineText({ order_ref: 'ORD-0025', what: 'Crane 50 TON', work_no: 2, resource_label: 'CR-50-07', rate_unit: 'Hour', units: 7.5, unit_cost: 300, days_signed: null, people_text: null, site: 'Jeddah – Site A' }),
    'ORD-0025 · Crane 50 TON 2 · CR-50-07 · 7.5 h at SAR 300 · Jeddah – Site A',
  );
  assert.match(partnerLineText({ order_ref: null, what: 'Low-bed', work_no: 1, resource_label: null, rate_unit: 'Job', units: 1, unit_cost: 4000, days_signed: null, people_text: null, site: null }), /^Job order · Low-bed 1 · whole job at SAR 4000$/);
});

test('adding lines adds their VAT and keeps what was paid or credited', () => {
  assert.deepEqual(billTotals({ subtotal: 0, tax_amount: 0, paid_amount: 0, credited_amount: 0 }, 2250, 15), { subtotal: 2250, tax_amount: 337.5, total_amount: 2587.5, balance_due: 2587.5 });
  assert.deepEqual(billTotals({ subtotal: 2250, tax_amount: 337.5, paid_amount: 0, credited_amount: 0 }, 1800, 15), { subtotal: 4050, tax_amount: 607.5, total_amount: 4657.5, balance_due: 4657.5 });
  assert.deepEqual(billTotals({ subtotal: 100, tax_amount: 15, paid_amount: 50, credited_amount: 10 }, 400, 0), { subtotal: 500, tax_amount: 15, total_amount: 515, balance_due: 455 });
});
