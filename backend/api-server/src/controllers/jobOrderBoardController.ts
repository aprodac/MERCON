/**
 * GET /job-orders/board?from=YYYY-MM-DD&to=YYYY-MM-DD (Multi-service round 2, phase 4; module
 * job-orders, Admin + Operator) — the planning board: who and what is where, by day. Rows grouped
 * Trucks · Drivers · Workers · Machines · Crews to name; each row its bookings (trips and job order
 * work) per day, so a free truck or worker for tomorrow shows as an empty day. Clashes in red:
 *   workers  — on two work entries the same day (the crew rule, crew.ts)
 *   trucks / drivers / machines — two bookings whose times overlap (a truck can do two trips a day)
 * Trips come in only while the Trips module is on. Defaults to today + 6 days; at most 14 days.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { iqamaStatus, type BoardBlock, type BoardGroup, type BoardRow, type PlanningBoard } from '@mercon/shared-types';
import { prisma } from '../db';
import { deploymentTimezone } from '../services/sameDayTrips';
import { workDays } from '../services/jobOrders/crew';
import { getEnabledModules } from './settingsController';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const boardQuery = z.object({ from: ymd.optional(), to: ymd.optional() });

const DAY = 86_400_000;
const HOUR = 3_600_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

const FINISHED = new Set(['Done', 'Completed', 'Invoiced']);

interface Span { start: number; end: number }
/** A booking's time window: actual times once known, else planned; no end → a few hours. */
function spanOf(t: { planned_start: Date | null; planned_end: Date | null; actual_start: Date | null; actual_end: Date | null }, fallbackHours: number): Span | null {
  const s = t.actual_start ?? t.planned_start;
  if (!s) return null;
  const e = t.actual_end ?? t.planned_end ?? new Date(s.getTime() + fallbackHours * HOUR);
  return { start: s.getTime(), end: Math.max(e.getTime(), s.getTime() + 15 * 60_000) };
}

/** Marks clashes on one row: by shared day (workers) or by overlapping time (trucks, drivers, machines). */
function markClashes(blocks: (BoardBlock & { span: Span | null })[], byDay: boolean) {
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i]; const b = blocks[j];
      // Two bookings both already finished are history, not something to fix.
      if (FINISHED.has(a.status) && FINISHED.has(b.status)) continue;
      const shared = a.days.filter((d) => b.days.includes(d));
      if (!shared.length) continue;
      const clash = byDay || (!!a.span && !!b.span && a.span.start < b.span.end && b.span.start < a.span.end);
      if (!clash) continue;
      for (const x of [a, b]) for (const d of shared) if (!x.clash_days.includes(d)) x.clash_days.push(d);
    }
  }
}

