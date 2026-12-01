/**
 * Crew on job order work entries (Multi-service phase 2): which workers from the register are
 * named on a machine's or crew's work, and whether a worker is booked on two work entries on the
 * same day. A booking covers every calendar day (deployment time zone) from its start to its end:
 * actual times once known, else the planned ones; a work with no start yet books no day.
 */
import { prisma } from '../../db';
import { iqamaStatus } from '@mercon/shared-types';

/** At most this many days are counted for one work entry (a long hire still clashes on its first two months). */
const MAX_DAYS = 62;
const DAY = 86_400_000;

export interface WorkTimes {
  planned_start: Date | null;
  planned_end: Date | null;
  actual_start: Date | null;
  actual_end: Date | null;
}

const dayKey = (d: Date, tz: string) => d.toLocaleDateString('en-CA', { timeZone: tz });

/** Calendar days (YYYY-MM-DD in `tz`) a work entry takes up. */
export function workDays(w: WorkTimes, tz: string): string[] {
  const start = w.actual_start ?? w.planned_start;
  if (!start) return [];
  // Running work without a finish is taken to run to its planned end (or just its start day).
  const rawEnd = w.actual_end ?? w.planned_end ?? start;
  const span = Math.max(0, rawEnd.getTime() - start.getTime());
  const days: string[] = [];
  // A booking of whole days (a 3-day hire planned 09:00 → 09:00) covers that many calendar days
  // from its start day; anything else runs to the day its end falls on (the end itself is exclusive).
  const wholeDays = span >= DAY && Math.abs(span / DAY - Math.round(span / DAY)) < 1 / 1440;
  if (wholeDays) {
    for (let i = 0; i < Math.min(Math.round(span / DAY), MAX_DAYS); i++) days.push(dayKey(new Date(start.getTime() + i * DAY), tz));
    return [...new Set(days)];
  }
  const last = dayKey(new Date(start.getTime() + Math.max(0, span - 1)), tz);
  for (let t = start.getTime(), i = 0; i < MAX_DAYS; t += DAY, i++) {
    const k = dayKey(new Date(t), tz);
    if (!days.includes(k)) days.push(k);
    if (k >= last) break;
  }
  if (!days.includes(last) && days.length < MAX_DAYS) days.push(last);
  return days;
}

/** Another work entry the same worker is on, on at least one of the same days. */
export interface CrewClash {
  work_id: string;
  work_no: number;
  order_id: string;
  order_ref: string | null;
  /** "Crane 50 TON" / "Labourer" / the service. */
  what: string;
  /** The shared days, first few (YYYY-MM-DD). */
  days: string[];
}

export interface Booking extends CrewClash {
  daySet: Set<string>;
}

/**
 * Every live booking of these workers: work entries that aren't cancelled, on orders that aren't
 * cancelled or deleted. Keyed by worker id.
 */
export async function bookingsOf(workerIds: string[], tz: string): Promise<Map<string, Booking[]>> {
  const out = new Map<string, Booking[]>();
  if (!workerIds.length) return out;
  const rows = await prisma.jobOrderWorkMember.findMany({
    where: {
      workerId: { in: [...new Set(workerIds)] },
      work: { status: { not: 'Cancelled' }, line: { order: { deletedAt: null, status: { not: 'Cancelled' } } } },
    },
    select: {
      workerId: true,
      work: {
        select: {
          id: true, work_no: true, planned_start: true, planned_end: true, actual_start: true, actual_end: true,
          line: { select: { service: true, resource_type: true, order: { select: { id: true, ref_id: true } } } },
        },
      },
    },
  });
  for (const r of rows) {
    const days = workDays(r.work, tz);
    if (!days.length) continue;
    const list = out.get(r.workerId) ?? [];
    list.push({
      work_id: r.work.id,
      work_no: r.work.work_no,
      order_id: r.work.line.order.id,
      order_ref: r.work.line.order.ref_id,
      what: r.work.line.resource_type || r.work.line.service,
      days: [],
      daySet: new Set(days),
    });
    out.set(r.workerId, list);
  }
  return out;
}

/** The bookings of one worker that share a day with `days`, leaving out the work itself. */
export function clashesFor(bookings: Booking[] | undefined, workId: string, days: string[]): CrewClash[] {
  if (!bookings?.length || !days.length) return [];
  const out: CrewClash[] = [];
  for (const b of bookings) {
    if (b.work_id === workId) continue;
    const shared = days.filter((d) => b.daySet.has(d));
    if (shared.length) out.push({ work_id: b.work_id, work_no: b.work_no, order_id: b.order_id, order_ref: b.order_ref, what: b.what, days: shared.slice(0, 5) });
  }
  return out;
}

/** What a crew member looks like on the order page and in the picker. */
export const workerBriefSelect = {
  id: true, ref_id: true, name: true, trade: true, phone: true, iqama_expiry: true, isActive: true, deletedAt: true, providerId: true,
  provider: { select: { id: true, name: true } },
} as const;

export interface WorkerBriefRow {
  id: string; ref_id: string | null; name: string; trade: string | null; phone: string | null;
  iqama_expiry: Date | null; isActive: boolean; deletedAt: Date | null; providerId: string | null;
  provider: { id: string; name: string } | null;
}

export function workerBrief(w: WorkerBriefRow, now = new Date()) {
  return {
    id: w.id,
    ref_id: w.ref_id,
    name: w.name,
    trade: w.trade,
    phone: w.phone,
    provider: w.provider,
    iqama_status: iqamaStatus(w.iqama_expiry, now),
    /** Taken off the register or set inactive since: stays on old crews, can't be added to new ones. */
    unavailable: !!w.deletedAt || !w.isActive,
  };
}
