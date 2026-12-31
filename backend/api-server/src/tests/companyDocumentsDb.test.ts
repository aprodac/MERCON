/** The printed documents from real records: credit note, statement, vouchers, a report, the letterhead. Creates its own rows. */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { prisma } from '../db';
import { getCreditNotePdf, getRefundPdf } from '../controllers/invoiceController';
import { buildCustomerStatement, getCustomerStatementPdf } from '../controllers/customerStatementController';
import { getAdvancePdf } from '../controllers/advanceController';
import { getExpensePdf } from '../controllers/expenseController';
import { exportTablePdf, getExportLetterhead } from '../controllers/exportController';

/** Runs a handler and gives back its status, JSON or file. PDF_OUT=<folder> keeps the files to look at. */
async function run(handler: (req: any, res: any) => Promise<unknown>, req: Record<string, unknown>) {
  const out: any = new PassThrough();
  const chunks: Buffer[] = [];
  const got: { status: number; json: any; headers: Record<string, string>; pdf: string } = { status: 200, json: null, headers: {}, pdf: '' };
  out.on('data', (c: Buffer) => chunks.push(c));
  const ended = new Promise<void>((r) => out.on('end', r));
  out.setHeader = (k: string, v: string) => { got.headers[k] = v; };
  out.status = (s: number) => { got.status = s; return out; };
  out.json = (b: unknown) => { got.json = b; out.end(); return out; };
  out.headersSent = false;
  await handler({ params: {}, query: {}, body: {}, user: { id: null }, ...req }, out);
  await ended;
  const file = Buffer.concat(chunks);
  got.pdf = file.toString('latin1');
  const name = /filename="(.+)"/.exec(got.headers['Content-Disposition'] ?? '')?.[1];
  if (process.env.PDF_OUT && name && !got.json) fs.writeFileSync(path.join(process.env.PDF_OUT, name), file);
  return got;
}
const isPdf = (r: Awaited<ReturnType<typeof run>>, name: RegExp) => {
  assert.equal(r.json, null, JSON.stringify(r.json));
  assert.ok(r.pdf.startsWith('%PDF'));
  assert.match(r.headers['Content-Disposition'], name);
};

