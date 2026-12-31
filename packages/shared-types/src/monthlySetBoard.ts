import { dayInZone, monthlySetDay, shiftDay } from './monthlySet';
import { isDutyCategory } from './tripRoute';
import { customerPlaceName } from './updateHeadline';
import { formatFleetStatusMessage, statusHeadline, type StatusTrip } from './statusMessage';
import type { BoardProgress, BoardTransit } from './tripTransit';

/**
 * Monthly "daily sets" — the grouping, counts, chips and WhatsApp text, shared
 * by the web Monthly trips page and the operator app's "Monthly sets" screen so
 * both group a day's roster the same way. Works on the GET /trips/monthly shape.
 */
export interface MonthlyBoardTrip {
  id: string;
  ref_id: string | null;
  status: string;
  /** Local YYYY-MM-DD the trip sits on. */
  date: string;
  planned_start: string | null;
  planned_end: string | null;
  /** Monthly set day the office chose (YYYY-MM-DD); null/absent = automatic (06:00 rule). */
  set_day?: string | null;
  /** Its number in the customer's set of the day (setNumbers; absent on older servers). */
  set_no?: number | null;
  actual_start: string | null;
  actual_end: string | null;
  driver_workflow_state?: string | null;
  /** Driver screenshots still waiting for their time to be checked. */
  to_check?: number;
  date_is_inferred: boolean;
  driver: { id: string; ref_id: string | null; name: string; phone_primary: string | null; avatar_url?: string | null } | null;
  vehicle: { id: string; ref_id: string | null; plate_number: string; asset_type: string } | null;
  /** Run by a 3PL partner with their own driver and truck. */
  is_third_party?: boolean;
  /** The 3PL partner: their driver and truck, or only the truck rented for our driver. Absent on older servers. */
  partner?: { name: string | null; driver_name: string | null; driver_phone: string | null; plate: string | null } | null;
  vehicle_type: string | null;
  rate_category: string | null;
  billing_type: string | null;
  origin: string | null;
  destination: string | null;
  /** Stops finished / total (for the stop dots). */
  /** `missing`: stops the truck passed but nobody timed (index in the shown stops); see `stopsWithoutTime`. */
  stops?: { done: number; total: number; missing?: Array<{ index: number; name: string }> } | null;
  /**
   * The truck has left its loading (the loading stop's Left is set, or a later stop was reached).
   * Read from the stops, not the status: the status can lag (TestFlight 20 Dec, TRP-0618: started,
   * loaded and left at 12:27, the set still said "Scheduled", then "Loading").
   */
  loaded?: boolean;
  /** Late against the transit time (null/absent: not late, or no TT). */
  transit?: BoardTransit | null;
  /** Last stop reached, next stop and its due time (GET /trips/monthly; absent on older servers). */
  progress?: BoardProgress | null;
}

export interface MonthlyBoardCompany {
  /** `logo_url`: the customer's logo (GET /trips/monthly sends it; inline data, so not repeated elsewhere). */
  customer: { id: string; name: string; logo_url?: string | null };
  days: { date: string; trips: MonthlyBoardTrip[] }[];
}

/**
 * Boards of several months as one: each customer once, its days and trips combined, a trip
 * never twice. A set reaches into the next / previous month, so screens load two months —
 * joined as they came, every customer showed twice on the 1st of a month (TestFlight 1 Dec,
 * "showing two times": JDL 0/4 done, JDL 0/4 done).
 */
export function mergeMonthlyBoards<C extends MonthlyBoardCompany>(lists: C[][]): C[] {
  // The first month's entry keeps its other fields (totals, drivers…); days and trips are combined.
  const byCustomer = new Map<string, { company: C; customer: C['customer']; days: Map<string, Map<string, MonthlyBoardTrip>> }>();
  for (const list of lists) {
    for (const c of list) {
      let entry = byCustomer.get(c.customer.id);
      if (!entry) byCustomer.set(c.customer.id, (entry = { company: c, customer: c.customer, days: new Map() }));
      else if (!entry.customer.logo_url && c.customer.logo_url) entry.customer = c.customer;
      for (const d of c.days) {
        let trips = entry.days.get(d.date);
        if (!trips) entry.days.set(d.date, (trips = new Map()));
        for (const t of d.trips) if (!trips.has(t.id)) trips.set(t.id, t);
      }
    }
  }
  return [...byCustomer.values()].map(({ company, customer, days }) => ({
    ...company,
    customer,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, trips]) => ({ date, trips: [...trips.values()] })),
  }));
}

