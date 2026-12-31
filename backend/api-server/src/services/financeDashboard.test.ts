import test from 'node:test';
import assert from 'node:assert/strict';
import { billsSoon, flowOf, outlookOf, unpaidOf, type PartyRow } from './financeDashboard';

type D = PartyRow['docs'][number];
const doc = (due: string, balance: number, bucket: D['bucket'] = 'current', days_overdue = 0): D => ({ bill_date: '2026-11-01T00:00:00.000Z', due_date: `${due}T00:00:00.000Z`, balance, bucket, days_overdue });
const party = (id: string, docs: D[]): PartyRow => {
  const of = (b: D['bucket']) => docs.filter((d) => d.bucket === b).reduce((s, d) => s + d.balance, 0);
  return { party_id: id, party_name: id, current: of('current'), days_1_30: of('1-30'), days_31_60: of('31-60'), days_61_90: of('61-90'), days_90_plus: of('90+'), total: docs.reduce((s, d) => s + d.balance, 0), docs };
};
const customers = [party('good', [doc('2027-01-10', 5000)]), party('late', [doc('2026-12-01', 800.1, '1-30', 30), doc('2026-08-01', 200.2, '90+', 152), doc('2027-03-01', 900)])];
const suppliers = [party('garage', [doc('2027-01-03', 300), doc('2026-12-20', 400, '1-30', 11), doc('2027-02-20', 1000)])];

test('unpaid money: totals, lateness, and the most overdue party first', () => {
  const u = unpaidOf(customers);
  assert.deepEqual([u.total, u.overdue, u.count, u.overdue_count], [6900.3, 1000.3, 4, 2]);
  assert.deepEqual(u.buckets, [5900, 800.1, 0, 0, 200.2]);
  assert.deepEqual(u.top.map((t) => [t.id, t.overdue, t.days_late]), [['late', 1000.3, 152], ['good', 0, 0]]);
});

test('30 days ahead: late bills must be paid, late customers are not counted on', () => {
  assert.deepEqual(outlookOf(1000, customers, suppliers, 250, '2026-12-31'), { cash: 1000, customers: 5000, bills: 700, drivers: 250, end: 5050, late_customers: 1000.3 });
  assert.equal(outlookOf(null, customers, suppliers, 0, '2026-12-31'), null);
  assert.deepEqual(billsSoon(suppliers, '2026-12-31'), { count: 1, amount: 300 });
});

test('a move between own accounts is neither money in nor out; a voided entry cancels its reversal', () => {
  assert.deepEqual(flowOf([
    { entry: 'pay', debit: 900, credit: 0 }, { entry: 'move', debit: 500, credit: 0 }, { entry: 'move', debit: 0, credit: 500 },
    { entry: 'fuel', debit: 0, credit: 120.5 }, { entry: 'void', debit: 0, credit: 70 }, { entry: 'void', debit: 70, credit: 0 },
  ]), { month_in: 900, month_out: 120.5 });
});
