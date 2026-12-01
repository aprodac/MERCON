/**
 * Customers' agreed rates for equipment and manpower (Multi-service round 2, phase 2; module
 * job-orders, Admin + Operator): "Crane 50 TON at SAR 450 an hour for Test Cement Co, this year".
 * The job order forms read the rate in force through GET /job-orders/catalogue?customer_id=, so a
 * line of that type is priced by itself. Two active rates for the same customer, type and unit
 * can't share a day. Deleting keeps orders already priced from it (their link is cleared).
 *   GET    /job-orders/rates?customer_id=&type_id=&search=&all=true
 *   POST   /job-orders/rates
 *   PATCH  /job-orders/rates/:id
 *   DELETE /job-orders/rates/:id
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { logAuditEvent } from '../services/auditService';
import { deploymentTimezone } from '../services/sameDayTrips';
import { dateOf, inForce, overlaps } from '../services/jobOrders/serviceRates';
import { userId } from './jobOrderController';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const money = z.coerce.number().min(0).max(10_000_000);

export const ratesQuery = z.object({
  customer_id: z.string().uuid().optional(),
  type_id: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
  /** Include switched-off and expired rates. */
  all: z.enum(['true', 'false']).optional(),
});

export const rateBody = z.object({
  customer_id: z.string().uuid(),
  type_id: z.string().uuid(),
  rate_unit: z.enum(['Hour', 'Day', 'Job']),
  unit_price: money,
  unit_cost: money.optional().nullable(),
  valid_from: ymd.optional().nullable(),
  valid_to: ymd.optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  is_active: z.boolean().optional(),
}).refine((b) => !b.valid_from || !b.valid_to || b.valid_from <= b.valid_to, { message: 'The end is before the start', path: ['valid_to'] });

export const rateUpdateBody = z.object({
  rate_unit: z.enum(['Hour', 'Day', 'Job']).optional(),
  unit_price: money.optional(),
  unit_cost: money.optional().nullable(),
  valid_from: ymd.optional().nullable(),
  valid_to: ymd.optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  is_active: z.boolean().optional(),
});

