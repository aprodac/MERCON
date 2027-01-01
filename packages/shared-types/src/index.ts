/**
 * @mercon/shared-types
 * Canonical DTOs and enums shared between the API server and the web dashboard.
 * Import via: import type { User, ApiResponse } from '@mercon/shared-types';
 */

// ─── Enums / unions ──────────────────────────────────────────────
/**
 * Mirrors the Prisma `Role` enum in backend/api-server/prisma/schema.prisma.
 * The real roles are Admin, Operator and Driver. 'SuperAdmin' is a leftover enum value that is never
 * assigned (the seed moves any account on it to Admin + the flag); superadmin is the `isSuperAdmin`
 * flag on an Admin. Never check `role === 'SuperAdmin'`.
 */
export type UserRole = 'SuperAdmin' | 'Admin' | 'Operator' | 'Driver';
export type UserStatus = 'Active' | 'Inactive';

/**
 * The owner-set tonnage tiers every rate card / trip should be filed under.
 * Not a Postgres enum — the column stays a nullable String, and both the
 * create/edit form and the bulk importer offer a "Custom" free-text escape
 * hatch for anything that doesn't fit one of these — but this is the list
 * offered by default. Superseded the old per-carrier list scraped straight
 * from the quotation workbooks ('6.5M-10TON', '5M-5TON', '13.5M-20TON',
 * '3TON/4TON', 'DYNA 3 TON', 'LORRY'), which mixed several carriers' own
 * wording for the same handful of real tonnage classes.
 */
