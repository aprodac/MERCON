import test from 'node:test';
import assert from 'node:assert/strict';
import { trucksOnTwoTrips } from '../services/truckOnTwoTrips';
import { buildLiveUnits } from '../services/fleetLiveMap';
import { currentTripFor } from '../services/driverVehicle';
import { applyGpsStopEvents } from '../services/tracking/stopGeofence';
import { __resetTrackerHistory, recordTrackerHistory } from '../services/tracking/trackerHistory';

// The 29 Dec case: Iqbal still at Al Bahah in VRA-3358 when Malak left Riyadh on a trip booked with it.
const NOW = new Date('2026-12-29T09:00:00Z');
const person = (id: string) => ({ id, ref_id: null, first_name: id, last_name: '', phone_primary: null, avatar_url: null });
const row = (id: string, driver: string, start: string | null, over: any = {}): any => ({
  id, ref_id: id, status: 'InTransit', vehicleId: 'vra', driverId: driver, driver: person(driver), planned_start: new Date(start ?? '2026-12-29T00:00:00Z'), planned_end: null,
  actual_start: start ? new Date(start) : null, driver_workflow_state: start ? 'TRIP_LOG' : null, updatedAt: NOW, createdAt: NOW, customer: null, stops: [], ...over,
});
const iqbal = row('TRP-0748', 'iqbal', '2026-12-28T01:31:00Z');
const malak = row('TRP-0766', 'malak', '2026-12-28T21:40:00Z');
const truck = (id: string, driver: string, over: any = {}): any => ({
  id, ref_id: null, plate_number: id, asset_type: 'Box', status: 'OnTrip', image_url: null, icces_device_id: id,
  last_lat: 20, last_lng: 41.5, last_speed_kph: 0, last_heading: 0, last_seen_at: NOW, assignedDriver: person(driver), ...over,
});
const phone = (tripId: string, lat: number, lng: number) => ({ tripId, lat, lng, speed_kph: 80, heading: 0, accuracy_m: 5, recordedAt: NOW });

test('one truck on two running trips', async (t) => {
  await t.test('found only when both are on the road with different drivers, first to leave first', () => {
    assert.deepEqual(trucksOnTwoTrips([malak, iqbal]).get('vra')?.map((x) => x.id), ['TRP-0748', 'TRP-0766']);
    assert.equal(trucksOnTwoTrips([iqbal, row('B', 'iqbal', '2026-12-28T21:40:00Z')]).size, 0, 'same driver: a trip left open');
    assert.equal(trucksOnTwoTrips([iqbal, row('B', 'malak', null, { status: 'Scheduled' })]).size, 0, 'booked next');
    assert.equal(trucksOnTwoTrips([iqbal, row('B', 'malak', null, { status: 'Delayed' })]).size, 0, 'late to start, not on the road');
    assert.equal(trucksOnTwoTrips([iqbal, { ...malak, vehicleId: 'dsa' }]).size, 0);
  });

  await t.test('the map names both, trusts the tracker, and shows the other driver on his own phone', () => {
    const units = buildLiveUnits({
      vehicles: [truck('vra', 'malak'), truck('dsa', 'iqbal')], trips: [malak, iqbal], tripLocations: [phone('TRP-0748', 21, 42), phone('TRP-0766', 25.5, 45)],
    }, NOW.getTime());
    const vra = units.find((u) => u.key === 'v:vra')!;
    assert.equal(vra.driver?.id, 'iqbal');
    assert.equal(vra.trip?.id, 'TRP-0748');
    assert.deepEqual(vra.also_on, [{ trip_id: 'TRP-0766', ref_id: 'TRP-0766', driver: 'malak', plate: 'vra' }]);
    assert.equal(vra.position?.source, 'vehicle');
    const dsa = units.find((u) => u.key === 'v:dsa')!;
    assert.equal(dsa.driver_away?.trip_id, 'TRP-0748');
    const alone = units.find((u) => u.key === 'd:malak')!;
    assert.equal(alone.position?.lat, 25.5);
    assert.equal(units.length, 3);
  });

  await t.test('a normal truck is unchanged', () => {
    const [u] = buildLiveUnits({ vehicles: [truck('vra', 'iqbal')], trips: [iqbal], tripLocations: [phone('TRP-0748', 21, 42)] }, NOW.getTime());
    assert.deepEqual([u.also_on, u.driver_away, u.position?.source], [[], null, 'driver']);
  });

  await t.test('GPS draws only the first trip and stamps no stops until it is put right', async () => {
    __resetTrackerHistory();
    const device = { vehicle: { icces_device_id: 'dev' } };
    const stop = { id: 's', stop_sequence: 1, location_lat: 20, location_lng: 41.5, location_coordinate_precision: 'EXACT', locationId: null, actual_arrival: null, actual_departure: null };
    const saved: any[] = []; const stamped: any[] = [];
    let trips = [iqbal, malak].map((x) => ({ ...x, ...device, stops: [stop] }));
    const db: any = {
      trip: { findMany: async () => trips },
      tripLocation: { findMany: async () => [], createMany: async ({ data }: any) => { saved.push(...data); } },
      tripStop: { updateMany: async (q: any) => { stamped.push(q.where.tripId); return { count: 1 }; } },
    };
    const fix = { deviceId: 'dev', lat: 20, lng: 41.5, speedKph: 0, headingDeg: 0, recordedAt: NOW };
    await recordTrackerHistory(db, [fix]);
    assert.deepEqual(saved.map((r) => r.tripId), ['TRP-0748']);
    assert.equal(await applyGpsStopEvents(db, [fix], NOW), 0);
    trips = [trips[0]];
    assert.equal(await applyGpsStopEvents(db, [fix], NOW), 1);
    assert.deepEqual(stamped, ['TRP-0748']);
  });
});

test("the driver app shows the truck he is out in, not that of the trip booked last", () => {
  const late = row('late', 'd', null, { status: 'Delayed' }), out = row('out', 'd', '2026-12-28T01:00:00Z'), next = row('next', 'd', null, { status: 'Scheduled' });
  assert.equal(currentTripFor([late, out, next])?.id, 'out');
  assert.equal(currentTripFor([next, late])?.id, 'next');
  assert.equal(currentTripFor([]), null);
});
