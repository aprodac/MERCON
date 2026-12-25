/** The customer details printed on a tax invoice and sent to ZATCA (same rules as the API). */
export const INVOICE_DETAIL_KEYS = [
  'vat_number', 'cr_number', 'building_number', 'street_name', 'district', 'city', 'postal_code', 'attention', 'billing_address',
] as const;
export type InvoiceDetailKey = (typeof INVOICE_DETAIL_KEYS)[number];
export type CustomerInvoiceDetails = Record<InvoiceDetailKey, string>;
export type CustomerInvoiceErrors = Partial<Record<InvoiceDetailKey, string>>;

export function invoiceDetailsOf(c?: Partial<Record<InvoiceDetailKey, string | null>> | null): CustomerInvoiceDetails {
  return Object.fromEntries(INVOICE_DETAIL_KEYS.map((k) => [k, c?.[k] ?? ''])) as CustomerInvoiceDetails;
}

/** Empty fields go as null, so a cleared value is really removed. */
export function invoiceDetailsPayload(v: CustomerInvoiceDetails): Record<InvoiceDetailKey, string | null> {
  return Object.fromEntries(INVOICE_DETAIL_KEYS.map((k) => [k, v[k].trim() || null])) as Record<InvoiceDetailKey, string | null>;
}

const RULES: [InvoiceDetailKey, RegExp, string][] = [
  ['vat_number', /^(\d{15}|\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])$/, 'VAT number is 15 digits (Saudi), or a 15-character GSTIN (India)'],
  ['cr_number', /^\d{10}$/, 'CR number is 10 digits'],
  ['building_number', /^\d{4}$/, 'Building number is 4 digits'],
  ['postal_code', /^\d{5}$/, 'Postal code is 5 digits'],
];

export function invoiceDetailErrors(v: CustomerInvoiceDetails): CustomerInvoiceErrors {
  const errors: CustomerInvoiceErrors = {};
  for (const [key, rule, message] of RULES) if (v[key].trim() && !rule.test(v[key].trim())) errors[key] = message;
  return errors;
}

/** What a company (VAT-registered) customer still lacks for ZATCA; nothing for one without a VAT number. */
export function invoiceDetailsMissing(v: CustomerInvoiceDetails): string[] {
  if (!/^\d{15}$/.test(v.vat_number.trim())) return [];
  const need: [InvoiceDetailKey, string][] = [
    ['building_number', 'building number'], ['street_name', 'street'], ['district', 'district'], ['city', 'city'], ['postal_code', 'postal code'],
  ];
  return need.filter(([k]) => !v[k].trim()).map(([, label]) => label);
}
