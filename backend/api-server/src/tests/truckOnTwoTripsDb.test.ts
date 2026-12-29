/**
 * One truck on two running trips, against a real database.
 * Run: npm run test:truck-two-trips-db (needs DATABASE_URL).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { loadLiveUnits } from '../services/fleetLiveMap';
import { loadTripOverview } from '../services/tripOverview';
import { findDriverVehicle } from '../services/driverVehicle';

test('VRA-3358 on TRP-0748 and TRP-0766', async (t) => {
  const now = new Date();
  const h = (n: number) => new Date(now.getTime() + n * 3_600_000);
  const tag = `T2T${now.getTime()}`;
  const customer = await prisma.customer.create({ data: { name: tag, contact_phone: '+966500000019' } });
  const vra = await prisma.vehicle.create({ data: { plate_number: `${tag}-VRA`, asset_type: 'Box', capacity_kg: 10000 } as any });
  const dsa = await prisma.vehicle.create({ data: { plate_number: `${tag}-DSA`, asset_type: 'Box', capacity_kg: 10000 } as any });
  const person = (name: string, truck: string, n: number) => prisma.driver.create({
    data: { first_name: name, last_name: 'T', phone_primary: `+9665${String(now.getTime()).slice(-7)}${n}`, license_number: `${tag}${n}`, license_expiry: h(9000), assignedVehicleId: truck } as any,
  });
  const iqbal = await person('Iqbal', dsa.id, 1);
  const malak = await person('Malak', vra.id, 2);
  const trip = (ref: string, driverId: string, data: any) => prisma.trip.create({ data: { ref_id: `${tag}-${ref}`, customerId: customer.id, driverId, vehicleId: vra.id, ...data } });
  const first = await trip('A', iqbal.id, { status: 'InTransit', planned_start: h(-30), actual_start: h(-30) });
  const second = await trip('B', malak.id, { status: 'Scheduled', planned_start: h(1) });
  t.after(async () => {
    await prisma.trip.deleteMany({ where: { customerId: customer.id } });
    await prisma.driver.deleteMany({ where: { id: { in: [iqbal.id, malak.id] } } });
    await prisma.vehicle.deleteMany({ where: { id: { in: [vra.id, dsa.id] } } });
    await prisma.customer.delete({ where: { id: customer.id } });
    await prisma.$disconnect();
  });

  await t.test('an hour before: the truck is not back yet; days before: nothing to say', async () => {
    const o = await loadTripOverview(prisma as any, second.id, now);
    assert.equal(o?.truck_elsewhere?.trip_id, first.id);
    assert.equal((await loadTripOverview(prisma as any, first.id, now))?.truck_elsewhere, null);
    assert.equal((await loadTripOverview(prisma as any, second.id, h(-24)))?.truck_elsewhere, null);
  });
  await t.test('both running: each page and the map name the other', async () => {
    await prisma.trip.update({ where: { id: second.id }, data: { status: 'InTransit', actual_start: h(-1) } });
    assert.equal((await loadTripOverview(prisma as any, first.id, now))?.truck_elsewhere?.driver, 'Malak T');
    assert.equal((await loadTripOverview(prisma as any, second.id, now))?.truck_elsewhere?.driver, 'Iqbal T');
    const units = await loadLiveUnits(prisma as any);
    assert.deepEqual(units.find((u) => u.key === `v:${vra.id}`)?.also_on.map((x) => x.trip_id), [second.id]);
    assert.equal(units.find((u) => u.key === `v:${dsa.id}`)?.driver_away?.trip_id, first.id);
  });
  await t.test('putting the other truck on the second trip clears it', async () => {
    await prisma.trip.update({ where: { id: second.id }, data: { vehicleId: dsa.id } });
    assert.equal((await loadTripOverview(prisma as any, first.id, now))?.truck_elsewhere, null);
    const units = await loadLiveUnits(prisma as any);
    assert.deepEqual(units.find((u) => u.key === `v:${vra.id}`)?.also_on, []);
    assert.equal(units.find((u) => u.key === `v:${dsa.id}`)?.driver?.name, 'Malak T');
    assert.equal((await findDriverVehicle(malak.id))?.plate_number, dsa.plate_number);
  });
});
