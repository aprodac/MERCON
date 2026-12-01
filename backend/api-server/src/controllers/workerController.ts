/**
 * Workers register (module `job-orders`, Admin + Operator): manpower for job orders — our own
 * staff and partners' people (third-party manpower, providerId set). Records only; a worker never
 * signs in. /api/workers: list (search, partner, trade, Iqama, active) with counts and the trades in
 * use, one worker, add, edit, delete (to the recycle bin; restored from Settings → Recycle bin).
 * Each worker shows the job they're on today (crews on job order work); one worker lists their jobs.
 */
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { WORKER_TRADES, daysUntilIqama, iqamaStatus, type WorkerJob, type WorkerRecord, type WorkersSummary } from '@mercon/shared-types';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { generateRefId } from '../utils/refId';
import { bookingsOf, workDays } from '../services/jobOrders/crew';
import { deploymentTimezone } from '../services/sameDayTrips';

const text = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const money = z.coerce.number().min(0).max(100_000).optional().nullable();
const day = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use a date like 2027-03-31');

export const workerBody = z.object({
  name: z.string().trim().min(2, 'Name: at least 2 letters').max(120),
  trade: text(80),
  phone: text(30),
  nationality: text(60),
  iqama_number: z.string().trim().max(20).regex(/^[0-9A-Za-z-]*$/, 'Iqama / ID: digits and letters only').optional().nullable().transform((v) => (v ? v : null)),
  iqama_expiry: day.optional().nullable(),
  cost_per_hour: money,
  cost_per_day: money,
  /** Supplying partner (third-party manpower); null = our own. */
  provider_id: z.string().uuid().optional().nullable(),
  notes: text(1000),
  is_active: z.boolean().optional(),
});
export const workerUpdateBody = workerBody.partial();

export const workerListQuery = z.object({
  search: z.string().trim().max(80).optional(),
  /** own · partner (any) · a partner's id */
  provider: z.string().trim().max(64).optional(),
  trade: z.string().trim().max(80).optional(),
  /** due = expires within 30 days · expired · missing = no Iqama date */
  iqama: z.enum(['due', 'expired', 'missing', 'all']).optional(),
  active: z.enum(['true', 'false', 'all']).optional(),
  /** busy = named on a job that covers today · free = not */
  today: z.enum(['busy', 'free']).optional(),
});

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });
const userId = (req: Request) => (req as any).user?.id as string | undefined;
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

const include = { provider: { select: { id: true, name: true } } } as const;
type WorkerRow = Prisma.WorkerGetPayload<{ include: typeof include }>;

export function presentWorker(w: WorkerRow, now = new Date()): WorkerRecord {
  return {
    id: w.id,
    ref_id: w.ref_id,
    name: w.name,
    trade: w.trade,
    phone: w.phone,
    nationality: w.nationality,
    iqama_number: w.iqama_number,
    iqama_expiry: w.iqama_expiry?.toISOString() ?? null,
    iqama_status: iqamaStatus(w.iqama_expiry, now),
    iqama_days: daysUntilIqama(w.iqama_expiry, now),
    cost_per_hour: num(w.cost_per_hour),
    cost_per_day: num(w.cost_per_day),
    provider: w.provider ? { id: w.provider.id, name: w.provider.name } : null,
    notes: w.notes,
    is_active: w.isActive,
    created_at: w.createdAt.toISOString(),
    updated_at: w.updatedAt.toISOString(),
  };
}

/** The partner must exist and not be deleted. */
async function checkProvider(id: string | null | undefined) {
  if (!id) return null;
  const p = await prisma.thirdPartyProvider.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  return p ? p.id : undefined;
}