/** A monthly-billed trip (the board's billing_type carries "Monthly"). */
export const isMonthlyTrip = (t: Pick<MonthlyBoardTrip, 'billing_type'>): boolean =>
  /^\s*monthly\s*$/i.test(t.billing_type ?? '');

/** The set a trip falls in by itself: loads before 06:00 count to the day before; no planned start → its calendar day. */
export function autoSetDayOf(t: Pick<MonthlyBoardTrip, 'planned_start' | 'date'>, tz: string): string {
  return t.planned_start ? monthlySetDay(t.planned_start, tz) : t.date;
}

/**
 * The day's set a trip sits in: the one the office chose (`set_day`), else automatic.
 * Voice note 19 Dec: a trip created for after midnight landed in the next day's set and
 * had to be deleted and re-timed — the office can now put it in yesterday's set.
 */
export function setDayOf(t: Pick<MonthlyBoardTrip, 'planned_start' | 'date' | 'set_day'>, tz: string): string {
  return t.set_day && /^\d{4}-\d{2}-\d{2}/.test(t.set_day) ? t.set_day.slice(0, 10) : autoSetDayOf(t, tz);
}

/** The office moved this trip out of the set it would fall in by itself. */
export const isSetMoved = (t: Pick<MonthlyBoardTrip, 'planned_start' | 'date' | 'set_day'>, tz: string): boolean =>
  !!t.set_day && setDayOf(t, tz) !== autoSetDayOf(t, tz);


export interface SetNumberTrip {
  id: string;
  ref_id: string | null;
  customerId: string | null;
  planned_start: string;
  set_day: string | null;
  createdAt: string;
}

/**
 * 1, 2, 3… for each monthly trip in its customer's set of the day, in the order the trips were made
 * (voice note 23 Dec: sets shared one by one all went out as "1."). Made, not loading, order: a truck
 * added later goes last. Cancelled trips are left out, as in the set's list and count, and the ones after
 * move up (TestFlight 25 Dec: "total 6 trips, showing 7").
 */
export function setNumbers(trips: SetNumberTrip[], tz: string): Map<string, number> {
  const next = new Map<string, number>();
  const out = new Map<string, number>();
  const made = (t: SetNumberTrip) => Date.parse(t.createdAt);
  // Trips of one Create Trip can share the same moment: then by trip number.
  for (const t of [...trips].sort((a, b) => made(a) - made(b) || (a.ref_id ?? '').localeCompare(b.ref_id ?? '', 'en', { numeric: true }) || a.id.localeCompare(b.id))) {
    const set = `${t.customerId}|${setDayOf({ ...t, date: '' }, tz)}`;
    const n = (next.get(set) ?? 0) + 1;
    next.set(set, n);
    out.set(t.id, n);
  }
  return out;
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
    // Delayed but never started is late to start, not running (TestFlight 13 Nov: Safi Ullah's
    // 20:00 duty, "not started yet but showing in Running" — 6 running, 0 to start).
    else if ((RUNNING.has(t.status) || !!t.actual_start || !!t.loaded) && !(t.status === 'Delayed' && !t.actual_start)) c.running += 1;
    else c.scheduled += 1;
  }
  return c;
}

const RETURN_STATES = new Set(['RETURN_LOADING', 'IN_TRANSIT_RETURN', 'ARRIVED_AT_FINAL_DELIVERY']);

/**
 * When the truck reached its last stop on a trip nobody closed yet, else null. It is not on the road
 * any more: it waits for "Confirm delivery" (TestFlight 22 Dec, TRP-0630: "it shows arrived .. blue
 * means in transit?"). A 10 / 12 h duty has no last stop: the next load can always come.
 */
export function setArrivedAt(t: Pick<MonthlyBoardTrip, 'status' | 'progress' | 'rate_category'>): string | null {
  const p = t.progress;
  if (!p || p.next || !p.last || DONE.has(t.status) || isDutyCategory(t.rate_category)) return null;
  return p.last.at;
}

