/**
 * Expenses and invoices for the operator app — the same endpoints the web dashboard's Finance
 * pages use (/expenses, /invoices). Money comes back from Prisma as Decimal strings, so every
 * amount is turned into a number here and the screens never see a string.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import { ApiProblem } from '../costs/costsApi';

const CLIENT = { headers: { 'X-Client': 'operator-app' } };
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const nn = (v: unknown) => (v == null || v === '' ? null : Number(v));
const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(err?.code ?? 'ERROR', err?.message ?? e?.message ?? 'Something went wrong. Try again.');
};
const list = (data: any): any[] => (Array.isArray(data?.data) ? data.data : Array.isArray(data?.data?.data) ? data.data.data : []);

/* ───────────────────────────── Expenses ───────────────────────────── */

export interface Expense {
  id: string;
  ref_id: string | null;
  category: string;
  /** 'Paid' | 'Pending' */
  status: string;
  amount: number;
  vat_amount: number;
  currency: string;
  expense_date: string;
  payee: string | null;
  description: string | null;
  payment_method: string | null;
  paymentAccountId: string | null;
  bill_issued_date: string | null;
  bill_paid_date: string | null;
  receipt_url: string | null;
  entered_via: string | null;
  ledger_posted?: boolean;
  fuel_litres: number | null;
  station: string | null;
  createdAt: string;
  driver: { id: string; first_name: string | null; last_name: string | null; ref_id: string | null } | null;
  vehicle: { id: string; plate_number: string; ref_id: string | null } | null;
  trip: { id: string; ref_id: string | null; status: string } | null;
}

export interface ExpenseSummary {
  count: number;
  total: number;
  paid: number;
  pending: number;
  pending_count: number;
  by_category: { category: string; amount: number; count: number }[];
  linked: { trip: number; vehicle: number; driver: number; overhead: number };
  top_payees: { payee: string; amount: number; count: number }[];
  previous_total: number | null;
}

/** What POST /expenses/scan-receipt read off a receipt photo (nulls where it couldn't read). */
export interface ReceiptRead {
  total_amount: number | null;
  vat_amount: number | null;
  vendor: string | null;
  date: string | null;
  invoice_number: string | null;
  vendor_vat_number: string | null;
  category: string | null;
  description: string | null;
}

export interface ExpenseQuery {
  date_from?: string;
  date_to?: string;
  status?: string;
  category?: string;
  search?: string;
}

export interface ExpenseInput {
  category: string;
  status: 'Paid' | 'Pending';
  amount: number;
  vat_amount?: number;
  expense_date: string;
  payee?: string | null;
  description?: string | null;
  payment_method?: string | null;
  payment_account_id?: string | null;
  trip_id?: string | null;
  vehicle_id?: string | null;
  driver_id?: string | null;
  bill_issued_date?: string | null;
  bill_paid_date?: string | null;
  receipt_url?: string | null;
}

const toExpense = (e: any): Expense => ({
  ...e,
  amount: n(e.amount),
  vat_amount: n(e.vat_amount),
  fuel_litres: nn(e.fuel_litres),
  driver: e.driver ?? null,
  vehicle: e.vehicle ?? null,
  trip: e.trip ?? null,
});

const clean = (q: Record<string, unknown>) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '' && v !== 'All'));

/* ───────────────────────────── Invoices ───────────────────────────── */

export type InvoiceStatus = 'Draft' | 'Issued' | 'PartiallyPaid' | 'Paid' | 'Void';

export interface InvoiceRow {
  id: string;
  ref_id: string | null;
  status: InvoiceStatus;
  currency: string;
  invoice_date: string;
  due_date: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  customerId: string;
  customer: { id: string; name: string; logo_url?: string | null } | null;
  createdAt: string;
}

export interface InvoiceLine {
  id: string;
  tripId: string | null;
  /** The trip's extra charge this line bills (waiting, labour, extra stop…); null on the trip's own line. */
  tripChargeId?: string | null;
  description: string;
  quantity: number;
  rate: number;
  discount_pct: number;
  amount: number;
  tax_rate: number;
  tax_amount: number;
  trip: { id: string; ref_id: string | null; vehicle_type: string | null; awb_number: string | null; actual_start: string | null } | null;
}

export type InvoiceStyle = 'TRIPS' | 'MONTHLY' | 'EACH';
export type LayoutOptions = Record<string, { trucks?: number; price?: number }>;
/** One row of the invoice as printed. */
export interface PrintedRow {
  date: string | null; description: string; awb: string | null; quantity: number; rate: number; amount: number; tax_rate: number; tax_amount: number;
  charge: boolean; trips: { id: string; ref: string; day: string | null }[];
}
/** What the ticked trips print as; totals are of the trips only. */
export interface InvoiceLayout {
  style: InvoiceStyle;
  groups: { key: string; label: string; billed: number; amount: number }[];
  rows: { description: string; quantity: number; rate: number; amount: number; trips: number }[];
  totals: { subtotal: number; tax_amount: number };
}

