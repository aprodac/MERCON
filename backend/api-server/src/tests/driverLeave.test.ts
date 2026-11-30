import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysBetween, eachDay, isDay, overlaps, rangeText, tripDaySpan } from '../services/driverLeave';

test('days are counted with both ends included', () => {
  assert.equal(daysBetween('2026-12-03', '2026-12-03'), 1);
  assert.equal(daysBetween('2026-12-03', '2026-12-07'), 5);
  assert.equal(daysBetween('2026-12-30', '2027-01-02'), 4);
  assert.deepEqual(eachDay('2026-12-30', '2027-01-01'), ['2026-12-30', '2026-12-31', '2027-01-01']);
});

test('only real dates pass', () => {
  assert.ok(isDay('2026-02-28'));
  assert.ok(!isDay('2026-2-28'));
  assert.ok(!isDay('tomorrow'));
});

test('ranges share a day or not', () => {
  assert.ok(overlaps('2026-12-03', '2026-12-07', '2026-12-07', '2026-12-09'));
  assert.ok(!overlaps('2026-12-03', '2026-12-07', '2026-12-08', '2026-12-09'));
  assert.ok(overlaps('2026-12-01', '2026-12-31', '2026-12-10', '2026-12-10'));
});

test('a trip covers its days in the deployment time zone', () => {
  // 23:00 Riyadh on the 2nd is 20:00 UTC; with no end it runs 4 h into the 3rd.
  assert.deepEqual(tripDaySpan(new Date('2026-12-02T20:00:00Z'), null, 'Asia/Riyadh'), { from: '2026-12-02', to: '2026-12-03' });
  // 01:00 Riyadh on the 3rd is still the 2nd in UTC.
  assert.deepEqual(tripDaySpan(new Date('2026-12-02T22:00:00Z'), new Date('2026-12-03T02:00:00Z'), 'Asia/Riyadh'), { from: '2026-12-03', to: '2026-12-03' });
  // Ending exactly at midnight does not take the next day.
  assert.deepEqual(tripDaySpan(new Date('2026-12-03T05:00:00Z'), new Date('2026-12-03T21:00:00Z'), 'Asia/Riyadh'), { from: '2026-12-03', to: '2026-12-03' });
});

test('ranges read naturally', () => {
  assert.equal(rangeText('2026-12-03', '2026-12-03'), '3 Dec');
  assert.equal(rangeText('2026-12-03', '2026-12-07'), '3–7 Dec');
  assert.equal(rangeText('2026-11-28', '2026-12-02'), '28 Nov – 2 Dec');
  assert.equal(rangeText('2026-12-28', '2027-01-02'), '28 Dec 2026 – 2 Jan 2027');
});
