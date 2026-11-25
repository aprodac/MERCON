/**
 * Job orders (module `job-orders`, Admin + Operator) — one customer order with several service
 * lines: Transport (fulfilled by ordinary trips, created through the normal create-trip handler
 * so every rule of Create trip applies), Equipment and Manpower (fulfilled by work entries: one
 * per machine, one per crew, started and finished from the order page or the operator app).
 * Plan: docs/job-orders/JOB_ORDERS_PLAN.html
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { generateRefId } from '../utils/refId';
import { isUuid } from '../utils/uuid';
import { calculateBackendTripFinancials } from '../utils/tripFinancials';
import { createTrip, updateTripStatus } from './tripController';
import {
  UNSTARTED_TRIP_STATUSES,
  WORK_AS_TRIP,
  addMoney,
  emptyMoney,
  lineProgress,
  nextFutureStart,
  orderStatus,
  plannedMoney,
  routeLabel,
  sumTrips,
  tripBodyFor,
  tripStart,
  unitsFromTimes,
  wantedFor,
  workMoney,
  workPlannedEnd,
  type LineStop,
  type MoneyTrip,
  type OrderStatus,
  type PlanLine,
  type RateUnit,
} from '../services/jobOrders/engine';

const MAX_LINES = 20;
const MAX_PER_LINE = 50;
const MAX_HEADCOUNT = 500;

/* ─── Request shapes ─────────────────────────────────────────────────────── */

const money = z.coerce.number().min(0).max(10_000_000);
const optText = (max: number) => z.string().trim().max(max).optional().nullable();
const isoDate = z.string().refine((v) => !isNaN(Date.parse(v)), 'Use a date and time');
const optDate = isoDate.optional().nullable();

const stopInput = z.object({
  stop_type: z.enum(['Pickup', 'Dropoff', 'Rest']),
  leg_index: z.coerce.number().int().min(0).max(1).default(0),
  location_id: z.string().uuid().optional().nullable(),
  location_name: z.string().trim().max(200).optional().nullable(),
  lat: z.coerce.number().optional().nullable(),
  lng: z.coerce.number().optional().nullable(),
});

const lineInput = z.object({
  service: z.enum(['Transport', 'Equipment', 'Manpower']).default('Transport'),
  // Transport
  quotation_id: z.string().uuid().optional().nullable(),
  origin_location_id: z.string().uuid().optional().nullable(),
  destination_location_id: z.string().uuid().optional().nullable(),
  stops: z.array(stopInput).max(20).optional().nullable(),
  vehicle_type: optText(80),
  line_type: optText(80),
  billing_type: optText(40),
  driver_payout: money.optional().nullable(),
  // Equipment / manpower
  resource_type: optText(120),
  rate_unit: z.enum(['Hour', 'Day', 'Job']).optional().nullable(),
  planned_units: z.coerce.number().min(0).max(10_000).optional().nullable(),
  site_name: optText(200),
  // All
  quantity: z.coerce.number().int().min(1).max(MAX_HEADCOUNT),
  unit_price: money.optional().nullable(),
  fulfilment: z.enum(['OwnFleet', 'ThirdParty']).default('OwnFleet'),
  provider_id: z.string().uuid().optional().nullable(),
  unit_cost: money.optional().nullable(),
  planned_start: isoDate,
  interval_hours: z.coerce.number().int().min(0).max(24 * 31).default(0),
  duration_hours: z.coerce.number().min(0).max(24 * 31).optional().nullable(),
  notes: optText(1000),
}).superRefine((l, ctx) => {
  if (l.service !== 'Manpower' && l.quantity > MAX_PER_LINE) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quantity'], message: `At most ${MAX_PER_LINE} ${l.service === 'Transport' ? 'trips' : 'machines'} per line` });
  }
  if (l.service !== 'Transport') {
    if (!l.resource_type) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resource_type'], message: l.service === 'Equipment' ? 'Say which equipment' : 'Say which workers' });
    if (!l.rate_unit) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rate_unit'], message: 'Price per hour, day or job?' });
    if (l.rate_unit && l.rate_unit !== 'Job' && !(l.planned_units && l.planned_units > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['planned_units'], message: `How many ${l.rate_unit === 'Hour' ? 'hours' : 'days'}?` });
    }
  }
});

const header = {
  requested_by: optText(120),
  division: optText(120),
  customer_reference: optText(120),
  order_date: optDate,
  needed_by: optDate,
  notes: optText(4000),
};

export const createJobOrderBody = z.object({
  customer_id: z.string().uuid(),
  ...header,
  lines: z.array(lineInput).min(1, 'Add at least one service').max(MAX_LINES),
  /** true: confirm straight away and create the trips and work. */
  confirm: z.boolean().default(false),
});

export const updateJobOrderBody = z.object({
  ...header,
  /** Only while the order is a draft. */
  lines: z.array(lineInput).min(1, 'Add at least one service').max(MAX_LINES).optional(),
});

export const lineQuantityBody = z.object({
  quantity: z.coerce.number().int().min(1).max(MAX_HEADCOUNT),
});

export const cancelJobOrderBody = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const workUpdateBody = z.object({
  /** start: on site · finish: done · cancel · reopen: undo finish / cancel. */
  action: z.enum(['start', 'finish', 'cancel', 'reopen']).optional(),
  actual_start: optDate,
  actual_end: optDate,
  actual_units: z.coerce.number().min(0).max(10_000).optional().nullable(),
  headcount: z.coerce.number().int().min(1).max(MAX_HEADCOUNT).optional(),
  planned_start: optDate,
  resource_label: optText(120),
  operator_name: optText(120),
  reference: optText(120),
  notes: optText(1000),
});

export const addWorkBody = z.object({
  planned_start: optDate,
  headcount: z.coerce.number().int().min(1).max(MAX_HEADCOUNT).optional(),
});

export const listJobOrdersQuery = z.object({
  status: z.enum(['Draft', 'Confirmed', 'InProgress', 'Completed', 'Cancelled', 'Open', 'Attention']).optional(),
  service: z.enum(['Transport', 'Equipment', 'Manpower']).optional(),
  customer_id: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(500).default(25),
});

