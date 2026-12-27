/**
 * Needs a database (DATABASE_URL). Customer voice note, 26 Dec: the truck was swapped yesterday and is
 * entered today, on today's trip — "change it from which trip?".
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { changeTruckFrom, getTruckChangeTrips } from '../controllers/tripTruckChangeController';

const tag = `TC${Date.now().toString().slice(-6)}`;
const call = async (fn: any, id: string, body: object = {}) => {
  const out: any = { code: 200 };
  const res: any = { json: (p: any) => { Object.assign(out, p); return res; }, status: (c: number) => { out.code = c; return res; } };
  await fn({ params: { id }, body } as any, res);
  return out;
};
const at = (h: number) => new Date(Date.now() + h * 3_600_000);

describe('Change truck from an earlier trip (db)', () => {
  let customerId = '', driverId = '', other = '', oldTruck = '', newTruck = '', third = '';
  const id: Record<string, string> = {};
  const trip = async (name: string, h: number, status: any, over: object = {}) => {
    id[name] = (await prisma.trip.create({ data: { ref_id: `${tag}-${name}`, customerId, driverId, vehicleId: oldTruck, status, planned_start: at(h), planned_end: at(h + 5), ...over } as any })).id;
  };
  const truckOf = async (name: string) => (await prisma.trip.findUniqueOrThrow({ where: { id: id[name] } })).vehicleId;
  const statusOf = async (v: string) => (await prisma.vehicle.findUniqueOrThrow({ where: { id: v } })).status;
  const refs = async (name: string) => (await call(getTruckChangeTrips, id[name])).data.earlier.map((t: any) => t.ref_id.split('-')[1]);

  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    const truck = async (p: string) => (await prisma.vehicle.create({ data: { ref_id: `${tag}-${p}`, plate_number: `${tag}-${p}`, asset_type: 'Flatbed', capacity_kg: 5000 } as any })).id;
    [oldTruck, newTruck, third] = [await truck('old'), await truck('new'), await truck('third')];
    const driver = async (n: string) => (await prisma.driver.create({ data: { ref_id: `${tag}-${n}`, first_name: n, last_name: tag, phone_primary: `05${tag}${n}`, license_number: `${tag}${n}`, license_expiry: new Date('2030-01-01') } as any })).id;
    [driverId, other] = [await driver('a'), await driver('b')];
  });
  beforeEach(async () => {
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.vehicle.update({ where: { id: oldTruck }, data: { status: 'OnTrip' } });
    await prisma.vehicle.update({ where: { id: newTruck }, data: { status: 'Available' } });
    await trip('billed', -96, 'Invoiced');
    await trip('done', -30, 'Completed');
    await trip('cancelled', -20, 'Cancelled');
    await trip('running', -3, 'InTransit');
    await trip('next', 10, 'Scheduled');
    await trip('later', 30, 'Scheduled');
  });
  after(async () => {
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.driver.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.vehicle.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('offers the trips just before, up to a billed one or another truck', async () => {
    assert.deepEqual(await refs('next'), ['running', 'done']);
    await prisma.trip.update({ where: { id: id.running }, data: { vehicleId: third } });
    assert.deepEqual(await refs('next'), []);
  });
  it('from the running trip: that one and this one change, the truck statuses follow', async () => {
    const out = await call(changeTruckFrom, id.next, { vehicle_id: newTruck, from_trip_id: id.running });
    assert.deepEqual([out.code, out.data?.changed], [200, 2]);
    assert.deepEqual([await truckOf('next'), await truckOf('running')], [newTruck, newTruck]);
    assert.deepEqual([await truckOf('done'), await truckOf('later'), await truckOf('billed')], [oldTruck, oldTruck, oldTruck]);
    assert.deepEqual([await statusOf(newTruck), await statusOf(oldTruck)], ['OnTrip', 'Available']);
    assert.equal(await prisma.tripAssignmentEvent.count({ where: { tripId: { in: [id.next, id.running] }, toId: newTruck } }), 2);
  });
  it('from a finished trip: it stays finished, only its truck changes', async () => {
    assert.equal((await call(changeTruckFrom, id.next, { vehicle_id: newTruck, from_trip_id: id.done })).data.changed, 3);
    const done = await prisma.trip.findUniqueOrThrow({ where: { id: id.done } });
    assert.deepEqual([done.vehicleId, done.status], [newTruck, 'Completed']);
  });
  it('refuses, changing nothing: a truck booked then, a billed trip', async () => {
    await trip('clash', -2, 'Scheduled', { driverId: other, vehicleId: newTruck });
    const clash = await call(changeTruckFrom, id.next, { vehicle_id: newTruck, from_trip_id: id.running });
    assert.deepEqual([clash.code, clash.error.code], [409, 'SCHEDULE_CLASH']);
    assert.equal((await call(changeTruckFrom, id.next, { vehicle_id: third, from_trip_id: id.billed })).code, 409);
    assert.deepEqual([await truckOf('next'), await truckOf('running')], [oldTruck, oldTruck]);
  });
});
