/**
 * What can fill a column of a customer's Excel, in plain words, per kind of sheet. Each field
 * has a group (how the picker is sectioned), an example (so the operator sees what will land in
 * the cell) and search words. Keys come from @mercon/shared-types REPORT_FIELDS_BY_SOURCE — the
 * server rejects any other — and every key there has an entry here (checked below).
 */
import { CalendarDays, FileSpreadsheet, Layers, Tag, type LucideIcon } from 'lucide-react-native';
import { REPORT_FIELDS_BY_SOURCE, type ReportSource, type TemplateLayout } from '@mercon/shared-types';
import type { Tone } from '../../costs/formUi';

export type ColumnSource = TemplateLayout['columns'][number]['source'];

export interface FieldInfo { key: string; label: string; group: string; example: string; words: string; internal?: boolean }

const TRIP: FieldInfo[] = [
  { key: 'ref_id', label: 'Trip no.', group: 'Trip', example: 'TRP-0412', words: 'waybill job reference number ref' },
  { key: 'awb_number', label: 'AWB / shipment no.', group: 'Trip', example: 'JD8812345', words: 'awb shipment waybill tracking consignment' },
  { key: 'date', label: 'Trip date', group: 'Trip', example: '21/11/2026', words: 'date day created' },
  { key: 'status', label: 'Trip status', group: 'Trip', example: 'Completed', words: 'status state' },
  { key: 'rate_category', label: 'Line type', group: 'Trip', example: 'Single trip', words: 'line type rate category service duty' },
  { key: 'billing_type', label: 'Monthly / Extra', group: 'Trip', example: 'EXTRA', words: 'bill type billing rental method' },
  { key: 'month', label: 'Month name', group: 'Trip', example: 'JUNE', words: 'month period' },
  { key: 'serial', label: 'Row number', group: 'Trip', example: '1, 2, 3…', words: 'serial index s.no sr no' },
  { key: 'customer_name', label: 'Customer', group: 'People and truck', example: 'iMile Delivery', words: 'customer sender company client' },
  { key: 'receiver', label: 'Receiver / consignee', group: 'People and truck', example: 'Warehouse 4', words: 'receiver consignee recipient' },
  { key: 'driver_name', label: 'Driver name', group: 'People and truck', example: 'Ahmed Khan', words: 'driver captain' },
  { key: 'driver_phone', label: 'Driver mobile', group: 'People and truck', example: '0551234567', words: 'phone mobile contact' },
  { key: 'vehicle_plate', label: 'Truck plate', group: 'People and truck', example: 'ABC 1234', words: 'plate vehicle truck number' },
  { key: 'vehicle_type', label: 'Truck type', group: 'People and truck', example: '10 TON', words: 'vehicle type class capacity ton size' },
  { key: 'vehicle_size', label: 'Truck size', group: 'People and truck', example: '10 TON', words: 'vehicle type size ton feet' },
  { key: 'carrier_name', label: 'Carrier / 3rd party', group: 'People and truck', example: 'Al Noor Transport', words: 'carrier vendor subcontractor' },
  { key: 'origin', label: 'Pickup place', group: 'Route', example: 'Riyadh', words: 'pickup origin from start city' },
  { key: 'destination', label: 'Drop-off place', group: 'Route', example: 'Jeddah', words: 'dropoff destination to end city' },
  { key: 'destination_local', label: 'Drop-off, or city local', group: 'Route', example: 'Riyadh Local (round trip)', words: 'destination dropoff local round trip city' },
  { key: 'billing_amount', label: 'Trip price', group: 'Money', example: '1,850.00', words: 'billing amount rate price base freight' },
  { key: 'total_charges', label: 'Extra charges', group: 'Money', example: '150.00', words: 'extra surcharge waiting detention stop' },
  { key: 'total_amount', label: 'Total (price + extras)', group: 'Money', example: '2,000.00', words: 'total amount sum grand' },
  { key: 'vat_amount', label: 'VAT', group: 'Money', example: '300.00', words: 'vat tax 15' },
  { key: 'total_with_vat', label: 'Total with VAT', group: 'Money', example: '2,300.00', words: 'total including inclusive vat tax' },
  { key: 'driver_payout', label: 'Driver pay', group: 'Ours only — not for the customer', example: '900.00', words: 'driver payout pay charge', internal: true },
  { key: 'balance_amount', label: 'Our margin', group: 'Ours only — not for the customer', example: '1,100.00', words: 'balance margin net profit', internal: true },
];

const STATEMENT: FieldInfo[] = [
  { key: 'date', label: 'Date', group: 'Document', example: '01/11/2026', words: 'date transaction posting' },
  { key: 'doc_type', label: 'Type (invoice, payment…)', group: 'Document', example: 'Invoice', words: 'type transaction' },
  { key: 'doc_no', label: 'Document no.', group: 'Document', example: 'INV-0091', words: 'document voucher number ref' },
  { key: 'invoice_no', label: 'Invoice no.', group: 'Document', example: 'INV-0091', words: 'invoice number bill' },
  { key: 'reference', label: 'Reference / note', group: 'Document', example: 'October trips', words: 'reference description particulars narration' },
  { key: 'due_date', label: 'Due date', group: 'Document', example: '30/11/2026', words: 'due payment' },
  { key: 'invoice_status', label: 'Invoice status', group: 'Document', example: 'Paid', words: 'status paid' },
  { key: 'serial', label: 'Row number', group: 'Document', example: '1, 2, 3…', words: 'serial index s.no' },
  { key: 'debit', label: 'Debit (invoiced)', group: 'Money', example: '12,400.00', words: 'debit dr invoiced amount' },
  { key: 'credit', label: 'Credit (paid)', group: 'Money', example: '10,000.00', words: 'credit cr paid received payment' },
  { key: 'balance', label: 'Running balance', group: 'Money', example: '2,400.00', words: 'balance outstanding running' },
];

