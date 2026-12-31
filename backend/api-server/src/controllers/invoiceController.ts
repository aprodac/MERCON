import { Request, Response } from 'express';
import { z } from 'zod';
import { normalizeBillingTypeToken } from '@mercon/shared-types';
import { prisma } from '../db';
import { deploymentTimezone } from '../services/sameDayTrips';
import { generateRefId } from '../utils/refId';
import { logger } from '../utils/logger';
import { linkInlineImage } from '../services/inlineImages';
import { checkInvoiceIssuable, issueInvoice, recordInvoicePayment, voidInvoice } from '../utils/invoiceEngine';
import { reverseInvoicePayment } from '../utils/paymentReversal';
import { applyCreditNote, issueCreditNote, refundCreditNote, removeCreditApplication, voidCreditNote, voidRefund } from '../utils/creditNoteEngine';
import { AccountingError } from '../utils/accountingEngine';
import { logAuditEvent } from '../services/auditService';
import { baseInvoiceWhere, invoiceOrderBy, invoiceWhere, statusWhere } from '../utils/invoiceQuery';
import { invoiceTotals, lineAmounts, type LineAmounts } from '../utils/invoiceMath';
import { invoicePeriods, NO_TRIPS } from '../utils/invoicePeriod';
import { withDetails } from '../utils/invoiceLineText';
import { specsText, type SpecValue } from '../services/jobOrders/catalogue';
import { renderTaxInvoicePdf } from '../services/taxInvoicePdf';
import { renderVoucherPdf } from '../services/voucherPdf';
import { dashDay } from '../services/letterheadKit';
import { loadCompanyLetterhead, loadPrintedBanks, pdfHeaders, printedCustomer } from '../services/companyLetterhead';
import { alreadyBilled, dayIn, loadPrintedRows, rowTripSelect, toRowTrip } from '../services/invoiceRows';
import { asInvoiceStyle, autoStyle, INVOICE_STYLES, planRows, qtyRate, rowLabel, round2, type InvoiceStyle, type PlannedLine, type RowGroup, type RowOptions } from '../utils/invoiceRows';
import { submitCreditNoteToZatca, submitInvoiceToZatca, ZatcaRejectedError } from '../services/zatca/einvoicing';
import { ZatcaApiError } from '../services/zatca/zatcaApi';

/** ZATCA said no (or couldn't be reached): 422 with ZATCA's own messages, readable in the apps. */
function sendZatcaError(res: Response, err: unknown): boolean {
  if (err instanceof ZatcaRejectedError) {
    res.status(422).json({ success: false, error: { code: 'ZATCA_REJECTED', message: err.message, details: err.messages } });
    return true;
  }
  if (err instanceof ZatcaApiError) {
    res.status(422).json({ success: false, error: { code: 'ZATCA_UNREACHABLE', message: `ZATCA did not answer, so the invoice was not issued: ${err.message}` } });
    return true;
  }
  return false;
}

/** A document ZATCA has cleared or reported can't change; corrections go through a credit note. */
const zatcaLocked = (s: string | null | undefined) => s === 'CLEARED' || s === 'REPORTED';

/** Next invoice number from the Settings numbering (prefix, padding, optional year, starting number). */
export const nextInvoiceRefId = async () => {
  const settings = await prisma.settings.findUnique({
    where: { id: 'singleton' },
    select: { invoicePrefix: true, invoiceNumberPadding: true, invoiceNumberYearly: true, invoiceNumberStart: true },
  });
  return generateRefId(
    (settings?.invoicePrefix || 'INV').trim(),
    () => prisma.invoice.findMany({ select: { ref_id: true } }),
    { padLength: settings?.invoiceNumberPadding ?? 4, year: settings?.invoiceNumberYearly ?? false, startAt: settings?.invoiceNumberStart ?? 1 },
  );
};

/** The number at the end of an invoice ref: "INV-0209" → 209, "INV-2027-0012" → 12. */
const refNumber = (ref: string | null) => Number(/(\d+)$/.exec(ref ?? '')?.[1] ?? NaN);

/**
 * GET /invoices/numbering: the number the next invoice gets, and the drafts that keep a lower one
 * (a draft is numbered when it is created, so moving the start does not change it).
 */