export const suggestionsQuery = z.object({
  customer_id: z.string().uuid().optional(),
});

type LineInput = z.infer<typeof lineInput>;

/* ─── Helpers ────────────────────────────────────────────────────────────── */

class OrderError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

const fail = (res: Response, err: unknown, what: string) => {
  if (err instanceof OrderError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  logger.error({ err }, `Job orders: ${what} failed`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}` } });
};

const userId = (req: Request) => (isUuid((req as any).user?.id) ? (req as any).user.id as string : null);
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? null : Number(d));
const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);

async function findOrderId(idOrRef: string): Promise<string> {
  const order = await prisma.jobOrder.findFirst({
    where: { deletedAt: null, ...(isUuid(idOrRef) ? { id: idOrRef } : { ref_id: idOrRef.toUpperCase() }) },
    select: { id: true },
  });
  if (!order) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  return order.id;
}

/** Same default as Create trip: a monthly card's daily price, else the quotation's rate. */
function quotationPrice(q: { rate: Prisma.Decimal; billing_type?: string | null; line_type?: string | null; operation_type?: string | null }): number {
  const monthly = [q.billing_type, q.line_type, q.operation_type].some((v) => (v || '').toLowerCase().includes('monthly'));
  return monthly ? Math.round((Number(q.rate) / 30) * 100) / 100 : Number(q.rate);
}

/** Turns a line from the form into what is stored. */
async function resolveLine(tx: Prisma.TransactionClient, customerId: string, line: LineInput, lineNo: number) {
  if (line.fulfilment === 'ThirdParty' && line.provider_id) {
    const provider = await tx.thirdPartyProvider.findFirst({ where: { id: line.provider_id }, select: { id: true } });
    if (!provider) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: partner not found.`);
  }
  const own = line.fulfilment === 'OwnFleet';
  const common = {
    line_no: lineNo,
    service: line.service,
    quantity: line.quantity,
    fulfilment: line.fulfilment,
    providerId: own ? null : (line.provider_id ?? null),
    planned_start: new Date(line.planned_start),
    interval_hours: line.interval_hours ?? 0,
    duration_hours: line.duration_hours ?? null,
    notes: line.notes ?? null,
  };

  if (line.service !== 'Transport') {
    return {
      ...common,
      quotationId: null,
      vehicle_type: null,
      line_type: null,
      billing_type: null,
      resource_type: line.resource_type ?? null,
      rate_unit: (line.rate_unit ?? 'Day') as RateUnit,
      planned_units: line.rate_unit === 'Job' ? null : (line.planned_units ?? null),
      site_name: line.site_name ?? null,
      unit_price: line.unit_price ?? null,
      driver_payout: null,
      unit_cost: line.unit_cost ?? null,
      stops: Prisma.DbNull,
    };
  }

  let quotation: Awaited<ReturnType<typeof tx.quotation.findFirst>> = null;
  if (line.quotation_id) {
    quotation = await tx.quotation.findFirst({ where: { id: line.quotation_id, customerId, deletedAt: null } });
    if (!quotation) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: the quotation isn't one of this customer's.`);
  }

  let stops: LineStop[] = [];
  if (line.stops?.length) {
    stops = line.stops.map((s) => ({
      stop_type: s.stop_type, leg_index: s.leg_index ?? 0, location_id: s.location_id ?? null,
      location_name: s.location_name ?? null, lat: s.lat ?? null, lng: s.lng ?? null,
    }));
  } else if (line.origin_location_id && line.destination_location_id) {
    const locs = await tx.location.findMany({
      where: { id: { in: [line.origin_location_id, line.destination_location_id] }, customerId, deletedAt: null },
      select: { id: true, name: true, lat: true, lng: true },
    });
    const byId = new Map(locs.map((l) => [l.id, l]));
    const from = byId.get(line.origin_location_id);
    const to = byId.get(line.destination_location_id);
    if (!from || !to) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: pick places from this customer's locations.`);
    stops = [
      { stop_type: 'Pickup', leg_index: 0, location_id: from.id, location_name: from.name, lat: from.lat, lng: from.lng },
      { stop_type: 'Dropoff', leg_index: 0, location_id: to.id, location_name: to.name, lat: to.lat, lng: to.lng },
    ];
  } else if (quotation) {
    const qStops = await tx.quotationStop.findMany({
      where: { quotationId: quotation.id },
      include: { location: { select: { id: true, name: true, lat: true, lng: true } } },
      orderBy: [{ leg_index: 'asc' }, { sequence: 'asc' }],
    });
    stops = qStops.map((s) => ({
      stop_type: s.stop_type as LineStop['stop_type'], leg_index: s.leg_index,
      location_id: s.locationId, location_name: s.location?.name ?? s.source_label ?? null,
      lat: s.location?.lat ?? null, lng: s.location?.lng ?? null,
    }));
  }
  if (stops.length < 2) {
    throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: pick a quotation with a route, or a from and to place.`);
  }

  return {
    ...common,
    quotationId: quotation?.id ?? null,
    vehicle_type: line.vehicle_type ?? quotation?.source_vehicle_label ?? quotation?.vehicle_class ?? null,
    line_type: line.line_type ?? quotation?.line_type ?? null,
    billing_type: line.billing_type ?? quotation?.operation_type ?? null,
    resource_type: null,
    rate_unit: 'Trip' as RateUnit,
    planned_units: null,
    site_name: null,
    unit_price: line.unit_price ?? (quotation ? quotationPrice(quotation as any) : null),
    driver_payout: own ? (line.driver_payout ?? num(quotation?.driver_payout)) : null,
    unit_cost: own ? null : (line.unit_cost ?? 0),
    stops: stops as unknown as Prisma.InputJsonValue,
  };
}

function headerData(body: z.infer<typeof updateJobOrderBody>) {
  const out: Prisma.JobOrderUpdateInput = {};
  if (body.requested_by !== undefined) out.requested_by = body.requested_by || null;
  if (body.division !== undefined) out.division = body.division || null;
  if (body.customer_reference !== undefined) out.customer_reference = body.customer_reference || null;
  if (body.order_date) out.order_date = new Date(body.order_date);
  if (body.needed_by !== undefined) out.needed_by = toDate(body.needed_by);
  if (body.notes !== undefined) out.notes = body.notes || null;
  return out;
}

/* ─── Loading an order with its trips, work and money ────────────────────── */

const tripInclude = {
  driver: { select: { id: true, first_name: true, last_name: true } },
  vehicle: { select: { id: true, plate_number: true } },
  quotation: { select: { rate: true, driver_payout: true, pricing_basis: true } },
  charges: { select: { amount: true } },
  subcontract: { select: { cost: true, driverName: true, vehiclePlate: true, provider: { select: { name: true } } } },
  stops: {
    where: { deletedAt: null },
    select: { stop_type: true, stop_sequence: true, location_name: true, actual_arrival: true, actual_departure: true, location: { select: { name: true } } },
    orderBy: { stop_sequence: 'asc' },
  },
} satisfies Prisma.TripInclude;

const orderInclude = {
  customer: { select: { id: true, name: true, logo_url: true } },
  lines: {
    orderBy: { line_no: 'asc' },
    include: {
      quotation: { select: { id: true, quotation_number: true, name: true } },
      provider: { select: { id: true, name: true } },
      trips: { where: { deletedAt: null }, include: tripInclude, orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }] },
      works: { orderBy: { work_no: 'asc' } },
    },
  },
} satisfies Prisma.JobOrderInclude;

type LoadedOrder = Prisma.JobOrderGetPayload<{ include: typeof orderInclude }>;
type LoadedLine = LoadedOrder['lines'][number];
type LoadedTrip = LoadedLine['trips'][number];

async function expensesByTrip(tripIds: string[]): Promise<Map<string, number>> {
  if (!tripIds.length) return new Map();
  const sums = await prisma.expense.groupBy({
    by: ['tripId'], where: { tripId: { in: tripIds }, deletedAt: null }, _sum: { amount: true, vat_amount: true },
  });
  // Net of reclaimable VAT, like Trip profitability
  return new Map(sums.map((e) => [e.tripId as string, Number(e._sum.amount ?? 0) - Number(e._sum.vat_amount ?? 0)]));
}

function tripMoney(t: LoadedTrip, expenses: Map<string, number>): MoneyTrip {
  const fin = calculateBackendTripFinancials(t as any);
  return {
    status: t.status,
    price: fin.totalCustomerBilling,
    driverPay: t.is_third_party ? 0 : fin.totalDriverPayout,
    subcontract: t.is_third_party ? fin.totalDriverPayout : 0,
    expenses: expenses.get(t.id) ?? 0,
  };
}

const planOf = (l: LoadedLine): PlanLine => ({
  service: l.service, quantity: l.quantity, rate_unit: l.rate_unit, planned_units: num(l.planned_units),
  unit_price: num(l.unit_price), driver_payout: num(l.driver_payout), unit_cost: num(l.unit_cost), fulfilment: l.fulfilment,
});

const NEEDS_DRIVER = ['Draft', 'Scheduled'];

interface TimelineEvent { at: Date; kind: string; text: string; ref?: string | null }

function timelineOf(o: LoadedOrder): TimelineEvent[] {
  const ev: TimelineEvent[] = [{ at: o.createdAt, kind: 'created', text: `Order ${o.ref_id} created` }];
  if (o.confirmed_at) ev.push({ at: o.confirmed_at, kind: 'confirmed', text: 'Confirmed and sent to dispatch' });
  if (o.cancelled_at) ev.push({ at: o.cancelled_at, kind: 'cancelled', text: `Cancelled${o.cancel_reason ? `: ${o.cancel_reason}` : ''}` });
  for (const l of o.lines) {
    for (const t of l.trips) {
      if (t.actual_start) ev.push({ at: t.actual_start, kind: 'trip_started', text: `${t.ref_id ?? 'Trip'} on the road`, ref: t.ref_id });
      if (t.actual_end) ev.push({ at: t.actual_end, kind: 'trip_done', text: `${t.ref_id ?? 'Trip'} delivered`, ref: t.ref_id });
    }
    for (const w of l.works) {
      const what = `${l.resource_type ?? l.service}${w.resource_label ? ` (${w.resource_label})` : ''}`;
      if (w.actual_start) ev.push({ at: w.actual_start, kind: 'work_started', text: `${what} started at ${l.site_name ?? 'site'}` });
      if (w.actual_end) ev.push({ at: w.actual_end, kind: 'work_done', text: `${what} finished` });
      if (w.cancelled_at) ev.push({ at: w.cancelled_at, kind: 'work_cancelled', text: `${what} cancelled` });
    }
  }
  return ev.sort((a, b) => b.at.getTime() - a.at.getTime());
}

function presentOrder(o: LoadedOrder, expenses: Map<string, number>, full: boolean) {
  let actual = emptyMoney();
  let planned = emptyMoney();
  let needsDriver = 0;
  const now = Date.now();
  const lines = o.lines.map((l) => {
    const stops = (l.stops as unknown as LineStop[] | null) ?? [];
    const plan = planOf(l);
    const planMoney = plannedMoney(plan);
    const tripsMoney = l.trips.map((t) => ({ t, m: tripMoney(t, expenses) }));
    const worksMoney = l.works.map((w) => ({ w, m: workMoney(plan, { status: w.status, headcount: w.headcount, actual_units: num(w.actual_units) }) }));
    const act = sumTrips([...tripsMoney.map((x) => x.m), ...worksMoney.map((x) => x.m)]);
    const statuses = l.service === 'Transport' ? l.trips.map((t) => t.status) : l.works.map((w) => WORK_AS_TRIP[w.status]);
    const progress = lineProgress(wantedFor(l.service, l.quantity), statuses);
    const unassigned = l.trips.filter((t) => !t.is_third_party && !t.driverId && NEEDS_DRIVER.includes(t.status)).length;
    needsDriver += unassigned;
    actual = addMoney(actual, act);
    planned = addMoney(planned, planMoney);
    return {
      id: l.id,
      line_no: l.line_no,
      service: l.service,
      quotation: l.quotation ? { id: l.quotation.id, number: l.quotation.quotation_number, name: l.quotation.name } : null,
      vehicle_type: l.vehicle_type,
      line_type: l.line_type,
      billing_type: l.billing_type,
      resource_type: l.resource_type,
      rate_unit: l.rate_unit,
      planned_units: num(l.planned_units),
      site_name: l.site_name,
      quantity: l.quantity,
      unit_price: num(l.unit_price),
      driver_payout: num(l.driver_payout),
      fulfilment: l.fulfilment,
      provider: l.provider,
      unit_cost: num(l.unit_cost),
      planned_start: l.planned_start,
      interval_hours: l.interval_hours,
      duration_hours: l.duration_hours,
      stops,
      route: l.service === 'Transport' ? routeLabel(stops) : l.site_name,
      notes: l.notes,
      progress,
      needs_driver: unassigned,
      planned: planMoney,
      actual: act,
      ...(full ? {
        trips: tripsMoney.map(({ t, m }) => {
          const pickup = t.stops.find((s) => s.stop_type === 'Pickup');
          const drop = [...t.stops].reverse().find((s) => s.stop_type === 'Dropoff');
          return {
            id: t.id,
            ref_id: t.ref_id,
            status: t.status,
            planned_start: t.planned_start,
            planned_end: t.planned_end,
            actual_start: t.actual_start,
            actual_end: t.actual_end,
            driver: t.driver ? { id: t.driver.id, name: `${t.driver.first_name} ${t.driver.last_name}`.trim() } : null,
            vehicle: t.vehicle ? { id: t.vehicle.id, plate: t.vehicle.plate_number } : null,
            is_third_party: t.is_third_party,
            partner: t.subcontract ? { name: t.subcontract.provider?.name ?? null, driver: t.subcontract.driverName, plate: t.subcontract.vehiclePlate } : null,
            arrived_at: drop?.actual_arrival ?? null,
            unloaded_at: drop?.actual_departure ?? null,
            loaded_at: pickup?.actual_departure ?? null,
            price: m.price,
            cost: Math.round((m.driverPay + m.subcontract + m.expenses) * 100) / 100,
          };
        }),
        works: worksMoney.map(({ w, m }) => ({
          id: w.id,
          work_no: w.work_no,
          status: w.status,
          headcount: w.headcount,
          planned_start: w.planned_start,
          planned_end: w.planned_end,
          actual_start: w.actual_start,
          actual_end: w.actual_end,
          actual_units: num(w.actual_units),
          billed_units: l.rate_unit === 'Job' ? 1 : (num(w.actual_units) ?? num(l.planned_units) ?? 0),
          resource_label: w.resource_label,
          operator_name: w.operator_name,
          reference: w.reference,
          notes: w.notes,
          late: w.status === 'Planned' && !!w.planned_start && w.planned_start.getTime() < now - 30 * 60_000,
          price: m.price,
          cost: Math.round(((m.operating ?? 0) + m.subcontract) * 100) / 100,
        })),
      } : {}),
    };
  });
  const status: OrderStatus = orderStatus(o.status, lines.map((l) => l.progress));
  const progress = {
    wanted: lines.reduce((s, l) => s + l.progress.wanted, 0),
    active: lines.reduce((s, l) => s + l.progress.active, 0),
    started: lines.reduce((s, l) => s + l.progress.started, 0),
    done: lines.reduce((s, l) => s + l.progress.done, 0),
    missing: o.status === 'Confirmed' ? lines.reduce((s, l) => s + l.progress.missing, 0) : 0,
  };
  const overdue = !!o.needed_by && o.needed_by.getTime() < now && (status === 'Confirmed' || status === 'InProgress');
  const attention = {
    needs_driver: status === 'Cancelled' || status === 'Draft' ? 0 : needsDriver,
    missing: progress.missing,
    overdue,
  };
  return {
    id: o.id,
    ref_id: o.ref_id,
    customer: o.customer,
    requested_by: o.requested_by,
    division: o.division,
    customer_reference: o.customer_reference,
    order_date: o.order_date,
    needed_by: o.needed_by,
    notes: o.notes,
    stored_status: o.status,
    status,
    confirmed_at: o.confirmed_at,
    cancelled_at: o.cancelled_at,
    cancel_reason: o.cancel_reason,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    services: [...new Set(o.lines.map((l) => l.service))],
    lines,
    progress,
    attention,
    needs_attention: attention.needs_driver > 0 || attention.missing > 0 || attention.overdue,
    planned,
    actual,
    /** What to show: the real figures once confirmed, the plan before. */
    money: o.status === 'Draft' ? planned : actual,
    ...(full ? { timeline: timelineOf(o) } : {}),
  };
}

async function loadOrder(id: string, full = true) {
  const o = await prisma.jobOrder.findFirst({ where: { id, deletedAt: null }, include: orderInclude });
  if (!o) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  const expenses = await expensesByTrip(o.lines.flatMap((l) => l.trips.map((t) => t.id)));
  return presentOrder(o, expenses, full);
}

/* ─── Creating and cancelling trips and work ─────────────────────────────── */

/** Runs a handler of the trips API in-process and captures its answer (as Repeat trips does). */
async function callHandler(
  handler: (req: Request, res: Response) => Promise<unknown>,
  req: Request,
  init: { body: unknown; params?: Record<string, string>; allowScheduleClash?: boolean },
): Promise<{ code: number; payload: any }> {
  let code = 200;
  let payload: any;
  const res: any = { status(c: number) { code = c; return res; }, json(p: unknown) { payload = p; return res; } };
  await handler({ user: (req as any).user, body: init.body, params: init.params ?? {}, query: {}, allowScheduleClash: init.allowScheduleClash } as unknown as Request, res as Response);
  return { code, payload };
}

interface SyncResult {
  created: { line_no: number; trip_id: string; ref_id: string | null }[];
  work_created: { line_no: number; work_id: string }[];
  failed: { line_no: number; trip_number: number; message: string }[];
}

type SyncLine = Prisma.JobOrderLineGetPayload<{ include: { trips: { select: { status: true } }; works: { select: { status: true; work_no: true } } } }>;

/** The work entry fields for the n-th machine / the crew of a line. */
function workData(line: SyncLine, n: number, workNo: number, by: string | null) {
  const start = line.planned_start ? tripStart(line.planned_start, n, line.interval_hours) : null;
  return {
    lineId: line.id,
    work_no: workNo,
    headcount: line.service === 'Manpower' ? line.quantity : 1,
    planned_start: start,
    planned_end: start ? workPlannedEnd(start, line.rate_unit, num(line.planned_units), line.duration_hours) : null,
    created_by: by,
  };
}

/** Creates the trips and work a confirmed order's lines still need. Safe to run again: it only fills the gap. */
async function createMissing(req: Request, orderId: string): Promise<SyncResult> {
  const order = await prisma.jobOrder.findFirst({
    where: { id: orderId, deletedAt: null },
    include: { lines: { orderBy: { line_no: 'asc' }, include: { trips: { where: { deletedAt: null }, select: { status: true } }, works: { select: { status: true, work_no: true } } } } },
  });
  if (!order) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  const out: SyncResult = { created: [], work_created: [], failed: [] };
  const by = userId(req);
  for (const line of order.lines) {
    if (line.service !== 'Transport') {
      const live = line.works.filter((w) => w.status !== 'Cancelled').length;
      let nextNo = line.works.reduce((m, w) => Math.max(m, w.work_no), 0) + 1;
      for (let n = live; n < wantedFor(line.service, line.quantity); n++) {
        const w = await prisma.jobOrderWork.create({ data: workData(line, n, nextNo++, by), select: { id: true } });
        out.work_created.push({ line_no: line.line_no, work_id: w.id });
      }
      continue;
    }
    const existing = line.trips.filter((t) => t.status !== 'Cancelled').length;
    for (let n = existing; n < line.quantity; n++) {
      const body = tripBodyFor(order.customerId, {
        quotationId: line.quotationId, vehicle_type: line.vehicle_type, line_type: line.line_type, billing_type: line.billing_type,
        quantity: line.quantity, unit_price: num(line.unit_price), driver_payout: num(line.driver_payout), unit_cost: num(line.unit_cost),
        fulfilment: line.fulfilment, providerId: line.providerId, planned_start: line.planned_start,
        interval_hours: line.interval_hours, duration_hours: line.duration_hours, stops: line.stops as unknown as LineStop[] | null,
      }, n);
      const { code, payload } = await callHandler(createTrip, req, { body });
      const trip = payload?.data;
      if (code === 201 && trip?.id) {
        await prisma.trip.update({ where: { id: trip.id }, data: { jobOrderLineId: line.id } });
        out.created.push({ line_no: line.line_no, trip_id: trip.id, ref_id: trip.ref_id ?? null });
      } else {
        out.failed.push({ line_no: line.line_no, trip_number: n + 1, message: payload?.error?.message || 'The trip could not be created' });
        break; // the next trips of this line would fail the same way
      }
    }
  }
  return out;
}

/** Cancels the given trips through the normal status change. */
async function cancelTrips(req: Request, tripIds: string[]) {
  const failed: { trip_id: string; message: string }[] = [];
  for (const id of tripIds) {
    const { code, payload } = await callHandler(updateTripStatus, req, { body: { status: 'Cancelled' }, params: { id } });
    if (code >= 300) failed.push({ trip_id: id, message: payload?.error?.message || 'Could not cancel the trip' });
  }
  return failed;
}

/* ─── Handlers ───────────────────────────────────────────────────────────── */

/** GET /job-orders */
export const listJobOrders = async (req: Request, res: Response) => {
  try {
    const q = req.query as unknown as z.infer<typeof listJobOrdersQuery>;
    const storedFilter: Prisma.JobOrderWhereInput['status'] =
      q.status === 'Draft' || q.status === 'Cancelled' ? q.status
        : q.status ? 'Confirmed' : undefined;
    const search = q.search?.trim();
    const where: Prisma.JobOrderWhereInput = {
      deletedAt: null,
      ...(storedFilter ? { status: storedFilter } : {}),
      ...(q.customer_id ? { customerId: q.customer_id } : {}),
      ...(q.service ? { lines: { some: { service: q.service } } } : {}),
      ...(q.from || q.to ? { order_date: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999Z`) } : {}) } } : {}),
      ...(search ? {
        OR: [
          { ref_id: { contains: search, mode: 'insensitive' } },
          { customer_reference: { contains: search, mode: 'insensitive' } },
          { division: { contains: search, mode: 'insensitive' } },
          { requested_by: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { lines: { some: { OR: [
            { resource_type: { contains: search, mode: 'insensitive' } },
            { site_name: { contains: search, mode: 'insensitive' } },
            { vehicle_type: { contains: search, mode: 'insensitive' } },
            { trips: { some: { ref_id: { contains: search, mode: 'insensitive' } } } },
          ] } } },
        ],
      } : {}),
    };
    // Status past "Confirmed" is worked out from the trips and work, so filter after loading.
    const rows = await prisma.jobOrder.findMany({ where, include: orderInclude, orderBy: [{ order_date: 'desc' }, { createdAt: 'desc' }], take: 1000 });
    const expenses = await expensesByTrip(rows.flatMap((o) => o.lines.flatMap((l) => l.trips.map((t) => t.id))));
    let orders = rows.map((o) => presentOrder(o, expenses, false));
    if (q.status === 'Open') orders = orders.filter((o) => o.status === 'Confirmed' || o.status === 'InProgress');
    else if (q.status === 'Attention') orders = orders.filter((o) => o.needs_attention);
    else if (q.status === 'Confirmed' || q.status === 'InProgress' || q.status === 'Completed') orders = orders.filter((o) => o.status === q.status);

    const counts: Record<OrderStatus, number> = { Draft: 0, Confirmed: 0, InProgress: 0, Completed: 0, Cancelled: 0 };
    let total = emptyMoney();
    let attention = 0;
    for (const o of orders) {
      counts[o.status]++;
      if (o.needs_attention) attention++;
      if (o.status !== 'Cancelled') total = addMoney(total, o.money);
    }
    const start = (q.page - 1) * q.per_page;
    res.json({
      success: true,
      data: orders.slice(start, start + q.per_page),
      summary: { counts, open: counts.Confirmed + counts.InProgress, attention, money: total },
      meta: { page: q.page, per_page: q.per_page, total: orders.length },
    });
  } catch (err) {
    fail(res, err, 'load the orders');
  }
};

