/**
 * Transit time (shared-types tripTransit): one rule for every screen. Cases are Lazin's own trips
 * from TestFlight 11–14 Nov. Run: npm run test:trip-transit
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STOP_ALLOWANCE_MIN, TRANSIT_GRACE_MIN, lateMin, liveTripLateMin, monthlyBoardTransit, nextStopVerdict, plannedTTMin, projectLeg, roadShares, stopVerdict, transitLegs, transitPlan, tripTransitVerdict,
} from '@mercon/shared-types';

const R = (s: string) => new Date(`${s}:00+03:00`).toISOString(); // Riyadh wall time
const min = (a: string, b: Date | null) => Math.round((b!.getTime() - new Date(a).getTime()) / 60000);

// Riyadh, Ta'if, Makkah, Jeddah (pins).
const RUH = { location_lat: 24.71, location_lng: 46.68 };
const TAIF = { location_lat: 21.27, location_lng: 40.42 };
const MAK = { location_lat: 21.39, location_lng: 39.86 };
const JED = { location_lat: 21.49, location_lng: 39.19 };

// TRP-0344 (TestFlight 14 Nov 18:51): Riyadh → Ta'if → Makkah → Jeddah, one TT of 14 h for the whole way.
const trp0344 = (over: Partial<Record<'taif' | 'mak' | 'jed', string>> = {}) => ({
  rate_category: 'Single trip',
  stops: [
    { stop_sequence: 1, stop_type: 'Pickup', planned_arrival: R('2026-11-14T20:00'), actual_arrival: R('2026-11-14T20:17'), actual_departure: R('2026-11-14T20:40'), ...RUH },
    { stop_sequence: 2, stop_type: 'Dropoff', planned_arrival: R('2026-11-15T00:57'), actual_arrival: over.taif ?? null, ...TAIF },
    { stop_sequence: 3, stop_type: 'Dropoff', planned_arrival: R('2026-11-15T05:20'), actual_arrival: over.mak ?? null, ...MAK },
    { stop_sequence: 4, stop_type: 'Dropoff', planned_arrival: R('2026-11-15T10:00'), actual_arrival: over.jed ?? null, ...JED },
  ],
});

test('TT is the loading → last stop of the leg; only the last stop has a deadline', () => {
  const t = trp0344();
  assert.equal(plannedTTMin(t), 14 * 60);
  const plan = transitPlan(t);
  assert.deepEqual(plan.map((p) => p.role), ['load', 'pace', 'pace', 'deadline']);
  // Left Riyadh 20:40 → Jeddah due 10:40 (TT from the real departure, not the booked 10:00).
  assert.equal(plan[3].due!.toISOString(), R('2026-11-15T10:40'));
});

test('stops in between are paced by distance from the TT, less 30 min at each', () => {
  const plan = transitPlan(trp0344());
  const drive = 14 * 60 - 2 * STOP_ALLOWANCE_MIN;
  const shares = roadShares([RUH, TAIF, MAK, JED]);
  // Ta'if is most of the road from Riyadh.
  assert.ok(shares[1] > 0.75 && shares[1] < 0.9, `share ${shares[1]}`);
  assert.equal(min(R('2026-11-14T20:40'), plan[1].due), Math.round(drive * shares[1]));
  assert.equal(min(R('2026-11-14T20:40'), plan[2].due), Math.round(drive * shares[2] + STOP_ALLOWANCE_MIN));
  // Paced, not booked: the made-up 00:57 at Ta'if is not used.
  assert.notEqual(plan[1].due!.toISOString(), R('2026-11-15T00:57'));
});

test('over the pace at a stop in between is never late or behind; the last stop is projected', () => {
  const pace = transitPlan(trp0344())[1].due!;
  const taif = new Date(pace.getTime() + 70 * 60000).toISOString(); // 70 min behind
  const t = trp0344({ taif });
  const v = stopVerdict(t, 1);
  assert.equal(v.state, 'on_time');
  assert.equal(v.minutes, 70);
  const p = projectLeg(t, 0)!;
  assert.equal(p.lateMin, 70);
  // Reaching Jeddah within the TT anyway: on time, whatever happened on the way.
  const done = trp0344({ taif, jed: R('2026-11-15T10:50') });
  assert.equal(stopVerdict(done, 3).state, 'on_time');
  assert.equal(projectLeg(done, 0), null);
});

test('late is more than 15 min past due, the same everywhere', () => {
  assert.equal(TRANSIT_GRACE_MIN, 15);
  assert.equal(stopVerdict(trp0344({ jed: R('2026-11-15T10:55') }), 3).state, 'on_time');
  const late = stopVerdict(trp0344({ jed: R('2026-11-15T10:56') }), 3);
  assert.equal(late.state, 'late');
  assert.equal(late.minutes, 16);
});

test('not reached yet: overdue against now; the next stop in between only by the projection', () => {
  const t = trp0344();
  const n = nextStopVerdict(t, new Date(R('2026-11-15T09:00')).getTime())!;
  assert.equal(n.index, 1);
  assert.equal(n.verdict.state, 'not_yet');
  // Projected over the TT is a chance: Jeddah's own due time (10:40) has not passed.
  assert.ok(n.projection!.lateMin > TRANSIT_GRACE_MIN);
  assert.equal(n.late, null);
  // Past it, the trip is late to Jeddah even with Ta'if still ahead.
  assert.deepEqual(nextStopVerdict(t, new Date(R('2026-11-15T11:30')).getTime())!.late, { index: 3, minutes: 50 });
  const j = stopVerdict(t, 3, new Date(R('2026-11-15T11:30')).getTime());
  assert.equal(j.state, 'late');
  assert.equal(j.minutes, 50);
});

// TRP-0214 (TestFlight 11 Nov 20:36): TT 5 h going, the driver took 6 h — "completed with delay".
test('a finished leg over its TT is completed with delay', () => {
  const t = {
    rate_category: 'Round trip',
    stops: [
      { stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', planned_arrival: R('2026-11-10T18:00'), actual_arrival: R('2026-11-10T18:05'), actual_departure: R('2026-11-10T18:30') },
      { stop_sequence: 2, leg_index: 0, stop_type: 'Dropoff', planned_arrival: R('2026-11-10T23:00'), actual_arrival: R('2026-11-11T00:30') },
      { stop_sequence: 3, leg_index: 1, stop_type: 'Pickup', actual_arrival: R('2026-11-11T09:48'), actual_departure: R('2026-11-11T09:48') },
      { stop_sequence: 4, leg_index: 1, stop_type: 'Dropoff', actual_arrival: R('2026-11-11T15:47') },
    ],
  };
  const v = tripTransitVerdict(t);
  assert.equal(v.delayed, true);
  assert.equal(v.overMin, 60);
  assert.deepEqual(v.legs.map((l) => [l.leg, l.ttMin, l.actualMin]), [[0, 300, 360]]);
});

// TRP-0260 (TestFlight 14 Nov 09:28): only leg 1's time and TT were set — leg 2 has no TT, so no "late".
test('a leg with no planned times has no TT and no deadline', () => {
  const t = {
    rate_category: 'Round trip',
    stops: [
      { stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', planned_arrival: R('2026-11-13T20:00') },
      { stop_sequence: 2, leg_index: 0, stop_type: 'Dropoff', planned_arrival: R('2026-11-14T10:00') },
      { stop_sequence: 3, leg_index: 1, stop_type: 'Pickup' },
      { stop_sequence: 4, leg_index: 1, stop_type: 'Dropoff' },
    ],
  };
  assert.deepEqual(transitLegs(t).map((L) => [L.leg, L.ttMin]), [[0, 840], [1, null]]);
  assert.equal(stopVerdict(t, 3, Date.parse(R('2026-11-20T00:00'))).state, 'no_plan');
});

// TRP-0194 (TestFlight 14 Nov 01:59): "left" saved on the wrong day (after the next arrival) — no negative TT.
test('times out of order give no actual TT instead of a negative one', () => {
  const t = {
    rate_category: 'Round trip',
    stops: [
      { stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', planned_arrival: R('2026-11-12T22:30'), actual_arrival: R('2026-11-12T23:14'), actual_departure: R('2026-11-13T23:20') },
      { stop_sequence: 2, leg_index: 0, stop_type: 'Dropoff', planned_arrival: R('2026-11-13T01:30'), actual_arrival: R('2026-11-13T02:00') },
    ],
  };
  assert.equal(transitLegs(t)[0].ttMin, 180);
  assert.equal(transitLegs(t)[0].actualMin, null);
});

// Kashif's 10 h duty (TestFlight 7 Nov): a duty has no legs — its hours are its clock.
test('a 10 / 12 hours duty has no TT legs', () => {
  const t = { rate_category: 'Local 10 Hours', stops: [{ stop_sequence: 1, stop_type: 'Pickup', planned_arrival: R('2026-11-07T22:00') }, { stop_sequence: 2, stop_type: 'Dropoff', planned_arrival: R('2026-11-08T08:00') }] };
  assert.deepEqual(transitLegs(t), []);
  assert.equal(plannedTTMin(t), null);
});

test('without pins the stops in between are spaced evenly', () => {
  assert.deepEqual(roadShares([{}, {}, {}, {}]), [0, 1 / 3, 2 / 3, 1]);
});

// TRP-0521 (TestFlight 16 Dec 07:57): Khamis → Muhayil and back; the return stops have no planned
// time. "TT was 3 hours .. it took 3.1 hour .. still not showing delay".
const KHM = { location_lat: 18.30, location_lng: 42.73, location_name: 'khamis mushayt' };
const MUH = { location_lat: 18.55, location_lng: 42.05, location_name: 'muhayil' };
const trp0521 = (given?: number) => ({
  rate_category: 'Round trip',
  given_tt_min: given != null ? { 1: given } : null,
  stops: [
    { stop_sequence: 1, stop_type: 'Pickup', leg_index: 0, planned_arrival: R('2026-12-15T22:00'), actual_arrival: R('2026-12-15T22:05'), actual_departure: R('2026-12-15T23:00'), ...KHM },
    { stop_sequence: 2, stop_type: 'Dropoff', leg_index: 0, planned_arrival: R('2026-12-16T01:00'), actual_arrival: R('2026-12-16T02:10'), ...MUH },
    { stop_sequence: 3, stop_type: 'Pickup', leg_index: 1, actual_arrival: R('2026-12-16T06:18'), actual_departure: R('2026-12-16T06:18'), ...MUH },
    { stop_sequence: 4, stop_type: 'Dropoff', leg_index: 1, actual_arrival: R('2026-12-16T09:23'), ...KHM },
  ],
});

test('TRP-0521: a way back with no planned times takes the way out\'s TT', () => {
  const back = transitLegs(trp0521()).find((L) => L.leg === 1)!;
  assert.equal(back.ttMin, 180);
  assert.equal(back.ttFrom, 'way_out');
  const v = stopVerdict(trp0521(), 3);
  assert.equal(v.minutes, 5); // 06:18 + 3 h = 09:18, arrived 09:23
  assert.equal(v.state, 'on_time'); // within the grace: shown as "5 min over TT", not late
});

test('TRP-0521: the customer\'s saved TT comes before the way out\'s', () => {
  const back = transitLegs(trp0521(150)).find((L) => L.leg === 1)!;
  assert.equal(back.ttMin, 150);
  assert.equal(back.ttFrom, 'saved');
  assert.equal(stopVerdict(trp0521(150), 3).state, 'late');
  assert.equal(tripTransitVerdict(trp0521(150)).delayed, true);
});

test('planned times still win over a saved TT', () => {
  assert.equal(transitLegs(trp0521(999)).find((L) => L.leg === 0)!.ttFrom, 'planned');
});

// TRP-0608 (TestFlight 20 Dec 08:28): booked 23:30 → 09:00 (TT 9 h 30), loaded early and left 18:56,
// reached Makkah 07:43. "Due should be 4:26, late by 3:17" — not on time against the booked 09:00.
test('a leg that starts early is due early: left + TT, not the booked arrival', () => {
  const t = {
    rate_category: 'Single trip',
    stops: [
      { stop_sequence: 1, stop_type: 'Pickup', planned_arrival: R('2026-12-19T23:30'), actual_arrival: R('2026-12-19T18:55'), actual_departure: R('2026-12-19T18:56'), ...RUH },
      { stop_sequence: 2, stop_type: 'Dropoff', planned_arrival: R('2026-12-20T09:00'), actual_arrival: R('2026-12-20T07:43'), ...MAK },
    ],
  };
  assert.equal(plannedTTMin(t), 9 * 60 + 30);
  assert.equal(transitPlan(t)[1].due!.toISOString(), R('2026-12-20T04:26'));
  const v = stopVerdict(t, 1);
  assert.equal(v.state, 'late');
  assert.equal(v.minutes, 3 * 60 + 17);
  // The stop and the trip's transit card now say the same thing.
  assert.equal(tripTransitVerdict(t).overMin, 3 * 60 + 17);
});

// TRP-0600 (TestFlight 20 Dec 09:11): round trip Riyadh ⇄ Ad Duwadimi, way back TT 4 h 30 (booked
// 00:00 → 04:30), left Ad Duwadimi 07:11, so due 11:41. At 12:10 it is 29 min late — the Delayed list
// said "7h 45m late" from the booked 04:30.
const trp0600 = () => ({
  status: 'Delayed', rate_category: 'Round trip', next_stop_index: 3, planned_end: R('2026-12-20T04:30'),
  stops: [
    { id: 'a', sequence: 1, type: 'Pickup', leg_index: 0, planned_arrival: R('2026-12-19T23:55'), actual_arrival: R('2026-12-19T23:50'), actual_departure: R('2026-12-19T23:56'), ...RUH, lat: 24.71, lng: 46.68 },
    { id: 'b', sequence: 2, type: 'Dropoff', leg_index: 0, planned_arrival: R('2026-12-20T03:00'), actual_arrival: R('2026-12-20T03:05'), lat: 24.5, lng: 44.39 },
    { id: 'c', sequence: 3, type: 'Pickup', leg_index: 1, planned_arrival: R('2026-12-20T00:00'), actual_arrival: R('2026-12-20T06:50'), actual_departure: R('2026-12-20T07:11'), lat: 24.5, lng: 44.39 },
    { id: 'd', sequence: 4, type: 'Dropoff', leg_index: 1, planned_arrival: R('2026-12-20T04:30'), lat: 24.71, lng: 46.68 },
  ],
});

test('a delayed live trip is as late as its TT says, not its booked time (TRP-0600)', () => {
  const now = Date.parse(R('2026-12-20T12:10'));
  assert.equal(liveTripLateMin(trp0600(), now), 29);
  assert.equal(lateMin({ trip: { ...trp0600(), phase: 'delayed' } }, now), 29);
  assert.equal(lateMin({ trip: { ...trp0600(), phase: 'active' } }, now), null);
});

// TRP-0554 (TestFlight 20 Dec 09:10): Delayed, "not showing delay time" — the way back has no planned
// times, so the next stop had no time to count from. The way out finished 1 h 40 over its TT: that is how late.
test('a delayed trip whose next stop has no time still says how late it is (TRP-0554)', () => {
  const t = {
    status: 'Delayed', rate_category: 'Round trip', next_stop_index: 3, planned_end: null,
    stops: [
      { id: 'a', sequence: 1, type: 'Pickup', leg_index: 0, planned_arrival: R('2026-12-19T17:30'), actual_arrival: R('2026-12-19T17:20'), actual_departure: R('2026-12-19T17:30'), lat: 18.3, lng: 42.73 },
      { id: 'b', sequence: 2, type: 'Dropoff', leg_index: 0, planned_arrival: R('2026-12-19T21:30'), actual_arrival: R('2026-12-19T23:10'), lat: 17.49, lng: 44.13 },
      { id: 'c', sequence: 3, type: 'Pickup', leg_index: 1, actual_arrival: R('2026-12-20T06:00'), actual_departure: R('2026-12-20T07:00'), lat: 17.49, lng: 44.13 },
      { id: 'd', sequence: 4, type: 'Dropoff', leg_index: 1, lat: 18.3, lng: 42.73 },
    ],
  };
  assert.equal(liveTripLateMin(t, Date.parse(R('2026-12-20T09:00'))), 100);
});

// Voice note 20 Dec: a Riyadh → Riyadh local (10 h duty) edited to Riyadh → Makkah and saved as a single
// trip is a trip, though it was priced on a duty quotation; a trip with no kind of its own follows the quotation.
test("a trip's own kind decides; the quotation's line type only when it has none", async () => {
  const { tripDutyCategory } = await import('@mercon/shared-types');
  assert.equal(tripDutyCategory('SINGLE_TRIP', '10 Hours Duty'), null);
  assert.equal(tripDutyCategory('10_HRS', 'Single Trip'), '10_HRS');
  assert.equal(tripDutyCategory(null, '12 Hours Duty'), '12 Hours Duty');
  assert.equal(tripDutyCategory('', null, '10_HRS'), '10_HRS');
  assert.equal(tripDutyCategory(null, 'Round Trip'), null);
});

// Owner 22 Dec: "TT 5 hours, left 19:56, due 00:56, reached 1:14, late 18 mins".
const KHAMIS = { location_lat: 18.3, location_lng: 42.73, location_name: 'Khamis Mushait' };
const NAJRAN = { location_lat: 17.56, location_lng: 44.23, location_name: 'najran' };
const najranTrip = (returnLeft = R('2026-12-22T04:57')) => ({
  rate_category: 'Round Trip',
  stops: [
    { stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', planned_arrival: R('2026-12-21T17:30'), actual_arrival: R('2026-12-21T19:56'), actual_departure: R('2026-12-21T19:56'), ...KHAMIS },
    { stop_sequence: 2, leg_index: 0, stop_type: 'Pickup', planned_arrival: R('2026-12-21T22:30'), actual_arrival: R('2026-12-22T01:14'), actual_departure: R('2026-12-22T07:57'), ...NAJRAN },
    { stop_sequence: 3, leg_index: 1, stop_type: 'Dropoff', actual_arrival: R('2026-12-22T04:57'), actual_departure: returnLeft, ...NAJRAN },
    { stop_sequence: 4, leg_index: 1, stop_type: 'Dropoff', ...KHAMIS },
  ],
});

test('due is left + TT, not the booked time; the way back counts from when the truck really left', () => {
  const t = najranTrip();
  const plan = transitPlan(t);
  assert.equal(plan[1].due!.toISOString(), R('2026-12-22T00:56'));
  assert.equal(stopVerdict(t, 1).minutes, 18);
  // Still at Najran until 07:57 (the offload stop's Left), so Khamis is due 12:57, not 09:57.
  assert.equal(plan[3].due!.toISOString(), R('2026-12-22T12:57'));
  // The return loading left last (the usual order): its own Left counts.
  assert.equal(transitPlan(najranTrip(R('2026-12-22T08:30')))[3].due!.toISOString(), R('2026-12-22T13:30'));
});

// TRP-0732 (TestFlight 27 Dec 20:55): Khamis → Muhayil → Al Qunfudhah, 6 h in all, no TT to Muhayil.
test('a stop on the way with no TT of its own: no delay, only a delay chance at the final stop', () => {
  const t = {
    rate_category: 'Single trip',
    stops: [
      { stop_sequence: 1, stop_type: 'Pickup', planned_arrival: R('2026-12-27T17:30'), actual_arrival: R('2026-12-27T17:40'), actual_departure: R('2026-12-27T17:55') },
      { stop_sequence: 2, stop_type: 'Dropoff', planned_arrival: R('2026-12-27T20:00'), actual_arrival: null as string | null },
      { stop_sequence: 3, stop_type: 'Dropoff', planned_arrival: R('2026-12-27T23:30'), actual_arrival: null as string | null },
    ],
  };
  const now = Date.parse(R('2026-12-27T23:00'));
  const board = monthlyBoardTransit({ ...t, status: 'InTransit' } as any, now)!;
  assert.equal(board.late, null);
  assert.ok(board.chance!.minutes > TRANSIT_GRACE_MIN);
  const over = monthlyBoardTransit({ ...t, status: 'InTransit' } as any, Date.parse(R('2026-12-28T00:30')))!;
  assert.equal(over.late!.minutes, 35);
});