export const VEHICLE_TYPES = [
  '3-4 TON',
  '3TON/4TON',
  '5 TON',
  '10 TON',
  '20 TON',
  '40 FEET',
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

/**
 * The owner-set trip shapes every rate card / trip should be filed under.
 * Not a Postgres enum, same reasoning as VEHICLE_TYPES — "Custom" is a
 * free-text escape hatch, not a literal value stored here. Superseded the
 * old list ('Trip', 'Trip/Round Trip', 'Monthly Round', 'Extra Trip/Round
 * Trip', 'Daily Local', 'Airport', 'Regular Trip', 'Monthly (ROUND TRIP, 2
 * vehicles)'), which conflated trip shape with billing frequency — that
 * second dimension now lives in BILLING_TYPES instead.
 */
export const LINE_TYPES = [
  'SINGLE_TRIP',
  'ROUND_TRIP',
  '10_HRS',
  '12_HRS',
] as const;
export type LineType = (typeof LINE_TYPES)[number];

/** Legacy alias for backward compatibility */
export const RATE_CATEGORIES = LINE_TYPES;
export type RateCategory = LineType | string;

/**
 * Approved V1 billing types: MONTHLY, EXTRA.
 */
export const BILLING_TYPES = [
  'MONTHLY',
  'EXTRA',
] as const;
export type BillingType = (typeof BILLING_TYPES)[number];

/**
 * Approved V1 pricing basis types: PER_TRIP, PER_MONTH.
 */
export const PRICING_BASIS_TYPES = [
  'PER_TRIP',
  'PER_MONTH',
] as const;
export type PricingBasisType = (typeof PRICING_BASIS_TYPES)[number];

/**
 * Approved V1 pricing source types for traceability.
 */
export const PRICING_SOURCE_TYPES = [
  'SIGNED_CONTRACT',
  'AMENDMENT',
  'QUOTATION',
  'BILLING_TEMPLATE',
  'IMPORT',
  'MANUAL',
] as const;
export type PricingSourceType = (typeof PRICING_SOURCE_TYPES)[number];


/**
 * Suggested SurchargeRule.charge_type values — names only, no rates. Not a
 * Postgres enum (the column is free text, same reasoning as VEHICLE_TYPES),
 * and NOT seeded into the database: these exist purely so the charge-type
 * combobox has something to offer before any real SurchargeRule has been
 * saved, without inventing priced data. Taken from the fee types actually
 * named across the real customer quotation workbooks (AKS, HORIZON, etc.) —
 * every customer's real rate for each of these is still pending confirmation.
 */
export const SUGGESTED_CHARGE_TYPES = [
  'Additional Stop',
  'Waiting / Labor',
  'Labour Charge',
  'Offloading Charge',
  'Same-Day Delivery',
  'Trolley Fee',
] as const;

/**
 * Which unit each SUGGESTED_CHARGE_TYPES entry naturally goes with — picking
 * "Additional Stop" should offer "per stop" without a separate click. Applies
 * only to the suggested pairing; the unit field stays freely editable
 * afterward for anything a real customer prices differently.
 */
export const SUGGESTED_UNIT_BY_CHARGE_TYPE: Record<(typeof SUGGESTED_CHARGE_TYPES)[number], string> = {
  'Additional Stop': 'per stop',
  'Waiting / Labor': 'per hour',
  'Labour Charge': 'per person',
  'Offloading Charge': 'per vehicle',
  'Same-Day Delivery': 'per delivery',
  'Trolley Fee': 'flat',
};

/** Suggested SurchargeRule.unit values — display labels only, same reasoning as above. */
export const SUGGESTED_CHARGE_UNITS = [
  'per stop',
  'per hour',
  'per person',
  'per delivery',
  'per vehicle',
  'flat',
] as const;

/**
 * Suggested Expense.category values. Not a Postgres enum — the column stays a
 * free-text String so a category typed once outside this list never breaks a
 * deploy — but this is the list the create/edit form offers by default.
 */
export const EXPENSE_CATEGORIES = [
  'Salary',
  'Fuel',
  'Toll & Parking',
  'Rent',
  'Utilities',
  'Office Supplies',
  'Insurance',
  'Vehicle Maintenance',
  'Tyres',
  'Government Fees',
  'Bata',
  'Other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/**
 * Categories that are only ever a truck's cost — an expense in one of these
 * must name the vehicle, or Vehicle P&L can't count it. Enforced by the API.
 */
export const VEHICLE_REQUIRED_EXPENSE_CATEGORIES: readonly string[] = ['Fuel', 'Vehicle Maintenance', 'Tyres'];

/**
 * Categories no longer offered for new expenses but still found on old records. A salary advance
 * is money the driver owes back, not a cost: it is recorded as an employee advance (Finance →
 * Advances) instead.
 */
export const LEGACY_EXPENSE_CATEGORIES: readonly string[] = ['Salary Advance'];

/**
 * What an expense can be charged to. A trip implies its truck and driver; a truck's costs count in
 * its P&L; a driver link records who it was for; none of them means company overhead.
 */
export type ExpenseLinkKind = 'trip' | 'vehicle' | 'driver' | 'company';

export interface ExpenseCategoryRule {
  /** Links this category may carry. */
  allowed: readonly ExpenseLinkKind[];
  /** Once paid, it must be charged to a trip or a truck (it counts in that truck's P&L). */
  needsTruckWhenPaid?: boolean;
}

const ANY: readonly ExpenseLinkKind[] = ['trip', 'vehicle', 'driver', 'company'];

/** Per-category linking rules; categories not listed (custom ones, "Other") may link to anything. */
export const EXPENSE_CATEGORY_RULES: Record<string, ExpenseCategoryRule> = {
  Fuel: { allowed: ['trip', 'vehicle'], needsTruckWhenPaid: true },
  'Toll & Parking': { allowed: ['trip', 'vehicle', 'company'] },
  'Vehicle Maintenance': { allowed: ['vehicle'], needsTruckWhenPaid: true },
  Tyres: { allowed: ['vehicle'], needsTruckWhenPaid: true },
  Insurance: { allowed: ['vehicle', 'company'] },
  'Government Fees': { allowed: ['vehicle', 'driver', 'company'] },
  Salary: { allowed: ['driver', 'company'] },
  'Salary Advance': { allowed: ['driver', 'company'] },
  // The driver's daily allowance on the road: a cost of a trip, or of the driver
  Bata: { allowed: ['trip', 'driver'] },
  Rent: { allowed: ['company'] },
  Utilities: { allowed: ['company'] },
  'Office Supplies': { allowed: ['company'] },
  Other: { allowed: ANY },
};

export const expenseCategoryRule = (category: string | null | undefined): ExpenseCategoryRule =>
  EXPENSE_CATEGORY_RULES[(category || '').trim()] ?? { allowed: ANY };

/**
 * Categories whose truck cost may already be set up as a recurring fixed cost (Vehicle cost setup).
 * Recording the same cost as an expense on that truck would count it twice in the truck's P&L.
 */
export const FIXED_COST_EXPENSE_CATEGORIES: readonly string[] = ['Insurance', 'Government Fees'];

export interface ExpenseLinkInput {
  category: string;
  status: 'Paid' | 'Pending' | string;
  tripId?: string | null;
  vehicleId?: string | null;
  driverId?: string | null;
  /** The linked trip is done by a subcontractor. */
  tripIsThirdParty?: boolean;
}

/** The first rule the links break, as a message for the user; null when they are fine. */
export function expenseLinkProblem(e: ExpenseLinkInput): string | null {
  const category = (e.category || '').trim();
  const rule = expenseCategoryRule(category);
  const name = category.toLowerCase() || 'this';
  if (e.tripId) {
    if (e.tripIsThirdParty) return "This trip is done by a subcontractor; its costs come through the subcontract bill, so it can't carry expenses.";
    if (!rule.allowed.includes('trip')) return `A ${name} expense can't be charged to a trip.`;
  } else {
    if (e.vehicleId && !rule.allowed.includes('vehicle')) return `A ${name} expense can't be charged to a truck.`;
    if (e.driverId && !rule.allowed.includes('driver')) return `A ${name} expense can't be charged to a driver.`;
    // No link means company overhead; truck-only categories are handled below (a pending one may wait)
    if (!e.vehicleId && !e.driverId && !rule.allowed.includes('company') && !rule.needsTruckWhenPaid) return `Choose what this ${name} expense is for.`;
  }
  if (e.status === 'Paid' && rule.needsTruckWhenPaid && !e.tripId && !e.vehicleId) {
    return rule.allowed.includes('trip') ? `Choose the trip or truck this ${name} cost is for; it counts in that truck's P&L.` : `Choose the truck this ${name} cost is for; it counts in that truck's P&L.`;
  }
  return null;
}

/** The category bata (driver's daily allowance) is recorded under. */
export const BATA_CATEGORY = 'Bata';

/**
 * Days a trip counts for bata: whole days, rounded up, between its start and end (actual times
 * first, else planned; a running trip counts to `now`). At least 1 day.
 */
export function tripBataDays(
  t: { actual_start?: string | Date | null; actual_end?: string | Date | null; planned_start?: string | Date | null; planned_end?: string | Date | null },
  now: Date = new Date(),
): number {
  const ms = (v: string | Date | null | undefined) => (v ? new Date(v).getTime() : NaN);
  const start = Number.isFinite(ms(t.actual_start)) ? ms(t.actual_start) : ms(t.planned_start);
  let end = Number.isFinite(ms(t.actual_end)) ? ms(t.actual_end) : NaN;
  if (!Number.isFinite(end)) end = Number.isFinite(ms(t.actual_start)) ? Math.max(now.getTime(), ms(t.planned_end) || 0) : ms(t.planned_end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / 86_400_000 - 1e-9));
}

/**
 * Driver phone and licence formats the platform accepts: Saudi (mobile 5XXXXXXXX, ID/Iqama/licence
 * of 10 digits starting 1 or 2) and Indian (mobile of 10 digits starting 6–9, driving licence like
 * TN01 20110012345). Which one a form asks for first comes from Settings.defaultCountryCode.
 */
export function isValidDriverPhone(raw: string | null | undefined): boolean {
  const clean = String(raw ?? '').replace(/[\s-]/g, '');
  return /^(\+966|00966|0)?5\d{8}$/.test(clean) || /^(\+91|0091|91|0)?[6-9]\d{9}$/.test(clean);
}

export function isValidDriverLicence(raw: string | null | undefined): boolean {
  const v = String(raw ?? '').trim();
  if (/^[12]\d{9}$/.test(v)) return true;
  // Indian DL: state code (2 letters), RTO code, year and number; separators vary by state and age
  const compact = v.replace(/[\s\-\/]/g, '').toUpperCase();
  return /^[A-Z]{2}\d{1,2}[A-Z0-9]{6,16}$/.test(compact);
}

/** What a driver form says about phone and licence, by deployment country. */
export function driverIdFormats(countryCode: string | null | undefined) {
  if ((countryCode || '').toUpperCase() === 'IN') {
    return {
      phoneLabel: 'Mobile number',
      phonePlaceholder: '98765 43210',
      phoneHint: '10-digit Indian mobile (starts with 6–9), with or without +91.',
      licenceLabel: 'Driving licence number',
      licencePlaceholder: 'TN01 20110012345',
      licenceHint: 'As printed on the driving licence, e.g. TN01 20110012345.',
    };
  }
  return {
    phoneLabel: 'Saudi phone number',
    phonePlaceholder: '5XXXXXXXX',
    phoneHint: 'Starts with 5, 9 digits (+966 optional).',
    licenceLabel: 'Saudi Iqama / License ID',
    licencePlaceholder: '1XXXXXXXXX',
    licenceHint: 'Exactly 10 digits starting with 1 or 2.',
  };
}

/** Suggested Expense.payment_method values (free-text column, same reasoning as above). */
export const EXPENSE_PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Cheque', 'Card'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

// Modules: see ./modules.ts (MODULE_KEYS, MODULES registry, features, business packs).
import type { ModuleKey } from './modules';

/** Driver leave (module `driver-leave`): kinds and states, mirroring the Prisma enums. */
export const DRIVER_LEAVE_TYPES = ['Annual', 'Sick', 'Emergency', 'Unpaid', 'Other'] as const;
export type DriverLeaveType = (typeof DRIVER_LEAVE_TYPES)[number];
export const DRIVER_LEAVE_TYPE_LABEL: Record<DriverLeaveType, string> = {
  Annual: 'Annual leave', Sick: 'Sick leave', Emergency: 'Emergency leave', Unpaid: 'Unpaid leave', Other: 'Leave',
};
export type DriverLeaveStatus = 'Requested' | 'Approved' | 'Rejected' | 'Cancelled';

export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';
export type CashFlowCategory = 'Operating' | 'Investing' | 'Financing';
export type PeriodStatus = 'Open' | 'Closed' | 'Locked';
export type JournalEntryStatus = 'Draft' | 'Posted' | 'Voided';
export type InvoiceStatus = 'Draft' | 'Issued' | 'PartiallyPaid' | 'Paid' | 'Void';
export type BillStatus = 'Draft' | 'Approved' | 'PartiallyPaid' | 'Paid' | 'Void';

/**
 * Canonical fields a company-specific Excel report template's columns can be
 * mapped to. Source of truth for both the mapping-editor UI dropdown and the
 * backend row resolver (services/reports/xlsxTemplate/tripReportData.ts) —
 * keep both in sync with this list instead of hardcoding field names.
 */
export const TRIP_REPORT_FIELDS = [
  { key: 'serial', label: 'Row number', type: 'number' },
  { key: 'ref_id', label: 'Trip / Job No.', type: 'string' },
  { key: 'awb_number', label: 'AWB / shipment no.', type: 'string' },
  { key: 'date', label: 'Trip date', type: 'date' },
  { key: 'driver_name', label: 'Driver name', type: 'string' },
  { key: 'driver_phone', label: 'Driver mobile', type: 'string' },
  { key: 'vehicle_plate', label: 'Vehicle plate', type: 'string' },
  { key: 'vehicle_type', label: 'Vehicle type', type: 'string' },
  { key: 'carrier_name', label: 'Carrier / 3rd party', type: 'string' },
  { key: 'customer_name', label: 'Customer / sender', type: 'string' },
  { key: 'receiver', label: 'Receiver / consignee', type: 'string' },
  { key: 'origin', label: 'Pickup location', type: 'string' },
  { key: 'destination', label: 'Dropoff location', type: 'string' },
  { key: 'total_charges', label: 'Extra charges (waiting, stops, etc.)', type: 'money' },
  { key: 'billing_amount', label: 'Billing amount', type: 'money' },
  { key: 'total_amount', label: 'Total amount', type: 'money' },
  { key: 'vat_amount', label: 'VAT', type: 'money' },
  { key: 'total_with_vat', label: 'Total with VAT', type: 'money' },
  { key: 'driver_payout', label: 'Driver payout', type: 'money' },
  { key: 'balance_amount', label: 'Balance amount', type: 'money' },
  { key: 'status', label: 'Trip status', type: 'string' },
  { key: 'rate_category', label: 'Line type', type: 'string' },
  { key: 'billing_type', label: 'Monthly / Extra', type: 'string' },
  { key: 'month', label: 'Month name, e.g. JUNE', type: 'string' },
  { key: 'vehicle_size', label: 'Truck size, e.g. 10 TON', type: 'string' },
  { key: 'destination_local', label: 'Dropoff, or “City Local (round trip)” inside one city', type: 'string' },
] as const;
export type TripReportFieldKey = (typeof TRIP_REPORT_FIELDS)[number]['key'];

/**
 * Statement of account: one row per issued invoice, payment, advance applied
 * or credit note, oldest first, with a running balance (opening balance is
 * carried in, not a row). Draft and void invoices are left out, same as the
 * customer's Financial Summary.
 */
export const STATEMENT_REPORT_FIELDS = [
  { key: 'serial', label: 'Row number', type: 'number' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'doc_type', label: 'Type (invoice, payment…)', type: 'string' },
  { key: 'doc_no', label: 'Document no.', type: 'string' },
  { key: 'invoice_no', label: 'Invoice no.', type: 'string' },
  { key: 'reference', label: 'Reference / note', type: 'string' },
  { key: 'due_date', label: 'Due date', type: 'date' },
  { key: 'debit', label: 'Debit (invoiced)', type: 'money' },
  { key: 'credit', label: 'Credit (paid / credited)', type: 'money' },
  { key: 'balance', label: 'Running balance', type: 'money' },
  { key: 'invoice_status', label: 'Invoice status', type: 'string' },
] as const;
export type StatementReportFieldKey = (typeof STATEMENT_REPORT_FIELDS)[number]['key'];

/** Rates: one row per active quotation for the customer. */
export const RATE_REPORT_FIELDS = [
  { key: 'serial', label: 'Row number', type: 'number' },
  { key: 'quotation_no', label: 'Quotation no.', type: 'string' },
  { key: 'quotation_name', label: 'Quotation name', type: 'string' },
  { key: 'origin', label: 'From', type: 'string' },
  { key: 'destination', label: 'To', type: 'string' },
  { key: 'route', label: 'Full route (all stops)', type: 'string' },
  { key: 'vehicle_type', label: 'Vehicle type', type: 'string' },
  { key: 'line_type', label: 'Line type', type: 'string' },
  { key: 'pricing_basis', label: 'Per trip / per month', type: 'string' },
  { key: 'rate', label: 'Rate', type: 'money' },
  { key: 'currency', label: 'Currency', type: 'string' },
  { key: 'valid_from', label: 'Valid from', type: 'date' },
  { key: 'valid_to', label: 'Valid to', type: 'date' },
] as const;
export type RateReportFieldKey = (typeof RATE_REPORT_FIELDS)[number]['key'];

/** What a customer Excel export format is filled with. Stored in ReportTemplate.source. */
export const REPORT_SOURCES = ['trips', 'statement', 'rates'] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];