export const getBoard = async (req: Request, res: Response) => {
  try {
    const tz = await deploymentTimezone();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const q = req.query as z.infer<typeof boardQuery>;
    const from = q.from ?? today;
    const to = q.to ?? addDays(from, 6);
    if (to < from) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: '"to" is before "from".' } });
    if (Date.parse(to) - Date.parse(from) > 13 * DAY) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Show 14 days at most.' } });
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const lo = new Date(Date.parse(`${from}T00:00:00Z`) - 63 * DAY);
    const hi = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY);
    const tripsOn = (await getEnabledModules()).has('trips');

    const [works, trips, vehicles, drivers, workers] = await Promise.all([
      prisma.jobOrderWork.findMany({
        where: {
          status: { not: 'Cancelled' },
          line: { service: { in: ['Equipment', 'Manpower'] }, order: { deletedAt: null, status: { notIn: ['Cancelled', 'Draft'] } } },
          OR: [{ status: 'InProgress' }, { actual_start: { gte: lo, lt: hi } }, { actual_start: null, planned_start: { gte: lo, lt: hi } }],
        },
        select: {
          id: true, work_no: true, status: true, headcount: true, resource_label: true, planned_start: true, planned_end: true, actual_start: true, actual_end: true,
          line: { select: { service: true, resource_type: true, provider: { select: { name: true } }, order: { select: { id: true, ref_id: true, customer: { select: { name: true } } } } } },
          members: { select: { worker: { select: { id: true } } } },
        },
      }),
      tripsOn ? prisma.trip.findMany({
        where: {
          deletedAt: null, status: { notIn: ['Cancelled', 'Draft'] },
          OR: [{ status: { in: ['Loading', 'InTransit', 'Delayed'] } }, { actual_start: { gte: lo, lt: hi } }, { actual_start: null, planned_start: { gte: lo, lt: hi } }],
        },
        select: {
          id: true, ref_id: true, status: true, vehicleId: true, driverId: true, co_driver_id: true, is_third_party: true,
          planned_start: true, planned_end: true, actual_start: true, actual_end: true,
          customer: { select: { name: true } }, jobOrderLine: { select: { order: { select: { id: true, ref_id: true } } } },
          stops: { select: { stop_type: true, location: { select: { name: true } } }, orderBy: { stop_sequence: 'asc' } },
        },
      }) : Promise.resolve([]),
      tripsOn ? prisma.vehicle.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, plate_number: true, asset_type: true, status: true }, orderBy: { plate_number: 'asc' } }) : Promise.resolve([]),
      tripsOn ? prisma.driver.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, first_name: true, last_name: true }, orderBy: { first_name: 'asc' } }) : Promise.resolve([]),
      prisma.worker.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true, trade: true, iqama_expiry: true, provider: { select: { name: true } } }, orderBy: { name: 'asc' } }),
    ]);

    const inRange = (all: string[]) => all.filter((d) => d >= from && d <= to);
    type B = BoardBlock & { span: Span | null };
    const workBlock = (w: (typeof works)[number]): B => {
      const what = w.line.resource_type || w.line.service;
      return {
        id: w.id, kind: 'work', ref: `${w.line.order.ref_id ?? 'Order'} · ${what} ${w.work_no}`, title: [w.line.order.customer?.name, w.resource_label].filter(Boolean).join(' · ') || what,
        status: w.status, start: (w.actual_start ?? w.planned_start)?.toISOString() ?? null, end: (w.actual_end ?? w.planned_end)?.toISOString() ?? null,
        days: inRange(workDays(w, tz)), order_id: w.line.order.id, trip_id: null, clash_days: [], span: spanOf(w, 10),
      };
    };
    const tripBlock = (t: (typeof trips)[number]): B => {
      const pick = t.stops.find((s) => s.stop_type === 'Pickup')?.location?.name;
      const drop = [...t.stops].reverse().find((s) => s.stop_type === 'Dropoff')?.location?.name;
      return {
        id: t.id, kind: 'trip', ref: t.ref_id ?? 'Trip', title: [t.customer?.name, pick && drop ? `${pick} › ${drop}` : null].filter(Boolean).join(' · '),
        status: t.status, start: (t.actual_start ?? t.planned_start)?.toISOString() ?? null, end: (t.actual_end ?? t.planned_end)?.toISOString() ?? null,
        days: inRange(workDays(t, tz)), order_id: t.jobOrderLine?.order.id ?? null, trip_id: t.id, clash_days: [], span: spanOf(t, 4),
      };
    };
    const liveWorks = works.map((w) => ({ w, b: workBlock(w) })).filter((x) => x.b.days.length || x.w.status === 'InProgress');
    const liveTrips = trips.map((t) => ({ t, b: tripBlock(t) })).filter((x) => x.b.days.length);

    const finish = (id: string, label: string, sub: string | null, partner: string | null, blocks: B[], byDay: boolean, extra: Partial<BoardRow> = {}): BoardRow => {
      const copy = blocks.map((b) => ({ ...b, clash_days: [] as string[] }));
      markClashes(copy, byDay);
      const busy = new Set(copy.flatMap((b) => b.days));
      return { id, label, sub, partner, blocks: copy.map(({ span, ...b }) => b), free_days: days.filter((d) => !busy.has(d)), ...extra };
    };

    const trucks = vehicles.map((v) => finish(v.id, v.plate_number, v.asset_type, null, liveTrips.filter((x) => x.t.vehicleId === v.id).map((x) => x.b), false));
    const driverRows = drivers.map((d) => finish(d.id, `${d.first_name} ${d.last_name}`.trim(), null, null,
      liveTrips.filter((x) => x.t.driverId === d.id || x.t.co_driver_id === d.id).map((x) => x.b), false));
    const workerRows = workers.map((w) => finish(w.id, w.name, w.trade, w.provider?.name ?? null,
      liveWorks.filter((x) => x.w.members.some((m) => m.worker.id === w.id)).map((x) => x.b), true, { iqama_status: iqamaStatus(w.iqama_expiry) }));
    // Machines: equipment work by its plate / fleet no. (unlabelled machines each get their own row).
    const machineMap = new Map<string, { label: string; partner: string | null; blocks: B[] }>();
    for (const x of liveWorks.filter((y) => y.w.line.service === 'Equipment')) {
      const key = x.w.resource_label?.trim().toUpperCase() || `work:${x.w.id}`;
      const m = machineMap.get(key) ?? { label: x.w.resource_label?.trim() || `${x.w.line.resource_type ?? 'Machine'} (no plate yet)`, partner: x.w.line.provider?.name ?? null, blocks: [] };
      m.blocks.push(x.b);
      machineMap.set(key, m);
    }
    const machines = [...machineMap.entries()].map(([k, m]) => finish(k, m.label, m.partner ? 'Partner' : 'Our own', m.partner, m.blocks, false)).sort((a, b) => a.label.localeCompare(b.label));
    // Crews with people still to name.
    const crews = liveWorks.filter((x) => x.w.line.service === 'Manpower' && x.w.members.length < x.w.headcount && x.w.status !== 'Done')
      .map((x) => finish(x.w.id, `${x.w.line.resource_type ?? 'Crew'} ${x.w.work_no}`, `${x.w.headcount - x.w.members.length} of ${x.w.headcount} to name`, x.w.line.provider?.name ?? null, [x.b], false));

    const groups: BoardGroup[] = [
      ...(tripsOn ? [{ key: 'trucks' as const, title: 'Trucks', rows: trucks }, { key: 'drivers' as const, title: 'Drivers', rows: driverRows }] : []),
      { key: 'machines', title: 'Machines', rows: machines },
      { key: 'workers', title: 'Workers', rows: workerRows },
      { key: 'crews', title: 'Crews to name', rows: crews },
    ];
    const clashes = groups.reduce((a, g) => a + g.rows.reduce((b, r) => b + new Set(r.blocks.flatMap((x) => x.clash_days)).size, 0), 0);
    const freeOn = (rows: BoardRow[], d: string) => rows.filter((r) => r.free_days.includes(d)).length;
    const first = days.includes(addDays(today, 1)) ? addDays(today, 1) : days[0];
    const body: Omit<PlanningBoard, 'summary'> = { from, to, today, tz, days, trips_on: tripsOn, groups };
    res.json({
      success: true, ...body,
      summary: {
        /** Row-days with a clash. */
        clashes,
        /** Free on the first planning day (tomorrow when it is in range). */
        free_on: first,
        free_trucks: freeOn(trucks, first), free_drivers: freeOn(driverRows, first), free_workers: freeOn(workerRows, first),
        crews_to_name: crews.length,
      },
    });
  } catch (err) {
    console.error('planning board', err);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load the planning board.' } });
  }
};
export const markClashesForTest = markClashes;
