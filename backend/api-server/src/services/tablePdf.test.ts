import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';
import { withLetterhead } from '../utils/merconLetterhead';
import { statementRows } from '../controllers/customerStatementController';
import { renderTablePdf, type TablePdfInput } from './tablePdf';
import { renderTaxInvoicePdf } from './taxInvoicePdf';
import { renderVoucherPdf } from './voucherPdf';

const blank = { nameEn: 'Other Transport Co', nameAr: null, vatNumber: null, crNumber: null, logoUrl: null, headerUrl: null, footerUrl: null, stampUrl: null, address: null, phone: null, email: null, website: null };
const mercon = withLetterhead({ ...blank, nameEn: 'Mercon Logistics Services Company' });

async function collect(draw: (out: PassThrough) => unknown): Promise<string> {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => out.on('end', r));
  await draw(out);
  await done;
  return Buffer.concat(chunks).toString('latin1');
}
const pages = (pdf: string) => (pdf.match(/\/Type \/Page\b/g) ?? []).length;
const images = (pdf: string) => (pdf.match(/\/Subtype \/Image/g) ?? []).length;

describe('table on the letterhead', () => {
  const table = (rows: number, over: Partial<TablePdfInput> = {}): TablePdfInput => ({
    title: 'SOA Sample', columns: [{ label: 'Date', kind: 'date' }, { label: 'Remarks' }, { label: 'Balance (SAR)', kind: 'money' }],
    rows: Array.from({ length: rows }, (_, i) => ({ cells: ['1-11-2026', i % 2 ? 'محمد عبد الله trips' : 'Trips November-2026', i - 5] })),
    company: mercon, timezone: 'Asia/Riyadh', ...over,
  });

  test('a long table runs over pages, each with the artwork', async () => {
    const pdf = await collect((o) => renderTablePdf(table(120), o));
    assert.ok(pdf.startsWith('%PDF'));
    assert.ok(pages(pdf) >= 3, String(pages(pdf)));
  });
  test('only a statement is stamped', async () => {
    const [plain, stamped] = [await collect((o) => renderTablePdf(table(5), o)), await collect((o) => renderTablePdf(table(5, { stamp: true }), o))];
    assert.ok(images(stamped) > images(plain));
  });
  test('another company never gets the MERCON artwork', async () => assert.equal(images(await collect((o) => renderTablePdf(table(5, { company: blank, stamp: true }), o))), 0));
  test('forty columns, no rows and a word wider than the page still make a file', async () => {
    for (const t of [
      table(0),
      table(1, { columns: Array.from({ length: 40 }, (_, i) => ({ label: `Column ${i}` })), rows: [{ cells: Array(40).fill('some text here') }] }),
      table(1, { rows: [{ cells: ['', 'x'.repeat(3000), 1] }] }),
    ]) assert.ok((await collect((o) => renderTablePdf(t, o))).startsWith('%PDF'));
  });
});

test('statement rows: opening, movements, closing, credit notes in bold', () => {
  const line = { date: '2026-11-07T09:00:00Z', ref: 'INV-1', description: '', remarks: 'Trips November-2026', payment_method: null, debit: 100, credit: 0, running_balance: 100, document_id: 'x' };
  const rows = statementRows({
    opening_balance: 0, closing_balance: 50,
    lines: [{ ...line, type: 'Invoice' }, { ...line, type: 'Payment', payment_method: 'Bank Transfer', debit: 0, credit: 30, running_balance: 70 }, { ...line, type: 'CreditNote', ref: 'CN-1', debit: 0, credit: 20, running_balance: 50 }],
  } as any, 'Asia/Riyadh');
  assert.deepEqual(rows[1].cells, ['7-11-2026', 'INV-1', 'Sales Invoice', 'Trips November-2026', 100, null, 100]);
  assert.deepEqual(rows[2].cells.slice(1, 3), ['Bank Transfer', 'Payment Slip']);
  assert.deepEqual([rows[0].style, rows[1].style, rows[3].style], ['strong', undefined, 'strong']);
  assert.deepEqual(rows[4], { cells: ['Closing Balance', null, null, null, null, null, 50], style: 'total', span: 6 });
});

test('the credit note prints on the invoice form, and a voucher on one page', async () => {
  const note = await collect((o) => renderTaxInvoicePdf({
    kind: 'creditNote',
    invoice: { number: 'CN-1', status: 'Issued', invoiceDate: new Date(), dueDate: null, poNumber: null, againstInvoice: 'INV-1', currency: 'SAR', subtotal: 1050, taxAmount: 157.5, total: 1207.5, taxRate: 15, notes: null, issuedAt: new Date() },
    customer: { name: 'Sample', address: null, attention: null, vatNumber: null }, company: mercon, banks: [],
    lines: [{ date: new Date(), description: 'Failed return trip (Against INV-1)', awb: null, rate: 1050, quantity: 1, taxRate: 15, taxAmount: 157.5, amount: 1050 }], timezone: 'Asia/Riyadh',
  }, o));
  assert.equal(pages(note), 1);
  const voucher = await collect((o) => renderVoucherPdf({ titleEn: 'RECEIPT VOUCHER', titleAr: 'سند قبض', number: 'ADV-1', date: '01-12-2026', rows: [['Received from', 'Sample']], amount: 1207.5, currency: 'SAR', signatures: ['a', 'b', 'c'], company: mercon }, o));
  assert.equal(pages(voucher), 1);
});