/** Another live worker with the same Iqama / ID number. */
async function iqamaTaken(iqama: string | null | undefined, exceptId?: string) {
  if (!iqama) return null;
  return prisma.worker.findFirst({
    where: { deletedAt: null, iqama_number: { equals: iqama, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true, name: true, ref_id: true },
  });
}

/** GET /workers */
export const listWorkers = async (req: Request, res: Response) => {
  try {
    const q = req.query as z.infer<typeof workerListQuery>;
    const now = new Date();
    const warn = new Date(now.getTime() + 30 * 86_400_000);
    const where: Prisma.WorkerWhereInput = { deletedAt: null };
    if (q.active !== 'all') where.isActive = q.active !== 'false';
    if (q.provider === 'own') where.providerId = null;
    else if (q.provider === 'partner') where.providerId = { not: null };
    else if (q.provider && z.string().uuid().safeParse(q.provider).success) where.providerId = q.provider;
    if (q.trade) where.trade = { equals: q.trade, mode: 'insensitive' };
    if (q.iqama === 'expired') where.iqama_expiry = { lt: now };
    else if (q.iqama === 'due') where.iqama_expiry = { gte: now, lte: warn };
    else if (q.iqama === 'missing') where.iqama_expiry = null;
    if (q.search) {
      const s = q.search;
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { ref_id: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s } },
        { iqama_number: { contains: s, mode: 'insensitive' } },
        { trade: { contains: s, mode: 'insensitive' } },
        { provider: { name: { contains: s, mode: 'insensitive' } } },
      ];
    }
    const [rows, all, tradesUsed] = await Promise.all([
      prisma.worker.findMany({ where, include, orderBy: [{ isActive: 'desc' }, { name: 'asc' }], take: 1000 }),
      prisma.worker.findMany({ where: { deletedAt: null }, select: { id: true, providerId: true, iqama_expiry: true, isActive: true } }),
      prisma.worker.findMany({ where: { deletedAt: null, trade: { not: null } }, select: { trade: true }, distinct: ['trade'] }),
    ]);
    // Who is on a job today: any live work entry they're named on that covers today.
    const tz = await deploymentTimezone();
    const todayKey = now.toLocaleDateString('en-CA', { timeZone: tz });
    const bookings = await bookingsOf(all.filter((w) => w.isActive).map((w) => w.id), tz);
    const todayOf = (id: string) => {
      const b = bookings.get(id)?.find((x) => x.daySet.has(todayKey));
      return b ? { order_id: b.order_id, order_ref: b.order_ref, what: b.what } : null;
    };
    let shown = rows;
    if (q.today) shown = rows.filter((w) => (q.today === 'busy') === !!todayOf(w.id));
    const active = all.filter((w) => w.isActive);
    const summary: WorkersSummary = {
      total: active.length,
      own: active.filter((w) => !w.providerId).length,
      partner: active.filter((w) => !!w.providerId).length,
      iqama_due: active.filter((w) => iqamaStatus(w.iqama_expiry, now) === 'due').length,
      iqama_expired: active.filter((w) => iqamaStatus(w.iqama_expiry, now) === 'expired').length,
      inactive: all.length - active.length,
      on_job_today: active.filter((w) => !!todayOf(w.id)).length,
    };
    const trades = [...new Set([...tradesUsed.map((t) => t.trade!).filter(Boolean), ...WORKER_TRADES])];
    res.json({ success: true, data: shown.map((w) => ({ ...presentWorker(w, now), today: w.isActive ? todayOf(w.id) : null })), summary, trades });
  } catch (err) {
    logger.error({ err }, '[workers] list failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not load the workers');
  }
};

/** GET /workers/:id */
export const getWorker = async (req: Request, res: Response) => {
  try {
    const w = await prisma.worker.findFirst({ where: { id: String(req.params.id), deletedAt: null }, include });
    if (!w) return fail(res, 404, 'NOT_FOUND', 'Worker not found');
    // Their jobs: work entries they're named on, latest first.
    const crews = await prisma.jobOrderWorkMember.findMany({
      where: { workerId: w.id, work: { line: { order: { deletedAt: null } } } },
      select: {
        role: true, is_lead: true,
        work: {
          select: {
            id: true, work_no: true, status: true, planned_start: true, planned_end: true, actual_start: true, actual_end: true,
            line: { select: { service: true, resource_type: true, order: { select: { id: true, ref_id: true, customer: { select: { name: true } } } } } },
          },
        },
      },
    });
    const tz = await deploymentTimezone();
    const jobs: WorkerJob[] = crews.map((c) => {
      const days = workDays(c.work, tz);
      return {
      work_id: c.work.id,
      work_no: c.work.work_no,
      order_id: c.work.line.order.id,
      order_ref: c.work.line.order.ref_id,
      customer: c.work.line.order.customer?.name ?? null,
      what: c.work.line.resource_type || c.work.line.service,
      status: c.work.status,
      role: c.role,
      is_lead: c.is_lead,
      start: (c.work.actual_start ?? c.work.planned_start)?.toISOString() ?? null,
      end: (c.work.actual_end ?? c.work.planned_end)?.toISOString() ?? null,
      first_day: days[0] ?? null,
      last_day: days[days.length - 1] ?? null,
      };
    })
      // Live jobs first, latest first; cancelled ones after
      .sort((a, b) => Number(a.status === 'Cancelled') - Number(b.status === 'Cancelled') || (b.start ?? '').localeCompare(a.start ?? ''))
      .slice(0, 50);
    res.json({ success: true, data: { ...presentWorker(w), jobs } });
  } catch (err) {
    logger.error({ err }, '[workers] get failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not load the worker');
  }
};

