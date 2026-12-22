/**
 * The trip list by day (owner 22 Dec: "make it date wise .. 22 Dec all trips including extra, and
 * its status: delivered, late, scheduled"): which instants a date filter covers in the office's
 * timezone, and how many trips of each status every listed day has.
 */
import { Prisma, TripStatus } from '@prisma/client';
import { isoToWall, zonedWallTimeToUtcIso } from '@mercon/shared-types';
import { prisma } from '../db';

export async function deploymentTz(): Promise<string> {
  return (await prisma.settings.findFirst({ select: { timezone: true } }))?.timezone || 'Asia/Riyadh';
}

const DAY = 86_400_000;
/** "YYYY-MM-DD" of an instant in `tz`. */
export const dayIn = (d: Date, tz: string) => isoToWall(d.toISOString(), tz).date;
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const dayStart = (day: string, tz: string) => new Date(zonedWallTimeToUtcIso(day, '00:00', tz));
const dayEnd = (day: string, tz: string) => new Date(dayStart(shiftDay(day, 1), tz).getTime() - 1);

/** The window of GET /trips: a named filter, else start_date / end_date (a date alone is that whole day in `tz`). */
export function listWindow(
  q: { date_filter?: unknown; start_date?: unknown; end_date?: unknown }, tz: string, now: Date = new Date(),
): { start?: Date; end?: Date } {
  const today = dayIn(now, tz);
  const days = (from: string, to: string) => ({ start: dayStart(from, tz), end: dayEnd(to, tz) });
  switch (q.date_filter) {
    case 'Today': return days(today, today);
    case 'Yesterday': return days(shiftDay(today, -1), shiftDay(today, -1));
    case '3Days':
    case 'ThreeDays': return days(shiftDay(today, -1), shiftDay(today, 1));
    case 'ThisWeek': {
      const sunday = shiftDay(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
      return days(sunday, shiftDay(sunday, 6));
    }
    case 'ThisMonth': {
      const first = `${today.slice(0, 7)}-01`;
      const next = `${shiftDay(first, 31).slice(0, 7)}-01`;
      return days(first, shiftDay(next, -1));
    }
  }
  const at = (v: unknown, edge: (day: string, tz: string) => Date) => {
    if (typeof v !== 'string' || !v) return undefined;
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? edge(v, tz) : new Date(v);
  };
  return { start: at(q.start_date, dayStart), end: at(q.end_date, dayEnd) };
}

export type DayBucket = 'delivered' | 'late' | 'on_road' | 'scheduled' | 'cancelled';
const BUCKET: Record<TripStatus, DayBucket> = {
  Draft: 'scheduled', Scheduled: 'scheduled', Loading: 'on_road', InTransit: 'on_road', Delayed: 'late',
  Completed: 'delivered', Invoiced: 'delivered', Cancelled: 'cancelled',
};

export interface DayCount extends Record<DayBucket, number> {
  /** "YYYY-MM-DD" in the office's timezone. */
  day: string;
  total: number;
  /** Trips not billed monthly. */
  extra: number;
}

export interface DayRow { status: TripStatus; planned_start: Date | null; createdAt: Date; operation_type: string | null; quotation?: { operation_type: string | null } | null }

/** The day a trip is listed under: its planned start, else the day it was made. */
const dateOfTrip = (t: Pick<DayRow, 'planned_start' | 'createdAt'>) => t.planned_start ?? t.createdAt;

export function countDays(rows: DayRow[], tz: string): DayCount[] {
  const by = new Map<string, DayCount>();
  for (const t of rows) {
    const day = dayIn(dateOfTrip(t), tz);
    const d = by.get(day) ?? { day, total: 0, extra: 0, delivered: 0, late: 0, on_road: 0, scheduled: 0, cancelled: 0 };
    d.total += 1;
    d[BUCKET[t.status] ?? 'scheduled'] += 1;
    if (!/^\s*monthly/i.test(t.operation_type ?? t.quotation?.operation_type ?? '')) d.extra += 1;
    by.set(day, d);
  }
  return [...by.values()].sort((a, b) => b.day.localeCompare(a.day));
}

/**
 * For the list `where` (every filter but the status): each day on this page counted in full, and
 * the whole list by status — the cards used to count only the page (always "10 trips").
 */
export async function tripDaySummary(
  where: Prisma.TripWhereInput, windowWhere: Prisma.TripWhereInput[] | null, page: Pick<DayRow, 'planned_start' | 'createdAt'>[], tz: string,
): Promise<{ days: DayCount[]; by_status: Partial<Record<TripStatus, number>>; in_window: number }> {
  const and = (...more: Prisma.TripWhereInput[]): Prisma.TripWhereInput => ({ AND: [where, ...more] });
  const shown = new Set(page.map((t) => dayIn(dateOfTrip(t), tz)));
  const daysWhere = [...shown].map((day) => {
    const range = { gte: dayStart(day, tz), lte: dayEnd(day, tz) };
    return { OR: [{ planned_start: range }, { planned_start: null, createdAt: range }] };
  });
  const [groups, rows, in_window] = await Promise.all([
    prisma.trip.groupBy({ by: ['status'], where, _count: { _all: true } }),
    daysWhere.length
      ? prisma.trip.findMany({ where: and({ OR: daysWhere }), select: { status: true, planned_start: true, createdAt: true, operation_type: true, quotation: { select: { operation_type: true } } } })
      : [],
    windowWhere ? prisma.trip.count({ where: and(...windowWhere) }) : prisma.trip.count({ where }),
  ]);
  return { days: countDays(rows, tz), by_status: Object.fromEntries(groups.map((g) => [g.status, g._count._all])), in_window };
}
