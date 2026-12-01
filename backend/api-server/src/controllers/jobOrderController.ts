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
import { createTrip, dispatchTrip, findScheduleClash, updateTripStatus } from './tripController';
import { findLeaveClash } from '../services/driverLeave';
import { nextInvoiceRefId, populateLinesFromTrips } from './invoiceController';
import { getEnabledModules } from './settingsController';
import { invoiceTotals, lineAmounts } from '../utils/invoiceMath';
import { logAuditEvent } from '../services/auditService';
import { withDetails } from '../utils/invoiceLineText';
import { checkSpecs, specsText, type FieldDef, type SpecValue } from '../services/jobOrders/catalogue';
import { bookingsOf, clashesFor, workDays, workerBrief, workerBriefSelect, type Booking } from '../services/jobOrders/crew';
import { deploymentTimezone } from '../services/sameDayTrips';
import { peopleText, signedSummary, ymdOf, type SheetRate } from '../services/jobOrders/timesheet';
import { partnerBillsOf, type PartnerBillRef } from '../services/jobOrders/partnerBills';
import {
  UNSTARTED_TRIP_STATUSES,
  WORK_AS_TRIP,
  addMoney,
  cleanAssignments,
  dueDateFromTerms,
  emptyMoney,
  internalClashes,
  lineProgress,
  nextFutureStart,
  orderStatus,
  plannedMoney,
  routeLabel,
  sumTrips,
  tripBodyFor,
  tripStart,
  tripWindow,
  unitsFromTimes,
  wantedFor,
  workInvoiceLine,
  workMoney,
  workPlannedEnd,
  type LineStop,
  type MoneyTrip,
  type OrderStatus,
  type PlanLine,
  type PlannedSlot,
  type RateUnit,
  type TripAssignment,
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

const assignmentInput = z.object({
  driver_id: z.string().uuid().optional().nullable(),
  vehicle_id: z.string().uuid().optional().nullable(),
  co_driver_id: z.string().uuid().optional().nullable(),
});

const lineInput = z.object({
  service: z.enum(['Transport', 'Equipment', 'Manpower']).default('Transport'),
  /** Catalogue type the line is made from; its custom fields are answered in `spec_values`. */
  service_type_id: z.string().uuid().optional().nullable(),
  spec_values: z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional().nullable(),
  /** Equipment / manpower: the customer's agreed rate the price came from (GET /job-orders/catalogue?customer_id= → agreed). */
  service_rate_id: z.string().uuid().optional().nullable(),
  // Transport
  quotation_id: z.string().uuid().optional().nullable(),
  origin_location_id: z.string().uuid().optional().nullable(),
  destination_location_id: z.string().uuid().optional().nullable(),
  stops: z.array(stopInput).max(20).optional().nullable(),
  vehicle_type: optText(80),
  line_type: optText(80),
  billing_type: optText(40),
  driver_payout: money.optional().nullable(),
  /** Own fleet: who drives each trip, by trip number. */
  assignments: z.array(assignmentInput.nullable()).max(MAX_PER_LINE).optional().nullable(),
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
  (l.assignments ?? []).forEach((a, i) => {
    if (a?.driver_id && a.co_driver_id && a.driver_id === a.co_driver_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assignments', i, 'co_driver_id'], message: `Trip ${i + 1}: the co-driver can't be the driver` });
    }
  });
  if (l.service !== 'Transport') {
    if (!l.resource_type && !l.service_type_id) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resource_type'], message: l.service === 'Equipment' ? 'Say which equipment' : 'Say which workers' });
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

export const checkAssignmentsBody = z.object({
  lines: z.array(z.object({
    line_no: z.coerce.number().int().min(1),
    planned_start: isoDate,
    interval_hours: z.coerce.number().int().min(0).default(0),
    duration_hours: z.coerce.number().min(0).optional().nullable(),
    quantity: z.coerce.number().int().min(1).max(MAX_PER_LINE),
    assignments: z.array(assignmentInput.nullable()).max(MAX_PER_LINE),
  })).max(MAX_LINES),
});

export const assignTripsBody = z.object({
  trip_ids: z.array(z.string().uuid()).min(1).max(MAX_PER_LINE),
  driver_id: z.string().uuid().optional().nullable(),
  vehicle_id: z.string().uuid().optional().nullable(),
  /** The person saw the clash and wants it booked anyway. */
  allow_clash: z.boolean().default(false),
}).refine((b) => b.driver_id || b.vehicle_id, 'Pick a driver or a truck');

export const invoiceJobOrderBody = z.object({
  invoice_date: optDate,
  due_date: optDate,
  /** VAT % (Saudi standard 15; 0 for zero-rated). */
  tax_rate: z.coerce.number().min(0).max(100).optional(),
  notes: optText(4000),
});

export const suggestionsQuery = z.object({
  customer_id: z.string().uuid().optional(),
});

type LineInput = z.infer<typeof lineInput>;

/* ─── Helpers ────────────────────────────────────────────────────────────── */

export class OrderError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const fail = (res: Response, err: unknown, what: string) => {
  if (err instanceof OrderError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  logger.error({ err }, `Job orders: ${what} failed`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}` } });
};

export const userId = (req: Request) => (isUuid((req as any).user?.id) ? (req as any).user.id as string : null);
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? null : Number(d));
const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);

