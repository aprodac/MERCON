/** The trip list by day (services/tripDays). Run: npm run test:trip-days */
import test from 'node:test';
import assert from 'node:assert/strict';
import { countDays, listWindow, type DayRow } from '../services/tripDays';

const TZ = 'Asia/Riyadh';
const R = (s: string) => new Date(`${s}+03:00`);
const win = (q: Parameters<typeof listWindow>[0], now = R('2026-12-22T01:30:00')) => {
  const w = listWindow(q, TZ, now);
  return [w.start?.toISOString(), w.end?.toISOString()];
};
const span = (a: string, b: string) => [R(`${a}T00:00:00`).toISOString(), R(`${b}T23:59:59.999`).toISOString()];

test('days are the office’s, also just after midnight', () => {
  assert.deepEqual(win({ date_filter: 'Today' }), span('2026-12-22', '2026-12-22'));
  assert.deepEqual(win({ date_filter: 'Yesterday' }), span('2026-12-21', '2026-12-21'));
  assert.deepEqual(win({ date_filter: '3Days' }), span('2026-12-21', '2026-12-23'));
  assert.deepEqual(win({ date_filter: 'ThisWeek' }), span('2026-12-20', '2026-12-26'));
  assert.deepEqual(win({ date_filter: 'ThisMonth' }), span('2026-12-01', '2026-12-31'));
  assert.deepEqual(win({ date_filter: 'ThisMonth' }, R('2027-02-10T12:00:00')), span('2027-02-01', '2027-02-28'));
  assert.deepEqual(win({ start_date: '2026-12-22', end_date: '2026-12-22' }), span('2026-12-22', '2026-12-22'));
  assert.deepEqual(win({ start_date: '2026-12-22T10:00:00.000Z' }), ['2026-12-22T10:00:00.000Z', undefined]);
  assert.deepEqual(win({}), [undefined, undefined]);
});

test('each day counts all its trips, extra ones included, by status', () => {
  const row = (planned: string | null, status: DayRow['status'], operation_type: string | null): DayRow =>
    ({ planned_start: planned ? R(planned) : null, createdAt: R('2026-12-21T09:00:00'), status, operation_type });
  const days = countDays([
    row('2026-12-22T01:00:00', 'Completed', 'Monthly'),
    row('2026-12-22T08:00:00', 'Delayed', 'Monthly'),
    row('2026-12-22T23:30:00', 'Scheduled', 'Extra'),
    row('2026-12-22T09:00:00', 'InTransit', 'Monthly'),
    row(null, 'Draft', 'Extra'),
  ], TZ);
  assert.deepEqual(days.map((d) => d.day), ['2026-12-22', '2026-12-21']);
  assert.deepEqual(days[0], { day: '2026-12-22', total: 4, extra: 1, delivered: 1, late: 1, on_road: 1, scheduled: 1, cancelled: 0 });
  assert.equal(days[1].scheduled, 1);
});
