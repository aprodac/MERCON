import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';
import { renderTaxInvoicePdf, tripLineDescription, zatcaQrPayload } from './taxInvoicePdf';

const stop = (code: string | null, name: string | null = null, type = 'Dropoff') => ({ type, code, name });

describe('tax invoice line description (their "10 TON RUH TO JED")', () => {
  test('one leg: size, origin code TO destination code', () => {
    assert.equal(tripLineDescription({ size: '10 TON', stops: [stop('RUH', 'Riyadh', 'Pickup'), stop('JED')] }), '10 TON RUH TO JED');
  });
  test('back to the start is a round trip', () => {
    assert.equal(tripLineDescription({ size: '10 TON', stops: [stop('RUH', null, 'Pickup'), stop('RUH')] }), '10 TON RUH TO RUH (ROUND TRIP)');
  });
  test('several drops are joined with &', () => {
    assert.equal(tripLineDescription({ size: '10 TON', stops: [stop('RUH', null, 'Pickup'), stop('BUR'), stop('HAIL')] }), '10 TON RUH TO BUR & HAIL');
  });
  test('falls back to place names, and skips rest / refuel stops', () => {
    assert.equal(tripLineDescription({ size: null, stops: [stop(null, 'Riyadh', 'Pickup'), stop(null, 'Fuel', 'Refuel'), stop(null, 'Jeddah')] }), 'RIYADH TO JEDDAH');
  });
  test('no route, no description (the stored line text is used)', () => {
    assert.equal(tripLineDescription({ size: '10 TON', stops: [stop('RUH', null, 'Pickup')] }), null);
  });
});

describe('ZATCA QR payload', () => {
  test('TLV tags 1–5: seller, VAT number, time, total, VAT', () => {
    const b = Buffer.from(zatcaQrPayload({ seller: 'شركة ميركون', vatNumber: '312709215800003', timestamp: new Date('2026-07-27T18:35:35.120Z'), total: 16761.25, vat: 2186.25 }), 'base64');
    const out: [number, string][] = [];
    for (let i = 0; i < b.length; ) { const t = b[i], l = b[i + 1]; out.push([t, b.subarray(i + 2, i + 2 + l).toString('utf8')]); i += 2 + l; }
    assert.deepEqual(out, [[1, 'شركة ميركون'], [2, '312709215800003'], [3, '2026-07-27T18:35:35Z'], [4, '16761.25'], [5, '2186.25']]);
  });
});

describe('tax invoice PDF', () => {
  test('renders a multi-page invoice without artwork', async () => {
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const done = new Promise((r) => out.on('end', r));
    const lines = Array.from({ length: 45 }, (_, i) => ({ date: new Date('2026-06-01T09:00:00Z'), description: `10 TON RUH TO JED ${i}`, awb: 'SRA670', rate: 550, quantity: 1, taxRate: 15, taxAmount: 82.5, amount: 550 }));
    renderTaxInvoicePdf({
      invoice: { number: '164', status: 'Issued', invoiceDate: new Date(), dueDate: null, poNumber: null, currency: 'SAR', subtotal: 24750, taxAmount: 3712.5, total: 28462.5, taxRate: 15, notes: null, issuedAt: new Date() },
      customer: { name: 'Jingdong Logistic Services Company', address: 'Riyadh', attention: null, vatNumber: '311248200600003' },
      company: { nameEn: 'Mercon Logistics Services Company', nameAr: 'شركة ميركون', vatNumber: '312709215800003', crNumber: '1009152862', logoUrl: null, headerUrl: null, footerUrl: null, stampUrl: null, address: 'Riyadh', phone: null, email: null, website: null },
      banks: [{ name: 'Al Rajhi Bank', accountNumber: '1', iban: 'SA58' }],
      lines,
      timezone: 'Asia/Riyadh',
    }, out);
    await done;
    const pdf = Buffer.concat(chunks).toString('latin1');
    assert.ok(pdf.startsWith('%PDF'));
    // 27 rows a page; the last page also holds the totals block
    assert.equal((pdf.match(/\/Type \/Page\b/g) ?? []).length, 3);
  });
});