export async function findOrderId(idOrRef: string): Promise<string> {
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

  // Catalogue type: must be this kind of service, allow this supplier, and its fields answered.
  let catalogue: { serviceTypeId: string | null; specs: Prisma.InputJsonValue | typeof Prisma.DbNull; typeName: string | null } = { serviceTypeId: null, specs: Prisma.DbNull, typeName: null };
  if (line.service_type_id) {
    const t = await tx.jobServiceType.findUnique({ where: { id: line.service_type_id }, include: { service: true } });
    if (!t) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: that catalogue type no longer exists.`);
    if (t.service.kind !== line.service) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: ${t.service.name} is ${t.service.kind.toLowerCase()}, not ${line.service.toLowerCase()}.`);
    if (own && !t.service.own_allowed) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: ${t.service.name} is only supplied by partners.`);
    if (!own && !t.service.partner_allowed) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: ${t.service.name} is not given to partners.`);
    const { specs, problems } = checkSpecs((t.fields as unknown as FieldDef[] | null) ?? [], line.spec_values ?? {});
    if (problems.length) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo} (${t.name}): ${problems.join('; ')}.`);
    catalogue = { serviceTypeId: t.id, specs: specs.length ? (specs as unknown as Prisma.InputJsonValue) : Prisma.DbNull, typeName: t.name };
  }

  // The agreed rate behind an equipment / manpower price: this customer's, for this type.
  let serviceRateId: string | null = null;
  if (line.service !== 'Transport' && line.service_rate_id) {
    const r = await tx.customerServiceRate.findFirst({ where: { id: line.service_rate_id, customerId, deletedAt: null }, select: { id: true, serviceTypeId: true } });
    if (!r) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: that agreed rate isn't one of this customer's.`);
    if (r.serviceTypeId !== catalogue.serviceTypeId) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: the agreed rate is for another type.`);
    serviceRateId = r.id;
  }

  const common = {
    line_no: lineNo,
    serviceTypeId: catalogue.serviceTypeId,
    serviceRateId,
    specs: catalogue.specs,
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
      resource_type: line.resource_type || catalogue.typeName,
      rate_unit: (line.rate_unit ?? 'Day') as RateUnit,
      planned_units: line.rate_unit === 'Job' ? null : (line.planned_units ?? null),
      site_name: line.site_name ?? null,
      unit_price: line.unit_price ?? null,
      driver_payout: null,
      unit_cost: line.unit_cost ?? null,
      stops: Prisma.DbNull,
      assignments: Prisma.DbNull,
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

  const assignments = own ? cleanAssignments(line.assignments as TripAssignment[] | null | undefined, line.quantity) : null;
  if (assignments) await checkPeopleExist(tx, assignments, lineNo);

  return {
    ...common,
    quotationId: quotation?.id ?? null,
    vehicle_type: line.vehicle_type || quotation?.source_vehicle_label || quotation?.vehicle_class || catalogue.typeName,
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
    assignments: assignments ? (assignments as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
  };
}

/** Every picked driver and truck must exist; inactive drivers can't be booked. */
async function checkPeopleExist(tx: Prisma.TransactionClient, list: TripAssignment[], lineNo: number) {
  const driverIds = [...new Set(list.flatMap((a) => [a.driver_id, a.co_driver_id]).filter((x): x is string => !!x))];
  const vehicleIds = [...new Set(list.map((a) => a.vehicle_id).filter((x): x is string => !!x))];
  const [drivers, vehicles] = await Promise.all([
    driverIds.length ? tx.driver.findMany({ where: { id: { in: driverIds }, deletedAt: null }, select: { id: true, status: true, first_name: true, last_name: true } }) : [],
    vehicleIds.length ? tx.vehicle.findMany({ where: { id: { in: vehicleIds }, deletedAt: null }, select: { id: true } }) : [],
  ]);
  if (drivers.length !== driverIds.length) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: a picked driver no longer exists.`);
  const inactive = drivers.find((d) => d.status === 'Inactive');
  if (inactive) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: ${`${inactive.first_name} ${inactive.last_name}`.trim()} is inactive.`);
  if (vehicles.length !== vehicleIds.length) throw new OrderError(400, 'VALIDATION_ERROR', `Service ${lineNo}: a picked truck no longer exists.`);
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

const invoiceBrief = { id: true, ref_id: true, status: true, total_amount: true, balance_due: true, invoice_date: true } as const;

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
  invoice: { select: invoiceBrief },
  invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { invoice: { select: invoiceBrief } } },
} satisfies Prisma.TripInclude;

/** What a timesheet row needs for billing and cost. */
const sheetRowSelect = {
  day: true, hours: true, label: true,
  worker: { select: { id: true, name: true, cost_per_hour: true, cost_per_day: true } },
} as const;
type SheetRowDb = { day: Date; hours: Prisma.Decimal; label: string | null; worker: { id: string; name: string; cost_per_hour: Prisma.Decimal | null; cost_per_day: Prisma.Decimal | null } | null };

/**
 * The signed timesheets of a work entry, summed for billing and cost (null: none signed, or a
 * whole-job line), plus how many filled-in days still wait for the client's signature.
 */
function sheetOf(
  l: { rate_unit: string; fulfilment: 'OwnFleet' | 'ThirdParty'; unit_cost: Prisma.Decimal | null },
  w: { timesheets: SheetRowDb[]; signoffs: { day: Date }[] },
) {
  const signed = new Set(w.signoffs.map((x) => ymdOf(x.day)));
  const rows = w.timesheets.map((r) => ({
    day: ymdOf(r.day), hours: Number(r.hours), label: r.label,
    worker: r.worker ? { id: r.worker.id, name: r.worker.name, cost_per_hour: num(r.worker.cost_per_hour), cost_per_day: num(r.worker.cost_per_day) } : null,
  }));
  const summary = signedSummary({ rate_unit: l.rate_unit as SheetRate, fulfilment: l.fulfilment, unit_cost: num(l.unit_cost) }, rows, signed);
  const filled = new Set(rows.map((r) => r.day));
  return { summary, days_open: [...filled].filter((d) => !signed.has(d)).length, days_filled: filled.size };
}

const orderInclude = {
  customer: { select: { id: true, name: true, logo_url: true } },
  lines: {
    orderBy: { line_no: 'asc' },
    include: {
      quotation: { select: { id: true, quotation_number: true, name: true } },
      provider: { select: { id: true, name: true } },
      serviceType: { select: { id: true, name: true, service: { select: { id: true, name: true } } } },
      trips: { where: { deletedAt: null }, include: tripInclude, orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }] },
      works: {
        orderBy: { work_no: 'asc' },
        include: {
          invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { invoice: { select: invoiceBrief } } },
          members: { orderBy: [{ is_lead: 'desc' }, { createdAt: 'asc' }], include: { worker: { select: workerBriefSelect } } },
          timesheets: { select: sheetRowSelect },
          signoffs: { select: { day: true, signer_name: true, signer_role: true, signed_at: true } },
        },
      },
    },
  },
  invoices: { where: { status: { not: 'Void' } }, select: invoiceBrief, orderBy: { createdAt: 'asc' } },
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

type PeopleNames = { drivers: Map<string, string>; vehicles: Map<string, string> };

function presentAssignments(raw: unknown, names: PeopleNames | null) {
  const list = (Array.isArray(raw) ? raw : []) as TripAssignment[];
  return list.map((a) => ({
    driver_id: a?.driver_id ?? null,
    vehicle_id: a?.vehicle_id ?? null,
    co_driver_id: a?.co_driver_id ?? null,
    driver_name: a?.driver_id ? names?.drivers.get(a.driver_id) ?? null : null,
    vehicle_plate: a?.vehicle_id ? names?.vehicles.get(a.vehicle_id) ?? null : null,
    co_driver_name: a?.co_driver_id ? names?.drivers.get(a.co_driver_id) ?? null : null,
  }));
}

async function namesFor(lines: { assignments: unknown }[]): Promise<PeopleNames> {
  const all = lines.flatMap((l) => (Array.isArray(l.assignments) ? l.assignments : []) as TripAssignment[]);
  const driverIds = [...new Set(all.flatMap((a) => [a?.driver_id, a?.co_driver_id]).filter((x): x is string => !!x))];
  const vehicleIds = [...new Set(all.map((a) => a?.vehicle_id).filter((x): x is string => !!x))];
  const [drivers, vehicles] = await Promise.all([
    driverIds.length ? prisma.driver.findMany({ where: { id: { in: driverIds } }, select: { id: true, first_name: true, last_name: true } }) : [],
    vehicleIds.length ? prisma.vehicle.findMany({ where: { id: { in: vehicleIds } }, select: { id: true, plate_number: true } }) : [],
  ]);
  return {
    drivers: new Map(drivers.map((d) => [d.id, `${d.first_name} ${d.last_name}`.trim()])),
    vehicles: new Map(vehicles.map((v) => [v.id, v.plate_number])),
  };
}

type InvoiceBrief = { id: string; ref_id: string | null; status: string; total_amount: Prisma.Decimal; balance_due: Prisma.Decimal; invoice_date: Date };
const briefOut = (i: InvoiceBrief) => ({ id: i.id, ref_id: i.ref_id, status: i.status, total_amount: Number(i.total_amount), balance_due: Number(i.balance_due), invoice_date: i.invoice_date });

/** The non-void invoice a trip is on (issued: trip.invoice; draft: a line), else null. */
function tripInvoice(t: LoadedTrip): InvoiceBrief | null {
  if (t.invoice && t.invoice.status !== 'Void') return t.invoice;
  return t.invoiceLines[0]?.invoice ?? null;
}

/** A completed trip not on any invoice yet, with a price: ready to bill. */
const tripBillable = (t: LoadedTrip) => t.status === 'Completed' && !tripInvoice(t);

/** Who else each crew member is booked with, for the order page (left out of the list). */
type CrewInfo = { tz: string; bookings: Map<string, Booking[]>; partnerBills?: Map<string, PartnerBillRef> };

function presentOrder(o: LoadedOrder, expenses: Map<string, number>, full: boolean, names: PeopleNames | null = null, crew: CrewInfo | null = null) {
  let actual = emptyMoney();
  let planned = emptyMoney();
  let needsDriver = 0;
  let crewClashes = 0;
  let openDays = 0;
  const now = Date.now();
  const lines = o.lines.map((l) => {
    const stops = (l.stops as unknown as LineStop[] | null) ?? [];
    const plan = planOf(l);
    const planMoney = plannedMoney(plan);
    const tripsMoney = l.trips.map((t) => ({ t, m: tripMoney(t, expenses) }));
    const worksMoney = l.works.map((w) => {
      const sheet = sheetOf(l, w);
      return { w, sheet, m: workMoney(plan, { status: w.status, headcount: w.headcount, actual_units: num(w.actual_units), sheet: sheet.summary }) };
    });
    const act = sumTrips([...tripsMoney.map((x) => x.m), ...worksMoney.map((x) => x.m)]);
    const statuses = l.service === 'Transport' ? l.trips.map((t) => t.status) : l.works.map((w) => WORK_AS_TRIP[w.status]);
    const progress = lineProgress(wantedFor(l.service, l.quantity), statuses);
    const unassigned = l.trips.filter((t) => !t.is_third_party && !t.driverId && NEEDS_DRIVER.includes(t.status)).length;
    needsDriver += unassigned;
    // Counted from the loaded work, so the list (which leaves the works out) counts them too.
    for (const { w, sheet } of worksMoney) {
      if (w.status === 'Cancelled') continue;
      // A double booking only matters while the work is still to happen or under way.
      if (w.status === 'Planned' || w.status === 'InProgress') crewClashes += presentCrew(w, crew).crew_clashes;
      openDays += sheet.days_open;
    }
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
      catalogue: l.serviceType ? { type_id: l.serviceType.id, type: l.serviceType.name, service_id: l.serviceType.service.id, service: l.serviceType.service.name } : null,
      /** Priced from the customer's agreed rate (equipment / manpower). */
      service_rate_id: l.serviceRateId,
      specs: (l.specs as unknown as SpecValue[] | null) ?? [],
      specs_text: specsText(l.specs as unknown as SpecValue[] | null),
      assignments: presentAssignments(l.assignments, names),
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
            invoice: tripInvoice(t) ? briefOut(tripInvoice(t)!) : null,
            billable: tripBillable(t),
          };
        }),
        works: worksMoney.map(({ w, m, sheet }) => ({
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
          /** Signed timesheets: when `units` is set it is the whole entry's billed units (all people). */
          timesheet: {
            units: sheet.summary?.units ?? null,
            hours: sheet.summary?.hours ?? null,
            days_signed: sheet.summary?.days_signed ?? w.signoffs.length,
            days_open: sheet.days_open,
            people: sheet.summary?.people ?? [],
            last_signed: w.signoffs.length ? w.signoffs.map((x) => ymdOf(x.day)).sort().pop() : null,
          },
          resource_label: w.resource_label,
          operator_name: w.operator_name,
          reference: w.reference,
          notes: w.notes,
          late: w.status === 'Planned' && !!w.planned_start && w.planned_start.getTime() < now - 30 * 60_000,
          price: m.price,
          cost: Math.round(((m.operating ?? 0) + m.subcontract) * 100) / 100,
          invoice: w.invoiceLines[0]?.invoice ? briefOut(w.invoiceLines[0].invoice) : null,
          billable: w.status === 'Done' && !w.invoiceLines.length,
          ...presentCrew(w, crew),
          /** The partner's bill this work is on (partner lines), if any. */
          partner_bill: crew?.partnerBills?.get(w.id) ?? null,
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

  // Billing: what is ready (done, not on an invoice) and the invoices that hold this order's work.
  // Trips are billed at their base price, as on every invoice (extra charges are added on the invoice).
  let toBillCount = 0; let toBillAmount = 0; let noPrice = 0;
  const seen = new Map<string, InvoiceBrief>();
  for (const inv of o.invoices) seen.set(inv.id, inv);
  for (const l of o.lines) {
    for (const t of l.trips) {
      const inv = tripInvoice(t);
      if (inv) seen.set(inv.id, inv);
      else if (tripBillable(t)) {
        const base = Number(t.billing_amount ?? 0);
        if (base > 0) { toBillCount++; toBillAmount += base; } else noPrice++;
      }
    }
    const plan = planOf(l);
    for (const w of l.works) {
      const inv = w.invoiceLines[0]?.invoice;
      if (inv) seen.set(inv.id, inv);
      else if (w.status === 'Done') {
        toBillCount++;
        toBillAmount += workMoney(plan, { status: w.status, headcount: w.headcount, actual_units: num(w.actual_units), sheet: sheetOf(l, w).summary }).price;
      }
    }
  }
  const invoices = [...seen.values()].sort((a, b) => a.invoice_date.getTime() - b.invoice_date.getTime()).map(briefOut);
  // What we owe partners for their finished equipment / manpower, not on a bill yet (order page only).
  const partnerBills = crew?.partnerBills ?? null;
  let partnerToBill = 0; let partnerAmount = 0; let partnerNoCost = 0;
  const partnerBillList = new Map<string, PartnerBillRef & { provider: string | null }>();
  if (partnerBills) {
    for (const l of o.lines) {
      if (l.service === 'Transport' || l.fulfilment !== 'ThirdParty' || !l.providerId) continue;
      const plan = planOf(l);
      for (const w of l.works) {
        const pb = partnerBills.get(w.id);
        if (pb) { partnerBillList.set(pb.id, { ...pb, provider: l.provider?.name ?? null }); continue; }
        if (w.status !== 'Done') continue;
        const cost = workMoney(plan, { status: w.status, headcount: w.headcount, actual_units: num(w.actual_units), sheet: sheetOf(l, w).summary }).subcontract;
        if (cost > 0) { partnerToBill++; partnerAmount += cost; } else partnerNoCost++;
      }
    }
  }
  const partner_billing = partnerBills ? {
    to_bill_count: partnerToBill,
    /** Before VAT. */
    to_bill_amount: Math.round(partnerAmount * 100) / 100,
    no_cost_count: partnerNoCost,
    bills: [...partnerBillList.values()],
  } : null;
  const billing = {
    to_bill_count: toBillCount,
    to_bill_amount: Math.round(toBillAmount * 100) / 100,
    no_price_count: noPrice,
    invoiced_amount: Math.round(invoices.filter((i) => i.status !== 'Draft').reduce((a, i) => a + i.total_amount, 0) * 100) / 100,
    outstanding: Math.round(invoices.filter((i) => i.status !== 'Draft').reduce((a, i) => a + i.balance_due, 0) * 100) / 100,
    draft_invoice: invoices.find((i) => i.status === 'Draft' && o.invoices.some((x) => x.id === i.id)) ?? null,
    invoices,
  };
  const attention = {
    needs_driver: status === 'Cancelled' || status === 'Draft' ? 0 : needsDriver,
    /** Crew members booked on another work entry the same day (needs the crew bookings: order page and list). */
    crew_clashes: status === 'Cancelled' ? 0 : crewClashes,
    /** Filled-in timesheet days the client hasn't signed yet. */
    unsigned_days: status === 'Cancelled' ? 0 : openDays,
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
    billing,
    partner_billing,
    lines,
    progress,
    attention,
    // Anything the order banner lists: no driver, trips not created, late, a double-booked worker, a
    // timesheet day waiting for the client's signature.
    needs_attention: attention.needs_driver > 0 || attention.missing > 0 || attention.overdue || attention.crew_clashes > 0 || attention.unsigned_days > 0,
    planned,
    actual,
    /** What to show: the real figures once confirmed, the plan before. */
    money: o.status === 'Draft' ? planned : actual,
    ...(full ? { timeline: timelineOf(o) } : {}),
  };
}

export async function loadOrder(id: string, full = true) {
  const o = await prisma.jobOrder.findFirst({ where: { id, deletedAt: null }, include: orderInclude });
  if (!o) throw new OrderError(404, 'NOT_FOUND', 'Order not found');
  const workerIds = o.lines.flatMap((l) => l.works.flatMap((w) => w.members.map((m) => m.workerId)));
  const tz = await deploymentTimezone();
  const [expenses, names, bookings] = await Promise.all([
    expensesByTrip(o.lines.flatMap((l) => l.trips.map((t) => t.id))),
    namesFor(o.lines),
    bookingsOf(workerIds, tz),
  ]);
  const partnerBills = await partnerBillsOf(o.lines.filter((l) => l.fulfilment === 'ThirdParty').flatMap((l) => l.works.map((w) => w.id)));
  return presentOrder(o, expenses, full, names, { tz, bookings, partnerBills });
}

type LoadedWork = LoadedLine['works'][number];

/** A work entry's named crew, each with any same-day booking elsewhere. */
function presentCrew(w: LoadedWork, crew: CrewInfo | null) {
  const days = crew && w.status !== 'Cancelled' ? workDays(w, crew.tz) : [];
  const members = w.members.map((m) => ({
    ...workerBrief(m.worker),
    member_id: m.id,
    role: m.role,
    is_lead: m.is_lead,
    clashes: crew ? clashesFor(crew.bookings.get(m.workerId), w.id, days) : [],
  }));
  return { members, crew_clashes: members.filter((m) => m.clashes.length).length };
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
  /** Trips created without the picked driver / truck because the pick was refused (clash, maintenance…). */
  unassigned: { line_no: number; trip_number: number; ref_id: string | null; message: string }[];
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
  const out: SyncResult = { created: [], unassigned: [], work_created: [], failed: [] };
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
        assignments: line.assignments as unknown as TripAssignment[] | null,
      }, n);
      let { code, payload } = await callHandler(createTrip, req, { body });
      // The picked driver / truck was refused (double booking, truck in the workshop…): make the
      // trip anyway, left for dispatch, and say why — the order shouldn't stop on one busy driver.
      const picked = 'driver_id' in body || 'vehicle_id' in body || 'co_driver_id' in body;
      let refused: string | null = null;
      if (picked && code !== 201 && (code === 409 || code === 400)) {
        refused = payload?.error?.message || 'The driver or truck could not be booked';
        const { driver_id: _d, vehicle_id: _v, co_driver_id: _c, ...bare } = body as Record<string, unknown>;
        ({ code, payload } = await callHandler(createTrip, req, { body: bare }));
      }
      const trip = payload?.data;
      if (code === 201 && trip?.id) {
        await prisma.trip.update({ where: { id: trip.id }, data: { jobOrderLineId: line.id } });
        out.created.push({ line_no: line.line_no, trip_id: trip.id, ref_id: trip.ref_id ?? null });
        if (refused) out.unassigned.push({ line_no: line.line_no, trip_number: n + 1, ref_id: trip.ref_id ?? null, message: refused });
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
    // Crews and partner bills too, so "Needs attention" counts double-booked crews here as on the order.
    const tz = await deploymentTimezone();
    const live = rows.filter((o) => o.status !== 'Cancelled');
    const [bookings, partnerBills] = await Promise.all([
      bookingsOf(live.flatMap((o) => o.lines.flatMap((l) => l.works.flatMap((w) => w.members.map((m) => m.workerId)))), tz),
      partnerBillsOf(live.flatMap((o) => o.lines.filter((l) => l.fulfilment === 'ThirdParty').flatMap((l) => l.works.map((w) => w.id)))),
    ]);
    let orders = rows.map((o) => presentOrder(o, expenses, false, undefined, { tz, bookings, partnerBills }));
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

/**
 * POST /job-orders/check-assignments — before confirming: would any picked driver or truck be
 * double-booked, by another trip or by this order's own trips? Same overlap rule as Create trip.
 */
export const checkJobOrderAssignments = async (req: Request, res: Response) => {
  try {
    const { lines } = req.body as z.infer<typeof checkAssignmentsBody>;
    const slots: PlannedSlot[] = [];
    for (const l of lines) {
      const list = cleanAssignments(l.assignments as TripAssignment[], l.quantity) ?? [];
      list.forEach((a, n) => {
        if (!a.driver_id && !a.vehicle_id && !a.co_driver_id) return;
        const w = tripWindow(new Date(l.planned_start), n, l.interval_hours, l.duration_hours ?? null);
        slots.push({ line_no: l.line_no, trip_number: n + 1, ...w, driverIds: [a.driver_id, a.co_driver_id].filter((x): x is string => !!x), vehicleId: a.vehicle_id ?? null });
      });
    }
    const problems: { line_no: number; trip_number: number; by: 'driver' | 'truck'; message: string }[] = [];
    for (const sl of slots) {
      const clash = await findScheduleClash({ tripId: null, start: sl.start, end: sl.end, driverIds: sl.driverIds, vehicleId: sl.vehicleId, bufferHours: 0 });
      if (clash) problems.push({ line_no: sl.line_no, trip_number: sl.trip_number, by: clash.by, message: clash.message });
      const leave = await findLeaveClash({ driverIds: sl.driverIds, start: sl.start, end: sl.end });
      if (leave) problems.push({ line_no: sl.line_no, trip_number: sl.trip_number, by: 'driver', message: leave.message });
    }
    for (const c of internalClashes(slots)) {
      problems.push({
        line_no: c.b.line_no, trip_number: c.b.trip_number, by: c.by,
        message: `Same ${c.by} as service ${c.a.line_no}, trip ${c.a.trip_number}, at the same time.`,
      });
    }
    res.json({ success: true, data: problems });
  } catch (err) {
    fail(res, err, 'check the drivers');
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
      lines: { create: lines.map(({ providerId, quotationId, serviceTypeId, serviceRateId, ...l }) => ({
        ...l,
        ...(serviceRateId ? { serviceRate: { connect: { id: serviceRateId } } } : {}),
        ...(providerId ? { provider: { connect: { id: providerId } } } : {}),
        ...(quotationId ? { quotation: { connect: { id: quotationId } } } : {}),
        ...(serviceTypeId ? { serviceType: { connect: { id: serviceTypeId } } } : {}),
      })) },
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
          ...(l.serviceTypeId ? { serviceType: { connect: { id: l.serviceTypeId } } } : {}),
          ...(l.quotationId ? { quotation: { connect: { id: l.quotationId } } } : {}),
          vehicle_type: l.vehicle_type, line_type: l.line_type, billing_type: l.billing_type,
          resource_type: l.resource_type, rate_unit: l.rate_unit, planned_units: l.planned_units, site_name: l.site_name,
          quantity: l.quantity, unit_price: l.unit_price, driver_payout: l.driver_payout, fulfilment: l.fulfilment,
          ...(l.providerId ? { provider: { connect: { id: l.providerId } } } : {}),
          unit_cost: l.unit_cost,
          planned_start: l.planned_start ? nextFutureStart(l.planned_start, now) : null,
          interval_hours: l.interval_hours, duration_hours: l.duration_hours,
          stops: (l.stops as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
          assignments: (l.assignments as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
          specs: (l.specs as Prisma.InputJsonValue | null) ?? Prisma.DbNull, notes: l.notes,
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
      // Named crews can't end up bigger than the number of people they're for.
      const crews = await prisma.jobOrderWork.findMany({
        where: { lineId: line.id, status: { in: ['Planned', 'InProgress'] } },
        select: { work_no: true, _count: { select: { members: true } } },
      });
      const over = crews.find((c) => c._count.members > quantity);
      if (over) throw new OrderError(409, 'CREW_TOO_BIG', `Crew ${over.work_no} has ${over._count.members} people named. Take some off the crew before going down to ${quantity}.`);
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
      include: {
        line: { select: { rate_unit: true, planned_units: true, duration_hours: true, order: { select: { status: true } } } },
        invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { invoice: { select: { ref_id: true, status: true } } } },
        _count: { select: { members: true } },
      },
    });
    if (!work) throw new OrderError(404, 'NOT_FOUND', 'Work not found');
    if (body.headcount !== undefined && body.headcount < work._count.members) {
      throw new OrderError(409, 'CREW_TOO_BIG', `${work._count.members} people are named on this crew. Take some off the crew before going down to ${body.headcount}.`);
    }
    // Billed work keeps the figures it was billed on: undo the invoice first (delete the draft line, or void / credit it).
    const billedOn = work.invoiceLines[0]?.invoice;
    const changesBilling = body.action === 'reopen' || body.action === 'cancel' || body.actual_units !== undefined
      || body.actual_start !== undefined || body.actual_end !== undefined || body.headcount !== undefined;
    const partnerBill = changesBilling ? (await partnerBillsOf([work.id])).get(work.id) : undefined;
    if (partnerBill) {
      throw new OrderError(409, 'ALREADY_BILLED', `The partner's bill ${partnerBill.ref_id ?? ''} (${partnerBill.status}) has this work. ${partnerBill.status === 'Draft' ? 'Take it off the draft bill' : 'Void the bill'} before changing its time or hours.`);
    }
    if (billedOn && changesBilling) {
      throw new OrderError(409, 'ALREADY_BILLED', `This work is on invoice ${billedOn.ref_id ?? ''} (${billedOn.status}). ${billedOn.status === 'Draft' ? 'Take it off the draft' : 'Void or credit the invoice'} before changing its time or hours.`);
    }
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

