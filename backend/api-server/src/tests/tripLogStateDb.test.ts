/**
 * Needs a database (DATABASE_URL). After the office's "Go back" / "Next step" the driver stays on
 * their trip: Arrived and the next screenshot work (23 Dec: "This is not the trip you are on" at Al
 * Qunfudhah, after the office moved a screenshot back to its stop).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { tripLogEntries } from '@mercon/shared-types';
import { prisma } from '../db';
import { stepBackTrip, stepForwardTrip, undoStepBack } from '../services/tripStepBack';
import { driverArriveAtStop } from '../controllers/mobileTripArriveController';
import { driverPlaceLogEntry } from '../controllers/mobileTripLogPlaceController';
import { getCurrentTrip, updateTripStatus } from '../controllers/mobileTripController';

const tag = `tls${Date.now()}`;
const t0 = Date.now() - 8 * 3_600_000;
const at = (h: number) => new Date(t0 + h * 3_600_000);
let customerId = '';
const drivers: string[] = [];
const trips: string[] = [];

/** Calls a controller as the driver; answers its status and body. */
async function call(fn: (req: any, res: any) => Promise<unknown>, driverId: string, params: object, body: object = {}) {
  const out = { status: 200, body: null as any };
  const res: any = { status(s: number) { out.status = s; return res; }, json(b: any) { out.body = b; return res; } };
  await fn({ user: { driver_id: driverId }, params, body, query: {}, headers: {}, protocol: 'http', get: () => 'localhost' }, res);
  return out;
}

async function send(tripId: string, entry: string, when: Date, stopId?: string) {
  await prisma.document.create({
    data: {
      entity_type: 'Trip', entity_id: tripId, doc_type: 'Waybill', file_url: `/uploads/${tag}-${entry}.jpg`, createdAt: when, mime_type: 'image/jpeg',
      ai_extracted_json: { operation: 'log', log_entry: entry, source: 'external_app_screenshot', ...(stopId ? { stop_id: stopId } : {}), gps: { captured_at: when.toISOString() } },
    },
  });
}

/** Khamis load → Muhayil offload → Muhayil load → Al Qunfudhah → Khamis; the first three done. */
async function running(state: string | null = 'TRIP_LOG') {
  const n = drivers.length;
  const d = await prisma.driver.create({ data: { ref_id: `${tag}-${n}`, first_name: 'Test', last_name: `Driver ${n}`, phone_primary: `${tag}${n}`, license_number: `${tag}-${n}`, license_expiry: new Date('2030-01-01') } as any });
  drivers.push(d.id);
  const rows: [string, 'Pickup' | 'Dropoff', Date | null, Date | null][] = [
    ['Khamis', 'Pickup', at(0), at(0.1)], ['Muhayil', 'Dropoff', at(3), at(3.1)], ['Muhayil', 'Pickup', at(3.2), at(4)], ['Al Qunfudhah', 'Dropoff', null, null], ['Khamis', 'Dropoff', null, null],
  ];
  const t = await prisma.trip.create({
    data: {
      ref_id: `${tag}-T${n}`, customerId, driverId: d.id, status: 'InTransit', driver_workflow: 'EXTERNAL_APP', driver_workflow_state: state, planned_start: at(0), actual_start: at(0),
      stops: { create: rows.map(([location_name, stop_type, actual_arrival, actual_departure], i) => ({ stop_sequence: i + 1, leg_index: 0, stop_type, location_name, actual_arrival, actual_departure })) },
    },
    include: { stops: { orderBy: { stop_sequence: 'asc' } } },
  });
  trips.push(t.id);
  for (let i = 0; i < 3; i++) await send(t.id, `entry-${n}-${i}`, rows[i][2]!, t.stops[i].id);
  return { driver: d.id, id: t.id, stops: t.stops };
}
const tripOf = (id: string) => prisma.trip.findUniqueOrThrow({ where: { id } });

