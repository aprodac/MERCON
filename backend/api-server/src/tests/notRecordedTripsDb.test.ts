/**
 * Needs a database (DATABASE_URL). A driver who didn't use the app for 3 trips opens it on the
 * 4th day: the app offers today's trip, and the office completes the 3 from Not recorded.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StopType, TripStatus } from '@prisma/client';
import { prisma } from '../db';
import { getCurrentTrip, getScheduledTrips, startTripLog, updateTripStatus } from '../controllers/mobileTripController';
import { completeNotRecordedTrips, getNotRecordedTrips } from '../controllers/notRecordedTripsController';

const DAY = 86_400_000;
const tag = `NR${Date.now().toString().slice(-6)}`;
const call = async (fn: any, req: any) => {
  let out: any = null;
  let code = 200;
  const res: any = { json: (p: any) => { out = p; return res; }, status(c: number) { code = c; return res; } };
  await fn(req, res);
  return { code, body: out };
};

describe('not recorded trips (db)', () => {
  let customerId = '';
  let driverId = '';
  let otherDriverId = '';
  let gpsDriverId = '';
  let vehicleId = '';
  const trip: Record<string, string> = {};

  // Noon in Riyadh, n days from today (today = 0).
  const noon = (n: number) => {
    const d = new Date(Date.now() + n * DAY);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(d);
    return new Date(`${day}T12:00:00+03:00`);
  };
  const mk = async (name: string, n: number, extra: Record<string, unknown> = {}, driver = driverId) => {
    const start = noon(n);
    const t = await prisma.trip.create({
      data: {
        ref_id: `${tag}-${name}`, customerId, driverId: driver, vehicleId, status: TripStatus.Scheduled,
        planned_start: start, planned_end: new Date(start.getTime() + 5 * 3_600_000), ...extra,
        stops: { create: [
          { stop_sequence: 1, stop_type: StopType.Pickup, location_name: 'Riyadh, Al Sulay', planned_arrival: start },
          { stop_sequence: 2, stop_type: StopType.Dropoff, location_name: 'Dammam, 2nd Industrial', planned_arrival: new Date(start.getTime() + 5 * 3_600_000) },
        ] },
      },
    });
    trip[name] = t.id;
  };

  before(async () => {
    await prisma.settings.upsert({ where: { id: 'singleton' }, update: { timezone: 'Asia/Riyadh' }, create: { id: 'singleton', timezone: 'Asia/Riyadh' } as any });
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    const d = (n: string) => prisma.driver.create({ data: { first_name: n, last_name: tag, license_number: `1${Math.floor(Math.random() * 1e9)}`.slice(0, 10), license_expiry: new Date(Date.now() + 400 * DAY) } });
    driverId = (await d('Ahmed')).id;
    otherDriverId = (await d('Salem')).id;
    gpsDriverId = (await d('Usman')).id;
    vehicleId = (await prisma.vehicle.create({ data: { plate_number: `${tag}-1`, asset_type: 'Box', capacity_kg: 5000 } })).id;
    await mk('day1', -4);
    await mk('day2', -3, { status: TripStatus.Delayed }); // marked late to start by the monitor
    await mk('day3', -2); // a full day past its planned end (owner, 21 Dec)
    await mk('day4', 0);
    await mk('tomorrow', 1);
    // Another driver's trip from yesterday that WAS started: on the road, never "not recorded".
    await mk('started', -1, { status: TripStatus.InTransit, actual_start: noon(-1), driver_workflow_state: 'TRIP_LOG' }, otherDriverId);
  });

  after(async () => {
    const ids = Object.values(trip);
    await prisma.tripStop.deleteMany({ where: { tripId: { in: ids } } });
    await prisma.tripFinancials.deleteMany({ where: { tripId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { entityId: { in: ids } } }).catch(() => {});
    await prisma.trip.deleteMany({ where: { id: { in: ids } } });
    await prisma.driver.deleteMany({ where: { id: { in: [driverId, otherDriverId, gpsDriverId] } } });
    await prisma.vehicle.deleteMany({ where: { id: vehicleId } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it("the driver app offers today's trip, not day 1", async () => {
    const r = await call(getCurrentTrip, { user: { driver_id: driverId } });
    assert.equal(r.body.data?.ref_id, `${tag}-day4`);
    const up = await call(getScheduledTrips, { user: { driver_id: driverId }, query: {} });
    assert.deepEqual(up.body.data.map((t: any) => t.ref_id), [`${tag}-day4`, `${tag}-tomorrow`]);
  });

  it('the office sees the 3 past trips, and not the started one', async () => {
    const r = await call(getNotRecordedTrips, {});
    const mine = r.body.data.filter((t: any) => t.ref_id?.startsWith(tag));
    assert.deepEqual(mine.map((t: any) => t.ref_id), [`${tag}-day1`, `${tag}-day2`, `${tag}-day3`]);
    assert.equal(mine[0].driver.name, `Ahmed ${tag}`);
    assert.equal(mine[0].from, 'Riyadh');
    assert.equal(mine[0].to, 'Dammam');
  });

  it('mark completed records them at their planned times; a started trip is skipped', async () => {
    const r = await call(completeNotRecordedTrips, { user: { id: undefined }, body: { trip_ids: [trip.day1, trip.day2, trip.started] } });
    assert.equal(r.code, 200);
    assert.deepEqual(r.body.data.completed.sort(), [trip.day1, trip.day2].sort());
    assert.equal(r.body.data.skipped, 1);

    const t1 = await prisma.trip.findUniqueOrThrow({ where: { id: trip.day1 }, include: { stops: { orderBy: { stop_sequence: 'asc' } } } });
    assert.equal(t1.status, TripStatus.Completed);
    assert.equal(t1.driver_workflow_state, 'COMPLETED');
    assert.equal(t1.actual_start?.toISOString(), noon(-4).toISOString());
    assert.equal(t1.actual_end?.toISOString(), new Date(noon(-4).getTime() + 5 * 3_600_000).toISOString());
    assert.equal(t1.stops[0].actual_departure?.toISOString(), noon(-4).toISOString());
    assert.ok(t1.stops[1].actual_arrival, 'drop-off stamped');
    assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id: trip.day2 } })).status, TripStatus.Completed);
    assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id: trip.started } })).status, TripStatus.InTransit);

    const left = (await call(getNotRecordedTrips, {})).body.data.filter((t: any) => t.ref_id?.startsWith(tag));
    assert.deepEqual(left.map((t: any) => t.ref_id), [`${tag}-day3`]);
  });

  it("today's trip is still the driver's after the office's change", async () => {
    const r = await call(getCurrentTrip, { user: { driver_id: driverId } });
    assert.equal(r.body.data?.ref_id, `${tag}-day4`);
  });

  it('TRP-0728: the truck left the first stop, the driver opens the app over a day late and can still finish', async () => {
    const end = new Date(Date.now() - 27 * 3_600_000);
    const left = new Date(end.getTime() - 8 * 3_600_000);
    await mk('gps', -2, { status: TripStatus.Delayed, planned_start: new Date(end.getTime() - 11 * 3_600_000), planned_end: end, driver_workflow: 'EXTERNAL_APP' }, gpsDriverId);
    await prisma.tripStop.updateMany({ where: { tripId: trip.gps, stop_sequence: 1 }, data: { actual_arrival: left, actual_departure: left } });
    const user = { driver_id: gpsDriverId };
    assert.equal((await call(getCurrentTrip, { user })).body.data?.ref_id, `${tag}-gps`);
    assert.deepEqual((await call(getScheduledTrips, { user, query: {} })).body.data.map((t: any) => t.ref_id), [`${tag}-gps`]);

    const req = { user, params: { id: trip.gps }, query: {}, headers: {}, get: () => 'localhost', protocol: 'http' };
    const started = await call(startTripLog, { ...req, body: {} });
    assert.equal(started.code, 200, JSON.stringify(started.body));
    const row = await prisma.trip.findUniqueOrThrow({ where: { id: trip.gps } });
    assert.equal(row.actual_start?.toISOString(), left.toISOString()); // when the truck left, not the tap
    const done = await call(updateTripStatus, { ...req, body: { status: 'Completed', driver_workflow_state: 'COMPLETED', trip_id: trip.gps } });
    assert.equal(done.code, 200, JSON.stringify(done.body));
    assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id: trip.gps } })).status, TripStatus.Completed);
  });
});
