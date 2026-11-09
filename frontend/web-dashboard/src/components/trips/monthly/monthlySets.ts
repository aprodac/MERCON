import {
  dayInZone, formatFleetStatusMessage, monthlySetDay, shiftDay, type StatusTrip,
} from '@mercon/shared-types';
import type { MonthlyBoardCompany, MonthlyBoardTrip } from '@/services/tripService';

/** A monthly-billed trip (the board's billing_type carries "Monthly"). */
export const isMonthlyTrip = (t: Pick<MonthlyBoardTrip, 'billing_type'>): boolean =>
  /^\s*monthly\s*$/i.test(t.billing_type ?? '');

/** A trip with no planned start sits on the board by its (inferred) calendar day. */
export function setDayOf(t: MonthlyBoardTrip, tz: string): string {
  return t.planned_start ? monthlySetDay(t.planned_start, tz) : t.date;
}


/** Monthly, non-cancelled trips of one customer in one day's set, by loading time. */
export function tripsInSet(
  companies: MonthlyBoardCompany[], customerId: string, day: string, tz: string,
): MonthlyBoardTrip[] {
  const out: MonthlyBoardTrip[] = [];
  const seen = new Set<string>();
  for (const c of companies) {
    if (c.customer.id !== customerId) continue;
    for (const d of c.days) {
      for (const t of d.trips) {
        if (seen.has(t.id) || t.status === 'Cancelled' || !isMonthlyTrip(t)) continue;
        if (setDayOf(t, tz) !== day) continue;
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out.sort((a, b) => (a.planned_start ? Date.parse(a.planned_start) : 0) - (b.planned_start ? Date.parse(b.planned_start) : 0) || a.id.localeCompare(b.id));
}

const DONE = new Set(['Completed', 'Invoiced']);
const RUNNING = new Set(['Loading', 'InTransit', 'Delayed']);

export interface SetCounts { total: number; done: number; running: number; scheduled: number }

export function setCounts(trips: MonthlyBoardTrip[]): SetCounts {
  const c: SetCounts = { total: trips.length, done: 0, running: 0, scheduled: 0 };
  for (const t of trips) {
    if (DONE.has(t.status)) c.done += 1;
    else if (RUNNING.has(t.status)) c.running += 1;
    else c.scheduled += 1;
  }
  return c;
}

const RETURN_STATES = new Set(['RETURN_LOADING', 'IN_TRANSIT_RETURN', 'ARRIVED_AT_FINAL_DELIVERY']);

export type SetChipTone = 'neutral' | 'blue' | 'amber' | 'green' | 'red';

/** The status chip for a row, from trip status + driver workflow state. */
export function setStatusChip(t: MonthlyBoardTrip, tz: string): { label: string; tone: SetChipTone } {
  const done = (t.actual_end && fmtClock(t.actual_end, tz)) || '';
  if (DONE.has(t.status)) return { label: done ? `Done · ${done}` : 'Done', tone: 'green' };
  if (t.status === 'Delayed') return { label: 'Delayed', tone: 'red' };
  if (t.status === 'Loading') return { label: 'Loading', tone: 'amber' };
  if (t.status === 'InTransit') {
    return RETURN_STATES.has(t.driver_workflow_state ?? '')
      ? { label: 'Leg 2 · returning', tone: 'blue' }
      : { label: 'On the road', tone: 'blue' };
  }
  return { label: 'Scheduled', tone: 'neutral' };
}

export function fmtClock(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/** Loading time of a row and whether it is past midnight (the "+1 day" tag). */
export function loadingTime(t: MonthlyBoardTrip, day: string, tz: string): { time: string; nextDay: boolean } | null {
  if (!t.planned_start) return null;
  return { time: fmtClock(t.planned_start, tz), nextDay: dayInZone(t.planned_start, tz) !== day };
}

/** First → last loading time of the set. */
export function loadingSpan(trips: MonthlyBoardTrip[], day: string, tz: string) {
  const timed = trips.filter((t) => t.planned_start);
  if (!timed.length) return null;
  return { first: loadingTime(timed[0], day, tz)!, last: loadingTime(timed[timed.length - 1], day, tz)! };
}

/** Previous day's set when it still has trips that are not done. */
export function previousSetBanner(
  companies: MonthlyBoardCompany[], customerId: string, day: string, tz: string,
) {
  const prevDay = shiftDay(day, -1);
  const trips = tripsInSet(companies, customerId, prevDay, tz);
  const counts = setCounts(trips);
  if (!trips.length || counts.done === counts.total) return null;
  return { day: prevDay, counts, unfinished: trips.filter((t) => !DONE.has(t.status)) };
}

const placeCode = (s: string | null) => {
  if (!s) return null;
  const str = s.replace(/🔁\s*/g, '').trim();
  const [code, name] = str.includes(' — ') ? str.split(' — ') : [null, str];
  return (code || name || '').split(',')[0].trim() || null;
};

/** The shared dispatch/status message for exactly these trips. */
export function setWhatsAppMessage(trips: MonthlyBoardTrip[], customerName: string, tz: string): string {
  const entries: StatusTrip[] = trips.map((t) => ({
    from: placeCode(t.origin),
    to: placeCode(t.destination),
    local: !!t.origin && t.origin === t.destination,
    vehicleClass: t.vehicle_type,
    lineType: t.rate_category && /round/i.test(t.rate_category) ? 'Round trip' : t.rate_category && /single/i.test(t.rate_category) ? 'Single trip' : t.rate_category,
    driverName: t.driver?.name ?? null,
    driverPhone: t.driver?.phone_primary ?? null,
    plate: t.vehicle?.plate_number ?? null,
    status: t.status,
    startsAt: t.planned_start ? fmtClock(t.planned_start, tz) : null,
    deliveredAt: t.actual_end ? fmtClock(t.actual_end, tz) : null,
  }));
  const allNotStarted = trips.every((t) => t.status === 'Draft' || t.status === 'Scheduled');
  return formatFleetStatusMessage(entries, { tag: customerName, billing: allNotStarted ? 'MONTHLY' : null });
}

/** Customer with the most monthly trips (default picker value). */
export function busiestMonthlyCustomer(companies: MonthlyBoardCompany[]): string | null {
  let best: { id: string; n: number } | null = null;
  for (const c of companies) {
    const n = c.days.reduce((s, d) => s + d.trips.filter(isMonthlyTrip).length, 0);
    if (n > 0 && (!best || n > best.n)) best = { id: c.customer.id, n };
  }
  return best?.id ?? null;
}