export const getInvoiceNumbering = async (_req: Request, res: Response) => {
  try {
    const next = await nextInvoiceRefId();
    const nextNumber = refNumber(next);
    const stem = next.slice(0, next.length - String(next.match(/\d+$/)?.[0] ?? '').length);
    const drafts = await prisma.invoice.findMany({ where: { status: 'Draft', ref_id: { startsWith: stem } }, select: { ref_id: true }, orderBy: { ref_id: 'asc' } });
    res.json({
      success: true,
      data: { next_ref: next, next_number: nextNumber, prefix: stem, lower_drafts: drafts.map((d) => d.ref_id!).filter((r) => refNumber(r) < nextNumber) },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to read invoice numbering');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const numberingSchema = z.object({ next_number: z.number().int('Use a whole number').min(1, 'Use 1 or more').max(9_999_999, 'That number is too long') });

/**
 * PUT /invoices/numbering (Admin): the number the next invoice gets. Numbers never go back: it must
 * be free, and above every invoice already issued, paid or void.
 */
export const updateInvoiceNumbering = async (req: Request, res: Response) => {
  try {
    const parsed = numberingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const wanted = parsed.data.next_number;
    const before = await nextInvoiceRefId();
    const stem = before.replace(/\d+$/, '');
    const existing = (await prisma.invoice.findMany({ where: { ref_id: { startsWith: stem } }, select: { ref_id: true, status: true } }))
      .filter((i) => /^\d+$/.test(i.ref_id!.slice(stem.length)));
    const taken = existing.find((i) => refNumber(i.ref_id) === wanted);
    const last = existing.filter((i) => i.status !== 'Draft').sort((a, b) => refNumber(b.ref_id) - refNumber(a.ref_id))[0];
    // Saving the number already shown changes nothing, so it is always fine.
    const problem = refNumber(before) === wanted ? null
      : taken ? `${taken.ref_id} already exists. Use a number that is free.`
      : last && wanted < refNumber(last.ref_id) ? `${last.ref_id} is already issued, so the next number must be higher.`
      : null;
    if (problem) return res.status(409).json({ success: false, error: { code: 'NUMBER_TAKEN', message: problem } });

    await prisma.settings.update({ where: { id: 'singleton' }, data: { invoiceNumberStart: wanted, updated_by: (req as any).user?.id } });
    await logAuditEvent({ req, action: 'INVOICE_NUMBERING_CHANGED', entityType: 'Settings', entityId: 'singleton', metadata: { from: before, next_number: wanted } });
    return getInvoiceNumbering(req, res);
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to save invoice numbering');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** A stored invoice line: description, trip or job-order work, plus the computed amounts. */
type StoredLine = LineAmounts & { tripId: string | null; jobOrderWorkId?: string | null; tripChargeId?: string | null; description: string; row_no?: number | null; row_label?: string | null; row_qty?: number | null };

/**
 * Per-trip overrides sent with `tripIds`: VAT (e.g. 0% on an international trip), a discount, and
 * extra charges to leave off this invoice (every charge is billed unless its id is listed).
 */
type TripOptions = Record<string, { tax_rate?: number; discount_pct?: number; exclude_charges?: string[] }>;

/** One extra charge's line text: "Waiting / Labor (per hour) — TRP-0012". */
export function chargeLineDescription(c: { charge_type: string; unit?: string | null }, tripRef: string): string {
  const unit = c.unit?.trim();
  return `${c.charge_type.trim() || 'Extra charge'}${unit ? ` (${unit})` : ''} — ${tripRef}`;
}

/**
 * Quantity and rate for a charge line. The stored amount can be overridden at settlement, so
 * quantity × rate is only used when it still gives that amount; otherwise one unit at the amount.
 */
export function chargeLineQuantityRate(c: { quantity: number; rate: number | string | { toString(): string }; amount: number | string | { toString(): string } }) {
  const quantity = Number(c.quantity);
  const rate = Number(c.rate);
  const amount = Number(c.amount);
  if (quantity > 0 && Math.abs(Math.round(quantity * rate * 100) / 100 - amount) < 0.005) return { quantity, rate };
  return { quantity: 1, rate: amount };
}

/**
 * Invoice lines for the selected trips: the rate is always the trip's billing amount (never taken
 * from the browser); VAT is the invoice's default unless the trip has an override.
 */
export async function populateLinesFromTrips(tripIds: string[], defaultTaxRate = 0, options: TripOptions = {}): Promise<StoredLine[]> {
  return (await linesFromTrips(tripIds, defaultTaxRate, options)).lines;
}

/** How the trips go on the invoice's rows: the style (null = by the trips) and what was typed per quotation. */
interface RowLayout { style: InvoiceStyle | null; options: RowOptions; invoiceId: string | null }

/** The lines, and with a `layout` the printed row of each trip (utils/invoiceRows.ts). */
async function linesFromTrips(tripIds: string[], defaultTaxRate: number, options: TripOptions = {}, layout?: RowLayout): Promise<{ lines: StoredLine[]; style: InvoiceStyle | null; groups: RowGroup[] }> {
  if (!tripIds || tripIds.length === 0) return { lines: [], style: layout?.style ?? null, groups: [] };

  const trips = await prisma.trip.findMany({
    where: { id: { in: tripIds } },
    select: {
      ...rowTripSelect,
      billing_amount: true,
      // Job orders: the answers to the catalogue type's questions go on the line too
      jobOrderLine: { select: { specs: true } },
      // Extra charges (waiting, labour, extra stops…) are billed as lines of their own
      charges: { orderBy: { createdAt: 'asc' } },
    },
  });

  const lines: StoredLine[] = [];
  const day = dayIn(await deploymentTimezone());
  const rowTrips = new Map(trips.map((t) => [t.id, toRowTrip(t, day)]));
  /** The company's own wording from the quotation ("10 TON RUH TO JED (MONTHLY)"); the old text when no route is known. */
  const describe = (trip: (typeof trips)[number]) =>
    withDetails(
      rowLabel(rowTrips.get(trip.id)!) ?? `Freight Service: Trip ${trip.ref_id || trip.id.slice(0, 8)} (${trip.vehicle_type || 'Standard'})`,
      specsText(trip.jobOrderLine?.specs as unknown as SpecValue[] | null, { forInvoice: true }),
    );

  const planned = new Map<string, PlannedLine>();
  let style: InvoiceStyle | null = null;
  let groups: RowGroup[] = [];
  if (layout) {
    const items = trips.map((t) => {
      const row = rowTrips.get(t.id)!;
      // Order trips carry the customer's own answers, so each keeps its row
      if (t.jobOrderLineId) row.ownText = describe(t);
      const o = options[t.id] ?? {};
      return { trip: row, ...pickMoney(lineAmounts({ quantity: 1, rate: Number(t.billing_amount) || 0, discount_pct: o.discount_pct, tax_rate: o.tax_rate ?? defaultTaxRate })) };
    });
    style = layout.style ?? autoStyle(items.map((i) => i.trip));
    const plan = planRows(items, style, layout.options, style === 'MONTHLY' ? await alreadyBilled(items.map((i) => i.trip), layout.invoiceId, day) : undefined);
    plan.lines.forEach((p) => planned.set(p.tripId, p));
    groups = plan.groups;
  }

  for (const trip of trips) {
    const o = options[trip.id] ?? {};
    const p = planned.get(trip.id);
    lines.push({
      tripId: trip.id,
      ...(p
        ? { description: p.row_label, quantity: 1, rate: p.rate, discount_pct: p.discount_pct, amount: p.amount, tax_rate: p.tax_rate, tax_amount: p.tax_amount, row_no: p.row_no, row_label: p.row_label, row_qty: p.row_qty }
        : { description: describe(trip), ...lineAmounts({ quantity: 1, rate: Number(trip.billing_amount) || 0, discount_pct: o.discount_pct, tax_rate: o.tax_rate ?? defaultTaxRate }) }),
    });

    // Each extra charge on its own line under the trip, at the trip's VAT rate (no discount: the
    // discount is on the freight). A charge listed in exclude_charges stays off this invoice.
    const excluded = new Set(o.exclude_charges ?? []);
    for (const c of trip.charges) {
      if (excluded.has(c.id) || !(Number(c.amount) > 0)) continue;
      lines.push({
        tripId: trip.id,
        tripChargeId: c.id,
        description: chargeLineDescription(c, trip.ref_id || `Trip ${trip.id.slice(0, 8)}`),
        ...lineAmounts({ ...chargeLineQuantityRate(c), tax_rate: o.tax_rate ?? defaultTaxRate }),
      });
    }
  }

  return { lines, style, groups };
}

const pickMoney = (a: LineAmounts) => ({ rate: a.rate, discount_pct: a.discount_pct, tax_rate: a.tax_rate });

/** New VAT on saved lines: worked out per printed row, as when they were made. */
function reRate<T extends StoredLine>(lines: T[]): T[] {
  const done = new Map<number, { net: number; tax: number }>();
  return lines.map((l) => {
    if (l.row_no == null || l.tripChargeId) return l;
    const d = done.get(l.row_no) ?? { net: 0, tax: 0 };
    const net = round2(d.net + l.amount);
    const tax = round2((net * l.tax_rate) / 100);
    done.set(l.row_no, { net, tax });
    return { ...l, tax_amount: round2(tax - d.tax) };
  });
}

/** Manual lines as sent, recomputed on the server (VAT defaults to the invoice's rate). */
function manualLines(lines: z.infer<typeof invoiceLineSchema>[] | undefined, defaultTaxRate: number): StoredLine[] {
  return (lines ?? []).map((l) => ({
    tripId: l.tripId || null,
    // Kept through edits so job-order work on a draft is never billed twice
    jobOrderWorkId: l.jobOrderWorkId || null,
    description: l.description,
    ...lineAmounts({ quantity: l.quantity, rate: l.rate, discount_pct: l.discount_pct, tax_rate: l.tax_rate ?? defaultTaxRate }),
  }));
}

const lineCreate = (l: StoredLine) => ({
  tripId: l.tripId,
  jobOrderWorkId: l.jobOrderWorkId ?? null,
  tripChargeId: l.tripChargeId ?? null,
  description: l.description,
  quantity: l.quantity,
  rate: l.rate,
  discount_pct: l.discount_pct,
  amount: l.amount,
  tax_rate: l.tax_rate,
  tax_amount: l.tax_amount,
  row_no: l.row_no ?? null,
  row_label: l.row_label ?? null,
  row_qty: l.row_qty ?? null,
});

const pct = z.number().min(0).max(100);

const invoiceLineSchema = z.object({
  tripId: z.string().uuid().nullable().optional(),
  /** Job-order equipment / manpower work the line bills (set by the order page; send it back unchanged). */
  jobOrderWorkId: z.string().uuid().nullable().optional(),
  description: z.string().min(1, 'Line description is required'),
  quantity: z.number().positive().default(1),
  rate: z.number().min(0, 'Rate cannot be negative'),
  /** Ignored: recomputed from quantity, rate and discount. Accepted for older clients. */
  amount: z.number().min(0, 'Amount cannot be negative').optional(),
  discount_pct: pct.optional(),
  /** Defaults to the invoice's VAT rate. */
  tax_rate: pct.optional(),
});

const tripOptionsSchema = z
  .record(z.string().uuid(), z.object({ tax_rate: pct.optional(), discount_pct: pct.optional(), exclude_charges: z.array(z.string().uuid()).max(200).optional() }))
  .optional();
const textField = z.string().max(4000).nullable().optional();
const lineStyle = z.enum(INVOICE_STYLES).optional();
const lineOptions = z
  .record(z.string().regex(/^[0-9a-f-]{36}\|\d{4}-\d{2}$/i), z.object({ trucks: z.number().int().min(1).max(200).optional(), price: z.number().min(0).max(10_000_000).optional() }))
  .optional();

const createInvoiceSchema = z.object({
  customerId: z.string().uuid('Invalid customer ID'),
  invoice_date: z.string().min(1, 'Invoice date is required'),
  due_date: z.string().nullable().optional(),
  tax_rate: z.number().min(0).max(100).default(0),
  currency: z.string().default('SAR'),
  tripIds: z.array(z.string().uuid()).optional(),
  tripOptions: tripOptionsSchema,
  /** How the trips are printed; left out: the customer's own way. Trucks / monthly price per quotation month. */
  line_style: lineStyle,
  line_options: lineOptions,
  lines: z.array(invoiceLineSchema).optional(),
  notes: textField,
  terms: textField,
  po_number: z.string().trim().max(100).nullable().optional(),
});

const updateInvoiceSchema = z.object({
  invoice_date: z.string().optional(),
  due_date: z.string().nullable().optional(),
  tax_rate: z.number().min(0).max(100).optional(),
  currency: z.string().optional(),
  /** Trips to bill; their lines are rebuilt from the trips, as on create. Sent with `lines` (manual lines only). */
  tripIds: z.array(z.string().uuid()).optional(),
  tripOptions: tripOptionsSchema,
  /** How the trips are printed; left out: the customer's own way. Trucks / monthly price per quotation month. */
  line_style: lineStyle,
  line_options: lineOptions,
  lines: z.array(invoiceLineSchema).optional(),
  notes: textField,
  terms: textField,
  po_number: z.string().trim().max(100).nullable().optional(),
});

const paymentSchema = z.object({
  amount: z.number().positive('Payment amount must be greater than 0'),
  payment_date: z.string().min(1, 'Payment date is required'),
  accountId: z.string().uuid('Invalid account ID'),
  payment_method: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
});

/**
 * List invoices with filters
 */
export const getInvoices = async (req: Request, res: Response) => {
  try {
    const { page = '1', per_page = '50', sort } = req.query;

    const pageNumber = Math.max(1, parseInt(page as string) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(per_page as string) || 50));
    const skip = (pageNumber - 1) * limit;

    const whereClause = invoiceWhere(req.query);

    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({
        where: whereClause,
        include: {
          customer: { select: { id: true, name: true, contact_phone: true, whatsapp_number: true, payment_terms: true, logo_url: true } },
          _count: { select: { lines: true, payments: true, trips: true } },
        },
        orderBy: invoiceOrderBy(sort, req.query.status),
        skip,
        take: limit,
      }),
      prisma.invoice.count({ where: whereClause }),
    ]);
    // Logos are stored inline (base64): send each as a cacheable link
    invoices.forEach((i) => linkInlineImage(i.customer, 'customer'));
    const periods = await invoicePeriods(invoices.map((i) => i.id));

    return res.json({
      success: true,
      data: invoices.map((i) => ({ ...i, ...(periods.get(i.id) ?? NO_TRIPS) })),
      pagination: {
        page: pageNumber,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to fetch invoices');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Counts and totals for the invoice list's summary row and status tabs. Honours the same customer,
 * date and search filters as the list, so the tab counts match what the tabs will show.
 */
export const getInvoiceSummary = async (req: Request, res: Response) => {
  try {
    const base = baseInvoiceWhere(req.query);
    const now = new Date();
    const count = (status: string) => prisma.invoice.count({ where: { ...base, ...statusWhere(status, now) } });
    const balance = (status: string) =>
      prisma.invoice.aggregate({ where: { ...base, ...statusWhere(status, now) }, _sum: { balance_due: true } });

    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const paymentWhere: Record<string, any> = { payment_date: { gte: monthStart }, invoice: { status: { not: 'Void' } } };
    if (base.customerId) paymentWhere.invoice.customerId = base.customerId;

    const [all, draft, unpaid, overdue, paid, voided, unpaidSum, overdueSum, paidThisMonth] = await Promise.all([
      count('all'),
      count('Draft'),
      count('unpaid'),
      count('overdue'),
      count('Paid'),
      count('Void'),
      balance('unpaid'),
      balance('overdue'),
      prisma.invoicePayment.aggregate({ where: paymentWhere, _sum: { amount: true }, _count: { _all: true } }),
    ]);

    return res.json({
      success: true,
      data: {
        counts: { all, Draft: draft, unpaid, overdue, Paid: paid, Void: voided },
        unpaid_balance: Number(unpaidSum._sum.balance_due ?? 0),
        overdue_balance: Number(overdueSum._sum.balance_due ?? 0),
        paid_this_month: Number(paidThisMonth._sum.amount ?? 0),
        payments_this_month: paidThisMonth._count._all,
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to build invoice summary');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Completed trips that are not on any invoice yet (issued or draft), grouped by customer —
 * the "ready to bill" queue. `groups` splits a customer's trips by the month they loaded in (the date
 * printed on the invoice) and by monthly-contract or extra work, so one month can be billed at a time.
 */
export const getUnbilledTrips = async (_req: Request, res: Response) => {
  try {
    const trips = await prisma.trip.findMany({
      where: {
        status: 'Completed',
        invoiceId: null,
        deletedAt: null,
        invoiceLines: { none: { invoice: { status: { not: 'Void' } } } },
      },
      select: {
        id: true,
        ref_id: true,
        billing_amount: true,
        customerId: true,
        customer: { select: { id: true, name: true, payment_terms: true } },
        charges: { select: { amount: true } },
        actual_start: true,
        planned_start: true,
        operation_type: true,
        quotation: { select: { operation_type: true } },
      },
      orderBy: { actual_end: 'asc' },
    });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: await deploymentTimezone() });
    type Group = { month: string | null; kind: 'Monthly' | 'Extra'; trip_ids: string[]; amount: number; missing_amount: number };

    const byCustomer = new Map<string, { customer_id: string; customer_name: string; logo_url: string | null; payment_terms: string | null; trip_ids: string[]; amount: number; missing_amount: number; groups: Group[] }>();
    for (const t of trips) {
      const row = byCustomer.get(t.customerId) ?? {
        customer_id: t.customerId,
        customer_name: t.customer?.name ?? 'Unknown customer',
        logo_url: null,
        payment_terms: t.customer?.payment_terms ?? null,
        trip_ids: [],
        amount: 0,
        missing_amount: 0,
        groups: [],
      };
      const start = t.actual_start ?? t.planned_start;
      const month = start ? day.format(start).slice(0, 7) : null;
      const kind = normalizeBillingTypeToken(t.operation_type || t.quotation?.operation_type);
      let group = row.groups.find((g) => g.month === month && g.kind === kind);
      if (!group) row.groups.push((group = { month, kind, trip_ids: [], amount: 0, missing_amount: 0 }));
      const amount = Number(t.billing_amount ?? 0);
      if (amount > 0) {
        row.trip_ids.push(t.id);
        // The trip's price plus its extra charges: both go on the invoice
        const billable = amount + t.charges.reduce((sum, c) => sum + Math.max(0, Number(c.amount) || 0), 0);
        row.amount += billable;
        group.trip_ids.push(t.id);
        group.amount += billable;
      } else {
        // Can't be invoiced until someone sets a billing amount
        row.missing_amount += 1;
        group.missing_amount += 1;
      }
      byCustomer.set(t.customerId, row);
    }

    // Logos once per customer, not once per trip: they are large inline pictures
    const logos = await prisma.customer.findMany({ where: { id: { in: [...byCustomer.keys()] }, logo_url: { not: null } }, select: { id: true, logo_url: true } });
    for (const c of logos) (byCustomer.get(c.id) as { logo_url: string | null }).logo_url = linkInlineImage(c, 'customer').logo_url;

    const customers = [...byCustomer.values()].sort((a, b) => b.amount - a.amount);
    return res.json({
      success: true,
      data: {
        customers,
        trip_count: customers.reduce((n, c) => n + c.trip_ids.length, 0),
        amount: customers.reduce((n, c) => n + c.amount, 0),
        missing_amount_count: customers.reduce((n, c) => n + c.missing_amount, 0),
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to list unbilled trips');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Activity for one invoice, from the audit log (created, issued, payments, sent, voided).
 */
export const getInvoiceActivity = async (req: Request, res: Response) => {
  try {
    const logs = await prisma.auditLog.findMany({
      where: { entityType: 'Invoice', entityId: req.params.id as string },
      include: { user: { select: { id: true, name: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({
      success: true,
      data: logs.map((l) => {
        // Only the business fields go back to the browser, never IP / user agent
        const m = (l.metadata ?? {}) as Record<string, any>;
        return {
          id: l.id,
          action: l.action,
          at: l.createdAt,
          by: l.user ? l.user.name || l.user.username : null,
          details: { channel: m.channel, amount: m.amount ?? m.total_amount ?? m.payment?.amount, ref_id: m.ref_id, reason: m.reason, reversal_entry: m.reversal_entry },
        };
      }),
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to load invoice activity');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const activitySchema = z.object({
  action: z.enum(['SENT']),
  channel: z.enum(['whatsapp', 'email', 'copy', 'download', 'print']),
});

/**
 * Record that an invoice was sent or shared from the app (WhatsApp, email, copied text, PDF).
 */
export const logInvoiceActivity = async (req: Request, res: Response) => {
  try {
    const parsed = activitySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    }
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id as string }, select: { id: true, ref_id: true } });
    if (!invoice) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
    }
    await logAuditEvent({
      req,
      action: `INVOICE_${parsed.data.action}`,
      entityType: 'Invoice',
      entityId: invoice.id,
      metadata: { ref_id: invoice.ref_id, channel: parsed.data.channel },
    });
    return res.status(201).json({ success: true });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to record invoice activity');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Get single invoice by ID with lines and payments
 */
export const getInvoiceById = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: true,
        lines: {
          include: { trip: { select: { id: true, ref_id: true, vehicle_type: true, billing_amount: true, status: true, awb_number: true, actual_start: true, planned_start: true } } },
        },
        payments: {
          include: { account: { select: { id: true, account_code: true, name: true } } },
          orderBy: { payment_date: 'desc' },
        },
        journalEntry: {
          include: { lines: { include: { account: true } } },
        },
        trips: {
          select: { id: true, ref_id: true, status: true, billing_amount: true },
        },
      },
    });

    if (!invoice) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
    }

    const [periods, printed] = await Promise.all([invoicePeriods([invoice.id]), loadPrintedRows(invoice.id)]);
    // `rows`: the invoice as printed. Screens show these, so they always read like the PDF.
    const rows = printed.rows.map((r) => ({
      date: r.day, description: r.description, awb: r.awb, quantity: r.quantity, rate: r.rate, amount: r.amount, tax_rate: r.taxRate, tax_amount: r.taxAmount, charge: r.charge, trips: r.trips,
    }));
    return res.json({ success: true, data: { ...invoice, ...(periods.get(invoice.id) ?? NO_TRIPS), rows, period: printed.period } });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to fetch invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * The printed tax invoice as a PDF, in the company's own layout (`services/taxInvoicePdf`).
 * Trips print as rows in the quotation's words (`services/invoiceRows`); other lines as entered.
 */
export const getInvoicePdf = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: true,
        journalEntry: { select: { createdAt: true } },
      },
    });
    if (!invoice) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Invoice not found' } });

    const [{ company, currency, timezone }, banks, printed] = await Promise.all([loadCompanyLetterhead(), loadPrintedBanks(), loadPrintedRows(id)]);

    const number = invoice.ref_id ?? 'DRAFT';
    pdfHeaders(res, `${invoice.status === 'Draft' ? 'draft' : 'tax-invoice'}-${number}`);
    renderTaxInvoicePdf(
      {
        invoice: {
          number,
          status: invoice.status,
          invoiceDate: invoice.invoice_date,
          dueDate: invoice.due_date,
          poNumber: invoice.po_number,
          currency: invoice.currency || currency,
          subtotal: Number(invoice.subtotal),
          taxAmount: Number(invoice.tax_amount),
          total: Number(invoice.total_amount),
          taxRate: Number(invoice.tax_rate),
          notes: invoice.notes,
          // When it was approved: its ledger entry. Not updatedAt, which moves with every payment and changed the QR
          issuedAt: invoice.journalEntry?.createdAt ?? invoice.invoice_date,
          zatcaQr: invoice.zatca_qr,
        },
        customer: printedCustomer(invoice.customer),
        company,
        banks,
        // One row per quotation or truck, in the quotation's words; the same rows ZATCA gets
        lines: printed.rows.map((r) => ({ date: r.day, description: r.description, awb: r.awb, rate: r.rate, quantity: r.quantity, taxRate: r.taxRate, taxAmount: r.taxAmount, amount: r.amount })),
        period: printed.period,
        timezone,
      },
      res,
    );
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to build tax invoice PDF');
    if (!res.headersSent) res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the PDF' } });
    else res.end();
  }
};

/** The way last chosen for a customer is what their next invoice starts with, in the web and the app. */
async function rememberStyle(customer: { id: string; invoice_style: string | null }, style: InvoiceStyle) {
  if (customer.invoice_style !== style) await prisma.customer.update({ where: { id: customer.id }, data: { invoice_style: style } });
}

const layoutSchema = z.object({
  customerId: z.string().uuid(),
  invoiceId: z.string().uuid().nullable().optional(),
  tripIds: z.array(z.string().uuid()).max(5000),
  tripOptions: tripOptionsSchema,
  tax_rate: pct.default(0),
  line_style: lineStyle,
  line_options: lineOptions,
});

/** POST /invoices/layout — the rows these trips would print as, and what they come to. Saves nothing. */
export const previewInvoiceLayout = async (req: Request, res: Response) => {
  try {
    const parsed = layoutSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const { customerId, invoiceId, tripIds, tripOptions, tax_rate, line_style, line_options } = parsed.data;
    const [customer, draft] = await Promise.all([
      prisma.customer.findUnique({ where: { id: customerId }, select: { invoice_style: true } }),
      invoiceId ? prisma.invoice.findUnique({ where: { id: invoiceId }, select: { line_style: true, line_options: true } }) : null,
    ]);
    const { lines, style, groups } = await linesFromTrips(tripIds, tax_rate, tripOptions, {
      style: line_style ?? asInvoiceStyle(draft?.line_style) ?? asInvoiceStyle(customer?.invoice_style),
      options: line_options ?? (draft?.line_options as RowOptions | null) ?? {},
      invoiceId: invoiceId ?? null,
    });
    const freight = lines.filter((l) => !l.tripChargeId);
    const rows = [...new Set(freight.map((l) => l.row_no))].map((no) => {
      const ls = freight.filter((l) => l.row_no === no);
      const amount = round2(ls.reduce((s, l) => s + l.amount, 0));
      return { description: ls[0].row_label, ...qtyRate(amount, ls[0].row_qty ?? 1), amount, trips: ls.length };
    });
    return res.json({ success: true, data: { style, groups, rows, options: line_options ?? draft?.line_options ?? {}, totals: { ...invoiceTotals(freight), gross: round2(freight.reduce((s, l) => s + l.quantity * l.rate, 0)) } } });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to lay out invoice rows');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not work out the invoice rows' } });
  }
};

/**
 * Create a new Draft invoice
 */
export const createDraftInvoice = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const parseResult = createInvoiceSchema.safeParse(req.body);

    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.issues[0].message },
      });
    }

    const { customerId, invoice_date, due_date, tax_rate, currency, tripIds, tripOptions, lines, notes, terms, po_number, line_style, line_options } = parseResult.data;

    // Verify customer exists
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_CUSTOMER', message: 'Customer not found' },
      });
    }

    // Build line items (manual lines plus lines generated from the trips)
    const fromTrips = await linesFromTrips(tripIds ?? [], tax_rate, tripOptions, {
      // The monthly price is only used when asked for: an older app that doesn't know it shows trips × price, and must save that
      style: line_style ?? (customer.invoice_style === 'MONTHLY' ? null : asInvoiceStyle(customer.invoice_style)),
      options: line_options ?? {}, invoiceId: null,
    });
    const finalLines: StoredLine[] = [...fromTrips.lines, ...manualLines(lines, tax_rate)];

    if (finalLines.length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'NO_LINES', message: 'Invoice must contain at least 1 line item or selected trip' },
      });
    }

    const totals = invoiceTotals(finalLines);
    const totalAmount = totals.total;
    const ref_id = await nextInvoiceRefId();

    const invoice = await prisma.invoice.create({
      data: {
        ref_id,
        customerId,
        invoice_date: new Date(invoice_date),
        due_date: due_date ? new Date(due_date) : null,
        status: 'Draft',
        subtotal: totals.subtotal,
        tax_rate,
        tax_amount: totals.tax_amount,
        total_amount: totalAmount,
        paid_amount: 0,
        balance_due: totalAmount,
        currency: currency || 'SAR',
        notes: notes ?? null,
        terms: terms ?? null,
        po_number: po_number || null,
        line_style: fromTrips.style,
        line_options: line_options && Object.keys(line_options).length ? line_options : undefined,
        created_by: userId,
        updated_by: userId,
        lines: { create: finalLines.map(lineCreate) },
      },
      include: {
        customer: true,
        lines: true,
      },
    });

    if (line_style) await rememberStyle(customer, line_style);

    await logAuditEvent({
      req,
      action: 'INVOICE_DRAFT_CREATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      metadata: { ref_id: invoice.ref_id, customerId, total_amount: totalAmount },
    });

    return res.status(201).json({ success: true, data: invoice });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to create draft invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Update a Draft invoice
 */
