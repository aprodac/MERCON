import { describe, expect, it } from 'vitest';
import { invoiceDetailErrors, invoiceDetailsMissing, invoiceDetailsOf, invoiceDetailsPayload } from './customerInvoiceDetails';

describe('customer invoice details', () => {
  it('sends cleared fields as null', () => {
    expect(invoiceDetailsPayload({ ...invoiceDetailsOf({ city: 'Riyadh' }), street_name: '  ' })).toMatchObject({ city: 'Riyadh', street_name: null, vat_number: null });
  });
  it('checks the same formats as the API', () => {
    const v = invoiceDetailsOf({ vat_number: '123', cr_number: '1', building_number: '12', postal_code: '1' });
    expect(Object.keys(invoiceDetailErrors(v))).toEqual(['vat_number', 'cr_number', 'building_number', 'postal_code']);
    expect(invoiceDetailErrors(invoiceDetailsOf())).toEqual({});
  });
  it('lists what ZATCA still needs, only for a VAT-registered customer', () => {
    expect(invoiceDetailsMissing(invoiceDetailsOf())).toEqual([]);
    expect(invoiceDetailsMissing(invoiceDetailsOf({ vat_number: '3'.repeat(15), city: 'Riyadh', postal_code: '14266' }))).toEqual(['building number', 'street', 'district']);
  });
});
