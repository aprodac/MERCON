/**
 * Needs a database (DATABASE_URL). TestFlight 25 Dec: a delivered trip's place corrected, a monthly
 * trip repriced for its new route or made an Extra, and a trip left with no driver.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { correctStopPlace, setTripBilling, unassignDriver } from '../controllers/tripCorrectionsController';
import { calculateBackendTripFinancials } from '../utils/tripFinancials';

const tag = `tc${Date.now()}`;
let customerId = '', otherId = '', officeId = '', driverId = '', makkah = '', duwadimi = '', qOld = '', qNew = '', qExtra = '', qOther = '';
let n = 0;
const mk = async (over: Record<string, unknown> = {}) => prisma.trip.create({
  data: {
    customerId, ref_id: `${tag}-${++n}`, status: 'Completed', operation_type: 'MONTHLY', rate_category: 'SINGLE_TRIP', quotationId: qOld, billing_amount: 1550,
    planned_start: new Date('2026-12-24T19:00:00Z'), set_day: new Date('2026-12-24'),
    stops: { create: [
      { stop_sequence: 1, stop_type: 'Pickup', location_name: 'Riyadh', actual_arrival: new Date('2026-12-24T21:07:00Z') },
      { stop_sequence: 2, stop_type: 'Dropoff', location_name: 'Makkah', locationId: makkah, location_lat: 21.4, location_lng: 39.8, actual_arrival: new Date('2026-12-25T01:31:00Z') },
    ] },
    ...over,
  } as never,
  include: { stops: { orderBy: { stop_sequence: 'asc' } } },
});
const call = async (fn: any, params: Record<string, string>, body: unknown = {}) => {
  let code = 200, out: any;
  const res: any = { status: (c: number) => { code = c; return res; }, json: (b: unknown) => { out = b; return res; } };
  await fn({ params, body, query: {}, headers: {}, user: { id: officeId, role: 'Operator' } }, res);
  return { code, err: out?.error?.code, data: out?.data };
};
const quote = async (cid: string, name: string, rate: number, type: string, basis: string) =>
  (await prisma.quotation.create({ data: { customerId: cid, name: `${tag} ${name}`, rate, operation_type: type, pricing_basis: basis, line_type: 'SINGLE_TRIP', vehicle_class: '5 TON' } as never })).id;

describe('trip corrections (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    otherId = (await prisma.customer.create({ data: { name: `${tag} Other`, contact_phone: '0500000001' } })).id;
    officeId = (await prisma.user.create({ data: { username: `${tag}-o`, name: 'Office', role: 'Operator' } })).id;
    driverId = (await prisma.driver.create({ data: { ref_id: tag, first_name: 'A', last_name: 'B', phone_primary: tag, license_number: tag, license_expiry: new Date('2030-01-01'), status: 'Available' } as never })).id;
    makkah = (await prisma.location.create({ data: { customerId, name: 'Makkah', slug: `${tag}m`, code: `${tag}M`, lat: 21.4, lng: 39.8 } as never })).id;
    duwadimi = (await prisma.location.create({ data: { customerId, name: 'Ad Duwadimi', slug: `${tag}d`, code: `${tag}D`, lat: 24.5, lng: 44.4 } as never })).id;
    qOld = await quote(customerId, 'old', 46500, 'MONTHLY', 'PER_MONTH');
    qNew = await quote(customerId, 'new', 21000, 'MONTHLY', 'PER_MONTH');
    qExtra = await quote(customerId, 'extra', 900, 'EXTRA', 'PER_TRIP');
    qOther = await quote(otherId, 'theirs', 1, 'EXTRA', 'PER_TRIP');
  });
  after(() => prisma.$disconnect());

  it("a delivered trip's place is corrected; its times stay", async () => {
    const t = await mk();
    const r = await call(correctStopPlace, { id: t.id, stopId: t.stops[1].id }, { location_id: duwadimi, location_name: 'Ad Duwadimi' });
    assert.equal(r.code, 200, JSON.stringify(r));
    const s = await prisma.tripStop.findUniqueOrThrow({ where: { id: t.stops[1].id } });
    assert.deepEqual([s.location_name, s.locationId, s.location_lat, s.actual_arrival?.toISOString(), s.deletedAt], ['Ad Duwadimi', duwadimi, 24.5, '2026-12-25T01:31:00.000Z', null]);
  });

  it('invoiced, cancelled and billed trips stay locked', async () => {
    for (const status of ['Invoiced', 'Cancelled']) {
      const t = await mk({ status });
      assert.equal((await call(correctStopPlace, { id: t.id, stopId: t.stops[1].id }, { location_name: 'X' })).err, 'TRIP_CLOSED');
      assert.equal((await call(setTripBilling, { id: t.id }, { billing_type: 'EXTRA', quotation_id: qExtra })).err, 'TRIP_CLOSED');
    }
    const t = await mk();
    const inv = await prisma.invoice.create({ data: { ref_id: tag, customerId, status: 'Draft', invoice_date: new Date(), lines: { create: [{ tripId: t.id, description: 'x', rate: 1, amount: 1 }] } } as never });
    assert.equal((await call(setTripBilling, { id: t.id }, { billing_type: 'EXTRA', quotation_id: qExtra })).err, 'TRIP_ON_INVOICE');
    await prisma.invoice.update({ where: { id: inv.id }, data: { status: 'Void' } });
    assert.equal((await call(setTripBilling, { id: t.id }, { billing_type: 'EXTRA', quotation_id: qExtra })).code, 200);
  });

  const billed = async (id: string) => {
    const t = await prisma.trip.findUniqueOrThrow({ where: { id }, include: { quotation: true, financials: true, charges: true } });
    return { t, total: calculateBackendTripFinancials(t as never).totalCustomerBilling };
  };
  it('a monthly trip takes the new route’s quotation, and is billed by it', async () => {
    const { id } = await mk();
    assert.equal((await billed(id)).total, 1550);
    assert.equal((await call(setTripBilling, { id }, { billing_type: 'MONTHLY', quotation_id: qNew })).code, 200);
    const { t, total } = await billed(id);
    assert.deepEqual([total, Number(t.billing_amount), t.quotationId, t.set_day != null, t.financials?.quotationId], [700, 700, qNew, true, qNew]);
  });
  it('a monthly price typed by hand is what gets billed', async () => {
    const { id } = await mk();
    await call(setTripBilling, { id }, { billing_type: 'MONTHLY', quotation_id: qNew, billing_amount: 800 });
    const { t, total } = await billed(id);
    assert.deepEqual([total, t.quotationId, t.operation_type], [800, null, 'MONTHLY']);
  });
  it('Monthly made Extra: per-trip price, out of the set', async () => {
    const { id } = await mk();
    await call(setTripBilling, { id }, { billing_type: 'EXTRA', quotation_id: qExtra });
    const { t, total } = await billed(id);
    assert.deepEqual([total, t.operation_type, t.set_day, t.financials?.quotation_pricing_basis], [900, 'EXTRA', null, 'PER_TRIP']);
  });
  it('refuses a wrong quotation, and no price at all', async () => {
    const { id } = await mk();
    assert.equal((await call(setTripBilling, { id }, { billing_type: 'EXTRA', quotation_id: qNew })).err, 'QUOTATION_TYPE_MISMATCH');
    assert.equal((await call(setTripBilling, { id }, { billing_type: 'EXTRA', quotation_id: qOther })).err, 'QUOTATION_NOT_FOUND');
    assert.equal((await call(setTripBilling, { id }, { billing_type: 'EXTRA', quotation_id: null })).err, 'PRICE_REQUIRED');
  });

  it('no driver: before the start only, and the driver is free again', async () => {
    const at = { create: [{ stop_sequence: 1, stop_type: 'Pickup', location_name: 'Riyadh' }] };
    await prisma.driver.update({ where: { id: driverId }, data: { status: 'OnTrip' } });
    const t = await mk({ status: 'Delayed', driverId, stops: at });
    assert.equal((await call(unassignDriver, { id: t.id })).code, 200);
    assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).driverId, null);
    assert.equal((await prisma.driver.findUniqueOrThrow({ where: { id: driverId } })).status, 'Available');
    const running = await mk({ status: 'InTransit', driverId });
    assert.equal((await call(unassignDriver, { id: running.id })).err, 'TRIP_STARTED');
    assert.equal((await call(unassignDriver, { id: (await mk({ driverId })).id })).err, 'TRIP_CLOSED');
  });
});