/** GET /job-orders/suggestions?customer_id= — names, divisions, equipment and sites used before. */
export const getJobOrderSuggestions = async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.query as z.infer<typeof suggestionsQuery>;
    const orders = await prisma.jobOrder.findMany({
      where: { deletedAt: null, ...(customer_id ? { customerId: customer_id } : {}) },
      select: { requested_by: true, division: true, lines: { select: { service: true, resource_type: true, site_name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))].slice(0, 30);
    const lines = orders.flatMap((o) => o.lines);
    res.json({
      success: true,
      data: {
        requested_by: uniq(orders.map((o) => o.requested_by)),
        division: uniq(orders.map((o) => o.division)),
        equipment: uniq(lines.filter((l) => l.service === 'Equipment').map((l) => l.resource_type)),
        manpower: uniq(lines.filter((l) => l.service === 'Manpower').map((l) => l.resource_type)),
        sites: uniq(lines.map((l) => l.site_name)),
      },
    });
  } catch (err) {
    fail(res, err, 'load suggestions');
  }
};

/** GET /job-orders/:id (id or ORD-0001) */
export const getJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'load the order');
  }
};

/** Creates an order with the next free ORD- number (retries if two saves take the same one). */
async function createOrderRecord(data: (ref: string) => Prisma.JobOrderCreateInput): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const ref_id = await generateRefId('ORD', () => prisma.jobOrder.findMany({ select: { ref_id: true } }));
      const order = await prisma.jobOrder.create({ data: data(ref_id), select: { id: true } });
      return order.id;
    } catch (err: any) {
      if (err?.code === 'P2002' && attempt < 3) continue;
      throw err;
    }
  }
}

