/**
 * Service quotes (Multi-service round 2, phase 3; module job-orders, Admin + Operator): a quote for
 * a job with several services — transport, equipment, manpower — sent to the customer as a PDF.
 * Draft → Sent → Accepted (→ one tap makes a draft job order with the same lines) or Rejected (with
 * the reason). A sent quote past its valid-until day shows as Expired. Prices come from the
 * customer's agreed rates and lane quotations on the forms; the sums are shared-types
 * quoteTotals, so the PDF, the web and the phone agree. Our cost and margin are never printed.
 *   GET    /job-orders/quotes?status=&customer_id=&search=
 *   GET    /job-orders/quotes/:id            (id or SQ-0001)
 *   GET    /job-orders/quotes/:id/pdf
 *   POST   /job-orders/quotes                PUT /job-orders/quotes/:id (Draft or Sent; a sent one goes back to Draft)
 *   POST   /job-orders/quotes/:id/send | accept | reject {reason} | reopen | order
 *   DELETE /job-orders/quotes/:id           (not once it has an order)
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { quoteLineAmount, quoteLineCost, quoteState, quoteTotals, zonedWallTimeToUtcIso, type ServiceQuote } from '@mercon/shared-types';
import { prisma } from '../db';
import { logAuditEvent } from '../services/auditService';
import { deploymentTimezone } from '../services/sameDayTrips';
import { generateRefId } from '../utils/refId';
import { isUuid } from '../utils/uuid';
import { renderServiceQuotePdf } from '../services/jobOrders/serviceQuotePdf';
import { createJobOrder, createJobOrderBody, userId } from './jobOrderController';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const money = z.coerce.number().min(0).max(10_000_000);
const text = (n: number) => z.string().trim().max(n).optional().nullable();

const quoteLineInput = z.object({
  service: z.enum(['Transport', 'Equipment', 'Manpower']),
  service_type_id: z.string().uuid().optional().nullable(),
  spec_values: z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional().nullable(),
  service_rate_id: z.string().uuid().optional().nullable(),
  quotation_id: z.string().uuid().optional().nullable(),
  description: z.string().trim().min(2, 'Say what the service is').max(300),
  quantity: z.coerce.number().int().min(1).max(500),
  rate_unit: z.enum(['Trip', 'Hour', 'Day', 'Job']),
  planned_units: z.coerce.number().min(0).max(10_000).optional().nullable(),
  unit_price: money,
  unit_cost: money.optional().nullable(),
  fulfilment: z.enum(['OwnFleet', 'ThirdParty']).default('OwnFleet'),
  site_name: text(200),
  origin_location_id: z.string().uuid().optional().nullable(),
  destination_location_id: z.string().uuid().optional().nullable(),
  vehicle_type: text(80),
  planned_start: z.string().datetime({ offset: true }).optional().nullable(),
  notes: text(1000),
}).superRefine((l, ctx) => {
  if (l.service === 'Transport' && l.rate_unit !== 'Trip') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rate_unit'], message: 'Transport is priced per trip' });
  if (l.service !== 'Transport' && l.rate_unit === 'Trip') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rate_unit'], message: 'Price per hour, day or job' });
  if ((l.rate_unit === 'Hour' || l.rate_unit === 'Day') && !(l.planned_units && l.planned_units > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['planned_units'], message: `How many ${l.rate_unit === 'Hour' ? 'hours' : 'days'}?` });
  }
  if (l.service === 'Transport' && !l.quotation_id && !(l.origin_location_id && l.destination_location_id)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quotation_id'], message: 'Pick the lane quotation, or the from and to places' });
  }
});

export const quoteBody = z.object({
  customer_id: z.string().uuid(),
  valid_until: ymd.optional().nullable(),
  subject: text(200),
  contact_name: text(120),
  notes: text(4000),
  terms: text(4000),
  tax_rate: z.coerce.number().refine((v) => v === 0 || v === 15, 'VAT is 15% or 0%').default(15),
  lines: z.array(quoteLineInput).min(1, 'Add at least one service').max(40),
});
export const quotesQuery = z.object({
  status: z.enum(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'Open']).optional(),
  customer_id: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
});
export const rejectBody = z.object({ reason: z.string().trim().min(2, 'Say why').max(500) });

class QuoteError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const fail = (res: Response, err: unknown, what: string) => {
  if (err instanceof QuoteError) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  console.error(`service quotes: ${what}`, err);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}.` } });
};
const num = (d: Prisma.Decimal | null) => (d == null ? null : Number(d));
const dateOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const today = async () => new Date().toLocaleDateString('en-CA', { timeZone: await deploymentTimezone() });

const quoteInclude = {
  customer: { select: { id: true, name: true, logo_url: true } },
  order: { select: { id: true, ref_id: true, status: true } },
  lines: { orderBy: { line_no: 'asc' } },
} as const;
type QuoteRow = Prisma.ServiceQuoteGetPayload<{ include: typeof quoteInclude }>;

function present(q: QuoteRow, day: string): ServiceQuote {
  const lines = q.lines.map((l) => ({
    id: l.id, line_no: l.line_no, service: l.service, service_type_id: l.serviceTypeId,
    spec_values: (l.spec_values as Record<string, string | boolean> | null) ?? null, service_rate_id: l.serviceRateId, quotation_id: l.quotationId,
    description: l.description, quantity: l.quantity, rate_unit: l.rate_unit, planned_units: num(l.planned_units), unit_price: Number(l.unit_price),
    unit_cost: num(l.unit_cost), amount: Number(l.amount), fulfilment: l.fulfilment, site_name: l.site_name,
    origin_location_id: l.origin_location_id, destination_location_id: l.destination_location_id, vehicle_type: l.vehicle_type,
    planned_start: l.planned_start ? l.planned_start.toISOString() : null, notes: l.notes,
  }));
  const t = quoteTotals(lines, Number(q.tax_rate));
  const valid_until = dateOf(q.valid_until);
  return {
    id: q.id, ref_id: q.ref_id, customer: { id: q.customer.id, name: q.customer.name }, status: q.status,
    state: quoteState({ status: q.status, valid_until }, day), quote_date: dateOf(q.quote_date)!, valid_until,
    subject: q.subject, contact_name: q.contact_name, notes: q.notes, terms: q.terms, tax_rate: Number(q.tax_rate),
    subtotal: Number(q.subtotal), tax_amount: Number(q.tax_amount), total_amount: Number(q.total_amount), cost: t.cost, margin_pct: t.margin_pct,
    sent_at: q.sent_at?.toISOString() ?? null, accepted_at: q.accepted_at?.toISOString() ?? null, rejected_at: q.rejected_at?.toISOString() ?? null,
    reject_reason: q.reject_reason, order: q.order, services: [...new Set(lines.map((l) => l.service))], lines,
    createdAt: q.createdAt.toISOString(), updatedAt: q.updatedAt.toISOString(),
  };
}

async function findQuote(idOrRef: string) {
  const q = await prisma.serviceQuote.findFirst({ where: { deletedAt: null, ...(isUuid(idOrRef) ? { id: idOrRef } : { ref_id: idOrRef.toUpperCase() }) }, include: quoteInclude });
  if (!q) throw new QuoteError(404, 'NOT_FOUND', 'Quote not found');
  return q;
}

/** Checks the ids on the lines belong to this customer / still exist, then the stored lines and totals. */
async function linesFor(b: z.infer<typeof quoteBody>) {
  const rateIds = b.lines.map((l) => l.service_rate_id).filter((x): x is string => !!x);
  const laneIds = b.lines.map((l) => l.quotation_id).filter((x): x is string => !!x);
  const placeIds = b.lines.flatMap((l) => [l.origin_location_id, l.destination_location_id]).filter((x): x is string => !!x);
  const [rates, lanes, places, customer] = await Promise.all([
    rateIds.length ? prisma.customerServiceRate.findMany({ where: { id: { in: rateIds }, customerId: b.customer_id, deletedAt: null }, select: { id: true } }) : [],
    laneIds.length ? prisma.quotation.findMany({ where: { id: { in: laneIds }, customerId: b.customer_id, deletedAt: null }, select: { id: true } }) : [],
    placeIds.length ? prisma.location.findMany({ where: { id: { in: placeIds } }, select: { id: true } }) : [],
    prisma.customer.findFirst({ where: { id: b.customer_id, deletedAt: null }, select: { id: true } }),
  ]);
  if (!customer) throw new QuoteError(400, 'VALIDATION_ERROR', 'Customer not found');
  const ok = (ids: { id: string }[]) => new Set(ids.map((x) => x.id));
  const okRates = ok(rates); const okLanes = ok(lanes); const okPlaces = ok(places);
  const lines = b.lines.map((l, i) => {
    if (l.service_rate_id && !okRates.has(l.service_rate_id)) throw new QuoteError(400, 'VALIDATION_ERROR', `Service ${i + 1}: that agreed rate isn't one of this customer's.`);
    if (l.quotation_id && !okLanes.has(l.quotation_id)) throw new QuoteError(400, 'VALIDATION_ERROR', `Service ${i + 1}: that quotation isn't one of this customer's.`);
    for (const p of [l.origin_location_id, l.destination_location_id]) if (p && !okPlaces.has(p)) throw new QuoteError(400, 'VALIDATION_ERROR', `Service ${i + 1}: place not found.`);
    const planned_units = l.rate_unit === 'Trip' || l.rate_unit === 'Job' ? null : (l.planned_units ?? null);
    const shape = { quantity: l.quantity, rate_unit: l.rate_unit, planned_units, unit_price: l.unit_price, unit_cost: l.unit_cost ?? null };
    return {
      line_no: i + 1, service: l.service, serviceTypeId: l.service_type_id ?? null,
      spec_values: l.service_type_id && l.spec_values && Object.keys(l.spec_values).length ? (l.spec_values as Prisma.InputJsonValue) : Prisma.DbNull, serviceRateId: l.service_rate_id ?? null, quotationId: l.quotation_id ?? null,
      description: l.description, quantity: l.quantity, rate_unit: l.rate_unit, planned_units, unit_price: l.unit_price, unit_cost: l.unit_cost ?? null,
      amount: quoteLineAmount(shape), fulfilment: l.fulfilment, site_name: l.site_name || null,
      origin_location_id: l.service === 'Transport' && !l.quotation_id ? l.origin_location_id ?? null : null,
      destination_location_id: l.service === 'Transport' && !l.quotation_id ? l.destination_location_id ?? null : null,
      vehicle_type: l.vehicle_type || null, planned_start: l.planned_start ? new Date(l.planned_start) : null, notes: l.notes || null,
      _cost: quoteLineCost(shape),
    };
  });
  const t = quoteTotals(lines.map((l) => ({ quantity: l.quantity, rate_unit: l.rate_unit, planned_units: l.planned_units, unit_price: l.unit_price, unit_cost: l.unit_cost })), b.tax_rate);
  return { lines: lines.map(({ _cost, ...l }) => l), totals: { subtotal: t.subtotal, tax_amount: t.tax_amount, total_amount: t.total_amount } };
}