test('company documents', async (t) => {
  const ts = Date.now();
  const at = (d: string) => new Date(`${d}T09:00:00Z`);
  const customer = await prisma.customer.create({ data: { name: `Documents عميل ${ts}`, contact_phone: '+966500000019' } });
  const account = await prisma.account.create({ data: { account_code: `T-DOC-${ts}`, name: 'Test bank', account_type: 'Asset', is_postable: true } });
  const invoice = await prisma.invoice.create({
    data: { customerId: customer.id, ref_id: `INV-D-${ts}`, invoice_date: at('2026-11-07'), due_date: at('2026-12-07'), status: 'PartiallyPaid', subtotal: 2000, tax_rate: 15, tax_amount: 300, total_amount: 2300, paid_amount: 500, balance_due: 592.5,
      payments: { create: [{ amount: 500, payment_date: at('2026-11-20'), accountId: account.id, payment_method: 'Bank transfer', reference: 'TRX-1' }] } },
  });
  const entry = await prisma.journalEntry.findFirst({ select: { id: true } });
  const note = await prisma.creditNote.create({
    data: { ref_id: `CN-D-${ts}`, invoiceId: invoice.id, customerId: customer.id, credit_date: at('2026-12-10'), reason: 'Return trip not completed', subtotal: 1050, tax_amount: 157.5, total_amount: 1207.5, remaining_amount: 0, journalEntryId: entry?.id ?? null,
      lines: { create: [{ description: 'Credit for failed return trip', amount: 1050, tax_rate: 15, tax_amount: 157.5 }] } },
  });
  const refund = await prisma.customerRefund.create({ data: { ref_id: `RF-D-${ts}`, customerId: customer.id, creditNoteId: note.id, amount: 100, refund_date: at('2026-12-12'), accountId: account.id, payment_method: 'Cash' } });
  const advance = await prisma.advance.create({ data: { ref_id: `ADV-D-${ts}`, party_type: 'Customer', party_id: customer.id, direction: 'Received', amount: 750.5, remaining_amount: 750.5, advance_date: at('2026-12-01'), accountId: account.id } });
  const expense = await prisma.expense.create({ data: { ref_id: `EXP-D-${ts}`, category: 'Tolls', amount: 115, vat_amount: 15, expense_date: at('2026-12-02'), payee: 'Toll office', payment_method: 'Cash' } });

  t.after(async () => {
    await prisma.expense.delete({ where: { id: expense.id } });
    await prisma.advance.delete({ where: { id: advance.id } });
    await prisma.customerRefund.delete({ where: { id: refund.id } });
    await prisma.creditNoteLine.deleteMany({ where: { creditNoteId: note.id } });
    await prisma.creditNote.delete({ where: { id: note.id } });
    await prisma.invoicePayment.deleteMany({ where: { invoiceId: invoice.id } });
    await prisma.invoice.delete({ where: { id: invoice.id } });
    await prisma.account.delete({ where: { id: account.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
    await prisma.$disconnect();
  });

  await t.test('credit note, vouchers', async () => {
    isPdf(await run(getCreditNotePdf, { params: { noteId: note.id } }), /tax-credit-note-CN-D-\d+\.pdf/);
    isPdf(await run(getRefundPdf, { params: { refundId: refund.id } }), /refund-voucher-RF-D-/);
    isPdf(await run(getAdvancePdf, { params: { id: advance.id } }), /receipt-voucher-ADV-D-/);
    isPdf(await run(getExpensePdf, { params: { id: expense.id } }), /expense-voucher-EXP-D-|payment-voucher/);
  });
  await t.test('what does not exist is a 404, not an empty file', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [h, params] of [[getCreditNotePdf, { noteId: id }], [getRefundPdf, { refundId: id }], [getAdvancePdf, { id }], [getExpensePdf, { id }]] as const) assert.equal((await run(h, { params })).status, 404);
    assert.equal((await run(getCustomerStatementPdf, { query: { customer_id: id } })).status, 404);
    assert.equal((await run(getCustomerStatementPdf, { query: { customer_id: 'x' } })).status, 400);
  });
  await t.test('statement: the printed sheet has the figures of the page', async () => {
    const data = (await buildCustomerStatement(customer.id, undefined, '2026-12-31'))!;
    assert.equal(data.date_from, null);
    assert.deepEqual(data.lines.slice(0, 2).map((l) => [l.type, l.debit, l.credit, l.payment_method]), [['Invoice', 2300, 0, null], ['Payment', 0, 500, 'Bank transfer']]);
    if (entry) assert.match(data.lines[2].remarks, /Return trip not completed \(against INV-D-/);
    isPdf(await run(getCustomerStatementPdf, { query: { customer_id: customer.id, date_to: '2026-12-31' } }), /SOA-Documents-\d+-31-12-2026/);
    isPdf(await run(getCustomerStatementPdf, { query: { customer_id: customer.id, date_from: '2026-12-01', date_to: '2026-12-31' } }), /SOA-/);
  });
  await t.test('a report sent by the page, and a bad one refused', async () => {
    const body = { title: 'Trial Balance', columns: [{ label: 'Account' }, { label: 'Debit (SAR)', kind: 'money' }], rows: [{ cells: ['Cash', 10] }, { cells: ['Total', 10], style: 'total' }] };
    isPdf(await run(exportTablePdf, { body }), /Trial-Balance\.pdf/);
    assert.equal((await run(exportTablePdf, { body: { ...body, columns: [] } })).status, 400);
    assert.equal((await run(exportTablePdf, { body: { ...body, rows: Array(10001).fill({ cells: ['x'] }) } })).status, 400);
    const { json } = await run(getExportLetterhead, {});
    assert.ok(json.data.name);
  });
});
