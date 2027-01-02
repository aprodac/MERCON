/**
 * Driver leave (module `driver-leave`, opt-in).
 * Office (Admin + Operator): /api/driver-leave — list, availability grid, add, edit, approve,
 * reject, cancel. Driver app: /mobile/leave — own leave, ask for leave, take back a request.
 * Rules and day maths: services/driverLeave.ts.
 */
import type { Request, Response } from 'express';
import { DriverLeaveStatus, Prisma, Role, TripStatus } from '@prisma/client';
import { z } from 'zod';
import { DRIVER_LEAVE_TYPES, dateInZone } from '@mercon/shared-types';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { createDriverNotification, createNotification } from './notificationController';
import { deploymentTimezone } from '../services/sameDayTrips';
import {
  dateOf, dayOf, daysBetween, eachDay, isDay, leaveLabel, overlaps, rangeText, tripDaySpan, tripsDuringLeave,
} from '../services/driverLeave';
import { syncDriverLeave } from '../services/payroll/driverLeaveSync';

const day = z.string().refine(isDay, 'Use a date like 2026-12-03');
const note = z.string().trim().max(500).optional().nullable();

export const leaveBody = z.object({
  driver_id: z.string().uuid(),
  type: z.enum(DRIVER_LEAVE_TYPES),
  start_date: day,
  end_date: day,
  reason: note,
  /** Office entry is approved straight away unless this is false. */
  approve: z.boolean().default(true),
});
export const leaveUpdateBody = z.object({
  type: z.enum(DRIVER_LEAVE_TYPES).optional(),
  start_date: day.optional(),
  end_date: day.optional(),
  reason: note,
});
export const decisionBody = z.object({ note });
export const leaveListQuery = z.object({
  status: z.enum(['Requested', 'Approved', 'Rejected', 'Cancelled', 'Upcoming', 'All']).optional(),
  driver_id: z.string().uuid().optional(),
  search: z.string().trim().max(80).optional(),
});
export const availabilityQuery = z.object({ from: day, to: day, search: z.string().trim().max(80).optional() });
export const mobileLeaveBody = z.object({ type: z.enum(DRIVER_LEAVE_TYPES), start_date: day, end_date: day, reason: note });

const MAX_LEAVE_DAYS = 366;
const MAX_GRID_DAYS = 62;

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });
const userId = (req: Request) => (req as any).user?.id as string | undefined;
const nameOf = (d: { first_name: string; last_name: string }) => [d.first_name, d.last_name].filter(Boolean).join(' ');

const driverSelect = { id: true, ref_id: true, first_name: true, last_name: true, phone_primary: true, avatar_url: true, status: true } as const;
type LeaveRow = Prisma.DriverLeaveGetPayload<{ include: { driver: { select: typeof driverSelect } } }>;

function present(l: LeaveRow, extra: Record<string, unknown> = {}) {
  const from = dayOf(l.start_date), to = dayOf(l.end_date);
  return {
    id: l.id,
    driver: { id: l.driver.id, ref: l.driver.ref_id, name: nameOf(l.driver), phone: l.driver.phone_primary, avatar_url: l.driver.avatar_url, status: l.driver.status },
    type: l.type,
    type_label: leaveLabel(l.type),
    start_date: from,
    end_date: to,
    range_text: rangeText(from, to),
    days: daysBetween(from, to),
    status: l.status,
    reason: l.reason,
    from_driver: l.from_driver,
    decision_note: l.decision_note,
    decided_at: l.decided_at?.toISOString() ?? null,
    created_at: l.createdAt.toISOString(),
    ...extra,
  };
}

/** Requested or approved leave of the driver sharing a day with [from, to], other than `exceptId`. */
async function overlappingLeave(driverId: string, from: string, to: string, exceptId?: string) {
  return prisma.driverLeave.findFirst({
    where: {
      driverId,
      ...(exceptId ? { id: { not: exceptId } } : {}),
      status: { in: [DriverLeaveStatus.Requested, DriverLeaveStatus.Approved] },
      start_date: { lte: dateOf(to) },
      end_date: { gte: dateOf(from) },
    },
  });
}