/** POST /job-orders — saves a draft, or confirms it and creates the trips and work when `confirm` is true. */
export const createJobOrder = async (req: Request, res: Response) => {
  try {
    const body = req.body as z.infer<typeof createJobOrderBody>;
    const createdBy = userId(req);
    const customer = await prisma.customer.findFirst({ where: { id: body.customer_id, deletedAt: null }, select: { id: true } });
    if (!customer) throw new OrderError(400, 'VALIDATION_ERROR', 'Customer not found');
    const lines = await prisma.$transaction(async (tx) => {
      const out = [];
      for (let i = 0; i < body.lines.length; i++) out.push(await resolveLine(tx, body.customer_id, body.lines[i], i + 1));
      return out;
    });
    const orderId = await createOrderRecord((ref_id) => ({
      ref_id,
      customer: { connect: { id: body.customer_id } },
      requested_by: body.requested_by || null,
      division: body.division || null,
      customer_reference: body.customer_reference || null,
      ...(body.order_date ? { order_date: new Date(body.order_date) } : {}),
      needed_by: toDate(body.needed_by),
      notes: body.notes || null,
      created_by: createdBy,
      lines: { create: lines.map(({ providerId, quotationId, ...l }) => ({ ...l, ...(providerId ? { provider: { connect: { id: providerId } } } : {}), ...(quotationId ? { quotation: { connect: { id: quotationId } } } : {}) })) },
    }));

    let sync: SyncResult | null = null;
    if (body.confirm) {
      await prisma.jobOrder.update({ where: { id: orderId }, data: { status: 'Confirmed', confirmed_at: new Date(), updated_by: createdBy } });
      sync = await createMissing(req, orderId);
    }
    res.status(201).json({ success: true, data: await loadOrder(orderId), ...(sync ? { trips: sync } : {}) });
  } catch (err) {
    fail(res, err, 'save the order');
  }
};