/* ─── Crew on a work entry (workers register) ────────────────────────────── */

const MAX_CREW = 200;

export const crewBody = z.object({
  /** The whole crew, replacing what was there; [] clears it. */
  members: z.array(z.object({
    worker_id: z.string().uuid(),
    role: optText(80),
    is_lead: z.boolean().optional(),
  })).max(MAX_CREW),
  /** Name them even if some are on another work entry the same day. */
  allow_clash: z.boolean().optional(),
});

/** A work entry with what the crew rules need: its line (who supplies it) and its order. */
async function crewWork(orderId: string, workId: string) {
  const work = await prisma.jobOrderWork.findFirst({
    where: { id: workId, line: { orderId } },
    include: {
      line: { select: { service: true, fulfilment: true, providerId: true, resource_type: true, provider: { select: { id: true, name: true } }, order: { select: { status: true, ref_id: true } } } },
      members: { select: { workerId: true } },
    },
  });
  if (!work) throw new OrderError(404, 'NOT_FOUND', 'Work not found');
  if (work.line.service === 'Transport') throw new OrderError(400, 'VALIDATION_ERROR', 'Trips take a driver, not a crew.');
  return work;
}
type CrewWork = Awaited<ReturnType<typeof crewWork>>;

/** Who may be named on this work: our own people on our own lines, that partner's people on a partner's line. */
function supplierWhere(work: CrewWork): Prisma.WorkerWhereInput {
  if (work.line.fulfilment === 'ThirdParty') return work.line.providerId ? { providerId: work.line.providerId } : { providerId: { not: null } };
  return { providerId: null };
}