export interface InvoicePayment {
  id: string;
  amount: number;
  payment_date: string;
  payment_method: string | null;
  reference: string | null;
  account: { id: string; account_code: string; name: string } | null;
}

export interface InvoiceDetail extends InvoiceRow {
  tax_rate: number;
  credited_amount: number;
  notes: string | null;
  po_number: string | null;
  /** ZATCA e-invoicing: CLEARED | REPORTED | REJECTED, null when not sent. */
  zatca_status: string | null;
  zatca_messages: string[] | null;
  zatca_icv: number | null;
  terms: string | null;
  customer: (InvoiceRow['customer'] & { payment_terms?: string | null; whatsapp_number?: string | null; contact_phone?: string | null }) | null;
  lines: InvoiceLine[];
  /** The invoice as printed: what the screens show. */
  rows: PrintedRow[];
  line_style: InvoiceStyle | null;
  payments: InvoicePayment[];
}

export interface InvoiceSummary {
  counts: { all: number; Draft: number; unpaid: number; overdue: number; Paid: number; Void: number };
  unpaid_balance: number;
  overdue_balance: number;
  paid_this_month: number;
  payments_this_month: number;
}

export interface UnbilledCustomer { customer_id: string; customer_name: string; payment_terms: string | null; trip_ids: string[]; amount: number; missing_amount: number }
export interface Unbilled { customers: UnbilledCustomer[]; trip_count: number; amount: number; missing_amount_count: number }

export interface InvoiceActivity { id: string; action: string; at: string; by: string | null; details: { channel?: string; amount?: number; ref_id?: string } }

export interface BillableTrip {
  id: string;
  ref_id: string | null;
  billing_amount: number;
  vehicle_type: string | null;
  origin: string | null;
  destination: string | null;
  planned_start: string | null;
  actual_end: string | null;
  invoiceId: string | null;
  plate: string | null;
  /** "Ahmed Khan" — the trip's driver, when the list sends it. */
  driver: string | null;
  /** Extra charges on the trip (waiting, labour, extra stops…): billed with it unless left off. */
  charges: TripChargeRow[];
}

export interface TripChargeRow { id: string; charge_type: string; unit: string | null; quantity: number; rate: number; amount: number }

export interface NewLine { tripId?: string | null; /** Job-order work this line bills (kept through edits). */ jobOrderWorkId?: string | null; description: string; quantity: number; rate: number; discount_pct?: number; tax_rate?: number }
export interface InvoiceInput {
  customerId: string;
  invoice_date: string;
  due_date: string | null;
  tax_rate: number;
  currency?: string;
  tripIds: string[];
  /** Extra charges left off this invoice, by trip (every charge of a ticked trip is billed otherwise). */
  tripOptions?: Record<string, { exclude_charges?: string[] }>;
  lines: NewLine[];
  line_style?: InvoiceStyle;
  notes?: string | null;
  terms?: string | null;
  po_number?: string | null;
}

const toInvoice = (i: any): InvoiceRow => ({
  ...i,
  subtotal: n(i.subtotal),
  tax_amount: n(i.tax_amount),
  total_amount: n(i.total_amount),
  paid_amount: n(i.paid_amount),
  balance_due: i.balance_due == null ? n(i.total_amount) : n(i.balance_due),
  currency: i.currency || 'SAR',
});

export const isOverdue = (i: Pick<InvoiceRow, 'status' | 'due_date' | 'balance_due'>, now = Date.now()) => {
  if (!(i.status === 'Issued' || i.status === 'PartiallyPaid') || !i.due_date || i.balance_due <= 0) return false;
  // Due today is not overdue (the API's rule: a due date before today's midnight UTC).
  return i.due_date.slice(0, 10) < new Date(now).toISOString().slice(0, 10);
};

/* ───────────────────────────── API ───────────────────────────── */

