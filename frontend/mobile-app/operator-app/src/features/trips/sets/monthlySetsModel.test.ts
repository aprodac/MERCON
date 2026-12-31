/**
 * Monthly sets: JDL's whole journey on 9 Nov. Run: npx tsx src/features/trips/sets/monthlySetsModel.test.ts
 * (ACCEPTANCE test for [288]).
 */
// @ts-ignore node builtin, only when run with tsx
import assert from 'node:assert/strict';
import { boardCrew, setWhatsAppMessage, stopsWithoutTime } from '@mercon/shared-types';
import { setGroupOf, stopMarksOf, buildSetView, closesLabel, defaultSetDay, monthsForDay, pickCustomer, type MonthlyBoardCompany, type MonthlyBoardTrip } from './monthlySetsModel';

declare const require: (m: string) => any; // node's fs (this file runs under tsx)
const { readFileSync } = require('node:fs');
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) { failed++; console.error(`✗ ${name}`, detail ?? ''); } else console.log(`✓ ${name}`);
}

const TZ = 'Asia/Riyadh';
const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+03:00`).toISOString();
let n = 0;
const trip = (day: string, hm: string, over: Partial<MonthlyBoardTrip> = {}): MonthlyBoardTrip => ({
  id: `t${++n}`, ref_id: `TRP-${n}`, status: 'Scheduled', date: day, planned_start: at(day, hm), planned_end: null,
  actual_start: null, actual_end: null, date_is_inferred: false,
  driver: { id: `d${n}`, ref_id: null, name: `Driver ${n}`, phone_primary: '0510785259', avatar_url: null },
  vehicle: { id: `v${n}`, ref_id: null, plate_number: `PLT-${n}`, asset_type: 'Truck' },
  vehicle_type: '10 TON', rate_category: 'Round Trip', billing_type: 'Monthly',
  origin: 'RUH — Riyadh', destination: 'HOF — Hofuf', stops: { done: 0, total: 3 }, ...over,
});
const co = (id: string, trips: MonthlyBoardTrip[]): MonthlyBoardCompany => {
  const days = new Map<string, MonthlyBoardTrip[]>();
  for (const t of trips) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return { customer: { id, name: id.toUpperCase() }, days: [...days].map(([date, ts]) => ({ date, trips: ts })) };
};

const a = trip('2026-11-09', '11:00', { status: 'Completed', actual_end: at('2026-11-09', '18:40') });
const b = trip('2026-11-09', '14:00', { status: 'InTransit', planned_end: at('2026-11-09', '23:10') });
const c = trip('2026-11-09', '20:00', { status: 'InTransit', driver_workflow_state: 'IN_TRANSIT_RETURN' });
const d = trip('2026-11-09', '22:00', { status: 'Loading' });
const late = trip('2026-11-10', '02:00'); // board date 10 Nov, planned 02:00 Riyadh → 9 Nov set, +1 day
const next = trip('2026-11-10', '06:00'); // 10 Nov set
const extra = trip('2026-11-09', '15:00', { billing_type: 'Extra' });
const other = trip('2026-11-09', '12:00');
const companies = [co('jdl', [a, b, c, d, late, next, extra]), co('acme', [other])];
const NOW = Date.parse(at('2026-11-09', '13:00'));

// Open Monthly sets → JDL is picked (most monthly trips), 9 Nov.
check('picks the customer with the most monthly trips', pickCustomer(companies, null) === 'jdl');
check('remembers the last pick', pickCustomer(companies, 'acme') === 'acme');
check('forgets a pick that is no longer there', pickCustomer(companies, 'gone') === 'jdl');
const v9 = buildSetView(companies, 'jdl', '2026-11-09', TZ, NOW);

check('02:00 on 10 Nov is in the 9 Nov set', v9.tripIds.includes(late.id), v9.tripIds);
const lateRow = v9.rows.find((r) => r.trip.id === late.id)!;
check('…marked after midnight, +1 day in its status line', lateRow.afterMidnight && lateRow.statusLine.startsWith('+1 day'), lateRow.statusLine);
check('…and it is the last row, with the After-midnight divider above it only', v9.rows[v9.rows.length - 1].trip.id === late.id && v9.rows.filter((r) => r.dividerBefore).map((r) => r.trip.id).join() === late.id);
check('rows are by loading time', v9.rows.map((r) => r.time).join() === '11:00,14:00,20:00,22:00,02:00');
check('06:00 on 10 Nov is NOT in the 9 Nov set', !v9.tripIds.includes(next.id));
const v10 = buildSetView(companies, 'jdl', '2026-11-10', TZ, NOW);
check('06:00 on 10 Nov is in the 10 Nov set (and 02:00 is not)', v10.tripIds.join() === next.id, v10.tripIds);
check('extra-billed and other customers\' trips are excluded', !v9.tripIds.includes(extra.id) && !v9.tripIds.includes(other.id));

// TRP-0548: finished, the 5th of 7 stops has no time.
const T = { actual_arrival: 'x' };
const seven = [T, T, T, T, { location_name: 'Al Qunfudhah' }, T, T];
const gap = stopsWithoutTime(seven, 'Completed');
check('the stop without a time is named, in its place', gap.length === 1 && gap[0].index === 4 && gap[0].name === 'Al Qunfudhah', gap);
check('the bar shows the gap where it is, not at the end', stopMarksOf({ done: 6, total: 7, missing: gap }, true).join() === 'done,done,done,done,missing,done,done');
check('running: stops still to come are not missing', stopsWithoutTime([T, {}, {}], 'InTransit').length === 0 && stopMarksOf({ done: 1, total: 3 }, false).join() === 'done,next,todo');
check('running: a stop passed without a time is', stopsWithoutTime([T, {}, T, {}], 'InTransit').map((m) => m.index).join() === '1');

// Counts match the statuses.
check('done / running / scheduled counts', v9.counts.total === 5 && v9.counts.done === 1 && v9.counts.running === 3 && v9.counts.scheduled === 1, v9.counts);
check('ring segments: done 1, leg 2 = 1, on road 1, loading 1', v9.kinds.done === 1 && v9.kinds.leg2 === 1 && v9.kinds.road === 1 && v9.kinds.loading === 1 && v9.kinds.scheduled === 1, v9.kinds);
check('status lines', v9.rows[0].statusLine === 'Done 18:40' && v9.rows[1].statusLine === 'ETA 23:10', v9.rows.map((r) => r.statusLine));
check('chips: Done / On the road / Leg 2 / Loading / Scheduled', v9.rows.map((r) => r.chip.label.split(' ·')[0]).join() === 'Done,On the road,Leg 2,Loading,Scheduled', v9.rows.map((r) => r.chip.label));

// The status line gives the TT's due time, not the booked end (TestFlight 22 Dec).
const road = (progress: unknown) => ({ ...b, progress }) as typeof b;
const line = (t: typeof b) => buildSetView([{ customer: { id: 'x', name: 'X' }, days: [{ date: '2026-11-09', trips: [t] }] }], 'x', '2026-11-09', TZ, NOW).rows[0];
const nextStop = (due: string | null) => ({ loaded_at: at('2026-11-09', '14:00'), last: null, next: { name: 'Riyadh', due, booked: at('2026-11-09', '23:10'), load: false } });
check('due by the TT, not the booked end', line(road(nextStop(at('2026-11-10', '01:57')))).statusLine === 'Due 01:57', line(road(nextStop(at('2026-11-10', '01:57')))).statusLine);
check('no TT: the booked time, said as booked', line(road(nextStop(null))).statusLine === 'Booked 23:10');
const all = line(road({ loaded_at: at('2026-11-09', '14:00'), last: { name: 'Madinah', at: at('2026-11-09', '20:23'), left: true }, next: null }));
check('every stop done but still open: arrived, to confirm, not on the road', all.arrived && all.statusLine === 'Arrived 20:23' && !!all.progress?.endsWith('confirm delivery'), [all.statusLine, all.progress]);

// Previous-set banner on 10 Nov: the 9 Nov set is unfinished.
check('previous-set banner when unfinished', v10.banner?.day === '2026-11-09' && v10.banner.unfinished.length === 4);
check('no banner when nothing precedes', v9.banner === null);

// Send set on WhatsApp: exactly this set's trips, in one message.
check('send = exactly the set trips', v9.tripIds.join() === [a, b, c, d, late].map((t) => t.id).join());
const msg = setWhatsAppMessage(v9.rows.map((r) => r.trip), 'JDL', TZ);
check('one message names all five and no other trip', [a, b, c, d, late].every((t) => msg.includes(t.vehicle!.plate_number)) && ![next, extra, other].some((t) => msg.includes(t.vehicle!.plate_number)));

// Days & loading.
check('set day before 06:00 is the previous day', defaultSetDay(Date.parse(at('2026-11-10', '01:00')), TZ) === '2026-11-09' && defaultSetDay(Date.parse(at('2026-11-10', '07:00')), TZ) === '2026-11-10');
check('months loaded cover the month ends', monthsForDay('2026-11-30').join() === '2026-11,2026-12' && monthsForDay('2026-12-01').join() === '2026-11,2026-12');
check('closes label', closesLabel('2026-11-09') === '06:00 Tue', closesLabel('2026-11-09'));

// Trips screen keeps Now / Schedule / History; Monthly sets is a header button, not a tab.
const trips = readFileSync('src/features/trips/list/TripsScreen.tsx', 'utf8');
check('Trips keeps Now / Schedule / History tabs', /id: 'now'/.test(trips) && /id: 'schedule'/.test(trips) && /id: 'history'/.test(trips) && !/id: 'monthly/.test(trips));
check('Monthly sets is a header button that opens /monthly-sets', /label: 'Monthly sets', onPress: \(\) => router\.push\('\/monthly-sets'/.test(trips));
const screen = readFileSync('src/features/trips/sets/MonthlySetsScreen.tsx', 'utf8');
check('Send set button hands the set trip ids to the existing WhatsApp share', /shareMultipleCombinedToWhatsApp\(view\.tripIds/.test(screen));

// Voice note 19 Dec: a trip made for after midnight landed in the next day's set → the office moves it.
{
  const auto = trip('2026-11-10', '07:30');                                  // by itself: 10 Nov set
  const moved = trip('2026-11-10', '07:30', { set_day: '2026-11-09' });      // put in 9 Nov's set by hand
  const forward = trip('2026-11-09', '23:00', { set_day: '2026-11-10' });    // put in the next day's set
  const back = trip('2026-11-10', '02:00', { set_day: '2026-11-10' });       // after-midnight kept on its own day
  const cs = [co('jdl', [a, auto, moved, forward, back])];
  const s9 = buildSetView(cs, 'jdl', '2026-11-09', TZ, NOW);
  const s10 = buildSetView(cs, 'jdl', '2026-11-10', TZ, NOW);
  check('a trip moved to yesterday shows in yesterday\'s set, not its own', s9.tripIds.includes(moved.id) && !s10.tripIds.includes(moved.id));
  const mr = s9.rows.find((r) => r.trip.id === moved.id)!;
  check('…marked moved, +1 day, under the After-midnight divider', mr.moved && mr.afterMidnight && mr.autoDay === '2026-11-10' && s9.rows.some((r) => r.dividerBefore));
  check('a trip not moved is not marked', !s10.rows.find((r) => r.trip.id === auto.id)!.moved);
  const fr = s10.rows.find((r) => r.trip.id === forward.id);
  check('a trip moved to the next day shows there as "day before", not +1 day', !!fr && fr.dayBefore && !fr.afterMidnight && fr.moved);
  check('…and is not counted as the next day\'s after-midnight divider', !s10.rows[0].dividerBefore || s10.rows[0].trip.id !== forward.id);
  check('set_day can keep an after-midnight load on its own calendar day', s10.tripIds.includes(back.id) && !s9.tripIds.includes(back.id));
}

// TestFlight 19 Dec: started time, a leg running late, a trip done over its TT.
{
  const run = trip('2026-12-19', '17:30', { status: 'InTransit', actual_start: at('2026-12-19', '17:34'), transit: { late: { leg: 0, minutes: 75 }, finished_late_min: null } });
  const doneLate = trip('2026-12-19', '11:00', { status: 'Completed', actual_start: at('2026-12-19', '11:05'), actual_end: at('2026-12-19', '22:38'), transit: { late: null, finished_late_min: 70 } });
  const fine = trip('2026-12-19', '12:00', { status: 'Completed', actual_start: at('2026-12-19', '12:00'), actual_end: at('2026-12-19', '15:00') });
  const v = buildSetView([co('jdl', [run, doneLate, fine])], 'jdl', '2026-12-19', TZ, Date.parse(at('2026-12-19', '23:00')));
  const row = (id: string) => v.rows.find((r) => r.trip.id === id)!;
  check('the card says when the truck started', row(run.id).startedAt === '17:34' && row(doneLate.id).startedAt === '11:05');
  check('a leg running late says so', row(run.id).late === 'Leg 1 late · 1 h 15 m' && row(run.id).chip.tone === 'red');
  check('a trip done over its TT shows as done, delayed', row(doneLate.id).late === 'Delayed · 1 h 10 m over TT' && row(doneLate.id).chip.label.startsWith('Done late'));
  check('a trip done on time has no late pill', row(fine.id).late === null && row(fine.id).chip.tone === 'green');
}

// TestFlight 25 Dec: the time has three colours — done, running, to start — the groups the numbers on top count.
{
  const day = '2026-12-24';
  const list = [
    trip(day, '11:00', { status: 'Completed', actual_start: at(day, '12:01'), actual_end: at(day, '22:59') }),
    trip(day, '12:00', { status: 'InTransit', actual_start: at(day, '12:00') }),
    trip(day, '13:00', { status: 'Delayed', actual_start: at(day, '13:00') }),
    trip(day, '14:00', { status: 'Loading', actual_start: at(day, '14:00') }),
    trip(day, '15:00', { status: 'Scheduled' }),
    trip(day, '16:00', { status: 'Delayed', actual_start: null }),
  ];
  check('each card is in one of three groups', list.map(setGroupOf).join() === 'done,running,running,running,scheduled,scheduled', list.map(setGroupOf).join());
}

if (failed) { console.error(`${failed} failed`); process.exit(1); }

// A 3PL partner's trip and our driver in a rented truck (TestFlight 30 Dec: "Show its 3dp"; 23 Dec, TRP-0639).
{
  const none = { driver: null, vehicle: null };
  const partner = { name: 'Barakat', driver_name: null, driver_phone: null, plate: 'XYZ 99' };
  const hired = boardCrew({ ...none, is_third_party: true, partner });
  assert.deepEqual([hired.driverName, hired.plate, hired.partner, hired.hired], ['Barakat', 'XYZ 99', '3PL · Barakat', true]);
  const rented = boardCrew({ driver: { id: 'd', ref_id: null, name: 'Rana', phone_primary: '05' }, vehicle: null, is_third_party: false, partner });
  assert.deepEqual([rented.driverName, rented.plate, rented.partner, rented.hired], ['Rana', 'XYZ 99', 'Rented · Barakat', false]);
  assert.equal(boardCrew(none).driverName, null);
}