const header = (b: z.infer<typeof quoteBody>) => ({
  valid_until: b.valid_until ? new Date(`${b.valid_until}T00:00:00Z`) : null,
  subject: b.subject || null, contact_name: b.contact_name || null, notes: b.notes || null, terms: b.terms || null, tax_rate: b.tax_rate,
});

export const listQuotes = async (req: Request, res: Response) => {
  try {
    const q = req.query as z.infer<typeof quotesQuery>;
    const search = q.search?.trim();
    const rows = await prisma.serviceQuote.findMany({
      where: {
        deletedAt: null,
        ...(q.customer_id ? { customerId: q.customer_id } : {}),
        ...(search ? { OR: [
          { ref_id: { contains: search, mode: 'insensitive' } }, { subject: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } }, { lines: { some: { description: { contains: search, mode: 'insensitive' } } } },
        ] } : {}),
      },
      include: quoteInclude,
      orderBy: [{ createdAt: 'desc' }],
      take: 500,
    });
    const day = await today();
    const all = rows.map((r) => present(r, day));
    const data = !q.status ? all : q.status === 'Open' ? all.filter((x) => x.state === 'Draft' || x.state === 'Sent') : all.filter((x) => x.state === q.status);
    const sum = (xs: ServiceQuote[]) => Math.round(xs.reduce((a, x) => a + x.subtotal, 0) * 100) / 100;
    const month = day.slice(0, 7);
    const won = all.filter((x) => x.status === 'Accepted' && (x.accepted_at ?? '').slice(0, 7) === month);
    const decided = all.filter((x) => x.status === 'Accepted' || x.status === 'Rejected');
    res.json({
      success: true, data, today: day,
      summary: {
        counts: { Draft: 0, Sent: 0, Accepted: 0, Rejected: 0, Expired: 0, ...Object.fromEntries(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'].map((s) => [s, all.filter((x) => x.state === s).length])) },
        /** Sent and waiting for an answer, before VAT. */
        waiting_value: sum(all.filter((x) => x.state === 'Sent')),
        won_this_month: { count: won.length, value: sum(won) },
        /** Accepted ÷ answered, % (null before any answer). */
        win_rate: decided.length ? Math.round((decided.filter((x) => x.status === 'Accepted').length / decided.length) * 100) : null,
        /** Accepted, not made into an order yet. */
        to_order: all.filter((x) => x.status === 'Accepted' && !x.order).length,
      },
    });
  } catch (err) { fail(res, err, 'load the quotes'); }
};

export const getQuote = async (req: Request, res: Response) => {
  try { res.json({ success: true, data: present(await findQuote(String(req.params.id)), await today()) }); } catch (err) { fail(res, err, 'load the quote'); }
};

export const createQuote = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof quoteBody>;
    const { lines, totals } = await linesFor(b);
    for (let attempt = 1; ; attempt++) {
      try {
        const ref_id = await generateRefId('SQ', () => prisma.serviceQuote.findMany({ select: { ref_id: true } }), { padLength: 4 });
        const q = await prisma.serviceQuote.create({
          data: { ref_id, customerId: b.customer_id, ...header(b), ...totals, created_by: userId(req), updated_by: userId(req), lines: { create: lines } },
          include: quoteInclude,
        });
        await logAuditEvent({ req, action: 'SERVICE_QUOTE_CREATED', entityType: 'ServiceQuote', entityId: q.id, metadata: { ref_id, customer: q.customer.name, total: totals.total_amount } });
        return res.status(201).json({ success: true, data: present(q, await today()) });
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 3) continue;
        throw err;
      }
    }
  } catch (err) { fail(res, err, 'save the quote'); }
};