export const REPORT_SOURCE_LABELS: Record<ReportSource, string> = {
  trips: 'Trips',
  statement: 'Statement of account',
  rates: 'Rates',
};

export const REPORT_FIELDS_BY_SOURCE = {
  trips: TRIP_REPORT_FIELDS,
  statement: STATEMENT_REPORT_FIELDS,
  rates: RATE_REPORT_FIELDS,
} as const;

/** Any field a format column can be filled from. A key shared by two sources has the same type in both. */
export type ReportFieldKey = TripReportFieldKey | StatementReportFieldKey | RateReportFieldKey;

/**
 * A confirmed mapping between an uploaded company template's Excel columns
 * and MERCON data. Auto-detection produces a first draft; a human confirms
 * it once via the mapping editor, and this saved layout — not a re-guess —
 * is what report generation reads (see ReportTemplate.layout in schema.prisma).
 */
export interface TemplateLayout {
  sheetName: string;
  headerRowIdx: number; // 1-based
  dataStartRow: number; // 1-based; first row of the style band
  /**
   * 1-based, inclusive. The last row of the template's sample data block —
   * everything in [dataStartRow, dataEndRow] is replaced by generated rows,
   * and anything below it (a totals row, notes, signature block) is kept and
   * shifted. Without this the customer's own sample rows survive underneath
   * the real data in the generated report.
   */
  dataEndRow: number;
  bandSize: number; // 1 = uniform rows, 2 = striped, N = repeating block
  columns: Array<{
    colIndex: number; // 1-based
    headerText: string; // for display only
    source:
      | { kind: 'field'; key: ReportFieldKey }
      | { kind: 'const'; value: string }
      | { kind: 'formula' } // keep the template's own formula, row-shifted
      | { kind: 'blank' };
  }>;
  tokens?: Record<string, string>;
}