/** POST /job-orders/:id/duplicate — a new draft with the same customer and services, dated forward. */
export const duplicateJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const src = await prisma.jobOrder.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { line_no: 'asc' } } } });
    const now = new Date();
    const newId = await createOrderRecord((ref_id) => ({
      ref_id,
      customer: { connect: { id: src.customerId } },
      requested_by: src.requested_by,
      division: src.division,
      notes: src.notes,
      created_by: userId(req),
      lines: {
        create: src.lines.map((l) => ({
          line_no: l.line_no, service: l.service,
          ...(l.quotationId ? { quotation: { connect: { id: l.quotationId } } } : {}),
          vehicle_type: l.vehicle_type, line_type: l.line_type, billing_type: l.billing_type,
          resource_type: l.resource_type, rate_unit: l.rate_unit, planned_units: l.planned_units, site_name: l.site_name,
          quantity: l.quantity, unit_price: l.unit_price, driver_payout: l.driver_payout, fulfilment: l.fulfilment,
          ...(l.providerId ? { provider: { connect: { id: l.providerId } } } : {}),
          unit_cost: l.unit_cost,
          planned_start: l.planned_start ? nextFutureStart(l.planned_start, now) : null,
          interval_hours: l.interval_hours, duration_hours: l.duration_hours,
          stops: (l.stops as Prisma.InputJsonValue | null) ?? Prisma.DbNull, specs: (l.specs as Prisma.InputJsonValue | null) ?? Prisma.DbNull, notes: l.notes,
        })),
      },
    }));
    res.status(201).json({ success: true, data: await loadOrder(newId) });
  } catch (err) {
    fail(res, err, 'repeat the order');
  }
};

