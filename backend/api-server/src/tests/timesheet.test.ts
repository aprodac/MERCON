/** Daily timesheets (Multi-service phase 3): hours from clock times, signed units and cost. Run: npm run test:timesheet */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hoursFromTimes, instantOf, peopleText, rowCost, signedSummary, type SheetRow } from '../services/jobOrders/timesheet';

test('hours from clock times less the break, to the quarter hour', () => {
  assert.equal(hoursFromTimes('07:00', '17:00', 60), 9);
  assert.equal(hoursFromTimes('07:00', '15:20', 0), 8.25);
  assert.equal(hoursFromTimes('22:00', '06:00', 30), 7.5); // night shift past midnight
  assert.equal(hoursFromTimes('7:00', '7:00'), 24);
  assert.equal(hoursFromTimes('25:00', '07:00'), null);
  assert.equal(hoursFromTimes(null, '07:00'), null);
});

test('a clock time is read in the deployment time zone', () => {
  assert.equal(instantOf('2026-12-02', '07:00', 'Asia/Riyadh').toISOString(), '2026-12-02T04:00:00.000Z');
});

const w = (id: string, name: string, cph: number | null, cpd: number | null) => ({ id, name, cost_per_hour: cph, cost_per_day: cpd });
const rows: SheetRow[] = [
  { day: '2026-12-02', hours: 9, worker: w('a', 'Rashid', 20, 180), label: null },
  { day: '2026-12-02', hours: 8, worker: w('b', 'Ali', null, null), label: null },
  { day: '2026-12-03', hours: 10, worker: w('a', 'Rashid', 20, 180), label: null },
];

test('only signed days count; hour lines bill hours, day lines bill person-days', () => {
  const hourly = signedSummary({ rate_unit: 'Hour', fulfilment: 'OwnFleet', unit_cost: 15 }, rows, new Set(['2026-12-02']));
  assert.deepEqual([hourly?.units, hourly?.days_signed, hourly?.hours], [17, 1, 17]);
  assert.equal(hourly?.cost, 9 * 20 + 8 * 15); // own rate where set, else the line's cost
  const daily = signedSummary({ rate_unit: 'Day', fulfilment: 'OwnFleet', unit_cost: 150 }, rows, new Set(['2026-12-02', '2026-12-03']));
  assert.deepEqual([daily?.units, daily?.cost], [3, 180 + 150 + 180]);
  assert.equal(peopleText('Day', daily!.people), 'Rashid 2 days · Ali 1 day');
  assert.equal(signedSummary({ rate_unit: 'Hour', fulfilment: 'OwnFleet', unit_cost: 15 }, rows, new Set()), null);
  assert.equal(signedSummary({ rate_unit: 'Job', fulfilment: 'OwnFleet', unit_cost: 15 }, rows, new Set(['2026-12-02'])), null);
});

test('partner rows cost the partner price, not the worker rate', () => {
  assert.equal(rowCost({ rate_unit: 'Hour', fulfilment: 'ThirdParty', unit_cost: 20 }, rows[0]), 180);
  assert.equal(rowCost({ rate_unit: 'Hour', fulfilment: 'ThirdParty', unit_cost: 20 }, { ...rows[0], hours: 0 }), 0);
});