export type SetChipTone = 'neutral' | 'blue' | 'amber' | 'green' | 'red';

/** The status chip for a row, from trip status + driver workflow state. */
export function setStatusChip(t: MonthlyBoardTrip, tz: string): { label: string; tone: SetChipTone } {
  const done = (t.actual_end && fmtClock(t.actual_end, tz)) || '';
  if (DONE.has(t.status)) {
    // Finished over its TT: "completed (delayed)" (TestFlight 19 Dec).
    if (t.transit?.finished_late_min) return { label: done ? `Done late · ${done}` : 'Done late', tone: 'amber' };
    return { label: done ? `Done · ${done}` : 'Done', tone: 'green' };
  }
  if (t.status === 'Delayed') return { label: 'Delayed', tone: 'red' };
  if (t.transit?.late) return { label: `Leg ${t.transit.late.leg + 1} late · ${lateText(t.transit.late.minutes)}`, tone: 'red' };
  const arrived = setArrivedAt(t);
  if (arrived) return { label: `Arrived ${fmtClock(arrived, tz)} · to confirm`, tone: 'amber' };
  const k = setStatusKind(t);
  // "Started the trip" keeps the status Scheduled (going to pickup): it says Started, not Scheduled.
  if (k === 'loading') return { label: t.status === 'Loading' ? 'Loading' : 'Started', tone: 'amber' };
  if (k === 'leg2') return { label: 'Leg 2 · returning', tone: 'blue' };
  if (k === 'road') return { label: 'On the road', tone: 'blue' };
  return { label: 'Scheduled', tone: 'neutral' };
}

/**
 * The card's detail line: "Loaded 23:41 · ✓ Hofuf left 03:10 · → Riyadh due 08:40" (owner 21 Dec:
 * "which stop completed, which stop going, at what time loaded, due time"). Null when the trip
 * has not started or is done (the chip says it).
 */
export function setProgressLine(t: MonthlyBoardTrip, tz: string): string | null {
  const p = t.progress;
  if (!p || DONE.has(t.status)) return null;
  if (!p.last && !t.actual_start) return null;
  const base = t.planned_start ? dayInZone(t.planned_start, tz) : null;
  const clock = (iso: string) => {
    const d = dayInZone(iso, tz);
    const tag = base && d !== base ? ` (${new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(iso))})` : '';
    return fmtClock(iso, tz) + tag;
  };
  const parts: string[] = [];
  if (p.loaded_at) parts.push(`Loaded ${clock(p.loaded_at)}`);
  if (p.last && !(p.loaded_at && p.last.at === p.loaded_at)) parts.push(`✓ ${p.last.name} ${p.last.left ? 'left' : 'arrived'} ${clock(p.last.at)}`);
  if (p.next) {
    const when = p.next.due ? ` due ${clock(p.next.due)}` : p.next.booked ? ` booked ${clock(p.next.booked)}` : '';
    parts.push(`→ ${p.next.name}${when}`);
  } else if (setArrivedAt(t)) {
    // Every stop is done but the trip is still open: say what is left to do.
    parts.push('all stops done, confirm delivery');
  }
  return parts.length ? parts.join(' · ') : null;
}

/**
 * A running trip's short status: when the next stop is due by the TT, not the end it was booked for
 * (TestFlight 22 Dec: "Show due according to TT" — the card said ETA 06:00 while the TT gave 12:57).
 */
export function setDueText(t: Pick<MonthlyBoardTrip, 'progress' | 'planned_end' | 'status' | 'rate_category'>, tz: string): string {
  const p = t.progress;
  // An older server sends no progress: the booked end is all there is.
  if (!p) return t.planned_end ? `ETA ${fmtClock(t.planned_end, tz)}` : '';
  if (p.next) return p.next.due ? `Due ${fmtClock(p.next.due, tz)}` : p.next.booked ? `Booked ${fmtClock(p.next.booked, tz)}` : '';
  const arrived = setArrivedAt(t);
  return arrived ? `Arrived ${fmtClock(arrived, tz)}` : '';
}

/** 45 → "45 m", 130 → "2 h 10 m". */
export function lateText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h ? (m % 60 ? `${h} h ${m % 60} m` : `${h} h`) : `${m} m`;
}

