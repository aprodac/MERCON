/**
 * Crew days and clashes (Multi-service phase 2): which calendar days a work entry books a worker
 * for, and when two bookings share a day. Run: npm run test:crew
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clashesFor, workDays, type Booking } from '../services/jobOrders/crew';

const TZ = 'Asia/Riyadh';
const at = (s: string) => new Date(s);
const w = (ps: string | null, pe: string | null, as: string | null = null, ae: string | null = null) => ({
  planned_start: ps ? at(ps) : null, planned_end: pe ? at(pe) : null, actual_start: as ? at(as) : null, actual_end: ae ? at(ae) : null,
});

test('no start books no day', () => assert.deepEqual(workDays(w(null, null), TZ), []));
test('a 10-hour shift is one day', () => assert.deepEqual(workDays(w('2026-12-02T04:00:00Z', '2026-12-02T14:00:00Z'), TZ), ['2026-12-02']));
test('a 1-day hire 09:00 → 09:00 is one day, not two', () => assert.deepEqual(workDays(w('2026-12-01T06:00:00Z', '2026-12-02T06:00:00Z'), TZ), ['2026-12-01']));
test('a 3-day hire is three days', () => assert.deepEqual(workDays(w('2026-12-02T04:00:00Z', '2026-12-05T04:00:00Z'), TZ), ['2026-12-02', '2026-12-03', '2026-12-04']));
test('a night shift 22:00 → 06:00 takes both days', () => assert.deepEqual(workDays(w('2026-12-02T19:00:00Z', '2026-12-03T03:00:00Z'), TZ), ['2026-12-02', '2026-12-03']));
test('actual times win over the plan', () => assert.deepEqual(workDays(w('2026-12-02T04:00:00Z', '2026-12-02T14:00:00Z', '2026-12-03T05:00:00Z', '2026-12-03T12:00:00Z'), TZ), ['2026-12-03']));
test('the day follows the deployment time zone', () => assert.deepEqual(workDays(w('2026-12-02T22:00:00Z', '2026-12-02T23:00:00Z'), TZ), ['2026-12-03']));
test('a long hire stops at 62 days', () => assert.equal(workDays(w('2026-01-01T06:00:00Z', '2026-12-01T06:00:00Z'), TZ).length, 62));

const booking = (work_id: string, days: string[]): Booking => ({ work_id, work_no: 1, order_id: 'o', order_ref: 'ORD-1', what: 'Rigger', days: [], daySet: new Set(days) });
test('clash on a shared day, not on the work itself', () => {
  const b = [booking('a', ['2026-12-02', '2026-12-03']), booking('b', ['2026-12-05'])];
  assert.deepEqual(clashesFor(b, 'x', ['2026-12-03', '2026-12-04']).map((c) => [c.work_id, c.days]), [['a', ['2026-12-03']]]);
  assert.deepEqual(clashesFor(b, 'a', ['2026-12-03']), []);
  assert.deepEqual(clashesFor(b, 'x', []), []);
});
