/**
 * Billing a month of trips: which of a customer's completed trips are in a month, and which are
 * monthly-contract or extra work. A trip belongs to the month it loaded in, the date printed on
 * the invoice and on the Excel sheet.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { normalizeBillingTypeToken } from '@mercon/shared-types';
import type { BillGroup } from '@/services/financeService';
import { formatDate } from './format';
import { tripAmount, tripBillable, tripOperationType } from './tripBilling';

export type BillKind = 'all' | 'Monthly' | 'Extra';
export const ALL_MONTHS = 'all';
export const BILL_KINDS: { value: BillKind; label: string }[] = [
  { value: 'all', label: 'Both' },
  { value: 'Monthly', label: 'Monthly' },
  { value: 'Extra', label: 'Extra' },
];

const riyadhDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' });
export const tripMonth = (t: any): string | null => {
  const start = t.actual_start ?? t.planned_start;
  return start ? riyadhDay.format(new Date(start)).slice(0, 7) : null;
};
/** The day a trip loaded, YYYY-MM-DD. */
export const tripDay = (t: any): string | null => {
  const start = t.actual_start ?? t.planned_start;
  return start ? riyadhDay.format(new Date(start)) : null;
};

/** The days an invoice's trips cover. */
export interface TripPeriod { trips_from?: string | null; trips_to?: string | null; trip_count?: number }

/** "December 2026", "October – December 2026", "November 2026 – January 2027"; null without trip dates. */
export function periodMonths(p: TripPeriod): string | null {
  if (!p.trips_from || !p.trips_to) return null;
  const [from, to] = [p.trips_from.slice(0, 7), p.trips_to.slice(0, 7)];
  if (from === to) return monthLabel(to);
  const first = monthLabel(from);
  return `${from.slice(0, 4) === to.slice(0, 4) ? first.replace(/ \d{4}$/, '') : first} – ${monthLabel(to)}`;
}

/** "3 Dec – 28 Dec 2026", or one day; null without trip dates. */
export function periodDays(p: TripPeriod): string | null {
  if (!p.trips_from || !p.trips_to) return null;
  if (p.trips_from === p.trips_to) return formatDate(p.trips_to);
  const first = formatDate(p.trips_from);
  return `${p.trips_from.slice(0, 4) === p.trips_to.slice(0, 4) ? first.replace(/ \d{4}$/, '') : first} – ${formatDate(p.trips_to)}`;
}

export const tripsText = (n: number) => `${n} trip${n === 1 ? '' : 's'}`;

/** The days covered by trips already loaded. */
export function periodOf(trips: any[]): TripPeriod {
  const days = trips.map(tripDay).filter((d): d is string => Boolean(d)).sort();
  return { trips_from: days[0] ?? null, trips_to: days[days.length - 1] ?? null, trip_count: trips.length };
}

export const tripKind = (t: any): 'Monthly' | 'Extra' => normalizeBillingTypeToken(tripOperationType(t));

export const monthLabel = (m: string) => (m === ALL_MONTHS ? 'All months' : new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));

/** The same groups the server sends for the ready-to-bill list, from trips already loaded. */
export function groupTrips(trips: any[]): BillGroup[] {
  const groups = new Map<string, BillGroup>();
  for (const t of trips) {
    const month = tripMonth(t);
    const kind = tripKind(t);
    const key = `${month}|${kind}`;
    const g = groups.get(key) ?? { month, kind, trip_ids: [], amount: 0, missing_amount: 0 };
    if (tripAmount(t) > 0) {
      g.trip_ids.push(t.id);
      g.amount += tripBillable(t);
    } else g.missing_amount += 1;
    groups.set(key, g);
  }
  return [...groups.values()];
}

const groupsIn = (groups: BillGroup[], month: string, kind: BillKind) => groups.filter((g) => (month === ALL_MONTHS || g.month === month) && (kind === 'all' || g.kind === kind));

export function pickGroups(groups: BillGroup[], month: string, kind: BillKind): { trip_ids: string[]; amount: number; missing: number } {
  const hit = groupsIn(groups, month, kind);
  return { trip_ids: hit.flatMap((g) => g.trip_ids), amount: hit.reduce((s, g) => s + g.amount, 0), missing: hit.reduce((s, g) => s + g.missing_amount, 0) };
}

/**
 * The ticked trips of one customer, and what they bill. A group ticked whole uses the server's amount;
 * a partly ticked one adds up its trips, so `amount` is null until those trips are loaded.
 */
export function pickTrips(groups: BillGroup[], month: string, kind: BillKind, ticked: ReadonlySet<string>, amounts: ReadonlyMap<string, number>): { trip_ids: string[]; amount: number | null } {
  const trip_ids: string[] = [];
  let amount: number | null = 0;
  for (const g of groupsIn(groups, month, kind)) {
    const ids = g.trip_ids.filter((id) => ticked.has(id));
    trip_ids.push(...ids);
    if (amount === null || ids.length === 0) continue;
    if (ids.length === g.trip_ids.length) amount += g.amount;
    else amount = ids.every((id) => amounts.has(id)) ? amount + ids.reduce((s, id) => s + (amounts.get(id) as number), 0) : null;
  }
  return { trip_ids, amount };
}

/** Months with trips to bill, newest first. */
export const billMonths = (groups: BillGroup[]): string[] => [...new Set(groups.map((g) => g.month).filter((m): m is string => Boolean(m)))].sort().reverse();

/** The month most likely being billed: last month in the first half of a month, this month after that. */
export function defaultMonth(months: string[], today: string): string {
  if (!months.length) return ALL_MONTHS;
  const [y, m, d] = today.split('-').map(Number);
  const wanted = d <= 15 ? new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7) : today.slice(0, 7);
  return months.includes(wanted) ? wanted : months[0];
}

/** What the invoice says it is for; null when it is not one month. */
export function periodNote(month: string, kind: BillKind): string | null {
  if (month === ALL_MONTHS) return null;
  return kind === 'all' ? `Trips of ${monthLabel(month)}` : `${kind} trips of ${monthLabel(month)}`;
}
export const isPeriodNote = (note: string) => /^(Trips|Monthly trips|Extra trips) of [A-Z][a-z]+ \d{4}$/.test(note.trim());