/**
 * GET /job-orders/:id/work/:workId/crew-options — the workers that can be named on this work
 * entry (own or the line's partner; active), plus whoever is on it now, each with any other
 * work entry they're booked on the same day.
 */
export const getCrewOptions = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const work = await crewWork(id, String(req.params.workId));
    const current = new Set(work.members.map((m) => m.workerId));
    const rows = await prisma.worker.findMany({
      where: { OR: [{ deletedAt: null, isActive: true, ...supplierWhere(work) }, { id: { in: [...current] } }] },
      select: workerBriefSelect,
      orderBy: { name: 'asc' },
      take: 1000,
    });
    const tz = await deploymentTimezone();
    const days = workDays(work, tz);
    const bookings = await bookingsOf(rows.map((w) => w.id), tz);
    res.json({
      success: true,
      data: {
        days,
        supplier: work.line.fulfilment === 'ThirdParty' ? { kind: 'partner', partner: work.line.provider } : { kind: 'own', partner: null },
        headcount: work.headcount,
        service: work.line.service,
        workers: rows.map((w) => ({ ...workerBrief(w), on_crew: current.has(w.id), clashes: clashesFor(bookings.get(w.id), work.id, days) })),
      },
    });
  } catch (err) {
    fail(res, err, 'load the workers');
  }
};