/** POST /workers */
export const createWorker = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof workerBody>;
    const providerId = await checkProvider(b.provider_id);
    if (providerId === undefined) return fail(res, 400, 'VALIDATION_ERROR', 'That partner no longer exists.');
    const dup = await iqamaTaken(b.iqama_number);
    if (dup) return fail(res, 409, 'IQAMA_TAKEN', `${dup.name} (${dup.ref_id ?? 'worker'}) already has Iqama / ID ${b.iqama_number}.`);
    const ref_id = await generateRefId('WKR', () => prisma.worker.findMany({ select: { ref_id: true } }));
    const w = await prisma.worker.create({
      data: {
        ref_id, name: b.name, trade: b.trade, phone: b.phone, nationality: b.nationality,
        iqama_number: b.iqama_number, iqama_expiry: b.iqama_expiry ? new Date(b.iqama_expiry) : null,
        cost_per_hour: b.cost_per_hour ?? null, cost_per_day: b.cost_per_day ?? null,
        providerId, notes: b.notes, isActive: b.is_active ?? true,
        created_by: userId(req), updated_by: userId(req),
      },
      include,
    });
    await logAuditEvent({ req, action: 'WORKER_CREATED', entityType: 'Worker', entityId: w.id, metadata: { name: w.name, ref_id: w.ref_id, partner: w.provider?.name ?? null } });
    res.status(201).json({ success: true, data: presentWorker(w) });
  } catch (err) {
    logger.error({ err }, '[workers] create failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not add the worker');
  }
};

/** PATCH /workers/:id */
export const updateWorker = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const before = await prisma.worker.findFirst({ where: { id, deletedAt: null }, include });
    if (!before) return fail(res, 404, 'NOT_FOUND', 'Worker not found');
    const b = req.body as z.infer<typeof workerUpdateBody>;
    const data: Prisma.WorkerUpdateInput = { updated_by: userId(req) };
    if (b.name !== undefined) data.name = b.name;
    if (b.trade !== undefined) data.trade = b.trade;
    if (b.phone !== undefined) data.phone = b.phone;
    if (b.nationality !== undefined) data.nationality = b.nationality;
    if (b.iqama_number !== undefined) {
      const dup = await iqamaTaken(b.iqama_number, id);
      if (dup) return fail(res, 409, 'IQAMA_TAKEN', `${dup.name} (${dup.ref_id ?? 'worker'}) already has Iqama / ID ${b.iqama_number}.`);
      data.iqama_number = b.iqama_number;
    }
    if (b.iqama_expiry !== undefined) data.iqama_expiry = b.iqama_expiry ? new Date(b.iqama_expiry) : null;
    if (b.cost_per_hour !== undefined) data.cost_per_hour = b.cost_per_hour;
    if (b.cost_per_day !== undefined) data.cost_per_day = b.cost_per_day;
    if (b.provider_id !== undefined) {
      const providerId = await checkProvider(b.provider_id);
      if (providerId === undefined) return fail(res, 400, 'VALIDATION_ERROR', 'That partner no longer exists.');
      data.provider = providerId ? { connect: { id: providerId } } : { disconnect: true };
    }
    if (b.notes !== undefined) data.notes = b.notes;
    if (b.is_active !== undefined) data.isActive = b.is_active;
    const w = await prisma.worker.update({ where: { id }, data, include });
    const changed = Object.keys(b);
    await logAuditEvent({ req, action: 'WORKER_UPDATED', entityType: 'Worker', entityId: id, metadata: { name: w.name, ref_id: w.ref_id, changed } });
    res.json({ success: true, data: presentWorker(w) });
  } catch (err) {
    logger.error({ err }, '[workers] update failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not save the worker');
  }
};

/** DELETE /workers/:id — to the recycle bin; the number is freed ("WKR-DEL-…") until restored. */
export const deleteWorker = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const w = await prisma.worker.findFirst({ where: { id, deletedAt: null } });
    if (!w) return fail(res, 404, 'NOT_FOUND', 'Worker not found');
    await prisma.worker.update({
      where: { id },
      data: { deletedAt: new Date(), deleted_by: userId(req), isActive: false, ref_id: `WKR-DEL-${(w.ref_id ?? 'X').replace(/^WKR-/, '')}-${id.slice(0, 8)}` },
    });
    await logAuditEvent({ req, action: 'WORKER_DELETED', entityType: 'Worker', entityId: id, metadata: { name: w.name, ref_id: w.ref_id } });
    res.json({ success: true, data: { id } });
  } catch (err) {
    logger.error({ err }, '[workers] delete failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not delete the worker');
  }
};
