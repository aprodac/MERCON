import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyProfit, monthsUpTo, previousPeriod, priceNeeded, profitActions, rankRows } from './profitInsights';
import type { ProfitTrip } from '../tripProfitability/engine';

let n = 0;
const trip = (p: Partial<ProfitTrip>): ProfitTrip => ({
  id: `t${(n += 1)}`, refId: null, day: '2026-12-10', customerId: 'c1', customer: 'SHIPA', lane: 'Riyadh → Dammam',
  vehicleId: 'v1', vehicle: 'ABC-1234', driverId: 'd1', driver: 'Ahmed Ali', thirdParty: false, status: 'Completed',
  revenue: 1000, driverPay: 300, subcontract: 0, expenses: 200, ...p,
});

test('a period is compared with the same days of the month(s) before', () => {
  assert.deepEqual(previousPeriod('2026-12-01', '2026-12-20'), { from: '2026-11-01', to: '2026-11-20' });
  assert.deepEqual(previousPeriod('2026-03-01', '2026-03-30'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(previousPeriod('2026-02-01', '2026-02-28'), { from: '2026-01-01', to: '2026-01-31' });
  assert.deepEqual(previousPeriod('2026-10-01', '2026-12-20'), { from: '2026-07-01', to: '2026-09-20' });
  assert.deepEqual(previousPeriod('2026-01-01', '2026-12-31'), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(previousPeriod('2026-01-01', '2026-01-15'), { from: '2025-12-01', to: '2025-12-15' });
  assert.deepEqual(previousPeriod('2026-12-10', '2026-12-16'), { from: '2026-12-03', to: '2026-12-09' });
});

test('months run up to the period, across the new year, and empty ones stay at zero', () => {
  assert.deepEqual(monthsUpTo('2027-02-10', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(monthlyProfit([trip({}), trip({ day: '2026-10-01' })], ['2026-11', '2026-12']), [
    { month: '2026-11', profit: 0, trips: 0 }, { month: '2026-12', profit: 500, trips: 1 },
  ]);
});

test('ranking: best first, the period before beside it, hired trucks are nobody\'s driver', () => {
  const now = [trip({}), trip({ driverId: 'd2', driver: 'Omar', revenue: 2000 }), trip({ thirdParty: true, driverId: null, driver: null })];
  const rows = rankRows(now, [trip({ revenue: 700 })], 'drivers');
  assert.deepEqual(rows.map((r) => [r.name, r.margin, r.prevMargin]), [['Omar', 1500, null], ['Ahmed Ali', 500, 200]]);
});

test('the price needed keeps the target share, and ignores trips with no price', () => {
  // Costs 500 a trip; to keep 50% it must bill 1,000.
  const t = [trip({ revenue: 800 }), trip({ revenue: 800 }), trip({ revenue: 0 })];
  assert.deepEqual(priceNeeded(t, 50), { target_pct: 50, now: 800, needed: 1000, raise: 200, trips: 2 });
  assert.equal(priceNeeded([trip({})], 50), null);
  assert.equal(priceNeeded([trip({ driverPay: 0, expenses: 0 })], 50), null);
});

test('actions, most riyals first: losses, a weak route, a losing truck, a customer who dropped, missing prices', () => {
  const good = Array.from({ length: 10 }, () => trip({ revenue: 2000 }));
  const weak = Array.from({ length: 3 }, () => trip({ lane: 'Jeddah → Abha', revenue: 520 }));
  const now = [...good, ...weak, trip({ revenue: 400 }), trip({ revenue: 0 })];
  const before = [...good, ...Array.from({ length: 4 }, () => trip({ customerId: 'c2', customer: 'AKS' }))];
  const a = profitActions({ now, before, losingTrucks: [{ id: 'v9', plate: 'LOSS-1', months: 3, lost: 900 }] });
  assert.deepEqual(a.map((x) => [x.kind, x.name ?? x.count]), [
    ['route_price', 'Jeddah → Abha'], ['customer_drop', 'AKS'], ['truck_losing', 'LOSS-1'], ['loss_trips', 1], ['unpriced', 1],
  ]);
  assert.equal(a[3].amount, 100);
});

test('no costs entered: no price advice from a meaningless 100% margin', () => {
  const now = Array.from({ length: 5 }, () => trip({ driverPay: 0, expenses: 0 }));
  assert.deepEqual(profitActions({ now, before: [], losingTrucks: [] }), []);
});