/**
 * Placeholders a customer's export format can hold in any text cell
 * (e.g. "Invoice: {{invoice_no}}"); filled on export by
 * reportTemplateController's resolveRun. A token that doesn't apply to the
 * format's data (an invoice token on a date-range export) is left blank.
 */
export const TRIP_SHEET_TOKENS: ReadonlyArray<{ token: string; label: string; sources: readonly ReportSource[] }> = [
  { token: 'customer', label: 'Customer name', sources: ['trips', 'statement', 'rates'] },
  { token: 'period', label: 'Period, e.g. 01/08/2026 - 31/08/2026', sources: ['trips', 'statement'] },
  { token: 'period_from', label: 'Period start', sources: ['trips', 'statement'] },
  { token: 'period_to', label: 'Period end', sources: ['trips', 'statement'] },
  { token: 'row_count', label: 'Number of rows', sources: ['trips', 'statement', 'rates'] },
  { token: 'trip_count', label: 'Number of trips', sources: ['trips'] },
  { token: 'total', label: 'Sum of the trips’ total amount', sources: ['trips'] },
  { token: 'invoice_no', label: 'Invoice number', sources: ['trips'] },
  { token: 'invoice_date', label: 'Invoice date', sources: ['trips'] },
  { token: 'due_date', label: 'Invoice due date', sources: ['trips'] },
  { token: 'invoice_total', label: 'Invoice total incl. VAT', sources: ['trips'] },
  { token: 'opening_balance', label: 'Balance before the period', sources: ['statement'] },
  { token: 'closing_balance', label: 'Balance at the end of the period', sources: ['statement'] },
  { token: 'generated_on', label: 'Export date', sources: ['trips', 'statement', 'rates'] },
];

// ─── Domain entities ─────────────────────────────────────────────
export interface User {
  id: string;
  name?: string;
  username: string;
  email?: string;
  phone?: string;
  role: UserRole;
  status?: UserStatus;
  lastLogin?: string;
  isSuperAdmin?: boolean;
  createdAt?: string;
  /** Set while signed in through a Linaul support session (who, why, until when). */
  support?: { session_id: string; staff_name: string; reason: string; ends_at: string } | null;
}

/**
 * IANA timezones offered in the deployment's timezone setting. Defaults to
 * Asia/Riyadh (Saudi Arabia, UTC+3, no DST) — kept as a short curated list
 * rather than the full IANA database since this is a "pick your region"
 * dropdown, not a general-purpose timezone picker. Add more here as new
 * deployment regions come up; every DB timestamp stays UTC regardless.
 */
export const COMMON_TIMEZONES = [
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Kuwait',
  'Asia/Qatar',
  'Asia/Bahrain',
  'Asia/Baghdad',
  'Africa/Cairo',
  'Europe/London',
  'Europe/Istanbul',
  'UTC',
] as const;
export type CommonTimezone = (typeof COMMON_TIMEZONES)[number];

/** Standard list of GCC and common international country dial codes with flag emojis */
export interface CountryCode {
  code: string;
  dialCode: string;
  name: string;
  flag: string;
}

export const COUNTRY_CODES: CountryCode[] = [
  { code: 'SA', dialCode: '+966', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'AE', dialCode: '+971', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: 'KW', dialCode: '+965', name: 'Kuwait', flag: '🇰🇼' },
  { code: 'QA', dialCode: '+974', name: 'Qatar', flag: '🇶🇦' },
  { code: 'OM', dialCode: '+968', name: 'Oman', flag: '🇴🇲' },
  { code: 'BH', dialCode: '+973', name: 'Bahrain', flag: '🇧🇭' },
  { code: 'EG', dialCode: '+20', name: 'Egypt', flag: '🇪🇬' },
  { code: 'US', dialCode: '+1', name: 'United States', flag: '🇺🇸' },
  { code: 'GB', dialCode: '+44', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'JO', dialCode: '+962', name: 'Jordan', flag: '🇯🇴' },
  { code: 'LB', dialCode: '+961', name: 'Lebanon', flag: '🇱🇧' },
  { code: 'IQ', dialCode: '+964', name: 'Iraq', flag: '🇮🇶' },
  { code: 'YE', dialCode: '+967', name: 'Yemen', flag: '🇾🇪' },
  { code: 'IN', dialCode: '+91', name: 'India', flag: '🇮🇳' },
  { code: 'PK', dialCode: '+92', name: 'Pakistan', flag: '🇵🇰' },
  { code: 'BD', dialCode: '+880', name: 'Bangladesh', flag: '🇧🇩' },
  { code: 'PH', dialCode: '+63', name: 'Philippines', flag: '🇵🇭' },
  { code: 'SD', dialCode: '+249', name: 'Sudan', flag: '🇸🇩' },
];

