import { Prisma, TripStatus } from '@prisma/client';
import { zonedWallTimeToUtcIso } from '@mercon/shared-types';

/**
 * The Trips list's dates (GET /trips): which instants a date filter covers, and the numbers for
 * the cards above the list. Days are the company's (Settings.timezone), not the server's: the
 * server runs in UTC, so "yesterday" held trips loading after midnight in Riyadh (22 Dec).
 */

export interface TripWindow { start?: Date; end?: Date }

const ymdIn = (at: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(at);
const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dayStart = (ymd: string, tz: string) => new Date(zonedWallTimeToUtcIso(ymd, '00:00', tz));
const dayEnd = (ymd: string, tz: string) => new Date(dayStart(addDays(ymd, 1), tz).getTime() - 1);

/** First and last day of a ready-made filter. Weeks start on Sunday. */
function presetDays(filter: unknown, today: string): [string, string] | null {
  switch (filter) {
    case 'Today': return [today, today];
    case 'Yesterday': return [addDays(today, -1), addDays(today, -1)];
    case '3Days':
    case 'ThreeDays': return [addDays(today, -1), addDays(today, 1)];
    case 'ThisWeek': {
      const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
      return [sunday, addDays(sunday, 6)];
    }
    case 'ThisMonth': {
      const [y, m] = today.split('-').map(Number);
      return [`${today.slice(0, 7)}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
    }
    default: return null;
  }
}

/** The window of `date_filter`, else of `start_date` / `end_date` (a plain day covers the whole day). */
export function tripWindow(q: { date_filter?: unknown; start_date?: unknown; end_date?: unknown }, tz: string, now = new Date()): TripWindow {
  const preset = presetDays(q.date_filter, ymdIn(now, tz));
  if (preset) return { start: dayStart(preset[0], tz), end: dayEnd(preset[1], tz) };
  const at = (v: unknown, whole: (ymd: string, tz: string) => Date) => {
    if (typeof v !== 'string' || !v) return undefined;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? whole(v, tz) : new Date(v);
    return isNaN(d.getTime()) ? undefined : d;
  };
  return { start: at(q.start_date, dayStart), end: at(q.end_date, dayEnd) };
}

/** A trip's day is its planned start; one without a plan counts on the day it was made. */
const dateWhere = (range: Prisma.DateTimeFilter): Prisma.TripWhereInput => ({
  OR: [{ planned_start: range }, { planned_start: null, createdAt: range }],
});

export function inWindowWhere({ start, end }: TripWindow): Prisma.TripWhereInput | null {
  if (!start && !end) return null;
  return dateWhere({ ...(start && { gte: start }), ...(end && { lte: end }) });
}

export const OPEN_TRIP_STATUSES: TripStatus[] = ['Draft', 'Scheduled', 'Loading', 'InTransit', 'Delayed'];

/** Unfinished trips from before the window: shown apart from the list, never mixed into it. */
export const earlierOpenWhere = (start: Date): Prisma.TripWhereInput => ({
  AND: [dateWhere({ lt: start }), { status: { in: OPEN_TRIP_STATUSES } }],
});

/** Marked Delayed, or still open after its planned end. */
export const overdueWhere = (now = new Date()): Prisma.TripWhereInput => ({
  OR: [{ status: 'Delayed' }, { status: { in: ['Scheduled', 'Loading', 'InTransit'] }, planned_end: { lt: now } }],
});

export interface TripListCounts { total: number; in_transit: number; completed: number; scheduled: number; delayed: number }
type Counter = { trip: Pick<Prisma.TripDelegate, 'groupBy' | 'count'> };

/** The cards above the list: every trip in the window, not just the page on screen. */
export async function tripListCounts(db: Counter, where: Prisma.TripWhereInput): Promise<TripListCounts> {
  const [groups, delayed] = await Promise.all([
    db.trip.groupBy({ by: ['status'], where, _count: { _all: true } }),
    db.trip.count({ where: { AND: [where, overdueWhere()] } }),
  ]);
  const n = (...st: TripStatus[]) => groups.filter((g) => st.includes(g.status)).reduce((sum, g) => sum + g._count._all, 0);
  return {
    total: groups.reduce((sum, g) => sum + g._count._all, 0),
    in_transit: n('InTransit'),
    completed: n('Completed', 'Invoiced'),
    scheduled: n('Draft', 'Scheduled'),
    delayed,
  };
}
