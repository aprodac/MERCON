/**
 * Pure model for the "Monthly sets" screen: one customer's monthly roster for one
 * day, as ONE set — also for trucks loading after midnight (00:00–05:59 counts to
 * the previous day). All grouping, counts and status wording come from
 * @mercon/shared-types (monthlySetBoard), the same code the web "Daily sets" tab uses.
 */
import {
  autoSetDayOf, boardCrew, busiestMonthlyCustomer, customerOfTrip, dayInZone, isSetMoved, extraTripsOn, firstAfterMidnightIndex, fmtClock, lateText, loadingSpan, previousSetBanner, setCounts,
  setArrivedAt, setDueText, setHeadline, setKindCounts, setProgressLine, setStatusChip, setStatusKind, shiftDay, tripsInSet,
  type MonthlyBoardCompany, type MonthlyBoardTrip, type SetChipTone, type SetStatusKind,
} from '@mercon/shared-types';

export type { MonthlyBoardCompany, MonthlyBoardTrip, SetStatusKind };

export interface SetRow {
  trip: MonthlyBoardTrip;
  /** Its number in the set, the one its WhatsApp message carries; null for extra trips. */
  setNo: number | null;
  /** HH:MM loading time, or '—'. */
  time: string;
  /** Loads after midnight: still this day's set. */
  afterMidnight: boolean;
  /** Loads the day before this set (the office moved it forward a day). */
  dayBefore: boolean;
  /** The office put this trip in this set by hand (not where it falls by itself). */
  moved: boolean;
  /** The set the trip falls in by itself (06:00 rule). */
  autoDay: string;
  kind: SetStatusKind;
  /** At its last stop, waiting for the office to confirm the delivery: not "on the road" any more. */
  arrived: boolean;
  chip: { label: string; tone: SetChipTone };
  /** Right-hand status line: "Done 18:40", "Due 23:10" (by the TT), "+1 day · in 9h". */
  statusLine: string;
  /** When the truck really started, "11:05" (TestFlight 19 Dec: "show trip started time"). */
  startedAt: string | null;
  /** "Loaded 23:41 · ✓ Hofuf left 03:10 · → Riyadh due 08:40" (owner 21 Dec), null before the start / when done. */
  progress: string | null;
  /** Red pill: "Leg 1 late · 45 m" while running, "Delayed · 1 h 10 m over TT" once done (TestFlight 19 Dec). */
  late: string | null;
  headline: string;
  driverName: string | null;
  driverPhone: string | null;
  avatarUrl: string | null;
  plate: string | null;
  /** "3PL · Barakat" / "Rented · Barakat", null for our own driver and truck. */
  partner: string | null;
  hired: boolean;
  ton: string | null;
  stopsDone: number;
  stopsTotal: number;
  /** One per stop, in order: timed, passed without a time, the one it is heading for, or still to come. */
  stopMarks: Array<'done' | 'missing' | 'next' | 'todo'>;
  /** "No time: Al Qunfudhah", null when every passed stop has its time. */
  missingTime: string | null;
  /** Show the "After midnight · still <day>'s set" divider above this row. */
  dividerBefore: boolean;
  /** The trip's customer (shown on "All customers" lists). */
  customerName: string | null;
}

/** Monthly: one customer's set (06:00 cut-off). Extra: the day's extra trips by calendar day. */
export type SetMode = 'monthly' | 'extra';

export interface SetView {
  customerId: string;
  day: string;
  rows: SetRow[];
  /** Exactly the trips of the set (what "Send set on WhatsApp" sends). */
  tripIds: string[];
  counts: ReturnType<typeof setCounts>;
  kinds: Record<SetStatusKind, number>;
  span: ReturnType<typeof loadingSpan>;
  banner: ReturnType<typeof previousSetBanner>;
}

const hoursUntil = (iso: string, now: number) => Math.max(0, Math.round((Date.parse(iso) - now) / 3600_000));

function statusLineOf(t: MonthlyBoardTrip, kind: SetStatusKind, afterMidnight: boolean, tz: string, now: number): string {
  if (kind === 'done') return t.actual_end ? `Done ${fmtClock(t.actual_end, tz)}` : 'Done';
  if (kind !== 'delayed' && setArrivedAt(t)) return setDueText(t, tz);
  if (kind === 'road' || kind === 'leg2') {
    const due = setDueText(t, tz);
    return [kind === 'leg2' ? 'Leg 2' : '', due || (kind === 'road' ? 'On the road' : '')].filter(Boolean).join(' · ');
  }
  if (kind === 'loading') return t.status === 'Loading' ? 'Loading' : 'Started · going to load';
  if (kind === 'delayed') return 'Delayed';
  const when = t.planned_start && Date.parse(t.planned_start) > now ? `in ${hoursUntil(t.planned_start, now)}h` : 'Scheduled';
  return afterMidnight ? `+1 day · ${when}` : when;
}

