/** Invoice styles against a real database: saving, editing, the month already billed, the PDF. */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { fetchTripRows } from '../services/reports/xlsxTemplate/tripReportData';
import { createDraftInvoice, getInvoiceById, previewInvoiceLayout, updateDraftInvoice } from '../controllers/invoiceController';
import ExcelJS from 'exceljs';
import { generateStandardExport } from '../controllers/reportTemplateController';
import { loadPrintedRows } from '../services/invoiceRows';

async function call(handler: (req: any, res: any) => Promise<unknown>, req: Record<string, unknown>) {
  const out: { status: number; body: any } = { status: 200, body: null };
  const res: any = { status: (s: number) => { out.status = s; return res; }, json: (b: any) => { out.body = b; return res; } };
  await handler({ params: {}, query: {}, body: {}, user: { id: null }, ...req }, res);
  assert.ok(out.status < 300, JSON.stringify(out.body));
  return out.body.data;
}

test('invoice styles', async (t) => {
  const ts = Date.now();
  let customerId = ''; let ids: string[] = []; let key = '';
  t.before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `Rows ${ts}`, contact_phone: '+966500000013' } })).id;
    const [a, b] = await Promise.all(['Riyadh', 'Hofuf'].map((name) => prisma.location.create({ data: { customerId, name: `${name} ${ts}`, slug: `${name}-${ts}`.toLowerCase(), code: `${name.slice(0, 3).toUpperCase()}${ts}` } })));
    const q = await prisma.quotation.create({
      data: { name: 'Riyadh → Hofuf', customerId, rate: 21950, pricing_basis: 'PER_TRIP', operation_type: 'MONTHLY', line_type: 'ROUND_TRIP', vehicle_class: '10 TON',
        stops: { create: [{ sequence: 1, stop_type: 'Pickup', locationId: a.id }, { sequence: 2, stop_type: 'Dropoff', locationId: b.id }] } },
    });
    key = `${q.id}|2026-10`;
    for (let i = 1; i <= 6; i++) {
      ids.push((await prisma.trip.create({ data: { customerId, quotationId: q.id, ref_id: `TRP-R${i}-${ts}`, status: 'Completed', billing_amount: 731.67, operation_type: 'Monthly', vehicle_type: '10 TON', planned_start: new Date(`2026-10-0${i}T08:00:00Z`),
        stops: { create: [{ stop_sequence: 1, stop_type: 'Pickup', location_name: 'Riyadh load 1' }, { stop_sequence: 2, stop_type: 'Dropoff', location_name: 'Riyadh offload 1' }] } } })).id);
    }
  });
  t.after(() => prisma.$disconnect());
  const body = (tripIds: string[], more = {}) => ({ customerId, invoice_date: '2026-11-01', tax_rate: 15, tripIds, ...more });

  let first = '';
  await t.test('nothing chosen: price per trip × trips, in the quotation’s words', async () => {
    const inv = await call(createDraftInvoice, { body: body(ids.slice(0, 4)) });
    first = inv.id;
    assert.equal(inv.line_style, 'TRIPS');
    const { rows, period } = await loadPrintedRows(first);
    assert.deepEqual(rows.map((r) => [r.quantity, r.rate, r.amount]), [[4, 731.67, 2926.68]]);
    assert.equal(rows[0].description, `10 TON RIYADH ${ts} TO HOFUF ${ts} (MONTHLY)`);
    assert.deepEqual(period, { from: '2026-10-01', to: '2026-10-04' });
  });
  await t.test('changed to monthly: the full price, remembered for the customer', async () => {
    const inv = await call(updateDraftInvoice, { params: { id: first }, body: { tripIds: ids.slice(0, 4), line_style: 'MONTHLY' } });
    assert.deepEqual([Number(inv.subtotal), Number(inv.tax_amount), Number(inv.total_amount)], [21950, 3292.5, 25242.5]);
    assert.equal(inv.lines.length, 4);
    assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).invoice_style, 'MONTHLY');
  });
  await t.test('a new VAT rate keeps the row', async () => {
    const inv = await call(updateDraftInvoice, { params: { id: first }, body: { tax_rate: 5 } });
    assert.deepEqual([Number(inv.subtotal), Number(inv.tax_amount)], [21950, 1097.5]);
    assert.equal((await loadPrintedRows(first)).rows.length, 1);
  });
  await t.test('a typed price is kept when the draft is saved again', async () => {
    await call(updateDraftInvoice, { params: { id: first }, body: { tripIds: ids.slice(0, 4), line_options: { [key]: { price: 20000 } } } });
    const inv = await call(updateDraftInvoice, { params: { id: first }, body: { tripIds: ids.slice(0, 4) } });
    assert.equal(Number(inv.subtotal), 20000);
  });
  await t.test('the rest of the month on a second invoice bills what is left', async () => {
    const p = await call(previewInvoiceLayout, { body: { customerId, tripIds: ids.slice(4), tax_rate: 15 } });
    assert.equal(p.style, 'MONTHLY');
    assert.equal(p.groups[0].billed, 20000);
    assert.equal(p.totals.subtotal, 1950);
    const inv = await call(createDraftInvoice, { body: body(ids.slice(4), { line_style: 'MONTHLY' }) });
    assert.equal(Number(inv.subtotal), 1950);
    // An older app doesn't ask for the monthly price: it saves what it showed
    const old = await call(updateDraftInvoice, { params: { id: inv.id }, body: { tripIds: ids.slice(4), line_style: 'TRIPS' } });
    assert.equal(Number(old.subtotal), 1463.34);
    const seen = await call(getInvoiceById, { params: { id: inv.id } });
    assert.deepEqual(seen.rows.map((r: any) => [r.quantity, r.rate, r.trips.length]), [[2, 731.67, 2]]);
    const sheet = await fetchTripRows({ tripIds: ids.slice(0, 1), billed: new Map([[ids[0], { freight: 5000, charges: 0, vat: 750 }]]) });
    assert.deepEqual([sheet[0].origin, sheet[0].total_amount, sheet[0].vat_amount, sheet[0].total_with_vat], [`Riyadh ${ts}`, 5000, 750, 5750]);
  });
  const excel = async (invoiceId: string) => {
    const file = await new Promise<Buffer>((ok, no) => {
      const res: any = { setHeader: () => res, status: () => res, json: (j: any) => no(new Error(JSON.stringify(j))), send: ok };
      generateStandardExport({ params: { source: 'trips' }, body: { customerId, invoiceId }, query: {} } as any, res);
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file as any);
    const ws = wb.worksheets[0];
    const heads = (ws.getRow(5).values as string[]);
    const total = ws.getRow(ws.rowCount);
    return ['Total amount', 'VAT', 'Total with VAT'].map((h) => Math.round(Number(total.getCell(heads.indexOf(h)).value) * 100) / 100);
  };
  await t.test('the Excel of a draft and of an approved invoice adds up to it, VAT included', async () => {
    const check = async () => {
      const i = await prisma.invoice.findUniqueOrThrow({ where: { id: first } });
      assert.ok(Number(i.tax_amount) > 0);
      assert.deepEqual(await excel(first), [Number(i.subtotal), Number(i.tax_amount), Number(i.total_amount)]);
    };
    await check();
    await prisma.invoice.update({ where: { id: first }, data: { status: 'Issued' } });
    await check();
    await prisma.invoice.update({ where: { id: first }, data: { status: 'Draft' } });
  });
});