export const updateDraftInvoice = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const userId = (req as any).user?.id;

    const existing = await prisma.invoice.findUnique({
      where: { id },
      include: { lines: true, customer: { select: { id: true, invoice_style: true } } },
    });

    if (!existing) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
    }

    if (existing.status !== 'Draft') {
      return res.status(403).json({
        success: false,
        error: { code: 'INVOICE_NOT_DRAFT', message: `Cannot modify invoice because status is '${existing.status}'` },
      });
    }

    if (zatcaLocked(existing.zatca_status)) {
      return res.status(409).json({ success: false, error: { code: 'ZATCA_LOCKED', message: 'ZATCA has already accepted this invoice, so it can no longer change. Issue it, then correct it with a credit note.' } });
    }

    const parseResult = updateInvoiceSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.issues[0].message },
      });
    }

    const data = parseResult.data;

    const taxRate = data.tax_rate !== undefined ? data.tax_rate : Number(existing.tax_rate);
    // Lines are rebuilt when sent: manual lines as given, trip lines from the trips (same as create).
    // A VAT change on its own re-rates the existing lines.
    const options = data.line_options ?? (existing.line_options as RowOptions | null) ?? {};
    const fromTrips = data.lines || data.tripIds
      ? await linesFromTrips(data.tripIds ?? [], taxRate, data.tripOptions, { style: data.line_style ?? asInvoiceStyle(existing.line_style) ?? asInvoiceStyle(existing.customer.invoice_style), options, invoiceId: id })
      : null;
    const newLines: StoredLine[] | undefined =
      fromTrips
        ? [...fromTrips.lines, ...manualLines(data.lines, taxRate)]
        : data.tax_rate !== undefined
          ? reRate(existing.lines.map((l) => ({
              tripId: l.tripId,
              jobOrderWorkId: l.jobOrderWorkId,
              tripChargeId: l.tripChargeId,
              description: l.description,
              ...lineAmounts({ quantity: l.quantity, rate: Number(l.rate), discount_pct: Number(l.discount_pct), tax_rate: taxRate }),
              row_no: l.row_no, row_label: l.row_label, row_qty: l.row_qty,
            })))
          : undefined;
    if (newLines && newLines.length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'NO_LINES', message: 'Invoice must contain at least 1 line item or selected trip' },
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (newLines) {
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
      }

      const totals = invoiceTotals(newLines ?? existing.lines);

      return await tx.invoice.update({
        where: { id },
        data: {
          invoice_date: data.invoice_date ? new Date(data.invoice_date) : undefined,
          due_date: data.due_date !== undefined ? (data.due_date ? new Date(data.due_date) : null) : undefined,
          tax_rate: data.tax_rate !== undefined ? data.tax_rate : undefined,
          subtotal: totals.subtotal,
          tax_amount: totals.tax_amount,
          total_amount: totals.total,
          balance_due: totals.total,
          currency: data.currency || undefined,
          notes: data.notes !== undefined ? data.notes : undefined,
          terms: data.terms !== undefined ? data.terms : undefined,
          po_number: data.po_number !== undefined ? data.po_number || null : undefined,
          line_style: fromTrips ? fromTrips.style : undefined,
          line_options: fromTrips ? options : undefined,
          updated_by: userId,
          lines: newLines ? { create: newLines.map(lineCreate) } : undefined,
        },
        include: {
          customer: true,
          lines: true,
        },
      });
    });

    if (data.line_style) await rememberStyle(existing.customer, data.line_style);

    await logAuditEvent({
      req,
      action: 'INVOICE_DRAFT_UPDATED',
      entityType: 'Invoice',
      entityId: id,
      metadata: { ref_id: updated.ref_id, total_amount: updated.total_amount },
    });

    return res.json({ success: true, data: updated });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to update draft invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Hard delete a Draft invoice
 */
