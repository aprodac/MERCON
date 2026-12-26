/**
 * Needs a database (DATABASE_URL). Customer video, 26 Dec: Drivers shows two Zubairs, each on a
 * truck; typing "Zubair" on Trucks found one. The other is on his truck by its trip only.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { getVehicles } from '../controllers/vehicleController';
import { getDrivers } from '../controllers/driverController';

const tag = `TS${Date.now().toString().slice(-6)}`;
const call = async (fn: any, query: object) => {
  let out: any;
  const res: any = { json: (p: any) => { out = p; return res; }, status: () => res };
  await fn({ query: { per_page: '50', ...query } } as any, res);
  assert.equal(out.success, true);
  return out;
};
const plates = async (search: string, more: object = {}) => (await call(getVehicles, { search, ...more })).data.map((v: any) => v.plate_number).sort();

describe('Truck search by driver (db)', () => {
  let customerId = '';
  const driver = (n: string, truck?: string) => prisma.driver.create({
    data: { ref_id: `${tag}-${n}`, first_name: `Zub${tag}`, last_name: n, phone_primary: `05${tag}${n}`, license_number: `${tag}${n}`, license_expiry: new Date('2030-01-01'), ...(truck ? { assignedVehicleId: truck } : {}) } as any,
  });
  const truck = (p: string) => prisma.vehicle.create({ data: { ref_id: `${tag}-${p}`, plate_number: `${tag}-${p}`, asset_type: 'Flatbed', capacity_kg: 5000 } as any });
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    const [a, b, c] = [await truck('3071'), await truck('5049'), await truck('9999')];
    await driver('khan', a.id);
    const akhtar = await driver('akhtar');
    const trip = (name: string, vehicleId: string, status: any) => prisma.trip.create({ data: { ref_id: `${tag}-${name}`, customerId, vehicleId, driverId: akhtar.id, status, planned_start: new Date() } });
    await trip('now', b.id, 'InTransit');
    await trip('done', c.id, 'Completed');
  });
  after(async () => {
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.driver.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.vehicle.deleteMany({ where: { ref_id: { startsWith: tag } } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('finds the truck assigned to one and the truck the other is on a trip with', async () => {
    assert.deepEqual(await plates(`zub${tag}`), [`${tag}-3071`, `${tag}-5049`]);
    assert.deepEqual(await plates(`zub${tag}`, { mode: 'lookup' }), [`${tag}-3071`, `${tag}-5049`]);
    assert.equal((await call(getVehicles, { search: `zub${tag}` })).meta.total, 2);
  });
  it('a finished trip does not count; first and last name together still narrow it', async () => {
    assert.deepEqual(await plates(`zub${tag} akhtar`), [`${tag}-5049`]);
  });
  it('typing the plate on Drivers finds the driver on that trip', async () => {
    const out = await call(getDrivers, { search: `${tag}-5049` });
    assert.deepEqual(out.data.map((d: any) => d.last_name), ['akhtar']);
  });
});