/** PATCH /job-orders/:id — order details any time; the services only while it is a draft. */
export const updateJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof updateJobOrderBody>;
    const by = userId(req);
    await prisma.$transaction(async (tx) => {
      const order = await tx.jobOrder.findUniqueOrThrow({ where: { id }, select: { status: true, customerId: true } });
      if (order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is cancelled.');
      if (body.lines) {
        if (order.status !== 'Draft') {
          throw new OrderError(409, 'ORDER_CONFIRMED', 'The services of a confirmed order can\'t be replaced. Change a line\'s quantity instead.');
        }
        const lines = [];
        for (let i = 0; i < body.lines.length; i++) lines.push(await resolveLine(tx, order.customerId, body.lines[i], i + 1));
        await tx.jobOrderLine.deleteMany({ where: { orderId: id } });
        await tx.jobOrderLine.createMany({ data: lines.map((l) => ({ ...l, orderId: id })) });
      }
      await tx.jobOrder.update({ where: { id }, data: { ...headerData(body), updated_by: by, version: { increment: 1 } } });
    });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'save the order');
  }
};

/**
 * POST /job-orders/:id/confirm — confirms a draft and creates its trips and work. On a confirmed
 * order it creates only what is still missing (e.g. after a trip failed), so it is safe to press again.
 */