export const deleteDraftInvoice = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;

    const existing = await prisma.invoice.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
    }

    if (existing.status !== 'Draft') {
      return res.status(400).json({
        success: false,
        error: { code: 'CANNOT_DELETE_ISSUED', message: `Issued or Paid invoices cannot be deleted. Void the invoice instead.` },
      });
    }

    if (zatcaLocked(existing.zatca_status)) {
      return res.status(409).json({ success: false, error: { code: 'ZATCA_LOCKED', message: 'ZATCA has already accepted this invoice, so it can no longer change. Issue it, then correct it with a credit note.' } });
    }

    await prisma.invoice.delete({ where: { id } });

    await logAuditEvent({
      req,
      action: 'INVOICE_DRAFT_DELETED',
      entityType: 'Invoice',
      entityId: existing.id,
      metadata: { ref_id: existing.ref_id, customerId: existing.customerId },
    });

    return res.json({ success: true, message: `Draft invoice ${existing.ref_id || existing.id} deleted` });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to delete draft invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Issue a Draft invoice
 */
export const issueInvoiceHandler = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const userId = (req as any).user?.id;

    // Our own checks first (accounts, period, trips not invoiced elsewhere): ZATCA must never clear
    // an invoice the books would then refuse, or it is cleared at ZATCA but stuck as a draft here.
    await checkInvoiceIssuable(prisma, id);

    // E-invoicing live: ZATCA clears / takes the report first; a rejection leaves it a draft.
    let zatca: Awaited<ReturnType<typeof submitInvoiceToZatca>> = null;
    try {
      zatca = await submitInvoiceToZatca(id);
    } catch (err) {
      if (sendZatcaError(res, err)) return;
      throw err;
    }

    const issued = await issueInvoice(id, userId);
    if (zatca) {
      await logAuditEvent({ req, action: `INVOICE_ZATCA_${zatca.status}`, entityType: 'Invoice', entityId: id, metadata: { ref_id: issued.ref_id, icv: zatca.icv, warnings: zatca.messages.length } });
    }

    await logAuditEvent({
      req,
      action: 'INVOICE_ISSUED',
      entityType: 'Invoice',
      entityId: issued.id,
      metadata: { ref_id: issued.ref_id, customerId: issued.customerId, total_amount: issued.total_amount, journalEntryId: issued.journalEntryId },
    });

    return res.json({ success: true, data: issued, zatca: zatca ? { status: zatca.status, warnings: zatca.messages } : null });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({
        success: false,
        error: { code: error.code, message: error.message },
      });
    }
    logger.error({ err: error }, 'Failed to issue invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Record payment on an Issued / PartiallyPaid invoice
 */
export const recordInvoicePaymentHandler = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const userId = (req as any).user?.id;

    const parseResult = paymentSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.issues[0].message },
      });
    }

    const result = await recordInvoicePayment(id, userId, parseResult.data);

    await logAuditEvent({
      req,
      action: 'INVOICE_PAYMENT_RECORDED',
      entityType: 'Invoice',
      entityId: id,
      metadata: {
        ref_id: result.invoice.ref_id,
        amount: result.payment.amount,
        accountId: result.payment.accountId,
        newBalanceDue: result.invoice.balance_due,
        newStatus: result.invoice.status,
      },
    });

    return res.json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({
        success: false,
        error: { code: error.code, message: error.message },
      });
    }
    logger.error({ err: error }, 'Failed to record invoice payment');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * Void an Issued invoice
 */
