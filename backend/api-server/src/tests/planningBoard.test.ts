/** Planning board (Multi-service round 2, phase 4): clash rules. Run: npm run test:board */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markClashesForTest as mark } from '../controllers/jobOrderBoardController';

const b = (id: string, days: string[], start: string, end: string, status = 'Planned') => ({
  id, kind: 'work' as const, ref: id, title: id, status, start, end, days, order_id: null, trip_id: null, clash_days: [] as string[],
  span: { start: Date.parse(start), end: Date.parse(end) },
});

test('workers: two bookings on the same day clash, whatever the hours', () => {
  const x = [b('a', ['2026-12-02'], '2026-12-02T05:00:00Z', '2026-12-02T08:00:00Z'), b('b', ['2026-12-02'], '2026-12-02T12:00:00Z', '2026-12-02T15:00:00Z')];
  mark(x, true);
  assert.deepEqual(x.map((y) => y.clash_days), [['2026-12-02'], ['2026-12-02']]);
});

test('trucks: two trips the same day clash only when their times overlap', () => {
  const apart = [b('a', ['2026-12-02'], '2026-12-02T05:00:00Z', '2026-12-02T08:00:00Z'), b('b', ['2026-12-02'], '2026-12-02T09:00:00Z', '2026-12-02T12:00:00Z')];
  mark(apart, false);
  assert.deepEqual(apart.map((y) => y.clash_days), [[], []]);
  const overlap = [b('a', ['2026-12-02'], '2026-12-02T05:00:00Z', '2026-12-02T10:00:00Z'), b('b', ['2026-12-02'], '2026-12-02T09:00:00Z', '2026-12-02T12:00:00Z')];
  mark(overlap, false);
  assert.deepEqual(overlap.map((y) => y.clash_days), [['2026-12-02'], ['2026-12-02']]);
});

test('two finished bookings are history, not a clash; one still to come is', () => {
  const done = [b('a', ['2026-11-30'], '2026-11-30T05:00:00Z', '2026-11-30T10:00:00Z', 'Done'), b('b', ['2026-11-30'], '2026-11-30T06:00:00Z', '2026-11-30T09:00:00Z', 'Completed')];
  mark(done, false);
  assert.deepEqual(done.map((y) => y.clash_days), [[], []]);
  const mixed = [b('a', ['2026-12-02'], '2026-12-02T05:00:00Z', '2026-12-02T10:00:00Z', 'Done'), b('b', ['2026-12-02'], '2026-12-02T06:00:00Z', '2026-12-02T09:00:00Z')];
  mark(mixed, true);
  assert.deepEqual(mixed.map((y) => y.clash_days), [['2026-12-02'], ['2026-12-02']]);
});
