/** The day and the order of a checked stop (shared-types stopOrder; TestFlight 22 Dec "Order", TRP-0586). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkedStopTimes, leftBeforeArrived, arriveOnClock, dutyStopOrder, futureDays, isFuture, zonedWallTimeToUtcIso } from '@mercon/shared-types';

const TZ = 'Asia/Riyadh';
const wall = (d: string, c: string) => zonedWallTimeToUtcIso(d, c, TZ);

describe('arriveOnClock', () => {
  const sent = wall('2026-12-22', '01:08');
  it('TRP-0586: sent 01:08, the wheel turned to 22:36 is the night before', () => {
    assert.equal(arriveOnClock(sent, '22:36', sent, TZ), wall('2026-12-21', '22:36'));
  });
  it('the day does not stick while the wheel spins past other hours', () => {
    assert.equal(arriveOnClock(sent, '12:00', sent, TZ), wall('2026-12-21', '12:00'));
    assert.equal(arriveOnClock(sent, '00:40', sent, TZ), wall('2026-12-22', '00:40'));
  });
  it('a day picked by hand is kept', () => {
    assert.equal(arriveOnClock(sent, '22:36', sent, TZ, true), wall('2026-12-22', '22:36'));
  });
  it('a small correction over midnight moves the day with it', () => {
    assert.equal(arriveOnClock(wall('2026-12-21', '23:50'), '00:05', wall('2026-12-22', '00:10'), TZ), wall('2026-12-22', '00:05'));
  });
  it('a read from earlier keeps its own day when the send came much later', () => {
    assert.equal(arriveOnClock(wall('2026-12-21', '10:00'), '22:30', wall('2026-12-22', '23:00'), TZ), wall('2026-12-21', '22:30'));
    assert.equal(arriveOnClock(wall('2026-12-21', '23:00'), '01:00', wall('2026-12-21', '23:00'), TZ), wall('2026-12-21', '01:00'));
  });
  it('correcting a time saved in the future brings it back', () => {
    assert.equal(arriveOnClock(wall('2026-12-22', '22:36'), '22:40', sent, TZ), wall('2026-12-21', '22:40'));
  });
});

describe('future times and order', () => {
  it('counts the whole days a time must go back', () => {
    const now = Date.parse(wall('2026-12-22', '10:44'));
    assert.equal(futureDays(wall('2026-12-22', '22:36'), now), 1);
    assert.equal(futureDays(wall('2026-12-22', '10:50'), now), 0);
    assert.equal(futureDays(null, now), 0);
    assert.equal(isFuture(wall('2026-12-23', '01:07'), now), true);
  });
  it('sorts numbered stops by time and leaves planned ones where they are', () => {
    const s = (id: string, location_name: string, actual_arrival: string | null) => ({ id, location_name, actual_arrival });
    assert.deepEqual(dutyStopOrder([
      s('p', 'Riyadh', null), s('off', 'الرياض offload 3', wall('2026-12-22', '05:40')), s('load', 'Riyadh load 3', wall('2026-12-21', '22:36')), s('q', 'Riyadh', wall('2026-12-20', '01:00')),
    ]), ['p', 'load', 'off', 'q']);
  });
});

it('a Left before Arrived is never saved (owner 22 Dec: arrived 04:57, left 04:56)', () => {
  const at = (hm: string) => new Date(`2026-12-22T${hm}+03:00`);
  const none = { actual_arrival: null, actual_departure: null };
  assert.equal(leftBeforeArrived(at('04:57:00'), at('04:56:59')), true);
  assert.equal(leftBeforeArrived(at('04:57:40'), at('04:57:00')), false, 'same minute');
  assert.equal(checkedStopTimes(none, { arrival: at('04:57:00'), departure: at('04:56:00') }).bad, true);
  // Only Left given, against the saved Arrived.
  assert.equal(checkedStopTimes({ actual_arrival: at('04:57:00'), actual_departure: null }, { arrival: null, departure: at('04:56:00') }).bad, true);
  // An offload's check has no Left field: the old automatic Left moves with Arrived.
  const r = checkedStopTimes({ actual_arrival: at('04:50:00'), actual_departure: at('04:56:00') }, { arrival: at('04:57:00'), departure: null });
  assert.equal(r.bad, false);
  assert.equal(+r.departure!, +at('04:57:00'));
  // A later Left stays as it was.
  assert.equal(checkedStopTimes({ actual_arrival: null, actual_departure: at('06:00:00') }, { arrival: at('04:57:00'), departure: null }).departure, null);
});
