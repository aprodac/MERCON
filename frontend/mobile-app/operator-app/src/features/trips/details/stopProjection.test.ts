/** Run: npx tsx src/features/trips/details/stopProjection.test.ts */
declare const require: (m: string) => any; // node's assert (this file runs under tsx)
const assert = require('node:assert/strict');
import { projectStop } from './stopProjection';

const T = (hm: string) => `2026-12-22T${hm}:00+03:00`;
const ms = (hm: string) => Date.parse(T(hm));
const hm = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);

/** TRP-0634: Riyadh → a stop → Yanbu, TT 14 h; the stop in between made early. */
const trip = (mid: string | null, end: string | null = null) => ({
  rate_category: null, planned_start: T('06:25'), actual_start: T('06:25'), given_tt_min: null,
  stops: [
    { id: 'a', stop_sequence: 1, stop_type: 'Pickup', leg_index: 0, location_lat: 24.71, location_lng: 46.67, planned_arrival: T('06:25'), actual_arrival: T('06:25'), actual_departure: T('06:25') },
    { id: 'b', stop_sequence: 2, stop_type: 'Dropoff', leg_index: 0, location_lat: 24.52, location_lng: 39.57, planned_arrival: null, actual_arrival: mid ? T(mid) : null, actual_departure: null },
    { id: 'c', stop_sequence: 3, stop_type: 'Dropoff', leg_index: 0, location_lat: 24.09, location_lng: 38.06, planned_arrival: T('20:25'), actual_arrival: end ? T(end) : null, actual_departure: null },
  ],
}) as unknown as Parameters<typeof projectStop>[0];

const at = (h: string, approx = false) => ({ stopId: 'c', at: ms(h), approx });

// Without GPS: from the stop reached, as before, while that time is still ahead.
const paced = projectStop(trip('13:49'), 'c', null, ms('14:00'))!;
assert.equal(paced.live, false);
assert.equal(paced.passed, false);
assert.ok(paced.lateMin < 0);

// Its time is over and the truck isn't there: said so.
assert.equal(projectStop(trip('13:49'), 'c', null, Date.parse(paced.projected) + 27 * 60_000)!.passed, true);

// GPS moves it, both ways, and can turn it late.
const live = projectStop(trip('13:49'), 'c', at('19:05', true), ms('18:10'))!;
assert.deepEqual([hm(live.projected), live.live, live.approx, live.passed, live.lateMin], ['19:05', true, true, false, -80]);
assert.equal(projectStop(trip('13:49'), 'c', at('21:25'), ms('18:10'))!.lateMin, 60);

// The stop in between still to make and behind pace: the straight drive doesn't make it look earlier.
const behind = projectStop(trip(null), 'c', at('18:30'), ms('18:10'))!;
assert.equal(behind.live, false);
assert.ok(behind.lateMin > 0);

// Another stop's arrival, the loading, a stop in between and one reached: nothing from GPS.
assert.equal(projectStop(trip('13:49'), 'c', { ...at('19:05'), stopId: 'x' }, ms('14:00'))!.live, false);
assert.equal(projectStop(trip('13:49'), 'a', null, ms('14:00')), null);
assert.equal(projectStop(trip('13:49'), 'b', null, ms('14:00')), null);
assert.equal(projectStop(trip('13:49', '18:20'), 'c', at('19:05'), ms('18:30')), null);

console.log('stopProjection: all passed');