/**
 * PUT /job-orders/:id/work/:workId/crew — name the crew (or a machine's operator) from the
 * workers register. Only our own workers on our own lines and the line's partner's workers on a
 * partner's line; a manpower crew can't name more people than it is for. Someone already on
 * another work entry the same day is refused (CREW_CLASH, with who and where) unless
 * `allow_clash`. The lead's name becomes the work's supervisor / operator.
 */
export const setWorkCrew = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof crewBody>;
    const work = await crewWork(id, String(req.params.workId));
    if (work.line.order.status === 'Cancelled') throw new OrderError(409, 'NOT_CONFIRMED', 'This order is cancelled.');
    if (work.status === 'Cancelled') throw new OrderError(409, 'BAD_STATE', 'This work is cancelled; reopen it first.');

    const ids = body.members.map((m) => m.worker_id);
    if (new Set(ids).size !== ids.length) throw new OrderError(400, 'VALIDATION_ERROR', 'The same worker is listed twice.');
    if (body.members.filter((m) => m.is_lead).length > 1) throw new OrderError(400, 'VALIDATION_ERROR', 'Pick one lead.');
    if (work.line.service === 'Manpower' && ids.length > work.headcount) {
      throw new OrderError(400, 'CREW_TOO_BIG', `This crew is for ${work.headcount} ${work.headcount === 1 ? 'person' : 'people'}. Change the number of people first, or name fewer.`);
    }

    const workers = await prisma.worker.findMany({ where: { id: { in: ids } }, select: workerBriefSelect });
    const byId = new Map(workers.map((w) => [w.id, w]));
    const already = new Set(work.members.map((m) => m.workerId));
    const partnerName = work.line.provider?.name ?? 'the partner';
    for (const wid of ids) {
      const w = byId.get(wid);
      if (!w) throw new OrderError(400, 'VALIDATION_ERROR', 'A picked worker no longer exists.');
      // People already on the crew stay even if since removed or set inactive; new names must be available.
      if (!already.has(wid) && (w.deletedAt || !w.isActive)) throw new OrderError(400, 'WORKER_UNAVAILABLE', `${w.name} is ${w.deletedAt ? 'removed from' : 'inactive in'} the workers register.`);
      if (!already.has(wid)) {
        if (work.line.fulfilment === 'ThirdParty' && (!w.providerId || (work.line.providerId && w.providerId !== work.line.providerId))) {
          throw new OrderError(400, 'WRONG_SUPPLIER', `${w.name} ${w.provider ? `is supplied by ${w.provider.name}` : 'is our own worker'}; this service is supplied by ${partnerName}.`);
        }
        if (work.line.fulfilment !== 'ThirdParty' && w.providerId) {
          throw new OrderError(400, 'WRONG_SUPPLIER', `${w.name} is supplied by ${w.provider?.name ?? 'a partner'}; this service is done by our own people.`);
        }
      }
    }

    const tz = await deploymentTimezone();
    const days = workDays(work, tz);
    const bookings = await bookingsOf(ids, tz);
    const clashes = ids.map((wid) => ({ worker_id: wid, name: byId.get(wid)!.name, with: clashesFor(bookings.get(wid), work.id, days) })).filter((c) => c.with.length);
    if (clashes.length && !body.allow_clash) {
      const first = clashes[0];
      const where = first.with[0];
      throw new OrderError(409, 'CREW_CLASH',
        `${first.name} is already on ${where.order_ref ?? 'another order'} (${where.what} ${where.work_no}) that day${clashes.length > 1 ? `, and ${clashes.length - 1} more` : ''}.`,
        { clashes });
    }

    const lead = body.members.find((m) => m.is_lead);
    await prisma.$transaction([
      prisma.jobOrderWorkMember.deleteMany({ where: { workId: work.id, workerId: { notIn: ids } } }),
      ...body.members.map((m) => prisma.jobOrderWorkMember.upsert({
        where: { workId_workerId: { workId: work.id, workerId: m.worker_id } },
        create: { workId: work.id, workerId: m.worker_id, role: m.role || null, is_lead: !!m.is_lead, created_by: userId(req) },
        update: { role: m.role || null, is_lead: !!m.is_lead },
      })),
      prisma.jobOrderWork.update({
        where: { id: work.id },
        data: { updated_by: userId(req), ...(lead ? { operator_name: byId.get(lead.worker_id)!.name } : {}) },
      }),
    ]);
    await logAuditEvent({
      req,
      action: 'JOB_ORDER_CREW_SET',
      entityType: 'JobOrder',
      entityId: id,
      metadata: {
        ref_id: work.line.order.ref_id,
        work_id: work.id,
        work_no: work.work_no,
        what: work.line.resource_type || work.line.service,
        crew: body.members.map((m) => byId.get(m.worker_id)!.name),
        ...(clashes.length ? { booked_anyway: clashes.map((c) => c.name) } : {}),
      },
    });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'save the crew');
  }
};