export function fmtClock(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/** Loading time of a row and whether it is past midnight (the "+1 day" tag). */
export function loadingTime(t: MonthlyBoardTrip, day: string, tz: string): { time: string; nextDay: boolean } | null {
  if (!t.planned_start) return null;
  return { time: fmtClock(t.planned_start, tz), nextDay: dayInZone(t.planned_start, tz) > day };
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
  // "Riyadh load 1" → "Riyadh": a duty's stops are numbered for the office only.
  return customerPlaceName((code || name || '').split(',')[0].trim()) || null;
};

/** One-line route headline for a row (same wording as the WhatsApp message). */
export function setHeadline(t: MonthlyBoardTrip): string {
  return statusHeadline({
    from: placeCode(t.origin),
    to: placeCode(t.destination),
    local: !!t.origin && t.origin === t.destination,
    vehicleClass: t.vehicle_type,
    lineType: t.rate_category && /round/i.test(t.rate_category) ? 'Round trip' : t.rate_category && /single/i.test(t.rate_category) ? 'Single trip' : t.rate_category,
  });
}

/**
 * Who runs a trip and in which truck: ours, a 3PL partner's, or our driver in a rented truck.
 * `partner` is the words for its tag ("3PL · Barakat", "Rented · Barakat"), null for our own.
 */
export function boardCrew(t: Pick<MonthlyBoardTrip, 'driver' | 'vehicle' | 'is_third_party' | 'partner'>): {
  driverName: string | null; driverPhone: string | null; plate: string | null; partner: string | null; hired: boolean;
} {
  const p = t.partner ?? null;
  if (t.is_third_party) {
    return {
      driverName: p?.driver_name || p?.name || '3PL partner', driverPhone: p?.driver_phone ?? null, plate: p?.plate ?? null,
      partner: p?.name ? `3PL · ${p.name}` : '3PL', hired: true,
    };
  }
  const rented = !t.vehicle && p ? p : null;
  return {
    driverName: t.driver?.name ?? null, driverPhone: t.driver?.phone_primary ?? null, plate: t.vehicle?.plate_number ?? rented?.plate ?? null,
    partner: rented ? (rented.name ? `Rented · ${rented.name}` : 'Rented') : null, hired: false,
  };
}

/** The shared dispatch/status message for exactly these trips. */
export function setWhatsAppMessage(trips: MonthlyBoardTrip[], customerName: string, tz: string): string {
  const entries: StatusTrip[] = trips.map((t) => ({
    setNo: t.set_no ?? null,
    from: placeCode(t.origin),
    to: placeCode(t.destination),
    local: !!t.origin && t.origin === t.destination,
    vehicleClass: t.vehicle_type,
    lineType: t.rate_category && /round/i.test(t.rate_category) ? 'Round trip' : t.rate_category && /single/i.test(t.rate_category) ? 'Single trip' : t.rate_category,
    driverName: boardCrew(t).driverName,
    driverPhone: boardCrew(t).driverPhone,
    plate: boardCrew(t).plate,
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

export type SetStatusKind = 'done' | 'leg2' | 'road' | 'loading' | 'delayed' | 'scheduled';

/** Machine-readable twin of setStatusChip (drives colours and the ring segments). */
export function setStatusKind(t: Pick<MonthlyBoardTrip, 'status' | 'driver_workflow_state'> & Partial<Pick<MonthlyBoardTrip, 'actual_start' | 'loaded'>>): SetStatusKind {
  if (DONE.has(t.status)) return 'done';
  if (t.status === 'Delayed') return 'delayed';
  const back = RETURN_STATES.has(t.driver_workflow_state ?? '');
  // Left the loading: on the road, whatever the status says (TRP-0618, 20 Dec).
  if (t.status === 'InTransit' || t.loaded) return back ? 'leg2' : 'road';
  // Started: at least loading, never "Scheduled".
  if (t.status === 'Loading' || t.actual_start) return 'loading';
  return 'scheduled';
}

/** Ring segments: how many trips are in each state (done / leg 2 / on road / loading / scheduled). */
export function setKindCounts(trips: (Pick<MonthlyBoardTrip, 'status' | 'driver_workflow_state'> & Partial<Pick<MonthlyBoardTrip, 'actual_start' | 'loaded'>>)[]): Record<SetStatusKind, number> {
  const c: Record<SetStatusKind, number> = { done: 0, leg2: 0, road: 0, loading: 0, delayed: 0, scheduled: 0 };
  for (const t of trips) c[setStatusKind(t)] += 1;
  return c;
}

/** Index in `trips` (loading-time order) of the first trip loading after midnight, or -1. */
export function firstAfterMidnightIndex(trips: MonthlyBoardTrip[], day: string, tz: string): number {
  return trips.findIndex((t) => !!t.planned_start && dayInZone(t.planned_start, tz) > day);
}

/**
 * Extra (not monthly) trips that load on a calendar day — no 06:00 shift: Lazin (9 Nov,
 * #8954) "Extra is one category, Monthly another"; extra trips are few, by their own date.
 * One customer's, or everyone's when `customerId` is null.
 */
export function extraTripsOn(
  companies: MonthlyBoardCompany[], day: string, tz: string, customerId: string | null = null,
): MonthlyBoardTrip[] {
  const out: MonthlyBoardTrip[] = [];
  const seen = new Set<string>();
  for (const c of companies) {
    if (customerId && c.customer.id !== customerId) continue;
    for (const d of c.days) {
      for (const t of d.trips) {
        if (seen.has(t.id) || t.status === 'Cancelled' || isMonthlyTrip(t)) continue;
        if ((t.planned_start ? dayInZone(t.planned_start, tz) : t.date) !== day) continue;
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out.sort((a, b) => (a.planned_start ? Date.parse(a.planned_start) : 0) - (b.planned_start ? Date.parse(b.planned_start) : 0) || a.id.localeCompare(b.id));
}

/** The customer each trip belongs to (for "All customers" lists). */
export function customerOfTrip(companies: MonthlyBoardCompany[]): Map<string, { id: string; name: string }> {
  const m = new Map<string, { id: string; name: string }>();
  for (const c of companies) for (const d of c.days) for (const t of d.trips) m.set(t.id, c.customer);
  return m;
}

export interface MonthlySetSummary {
  /** `logo_url`: the customer's logo (GET /trips/monthly sends it; inline data, so not repeated elsewhere). */
  customer: { id: string; name: string; logo_url?: string | null };
  day: string;
  counts: SetCounts;
  kinds: Record<SetStatusKind, number>;
  /** Trucks of this set loading after midnight. */
  afterMidnight: number;
}

/** Home's Monthly list: every customer with a monthly set on `day`, most trucks first. */
export function monthlySetSummaries(companies: MonthlyBoardCompany[], day: string, tz: string): MonthlySetSummary[] {
  return companies
    .map((c) => {
      const trips = tripsInSet(companies, c.customer.id, day, tz);
      return {
        customer: c.customer, day,
        counts: setCounts(trips), kinds: setKindCounts(trips),
        afterMidnight: trips.filter((t) => !!t.planned_start && dayInZone(t.planned_start, tz) > day).length,
      };
    })
    .filter((s) => s.counts.total > 0)
    .sort((a, b) => b.counts.total - a.counts.total || a.customer.name.localeCompare(b.customer.name));
}

/**
 * Stops the truck has passed with no time saved: every untimed stop of a finished trip, or one with
 * a later stop already timed. TRP-0548 was completed but its bar read 6 of 7 with the LAST block
 * empty, as if it never finished; the untimed one was the way-back loading (voice note, 22 Dec).
 */
export function stopsWithoutTime(
  stops: Array<{ location_name?: string | null; actual_arrival?: unknown }>, status: string,
): Array<{ index: number; name: string }> {
  if (status === 'Cancelled') return [];
  // By arrival, as the "6/7" counts.
  const timed = stops.map((s) => !!s.actual_arrival);
  const until = status === 'Completed' || status === 'Invoiced' ? stops.length : timed.lastIndexOf(true);
  return stops.flatMap((s, index) => (index < until && !timed[index]
    ? [{ index, name: (s.location_name ?? '').replace(/\[RETURN:.*?\]/gi, '').replace(/🔁\s*/g, '').trim() || `stop ${index + 1}` }] : []));
}