export const DEFAULT_COUNTRY = COUNTRY_CODES[0]; // Saudi Arabia +966

/* ─── ZATCA e-invoicing (Fatoora Phase 2) ─────────────────────────────────── */

export type ZatcaEnvironment = 'Sandbox' | 'Simulation' | 'Production';
export type ZatcaOnboardingStatus = 'NotStarted' | 'ProfileSaved' | 'ComplianceIssued' | 'ComplianceChecked' | 'Active';
/** 1000 = standard (B2B) only, 0100 = simplified (B2C) only, 1100 = both. */
export type ZatcaInvoiceTypes = '1000' | '0100' | '1100';

export interface ZatcaProfile {
  sellerNameAr: string | null;
  sellerNameEn: string | null;
  vatNumber: string | null;
  crNumber: string | null;
  branchName: string | null;
  businessCategory: string | null;
  invoiceTypes: ZatcaInvoiceTypes;
  buildingNumber: string | null;
  streetName: string | null;
  district: string | null;
  city: string | null;
  postalCode: string | null;
  additionalNumber: string | null;
  shortAddress: string | null;
}

export interface ZatcaComplianceCheck {
  documentType: string;
  passed: boolean;
  messages?: string[];
}

/** GET /zatca — this deployment's ZATCA connection. Never contains keys or secrets. */
export interface ZatcaStatus {
  environment: ZatcaEnvironment;
  status: ZatcaOnboardingStatus;
  profile: ZatcaProfile;
  missingProfileFields: string[];
  /** True once ZATCA has issued a certificate containing these details. */
  profileLocked: boolean;
  egs: { serial: string | null; commonName: string | null; hasPrivateKey: boolean };
  complianceIssuedAt: string | null;
  complianceChecks: ZatcaComplianceCheck[] | null;
  productionIssuedAt: string | null;
  certificateExpiresAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** False when the server has no DATA_ENCRYPTION_KEY — connecting is impossible until the deploy creates it. */
  encryptionKeyConfigured: boolean;
  /** True when a certificate is stored but this server no longer has the key it was encrypted with. */
  certificateUnreadable: boolean;
  invoicesIssued: number;
}

/** This deployment's branding + module config. Singleton — one row per client database. */
export interface Settings {
  id: string;
  appName: string;
  companyLegalName: string;
  vatNumber?: string | null;
  crNumber?: string | null;
  logoUrl?: string | null;
  primaryColor: string;
  themeColors?: Record<string, any> | null;
  taxonomyConfig?: Record<string, any> | null;
  maintenanceMode?: boolean;
  maintenanceBanner?: string | null;
  enabledModules: ModuleKey[];
  hiddenModules: ModuleKey[];
  /** Features (switches inside a module, FEATURE_KEYS) that are off; a feature is on unless listed. */
  disabledFeatures?: string[];
  /** IANA timezone (e.g. "Asia/Riyadh") the frontends convert UTC timestamps to for display. */
  timezone: string;
  /** Lowest driver-app version allowed ("1.2.0"); older installs must update. Null = no check. */
  driverAppMinVersion?: string | null;
  /** Ops WhatsApp number (digits) for the customer tracking page's "Ask us" button. */
  supportWhatsapp?: string | null;
  /** Bata (driver's daily allowance) per trip day for drivers without their own rate. */
  defaultBataPerDay?: number | string | null;
  /** Base currency for accounting (e.g. "SAR", "INR"). */
  baseCurrency?: string;
  /** Settings → Assistant (raw JSON; read it through normalizeAssistantConfig). */
  assistantConfig?: unknown;
  /** Default country code (e.g. "SA") for phone number fields across the deployment. */
  defaultCountryCode?: string;
  /** Default dial code (e.g. "+966") for phone number fields across the deployment. */
  defaultCountryDialCode?: string;
  defaultReceivableAccountId?: string | null;
  defaultRevenueAccountId?: string | null;
  defaultVatOutputAccountId?: string | null;
  defaultPayableAccountId?: string | null;
  defaultCustomerAdvanceAccountId?: string | null;
  defaultProviderAdvanceAccountId?: string | null;
  defaultEmployeeAdvanceAccountId?: string | null;
  defaultRetainedEarningsAccountId?: string | null;
  updatedAt: string;
}

/** Subset returned by the unauthenticated GET /settings/public endpoint. */
export type PublicSettings = Pick<Settings, 'appName' | 'companyLegalName' | 'vatNumber' | 'crNumber' | 'logoUrl' | 'primaryColor' | 'timezone' | 'defaultCountryCode' | 'defaultCountryDialCode' | 'baseCurrency'> & {
  /** Mercon's own server (CLIENT_NAME): the web keeps Mercon's built-in name, logo and colours only there. */
  is_mercon?: boolean;
};

// ─── Location DTO ───────────────────────────────────────────────
export interface Location {
  id: string;
  name: string;
  slug?: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  codes?: string[];
  is_active?: boolean;
}

// ─── API envelope ────────────────────────────────────────────────
/** Standard response wrapper returned by the API (`res.json({ data })`). */
export interface ApiResponse<T> {
  data: T;
  message?: string;
  error?: string;
}

