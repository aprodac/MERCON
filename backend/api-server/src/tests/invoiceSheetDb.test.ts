/**
 * Filling an invoice from the customer's confirmed Excel sheet, against a real database: the match
 * changes nothing, prices go on the trips all together or not at all, and a trip that is on
 * another invoice is never touched.
 * Run locally: npm run test:invoice-sheet-db (needs DATABASE_URL; leaves its rows behind with a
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
import { getUnbilledTrips } from '../controllers/invoiceController';
import { applySheetPrices, matchInvoiceSheet } from '../controllers/invoiceSheetController';

async function call(handler: any, body: any): Promise<{ status: number; body: any }> {
  let status = 200;
  let out: any;
  const res: any = { json: (b: any) => { out = b; return res; }, status: (s: number) => { status = s; return res; } };
  await handler({ body, query: {}, params: {}, headers: {} } as any, res);
  return { status, body: out };
}

test('a confirmed sheet', async (t) => {
  const ts = Date.now();
  const start = new Date('2026-06-10T09:00:00Z');
  const ref = (n: number) => `TRP-S${n}-${ts}`;
  const id: string[] = [];
  let customerId = '';
  let draftId = '';
  const price = async (n: number) => Number((await prisma.trip.findUniqueOrThrow({ where: { id: id[n] } })).billing_amount);

  t.before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `Sheet Customer ${ts}`, contact_phone: '+966500000012' } })).id;
    for (const n of [0, 1, 2, 3]) {
      id.push((await prisma.trip.create({ data: { ref_id: ref(n), customerId, status: n === 3 ? 'InTransit' : 'Completed', billing_amount: 1000, planned_start: start } })).id);
    }
    draftId = (await prisma.invoice.create({
      data: { ref_id: `INV-S-${ts}`, customerId, invoice_date: start, status: 'Draft', lines: { create: [{ tripId: id[2], description: 'Freight', quantity: 1, rate: 1000, amount: 1000, tax_rate: 15, tax_amount: 150 }] } },
    })).id;
  });

  const rows = () => [0, 1, 2, 3].map((n) => ({ row: n + 2, ref: ref(n), amount: n === 1 ? 900 : 1000 }));

  await t.test('finds the customer and each trip, and says what is wrong with the rest', async () => {
    const res = await call(matchInvoiceSheet, { rows: rows() });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.customerId, customerId);
    assert.deepEqual(res.body.data.rows.map((r: any) => r.status), ['ready', 'price', 'on_draft', 'not_completed']);
    assert.equal(await price(1), 1000);
  });

  await t.test('the draft being edited keeps its own trips', async () => {
    const res = await call(matchInvoiceSheet, { invoiceId: draftId, customerId, rows: rows() });
    assert.equal(res.body.data.rows[2].status, 'ready');
  });

  await t.test('one trip that cannot change: no price changes', async () => {
    const res = await call(applySheetPrices, { prices: [{ tripId: id[1], amount: 900 }, { tripId: id[2], amount: 900 }] });
    assert.equal(res.status, 409);
    assert.deepEqual([await price(1), await price(2)], [1000, 1000]);
  });

  await t.test('the confirmed price goes on the trip', async () => {
    const res = await call(applySheetPrices, { prices: [{ tripId: id[1], amount: 900 }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.changed, 1);
    assert.equal(await price(1), 900);
  });
  await t.test('the ready-to-bill list splits trips by loading month in Riyadh, and monthly or extra', async () => {
    const c = await prisma.customer.create({ data: { name: `Month Customer ${ts}`, contact_phone: '+966500000013' } });
    const add = (n: number, at: string, type: string, amount: number) =>
      prisma.trip.create({ data: { ref_id: `TRP-M${n}-${ts}`, customerId: c.id, status: 'Completed', operation_type: type, billing_amount: amount, actual_start: new Date(at) } });
    await add(1, '2026-05-31T20:00:00Z', 'Monthly', 100);
    await add(2, '2026-05-31T22:00:00Z', 'MONTHLY', 200); // 1 June in Riyadh
    await add(3, '2026-06-02T09:00:00Z', 'Extra', 300);
    await add(4, '2026-06-03T09:00:00Z', 'EXTRA', 0);
    const res = await call(getUnbilledTrips, {});
    const row = res.body.data.customers.find((x: any) => x.customer_id === c.id);
    const got = row.groups.map((g: any) => [g.month, g.kind, g.trip_ids.length, g.amount, g.missing_amount]).sort();
    assert.deepEqual(got, [['2026-05', 'Monthly', 1, 100, 0], ['2026-06', 'Extra', 1, 300, 1], ['2026-06', 'Monthly', 1, 200, 0]]);
    assert.equal(row.trip_ids.length, 3);
  });

  t.after(() => prisma.$disconnect());
});
