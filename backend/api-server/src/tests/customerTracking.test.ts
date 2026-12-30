import test from 'node:test';
import { whatsAppGroupUrl } from '@mercon/shared-types';
import assert from 'node:assert/strict';
import {
  ETA_STALE_MS, TRACKING_AFTER_END_DAYS, buildPublicTracking, bookedRouteLabel, tripBilling, firstName, lateMinutes, optionsOf, placeName, routeLabel, trackingLinkState, truckSeconds, waDigits,
  type TrackingOptions, type TrackingTripMeta,
  townOf,
} from '../services/tracking/customerTracking';
import { deliveredTripFilter, fleetTripFilter, sortFleet, summarizeMonth, toDeliveredTrip, toFleetTruck } from '../services/tracking/customerFleetTracking';
import { renderPreviewTags, tripPreview } from '../services/tracking/trackingPreview';
import { placeLabel, tripLinkEnds } from '../services/tracking/trackingLinksAdmin';
import { isPublicIp, placeFromRecord } from '../services/tracking/ipPlace';
import type { LiveTripMedia } from '../services/fleetLiveMap';
import type { TripOverview } from '../services/tripOverview';
import type { RouteResult } from '../services/routing/routeProvider';

const NOW = new Date('2026-10-02T12:00:00Z');

function overview(over: Partial<TripOverview> = {}, posAgeMs = 30_000): TripOverview {
  return {
    trip_id: 't1',
    status: 'InTransit',
    phase: 'active',
    stops: [
      { id: 's1', sequence: 1, type: 'Pickup', name: 'iMile CDC Riyadh', address: 'Riyadh', lat: 24.6, lng: 46.7, planned_arrival: null, actual_arrival: '2026-10-02T06:00:00Z', actual_departure: '2026-10-02T06:40:00Z' },
      { id: 's2', sequence: 2, type: 'Dropoff', name: null, address: 'Al Baha, Saudi Arabia', lat: 20.01, lng: 41.47, planned_arrival: '2026-10-02T18:00:00Z', actual_arrival: null, actual_departure: null },
    ],
    next_stop_index: 1,
    unit: {
      key: 'v:1', vehicle: null, driver: null, trip: null, vehicle_gps: null, driver_gps: null,
      position: {
        lat: 22.123456789, lng: 43.987654321, speed_kph: 82.4, heading_deg: 210, accuracy_m: null,
        recorded_at: new Date(NOW.getTime() - posAgeMs).toISOString(), fresh: posAgeMs < 180_000, source: 'vehicle',
      },
      feed: 'vehicle', motion: 'moving', feeds_gap_m: null, also_on: [], driver_away: null, stopped_since: null, tracker_doubt: null,
    },
    path: [[46.7, 24.6], [45, 23.5], [43.98, 22.12]],
    path_distance_m: 400_000,
    halts: [],
    time_split: null,
    checks: null,
    truck_elsewhere: null,
    ...over,
  };
}

const meta: TrackingTripMeta = {
  ref_id: 'TRP-0412', status: 'InTransit', vehicle_type: '10 TON', planned_start: null, actual_start: new Date('2026-10-02T06:40:00Z'), actual_end: null,
  updatedAt: NOW, is_third_party: false,
  vehicle: { plate_number: 'VRA-3358', asset_type: 'Truck10Ton' },
  driver: { first_name: 'UMAR BASHIR' },
  subcontract: null,
};

const route = (distanceMeters: number, durationSeconds: number): RouteResult => ({
  geometry: [[43.98, 22.12], [41.47, 20.01]], distanceMeters, durationSeconds,
  legs: [{ distanceMeters, durationSeconds }], provider: 'osrm',
});

const DEFAULTS: TrackingOptions = { show_deadline: false, show_delay_reason: false, show_photos: true, show_driver: true, show_plate: true, show_position: true, show_eta: true };
const BRAND = { name: 'MERCON', logo_url: '/uploads/logo.png', primary_color: null, support_whatsapp: '966500000000', ask_group_url: null };

