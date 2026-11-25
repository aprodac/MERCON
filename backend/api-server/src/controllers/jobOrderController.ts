/**
 * Job orders (module `job-orders`, Admin + Operator) — one customer order with several
 * service lines. Phase 1: transport lines, each fulfilled by ordinary trips created through
 * the normal create-trip handler, so every rule of Create trip applies to them.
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
  addMoney,
  emptyMoney,
  lineProgress,
  orderStatus,
  plannedMoney,
  routeLabel,
  sumTrips,
  tripBodyFor,
  type LineStop,
  type MoneyTrip,
  type OrderStatus,
} from '../services/jobOrders/engine';

const MAX_LINES = 20;
const MAX_TRIPS_PER_LINE = 50;

/* ─── Request shapes ─────────────────────────────────────────────────────── */

const money = z.coerce.number().min(0).max(10_000_000);
const optText = (max: number) => z.string().trim().max(max).optional().nullable();
const optDate = z.string().refine((v) => !isNaN(Date.parse(v)), 'Use a date and time').optional().nullable();

const stopInput = z.object({
  stop_type: z.enum(['Pickup', 'Dropoff', 'Rest']),
  leg_index: z.coerce.number().int().min(0).max(1).default(0),
  location_id: z.string().uuid().optional().nullable(),
  location_name: z.string().trim().max(200).optional().nullable(),
  lat: z.coerce.number().optional().nullable(),
  lng: z.coerce.number().optional().nullable(),
});

const lineInput = z.object({
  quotation_id: z.string().uuid().optional().nullable(),
  origin_location_id: z.string().uuid().optional().nullable(),
  destination_location_id: z.string().uuid().optional().nullable(),
  stops: z.array(stopInput).max(20).optional().nullable(),
  vehicle_type: optText(80),
  line_type: optText(80),
  billing_type: optText(40),
  quantity: z.coerce.number().int().min(1).max(MAX_TRIPS_PER_LINE),
  unit_price: money.optional().nullable(),
  driver_payout: money.optional().nullable(),
  fulfilment: z.enum(['OwnFleet', 'ThirdParty']).default('OwnFleet'),
  provider_id: z.string().uuid().optional().nullable(),
  unit_cost: money.optional().nullable(),
  planned_start: z.string().refine((v) => !isNaN(Date.parse(v)), 'Use a date and time'),
  interval_hours: z.coerce.number().int().min(0).max(24 * 31).default(0),
  duration_hours: z.coerce.number().min(0).max(24 * 31).optional().nullable(),
  notes: optText(1000),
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
  /** true: confirm straight away and create the trips. */
  confirm: z.boolean().default(false),
});

export const updateJobOrderBody = z.object({
  ...header,
  /** Only while the order is a draft. */
  lines: z.array(lineInput).min(1, 'Add at least one service').max(MAX_LINES).optional(),
});

export const lineQuantityBody = z.object({
  quantity: z.coerce.number().int().min(1).max(MAX_TRIPS_PER_LINE),
});