export const financeApi = {
  async expenses(q: ExpenseQuery): Promise<Expense[]> {
    const { data } = await api.get('/expenses', { params: clean({ ...q, per_page: 300 }) });
    return list(data).map(toExpense);
  },
  async expenseSummary(q: ExpenseQuery): Promise<ExpenseSummary> {
    const { data } = await api.get('/expenses/summary', { params: clean({ ...q }) });
    return data.data as ExpenseSummary;
  },
  async expense(id: string): Promise<Expense> {
    const { data } = await api.get(`/expenses/${id}`);
    return toExpense(data.data);
  },
  async createExpense(body: ExpenseInput): Promise<Expense & { ledgerOk: boolean }> {
    try {
      const { data } = await api.post('/expenses', body, CLIENT);
      return { ...toExpense(data.data), ledgerOk: data.data?.ledger_posted !== false };
    } catch (e) { return problem(e); }
  },
  async updateExpense(id: string, body: Partial<ExpenseInput>): Promise<Expense> {
    try { const { data } = await api.patch(`/expenses/${id}`, body, CLIENT); return toExpense(data.data); } catch (e) { return problem(e); }
  },
  async deleteExpense(id: string): Promise<void> {
    try { await api.delete(`/expenses/${id}`); } catch (e) { problem(e); }
  },
  /** Reads an uploaded receipt photo with AI (fills a new expense; saves nothing). */
  async scanReceipt(receiptUrl: string): Promise<ReceiptRead> {
    try { const { data } = await api.post('/expenses/scan-receipt', { receipt_url: receiptUrl }, { timeout: 60_000 }); return data.data; } catch (e) { return problem(e); }
  },
  async recentTrips(): Promise<BillableTrip[]> {
    const { data } = await api.get('/trips', { params: { per_page: 80, lite: 'true' } });
    return list(data).map(toTrip);
  },

  async invoices(q: { status?: string; search?: string }): Promise<InvoiceRow[]> {
    const { data } = await api.get('/invoices', { params: clean({ status: q.status === 'all' ? undefined : q.status, search: q.search, per_page: 200 }) });
    return list(data).map(toInvoice);
  },
  async invoiceSummary(): Promise<InvoiceSummary> {
    const { data } = await api.get('/invoices/summary');
    return data.data as InvoiceSummary;
  },
  async unbilled(): Promise<Unbilled> {
    const { data } = await api.get('/invoices/unbilled-trips');
    return data.data as Unbilled;
  },
  async invoice(id: string): Promise<InvoiceDetail> {
    const { data } = await api.get(`/invoices/${id}`);
    const i = data.data;
    return {
      ...(toInvoice(i) as any),
      tax_rate: n(i.tax_rate),
      credited_amount: n(i.credited_amount),
      lines: (i.lines ?? []).map((l: any) => ({ ...l, quantity: n(l.quantity), rate: n(l.rate), discount_pct: n(l.discount_pct), amount: n(l.amount), tax_rate: n(l.tax_rate), tax_amount: n(l.tax_amount), trip: l.trip ?? null })),
      rows: i.rows ?? (i.lines ?? []).map((l: any) => ({ date: null, description: l.description, awb: l.trip?.awb_number ?? null, quantity: n(l.quantity), rate: n(l.rate), amount: n(l.amount), tax_rate: n(l.tax_rate), tax_amount: n(l.tax_amount), charge: !!l.tripChargeId, trips: l.trip ? [{ id: l.trip.id, ref: l.trip.ref_id ?? 'Trip', day: null }] : [] })),
      payments: (i.payments ?? []).map((p: any) => ({ ...p, amount: n(p.amount), account: p.account ?? null })),
    };
  },
  async activity(id: string): Promise<InvoiceActivity[]> {
    const { data } = await api.get(`/invoices/${id}/activity`);
    return (data.data ?? []) as InvoiceActivity[];
  },
  /** The tax invoice PDF in the company's own layout, saved to the cache and handed to the share sheet. */
  async shareTaxInvoicePdf(id: string, number: string | null): Promise<void> {
    await sharePdf(() => api.get(`/invoices/${id}/pdf`, { responseType: 'arraybuffer', timeout: 90_000 }), `tax-invoice-${number ?? 'draft'}`, 'Send tax invoice');
  },
  async logSent(id: string, channel: 'whatsapp' | 'copy'): Promise<void> {
    await api.post(`/invoices/${id}/activity`, { action: 'SENT', channel }).catch(() => undefined);
  },
  /** Completed trips of one customer that are not on an invoice yet (or are on this draft). */
  async billableTrips(customerId: string, draftId?: string | null): Promise<BillableTrip[]> {
    // Every page, not just the newest 200: a customer with more lost the rest silently
    // (simulation test, 30 Nov). `unbilled` makes the server leave out billed trips; a
    // server without it ignores it, and the filter below still applies.
    const PER_PAGE = 200;
    const all: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const { data } = await api.get('/trips', {
        params: { customer_id: customerId, status: 'Completed', per_page: PER_PAGE, page, lite: 'true', unbilled: 'true', ...(draftId ? { invoice_id: draftId } : {}) },
      });
      const rows = list(data);
      all.push(...rows);
      const pages = Number(data?.meta?.total_pages);
      if (rows.length < PER_PAGE || (Number.isFinite(pages) && page >= pages)) break;
    }
    return all.map(toTrip).filter((t) => !t.invoiceId || t.invoiceId === draftId);
  },
  /** The rows the ticked trips would print as; saves nothing. */
  async layout(body: { customerId: string; invoiceId?: string; tripIds: string[]; tax_rate: number; line_style?: InvoiceStyle }): Promise<InvoiceLayout> {
    try { const { data } = await api.post('/invoices/layout', body); return data.data as InvoiceLayout; } catch (e) { return problem(e); }
  },
  async createDraft(body: InvoiceInput): Promise<InvoiceRow> {
    try { const { data } = await api.post('/invoices', body); return toInvoice(data.data); } catch (e) { return problem(e); }
  },
  async updateDraft(id: string, body: Omit<InvoiceInput, 'customerId'>): Promise<InvoiceRow> {
    try { const { data } = await api.patch(`/invoices/${id}`, body); return toInvoice(data.data); } catch (e) { return problem(e); }
  },
  async deleteDraft(id: string): Promise<void> {
    try { await api.delete(`/invoices/${id}`); } catch (e) { problem(e); }
  },
  /** The accounts issuing an invoice posts to; issuing fails until receivable + revenue (and VAT output with VAT) are set. */
  async invoiceLedgerSetup(): Promise<{ receivable_account_id: string | null; revenue_account_id: string | null; vat_output_account_id: string | null }> {
    const { data } = await api.get('/invoices/ledger/setup');
    return data.data;
  },
  async issue(id: string): Promise<void> {
    try { await api.post(`/invoices/${id}/issue`); } catch (e) { problem(e); }
  },
  async voidInvoice(id: string): Promise<void> {
    try { await api.post(`/invoices/${id}/void`); } catch (e) { problem(e); }
  },
  async recordPayment(id: string, body: { amount: number; accountId: string; payment_date: string; payment_method?: string | null; reference?: string | null }): Promise<void> {
    try { await api.post(`/invoices/${id}/payments`, body); } catch (e) { problem(e); }
  },
};

