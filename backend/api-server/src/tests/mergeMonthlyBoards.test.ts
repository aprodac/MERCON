import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeMonthlyBoards, monthlySetSummaries, type MonthlyBoardCompany, type MonthlyBoardTrip } from '@mercon/shared-types';

const trip = (id: string, date: string, start: string): MonthlyBoardTrip => ({ id, date, planned_start: start, billing_type: 'Monthly', status: 'Scheduled', stops: { done: 0, total: 2 } } as unknown as MonthlyBoardTrip);
const jdl = { id: 'jdl', name: 'JDL', logo_url: null };

test('two months of boards: each customer once, no trip twice (TestFlight 1 Dec, "showing two times")', () => {
  // Nov's board and Dec's board both list JDL; the 30 Nov set's after-midnight trip is in both.
  const nov: MonthlyBoardCompany[] = [{ customer: jdl, days: [{ date: '2026-11-30', trips: [trip('a', '2026-11-30', '2026-11-30T11:00:00Z'), trip('b', '2026-11-30', '2026-11-30T21:00:00Z')] }] }];
  const dec: MonthlyBoardCompany[] = [{ customer: { ...jdl, logo_url: '/l.png' }, days: [
    { date: '2026-11-30', trips: [trip('b', '2026-11-30', '2026-11-30T21:00:00Z')] },
    { date: '2026-12-01', trips: [trip('c', '2026-12-01', '2026-12-01T11:00:00Z')] },
  ] }];
  const merged = mergeMonthlyBoards([nov, dec]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].customer.logo_url, '/l.png');
  assert.deepEqual(merged[0].days.map((d) => [d.date, d.trips.map((t) => t.id)]), [['2026-11-30', ['a', 'b']], ['2026-12-01', ['c']]]);
  assert.equal(monthlySetSummaries(merged, '2026-12-01', 'Asia/Riyadh').length, 1);
});