export const cancelJobOrderBody = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const listJobOrdersQuery = z.object({
  status: z.enum(['Draft', 'Confirmed', 'InProgress', 'Completed', 'Cancelled', 'Open']).optional(),
  customer_id: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(25),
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

/** Turns a line from the form into what is stored: stops resolved, prices pre-filled from the quotation. */
async function resolveLine(tx: Prisma.TransactionClient, customerId: string, line: LineInput, lineNo: number) {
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

  if (line.fulfilment === 'ThirdParty' && line.provider_id) {
    const provider = await tx.thirdPartyProvider.findFirst({ where: { id: line.provider_id }, select: { id: true } });
    if (!provider) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: partner not found.`);
  }

  const own = line.fulfilment === 'OwnFleet';
  return {
    line_no: lineNo,
    service: 'Transport' as const,
    quotationId: quotation?.id ?? null,
    vehicle_type: line.vehicle_type ?? quotation?.source_vehicle_label ?? quotation?.vehicle_class ?? null,
    line_type: line.line_type ?? quotation?.line_type ?? null,
    billing_type: line.billing_type ?? quotation?.operation_type ?? null,
    quantity: line.quantity,
    unit_price: line.unit_price ?? (quotation ? quotationPrice(quotation as any) : null),
    driver_payout: own ? (line.driver_payout ?? num(quotation?.driver_payout)) : null,
    fulfilment: line.fulfilment,
    providerId: own ? null : (line.provider_id ?? null),
    unit_cost: own ? null : (line.unit_cost ?? 0),
    planned_start: new Date(line.planned_start),
    interval_hours: line.interval_hours ?? 0,
    duration_hours: line.duration_hours ?? null,
    stops: stops as unknown as Prisma.InputJsonValue,
    notes: line.notes ?? null,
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

/* ─── Loading an order with its trips and money ──────────────────────────── */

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
    },
  },
} satisfies Prisma.JobOrderInclude;

type LoadedOrder = Prisma.JobOrderGetPayload<{ include: typeof orderInclude }>;
type LoadedTrip = LoadedOrder['lines'][number]['trips'][number];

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

function presentOrder(o: LoadedOrder, expenses: Map<string, number>, withTrips: boolean) {
  let actual = emptyMoney();
  let planned = emptyMoney();
  const lines = o.lines.map((l) => {
    const stops = (l.stops as unknown as LineStop[] | null) ?? [];
    const plan = plannedMoney({ quantity: l.quantity, unit_price: num(l.unit_price), driver_payout: num(l.driver_payout), unit_cost: num(l.unit_cost), fulfilment: l.fulfilment });
    const tripsMoney = l.trips.map((t) => ({ t, m: tripMoney(t, expenses) }));
    const act = sumTrips(tripsMoney.map((x) => x.m));
    const progress = lineProgress(l.quantity, l.trips.map((t) => t.status));
    actual = addMoney(actual, act);
    planned = addMoney(planned, plan);
    return {
      id: l.id,
      line_no: l.line_no,
      service: l.service,
      quotation: l.quotation ? { id: l.quotation.id, number: l.quotation.quotation_number, name: l.quotation.name } : null,
      vehicle_type: l.vehicle_type,
      line_type: l.line_type,
      billing_type: l.billing_type,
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
      route: routeLabel(stops),
      notes: l.notes,
      progress,
      planned: plan,
      actual: act,
      ...(withTrips ? {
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
    lines,
    progress,
    planned,
    actual,
    /** What to show: the trips' real figures once confirmed, the plan before. */
    money: o.status === 'Draft' ? planned : actual,
  };
}

async function loadOrder(id: string, withTrips = true) {
  const o = await prisma.jobOrder.findFirst({ where: { id, deletedAt: null }, include: orderInclude });
  if (!o) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  const expenses = await expensesByTrip(o.lines.flatMap((l) => l.trips.map((t) => t.id)));
  return presentOrder(o, expenses, withTrips);
}

/* ─── Creating and cancelling the trips ──────────────────────────────────── */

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
  failed: { line_no: number; trip_number: number; message: string }[];
}

/** Creates the trips a confirmed order's lines still need. Safe to run again: it only fills the gap. */
async function createMissingTrips(req: Request, orderId: string): Promise<SyncResult> {
  const order = await prisma.jobOrder.findFirst({
    where: { id: orderId, deletedAt: null },
    include: { lines: { orderBy: { line_no: 'asc' }, include: { trips: { where: { deletedAt: null }, select: { status: true } } } } },
  });
  if (!order) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  const out: SyncResult = { created: [], failed: [] };
  for (const line of order.lines) {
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
      ...(q.from || q.to ? { order_date: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999Z`) } : {}) } } : {}),
      ...(search ? {
        OR: [
          { ref_id: { contains: search, mode: 'insensitive' } },
          { customer_reference: { contains: search, mode: 'insensitive' } },
          { division: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { lines: { some: { trips: { some: { ref_id: { contains: search, mode: 'insensitive' } } } } } },
        ],
      } : {}),
    };
    // Status past "Confirmed" is worked out from the trips, so filter after loading.
    const rows = await prisma.jobOrder.findMany({ where, include: orderInclude, orderBy: [{ order_date: 'desc' }, { createdAt: 'desc' }], take: 1000 });
    const expenses = await expensesByTrip(rows.flatMap((o) => o.lines.flatMap((l) => l.trips.map((t) => t.id))));
    let orders = rows.map((o) => presentOrder(o, expenses, false));
    if (q.status === 'Open') orders = orders.filter((o) => o.status === 'Confirmed' || o.status === 'InProgress');
    else if (q.status === 'Confirmed' || q.status === 'InProgress' || q.status === 'Completed') orders = orders.filter((o) => o.status === q.status);

    const counts: Record<OrderStatus, number> = { Draft: 0, Confirmed: 0, InProgress: 0, Completed: 0, Cancelled: 0 };
    let total = emptyMoney();
    for (const o of orders) {
      counts[o.status]++;
      if (o.status !== 'Cancelled') total = addMoney(total, o.money);
    }
    const start = (q.page - 1) * q.per_page;
    res.json({
      success: true,
      data: orders.slice(start, start + q.per_page),
      summary: { counts, open: counts.Confirmed + counts.InProgress, money: total },
      meta: { page: q.page, per_page: q.per_page, total: orders.length },
    });
  } catch (err) {
    fail(res, err, 'load the orders');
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

/** POST /job-orders — saves a draft, or confirms it and creates the trips when `confirm` is true. */
export const createJobOrder = async (req: Request, res: Response) => {
  try {
    const body = req.body as z.infer<typeof createJobOrderBody>;
    const createdBy = userId(req);
    let orderId = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const ref_id = await generateRefId('ORD', () => prisma.jobOrder.findMany({ select: { ref_id: true } }));
        orderId = await prisma.$transaction(async (tx) => {
          const customer = await tx.customer.findFirst({ where: { id: body.customer_id, deletedAt: null }, select: { id: true } });
          if (!customer) throw new OrderError(400, 'VALIDATION_ERROR', 'Customer not found');
          const lines = [];
          for (let i = 0; i < body.lines.length; i++) lines.push(await resolveLine(tx, body.customer_id, body.lines[i], i + 1));
          const order = await tx.jobOrder.create({
            data: {
              ref_id,
              customerId: body.customer_id,
              requested_by: body.requested_by || null,
              division: body.division || null,
              customer_reference: body.customer_reference || null,
              ...(body.order_date ? { order_date: new Date(body.order_date) } : {}),
              needed_by: toDate(body.needed_by),
              notes: body.notes || null,
              created_by: createdBy,
              lines: { create: lines },
            },
            select: { id: true },
          });
          return order.id;
        });
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 3) continue; // two orders took the same number
        throw err;
      }
    }

    let sync: SyncResult | null = null;
    if (body.confirm) {
      await prisma.jobOrder.update({ where: { id: orderId }, data: { status: 'Confirmed', confirmed_at: new Date(), updated_by: createdBy } });
      sync = await createMissingTrips(req, orderId);
    }
    res.status(201).json({ success: true, data: await loadOrder(orderId), ...(sync ? { trips: sync } : {}) });
  } catch (err) {
    fail(res, err, 'save the order');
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
          throw new OrderError(409, 'ORDER_CONFIRMED', 'The services of a confirmed order can\'t be replaced. Change a line\'s number of trips instead.');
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
 * POST /job-orders/:id/confirm — confirms a draft and creates its trips. On a confirmed order it
 * creates only the trips still missing (e.g. after one failed), so it is safe to press again.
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
    const sync = await createMissingTrips(req, id);
    res.json({ success: true, data: await loadOrder(id), trips: sync });
  } catch (err) {
    fail(res, err, 'confirm the order');
  }
};