class RateError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const fail = (res: Response, err: unknown, what: string) => {
  if (err instanceof RateError) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  console.error(`agreed rates: ${what}`, err);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}.` } });
};
const num = (d: Prisma.Decimal | null) => (d == null ? null : Number(d));
const day = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

const rateInclude = {
  customer: { select: { id: true, name: true } },
  serviceType: { select: { id: true, name: true, service: { select: { id: true, name: true, kind: true } } } },
  _count: { select: { lines: true } },
} as const;
type RateRow = Prisma.CustomerServiceRateGetPayload<{ include: typeof rateInclude }>;

function present(r: RateRow, today: string) {
  const to = dateOf(r.valid_to);
  return {
    id: r.id,
    customer: r.customer,
    type: { id: r.serviceType.id, name: r.serviceType.name },
    service: { id: r.serviceType.service.id, name: r.serviceType.service.name, kind: r.serviceType.service.kind },
    rate_unit: r.rate_unit,
    unit_price: Number(r.unit_price),
    unit_cost: num(r.unit_cost),
    valid_from: dateOf(r.valid_from),
    valid_to: to,
    notes: r.notes,
    is_active: r.is_active,
    /** in_force · upcoming · expired · off */
    state: !r.is_active ? 'off' : inForce(r, today) ? 'in_force' : to && to < today ? 'expired' : 'upcoming',
    used_on: r._count.lines,
    updatedAt: r.updatedAt,
  };
}

/** Refuse a second active rate for the same customer, type and unit on a shared day. */
async function checkOverlap(customerId: string, typeId: string, unit: string, from: string | null, to: string | null, exceptId?: string) {
  const others = await prisma.customerServiceRate.findMany({
    where: { customerId, serviceTypeId: typeId, rate_unit: unit as any, deletedAt: null, is_active: true, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { valid_from: true, valid_to: true, unit_price: true },
  });
  const clash = others.find((o) => overlaps({ from, to }, { from: dateOf(o.valid_from), to: dateOf(o.valid_to) }));
  if (clash) {
    const when = [dateOf(clash.valid_from) ?? 'open start', dateOf(clash.valid_to) ?? 'open end'].join(' – ');
    throw new RateError(409, 'RATE_OVERLAP', `This customer already has an agreed rate for it at SAR ${Number(clash.unit_price)} (${when}). End that one first, or change the dates.`);
  }
}

async function todayInZone() {
  return new Date().toLocaleDateString('en-CA', { timeZone: await deploymentTimezone() });
}

export const listRates = async (req: Request, res: Response) => {
  try {
    const q = req.query as z.infer<typeof ratesQuery>;
    const search = q.search?.trim();
    const rows = await prisma.customerServiceRate.findMany({
      where: {
        deletedAt: null,
        ...(q.customer_id ? { customerId: q.customer_id } : {}),
        ...(q.type_id ? { serviceTypeId: q.type_id } : {}),
        ...(search ? { OR: [
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { serviceType: { name: { contains: search, mode: 'insensitive' } } },
          { notes: { contains: search, mode: 'insensitive' } },
        ] } : {}),
      },
      include: rateInclude,
      orderBy: [{ customer: { name: 'asc' } }, { serviceType: { name: 'asc' } }, { valid_from: { sort: 'desc', nulls: 'last' } }],
      take: 1000,
    });
    const today = await todayInZone();
    let data = rows.map((r) => present(r, today));
    if (q.all !== 'true') data = data.filter((r) => r.state === 'in_force' || r.state === 'upcoming');
    res.json({
      success: true, data, today,
      summary: {
        in_force: data.filter((r) => r.state === 'in_force').length,
        customers: new Set(data.map((r) => r.customer.id)).size,
        // Ending within 30 days: time to agree the next one.
        ending_soon: data.filter((r) => r.state === 'in_force' && r.valid_to && Date.parse(r.valid_to) - Date.parse(today) <= 30 * 86_400_000).length,
      },
    });
  } catch (err) { fail(res, err, 'load the agreed rates'); }
};

export const createRate = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof rateBody>;
    const [customer, type] = await Promise.all([
      prisma.customer.findFirst({ where: { id: b.customer_id, deletedAt: null }, select: { id: true, name: true } }),
      prisma.jobServiceType.findUnique({ where: { id: b.type_id }, include: { service: true } }),
    ]);
    if (!customer) throw new RateError(400, 'VALIDATION_ERROR', 'Customer not found');
    if (!type) throw new RateError(400, 'VALIDATION_ERROR', 'That service type no longer exists');
    if (type.service.kind === 'Transport') throw new RateError(400, 'VALIDATION_ERROR', 'Transport is priced by lane quotations; agreed rates are for equipment and manpower.');
    if (b.is_active !== false) await checkOverlap(customer.id, type.id, b.rate_unit, b.valid_from ?? null, b.valid_to ?? null);
    const r = await prisma.customerServiceRate.create({
      data: {
        customerId: customer.id, serviceTypeId: type.id, rate_unit: b.rate_unit, unit_price: b.unit_price, unit_cost: b.unit_cost ?? null,
        valid_from: day(b.valid_from), valid_to: day(b.valid_to), notes: b.notes?.trim() || null, is_active: b.is_active ?? true,
        created_by: userId(req), updated_by: userId(req),
      },
      include: rateInclude,
    });
    await logAuditEvent({ req, action: 'SERVICE_RATE_CREATED', entityType: 'CustomerServiceRate', entityId: r.id, metadata: { customer: customer.name, type: type.name, unit: b.rate_unit, price: b.unit_price } });
    res.status(201).json({ success: true, data: present(r, await todayInZone()) });
  } catch (err) { fail(res, err, 'save the agreed rate'); }
};

export const updateRate = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof rateUpdateBody>;
    const r = await prisma.customerServiceRate.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
    if (!r) throw new RateError(404, 'NOT_FOUND', 'Agreed rate not found');
    const from = b.valid_from !== undefined ? b.valid_from : dateOf(r.valid_from);
    const to = b.valid_to !== undefined ? b.valid_to : dateOf(r.valid_to);
    if (from && to && from > to) throw new RateError(400, 'VALIDATION_ERROR', 'The end is before the start');
    const unit = b.rate_unit ?? r.rate_unit;
    if (b.is_active ?? r.is_active) await checkOverlap(r.customerId, r.serviceTypeId, unit, from, to, r.id);
    const out = await prisma.customerServiceRate.update({
      where: { id: r.id },
      data: {
        ...(b.rate_unit ? { rate_unit: b.rate_unit } : {}),
        ...(b.unit_price !== undefined ? { unit_price: b.unit_price } : {}),
        ...(b.unit_cost !== undefined ? { unit_cost: b.unit_cost } : {}),
        ...(b.valid_from !== undefined ? { valid_from: day(b.valid_from) } : {}),
        ...(b.valid_to !== undefined ? { valid_to: day(b.valid_to) } : {}),
        ...(b.notes !== undefined ? { notes: b.notes?.trim() || null } : {}),
        ...(b.is_active !== undefined ? { is_active: b.is_active } : {}),
        updated_by: userId(req),
      },
      include: rateInclude,
    });
    await logAuditEvent({ req, action: 'SERVICE_RATE_UPDATED', entityType: 'CustomerServiceRate', entityId: r.id, metadata: { changes: b } });
    res.json({ success: true, data: present(out, await todayInZone()) });
  } catch (err) { fail(res, err, 'save the agreed rate'); }
};

export const deleteRate = async (req: Request, res: Response) => {
  try {
    const r = await prisma.customerServiceRate.findFirst({ where: { id: String(req.params.id), deletedAt: null }, include: rateInclude });
    if (!r) throw new RateError(404, 'NOT_FOUND', 'Agreed rate not found');
    // Orders keep their prices; they just no longer point at a rate.
    await prisma.$transaction([
      prisma.jobOrderLine.updateMany({ where: { serviceRateId: r.id }, data: { serviceRateId: null } }),
      prisma.customerServiceRate.update({ where: { id: r.id }, data: { deletedAt: new Date(), deleted_by: userId(req), is_active: false } }),
    ]);
    await logAuditEvent({ req, action: 'SERVICE_RATE_DELETED', entityType: 'CustomerServiceRate', entityId: r.id, metadata: { customer: r.customer.name, type: r.serviceType.name, price: Number(r.unit_price) } });
    res.json({ success: true });
  } catch (err) { fail(res, err, 'delete the agreed rate'); }
};
