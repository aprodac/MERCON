/** parseReceiptRead: the model's answer for a receipt → safe expense fields (no AI call). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseReceiptRead } from '../services/receiptRead';

const today = new Date('2026-11-23T10:00:00Z');

describe('parseReceiptRead', () => {
  it('reads a clean answer', () => {
    const r = parseReceiptRead(JSON.stringify({
      total_amount: 230, vat_amount: 30, vendor: '  Petromin   Express ', date: '2026-11-20', invoice_number: 'INV-8841',
      vendor_vat_number: '300123456700003', category: 'Vehicle Maintenance', description: 'Oil change and filter',
    }), today);
    assert.deepEqual(r, {
      total_amount: 230, vat_amount: 30, vendor: 'Petromin Express', date: '2026-11-20', invoice_number: 'INV-8841',
      vendor_vat_number: '300123456700003', category: 'Vehicle Maintenance', description: 'Oil change and filter',
    });
  });

  it('accepts amounts as text and a ```json fence', () => {
    const r = parseReceiptRead('```json\n{"total_amount":"SAR 1,150.00","vat_amount":"150","category":"Tyres"}\n```', today);
    assert.equal(r?.total_amount, 1150);
    assert.equal(r?.vat_amount, 150);
    assert.equal(r?.category, 'Tyres');
  });

  it('drops VAT that is not less than the total, and VAT with no total', () => {
    assert.equal(parseReceiptRead('{"total_amount":100,"vat_amount":100}', today)?.vat_amount, null);
    assert.equal(parseReceiptRead('{"total_amount":null,"vat_amount":15}', today)?.vat_amount, null);
  });

  it('drops a future or malformed date, an unknown category and a bad VAT number', () => {
    const r = parseReceiptRead('{"date":"2027-05-01","category":"Snacks","vendor_vat_number":"12345"}', today);
    assert.equal(r?.date, null);
    assert.equal(r?.category, null);
    assert.equal(r?.vendor_vat_number, null);
    assert.equal(parseReceiptRead('{"date":"20/11/2026"}', today)?.date, null);
  });

  it('never invents a number from junk', () => {
    const r = parseReceiptRead('{"total_amount":"unclear","vat_amount":-5}', today);
    assert.equal(r?.total_amount, null);
    assert.equal(r?.vat_amount, null);
  });

  it('returns null when the answer is not JSON', () => {
    assert.equal(parseReceiptRead('Sorry, I cannot read this image.', today), null);
    assert.equal(parseReceiptRead('[1,2]', today), null);
  });
});