export const voidInvoiceHandler = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const userId = (req as any).user?.id;

    const current = await prisma.invoice.findUnique({ where: { id }, select: { zatca_status: true } });
    if (zatcaLocked(current?.zatca_status)) {
      return res.status(409).json({ success: false, error: { code: 'ZATCA_LOCKED', message: 'ZATCA has cleared this invoice, so it can’t be voided. Cancel it with a credit note for the full amount.' } });
    }

    const voided = await voidInvoice(id, userId);

    await logAuditEvent({
      req,
      action: 'INVOICE_VOIDED',
      entityType: 'Invoice',
      entityId: voided.id,
      metadata: { ref_id: voided.ref_id, customerId: voided.customerId, journalEntryId: voided.journalEntryId },
    });

    return res.json({ success: true, data: voided });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({
        success: false,
        error: { code: error.code, message: error.message },
      });
    }
    logger.error({ err: error }, 'Failed to void invoice');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** GET /invoices/ledger/setup: the accounts issuing an invoice posts to (receivable Dr, revenue and VAT Cr). */
export const getInvoiceLedgerSetup = async (_req: Request, res: Response) => {
  try {
    const s = await prisma.settings.findUnique({ where: { id: 'singleton' } });
    res.json({
      success: true,
      data: {
        receivable_account_id: s?.defaultReceivableAccountId ?? null,
        revenue_account_id: s?.defaultRevenueAccountId ?? null,
        vat_output_account_id: s?.defaultVatOutputAccountId ?? null,
        vat_input_account_id: s?.defaultVatInputAccountId ?? null,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const ledgerSetupSchema = z.object({
  receivable_account_id: z.string().uuid().nullable().optional(),
  revenue_account_id: z.string().uuid().nullable().optional(),
  vat_output_account_id: z.string().uuid().nullable().optional(),
  vat_input_account_id: z.string().uuid().nullable().optional(),
});

// Each slot takes one kind of account: what the invoice engine posts it as
const SLOT_TYPE = { receivable_account_id: 'Asset', revenue_account_id: 'Revenue', vat_output_account_id: 'Liability' } as const;
const SLOT_NAME = { receivable_account_id: 'Accounts receivable', revenue_account_id: 'Revenue', vat_output_account_id: 'VAT output' } as const;

/** PUT /invoices/ledger/setup (Admin): set any of the three; a field left out is kept. */
export const updateInvoiceLedgerSetup = async (req: Request, res: Response) => {
  try {
    const parsed = ledgerSetupSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const slots = Object.keys(SLOT_TYPE) as (keyof typeof SLOT_TYPE)[];
    for (const slot of slots) {
      const id = parsed.data[slot];
      if (!id) continue;
      const a = await prisma.account.findUnique({ where: { id } });
      if (!a || a.account_type !== SLOT_TYPE[slot] || !a.is_postable || !a.isActive || a.deletedAt) {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: `${SLOT_NAME[slot]} must be an active, postable ${SLOT_TYPE[slot]} account.` },
        });
      }
    }
    const { receivable_account_id, revenue_account_id, vat_output_account_id, vat_input_account_id } = parsed.data;
    if (vat_input_account_id) {
      const a = await prisma.account.findUnique({ where: { id: vat_input_account_id } });
      if (!a || !['Asset', 'Liability'].includes(a.account_type) || !a.is_postable || !a.isActive || a.deletedAt) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'VAT input must be an active, postable Asset or Liability account.' } });
      }
    }
    await prisma.settings.update({
      where: { id: 'singleton' },
      data: {
        ...(receivable_account_id !== undefined ? { defaultReceivableAccountId: receivable_account_id } : {}),
        ...(revenue_account_id !== undefined ? { defaultRevenueAccountId: revenue_account_id } : {}),
        ...(vat_output_account_id !== undefined ? { defaultVatOutputAccountId: vat_output_account_id } : {}),
        ...(vat_input_account_id !== undefined ? { defaultVatInputAccountId: vat_input_account_id } : {}),
        updated_by: (req as any).user?.id,
      },
    });
    res.json({ success: true });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to save invoice ledger setup');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const creditNoteSchema = z.object({
  credit_date: z.string().min(8),
  reason: z.string().trim().min(1, 'Say why the credit note is issued').max(500),
  lines: z
    .array(z.object({ description: z.string().trim().min(1).max(300), amount: z.number().positive(), tax_rate: z.number().min(0).max(100) }))
    .min(1, 'Add at least one line'),
});