/** Trips the order page may (re)assign: not started yet. Running trips change driver on the trip page. */
const ASSIGNABLE = ['Draft', 'Scheduled'];

/**
 * POST /job-orders/:id/assign — give one or more of the order's trips a driver and/or truck.
 * Each trip is checked for double booking first (same rule as Create trip); a clash is skipped
 * with the reason unless `allow_clash`. The assignment itself is the trip page's dispatch (driver
 * alert, the replaced driver told), run in-process. Trips are done one by one, so giving one
 * driver several overlapping trips of this order clashes from the second one on.
 */
export const assignJobOrderTrips = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof assignTripsBody>;
    const order = await prisma.jobOrder.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (order.status !== 'Confirmed') throw new OrderError(409, 'NOT_CONFIRMED', order.status === 'Draft' ? 'Confirm the order first, or pick drivers on the draft.' : 'This order is cancelled.');
    const trips = await prisma.trip.findMany({
      where: { id: { in: body.trip_ids }, deletedAt: null, jobOrderLine: { orderId: id } },
      select: { id: true, ref_id: true, status: true, is_third_party: true, planned_start: true, planned_end: true, driverId: true, co_driver_id: true },
      orderBy: { planned_start: 'asc' },
    });
    if (trips.length !== new Set(body.trip_ids).size) throw new OrderError(404, 'NOT_FOUND', 'Some of these trips are not on this order.');

    if (body.driver_id) {
      const d = await prisma.driver.findFirst({ where: { id: body.driver_id, deletedAt: null }, select: { status: true, first_name: true, last_name: true } });
      if (!d) throw new OrderError(400, 'VALIDATION_ERROR', 'Driver not found.');
      if (d.status === 'Inactive') throw new OrderError(400, 'VALIDATION_ERROR', `${`${d.first_name} ${d.last_name}`.trim()} is inactive.`);
    }
    if (body.vehicle_id && !(await prisma.vehicle.findFirst({ where: { id: body.vehicle_id, deletedAt: null }, select: { id: true } }))) {
      throw new OrderError(400, 'VALIDATION_ERROR', 'Truck not found.');
    }

    const assigned: { trip_id: string; ref_id: string | null }[] = [];
    const skipped: { trip_id: string; ref_id: string | null; code: string; message: string }[] = [];
    for (const t of trips) {
      if (t.is_third_party) { skipped.push({ trip_id: t.id, ref_id: t.ref_id, code: 'THIRD_PARTY', message: 'A partner runs this trip.' }); continue; }
      if (!ASSIGNABLE.includes(t.status)) { skipped.push({ trip_id: t.id, ref_id: t.ref_id, code: 'STARTED', message: 'Already started: change the driver on the trip page.' }); continue; }
      if (body.driver_id && t.co_driver_id === body.driver_id) { skipped.push({ trip_id: t.id, ref_id: t.ref_id, code: 'CO_DRIVER', message: 'This driver is the co-driver on it.' }); continue; }
      if (!body.allow_clash) {
        const clash = await findScheduleClash({
          tripId: t.id, start: t.planned_start, end: t.planned_end,
          driverIds: body.driver_id ? [body.driver_id] : [], vehicleId: body.vehicle_id ?? null, bufferHours: 0,
        });
        if (clash) { skipped.push({ trip_id: t.id, ref_id: t.ref_id, code: 'SCHEDULE_CLASH', message: clash.message }); continue; }
      }
      const { code, payload } = await callHandler(dispatchTrip, req, {
        body: { ...(body.driver_id ? { driver_id: body.driver_id } : {}), ...(body.vehicle_id ? { vehicle_id: body.vehicle_id } : {}) },
        params: { id: t.id },
      });
      if (code >= 300) skipped.push({ trip_id: t.id, ref_id: t.ref_id, code: payload?.error?.code ?? 'ERROR', message: payload?.error?.message || 'Could not assign this trip' });
      else assigned.push({ trip_id: t.id, ref_id: t.ref_id });
    }
    res.json({ success: true, data: await loadOrder(id), assigned, skipped });
  } catch (err) {
    fail(res, err, 'assign the trips');
  }
};