const build = (
  ov: TripOverview, ahead: RouteResult | null, all: RouteResult | null = route(900_000, 30_000), m = meta,
  options: TrackingOptions = DEFAULTS, media: LiveTripMedia | null = null,
) => buildPublicTracking({ overview: ov, meta: m, brand: BRAND, timezone: 'Asia/Riyadh', options, ahead, all, media, now: NOW });

const MEDIA: LiveTripMedia = {
  stops: [
    {
      stop_id: 's1', sequence: 1, delay: null,
      media: [
        { id: 'p1', kind: 'photo', stage: 'loaded', url: '/uploads/load.jpg', mime: 'image/jpeg', captured_at: '2026-10-02T06:30:00Z' },
        { id: 'v1', kind: 'video', stage: 'delay', url: '/uploads/delay.mp4', mime: 'video/mp4', captured_at: '2026-10-02T09:00:00Z' },
      ],
    },
    { stop_id: 's2', sequence: 2, delay: { reason: 'Traffic', note: 'stuck behind police check, very angry', logged_at: '2026-10-02T11:00:00Z' }, media: [] },
  ],
  unplaced: [],
};

test('month summary: on time and delay reasons only when the customer sees them', () => {
  const d = (iso: string) => new Date(iso);
  const trips = [
    { stops: [{ planned_arrival: d('2026-10-01T08:00:00Z'), actual_arrival: d('2026-10-01T08:03:00Z'), delay_reason: null }] }, // on time (within grace)
    { stops: [{ planned_arrival: d('2026-10-02T08:00:00Z'), actual_arrival: d('2026-10-02T08:40:00Z'), delay_reason: 'CustomerNotReady' }] }, // late
    { stops: [{ planned_arrival: null, actual_arrival: d('2026-10-03T08:00:00Z'), delay_reason: 'CustomerNotReady' }] }, // not measured
    { stops: [{ planned_arrival: null, actual_arrival: null, delay_reason: 'Traffic' }] },
  ];
  const all = summarizeMonth('2026-10', trips, { ...DEFAULTS, show_deadline: true, show_delay_reason: true });
  assert.deepEqual(all, { month: '2026-10', trips: 4, measured: 2, on_time: 1, delayed: 3, top_reason: 'CustomerNotReady' });
  const hidden = summarizeMonth('2026-10', trips, DEFAULTS);
  assert.deepEqual(hidden, { month: '2026-10', trips: 4, measured: null, on_time: null, delayed: null, top_reason: null });
});

test('whatsapp numbers become international for wa.me', () => {
  assert.equal(waDigits('0546126262'), '966546126262');
  assert.equal(waDigits('546126262'), '966546126262');
  assert.equal(waDigits('+966 54 612 6262'), '966546126262');
  assert.equal(waDigits('00966546126262'), '966546126262');
  assert.equal(waDigits('12345'), null);
});

test('whatsapp group link: only real invite links count', () => {
  assert.equal(whatsAppGroupUrl('https://chat.whatsapp.com/AbCdEf1234567890xyz'), 'https://chat.whatsapp.com/AbCdEf1234567890xyz');
  assert.equal(whatsAppGroupUrl(' chat.whatsapp.com/invite/AbCdEf1234567890xyz?mode=r '), 'https://chat.whatsapp.com/AbCdEf1234567890xyz');
  assert.equal(whatsAppGroupUrl('iMile ops group'), null);
  assert.equal(whatsAppGroupUrl('https://evil.example/chat.whatsapp.com/AbCdEf1234567890xyz'), null);
  assert.equal(whatsAppGroupUrl(null), null);
});