const refundOut = (r: any) => ({
  id: r.id,
  ref_id: r.ref_id,
  customer_id: r.customerId,
  customer_name: r.creditNote?.invoice?.customer?.name ?? null,
  credit_note_id: r.creditNoteId,
  credit_note_ref: r.creditNote?.ref_id ?? null,
  invoice_ref: r.creditNote?.invoice?.ref_id ?? null,
  amount: Number(r.amount),
  refund_date: r.refund_date,
  account_id: r.accountId,
  account_name: r.account?.name ?? null,
  payment_method: r.payment_method,
  reference: r.reference,
  notes: r.notes,
  status: r.status,
  journal_entry_id: r.journalEntryId,
  voided_at: r.voidedAt,
});

const creditNoteOut = (n: any) => ({
  id: n.id,
  ref_id: n.ref_id,
  invoice_id: n.invoiceId,
  invoice_ref: n.invoice?.ref_id ?? null,
  customer_id: n.customerId,
  customer_name: n.invoice?.customer?.name ?? null,
  credit_date: n.credit_date,
  reason: n.reason,
  status: n.status,
  subtotal: Number(n.subtotal),
  tax_amount: Number(n.tax_amount),
  total_amount: Number(n.total_amount),
  applied_amount: Number(n.applied_amount ?? 0),
  refunded_amount: Number(n.refunded_amount ?? 0),
  remaining_amount: Number(n.remaining_amount ?? 0),
  journal_entry_id: n.journalEntryId,
  voided_at: n.voidedAt,
  zatca_status: n.zatca_status ?? null,
  lines: (n.lines ?? []).map((l: any) => ({ description: l.description, amount: Number(l.amount), tax_rate: Number(l.tax_rate), tax_amount: Number(l.tax_amount) })),
  applications: (n.applications ?? []).map((a: any) => ({
    id: a.id,
    invoice_id: a.invoiceId,
    invoice_ref: a.invoice?.ref_id ?? null,
    amount: Number(a.amount),
    applied_date: a.applied_date,
  })),
  // A note's refunds carry its customer and numbers, so a voucher printed from the note is complete
  refunds: (n.refunds ?? []).map((r: any) => ({
    ...refundOut(r),
    customer_name: n.invoice?.customer?.name ?? null,
    credit_note_ref: n.ref_id ?? null,
    invoice_ref: n.invoice?.ref_id ?? null,
  })),
});