function checkRange(from: string, to: string): string | null {
  if (to < from) return 'The last day is before the first day.';
  if (daysBetween(from, to) > MAX_LEAVE_DAYS) return 'Leave can be at most a year long; split it.';
  return null;
}

async function staffUserIds() {
  const staff = await prisma.user.findMany({ where: { role: { in: [Role.Admin, Role.Operator] }, isActive: true, deletedAt: null }, select: { id: true } });
  return staff.map((u) => u.id);
}

async function tellDriver(l: LeaveRow, title: string, message: string) {
  await createDriverNotification(l.driverId, title, message, 'driver_leave', 'DriverLeave', l.id).catch((err) =>
    logger.warn({ err, leaveId: l.id }, '[driverLeave] driver notification failed'));
}

async function load(id: string) {
  return prisma.driverLeave.findUnique({ where: { id }, include: { driver: { select: driverSelect } } });
}

// ─── Office ───────────────────────────────────────────────────────────────────

/** GET /driver-leave — leave list plus counts for the tabs. Upcoming = approved, not over yet. */
export const listLeave = async (req: Request, res: Response) => {
  try {
    const q = leaveListQuery.parse(req.query);
    const tz = await deploymentTimezone();
    const today = dateInZone(Date.now(), tz);
    const status = q.status ?? 'All';
    const search = q.search?.trim();
    const where: Prisma.DriverLeaveWhereInput = {
      ...(q.driver_id ? { driverId: q.driver_id } : {}),
      ...(search ? { driver: { OR: [{ first_name: { contains: search, mode: 'insensitive' } }, { last_name: { contains: search, mode: 'insensitive' } }, { ref_id: { contains: search, mode: 'insensitive' } }] } } : {}),
      ...(status === 'Upcoming' ? { status: DriverLeaveStatus.Approved, end_date: { gte: dateOf(today) } } : status !== 'All' ? { status } : {}),
    };
    const [rows, requested, onLeaveToday, upcoming] = await Promise.all([
      prisma.driverLeave.findMany({
        where,
        include: { driver: { select: driverSelect } },
        orderBy: status === 'Requested' || status === 'Upcoming' ? [{ start_date: 'asc' }] : [{ start_date: 'desc' }],
        take: 300,
      }),
      prisma.driverLeave.count({ where: { status: DriverLeaveStatus.Requested } }),
      prisma.driverLeave.count({ where: { status: DriverLeaveStatus.Approved, start_date: { lte: dateOf(today) }, end_date: { gte: dateOf(today) } } }),
      prisma.driverLeave.count({ where: { status: DriverLeaveStatus.Approved, end_date: { gte: dateOf(today) } } }),
    ]);
    // Trips that would lose their driver — only for leave still ahead or running.
    const items = await Promise.all(rows.map(async (l) => {
      const live = (l.status === 'Requested' || l.status === 'Approved') && dayOf(l.end_date) >= today;
      const trips = live ? await tripsDuringLeave(l.driverId, dayOf(l.start_date), dayOf(l.end_date), tz) : [];
      const from = dayOf(l.start_date), to = dayOf(l.end_date);
      return present(l, { trips, state: l.status === 'Approved' ? (to < today ? 'past' : from <= today ? 'now' : 'ahead') : null });
    }));
    res.json({ success: true, data: { items, counts: { requested, on_leave_today: onLeaveToday, upcoming }, today } });
  } catch (error) {
    logger.error({ err: error }, 'listLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not load leave');
  }
};

/**
 * GET /driver-leave/availability?from&to — every active driver × day: their trips (driver or
 * co-driver, cancelled left out) and leave (asked for or approved), plus a free count per day.
 */