const RATES: FieldInfo[] = [
  { key: 'quotation_no', label: 'Quotation no.', group: 'Quotation', example: 'QT-0045', words: 'quotation quote number id' },
  { key: 'quotation_name', label: 'Quotation name', group: 'Quotation', example: 'Riyadh → Jeddah', words: 'name lane' },
  { key: 'serial', label: 'Row number', group: 'Quotation', example: '1, 2, 3…', words: 'serial index s.no' },
  { key: 'origin', label: 'From', group: 'Route', example: 'Riyadh', words: 'origin from pickup start' },
  { key: 'destination', label: 'To', group: 'Route', example: 'Jeddah', words: 'destination to dropoff end' },
  { key: 'route', label: 'Full route (every stop)', group: 'Route', example: 'Riyadh › Qassim › Hail', words: 'route stops lane' },
  { key: 'vehicle_type', label: 'Truck type', group: 'Service', example: '10 TON', words: 'vehicle truck type class ton' },
  { key: 'line_type', label: 'Line type', group: 'Service', example: 'Single trip', words: 'line type trip type duty rental' },
  { key: 'pricing_basis', label: 'Per trip / per month', group: 'Service', example: 'Per trip', words: 'pricing basis monthly per trip' },
  { key: 'rate', label: 'Rate', group: 'Price', example: '2,200.00', words: 'rate price amount tariff' },
  { key: 'currency', label: 'Currency', group: 'Price', example: 'SAR', words: 'currency' },
  { key: 'valid_from', label: 'Valid from', group: 'Price', example: '01/01/2026', words: 'valid from effective start' },
  { key: 'valid_to', label: 'Valid to', group: 'Price', example: '31/12/2026', words: 'valid to until expiry end' },
];

export const FIELDS: Record<ReportSource, FieldInfo[]> = { trips: TRIP, statement: STATEMENT, rates: RATES };

// Every server field has words here — a new one added to shared-types shows up as its own label.
(Object.keys(REPORT_FIELDS_BY_SOURCE) as ReportSource[]).forEach((src) => {
  for (const f of REPORT_FIELDS_BY_SOURCE[src]) {
    if (!FIELDS[src].some((x) => x.key === f.key)) FIELDS[src].push({ key: f.key, label: f.label, group: 'Other', example: '', words: '' });
  }
});

export const fieldOf = (src: ReportSource, key: string) => FIELDS[src].find((f) => f.key === key);

/** What a column's choice reads as. */
export function sourceLabel(src: ReportSource, s: ColumnSource): string {
  if (s.kind === 'field') return fieldOf(src, s.key)?.label ?? s.key;
  if (s.kind === 'const') return s.value ? `“${s.value}” on every row` : 'Same text on every row';
  if (s.kind === 'formula') return 'Their own formula';
  return 'Left empty';
}

export interface KindInfo { value: ReportSource; title: string; short: string; what: string; example: string[]; icon: LucideIcon; tone: Tone; periodic: boolean }
export const KINDS: KindInfo[] = [
  { value: 'trips', title: 'Trip sheet', short: 'Trips', what: 'One row per trip — what you send with an invoice, daily or monthly.', example: ['Date', 'Trip no.', 'Truck', 'From', 'To', 'Amount'], icon: FileSpreadsheet, tone: 'green', periodic: true },
  { value: 'statement', title: 'Statement of account', short: 'Statement', what: 'Their invoices and payments with a running balance.', example: ['Date', 'Invoice', 'Debit', 'Credit', 'Balance'], icon: Layers, tone: 'violet', periodic: true },
  { value: 'rates', title: 'Rate card', short: 'Rates', what: 'Their active quotations: route, truck and price.', example: ['From', 'To', 'Truck', 'Rate', 'Valid to'], icon: Tag, tone: 'amber', periodic: false },
];
export const kindOf = (src: ReportSource) => KINDS.find((k) => k.value === src) ?? KINDS[0];
export const PeriodIcon = CalendarDays;

/** "A", "B" … "AA". */
export function colLetter(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** How the layout stands: filled, empty, internal fields, a field used twice. */
export function layoutHealth(layout: TemplateLayout) {
  const filled = layout.columns.filter((c) => c.source.kind !== 'blank').length;
  const internal = layout.columns.filter((c) => c.source.kind === 'field' && (c.source.key === 'driver_payout' || c.source.key === 'balance_amount'));
  const seen = new Map<string, number>();
  layout.columns.forEach((c) => { if (c.source.kind === 'field') seen.set(c.source.key, (seen.get(c.source.key) ?? 0) + 1); });
  const twice = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  return { total: layout.columns.length, filled, empty: layout.columns.length - filled, internal: internal.length, twice };
}
