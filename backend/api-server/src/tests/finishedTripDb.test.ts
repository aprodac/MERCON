/** Needs a database (DATABASE_URL). TestFlight 31 Dec: a truck on a finished trip, and a quotation's new price on trips already made. */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { dispatchTrip } from '../controllers/tripController';
import { rentTruck } from '../controllers/tripCorrectionsController';
import { getTruckChangeTrips } from '../controllers/tripTruckChangeController';
import { applyToTrips, getOtherPriceTrips } from '../controllers/quotationRepriceController';

const tag = `FT${Date.now().toString().slice(-6)}`;
const call = async (fn: any, id: string, body: object = {}) => {
  const out: any = { code: 200 };
  const res: any = { json: (p: any) => { Object.assign(out, p); return res; }, status: (c: number) => { out.code = c; return res; } };
  await fn({ params: { id }, body } as any, res);
  return out;
};
let customerId = '', driverId = '', truck = '', busy = '', quotationId = '';
const trip = async (name: string, over: object = {}) => (await prisma.trip.create({
  data: { ref_id: `${tag}-${name}`, customerId, driverId, status: 'Completed', planned_start: new Date('2026-12-30T10:00:00Z'), planned_end: new Date('2026-12-30T20:00:00Z'), ...over } as any,
})).id;
const invoiceWith = (tripId: string) => prisma.invoice.create({
  data: { ref_id: `${tag}-INV`, customerId, status: 'Draft', invoice_date: new Date(), lines: { create: [{ tripId, description: 'x', quantity: 1, rate: 1, amount: 1 }] } } as any,
});

describe('finished trips (db)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    driverId = (await prisma.driver.create({ data: { ref_id: `${tag}-d`, first_name: 'A', last_name: tag, phone_primary: `05${tag}`, license_number: tag, license_expiry: new Date('2030-01-01') } as any })).id;
    const v = async (p: string, status: any) => (await prisma.vehicle.create({ data: { ref_id: `${tag}-${p}`, plate_number: `${tag}-${p}`, asset_type: 'Flatbed', capacity_kg: 5000, status } as any })).id;
    [truck, busy] = [await v('free', 'Available'), await v('busy', 'OnTrip')];
    quotationId = (await prisma.quotation.create({
      data: { name: `${tag} lane`, customerId, rate: 24450, driver_payout: 190, operation_type: 'MONTHLY', pricing_basis: 'PER_MONTH', trips_per_truck_month: 15, priceHistory: { create: [{ old_driver_payout: 150, new_driver_payout: 190 }] } } as any,
    })).id;
  });
  const clear = async () => {
    await prisma.invoice.deleteMany({ where: { customerId } });
    await prisma.trip.deleteMany({ where: { customerId } });
  };
  beforeEach(clear);
  after(async () => {
    await clear();
    await prisma.quotation.deleteMany({ where: { customerId } });
    await prisma.driver.deleteMany({ where: { id: driverId } });
    await prisma.vehicle.deleteMany({ where: { id: { in: [truck, busy] } } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('adds the truck to a finished trip, also one that is out now; no status moves', async () => {
    const id = await trip('a');
    for (const v of [truck, busy]) {
      assert.equal((await call(dispatchTrip, id, { vehicle_id: v })).code, 200);
      const t = await prisma.trip.findUniqueOrThrow({ where: { id } });
      assert.deepEqual([t.vehicleId, t.status], [v, 'Completed']);
    }
    const status = async (v: string) => (await prisma.vehicle.findUniqueOrThrow({ where: { id: v } })).status;
    assert.deepEqual([await status(truck), await status(busy)], ['Available', 'OnTrip']);
    assert.equal(await prisma.tripAssignmentEvent.count({ where: { tripId: id } }), 2);
    assert.deepEqual((await call(getTruckChangeTrips, id)).data.earlier, []);
  });
  it('a rented truck too', async () => {
    const id = await trip('b');
    assert.equal((await call(rentTruck, id, { plate: `${tag}R`, cost: 100 })).code, 200);
    assert.equal((await prisma.tripSubcontract.findUniqueOrThrow({ where: { tripId: id } })).vehiclePlate, `${tag}R`);
  });
  it('still refuses: the driver, a cancelled or invoiced trip, one on an invoice, an unknown truck', async () => {
    const id = await trip('c');
    assert.equal((await call(dispatchTrip, id, { driver_id: driverId, vehicle_id: truck })).error.code, 'TRIP_CLOSED');
    assert.equal((await call(dispatchTrip, id, { vehicle_id: '00000000-0000-4000-8000-000000000000' })).code, 404);
    for (const status of ['Cancelled', 'Invoiced']) assert.equal((await call(dispatchTrip, await trip(status, { status }), { vehicle_id: truck })).error.code, 'TRIP_CLOSED');
    await invoiceWith(id);
    assert.equal((await call(dispatchTrip, id, { vehicle_id: truck })).error.code, 'TRIP_ON_INVOICE');
    assert.equal((await call(rentTruck, id, { plate: `${tag}R` })).error.code, 'TRIP_ON_INVOICE');
    assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id } })).vehicleId, null);
  });

  it('a new price reaches only the chosen trips, never an invoiced one', async () => {
    const old = { quotationId, billing_amount: 1500, driver_payout: 150 };
    const [one, two, billed] = [await trip('1', old), await trip('2', old), await trip('3', old)];
    await trip('4', { ...old, billing_amount: 1630, driver_payout: 190 });
    await invoiceWith(billed);
    const list = (await call(getOtherPriceTrips, quotationId)).data;
    assert.deepEqual([list.price, list.trips.map((t: any) => t.id).sort(), list.billed], [1630, [one, two].sort(), 1]);
    assert.deepEqual((await call(applyToTrips, quotationId, { trip_ids: [one, billed] })).data, { changed: 1, skipped: 1 });
    const money = async (id: string) => { const t = await prisma.trip.findUniqueOrThrow({ where: { id } }); return [Number(t.billing_amount), Number(t.driver_payout)]; };
    assert.deepEqual([await money(one), await money(two), await money(billed)], [[1630, 190], [1500, 150], [1500, 150]]);
    assert.equal(Number((await prisma.tripFinancials.findUniqueOrThrow({ where: { tripId: one } })).applied_rate), 24450);
  });
  it('unknown quotation: 404', async () => assert.equal((await call(getOtherPriceTrips, '00000000-0000-4000-8000-000000000000')).code, 404));
});