export const getAvailability = async (req: Request, res: Response) => {
  try {
    const q = availabilityQuery.parse(req.query);
    if (q.to < q.from) return fail(res, 400, 'VALIDATION_ERROR', 'The last day is before the first day.');
    if (daysBetween(q.from, q.to) > MAX_GRID_DAYS) return fail(res, 400, 'VALIDATION_ERROR', `Show at most ${MAX_GRID_DAYS} days at a time.`);
    const tz = await deploymentTimezone();
    const days = eachDay(q.from, q.to);
    const search = q.search?.trim();

    const drivers = await prisma.driver.findMany({
      where: {
        deletedAt: null, isActive: true, status: { not: 'Inactive' },
        ...(search ? { OR: [{ first_name: { contains: search, mode: 'insensitive' } }, { last_name: { contains: search, mode: 'insensitive' } }, { ref_id: { contains: search, mode: 'insensitive' } }, { phone_primary: { contains: search } }] } : {}),
      },
      select: { ...driverSelect, assignedVehicle: { select: { plate_number: true } } },
      orderBy: [{ first_name: 'asc' }, { last_name: 'asc' }],
    });
    const ids = drivers.map((d) => d.id);
    const [trips, leaves] = await Promise.all([
      prisma.trip.findMany({
        where: {
          deletedAt: null,
          status: { not: TripStatus.Cancelled },
          OR: [{ driverId: { in: ids } }, { co_driver_id: { in: ids } }],
          // A trip starts at most a month before it ends; the exact day test is below.
          planned_start: { gte: new Date(dateOf(q.from).getTime() - 31 * 86_400_000), lt: new Date(dateOf(q.to).getTime() + 2 * 86_400_000) },
        },
        select: {
          id: true, ref_id: true, status: true, planned_start: true, planned_end: true, driverId: true, co_driver_id: true,
          stops: { select: { location_name: true, location: { select: { name: true } } }, orderBy: { stop_sequence: 'asc' } },
        },
        orderBy: { planned_start: 'asc' },
      }),
      prisma.driverLeave.findMany({
        where: { driverId: { in: ids }, status: { in: [DriverLeaveStatus.Requested, DriverLeaveStatus.Approved] }, start_date: { lte: dateOf(q.to) }, end_date: { gte: dateOf(q.from) } },
        select: { id: true, driverId: true, type: true, status: true, start_date: true, end_date: true, reason: true },
      }),
    ]);

    type Cell = { trips: { id: string; ref: string | null; status: string; start: string; route: string | null; co: boolean }[]; leave: { id: string; type: string; label: string; status: string; from: string; to: string } | null };
    const grid = new Map<string, Record<string, Cell>>(ids.map((id) => [id, Object.fromEntries(days.map((d) => [d, { trips: [], leave: null }]))]));
    for (const t of trips) {
      if (!t.planned_start) continue;
      const span = tripDaySpan(t.planned_start, t.planned_end, tz);
      if (!overlaps(span.from, span.to, q.from, q.to)) continue;
      const place = (s?: (typeof t.stops)[number]) => s?.location_name || s?.location?.name || null;
      const route = t.stops.length > 1 ? `${place(t.stops[0]) ?? '?'} → ${place(t.stops[t.stops.length - 1]) ?? '?'}` : place(t.stops[0]);
      for (const who of [t.driverId, t.co_driver_id]) {
        const row = who ? grid.get(who) : undefined;
        if (!row) continue;
        for (const d of eachDay(span.from > q.from ? span.from : q.from, span.to < q.to ? span.to : q.to)) {
          row[d].trips.push({ id: t.id, ref: t.ref_id, status: t.status, start: t.planned_start.toISOString(), route, co: who === t.co_driver_id && who !== t.driverId });
        }
      }
    }
    for (const l of leaves) {
      const row = grid.get(l.driverId);
      if (!row) continue;
      const from = dayOf(l.start_date), to = dayOf(l.end_date);
      for (const d of eachDay(from > q.from ? from : q.from, to < q.to ? to : q.to)) {
        // Approved leave wins over a request on the same day.
        if (!row[d].leave || l.status === 'Approved') row[d].leave = { id: l.id, type: l.type, label: leaveLabel(l.type), status: l.status, from, to };
      }
    }

    const summary = days.map((d) => {
      let free = 0, busy = 0, away = 0;
      for (const id of ids) {
        const c = grid.get(id)![d];
        if (c.leave?.status === 'Approved') away++;
        else if (c.trips.length) busy++;
        else free++;
      }
      return { day: d, free, busy, on_leave: away };
    });

    res.json({
      success: true,
      data: {
        from: q.from, to: q.to, today: dateInZone(Date.now(), tz), days: summary,
        drivers: drivers.map((d) => ({
          id: d.id, ref: d.ref_id, name: nameOf(d), phone: d.phone_primary, avatar_url: d.avatar_url, status: d.status,
          plate: d.assignedVehicle?.plate_number ?? null, cells: grid.get(d.id)!,
        })),
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'getAvailability error');
    fail(res, 500, 'SERVER_ERROR', 'Could not load availability');
  }
};

/** POST /driver-leave — the office enters leave; approved straight away unless `approve: false`. */
export const createLeave = async (req: Request, res: Response) => {
  try {
    const b = leaveBody.parse(req.body);
    const bad = checkRange(b.start_date, b.end_date);
    if (bad) return fail(res, 400, 'VALIDATION_ERROR', bad);
    const driver = await prisma.driver.findFirst({ where: { id: b.driver_id, deletedAt: null }, select: { id: true } });
    if (!driver) return fail(res, 404, 'NOT_FOUND', 'Driver not found');
    const clash = await overlappingLeave(b.driver_id, b.start_date, b.end_date);
    if (clash) return fail(res, 409, 'LEAVE_OVERLAP', `This driver already has leave ${rangeText(dayOf(clash.start_date), dayOf(clash.end_date))} (${clash.status === 'Requested' ? 'asked for' : 'approved'}). Change that one instead.`);
    const by = userId(req);
    const made = await prisma.driverLeave.create({
      data: {
        driverId: b.driver_id, type: b.type, start_date: dateOf(b.start_date), end_date: dateOf(b.end_date), reason: b.reason || null,
        status: b.approve ? DriverLeaveStatus.Approved : DriverLeaveStatus.Requested,
        ...(b.approve ? { decided_by: by, decided_at: new Date() } : {}),
        created_by: by, updated_by: by,
      },
      include: { driver: { select: driverSelect } },
    });
    await syncDriverLeave(made.id, by);
    if (b.approve) await tellDriver(made, 'Leave approved', `${leaveLabel(made.type)} ${rangeText(b.start_date, b.end_date)} is in your schedule.`);
    const trips = await tripsDuringLeave(made.driverId, b.start_date, b.end_date);
    res.status(201).json({ success: true, data: present(made, { trips }) });
  } catch (error) {
    if (error instanceof z.ZodError) return fail(res, 400, 'VALIDATION_ERROR', error.issues[0]?.message ?? 'Check the form');
    logger.error({ err: error }, 'createLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not save the leave');
  }
};

/** PATCH /driver-leave/:id — change type, days or reason while asked for or approved. */
export const updateLeave = async (req: Request, res: Response) => {
  try {
    const b = leaveUpdateBody.parse(req.body);
    const l = await load(req.params.id as string);
    if (!l) return fail(res, 404, 'NOT_FOUND', 'Leave not found');
    if (l.status !== 'Requested' && l.status !== 'Approved') return fail(res, 409, 'LEAVE_CLOSED', `This leave was ${l.status.toLowerCase()}; add a new one instead.`);
    const from = b.start_date ?? dayOf(l.start_date), to = b.end_date ?? dayOf(l.end_date);
    const bad = checkRange(from, to);
    if (bad) return fail(res, 400, 'VALIDATION_ERROR', bad);
    const clash = await overlappingLeave(l.driverId, from, to, l.id);
    if (clash) return fail(res, 409, 'LEAVE_OVERLAP', `This driver already has leave ${rangeText(dayOf(clash.start_date), dayOf(clash.end_date))}.`);
    const saved = await prisma.driverLeave.update({
      where: { id: l.id },
      data: {
        ...(b.type ? { type: b.type } : {}), start_date: dateOf(from), end_date: dateOf(to),
        ...(b.reason !== undefined ? { reason: b.reason || null } : {}), updated_by: userId(req),
      },
      include: { driver: { select: driverSelect } },
    });
    await syncDriverLeave(saved.id, userId(req));
    const moved = from !== dayOf(l.start_date) || to !== dayOf(l.end_date);
    if (moved && l.status === 'Approved') await tellDriver(saved, 'Leave changed', `Your ${leaveLabel(saved.type).toLowerCase()} is now ${rangeText(from, to)}.`);
    res.json({ success: true, data: present(saved, { trips: await tripsDuringLeave(saved.driverId, from, to) }) });
  } catch (error) {
    if (error instanceof z.ZodError) return fail(res, 400, 'VALIDATION_ERROR', error.issues[0]?.message ?? 'Check the form');
    logger.error({ err: error }, 'updateLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not save the leave');
  }
};

/** POST /driver-leave/:id/approve | /reject — decide on a request. */
export const decideLeave = (decision: 'Approved' | 'Rejected') => async (req: Request, res: Response) => {
  try {
    const b = decisionBody.parse(req.body ?? {});
    const l = await load(req.params.id as string);
    if (!l) return fail(res, 404, 'NOT_FOUND', 'Leave not found');
    if (l.status !== 'Requested') return fail(res, 409, 'LEAVE_DECIDED', `This leave is already ${l.status.toLowerCase()}.`);
    const saved = await prisma.driverLeave.update({
      where: { id: l.id },
      data: { status: decision, decision_note: b.note || null, decided_by: userId(req), decided_at: new Date(), updated_by: userId(req) },
      include: { driver: { select: driverSelect } },
    });
    await syncDriverLeave(saved.id, userId(req));
    const range = rangeText(dayOf(saved.start_date), dayOf(saved.end_date));
    await tellDriver(saved,
      decision === 'Approved' ? 'Leave approved' : 'Leave not approved',
      `${leaveLabel(saved.type)} ${range}${decision === 'Approved' ? ' is approved.' : ' was not approved.'}${b.note ? ` ${b.note}` : ''}`);
    res.json({ success: true, data: present(saved, { trips: decision === 'Approved' ? await tripsDuringLeave(saved.driverId, dayOf(saved.start_date), dayOf(saved.end_date)) : [] }) });
  } catch (error) {
    logger.error({ err: error }, 'decideLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not save the decision');
  }
};

/** POST /driver-leave/:id/cancel — take back asked-for or approved leave. */
export const cancelLeave = async (req: Request, res: Response) => {
  try {
    const b = decisionBody.parse(req.body ?? {});
    const l = await load(req.params.id as string);
    if (!l) return fail(res, 404, 'NOT_FOUND', 'Leave not found');
    if (l.status !== 'Requested' && l.status !== 'Approved') return fail(res, 409, 'LEAVE_CLOSED', `This leave is already ${l.status.toLowerCase()}.`);
    const saved = await prisma.driverLeave.update({
      where: { id: l.id },
      data: { status: DriverLeaveStatus.Cancelled, decision_note: b.note || l.decision_note, updated_by: userId(req) },
      include: { driver: { select: driverSelect } },
    });
    await syncDriverLeave(saved.id, userId(req));
    await tellDriver(saved, 'Leave cancelled', `${leaveLabel(saved.type)} ${rangeText(dayOf(saved.start_date), dayOf(saved.end_date))} was cancelled by the office.${b.note ? ` ${b.note}` : ''}`);
    res.json({ success: true, data: present(saved) });
  } catch (error) {
    logger.error({ err: error }, 'cancelLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not cancel the leave');
  }
};

export const leaveTripsQuery = z.object({ driver_id: z.string().uuid(), from: day, to: day, except: z.string().uuid().optional() });

/** GET /driver-leave/trips?driver_id&from&to — before saving: trips that would lose their driver, and any leave already there. */
export const previewLeave = async (req: Request, res: Response) => {
  try {
    const q = leaveTripsQuery.parse(req.query);
    if (q.to < q.from) return res.json({ success: true, data: { trips: [], overlap: null } });
    const [trips, overlap] = await Promise.all([tripsDuringLeave(q.driver_id, q.from, q.to), overlappingLeave(q.driver_id, q.from, q.to, q.except)]);
    res.json({
      success: true,
      data: { trips, overlap: overlap ? { id: overlap.id, status: overlap.status, range_text: rangeText(dayOf(overlap.start_date), dayOf(overlap.end_date)) } : null },
    });
  } catch (error) {
    logger.error({ err: error }, 'previewLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not check the days');
  }
};

// ─── Driver app ───────────────────────────────────────────────────────────────

const driverIdOf = (req: Request) => (req as any).user?.driver_id as string | undefined;

/** GET /mobile/leave — the driver's own leave, newest first. */
export const myLeave = async (req: Request, res: Response) => {
  try {
    const driverId = driverIdOf(req);
    if (!driverId) return fail(res, 403, 'FORBIDDEN', 'Drivers only');
    const tz = await deploymentTimezone();
    const rows = await prisma.driverLeave.findMany({ where: { driverId }, include: { driver: { select: driverSelect } }, orderBy: { start_date: 'desc' }, take: 100 });
    res.json({ success: true, data: { items: rows.map((l) => present(l)), today: dateInZone(Date.now(), tz) } });
  } catch (error) {
    logger.error({ err: error }, 'myLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not load your leave');
  }
};

/** POST /mobile/leave — the driver asks for leave; the office approves or rejects it. */
export const requestLeave = async (req: Request, res: Response) => {
  try {
    const driverId = driverIdOf(req);
    if (!driverId) return fail(res, 403, 'FORBIDDEN', 'Drivers only');
    const b = mobileLeaveBody.parse(req.body);
    const bad = checkRange(b.start_date, b.end_date);
    if (bad) return fail(res, 400, 'VALIDATION_ERROR', bad);
    const today = dateInZone(Date.now(), await deploymentTimezone());
    if (b.end_date < today) return fail(res, 400, 'VALIDATION_ERROR', 'Those days are already over.');
    const clash = await overlappingLeave(driverId, b.start_date, b.end_date);
    if (clash) return fail(res, 409, 'LEAVE_OVERLAP', `You already have leave ${rangeText(dayOf(clash.start_date), dayOf(clash.end_date))}.`);
    const made = await prisma.driverLeave.create({
      data: { driverId, type: b.type, start_date: dateOf(b.start_date), end_date: dateOf(b.end_date), reason: b.reason || null, from_driver: true },
      include: { driver: { select: driverSelect } },
    });
    const range = rangeText(b.start_date, b.end_date);
    const who = nameOf(made.driver);
    const ids = await staffUserIds();
    await Promise.all(ids.map((uid) => createNotification(uid, 'Leave request', `${who} asks for ${leaveLabel(made.type).toLowerCase()} ${range}.`, 'driver_leave', 'DriverLeave', made.id)));
    res.status(201).json({ success: true, data: present(made) });
  } catch (error) {
    if (error instanceof z.ZodError) return fail(res, 400, 'VALIDATION_ERROR', error.issues[0]?.message ?? 'Check the form');
    logger.error({ err: error }, 'requestLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not send the request');
  }
};

/** POST /mobile/leave/:id/cancel — the driver takes back a request (approved leave goes through the office). */
export const cancelMyLeave = async (req: Request, res: Response) => {
  try {
    const driverId = driverIdOf(req);
    const l = await load(req.params.id as string);
    if (!l || l.driverId !== driverId) return fail(res, 404, 'NOT_FOUND', 'Leave not found');
    if (l.status !== 'Requested') return fail(res, 409, 'LEAVE_DECIDED', l.status === 'Approved' ? 'This leave is approved: ask the office to change it.' : `This leave is already ${l.status.toLowerCase()}.`);
    const saved = await prisma.driverLeave.update({ where: { id: l.id }, data: { status: DriverLeaveStatus.Cancelled }, include: { driver: { select: driverSelect } } });
    res.json({ success: true, data: present(saved) });
  } catch (error) {
    logger.error({ err: error }, 'cancelMyLeave error');
    fail(res, 500, 'SERVER_ERROR', 'Could not take back the request');
  }
};