export const confirmJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const order = await prisma.jobOrder.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is cancelled.');
    if (order.status === 'Draft') {
      // Only one request turns a draft into a confirmed order
      const moved = await prisma.jobOrder.updateMany({ where: { id, status: 'Draft' }, data: { status: 'Confirmed', confirmed_at: new Date(), updated_by: userId(req) } });
      if (moved.count === 0) throw new OrderError(409, 'ALREADY_CONFIRMED', 'The order was just confirmed by someone else.');
    }
    const sync = await createMissing(req, id);
    res.json({ success: true, data: await loadOrder(id), trips: sync });
  } catch (err) {
    fail(res, err, 'confirm the order');
  }
};

/**
 * PATCH /job-orders/:id/lines/:lineId — changes a line's quantity. Transport: more trips are
 * created at once, fewer cancels the latest trips that haven't started. Equipment: the same with
 * machines. Manpower: the crew's headcount, on work not yet done.
 */
export const updateJobOrderLineQuantity = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const { quantity } = req.body as z.infer<typeof lineQuantityBody>;
    const line = await prisma.jobOrderLine.findFirst({
      where: { id: String(req.params.lineId), orderId: id },
      include: {
        order: { select: { status: true } },
        trips: { where: { deletedAt: null }, select: { id: true, status: true, planned_start: true, createdAt: true } },
        works: { select: { id: true, status: true, work_no: true } },
      },
    });
    if (!line) throw new OrderError(404, 'NOT_FOUND', 'Service line not found');
    if (line.order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is cancelled.');
    if (line.service !== 'Manpower' && quantity > MAX_PER_LINE) throw new OrderError(400, 'VALIDATION_ERROR', `At most ${MAX_PER_LINE} per line.`);

    let sync: SyncResult | null = null;
    let cancelFailed: { trip_id: string; message: string }[] = [];
    const confirmed = line.order.status === 'Confirmed';

    if (confirmed && line.service === 'Transport') {
      const live = line.trips.filter((t) => t.status !== 'Cancelled');
      if (quantity < live.length) {
        const unstarted = live
          .filter((t) => (UNSTARTED_TRIP_STATUSES as readonly string[]).includes(t.status))
          .sort((a, b) => (b.planned_start?.getTime() ?? 0) - (a.planned_start?.getTime() ?? 0) || b.createdAt.getTime() - a.createdAt.getTime());
        const toCancel = live.length - quantity;
        if (unstarted.length < toCancel) {
          throw new OrderError(409, 'TRIPS_STARTED', `Only ${unstarted.length} of this line's trips haven't started, so it can't go below ${live.length - unstarted.length}.`);
        }
        await prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } });
        cancelFailed = await cancelTrips(req, unstarted.slice(0, toCancel).map((t) => t.id));
      } else {
        await prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } });
        sync = await createMissing(req, id);
      }
    } else if (confirmed && line.service === 'Equipment') {
      const live = line.works.filter((w) => w.status !== 'Cancelled');
      if (quantity < live.length) {
        const planned = live.filter((w) => w.status === 'Planned').sort((a, b) => b.work_no - a.work_no);
        const toCancel = live.length - quantity;
        if (planned.length < toCancel) {
          throw new OrderError(409, 'WORK_STARTED', `Only ${planned.length} of these machines haven't started, so it can't go below ${live.length - planned.length}.`);
        }
        await prisma.$transaction([
          prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } }),
          prisma.jobOrderWork.updateMany({ where: { id: { in: planned.slice(0, toCancel).map((w) => w.id) } }, data: { status: 'Cancelled', cancelled_at: new Date(), updated_by: userId(req) } }),
        ]);
      } else {
        await prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } });
        sync = await createMissing(req, id);
      }
    } else if (confirmed && line.service === 'Manpower') {
      await prisma.$transaction([
        prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } }),
        prisma.jobOrderWork.updateMany({ where: { lineId: line.id, status: { in: ['Planned', 'InProgress'] } }, data: { headcount: quantity, updated_by: userId(req) } }),
      ]);
    } else {
      await prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } });
    }
    await prisma.jobOrder.update({ where: { id }, data: { updated_by: userId(req), version: { increment: 1 } } });
    res.json({ success: true, data: await loadOrder(id), ...(sync ? { trips: sync } : {}), ...(cancelFailed.length ? { cancel_failed: cancelFailed } : {}) });
  } catch (err) {
    fail(res, err, 'change the line');
  }
};

/** POST /job-orders/:id/lines/:lineId/work — one more machine or crew shift on a confirmed equipment / manpower line. */
export const addJobOrderWork = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof addWorkBody>;
    const line = await prisma.jobOrderLine.findFirst({
      where: { id: String(req.params.lineId), orderId: id },
      include: { order: { select: { status: true } }, trips: { select: { status: true } }, works: { select: { status: true, work_no: true } } },
    });
    if (!line) throw new OrderError(404, 'NOT_FOUND', 'Service line not found');
    if (line.service === 'Transport') throw new OrderError(400, 'VALIDATION_ERROR', 'Add trips by changing the number of trips.');
    if (line.order.status !== 'Confirmed') throw new OrderError(409, 'NOT_CONFIRMED', 'Confirm the order first.');
    const nextNo = line.works.reduce((m, w) => Math.max(m, w.work_no), 0) + 1;
    const data = workData(line, 0, nextNo, userId(req));
    const start = body.planned_start ? new Date(body.planned_start) : data.planned_start;
    await prisma.jobOrderWork.create({
      data: {
        ...data,
        planned_start: start,
        planned_end: start ? workPlannedEnd(start, line.rate_unit, num(line.planned_units), line.duration_hours) : null,
        ...(body.headcount ? { headcount: body.headcount } : {}),
      },
    });
    res.status(201).json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'add the work');
  }
};