const creditNoteInclude = {
  lines: true,
  invoice: { select: { ref_id: true, customer: { select: { name: true } } } },
  applications: { include: { invoice: { select: { ref_id: true } } }, orderBy: { applied_date: 'asc' as const } },
  refunds: { include: { account: { select: { name: true } } }, orderBy: { refund_date: 'asc' as const } },
};

const sendAccountingError = (res: Response, error: any, what: string) => {
  if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
  logger.error({ err: error }, `Failed to ${what}`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
};

/**
 * GET /invoices/credit-notes — every credit note, newest first.
 * ?invoice_id= · ?customer_id= · ?open_credit=1 (issued notes with customer credit left to use or refund)
 */
export const listCreditNotes = async (req: Request, res: Response) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const rows = await prisma.creditNote.findMany({
      where: {
        ...(q.invoice_id ? { invoiceId: q.invoice_id } : {}),
        ...(q.customer_id ? { customerId: q.customer_id } : {}),
        ...(q.open_credit === '1' || q.open_credit === 'true' ? { status: 'Issued', remaining_amount: { gt: 0 } } : {}),
      },
      include: creditNoteInclude,
      orderBy: [{ credit_date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ success: true, data: rows.map(creditNoteOut) });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to list credit notes');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** GET /invoices/credit-notes/:noteId — one note with where its credit went. */
export const getCreditNote = async (req: Request, res: Response) => {
  try {
    const note = await prisma.creditNote.findUnique({ where: { id: String(req.params.noteId) }, include: creditNoteInclude });
    if (!note) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Credit note not found' } });
    res.json({ success: true, data: creditNoteOut(note) });
  } catch (error: any) {
    sendAccountingError(res, error, 'load credit note');
  }
};

/** GET /invoices/credit-notes/:noteId/pdf — the tax credit note, on the same form as the tax invoice. */
export const getCreditNotePdf = async (req: Request, res: Response) => {
  try {
    const note = await prisma.creditNote.findUnique({
      where: { id: String(req.params.noteId) },
      include: { lines: true, invoice: { select: { ref_id: true, currency: true, tax_rate: true, customer: true } } },
    });
    if (!note) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Credit note not found' } });
    const [{ company, currency, timezone }, banks] = await Promise.all([loadCompanyLetterhead(), loadPrintedBanks()]);
    const against = note.invoice.ref_id;
    pdfHeaders(res, `tax-credit-note-${note.ref_id ?? 'note'}`);
    renderTaxInvoicePdf(
      {
        kind: 'creditNote',
        invoice: {
          number: note.ref_id ?? '',
          status: note.status,
          invoiceDate: note.credit_date,
          dueDate: note.credit_date,
          poNumber: null,
          againstInvoice: against,
          currency: note.invoice.currency || currency,
          subtotal: Number(note.subtotal),
          taxAmount: Number(note.tax_amount),
          total: Number(note.total_amount),
          taxRate: Number(note.lines.find((l) => Number(l.tax_rate) > 0)?.tax_rate ?? note.invoice.tax_rate),
          notes: note.reason,
          issuedAt: note.createdAt,
          zatcaQr: note.zatca_qr,
        },
        customer: printedCustomer(note.invoice.customer),
        company,
        banks,
        lines: note.lines.map((l) => ({
          date: note.credit_date,
          description: `${l.description}${against ? ` (Against ${against})` : ''}`,
          awb: null,
          rate: Number(l.amount),
          quantity: 1,
          taxRate: Number(l.tax_rate),
          taxAmount: Number(l.tax_amount),
          amount: Number(l.amount),
        })),
        timezone,
      },
      res,
    );
  } catch (error: any) {
    if (res.headersSent) { logger.error({ err: error }, 'Failed to build credit note PDF'); res.end(); } else sendAccountingError(res, error, 'build the credit note PDF');
  }
};

/** GET /invoices/refunds/:refundId/pdf — payment voucher for a customer refund. */
export const getRefundPdf = async (req: Request, res: Response) => {
  try {
    const refund = await prisma.customerRefund.findUnique({
      where: { id: String(req.params.refundId) },
      include: { account: { select: { name: true } }, creditNote: { select: { ref_id: true, invoice: { select: { ref_id: true, currency: true, customer: { select: { name: true } } } } } } },
    });
    if (!refund) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Refund not found' } });
    const { company, currency, timezone } = await loadCompanyLetterhead();
    const inv = refund.creditNote.invoice;
    pdfHeaders(res, `refund-voucher-${refund.ref_id ?? 'refund'}`);
    renderVoucherPdf(
      {
        titleEn: 'REFUND VOUCHER',
        titleAr: 'سند استرداد',
        number: refund.ref_id ?? '',
        date: dashDay(refund.refund_date, timezone),
        rows: [
          ['Paid to', inv.customer.name],
          ['Paid from', refund.account.name],
          ['Method', refund.payment_method],
          ['Reference', refund.reference],
          ['Against', `Credit note ${refund.creditNote.ref_id ?? ''}${inv.ref_id ? `, invoice ${inv.ref_id}` : ''}`],
        ],
        amount: Number(refund.amount),
        currency: inv.currency || currency,
        notes: refund.notes,
        signatures: ['Prepared by', 'Approved by', 'Received by (customer)'],
        voided: refund.status === 'Void',
        company,
      },
      res,
    );
  } catch (error: any) {
    if (res.headersSent) { logger.error({ err: error }, 'Failed to build refund voucher PDF'); res.end(); } else sendAccountingError(res, error, 'build the refund voucher');
  }
};

const applyCreditSchema = z.object({
  invoice_id: z.string().uuid('Pick the invoice to use the credit on'),
  amount: z.number().positive('The amount must be above zero'),
  applied_date: z.string().min(8),
});

/** POST /invoices/credit-notes/:noteId/apply — use the note's customer credit on an open invoice. */
export const applyCreditNoteHandler = async (req: Request, res: Response) => {
  try {
    const parsed = applyCreditSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const app = await applyCreditNote({ noteId: String(req.params.noteId), invoiceId: parsed.data.invoice_id, amount: parsed.data.amount, appliedDate: parsed.data.applied_date, userId: (req as any).user?.id });
    await logAuditEvent({ req, action: 'CREDIT_NOTE_APPLIED', entityType: 'CreditNote', entityId: app.creditNoteId, metadata: { invoiceId: app.invoiceId, amount: Number(app.amount) } });
    res.status(201).json({ success: true, data: { id: app.id, invoice_id: app.invoiceId, amount: Number(app.amount), applied_date: app.applied_date } });
  } catch (error: any) {
    sendAccountingError(res, error, 'apply credit note');
  }
};

/** DELETE /invoices/credit-applications/:applicationId — take a used credit back off its invoice. */
export const removeCreditApplicationHandler = async (req: Request, res: Response) => {
  try {
    const app = await removeCreditApplication(String(req.params.applicationId), (req as any).user?.id);
    await logAuditEvent({ req, action: 'CREDIT_NOTE_UNAPPLIED', entityType: 'CreditNote', entityId: app.creditNoteId, metadata: { invoiceId: app.invoiceId, amount: Number(app.amount) } });
    res.json({ success: true });
  } catch (error: any) {
    sendAccountingError(res, error, 'remove credit application');
  }
};

const refundSchema = z.object({
  amount: z.number().positive('The refund must be above zero'),
  refund_date: z.string().min(8),
  account_id: z.string().uuid('Pick the bank or cash account the refund is paid from'),
  payment_method: z.string().trim().max(60).nullish(),
  reference: z.string().trim().max(120).nullish(),
  notes: z.string().trim().max(1000).nullish(),
});

/** POST /invoices/credit-notes/:noteId/refunds — pay unused credit back to the customer. */
export const createRefundHandler = async (req: Request, res: Response) => {
  try {
    const parsed = refundSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const d = parsed.data;
    const refund = await refundCreditNote({
      noteId: String(req.params.noteId),
      amount: d.amount,
      refundDate: d.refund_date,
      accountId: d.account_id,
      paymentMethod: d.payment_method,
      reference: d.reference,
      notes: d.notes,
      userId: (req as any).user?.id,
    });
    await logAuditEvent({ req, action: 'CUSTOMER_REFUND_ISSUED', entityType: 'CustomerRefund', entityId: refund.id, metadata: { ref_id: refund.ref_id, creditNoteId: refund.creditNoteId, amount: Number(refund.amount) } });
    res.status(201).json({ success: true, data: refundOut(refund) });
  } catch (error: any) {
    sendAccountingError(res, error, 'record refund');
  }
};

/** GET /invoices/refunds — customer refunds, newest first (?customer_id=, ?status=). */
export const listRefunds = async (req: Request, res: Response) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const rows = await prisma.customerRefund.findMany({
      where: { ...(q.customer_id ? { customerId: q.customer_id } : {}), ...(q.status ? { status: q.status } : {}) },
      include: { account: { select: { name: true } }, creditNote: { select: { ref_id: true, invoice: { select: { ref_id: true, customer: { select: { name: true } } } } } } },
      orderBy: [{ refund_date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ success: true, data: rows.map(refundOut) });
  } catch (error: any) {
    sendAccountingError(res, error, 'list refunds');
  }
};

/** POST /invoices/refunds/:refundId/void — reverse a refund; the credit is available again. */
export const voidRefundHandler = async (req: Request, res: Response) => {
  try {
    const refund = await voidRefund(String(req.params.refundId), (req as any).user?.id);
    await logAuditEvent({ req, action: 'CUSTOMER_REFUND_VOIDED', entityType: 'CustomerRefund', entityId: refund.id, metadata: { ref_id: refund.ref_id } });
    res.json({ success: true, data: { id: refund.id, status: refund.status } });
  } catch (error: any) {
    sendAccountingError(res, error, 'void refund');
  }
};

/**
 * POST /invoices/:id/credit-notes — issue a credit note (sales return) against an issued, part-paid or
 * paid invoice. Posts to the ledger; what the invoice no longer owes becomes customer credit.
 */
export const createCreditNote = async (req: Request, res: Response) => {
  try {
    const parsed = creditNoteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const note = await issueCreditNote({ invoiceId: String(req.params.id), creditDate: parsed.data.credit_date, reason: parsed.data.reason, lines: parsed.data.lines, userId: (req as any).user?.id });
    await logAuditEvent({ req, action: 'CREDIT_NOTE_ISSUED', entityType: 'CreditNote', entityId: note.id, metadata: { ref_id: note.ref_id, invoiceId: note.invoiceId, total: Number(note.total_amount) } });
    // E-invoicing live: the credit note goes to ZATCA too. It is already in the books; a
    // rejection is reported back so it can be voided and issued again with the fix.
    let zatca: { status: string; warnings: string[] } | null = null;
    try {
      const o = await submitCreditNoteToZatca(note.id);
      if (o) zatca = { status: o.status, warnings: o.messages };
    } catch (err) {
      zatca = { status: 'REJECTED', warnings: err instanceof ZatcaRejectedError ? err.messages : [(err as Error).message] };
    }
    res.status(201).json({ success: true, data: creditNoteOut(note), zatca });
  } catch (error: any) {
    if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
    logger.error({ err: error }, 'Failed to issue credit note');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** POST /invoices/credit-notes/:noteId/void */
export const voidCreditNoteHandler = async (req: Request, res: Response) => {
  try {
    const note = await voidCreditNote(String(req.params.noteId), (req as any).user?.id);
    await logAuditEvent({ req, action: 'CREDIT_NOTE_VOIDED', entityType: 'CreditNote', entityId: note.id, metadata: { ref_id: note.ref_id } });
    res.json({ success: true, data: { id: note.id, status: note.status } });
  } catch (error: any) {
    if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
    logger.error({ err: error }, 'Failed to void credit note');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * POST /invoices/payments/:paymentId/reverse { reason } — undo a payment recorded by mistake:
 * reverses its journal entry, removes it, and puts the invoice balance back. The removed payment's
 * details and the reason go to the invoice's activity (audit log).
 */
export const reverseInvoicePaymentHandler = async (req: Request, res: Response) => {
  try {
    const r = await reverseInvoicePayment(String(req.params.paymentId), String(req.body?.reason ?? ''), (req as any).user?.id);
    await logAuditEvent({
      req,
      action: 'INVOICE_PAYMENT_REVERSED',
      entityType: 'Invoice',
      entityId: r.invoiceId,
      metadata: { ref_id: r.invoiceRef, reason: r.reason, payment: r.payment, journal_entry: r.entries?.original ?? null, reversal_entry: r.entries?.reversal ?? null },
    });
    res.json({ success: true, data: r });
  } catch (error: any) {
    sendAccountingError(res, error, 'reverse invoice payment');
  }
};