test('customer tracking', async (t) => {
  await t.test('a truck is never timed faster than the average-speed cap', () => {
    // 300 km the router says takes 2.5 h (120 km/h) → held to 80 km/h = 3.75 h.
    assert.equal(truckSeconds(300_000, 9_000), 13_500);
    // A slow route stays as the router timed it.
    assert.equal(truckSeconds(10_000, 1_200), 1_200);
  });

  await t.test('driver shows by first name only', () => {
    assert.equal(firstName('UMAR BASHIR'), 'Umar');
    assert.equal(firstName('  '), null);
    assert.equal(firstName(null), null);
  });

  await t.test('active trip: ETA to the next stop, progress, no phone or full name', () => {
    const out = build(overview(), route(300_000, 9_000));
    assert.equal(out.eta?.stop_index, 1);
    assert.equal(out.eta?.seconds, 13_500);
    assert.equal(out.eta?.arrival, new Date(NOW.getTime() + 13_500_000).toISOString());
    assert.equal(out.eta_gap, null);
    assert.deepEqual(out.progress, { done_m: 600_000, total_m: 900_000, pct: 67 });
    assert.equal(out.driver_first_name, 'Umar');
    assert.equal(out.vehicle.plate, 'VRA-3358');
    assert.equal(out.vehicle.type, '10 TON');
    assert.ok(!('planned_arrival' in out.stops[1]), 'planned stop times are not shown to customers');
    assert.equal(out.position?.lat, 22.12346);
    assert.equal(out.position?.moving, true);
    assert.deepEqual(out.stops.map((s) => s.state), ['done', 'next']);
    assert.equal(out.stops[1].name, 'Al Baha');
    assert.ok(!JSON.stringify(out).includes('phone'));
  });

  await t.test('an old position gives no ETA instead of a wrong one', () => {
    const out = build(overview({}, ETA_STALE_MS + 60_000), route(300_000, 9_000));
    assert.equal(out.eta, null);
    assert.equal(out.eta_gap, 'stale');
    assert.equal(out.progress, null);
    assert.equal(out.position?.fresh, false);
  });

  await t.test('no position and no route are reported, not guessed', () => {
    assert.equal(build(overview({ unit: null }), null).eta_gap, 'no_position');
    assert.equal(build(overview(), null).eta_gap, 'no_route');
  });

  await t.test('planned trip: ETA is the drive to the pickup', () => {
    const ov = overview({ phase: 'planned', status: 'Scheduled', next_stop_index: 0, path: [] });
    ov.stops = ov.stops.map((s) => ({ ...s, actual_arrival: null, actual_departure: null }));
    const out = build(ov, route(20_000, 1_800));
    assert.equal(out.eta?.stop_index, 0);
    assert.equal(out.next_stop_index, 0);
    assert.deepEqual(out.stops.map((s) => s.state), ['next', 'upcoming']);
    assert.ok(out.route, 'planned trips draw the route through the stops');
    assert.deepEqual(out.path, []);
  });

  await t.test('finished trip: no live truck, every stop done, full progress', () => {
    const out = build(overview({ phase: 'done', status: 'Completed', unit: null }), null);
    assert.equal(out.position, null);
    assert.equal(out.eta, null);
    assert.equal(out.next_stop_index, null);
    assert.deepEqual(out.stops.map((s) => s.state), ['done', 'done']);
    assert.equal(out.progress?.pct, 100);
  });

  await t.test('third-party trip shows the subcontractor truck', () => {
    const out = build(overview(), null, null, {
      ...meta, is_third_party: true, vehicle: null, driver: null,
      subcontract: { vehiclePlate: 'ABC-1234', vehicleType: '5 TON', driverName: 'ali khan' },
    });
    assert.equal(out.vehicle.plate, 'ABC-1234');
    assert.equal(out.driver_first_name, 'Ali');
  });

  await t.test('deadlines stay hidden unless the customer has them switched on', () => {
    const off = build(overview(), route(300_000, 9_000));
    assert.equal(off.punctuality, null);
    assert.ok(off.stops.every((s) => s.due_at === null && s.late_min === null));

    // ETA 15:45 against a planned 18:00 → on time; the planned time is shown.
    const on = build(overview(), route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_deadline: true });
    assert.deepEqual(on.punctuality, { late_min: 0 });
    assert.equal(on.stops[1].due_at, '2026-10-02T18:00:00Z');
    // The page shows the due time by the TT, like the office's "due 18:00" (TestFlight 19 Dec).
    assert.equal(off.due, null);
    assert.deepEqual(on.due, { stop_index: 1, at: '2026-10-02T18:00:00Z' });

    // Planned 14:00 → 105 minutes late.
    const late = overview();
    late.stops[1] = { ...late.stops[1], planned_arrival: '2026-10-02T14:00:00Z' };
    assert.deepEqual(build(late, route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_deadline: true }).punctuality, { late_min: 105 });
  });

  await t.test('late minutes allow the same five-minute grace as the dashboard', () => {
    assert.equal(lateMinutes('2026-10-02T12:04:00Z', '2026-10-02T12:00:00Z'), 0);
    assert.equal(lateMinutes('2026-10-02T12:20:00Z', '2026-10-02T12:00:00Z'), 20);
    assert.equal(lateMinutes(null, '2026-10-02T12:00:00Z'), null);
  });

  await t.test('delay reason: the category only, never the typed note, and only when switched on', () => {
    assert.equal(build(overview(), route(300_000, 9_000), undefined, meta, DEFAULTS, MEDIA).delay, null);
    const on = build(overview(), route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_delay_reason: true }, MEDIA);
    assert.deepEqual(on.delay, { reason: 'Traffic' });
    assert.ok(!JSON.stringify(on).includes('angry'));
  });

  await t.test('photos: done stops only, delay videos included and marked, and only when switched on', () => {
    const on = build(overview(), route(300_000, 9_000), undefined, meta, DEFAULTS, MEDIA);
    assert.deepEqual(on.stops[0].photos.map((p) => [p.url, p.kind, p.delay]), [['/uploads/load.jpg', 'photo', false], ['/uploads/delay.mp4', 'video', true]]);
    // The driver's typed note never reaches the customer.
    assert.ok(!JSON.stringify(on).includes('very angry'));
    assert.deepEqual(on.stops[1].photos, []);
    const off = build(overview(), route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_photos: false }, MEDIA);
    assert.deepEqual(off.stops[0].photos, []);
  });

  await t.test('customer settings map to page options; a customer with no settings gets the defaults', () => {
    assert.deepEqual(optionsOf(null), DEFAULTS);
    assert.deepEqual(optionsOf({
      tracking_enabled: true, tracking_auto_link: false, tracking_show_deadline: true, tracking_show_delay_reason: true, tracking_show_photos: false,
    }), { ...DEFAULTS, show_deadline: true, show_delay_reason: true, show_photos: false });
  });

  await t.test('support number is digits only, or nothing', () => {
    assert.equal(waDigits('+966 50 000 0000'), '966500000000');
    assert.equal(waDigits('123'), null);
    assert.equal(waDigits(null), null);
  });

  await t.test('WhatsApp preview says where the truck is going and when', () => {
    const p = tripPreview(build(overview(), route(300_000, 9_000)));
    assert.equal(p.title, 'Track VRA-3358 · 10 TON · MERCON');
    assert.match(p.description, /^On the way to Al Baha · arrives around \d\d:\d\d$/);
    const html = renderPreviewTags({ ...p, title: 'A "quoted" <title>' }, 'https://mercon.tech');
    assert.ok(html.includes('content="A &quot;quoted&quot; &lt;title&gt;"'));
    assert.ok(html.includes('content="https://mercon.tech/uploads/logo.png"'));
  });

  await t.test('customer page: trucks on the road first, then loading soon, then delivered', () => {
    const active = toFleetTruck('tok-a', build(overview(), route(300_000, 9_000)));
    assert.equal(active.next_stop_name, 'Al Baha');
    assert.equal(active.stops_done, 1);
    assert.equal(active.progress_pct, 67);
    const done = toFleetTruck('tok-d', build(overview({ phase: 'done', status: 'Completed', unit: null }), null));
    const plannedOv = overview({ phase: 'planned', status: 'Scheduled', next_stop_index: 0, path: [] });
    plannedOv.stops = plannedOv.stops.map((s) => ({ ...s, actual_arrival: null, actual_departure: null }));
    const planned = toFleetTruck('tok-p', build(plannedOv, route(20_000, 1_800)));
    assert.deepEqual(sortFleet([done, planned, active]).map((x) => x.token), ['tok-a', 'tok-p', 'tok-d']);
  });

  await t.test('place names read properly; names typed in mixed case are left alone', () => {
    assert.equal(placeName('khamis mushayt'), 'Khamis Mushayt');
    assert.equal(placeName('RIYADH'), 'Riyadh');
    assert.equal(placeName('  al-baha  '), 'Al-Baha');
    assert.equal(placeName('iMile CDC Riyadh'), 'iMile CDC Riyadh');
  });

  await t.test('route label: one way, multi-drop, and round trips', () => {
    assert.equal(routeLabel(['Riyadh', 'Dawadmi']), 'Riyadh → Dawadmi');
    assert.equal(routeLabel(['Riyadh', 'Hail', 'Qurayyat']), 'Riyadh → Hail → Qurayyat');
    assert.equal(routeLabel(['Khamis Mushayt', 'Muhayil', 'Muhayil', 'Khamis Mushayt']), 'Khamis Mushayt ⇄ Muhayil');
    assert.equal(routeLabel(['Riyadh', 'Riyadh']), 'Riyadh → Riyadh');
    assert.equal(routeLabel(['Riyadh']), 'Riyadh');
    // A duty trip reads as its quotation, not the driver's loads (owner, 20 Dec).
    const q = (line: string | null, ...cities: string[]) => ({ line_type: line, stops: cities.map((c) => ({ location: { name: `${c} Load 1`, city: c } })) });
    assert.equal(bookedRouteLabel({ rate_category: '10_HRS', quotation: q(null, 'Riyadh', 'Riyadh') }), 'Riyadh → Riyadh');
    assert.equal(bookedRouteLabel({ rate_category: null, quotation: q('12 hours duty', 'Riyadh', 'Riyadh') }), 'Riyadh → Riyadh');
    assert.equal(bookedRouteLabel({ rate_category: 'Round Trip', quotation: q(null, 'Jeddah', 'Makkah') }), null);
    assert.equal(bookedRouteLabel({ rate_category: '10_HRS', quotation: null }), null);
    assert.equal(tripBilling({ operation_type: 'Monthly' }), 'monthly');
    assert.equal(tripBilling({ operation_type: null, quotation: { line_type: null, operation_type: 'Extra' } }), 'extra');
    assert.equal(tripBilling({ operation_type: null, quotation: null }), null);
    assert.equal(routeLabel([]), null);
  });

  await t.test('trip page and cards carry the route label', () => {
    const out = build(overview(), route(300_000, 9_000));
    assert.equal(out.trip.route_label, 'iMile CDC Riyadh → Al Baha');
    assert.equal(toFleetTruck('tok', out).route_label, 'iMile CDC Riyadh → Al Baha');
  });

  await t.test('a 10 h duty: only its hours while scheduled, then each stop as it is reached (owner, 23 Dec)', () => {
    const stop = (id: string, name: string, type: string, arrived: string | null) => ({ ...overview().stops[0], id, name, type, planned_arrival: null, actual_arrival: arrived, actual_departure: null });
    const dutyMeta: TrackingTripMeta = { ...meta, rate_category: '10_HRS', planned_start: new Date('2026-10-02T19:00:00Z'), actual_start: null };
    const plan = [stop('a', 'Riyadh', 'Pickup', null), stop('b', 'Riyadh', 'Dropoff', null)];
    const opts = { ...DEFAULTS, show_deadline: true };

    const planned = build(overview({ phase: 'planned', stops: plan, next_stop_index: 0 }), route(5_000, 600), undefined, dutyMeta, opts);
    assert.deepEqual([planned.stops, planned.eta, planned.next_stop_index, planned.due, planned.route, planned.ahead], [[], null, null, null, null, null]);
    assert.equal(planned.trip.duty_hours, 10);
    assert.equal(planned.trip.duty_ends_at, '2026-10-03T05:00:00.000Z');
    assert.equal(planned.trip.route_label, 'Riyadh → Riyadh');
    assert.ok(planned.position, 'the truck still shows on the map');
    assert.equal(tripPreview(planned).description, '10 h duty · 22:00 → 08:00 · Scheduled');

    const started = { ...dutyMeta, actual_start: new Date('2026-10-02T07:00:00Z') };
    const none = build(overview({ stops: plan, next_stop_index: 0 }), route(5_000, 600), undefined, started, opts);
    assert.equal(none.stops.length, 0, 'started, nothing reached yet');
    assert.equal(none.trip.duty_ends_at, '2026-10-02T17:00:00.000Z', 'hours run from the real start');

    const running = build(overview({ stops: [stop('c', 'Riyadh load 1', 'Pickup', '2026-10-02T08:00:00Z'), stop('d', 'Riyadh offload 1', 'Dropoff', null)], next_stop_index: 1 }), route(5_000, 600), undefined, started, opts);
    assert.deepEqual(running.stops.map((s) => [s.name, s.state]), [['Riyadh load 1', 'done']]);
    assert.equal(running.eta, null);
    assert.equal(running.trip.route_label, 'Riyadh → Riyadh', 'named by the city, not a list of loads');
    const card = toFleetTruck('tok', running);
    assert.deepEqual([card.duty_hours, card.eta, card.next_stop_name], [10, null, null]);
    assert.equal(tripPreview(running).description, '10 h duty · 10:00 → 20:00 · Started');

    // Finished: every real stop stays, also one with no time; an untouched plan does not.
    const done = overview({ phase: 'done', next_stop_index: null });
    assert.equal(build({ ...done, stops: [stop('c', 'Riyadh load 1', 'Pickup', '2026-10-02T08:00:00Z'), stop('d', 'Riyadh offload 1', 'Dropoff', null)] }, null, undefined, started).stops.length, 2);
    assert.equal(build({ ...done, stops: plan }, null, undefined, started).stops.length, 0);
    // An old location is still said for a duty.
    assert.equal(build(overview({ stops: plan }, ETA_STALE_MS + 60_000), null, undefined, started).eta_gap, 'stale');
    // Any other trip is unchanged.
    assert.equal(build(overview(), route(300_000, 9_000)).trip.duty_ends_at, null);
  });

  await t.test('a delivered trip: route, truck and times only', () => {
    const d = toDeliveredTrip('tok', {
      ...meta, status: 'Completed', actual_end: new Date('2026-10-01T20:00:00Z'),
      stops: [{ location_name: 'riyadh', location_address: null }, { location_name: null, location_address: 'Dawadmi, Saudi Arabia' }],
    });
    assert.deepEqual(d, {
      token: 'tok', ref: 'TRP-0412', plate: 'VRA-3358', type: '10 TON', route_label: 'Riyadh → Dawadmi', billing: null,
      started_at: '2026-10-02T06:40:00.000Z', loaded_at: '2026-10-02T06:40:00.000Z', finished_at: '2026-10-01T20:00:00.000Z',
    });
  });

  await t.test('delivered list covers the last 30 days', () => {
    const f = deliveredTripFilter('c1', NOW);
    assert.equal(f.actual_end.gte.toISOString(), '2026-09-02T12:00:00.000Z');
  });

  await t.test('customer page shows running and soon-to-load trips', () => {
    const f = fleetTripFilter('c1', NOW);
    assert.equal(f.customerId, 'c1');
    assert.equal(f.OR.length, 2);
    const soon = (f.OR[1] as unknown as { OR: Array<{ planned_start?: { lte: Date } | null }> }).OR[1].planned_start as { lte: Date };
    assert.equal(soon.lte.toISOString(), '2026-10-03T12:00:00.000Z');
  });

  await t.test('photos: driver and truck for our own trucks, none for subcontracted ones; customer logo passed through', () => {
    const own = buildPublicTracking({
      overview: overview(), brand: BRAND, timezone: 'Asia/Riyadh', options: DEFAULTS, ahead: null, all: null, now: NOW,
      meta: { ...meta, vehicle: { ...meta.vehicle!, image_url: '/uploads/truck.jpg' }, driver: { first_name: 'Umar', avatar_url: '/uploads/umar.jpg' } },
      customer: { name: 'iMile', logo_url: '/uploads/imile.png' },
    });
    assert.equal(own.driver_photo_url, '/uploads/umar.jpg');
    assert.equal(own.vehicle.photo_url, '/uploads/truck.jpg');
    assert.deepEqual(own.customer, { name: 'iMile', logo_url: '/uploads/imile.png' });
    assert.equal(toFleetTruck('tok', own).driver_photo_url, '/uploads/umar.jpg');

    const third = build(overview(), null, null, {
      ...meta, is_third_party: true, vehicle: { ...meta.vehicle!, image_url: '/uploads/truck.jpg' }, driver: { first_name: 'Umar', avatar_url: '/uploads/umar.jpg' },
      subcontract: { vehiclePlate: 'ABC-1234', vehicleType: '5 TON', driverName: 'ali' },
    });
    assert.equal(third.driver_photo_url, null);
    assert.equal(third.vehicle.photo_url, null);
  });

  await t.test('link lifetime', () => {
    const live = { expiresAt: new Date(NOW.getTime() + 86_400_000) };
    const trip = (status: string, actual_end: Date | null = null) => ({ status, actual_end, updatedAt: NOW });
    assert.equal(trackingLinkState(live, trip('InTransit'), NOW), 'ok');
    assert.equal(trackingLinkState(live, null, NOW), 'not_found');
    assert.equal(trackingLinkState({ expiresAt: NOW }, trip('InTransit'), NOW), 'expired');
    assert.equal(trackingLinkState(live, trip('Cancelled'), NOW), 'cancelled');
    assert.equal(trackingLinkState(live, { ...trip('InTransit'), customer: { tracking_enabled: false } }, NOW), 'disabled');
    const ended = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
    assert.equal(trackingLinkState(live, trip('Completed', ended(TRACKING_AFTER_END_DAYS - 1)), NOW), 'ok');
    assert.equal(trackingLinkState(live, trip('Completed', ended(TRACKING_AFTER_END_DAYS + 1)), NOW), 'expired');
  });

  await t.test('link lifetime: revoked ends it; an expiry ops chose outlasts the trip finish', () => {
    const live = { expiresAt: new Date(NOW.getTime() + 30 * 86_400_000) };
    const done = { status: 'Completed', actual_end: new Date(NOW.getTime() - (TRACKING_AFTER_END_DAYS + 3) * 86_400_000), updatedAt: NOW };
    assert.equal(trackingLinkState({ ...live, revokedAt: NOW }, { ...done, status: 'InTransit' }, NOW), 'expired');
    assert.equal(trackingLinkState(live, done, NOW), 'expired');
    assert.equal(trackingLinkState({ ...live, expiry_custom: true }, done, NOW), 'ok');
    assert.equal(tripLinkEnds({ ...live, expiry_custom: false }, done).getTime(), done.actual_end.getTime() + TRACKING_AFTER_END_DAYS * 86_400_000);
    assert.equal(tripLinkEnds({ ...live, expiry_custom: true }, done).getTime(), live.expiresAt.getTime());
    assert.equal(tripLinkEnds({ ...live, expiry_custom: false }, { ...done, status: 'InTransit' }).getTime(), live.expiresAt.getTime());
  });

  await t.test('a link overrides the customer settings; null follows the customer', () => {
    const cust = { tracking_enabled: true, tracking_auto_link: true, tracking_show_deadline: true, tracking_show_delay_reason: false, tracking_show_photos: true };
    const view = { show_deadline: null, show_delay_reason: true, show_photos: false, show_eta: null, show_driver: false, show_plate: true, show_position: false };
    assert.deepEqual(optionsOf(cust, view), {
      show_deadline: true, show_delay_reason: true, show_photos: false, show_driver: false, show_plate: true, show_position: false, show_eta: true,
    });
  });

  await t.test('ETA: the link, else the company, else all companies (owner, 20 Dec)', () => {
    const cust = { tracking_enabled: true, tracking_auto_link: true, tracking_show_deadline: false, tracking_show_delay_reason: false, tracking_show_photos: true };
    const view = { show_deadline: null, show_delay_reason: null, show_photos: null, show_eta: null, show_driver: true, show_plate: true, show_position: true };
    assert.equal(optionsOf(cust, view, false).show_eta, false, 'all companies off');
    assert.equal(optionsOf({ ...cust, tracking_show_eta: true }, view, false).show_eta, true, 'company on beats all companies off');
    assert.equal(optionsOf({ ...cust, tracking_show_eta: false }, view, true).show_eta, false, 'company off');
    assert.equal(optionsOf({ ...cust, tracking_show_eta: false }, { ...view, show_eta: true }, true).show_eta, true, 'link beats company');
    assert.equal(optionsOf(null).show_eta, true, 'default on');
  });

  await t.test('ETA off: no arrival time and no "location is old" note; status and stops stay', () => {
    const out = build(overview(), route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_eta: false });
    assert.equal(out.eta, null);
    assert.equal(out.eta_gap, null);
    assert.equal(out.punctuality, null);
    assert.ok(out.stops.length > 0);
    assert.equal(out.trip.phase, 'active');
    const truck = toFleetTruck('tok', out);
    assert.equal(truck.eta, null);
  });

  await t.test('a link can hide the driver, the plate and the truck position — the ETA stays', () => {
    const out = build(overview(), route(300_000, 9_000), undefined, meta, { ...DEFAULTS, show_driver: false, show_plate: false, show_position: false });
    assert.equal(out.driver_first_name, null);
    assert.equal(out.driver_photo_url, null);
    assert.equal(out.vehicle.plate, null);
    assert.equal(out.vehicle.photo_url, null);
    assert.equal(out.vehicle.type, '10 TON');
    assert.equal(out.position, null);
    assert.deepEqual(out.path, []);
    assert.equal(out.ahead, null);
    assert.ok(out.route && out.route.length > 0, 'the planned road is drawn instead');
    assert.equal(out.eta?.seconds, 13_500);
    assert.ok(!JSON.stringify(out).includes('VRA-3358'));
    assert.ok(!JSON.stringify(out).includes('Umar'));
  });
});

test('visitor place: only public addresses are looked up; records map to city and country', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.5', '172.20.0.1', '100.64.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ['5.42.200.1', '::ffff:5.42.200.1', '2a02:cb80::1']) assert.equal(isPublicIp(ip), true, ip);
  assert.deepEqual(placeFromRecord({ city: { names: { en: 'Jeddah' } }, country: { iso_code: 'SA' } } as never), { city: 'Jeddah', country: 'SA' });
  assert.equal(placeFromRecord({} as never), null);
  assert.equal(placeFromRecord(null), null);
  assert.equal(placeLabel('Jeddah', 'SA'), 'Jeddah, SA');
  assert.equal(placeLabel(null, 'SA'), 'SA');
  assert.equal(placeLabel(null, null), null);
});

test('townOf: the customer sees the town the truck is near, not the road', () => {
  assert.equal(townOf('Route 40, near Al Quwayiyah'), 'Al Quwayiyah');
  assert.equal(townOf('Near Al Quwayiyah'), 'Al Quwayiyah');
  assert.equal(townOf('King Fahd Road'), 'King Fahd Road');
  assert.equal(townOf(null), null);
});