/**
 * POST /job-orders/:id/invoice — bills what the order has done and not billed yet: completed trips
 * (at their base price, like every invoice — the same lines Invoices makes) and finished machines /
 * crews (billable units × headcount × price). Makes a draft invoice linked to the order, or, when the
 * order already has a draft, adds the new work to it (lines someone typed on it stay). Issuing, ZATCA
 * and payments then happen on the invoice as usual. Nothing on a non-void invoice is billed again.
 */
export const invoiceJobOrder = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof invoiceJobOrderBody>;
    if (!(await getEnabledModules()).has('invoices')) throw new OrderError(403, 'MODULE_DISABLED', 'Invoices are switched off on this deployment.');
    const order = await prisma.jobOrder.findUniqueOrThrow({
      where: { id },
      include: {
        customer: { select: { id: true, name: true, payment_terms: true } },
        invoices: { where: { status: 'Draft' }, include: { lines: true }, orderBy: { createdAt: 'asc' }, take: 1 },
        lines: {
          orderBy: { line_no: 'asc' },
          include: {
            trips: { where: { deletedAt: null, status: 'Completed', invoiceId: null }, select: { id: true, ref_id: true, billing_amount: true, invoiceLines: { select: { invoiceId: true, invoice: { select: { status: true } } } } } },
            works: {
              where: { status: 'Done' },
              include: {
                invoiceLines: { select: { invoiceId: true, invoice: { select: { status: true } } } },
                timesheets: { select: sheetRowSelect },
                signoffs: { select: { day: true } },
              },
            },
          },
        },
      },
    });
    if (order.status === 'Draft') throw new OrderError(409, 'NOT_CONFIRMED', 'Confirm the order first.');
    const draft = order.invoices[0] ?? null;
    // On a non-void invoice other than our own draft = already billed
    const elsewhere = (ls: { invoiceId: string; invoice: { status: string } }[]) => ls.some((x) => x.invoice.status !== 'Void' && x.invoiceId !== draft?.id);

    const trips = order.lines.flatMap((l) => l.trips).filter((t) => !elsewhere(t.invoiceLines));
    const priced = trips.filter((t) => Number(t.billing_amount ?? 0) > 0);
    const noPrice = trips.filter((t) => !(Number(t.billing_amount ?? 0) > 0)).map((t) => t.ref_id);
    const works = order.lines.flatMap((l) => l.works.filter((w) => !elsewhere(w.invoiceLines)).map((w) => ({ l, w })));
    if (!priced.length && !works.length) {
      throw new OrderError(409, 'NOTHING_TO_BILL', noPrice.length
        ? `Nothing to bill: ${noPrice.join(', ')} ${noPrice.length === 1 ? 'has' : 'have'} no price. Set it on the trip first.`
        : 'Nothing to bill yet: trips must be completed and equipment / crews marked done.');
    }

    // Saudi standard VAT unless said otherwise; an existing draft keeps its own rate
    const taxRate = body.tax_rate ?? (draft ? Number(draft.tax_rate) : 15);
    const tripLines = await populateLinesFromTrips(priced.map((t) => t.id), taxRate);
    const workLines = works.map(({ l, w }) => {
      const sheet = sheetOf(l, w).summary;
      const b = workInvoiceLine(
        { service: l.service, resource_type: l.resource_type, site_name: l.site_name, rate_unit: l.rate_unit, planned_units: num(l.planned_units), unit_price: num(l.unit_price) },
        { headcount: w.headcount, actual_units: num(w.actual_units), resource_label: w.resource_label, reference: w.reference },
        sheet ? { units: sheet.units, days_signed: sheet.days_signed, people_text: peopleText(l.rate_unit as SheetRate, sheet.people) } : null,
      );
      return {
        tripId: null, jobOrderWorkId: w.id,
        // The answers first (what the customer asked for), then site / crew / timesheet
        description: withDetails(b.description, [specsText(l.specs as unknown as SpecValue[] | null, { forInvoice: true }), b.details].filter(Boolean).join(' · ')),
        ...lineAmounts({ quantity: b.quantity, rate: b.rate, tax_rate: taxRate }),
      };
    });
    // Lines someone added on the draft by hand (not a trip, not order work) stay as they are.
    const kept = (draft?.lines ?? []).filter((x) => !x.tripId && !x.jobOrderWorkId).map((x) => ({
      tripId: null, jobOrderWorkId: null, description: x.description,
      ...lineAmounts({ quantity: x.quantity, rate: Number(x.rate), discount_pct: Number(x.discount_pct), tax_rate: Number(x.tax_rate) }),
    }));
    const all = [...tripLines.map((x) => ({ ...x, jobOrderWorkId: null })), ...workLines, ...kept];
    const totals = invoiceTotals(all);
    const by = userId(req);
    const lineData = all.map((x) => ({
      tripId: x.tripId, jobOrderWorkId: x.jobOrderWorkId, description: x.description, quantity: x.quantity, rate: x.rate,
      discount_pct: x.discount_pct, amount: x.amount, tax_rate: x.tax_rate, tax_amount: x.tax_amount,
    }));

    let invoiceId: string;
    if (draft) {
      await prisma.$transaction([
        prisma.invoiceLine.deleteMany({ where: { invoiceId: draft.id } }),
        prisma.invoice.update({
          where: { id: draft.id },
          data: {
            tax_rate: taxRate, subtotal: totals.subtotal, tax_amount: totals.tax_amount, total_amount: totals.total, balance_due: totals.total,
            ...(body.invoice_date ? { invoice_date: new Date(body.invoice_date) } : {}),
            ...(body.due_date ? { due_date: new Date(body.due_date) } : {}),
            updated_by: by,
            lines: { create: lineData },
          },
        }),
      ]);
      invoiceId = draft.id;
    } else {
      const invoiceDate = body.invoice_date ? new Date(body.invoice_date) : new Date();
      const inv = await prisma.invoice.create({
        data: {
          ref_id: await nextInvoiceRefId(),
          customerId: order.customerId,
          jobOrderId: order.id,
          invoice_date: invoiceDate,
          due_date: body.due_date ? new Date(body.due_date) : dueDateFromTerms(order.customer.payment_terms, invoiceDate),
          status: 'Draft',
          subtotal: totals.subtotal, tax_rate: taxRate, tax_amount: totals.tax_amount, total_amount: totals.total,
          paid_amount: 0, balance_due: totals.total, currency: 'SAR',
          po_number: order.customer_reference || null,
          terms: order.customer.payment_terms ?? null,
          notes: [`Order ${order.ref_id}`, body.notes].filter(Boolean).join('\n'),
          created_by: by, updated_by: by,
          lines: { create: lineData },
        },
        select: { id: true },
      });
      invoiceId = inv.id;
    }
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { id: true, ref_id: true, status: true, total_amount: true, _count: { select: { lines: true } } } });
    await logAuditEvent({
      req, action: draft ? 'INVOICE_DRAFT_UPDATED' : 'INVOICE_DRAFT_CREATED', entityType: 'Invoice', entityId: invoiceId,
      metadata: { ref_id: invoice.ref_id, job_order: order.ref_id, trips: priced.length, work: works.length, total_amount: Number(invoice.total_amount) },
    });
    res.status(draft ? 200 : 201).json({
      success: true,
      data: await loadOrder(id),
      invoice: { id: invoice.id, ref_id: invoice.ref_id, total_amount: Number(invoice.total_amount), lines: invoice._count.lines, updated: !!draft },
      billed: { trips: priced.length, work: works.length },
      /** Newly put on the invoice by this call (0 + 0 = the draft was already up to date). */
      added: {
        trips: priced.filter((t) => !t.invoiceLines.some((x) => x.invoiceId === draft?.id)).length,
        work: works.filter(({ w }) => !w.invoiceLines.some((x) => x.invoiceId === draft?.id)).length,
      },
      no_price: noPrice,
    });
  } catch (err) {
    fail(res, err, 'make the invoice');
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