/** The stop bar: a stop without a time keeps its own place, so a finished trip never looks one stop short. */
export function stopMarksOf(stops: MonthlyBoardTrip['stops'], finished: boolean): SetRow['stopMarks'] {
  if (!stops) return [];
  const missing = new Set((stops.missing ?? []).map((m) => m.index));
  let left = stops.done;
  let nextGiven = finished;
  return Array.from({ length: stops.total }, (_, i) => {
    if (missing.has(i)) return 'missing';
    if (left > 0) { left--; return 'done'; }
    if (!nextGiven) { nextGiven = true; return 'next'; }
    return 'todo';
  });
}

export function buildSetView(
  companies: MonthlyBoardCompany[], customerId: string | null, day: string, tz: string, now: number, mode: SetMode = 'monthly',
): SetView {
  const extra = mode === 'extra';
  // Extra trips sit on their own calendar day: no 06:00 shift, no after-midnight divider (Lazin, 9 Nov).
  const trips = extra ? extraTripsOn(companies, day, tz, customerId) : customerId ? tripsInSet(companies, customerId, day, tz) : [];
  const split = extra ? -1 : firstAfterMidnightIndex(trips, day, tz);
  const owner = customerOfTrip(companies);
  const rows: SetRow[] = trips.map((t, i) => {
    const loadDay = t.planned_start ? dayInZone(t.planned_start, tz) : null;
    const afterMidnight = !extra && !!loadDay && loadDay > day;
    const kind = setStatusKind(t);
    const crew = boardCrew(t);
    const missing = t.stops?.missing ?? [];
    return {
      trip: t,
      setNo: extra ? null : t.set_no ?? null,
      time: t.planned_start ? fmtClock(t.planned_start, tz) : '—',
      afterMidnight,
      dayBefore: !extra && !!loadDay && loadDay < day,
      moved: !extra && isSetMoved(t, tz),
      autoDay: autoSetDayOf(t, tz),
      kind,
      arrived: !!setArrivedAt(t),
      chip: setStatusChip(t, tz),
      statusLine: statusLineOf(t, kind, afterMidnight, tz, now),
      startedAt: t.actual_start ? fmtClock(t.actual_start, tz) : null,
      progress: setProgressLine(t, tz),
      late: t.transit?.finished_late_min
        ? `Delayed · ${lateText(t.transit.finished_late_min)} over TT`
        : t.transit?.late ? `Leg ${t.transit.late.leg + 1} late · ${lateText(t.transit.late.minutes)}`
        : t.transit?.chance ? `Delay chance · ${lateText(t.transit.chance.minutes)} over TT` : null,
      headline: setHeadline(t),
      driverName: crew.driverName,
      driverPhone: crew.driverPhone,
      avatarUrl: crew.hired ? null : t.driver?.avatar_url ?? null,
      plate: crew.plate,
      partner: crew.partner,
      hired: crew.hired,
      ton: t.vehicle_type,
      stopsDone: t.stops?.done ?? 0,
      stopsTotal: t.stops?.total ?? 0,
      stopMarks: stopMarksOf(t.stops, kind === 'done'),
      missingTime: missing.length ? `No time: ${missing.length === 1 ? missing[0].name : `${missing.length} stops`}` : null,
      dividerBefore: split >= 0 && i === split,
      customerName: owner.get(t.id)?.name ?? null,
    };
  });
  return {
    customerId: customerId ?? '', day, rows, tripIds: trips.map((t) => t.id),
    counts: setCounts(trips), kinds: setKindCounts(trips), span: loadingSpan(trips, day, tz),
    banner: extra || !customerId ? null : previousSetBanner(companies, customerId, day, tz),
  };
}

/** The set day the screen opens on: today's set, or yesterday's while it's before the 06:00 cutoff. */
/**
 * The three groups the numbers on top count (setCounts), for the card's own colour: green, blue, grey
 * (TestFlight 25 Dec: "completed green, in transit any colour, scheduled any colour, 3 categories").
 */
export type SetGroup = 'done' | 'running' | 'scheduled';
export function setGroupOf(t: MonthlyBoardTrip): SetGroup {
  const c = setCounts([t]);
  return c.done ? 'done' : c.running ? 'running' : 'scheduled';
}

export function defaultSetDay(now: number, tz: string): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
  const today = dayInZone(new Date(now), tz);
  return hour < 6 ? shiftDay(today, -1) : today;
}

/** The months (YYYY-MM) to load so a day's set, its early-morning tail and the previous set are all present. */
export function monthsForDay(day: string): string[] {
  return [...new Set([shiftDay(day, -1), day, shiftDay(day, 1)].map((d) => d.slice(0, 7)))];
}

export const pickCustomer = (companies: MonthlyBoardCompany[], remembered: string | null): string | null =>
  remembered && companies.some((c) => c.customer.id === remembered) ? remembered : busiestMonthlyCustomer(companies);

/** "Sun 9 Nov" for a YYYY-MM-DD. */
export function dayTitle(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "Mon" of the day after, for "Set closes 06:00 Mon". */
export function closesLabel(day: string): string {
  const [y, m, d] = shiftDay(day, 1).split('-').map(Number);
  return `06:00 ${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(new Date(Date.UTC(y, m - 1, d)))}`;
}
