/**
 * Needs a database (DATABASE_URL). The office removes a stop the driver added twice, reached or
 * not (TestFlight 22 Dec, TRP-0578), and the trip page says who sent a photo and who confirmed it.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { PlaceLogError } from '../services/tripLogPlace';
import { removeTripStop } from '../services/removeTripStop';
import { loadMediaPeople } from '../services/operatorInbox';

const tag = `rts${Date.now()}`;
const t0 = new Date('2026-12-22T10:00:00Z');
const at = (h: number) => new Date(t0.getTime() + h * 3_600_000);
let customerId = '';
let officeId = '';
let driverUserId = '';
const trips: string[] = [];

type Row = [name: string, type: 'Pickup' | 'Dropoff', arrived?: number, leg?: number];
async function mkTrip(rows: Row[], over: Record<string, unknown> = {}) {
  const t = await prisma.trip.create({
    data: {
      customerId, status: 'InTransit', planned_start: t0, actual_start: t0, driver_workflow_state: 'TRIP_LOG', ...over,
      stops: { create: rows.map(([location_name, stop_type, h, leg = 0], i) => ({
        stop_sequence: i + 1, leg_index: leg, stop_type, location_name, actual_arrival: h == null ? null : at(h), actual_departure: h == null ? null : at(h),
      })) },
    } as never,
    include: { stops: { orderBy: { stop_sequence: 'asc' } } },
  }) as unknown as { id: string; stops: Array<{ id: string; location_name: string }> };
  trips.push(t.id);
  return t;
}
const live = async (tripId: string) =>
  (await prisma.tripStop.findMany({ where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' } })).map((s) => `${s.stop_sequence} ${s.location_name}`);
const refused = (code: string) => (e: unknown) => e instanceof PlaceLogError && e.code === code;

describe('remove a stop (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    officeId = (await prisma.user.create({ data: { username: `${tag}-o`, name: 'Thej', role: 'Operator' } })).id;
    driverUserId = (await prisma.user.create({ data: { username: `${tag}-d`, name: 'Farman', role: 'Driver' } })).id;
  });
  after(async () => {
    await prisma.document.deleteMany({ where: { entity_id: { in: trips } } });
    await prisma.tripStop.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.user.deleteMany({ where: { id: { in: [officeId, driverUserId] } } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('takes a reached duplicate off a duty, and the booked stop never reached', async () => {
    const t = await mkTrip([['load 1', 'Pickup', 1], ['offload 1', 'Dropoff', 2], ['load 2', 'Pickup', 3], ['load 3', 'Pickup', 3], ['offload 2', 'Dropoff', 4], ['Riyadh', 'Dropoff']], { rate_category: '10_HRS_DUTY' });
    await removeTripStop(prisma, t.id, t.stops[2].id);
    await removeTripStop(prisma, t.id, t.stops[5].id);
    assert.deepEqual(await live(t.id), ['1 load 1', '2 offload 1', '3 load 3', '4 offload 2']);
    const gone = await prisma.tripStop.findUnique({ where: { id: t.stops[2].id } });
    assert.ok(gone?.deletedAt && gone.actual_arrival, 'kept in the database with its times');
    await assert.rejects(removeTripStop(prisma, t.id, t.stops[2].id), refused('UNKNOWN_STOP'));
  });

  it('keeps the ends of each leg, a stop with a photo, and a finished trip as they are', async () => {
    const t = await mkTrip([['Riyadh', 'Pickup', 0], ['Taif', 'Dropoff', 5], ['Jeddah', 'Dropoff', 8], ['Jeddah', 'Pickup', 9, 1], ['Taif', 'Dropoff', undefined, 1], ['Riyadh', 'Dropoff', undefined, 1]], { rate_category: 'ROUND_TRIP' });
    for (const i of [0, 2, 3, 5]) await assert.rejects(removeTripStop(prisma, t.id, t.stops[i].id), refused('STOP_NEEDED'), `stop ${i + 1}`);
    await prisma.document.create({ data: { entity_type: 'Trip', entity_id: t.id, file_url: '/x.jpg', ai_extracted_json: { stop_id: t.stops[1].id } } });
    await assert.rejects(removeTripStop(prisma, t.id, t.stops[1].id), refused('STOP_HAS_PHOTOS'));
    await removeTripStop(prisma, t.id, t.stops[4].id);
    assert.equal((await live(t.id)).length, 5);

    const done = await mkTrip([['A', 'Pickup', 0], ['B', 'Dropoff', 1], ['C', 'Dropoff', 2]], { status: 'Completed' });
    await assert.rejects(removeTripStop(prisma, done.id, done.stops[1].id), refused('ROUTE_LOCKED'));
    const steps = await mkTrip([['A', 'Pickup', 0], ['B', 'Dropoff', 1], ['C', 'Dropoff', 2]], { driver_workflow_state: 'IN_TRANSIT' });
    await assert.rejects(removeTripStop(prisma, steps.id, steps.stops[1].id), refused('NOT_TRIP_LOG'));
  });

  it('says who uploaded a photo and who confirmed its time', async () => {
    const t = await mkTrip([['A', 'Pickup', 0], ['B', 'Dropoff', 1]]);
    const mk = (data: Record<string, unknown>) => prisma.document.create({ data: { entity_type: 'Trip', entity_id: t.id, doc_type: 'POD', file_url: '/x.jpg', ...data } as never });
    const byDriver = await mk({ created_by: driverUserId, status: 'Verified', verified_by: officeId, ai_extracted_json: { operation: 'log', source: 'external_app_screenshot' } });
    const byOffice = await mk({ created_by: officeId, ai_extracted_json: { source: 'office' } });
    const byPartner = await mk({ ai_extracted_json: { source: 'partner_link', operation: 'arrive' } });
    const who = await loadMediaPeople(prisma, t.id);
    assert.deepEqual(who.get(byDriver.id), { uploaded_by: { kind: 'driver', name: null }, time_checked_by: 'Thej' });
    assert.deepEqual(who.get(byOffice.id), { uploaded_by: { kind: 'office', name: 'Thej' }, time_checked_by: null });
    assert.equal(who.get(byPartner.id)?.uploaded_by?.kind, 'partner');
  });
});