/**
 * PATCH /job-orders/:id/work/:workId — start / finish / cancel / reopen a machine's or crew's
 * work, and record who did it, the timesheet number and the billable hours or days.
 */
export const updateJobOrderWork = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof workUpdateBody>;
    const work = await prisma.jobOrderWork.findFirst({
      where: { id: String(req.params.workId), line: { orderId: id } },
      include: { line: { select: { rate_unit: true, planned_units: true, duration_hours: true, order: { select: { status: true } } } } },
    });
    if (!work) throw new OrderError(404, 'NOT_FOUND', 'Work not found');
    if (work.line.order.status !== 'Confirmed') throw new OrderError(409, 'NOT_CONFIRMED', work.line.order.status === 'Draft' ? 'Confirm the order first.' : 'This order is cancelled.');

    const now = new Date();
    const data: Prisma.JobOrderWorkUpdateInput = { updated_by: userId(req) };
    let start = body.actual_start ? new Date(body.actual_start) : work.actual_start;
    let end = body.actual_end ? new Date(body.actual_end) : work.actual_end;

    switch (body.action) {
      case 'start':
        if (work.status !== 'Planned') throw new OrderError(409, 'BAD_STATE', 'This work has already started.');
        start = start ?? now;
        if (start.getTime() > now.getTime() + 5 * 60_000) throw new OrderError(400, 'VALIDATION_ERROR', 'The start can\'t be in the future.');
        Object.assign(data, { status: 'InProgress', actual_start: start });
        break;
      case 'finish': {
        if (work.status === 'Done' || work.status === 'Cancelled') throw new OrderError(409, 'BAD_STATE', 'This work is already closed.');
        start = start ?? work.planned_start ?? now;
        end = end ?? now;
        if (end.getTime() <= start.getTime()) throw new OrderError(400, 'VALIDATION_ERROR', 'The finish must be after the start.');
        if (end.getTime() > now.getTime() + 5 * 60_000) throw new OrderError(400, 'VALIDATION_ERROR', 'The finish can\'t be in the future.');
        const units = body.actual_units ?? (work.line.rate_unit === 'Job' ? 1 : unitsFromTimes(work.line.rate_unit, start, end));
        Object.assign(data, { status: 'Done', actual_start: start, actual_end: end, actual_units: units });
        break;
      }
      case 'cancel':
        if (work.status === 'Done' || work.status === 'Cancelled') throw new OrderError(409, 'BAD_STATE', 'This work is already closed.');
        Object.assign(data, { status: 'Cancelled', cancelled_at: now });
        break;
      case 'reopen':
        if (work.status !== 'Done' && work.status !== 'Cancelled') throw new OrderError(409, 'BAD_STATE', 'Only finished or cancelled work can be reopened.');
        Object.assign(data, { status: work.actual_start ? 'InProgress' : 'Planned', actual_end: null, actual_units: null, cancelled_at: null });
        break;
      default:
        // Plain edit of times / units on work that has them
        if (body.actual_start !== undefined) data.actual_start = toDate(body.actual_start);
        if (body.actual_end !== undefined) data.actual_end = toDate(body.actual_end);
        if (start && end && end.getTime() <= start.getTime()) throw new OrderError(400, 'VALIDATION_ERROR', 'The finish must be after the start.');
        if (body.actual_units !== undefined) data.actual_units = body.actual_units;
        if (body.planned_start) {
          const ps = new Date(body.planned_start);
          data.planned_start = ps;
          data.planned_end = workPlannedEnd(ps, work.line.rate_unit, num(work.line.planned_units), work.line.duration_hours);
        }
    }
    if (body.headcount !== undefined) data.headcount = body.headcount;
    if (body.resource_label !== undefined) data.resource_label = body.resource_label || null;
    if (body.operator_name !== undefined) data.operator_name = body.operator_name || null;
    if (body.reference !== undefined) data.reference = body.reference || null;
    if (body.notes !== undefined) data.notes = body.notes || null;

    await prisma.jobOrderWork.update({ where: { id: work.id }, data });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'update the work');
  }
};

/**
 * POST /job-orders/:id/cancel — cancels the order with its trips and work that haven't started.
 * Refused while any trip or work is running or done: those need a decision one by one.
 */
export const cancelJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const { reason } = req.body as z.infer<typeof cancelJobOrderBody>;
    const order = await prisma.jobOrder.findUniqueOrThrow({
      where: { id },
      include: { lines: { include: {
        trips: { where: { deletedAt: null, status: { not: 'Cancelled' } }, select: { id: true, ref_id: true, status: true } },
        works: { where: { status: { not: 'Cancelled' } }, select: { id: true, status: true, work_no: true } },
      } } },
    });
    if (order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is already cancelled.');
    const trips = order.lines.flatMap((l) => l.trips);
    const startedTrips = trips.filter((t) => !(UNSTARTED_TRIP_STATUSES as readonly string[]).includes(t.status));
    const startedWork = order.lines.flatMap((l) => l.works.filter((w) => w.status !== 'Planned').map(() => `${l.resource_type ?? l.service}`));
    if (startedTrips.length || startedWork.length) {
      const names = [...startedTrips.map((t) => t.ref_id ?? 'a trip'), ...startedWork];
      throw new OrderError(409, 'TRIPS_STARTED', `${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} already started. Finish or cancel ${names.length === 1 ? 'it' : 'them'} first.`, { trips: startedTrips.map((t) => t.ref_id) });
    }
    const failed = await cancelTrips(req, trips.map((t) => t.id));
    if (failed.length) {
      throw new OrderError(409, 'CANCEL_FAILED', 'Some trips could not be cancelled, so the order stays open.', { failed });
    }
    const now = new Date();
    await prisma.$transaction([
      prisma.jobOrderWork.updateMany({ where: { line: { orderId: id }, status: 'Planned' }, data: { status: 'Cancelled', cancelled_at: now, updated_by: userId(req) } }),
      prisma.jobOrder.update({ where: { id }, data: { status: 'Cancelled', cancelled_at: now, cancel_reason: reason || null, updated_by: userId(req) } }),
    ]);
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'cancel the order');
  }
};