/**
 * PATCH /job-orders/:id/lines/:lineId — changes how many trips a line asks for. On a confirmed
 * order more trips are created at once; fewer cancels the latest trips that haven't started.
 */
export const updateJobOrderLineQuantity = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const { quantity } = req.body as z.infer<typeof lineQuantityBody>;
    const line = await prisma.jobOrderLine.findFirst({
      where: { id: String(req.params.lineId), orderId: id },
      include: { order: { select: { status: true } }, trips: { where: { deletedAt: null }, select: { id: true, status: true, planned_start: true, createdAt: true } } },
    });
    if (!line) throw new OrderError(404, 'NOT_FOUND', 'Service line not found');
    if (line.order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is cancelled.');

    let sync: SyncResult | null = null;
    let cancelFailed: { trip_id: string; message: string }[] = [];
    if (line.order.status === 'Confirmed') {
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
        sync = await createMissingTrips(req, id);
      }
    } else {
      await prisma.jobOrderLine.update({ where: { id: line.id }, data: { quantity } });
    }
    await prisma.jobOrder.update({ where: { id }, data: { updated_by: userId(req), version: { increment: 1 } } });
    res.json({ success: true, data: await loadOrder(id), ...(sync ? { trips: sync } : {}), ...(cancelFailed.length ? { cancel_failed: cancelFailed } : {}) });
  } catch (err) {
    fail(res, err, 'change the line');
  }
};

/**
 * POST /job-orders/:id/cancel — cancels the order and the trips that haven't started.
 * Refused while any of its trips is running or done: those need a decision trip by trip.
 */
export const cancelJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const { reason } = req.body as z.infer<typeof cancelJobOrderBody>;
    const order = await prisma.jobOrder.findUniqueOrThrow({
      where: { id },
      include: { lines: { include: { trips: { where: { deletedAt: null, status: { not: 'Cancelled' } }, select: { id: true, ref_id: true, status: true } } } } },
    });
    if (order.status === 'Cancelled') throw new OrderError(409, 'ORDER_CANCELLED', 'This order is already cancelled.');
    const trips = order.lines.flatMap((l) => l.trips);
    const started = trips.filter((t) => !(UNSTARTED_TRIP_STATUSES as readonly string[]).includes(t.status));
    if (started.length) {
      throw new OrderError(409, 'TRIPS_STARTED', `${started.map((t) => t.ref_id).join(', ')} ${started.length === 1 ? 'has' : 'have'} already started. Finish or cancel ${started.length === 1 ? 'it' : 'them'} on the trip page first.`, { trips: started.map((t) => t.ref_id) });
    }
    const failed = await cancelTrips(req, trips.map((t) => t.id));
    if (failed.length) {
      throw new OrderError(409, 'CANCEL_FAILED', 'Some trips could not be cancelled, so the order stays open.', { failed });
    }
    await prisma.jobOrder.update({ where: { id }, data: { status: 'Cancelled', cancelled_at: new Date(), cancel_reason: reason || null, updated_by: userId(req) } });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'cancel the order');
  }
};