describe('the driver stays on their trip (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
  });
  after(async () => {
    await new Promise((r) => setTimeout(r, 500)); // activity rows written in the background
    await prisma.document.deleteMany({ where: { entity_id: { in: trips } } });
    await prisma.driverActivityEvent.deleteMany({ where: { driverId: { in: drivers } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { entityId: { in: trips } } });
    await prisma.tripStop.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.driver.deleteMany({ where: { id: { in: drivers } } }).catch(() => undefined);
    await prisma.customer.deleteMany({ where: { id: customerId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('Go back with the screenshot moved: Arrived and the next screenshot go through', async () => {
    const t = await running();
    await stepBackTrip(t.id, 2, 'move', null);
    const after = await tripOf(t.id);
    assert.equal(after.driver_workflow_state, 'TRIP_LOG');
    assert.equal(after.actual_start?.getTime(), at(0).getTime());
    const r = await call(driverArriveAtStop, t.driver, { id: t.id }, { stop_id: t.stops[3].id });
    assert.equal(r.status, 200, JSON.stringify(r.body?.error));
    await send(t.id, 'entry-next', new Date());
    const p = await call(driverPlaceLogEntry, t.driver, { id: t.id, entry: 'entry-next' }, { stop_id: t.stops[3].id });
    assert.equal(p.status, 200, JSON.stringify(p.body?.error));
  });

  it('back to the first step the trip stays on the road, and Undo puts it all back', async () => {
    const t = await running();
    const r = await stepBackTrip(t.id, 0, 'keep', null);
    const after = await tripOf(t.id);
    assert.deepEqual([after.status, after.driver_workflow_state, !!after.actual_start], ['InTransit', 'TRIP_LOG', true]);
    await undoStepBack(t.id, r.undo, 0, null);
    const stops = await prisma.tripStop.findMany({ where: { tripId: t.id }, orderBy: { stop_sequence: 'asc' } });
    assert.ok(stops[0].actual_arrival && stops[1].actual_arrival);
  });

  it('Next step by the office keeps the trip log too, also before the driver started', async () => {
    const t = await running();
    await stepForwardTrip(t.id, null);
    assert.equal((await tripOf(t.id)).driver_workflow_state, 'TRIP_LOG');
    const fresh = await running(null);
    await prisma.document.deleteMany({ where: { entity_id: fresh.id } });
    await stepForwardTrip(fresh.id, null);
    assert.equal((await tripOf(fresh.id)).driver_workflow_state, 'TRIP_LOG');
  });

  it('a trip already stuck recovers: Home opens the trip log, Arrived and Finish work', async () => {
    const t = await running('IN_TRANSIT');
    const home = await call(getCurrentTrip, t.driver, {});
    assert.equal(home.body.data.driver_workflow_state, 'TRIP_LOG');
    const r = await call(driverArriveAtStop, t.driver, { id: t.id }, { stop_id: t.stops[3].id });
    assert.equal(r.status, 200, JSON.stringify(r.body?.error));
    assert.equal((await tripOf(t.id)).driver_workflow_state, 'TRIP_LOG');
    const f = await call(updateTripStatus, t.driver, { id: t.id }, { status: 'Completed', driver_workflow_state: 'COMPLETED', trip_id: t.id });
    assert.equal(f.status, 200, JSON.stringify(f.body?.error));
  });

  it('stuck with every screenshot removed, or moved on by the office before any was sent: recovers too', async () => {
    const t = await running('ARRIVED_AT_DELIVERY');
    await prisma.document.updateMany({ where: { entity_id: t.id }, data: { deletedAt: new Date() } });
    const r = await call(driverArriveAtStop, t.driver, { id: t.id }, { stop_id: t.stops[3].id });
    assert.equal(r.status, 200, JSON.stringify(r.body?.error));

    const u = await running('GOING_TO_STOP');
    await prisma.document.deleteMany({ where: { entity_id: u.id } });
    await prisma.auditLog.create({ data: { action: 'TRIP_STEPPED_FORWARD', entityType: 'Trip', entityId: u.id } });
    const f = await call(updateTripStatus, u.driver, { id: u.id }, { status: 'Completed', driver_workflow_state: 'COMPLETED', trip_id: u.id });
    assert.equal(f.status, 200, JSON.stringify(f.body?.error));
    const v = await running('GOING_TO_STOP');
    await prisma.document.deleteMany({ where: { entity_id: v.id } });
    await prisma.auditLog.create({ data: { action: 'TRIP_STEPPED_FORWARD', entityType: 'Trip', entityId: v.id } });
    assert.equal((await call(getCurrentTrip, v.driver, {})).body.data.driver_workflow_state, 'TRIP_LOG');
    assert.equal((await call(driverArriveAtStop, v.driver, { id: v.id }, { stop_id: v.stops[3].id })).status, 200);
  });

  it('a stop the office added the photo to is done for the driver: the app goes on to the return', async () => {
    const t = await running('ARRIVED_AT_DELIVERY');
    await prisma.tripStop.update({ where: { id: t.stops[3].id }, data: { actual_arrival: at(6), actual_departure: at(6) } });
    // As saved on TRP-0550: the office's photo, not a send.
    const photo = await prisma.document.create({ data: { entity_type: 'Trip', entity_id: t.id, doc_type: 'POD', file_url: `/uploads/${tag}-office.jpg`, mime_type: 'image/jpeg', ai_extracted_json: { source: 'office', operation: 'delivery', stop_id: t.stops[3].id } } });
    const home = await call(getCurrentTrip, t.driver, {});
    const sends = tripLogEntries(home.body.data.documents as any[]);
    assert.ok(sends.some((e) => e.id === photo.id && e.stop_id === t.stops[3].id));
    assert.equal(sends.length, 4);
    assert.equal((await call(driverArriveAtStop, t.driver, { id: t.id }, { stop_id: t.stops[4].id })).status, 200);
    const saved = await prisma.document.findUniqueOrThrow({ where: { id: photo.id } });
    assert.equal((saved.ai_extracted_json as any).log_entry, undefined);
  });

  it('a finished trip taken back by the office is the driver\'s again', async () => {
    const t = await running();
    await prisma.trip.update({ where: { id: t.id }, data: { status: 'Completed', driver_workflow_state: 'COMPLETED', actual_end: new Date() } });
    await stepBackTrip(t.id, 3, 'keep', null);
    assert.equal((await tripOf(t.id)).driver_workflow_state, 'TRIP_LOG');
    assert.equal((await call(driverArriveAtStop, t.driver, { id: t.id }, { stop_id: t.stops[3].id })).status, 200);
  });

  it('still refused: another trip on the road, a finished trip, a trip never started', async () => {
    const t = await running('IN_TRANSIT');
    const other = await prisma.trip.create({ data: { ref_id: `${tag}-O`, customerId, driverId: t.driver, status: 'InTransit', driver_workflow_state: 'TRIP_LOG', actual_start: at(1) } });
    trips.push(other.id);
    const arrive = (id: string, stop: string) => call(driverArriveAtStop, t.driver, { id }, { stop_id: stop });
    const waiting = await arrive(t.id, t.stops[3].id);
    assert.deepEqual([waiting.status, waiting.body.error.code], [409, 'TRIP_WAITING']);
    await prisma.trip.update({ where: { id: other.id }, data: { status: 'Completed' } });
    await prisma.trip.update({ where: { id: t.id }, data: { status: 'Completed', driver_workflow_state: 'COMPLETED' } });
    assert.equal((await arrive(t.id, t.stops[3].id)).body.error.code, 'WRONG_TRIP');
    const idle = await running(null);
    await prisma.document.deleteMany({ where: { entity_id: idle.id } });
    assert.equal((await call(driverArriveAtStop, idle.driver, { id: idle.id }, { stop_id: idle.stops[3].id })).body.error.code, 'WRONG_TRIP');
  });
});