// ─── Commercial Pricing Snapshot DTO ────────────────────────────────
export interface TripFinancialsDto {
  id?: string;
  tripId?: string;
  quotationId?: string | null;
  applied_rate?: number | string | null;
  quotation_line_type?: LineType | string | null;
  quotation_operation_type?: BillingType | string | null;
  quotation_billing_type?: BillingType | string | null;
  quotation_pricing_basis?: PricingBasisType | string | null;
  quotation_vehicle_class?: string | null;
  quotation_source_vehicle_label?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TripCommercialSnapshot extends TripFinancialsDto {}

// ─── Subcontract / Rental Carrier DTO ──────────────────────────────
export interface TripSubcontractDto {
  id?: string;
  tripId?: string;
  providerId?: string | null;
  provider?: { id: string; name: string; contact_person?: string | null; phone?: string | null } | null;
  driverName?: string | null;
  driverPhone?: string | null;
  vehiclePlate?: string | null;
  vehicleType?: string | null;
  cost?: number | string | null;
  createdAt?: string;
  updatedAt?: string;
}

// ─── Quotation V1 DTOs ──────────────────────────────────────────
export interface QuotationStop {
  id: string;
  quotationId: string;
  sequence: number;
  leg_index?: number;
  locationId?: string | null;
  stop_type: string;
  source_label?: string | null;
  location?: Location | null;
  location_name?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TripStopDTO {
  id: string;
  tripId: string;
  stop_sequence: number;
  leg_index: number;
  stop_type: 'Pickup' | 'Dropoff' | 'Rest' | 'Refuel';
  location_name?: string | null;
  location_address?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  location_coordinate_precision?: string | null;
  locationId?: string | null;
  location?: Location | null;
  planned_arrival?: string | null;
  actual_arrival?: string | null;
  actual_departure?: string | null;
  delay_reason?: string | null;
  delay_note?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Quotation {
  id: string;
  quotation_number?: number | string | null;
  name: string;
  customerId: string;
  customer?: { id: string; name: string } | null;
  agreement_ref?: string | null;
  documentId?: string | null;
  document?: any | null;
  vehicle_class?: string | null;
  source_vehicle_label?: string | null;
  vehicle_type?: string | null;
  line_type?: LineType | string | null;
  rate_category?: string | null;
  operation_type?: BillingType | string | null;
  billing_type?: BillingType | string | null;
  /** Monthly: trips one truck does a month (null = 30). */
  trips_per_truck_month?: number | null;
  pricing_basis?: PricingBasisType | string | null;
  rate: number;
  base_price?: number;
  currency: string;
  valid_from?: string | null;
  valid_to?: string | null;
  source_type?: string | null;
  source_reference?: string | null;
  is_active: boolean;
  version?: number;
  created_by?: string | null;
  updated_by?: string | null;
  createdAt: string;
  updatedAt: string;
  stops?: QuotationStop[];
  route_origin?: string;
  route_destination?: string;
  origin_name?: string | null;
  destination_name?: string | null;
  originLocationId?: string | null;
  destinationLocationId?: string | null;
  originLocation?: Location | null;
  destinationLocation?: Location | null;
  default_trip_charge?: number | null;
  driver_payout?: number | null;
}

export interface QuotationHistory {
  id: string;
  quotationId: string;
  old_rate?: number | string | null;
  new_rate?: number | string | null;
  old_base_price?: number | null;
  new_base_price?: number | null;
  changed_by?: string | null;
  changed_by_user_id?: string | null;
  changed_by_name?: string | null;
  reason?: string | null;
  source: string;
  trip_id?: string | null;
  createdAt: string;
}

/** Backward compatibility aliases */
export type PricingRule = Quotation;
export type PricingRuleStop = QuotationStop;
export type PricingRuleHistory = QuotationHistory;
export type RateCard = Quotation;

// ─── Accounting / Finance Types ──────────────────────────────
export interface Account {
  id: string;
  account_code: string;
  name: string;
  account_type: AccountType;
  cash_flow_category?: CashFlowCategory | null;
  parentId?: string | null;
  parent?: Account | null;
  children?: Account[];
  description?: string | null;
  is_postable: boolean;
  current_balance?: number;
  total_debit?: number;
  total_credit?: number;
  journalLines?: JournalLine[];
  created_by?: string | null;
  updated_by?: string | null;
  deleted_by?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  isActive: boolean;
  version?: number;
}

export interface AccountingPeriod {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  status: PeriodStatus;
  journalEntries?: JournalEntry[];
  closed_by?: string | null;
  closed_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JournalEntry {
  id: string;
  ref_id?: string | null;
  entry_date: string;
  memo?: string | null;
  status: JournalEntryStatus;
  periodId: string;
  period?: AccountingPeriod;
  source_type: string;
  source_id?: string | null;
  reversalOfId?: string | null;
  reversalOf?: JournalEntry | null;
  reversedBy?: JournalEntry | null;
  lines?: JournalLine[];
  created_by?: string | null;
  posted_by?: string | null;
  posted_at?: string | null;
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export interface JournalLine {
  id: string;
  journalEntryId: string;
  journalEntry?: JournalEntry;
  accountId: string;
  account?: Account;
  debit: number | string;
  credit: number | string;
  currency: string;
  description?: string | null;
  createdAt: string;
}

export interface Invoice {
  id: string;
  ref_id?: string | null;
  customerId: string;
  customer?: any;
  invoice_date: string;
  due_date?: string | null;
  status: InvoiceStatus;
  subtotal: number | string;
  tax_rate: number | string;
  tax_amount: number | string;
  total_amount: number | string;
  paid_amount: number | string;
  /** Taken off by credit notes; balance_due = total − paid − credited. */
  credited_amount?: number | string;
  balance_due: number | string;
  currency: string;
  lines?: InvoiceLine[];
  payments?: InvoicePayment[];
  trips?: any[];
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  /** First and last loading day (YYYY-MM-DD) of the trips it bills, and how many; null / 0 without trips. */
  trips_from?: string | null;
  trips_to?: string | null;
  trip_count?: number;
  /** The customer's purchase order number. */
  po_number?: string | null;
  /** The invoice as printed (single invoice only). */
  rows?: InvoiceRow[];
  line_style?: InvoiceStyle | null;
  line_options?: Record<string, { trucks?: number; price?: number }> | null;
  /** Shown on the printed invoice. */
  notes?: string | null;
  terms?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceLine {
  id: string;
  invoiceId: string;
  invoice?: Invoice;
  tripId?: string | null;
  trip?: any;
  /** The trip's extra charge this line bills (waiting, labour, extra stop…); null on the trip's own line. */
  tripChargeId?: string | null;
  description: string;
  quantity: number;
  rate: number | string;
  /** Percent; `amount` is net of it. */
  discount_pct?: number | string;
  amount: number | string;
  /** VAT on this line, percent (e.g. 15, or 0 for zero-rated). */
  tax_rate?: number | string;
  tax_amount?: number | string;
  createdAt: string;
}

/** How an invoice prints its trips: price per trip × trips, the monthly price per truck, or a row per trip. */
export type InvoiceStyle = 'TRIPS' | 'MONTHLY' | 'EACH';

/** One row of the invoice as printed (PDF, ZATCA and every screen show the same rows). */
export interface InvoiceRow {
  /** YYYY-MM-DD */
  date: string | null;
  description: string;
  awb: string | null;
  quantity: number;
  rate: number;
  amount: number;
  tax_rate: number;
  tax_amount: number;
  /** A trip's extra charge. */
  charge: boolean;
  trips: { id: string; ref: string; day: string | null }[];
}

export interface InvoicePayment {
  id: string;
  invoiceId: string;
  invoice?: Invoice;
  amount: number | string;
  payment_date: string;
  payment_method?: string | null;
  reference?: string | null;
  accountId: string;
  account?: Account;
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  created_by?: string | null;
  createdAt: string;
}

export interface Bill {
  id: string;
  ref_id?: string | null;
  providerId?: string | null;
  provider?: any;
  payee_name?: string | null;
  bill_date: string;
  due_date?: string | null;
  status: BillStatus;
  subtotal: number | string;
  tax_amount: number | string;
  total_amount: number | string;
  paid_amount: number | string;
  /** Taken off by supplier credits (debit notes). */
  credited_amount?: number | string;
  balance_due: number | string;
  currency: string;
  /** The supplier's own invoice (scan / PDF). */
  attachment_url?: string | null;
  /** The supplier's invoice number. */
  supplier_ref?: string | null;
  lines?: BillLine[];
  payments?: BillPayment[];
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  created_by?: string | null;
  updated_by?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillLine {
  id: string;
  billId: string;
  bill?: Bill;
  source_type: string;
  source_id?: string | null;
  accountId?: string | null;
  account?: Account | null;
  description: string;
  amount: number | string;
  createdAt: string;
}

export interface BillPayment {
  id: string;
  billId: string;
  bill?: Bill;
  amount: number | string;
  payment_date: string;
  payment_method?: string | null;
  reference?: string | null;
  accountId: string;
  account?: Account;
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  created_by?: string | null;
  createdAt: string;
}

export interface GLContraLine {
  account_id: string;
  account_code: string;
  name: string;
  amount: number;
}

export interface BalanceWithSide {
  signed: number;
  side: 'Dr' | 'Cr';
  net?: number;
}

export interface GeneralLedgerLineItem {
  line_id: string;
  journal_entry_id: string;
  journal_entry_status: 'Posted' | 'Voided';
  reversal_of_id?: string | null;
  reversed_by_id?: string | null;
  entry_date: string;
  ref_id: string | null;
  memo: string | null;
  description: string | null;
  source_type: string | null;
  source_id: string | null;
  debit: number;
  credit: number;
  running_balance: number;
  signed_balance: number;
  balance_side: 'Dr' | 'Cr';
  contra: GLContraLine[];
}

export interface GeneralLedgerData {
  account: {
    id: string;
    account_code: string;
    name: string;
    account_type: AccountType;
    parent_id?: string | null;
    parent_code?: string | null;
    parent_name?: string | null;
  } | null;
  opening_balance: number;
  opening_balance_side?: 'Dr' | 'Cr';
  page_opening_balance: number;
  page_opening_signed_balance: number;
  lines: GeneralLedgerLineItem[];
  closing_balance: number;
  closing_balance_side?: 'Dr' | 'Cr';
  total_debit: number;
  total_credit: number;
  count: number;
  pagination?: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export interface GeneralLedgerSummaryItem {
  account_id: string;
  code: string;
  name: string;
  type: AccountType;
  parent_id?: string | null;
  parent_code?: string | null;
  parent_name?: string | null;
  opening: BalanceWithSide;
  period_debit: number;
  period_credit: number;
  closing: BalanceWithSide;
  line_count: number;
}

export interface GeneralLedgerSummaryData {
  items: GeneralLedgerSummaryItem[];
  total_debit: number;
  total_credit: number;
  is_balanced: boolean;
}

export interface GeneralLedgerMonthlyItem {
  month: string;
  debit: number;
  credit: number;
  closing: BalanceWithSide;
  count: number;
}

export interface GeneralLedgerMonthlyData {
  account_id: string;
  items: GeneralLedgerMonthlyItem[];
  total_debit: number;
  total_credit: number;
}

export interface AuditLog {
  id: string;
  userId?: string | null;
  user?: { id: string; name: string | null; username: string; role: string } | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, any> | null;
  createdAt: string;
}

// ─── Phase 4 Finance Types ──────────────────────────────────────────
export type ReconciliationStatus = 'Draft' | 'Completed';
export type AdvancePartyType = 'Customer' | 'Provider' | 'Employee';
export type AdvanceDirection = 'Received' | 'Paid';
export type AdvanceStatus = 'Open' | 'PartiallyApplied' | 'FullyApplied' | 'Void';

export interface BankAccount {
  id: string;
  accountId: string;
  account?: Account;
  bank_name?: string | null;
  account_number?: string | null;
  iban?: string | null;
  swift_code?: string | null;
  is_cash: boolean;
  opening_balance: number | string;
  opening_date?: string | null;
  currency: string;
  ledger_balance?: number;
  book_balance?: number;
  month_in?: number;
  month_out?: number;
  last_reconciled_at?: string | null;
  last_reconciled_balance?: number | null;
  unreconciled_count?: number;
  balance_series?: Array<{ date: string; balance: number }>;
  reconciliations?: BankReconciliation[];
  created_by?: string | null;
  updated_by?: string | null;
  deletedAt?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BankTransactionRow {
  line_id: string;
  date: string;
  journal_entry: {
    id: string;
    ref_id: string;
    source_type: string | null;
    source_id: string | null;
    memo: string | null;
    status: string;
  };
  description: string | null;
  money_in: number;
  money_out: number;
  running_balance: number;
  reconciled: boolean;
  reconciliation_id: string | null;
}

export interface BankTransactionsResponse {
  opening_balance: number;
  closing_balance: number;
  rows: BankTransactionRow[];
  pagination: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export interface BankBalanceHistoryPoint {
  date: string;
  balance: number;
  money_in: number;
  money_out: number;
}

export interface BankReconciliation {
  id: string;
  bankAccountId: string;
  bankAccount?: BankAccount;
  statement_date: string;
  statement_closing_balance: number | string;
  status: ReconciliationStatus;
  lines?: JournalLine[];
  _count?: { lines: number };
  reconciled_by?: string | null;
  reconciled_at?: string | null;
  createdAt: string;
}

export interface AdvanceParty {
  id: string;
  name: string;
  type: AdvancePartyType;
}

export interface Advance {
  id: string;
  ref_id?: string | null;
  party_type: AdvancePartyType;
  party_id?: string | null;
  party?: AdvanceParty | null;
  direction: AdvanceDirection;
  amount: number | string;
  applied_amount: number | string;
  remaining_amount: number | string;
  advance_date: string;
  status: AdvanceStatus;
  currency: string;
  memo?: string | null;
  accountId: string;
  account?: Account;
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  applications?: AdvanceApplication[];
  created_by?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdvanceApplication {
  id: string;
  advanceId: string;
  advance?: Advance;
  invoiceId?: string | null;
  invoice?: Invoice | null;
  billId?: string | null;
  bill?: Bill | null;
  amount: number | string;
  applied_date: string;
  journalEntryId?: string | null;
  journalEntry?: JournalEntry | null;
  created_by?: string | null;
  createdAt: string;
}

export interface AccountClosingBalance {
  id: string;
  periodId: string;
  period?: AccountingPeriod;
  accountId: string;
  account?: Account;
  closing_debit_total: number | string;
  closing_credit_total: number | string;
  closing_balance: number | string;
  computed_at: string;
}

export interface TrialBalanceItem {
  account_code: string;
  name: string;
  account_type: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface TrialBalanceReport {
  period_id?: string;
  period_name?: string;
  items: TrialBalanceItem[];
  total_debit: number;
  total_credit: number;
  is_balanced: boolean;
}

export interface ProfitAndLossReport {
  date_from?: string;
  date_to?: string;
  revenues: { account_code: string; name: string; amount: number }[];
  expenses: { account_code: string; name: string; amount: number }[];
  total_revenue: number;
  total_expense: number;
  net_profit: number;
}

export interface BalanceSheetReport {
  as_of?: string;
  using_snapshot: boolean;
  assets: { account_code: string; name: string; amount: number }[];
  liabilities: { account_code: string; name: string; amount: number }[];
  equity: { account_code: string; name: string; amount: number }[];
  total_assets: number;
  total_liabilities: number;
  total_equity: number;
  is_balanced: boolean;
}

/** The app a training video shows. */
export const LEARNING_APPS = ['web', 'operator', 'driver'] as const;
export type LearningApp = (typeof LEARNING_APPS)[number];

/** Languages a training video can be in. */
export const LEARNING_LANGUAGES = ['en', 'ar', 'hi', 'ml'] as const;
export type LearningLanguage = (typeof LEARNING_LANGUAGES)[number];

/** A moment in a training video people can jump to. */
export interface LearningStep {
  /** Seconds from the start. */
  at: number;
  title: string;
  /** The button or box on the page it is about: a `find` of that page's guide. */
  part?: string;
}

export interface LearningVideo {
  id: string;
  title: string;
  description: string;
  app: LearningApp;
  /** Dashboard pages it explains: ids from the web navigation ("trips", "invoices"). */
  pages: string[];
  steps: LearningStep[];
  video_url: string;
  thumbnail_url: string | null;
  duration_seconds: number;
  language: LearningLanguage;
  /** The video this one is another language of. */
  translation_of: string | null;
  created_by: string;
  createdAt: string;
  /** Watched by the signed-in user. */
  watched: boolean;
}

export * from './quotationMatching';
export * from './quotationSearch';
export * from './monthlyRotation';
export * from './monthlySet';
export * from './monthlySetBoard';
export * from './tripRoute';
export * from './tripLegs';
export * from './truckAssignment';








export * from './tripCreation';
export * from './sameDayTrips';
export * from './driverRecommendation';
export * from './mapsLink';
export * from './evidenceTimes';
export * from './chargeReview';
export * from './assistantConfig';
export * from './saudiPlate';
export * from './quotationRef';
export * from './statusMessage';
export * from './fleetRules';
export * from './tripMapStops';
export * from './driverNotificationText';
export * from './tripLog';
export * from './tripLogRead';
export * from './stopDue';
export * from './tripTransit';
export * from './delayReport';
export * from './fuel';
export * from './updateHeadline';
export * from './stopArrival';
export * from './dutyStopNames';
export * from './stopOrder';
export * from './modules';
export * from './plans';
export * from './tripEndTimes';
export * from './quotationPricing';
export * from './transitRoutes';
export * from './payroll';
export * from './payrollPeople';
export * from './financeDashboard';
export * from './bankFee';
export * from './company';

/**
 * Converts a numeric amount to English words for payment/receipt vouchers.
 * E.g., 3000.00 -> "Three Thousand SAR Only"
 * E.g., 2000.50 -> "Two Thousand SAR and 50/100 Only"
 */
export function amountInWords(amount: number | string | null | undefined, currencyCode = 'SAR'): string {
  // Written out, as on a voucher: "Rupees" for INR, otherwise the code ("SAR").
  const currency = currencyCode.toUpperCase() === 'INR' ? 'Rupees' : currencyCode;
  let num = typeof amount === 'number' ? amount : parseFloat(String(amount || 0));
  if (isNaN(num) || num <= 0) return `Zero ${currency} Only`;

  const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertChunk = (n: number): string => {
    let str = '';
    if (n >= 100) {
      str += `${units[Math.floor(n / 100)]} Hundred `;
      n %= 100;
    }
    if (n >= 20) {
      str += `${tens[Math.floor(n / 10)]} `;
      n %= 10;
    }
    if (n > 0) {
      str += `${units[n]} `;
    }
    return str.trim();
  };

  const integerPart = Math.floor(Math.abs(num));
  const cents = Math.round((Math.abs(num) - integerPart) * 100);

  if (integerPart === 0 && cents === 0) return `Zero ${currency} Only`;

  let words = '';
  let temp = integerPart;

  if (temp >= 1_000_000_000) {
    words += `${convertChunk(Math.floor(temp / 1_000_000_000))} Billion `;
    temp %= 1_000_000_000;
  }
  if (temp >= 1_000_000) {
    words += `${convertChunk(Math.floor(temp / 1_000_000))} Million `;
    temp %= 1_000_000;
  }
  if (temp >= 1_000) {
    words += `${convertChunk(Math.floor(temp / 1_000))} Thousand `;
    temp %= 1_000;
  }
  if (temp > 0) {
    words += convertChunk(temp);
  }

  words = words.trim();
  if (!words) words = 'Zero';

  let result = `${words} ${currency}`;
  if (cents > 0) {
    result += ` and ${cents.toString().padStart(2, '0')}/100`;
  }
  result += ' Only';

  return result;
}