/** A stop's place name (typed text, or the saved place it was picked from). */
const stopName = (st: any): string | null => st?.location_name || st?.location?.name || null;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const v = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out.push(B64[(v >> 18) & 63] + B64[(v >> 12) & 63] + (i + 1 < b.length ? B64[(v >> 6) & 63] : '=') + (i + 2 < b.length ? B64[v & 63] : '='));
  }
  return out.join('');
}

/** Same path as the quotation PDFs: fetch signed in, write to the cache, open the share sheet. */
async function sharePdf(request: () => Promise<{ data: unknown }>, fileName: string, dialogTitle: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const FileSystem = require('expo-file-system/legacy');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing');
  let data: ArrayBuffer;
  try { data = (await request()).data as ArrayBuffer; } catch (e) { return problem(e); }
  const safe = fileName.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'invoice';
  // A fresh name each time, so an older copy is never sent.
  const target = `${FileSystem.cacheDirectory}${safe}-${Date.now()}.pdf`;
  await FileSystem.writeAsStringAsync(target, toBase64(data), { encoding: FileSystem.EncodingType.Base64 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(target, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
}

function toTrip(t: any): BillableTrip {
  // Trips have no origin / destination columns: the route is the first and last stop.
  const stops: any[] = Array.isArray(t.stops) ? t.stops : [];
  return {
    id: t.id,
    ref_id: t.ref_id ?? null,
    billing_amount: n(t.billing_amount),
    vehicle_type: t.vehicle_type ?? null,
    origin: stopName(stops[0]),
    destination: stops.length > 1 ? stopName(stops[stops.length - 1]) : null,
    planned_start: t.planned_start ?? null,
    actual_end: t.actual_end ?? null,
    invoiceId: t.invoiceId ?? null,
    plate: t.vehicle?.plate_number ?? null,
    driver: t.driver ? [t.driver.first_name, t.driver.last_name].filter(Boolean).join(' ') || null : null,
    charges: (Array.isArray(t.charges) ? t.charges : [])
      .map((c: any) => ({ id: c.id, charge_type: c.charge_type || 'Extra charge', unit: c.unit ?? null, quantity: n(c.quantity), rate: n(c.rate), amount: n(c.amount) }))
      .filter((c: TripChargeRow) => c.amount > 0),
  };
}