export const updateQuote = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof quoteBody>;
    const cur = await findQuote(String(req.params.id));
    if (cur.orderId) throw new QuoteError(409, 'QUOTE_ORDERED', `${cur.ref_id} is already ${cur.order?.ref_id}; change the order instead.`);
    if (cur.status === 'Rejected') throw new QuoteError(409, 'QUOTE_CLOSED', `${cur.ref_id} was rejected; reopen it to change it.`);
    if (b.customer_id !== cur.customerId) throw new QuoteError(400, 'VALIDATION_ERROR', 'The customer of a quote can\'t change. Make a new quote.');
    const { lines, totals } = await linesFor(b);
    const q = await prisma.$transaction(async (tx) => {
      await tx.serviceQuoteLine.deleteMany({ where: { quoteId: cur.id } });
      // A sent quote that is changed has to be sent again; an accepted one (not ordered yet) stays
      // accepted, so a missing answer can be filled in before making the order.
      const keep = cur.status === 'Accepted' ? {} : { status: 'Draft' as const, sent_at: null };
      return tx.serviceQuote.update({ where: { id: cur.id }, data: { ...header(b), ...totals, ...keep, updated_by: userId(req), lines: { create: lines } }, include: quoteInclude });
    });
    await logAuditEvent({ req, action: 'SERVICE_QUOTE_UPDATED', entityType: 'ServiceQuote', entityId: q.id, metadata: { ref_id: q.ref_id, total: totals.total_amount, was: cur.status } });
    res.json({ success: true, data: present(q, await today()) });
  } catch (err) { fail(res, err, 'save the quote'); }
};

