/**
 * GET /job-orders/work?from=YYYY-MM-DD&to=YYYY-MM-DD (Multi-service round 2; module job-orders,
 * Admin + Operator) — every machine and crew on confirmed orders that takes up a day in the range
 * (deployment time zone), plus anything on site now whatever its dates. For the operator Home's
 * "Working today" and the planning board. Each entry says who is on it, whether a crew member is
 * booked elsewhere on the same day, and how many timesheet days wait for the client's signature.
 * Defaults to today and tomorrow; at most 31 days.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { iqamaStatus, type WorkBoard, type WorkBoardItem } from '@mercon/shared-types';
import { prisma } from '../db';
import { deploymentTimezone } from '../services/sameDayTrips';
import { bookingsOf, clashesFor, workDays } from '../services/jobOrders/crew';
import { ymdOf } from '../services/jobOrders/timesheet';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const workBoardQuery = z.object({ from: ymd.optional(), to: ymd.optional() });

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const getWorkBoard = async (req: Request, res: Response) => {
  try {
    const tz = await deploymentTimezone();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const q = req.query as z.infer<typeof workBoardQuery>;
    const from = q.from ?? today;
    const to = q.to ?? addDays(from, 1);
    if (to < from) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: '"to" is before "from".' } });
    if (Date.parse(to) - Date.parse(from) > 30 * DAY) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Ask for 31 days at most.' } });

    // A wide first cut by start time (a booking runs at most 62 days), then the exact days in the zone.
    const lo = new Date(Date.parse(`${from}T00:00:00Z`) - 63 * DAY);
    const hi = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY);
    const rows = await prisma.jobOrderWork.findMany({
      where: {
        status: { not: 'Cancelled' },
        line: { service: { in: ['Equipment', 'Manpower'] }, order: { deletedAt: null, status: { notIn: ['Cancelled', 'Draft'] } } },
        OR: [
          { status: 'InProgress' },
          { actual_start: { gte: lo, lt: hi } },
          { actual_start: null, planned_start: { gte: lo, lt: hi } },
        ],
      },
      orderBy: [{ planned_start: 'asc' }, { work_no: 'asc' }],
      select: {
        id: true, work_no: true, status: true, headcount: true, resource_label: true, operator_name: true,
        planned_start: true, planned_end: true, actual_start: true, actual_end: true,
        line: {
          select: {
            service: true, resource_type: true, fulfilment: true, site_name: true, rate_unit: true,
            provider: { select: { name: true } },
            order: { select: { id: true, ref_id: true, customer: { select: { name: true } } } },
          },
        },
        members: {
          orderBy: [{ is_lead: 'desc' }, { createdAt: 'asc' }],
          select: { is_lead: true, worker: { select: { id: true, name: true, iqama_expiry: true } } },
        },
        timesheets: { select: { day: true } },
        signoffs: { select: { day: true } },
      },
    });

    const now = Date.now();
    const kept = rows
      .map((w) => ({ w, all: workDays(w, tz) }))
      .filter(({ w, all }) => w.status === 'InProgress' || all.some((d) => d >= from && d <= to));
    const bookings = await bookingsOf(kept.flatMap(({ w }) => w.members.map((m) => m.worker.id)), tz);

    const data: WorkBoardItem[] = kept.map(({ w, all }) => {
      const signed = new Set(w.signoffs.map((s) => ymdOf(s.day)));
      const filled = new Set(w.timesheets.map((t) => ymdOf(t.day)));
      return {
        id: w.id,
        work_no: w.work_no,
        status: w.status,
        late: w.status === 'Planned' && !!w.planned_start && w.planned_start.getTime() < now - 30 * 60_000,
        service: w.line.service as WorkBoardItem['service'],
        what: w.line.resource_type || w.line.service,
        fulfilment: w.line.fulfilment as WorkBoardItem['fulfilment'],
        partner: w.line.provider?.name ?? null,
        site_name: w.line.site_name,
        rate_unit: w.line.rate_unit,
        resource_label: w.resource_label,
        operator_name: w.operator_name,
        headcount: w.headcount,
        planned_start: iso(w.planned_start),
        planned_end: iso(w.planned_end),
        actual_start: iso(w.actual_start),
        actual_end: iso(w.actual_end),
        days: all.filter((d) => d >= from && d <= to),
        order: { id: w.line.order.id, ref_id: w.line.order.ref_id, customer: w.line.order.customer?.name ?? null },
        crew: w.members.map((m) => ({
          id: m.worker.id,
          name: m.worker.name,
          is_lead: m.is_lead,
          iqama_status: iqamaStatus(m.worker.iqama_expiry),
          clash: clashesFor(bookings.get(m.worker.id), w.id, all).length > 0,
        })),
        days_to_sign: [...filled].filter((d) => !signed.has(d)).length,
      };
    });

    const body: WorkBoard = { from, to, today, data };
    res.json({ success: true, ...body });
  } catch (err) {
    console.error('work board', err);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load the work.' } });
  }
};
