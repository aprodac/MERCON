/**
 * Trip extra charges on invoices, against a real database: each charge is billed as its own line
 * under the trip (linked to the TripCharge), at the trip's VAT rate; `tripOptions.exclude_charges`
 * leaves one off; editing the draft rebuilds the charge lines; the unbilled list counts charges.
 * Run locally: npm run test:invoice-charges-db (needs DATABASE_URL; leaves its rows behind with a
 * timestamped name, like the other *-db tests).
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { createDraftInvoice, getUnbilledTrips, updateDraftInvoice, chargeLineDescription, chargeLineQuantityRate } from '../controllers/invoiceController';
import { issueInvoice } from '../utils/invoiceEngine';

/** Calls a controller with a fake request and returns { status, body }. */
async function call(handler: (req: any, res: any) => Promise<unknown>, req: Record<string, unknown>) {
  const out: { status: number; body: any } = { status: 200, body: null };
  const res: any = {
    status: (s: number) => { out.status = s; return res; },
    json: (b: any) => { out.body = b; return res; },
  };
  await handler({ params: {}, query: {}, body: {}, user: { id: null }, ...req }, res);
  return out;
}

const n = (v: unknown) => Number(v);

test('pure helpers', () => {
  assert.equal(chargeLineDescription({ charge_type: 'Waiting / Labor', unit: 'per hour' }, 'TRP-0012'), 'Waiting / Labor (per hour) — TRP-0012');
  assert.equal(chargeLineDescription({ charge_type: ' ', unit: null }, 'TRP-0012'), 'Extra charge — TRP-0012');
  assert.deepEqual(chargeLineQuantityRate({ quantity: 3, rate: 50, amount: 150 }), { quantity: 3, rate: 50 });
  // Amount overridden at settlement: one unit at the amount
  assert.deepEqual(chargeLineQuantityRate({ quantity: 2, rate: 100, amount: 180 }), { quantity: 1, rate: 180 });
});

test('trip extra charges on invoices', async (t) => {
  const ts = Date.now();
  let customerId = '';
  let tripId = '';
  let waiting = '';
  let stop = '';

  t.before(async () => {
    const acc = (code: string, name: string, type: 'Asset' | 'Revenue' | 'Liability') =>
      prisma.account.create({ data: { account_code: `T-${code}-${ts}`, name, account_type: type, is_postable: true } });
    const [ar, rev, vat] = await Promise.all([acc('AR', 'AR (test)', 'Asset'), acc('REV', 'Revenue (test)', 'Revenue'), acc('VAT', 'VAT out (test)', 'Liability')]);
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
      update: { defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
    });
    const now = new Date();
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) {
      await prisma.accountingPeriod.create({
        data: { name: `Test ${ts}`, start_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)), status: 'Open' },
      });
    } else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });

    customerId = (await prisma.customer.create({ data: { name: `Charges Customer ${ts}`, contact_phone: '+966500000012' } })).id;
    const trip = await prisma.trip.create({ data: { customerId, ref_id: `TRP-CH-${ts}`, status: 'Completed', billing_amount: 1000 } });
    tripId = trip.id;
    waiting = (await prisma.tripCharge.create({ data: { tripId, charge_type: 'Waiting / Labor', unit: 'per hour', rate: 50, quantity: 3, amount: 150 } })).id;
    stop = (await prisma.tripCharge.create({ data: { tripId, charge_type: 'Additional Stop', unit: 'per stop', rate: 100, quantity: 2, amount: 180 } })).id;
  });

  await t.test('the unbilled list counts the trip with its charges', async () => {
    const r = await call(getUnbilledTrips, {});
    const row = r.body.data.customers.find((c: any) => c.customer_id === customerId);
    assert.equal(row.amount, 1330);
    assert.deepEqual(row.trip_ids, [tripId]);
  });

  let invoiceId = '';
  await t.test('every charge is billed by default, under the trip, at its VAT rate', async () => {
    const r = await call(createDraftInvoice, { body: { customerId, invoice_date: new Date().toISOString(), tax_rate: 15, tripIds: [tripId], tripOptions: { [tripId]: { tax_rate: 0 } } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    invoiceId = r.body.data.id;
    const lines = await prisma.invoiceLine.findMany({ where: { invoiceId }, orderBy: { amount: 'desc' } });
    assert.equal(lines.length, 3);
    assert.deepEqual(lines.map((l) => [l.tripId, l.tripChargeId, n(l.amount), n(l.tax_rate)]), [
      [tripId, null, 1000, 0],
      [tripId, stop, 180, 0],
      [tripId, waiting, 150, 0],
    ]);
    const w = lines.find((l) => l.tripChargeId === waiting)!;
    assert.equal(w.quantity, 3);
    assert.equal(n(w.rate), 50);
    assert.equal(w.description, `Waiting / Labor (per hour) — TRP-CH-${ts}`);
    assert.equal(n(r.body.data.total_amount), 1330);
  });

  await t.test('a charge left off is not billed; editing the draft rebuilds the charge lines', async () => {
    const r = await call(updateDraftInvoice, { params: { id: invoiceId }, body: { tax_rate: 15, tripIds: [tripId], tripOptions: { [tripId]: { exclude_charges: [stop] } }, lines: [] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lines = await prisma.invoiceLine.findMany({ where: { invoiceId } });
    assert.equal(lines.length, 2);
    assert.deepEqual(lines.map((l) => l.tripChargeId).sort(), [null, waiting].sort());
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    // 1000 + 150 at 15%
    assert.equal(n(inv.subtotal), 1150);
    assert.equal(n(inv.tax_amount), 172.5);
    assert.equal(n(inv.total_amount), 1322.5);
  });

  await t.test('a VAT change alone keeps the charge lines and their link', async () => {
    const r = await call(updateDraftInvoice, { params: { id: invoiceId }, body: { tax_rate: 0 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lines = await prisma.invoiceLine.findMany({ where: { invoiceId } });
    assert.deepEqual(lines.map((l) => l.tripChargeId).sort(), [null, waiting].sort());
    assert.equal(n((await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).total_amount), 1150);
  });

  await t.test('issuing posts the charges as revenue and bills the trip once', async () => {
    const issued = await issueInvoice(invoiceId, '');
    assert.equal(n(issued.total_amount), 1150);
    const trip = await prisma.trip.findUniqueOrThrow({ where: { id: tripId } });
    assert.equal(trip.status, 'Invoiced');
    assert.equal(trip.invoiceId, invoiceId);
  });
});