const MOVE_AUDIT = { send: 'SERVICE_QUOTE_SENT', accept: 'SERVICE_QUOTE_ACCEPTED', reject: 'SERVICE_QUOTE_REJECTED', reopen: 'SERVICE_QUOTE_REOPENED' } as const;

/** Status moves: send, accept, reject, reopen. */
const move = (action: 'send' | 'accept' | 'reject' | 'reopen') => async (req: Request, res: Response) => {
  try {
    const cur = await findQuote(String(req.params.id));
    const day = await today();
    const state = quoteState({ status: cur.status, valid_until: dateOf(cur.valid_until) }, day);
    const now = new Date();
    let data: Prisma.ServiceQuoteUpdateInput;
    if (action === 'send') {
      if (cur.status !== 'Draft' && cur.status !== 'Sent') throw new QuoteError(409, 'QUOTE_CLOSED', `${cur.ref_id} is already ${cur.status.toLowerCase()}.`);
      data = { status: 'Sent', sent_at: now };
    } else if (action === 'accept') {
      if (cur.status === 'Accepted') throw new QuoteError(409, 'QUOTE_CLOSED', `${cur.ref_id} is already accepted.`);
      if (cur.status === 'Rejected') throw new QuoteError(409, 'QUOTE_CLOSED', `${cur.ref_id} was rejected; reopen it first.`);
      data = { status: 'Accepted', accepted_at: now, ...(cur.sent_at ? {} : { sent_at: now }) };
    } else if (action === 'reject') {
      if (cur.status === 'Accepted' && cur.orderId) throw new QuoteError(409, 'QUOTE_ORDERED', `${cur.ref_id} is already an order (${cur.order?.ref_id}).`);
      if (cur.status === 'Rejected') throw new QuoteError(409, 'QUOTE_CLOSED', `${cur.ref_id} is already rejected.`);
      data = { status: 'Rejected', rejected_at: now, reject_reason: (req.body as z.infer<typeof rejectBody>).reason };
    } else {
      if (cur.orderId) throw new QuoteError(409, 'QUOTE_ORDERED', `${cur.ref_id} is already an order (${cur.order?.ref_id}).`);
      if (cur.status === 'Draft') throw new QuoteError(409, 'QUOTE_OPEN', `${cur.ref_id} is already a draft.`);
      data = { status: 'Draft', sent_at: null, accepted_at: null, rejected_at: null, reject_reason: null };
    }
    const q = await prisma.serviceQuote.update({ where: { id: cur.id }, data: { ...data, updated_by: userId(req) }, include: quoteInclude });
    await logAuditEvent({ req, action: MOVE_AUDIT[action], entityType: 'ServiceQuote', entityId: q.id, metadata: { ref_id: q.ref_id, was: state, ...(action === 'reject' ? { reason: q.reject_reason } : {}) } });
    res.json({ success: true, data: present(q, day) });
  } catch (err) { fail(res, err, `${action} the quote`); }
};
export const sendQuote = move('send');
export const acceptQuote = move('accept');
export const rejectQuote = move('reject');
export const reopenQuote = move('reopen');

