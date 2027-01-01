/**
 * Needs a database (DATABASE_URL). TestFlight 29 Dec (SRA-6706): the truck moves to the next driver
 * when its trip ends. TestFlight 23 Dec (TRP-0639): Change truck → Other, a truck rented from a partner.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { applyAssignment, previewAssignment, stopHandover } from '../controllers/truckAssignmentController';
import { rentTruck } from '../controllers/tripCorrectionsController';
import { dispatchTrip } from '../controllers/tripController';
import { applyDueHandovers, plannedHandover } from '../services/truckHandover';
import { calculateBackendTripFinancials, rentedTruckCost } from '../utils/tripFinancials';

const tag = `TH${Date.now().toString().slice(-6)}`;
const call = async (fn: any, body: object, id = '') => {
  const out: any = { code: 200 };
  const res: any = { json: (p: any) => { Object.assign(out, p); return res; }, status: (c: number) => { out.code = c; return res; } };
  await fn({ params: { id }, body, query: {}, headers: {} } as any, res);
  return out;
};

describe('Truck handover and rented truck (db)', () => {
  let customerId = '', rana = '', umair = '', truck = '', other = '', trip = '', partner = '';
  const truckOf = async (d: string) => (await prisma.driver.findUniqueOrThrow({ where: { id: d } })).assignedVehicleId;
  const give = (over: object = {}) => call(applyAssignment, { driver_id: umair, vehicle_id: truck, ...over });

  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    partner = (await prisma.thirdPartyProvider.create({ data: { name: `${tag} Partner` } as any })).id;
    const v = async (p: string) => (await prisma.vehicle.create({ data: { ref_id: `${tag}-${p}`, plate_number: `${tag}-${p}`, asset_type: 'Flatbed', capacity_kg: 5000 } as any })).id;
    [truck, other] = [await v('A'), await v('B')];
    const d = async (n: string) => (await prisma.driver.create({ data: { ref_id: `${tag}-${n}`, first_name: n, last_name: tag, phone_primary: `05${tag}${n}`, license_number: `${tag}${n}`, license_expiry: new Date('2030-01-01') } as any })).id;
    [rana, umair] = [await d('rana'), await d('umair')];
  });
  beforeEach(async () => {
    await prisma.truckHandover.deleteMany({ where: { vehicleId: { in: [truck, other] } } });
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.driver.updateMany({ where: { id: { in: [rana, umair] } }, data: { assignedVehicleId: null } });
    await prisma.driver.update({ where: { id: rana }, data: { assignedVehicleId: truck } });
    await prisma.vehicle.update({ where: { id: truck }, data: { status: 'OnTrip' } });
    await prisma.vehicle.update({ where: { id: other }, data: { status: 'Available' } });
    trip = (await prisma.trip.create({ data: { ref_id: `${tag}-T`, customerId, driverId: rana, vehicleId: truck, status: 'InTransit', planned_start: new Date(), driver_payout: 200 } as any })).id;
  });
  after(async () => {
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.driver.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.vehicle.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.thirdPartyProvider.deleteMany({ where: { id: partner } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('offers the trip the truck is on, and hands over only when it ends', async () => {
    const p = await call(previewAssignment, { driver_id: umair, vehicle_id: truck });
    assert.equal(p.data.after_trip.id, trip);
    assert.equal((await give({ after_trip_id: trip })).code, 200);
    assert.equal(await truckOf(rana), truck);
    assert.equal((await plannedHandover(truck))?.driver.id, umair);
    await applyDueHandovers();
    assert.equal(await truckOf(rana), truck, 'still running');
    await prisma.trip.update({ where: { id: trip }, data: { status: 'Completed' } });
    await applyDueHandovers();
    assert.equal(await truckOf(umair), truck);
    assert.equal(await truckOf(rana), null);
    assert.equal(await plannedHandover(truck), null);
  });
  it('a trip already over hands over at once', async () => {
    await prisma.trip.update({ where: { id: trip }, data: { status: 'Completed' } });
    await give({ after_trip_id: trip });
    assert.equal(await truckOf(umair), truck);
  });
  it('can be stopped, and an assignment made now replaces it', async () => {
    await give({ after_trip_id: trip });
    const h = await plannedHandover(truck);
    assert.equal((await call(stopHandover, {}, h!.id)).code, 200);
    assert.equal((await call(stopHandover, {}, h!.id)).code, 404);
    await give({ after_trip_id: trip });
    await call(applyAssignment, { driver_id: umair, vehicle_id: other });
    await prisma.trip.update({ where: { id: trip }, data: { status: 'Completed' } });
    await applyDueHandovers();
    assert.equal(await truckOf(rana), truck);
    assert.equal(await truckOf(umair), other);
  });
  it('refuses a trip that runs with another truck', async () => {
    assert.equal((await give({ vehicle_id: other, after_trip_id: trip })).code, 409);
  });

  const row = () => prisma.trip.findUniqueOrThrow({ where: { id: trip }, include: { subcontract: true } });
  it('rents a truck: our driver stays, our truck is free, the rent counts as a cost', async () => {
    assert.equal((await call(rentTruck, { provider_id: partner, plate: 'xyz 99', cost: 350 }, trip)).code, 200);
    const t = await row();
    assert.deepEqual([t.driverId, t.vehicleId, t.is_third_party, t.status, t.subcontract?.vehiclePlate], [rana, null, false, 'InTransit', 'XYZ 99']);
    assert.equal((await prisma.vehicle.findUniqueOrThrow({ where: { id: truck } })).status, 'Available');
    assert.equal(rentedTruckCost(t), 350);
    assert.equal(calculateBackendTripFinancials(t as any).totalDriverPayout, 200, 'driver pay is unchanged');
  });
  it('one of our trucks ends the rent', async () => {
    await call(rentTruck, { provider_id: partner, plate: 'XYZ 99', cost: 350 }, trip);
    assert.equal((await call(dispatchTrip, { vehicle_id: other }, trip)).code, 200);
    const t = await row();
    assert.deepEqual([t.vehicleId, t.subcontract], [other, null]);
  });
  it('refuses our own plate, an invoiced trip and a partner trip', async () => {
    assert.equal((await call(rentTruck, { plate: `${tag}-B` }, trip)).error.code, 'OWN_TRUCK');
    await prisma.trip.update({ where: { id: trip }, data: { is_third_party: true } });
    assert.equal((await call(rentTruck, { plate: 'XYZ 99' }, trip)).error.code, 'THIRD_PARTY_TRIP');
    await prisma.trip.update({ where: { id: trip }, data: { is_third_party: false, status: 'Invoiced' } });
    assert.equal((await call(rentTruck, { plate: 'XYZ 99' }, trip)).error.code, 'TRIP_CLOSED');
  });
});