/**
 * POST /job-orders/quotes/:id/order — an accepted quote becomes a draft job order with the same
 * lines, prices and costs (through New job order's own checks), to finish and confirm there. A line
 * without a start date starts tomorrow at 08:00 on the order.
 */
export const orderFromQuote = async (req: Request, res: Response) => {
  try {
    const q = await findQuote(String(req.params.id));
    if (q.orderId) throw new QuoteError(409, 'QUOTE_ORDERED', `${q.ref_id} is already ${q.order?.ref_id}.`);
    if (q.status !== 'Accepted') throw new QuoteError(409, 'QUOTE_NOT_ACCEPTED', 'Mark the quote accepted first.');
    const tz = await deploymentTimezone();
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: tz });
    const defaultStart = zonedWallTimeToUtcIso(tomorrow, '08:00', tz);
    const parsed = createJobOrderBody.safeParse({
      customer_id: q.customerId,
      customer_reference: q.ref_id,
      requested_by: q.contact_name,
      notes: [q.subject, q.notes].filter(Boolean).join('\n') || null,
      confirm: false,
      lines: q.lines.map((l) => ({
        service: l.service, service_type_id: l.serviceTypeId, spec_values: (l.spec_values as Record<string, string | boolean> | null) ?? null, service_rate_id: l.service === 'Transport' ? null : l.serviceRateId,
        quotation_id: l.service === 'Transport' ? l.quotationId : null,
        origin_location_id: l.origin_location_id, destination_location_id: l.destination_location_id, vehicle_type: l.vehicle_type,
        resource_type: l.service === 'Transport' ? null : l.description,
        rate_unit: l.service === 'Transport' ? null : l.rate_unit, planned_units: num(l.planned_units),
        site_name: l.site_name, quantity: l.quantity, unit_price: Number(l.unit_price), unit_cost: num(l.unit_cost), fulfilment: l.fulfilment,
        planned_start: (l.planned_start ?? new Date(defaultStart)).toISOString(), notes: l.notes,
      })),
    });
    if (!parsed.success) throw new QuoteError(400, 'VALIDATION_ERROR', `The quote can't become an order yet: ${parsed.error.issues[0]?.message ?? 'check its services'}.`);
    // Through New job order's own handler, so every check (catalogue, rates, places) applies.
    let code = 200; let payload: any;
    const fake: any = { status(c: number) { code = c; return fake; }, json(p: unknown) { payload = p; return fake; } };
    await createJobOrder({ ...req, body: parsed.data } as Request, fake as Response);
    if (code >= 400 || !payload?.data?.id) throw new QuoteError(code >= 400 ? code : 500, payload?.error?.code ?? 'ORDER_FAILED', payload?.error?.message ?? 'Could not make the order.');
    const order = payload.data as { id: string; ref_id: string };
    const updated = await prisma.serviceQuote.update({ where: { id: q.id }, data: { orderId: order.id, updated_by: userId(req) }, include: quoteInclude });
    await logAuditEvent({ req, action: 'SERVICE_QUOTE_ORDERED', entityType: 'ServiceQuote', entityId: q.id, metadata: { ref_id: q.ref_id, order: order.ref_id } });
    res.status(201).json({ success: true, data: present(updated, await today()), order: { id: order.id, ref_id: order.ref_id } });
  } catch (err) { fail(res, err, 'make the order'); }
};

export const deleteQuote = async (req: Request, res: Response) => {
  try {
    const q = await findQuote(String(req.params.id));
    if (q.orderId) throw new QuoteError(409, 'QUOTE_ORDERED', `${q.ref_id} is already ${q.order?.ref_id}; it stays with the order.`);
    await prisma.serviceQuote.update({ where: { id: q.id }, data: { deletedAt: new Date(), deleted_by: userId(req) } });
    await logAuditEvent({ req, action: 'SERVICE_QUOTE_DELETED', entityType: 'ServiceQuote', entityId: q.id, metadata: { ref_id: q.ref_id } });
    res.json({ success: true });
  } catch (err) { fail(res, err, 'delete the quote'); }
};

/** GET /job-orders/quotes/:id/pdf — what the customer gets: no costs or margins. */
export const quotePdf = async (req: Request, res: Response) => {
  try {
    const q = await findQuote(String(req.params.id));
    const settings = await prisma.settings.findFirst();
    const tz = settings?.timezone || (await deploymentTimezone());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${q.ref_id}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    renderServiceQuotePdf({
      settings: { companyLegalName: settings?.companyLegalName ?? 'MERCON', vatNumber: settings?.vatNumber ?? null, crNumber: settings?.crNumber ?? null, logoUrl: settings?.logoUrl ?? null },
      quote: present(q, await today()),
      timezone: tz,
    }, res);
  } catch (err) {
    if (!res.headersSent) fail(res, err, 'make the PDF');
    else res.end();
  }
};
