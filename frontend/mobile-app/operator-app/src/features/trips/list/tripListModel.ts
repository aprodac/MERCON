/**
 * Pure helpers for the Trips page: what state a trip is in, what's wrong with
 * it (the warning pills), a one-line route, stop progress, and day buckets in
 * the deployment's timezone.
 */
import { TRANSIT_GRACE_MIN, dutyHours, isDutyCategory, isLateToStart as sharedIsLateToStart, nextStopVerdict, plannedTTMin, routeStops } from '@mercon/shared-types';
import type { OperatorTrip } from '../../../lib/operator';
import { liveLegOf, splitLegs } from '../tripLegs';

export type Phase = 'draft' | 'planned' | 'running' | 'delayed' | 'done' | 'cancelled';

export function phaseOf(status: string): Phase {
  switch (status) {
    case 'Draft': return 'draft';
    case 'Scheduled': return 'planned';
    case 'Loading':
    case 'InTransit': return 'running';
    case 'Delayed':
    case 'Emergency': return 'delayed';
    case 'Completed':
    case 'Invoiced': return 'done';
    case 'Cancelled': return 'cancelled';
    default: return 'planned';
  }
}

export const PHASE_STYLE: Record<Phase, { label: string; bg: string; fg: string; dot: string }> = {
  draft: { label: 'Draft', bg: '#F1F1F3', fg: '#52525B', dot: '#9898A4' },
  planned: { label: 'Scheduled', bg: '#F0EBFC', fg: '#4A2A93', dot: '#7651D6' },
  running: { label: 'On the road', bg: '#E7EEFC', fg: '#2449A8', dot: '#2F5FD0' },
  delayed: { label: 'Delayed', bg: '#FDEDEB', fg: '#912018', dot: '#D92D20' },
  done: { label: 'Delivered', bg: '#E8F5EE', fg: '#146C3C', dot: '#1F9D55' },
  cancelled: { label: 'Cancelled', bg: '#F1F1F3', fg: '#6E6E80', dot: '#B8BCC8' },
};

/**
 * Delayed, but no stop reached yet: waiting to start, not on the road — also when
 * the driver tapped Start but hasn't got to the first pickup (TestFlight 25 Oct:
 * TRP-0066 "not started yet and it's showing arriving late instead of starting late").
 */
export const isLateToStart = (t: OperatorTrip) => sharedIsLateToStart(t as any);

export const statusText = (t: OperatorTrip) =>
  t.status === 'Loading' ? 'Loading'
  : t.status === 'Invoiced' ? 'Invoiced'
  : t.status === 'Delayed' ? (isLateToStart(t) ? 'Starting late' : 'Late arriving')
  : PHASE_STYLE[phaseOf(t.status)].label;

interface Stop {
  id: string;
  stop_sequence: number;
  stop_type: string;
  location_name: string | null;
  location?: { name?: string | null; code?: string | null } | null;
  planned_arrival: string | null;
  actual_arrival: string | null;
  actual_departure?: string | null;
  delay_reason?: string | null;
  leg_index?: number | null;
}

const stopsOf = (t: OperatorTrip): Stop[] => [...((t.stops ?? []) as Stop[])].sort((a, b) => a.stop_sequence - b.stop_sequence);

const isUuid = (s?: string | null) => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s);

export function placeName(s: Stop | undefined): string {
  const raw = s?.location?.name || s?.location_name || '';
  if (!raw || isUuid(raw)) return '—';
  return raw.replace(/\[RETURN:.*?\]/gi, '').replace(/🔁\s*/g, '').split(',')[0].trim() || '—';
}

/** "Riyadh DC → Jeddah Port" with how many stops sit in between. */
export interface TripRoute {
  from: string;
  to: string;
  /** Stops in between (a round trip: on both legs, not counting where it turns back). */
  via: number;
  /** Round trip: where it ends after the way back (usually `from`). */
  back: string | null;
  /** Round trip under way: 1 on the way out, 2 on the way back (null before it starts / once done). */
  leg: 1 | 2 | null;
}

/** A round trip shows its way out (Riyadh → Jeddah) and "back to Riyadh" — not "Riyadh → Riyadh". */
export function routeOf(t: OperatorTrip): TripRoute {
  const st = stopsOf(t);
  if (st.length === 0) return { from: '—', to: '—', via: 0, back: null, leg: null };
  const legs = splitLegs(st, t.rate_category);
  if (!legs.round) return { from: placeName(st[0]), to: placeName(st[st.length - 1]), via: Math.max(0, st.length - 2), back: null, leg: null };
  const out = legs.outbound;
  const ret = legs.ret;
  return {
    from: placeName(out[0]),
    to: placeName(out[out.length - 1]),
    via: Math.max(0, out.length - 2) + Math.max(0, ret.length - 2),
    back: ret.length ? placeName(ret[ret.length - 1]) : placeName(out[0]),
    // A trip the driver never started isn't on a leg yet (TestFlight 24 Oct: "starting late
    // should show as delayed / to start, not on the road" — its card said "Leg 1 going").
    leg: isLateToStart(t) ? null : liveLegOf(legs, t.status),
  };
}

export function progressOf(t: OperatorTrip): { done: number; total: number; nextIdx: number; next: string | null } {
  const st = stopsOf(t);
  const nextIdx = st.findIndex((s) => !s.actual_arrival);
  return { done: st.filter((s) => s.actual_arrival).length, total: st.length, nextIdx, next: nextIdx >= 0 ? placeName(st[nextIdx]) : null };
}

export const driverNameOf = (t: OperatorTrip) =>
  t.is_third_party
    ? t.subcontract?.driverName || t.subcontract?.provider?.name || 'Third-party'
    : t.driver ? `${t.driver.first_name} ${t.driver.last_name}`.trim() : null;

export const driverPhoneOf = (t: OperatorTrip) =>
  t.is_third_party ? t.subcontract?.driverPhone ?? null : t.driver?.phone_primary ?? null;

export const plateOf = (t: OperatorTrip) =>
  t.is_third_party ? t.subcontract?.vehiclePlate ?? null : t.vehicle?.plate_number ?? t.subcontract?.vehiclePlate ?? null;

export type FlagTone = 'red' | 'amber' | 'gray' | 'violet';
export interface Flag { key: string; label: string; tone: FlagTone }

const minutes = (ms: number) => Math.round(ms / 60000);
export function shortDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 && h < 10 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${Math.round(h / 24)}d`;
}

/**
 * The planned transit time of the trip's first leg, in minutes: from the first stop's
 * planned time (or the trip's start) to the leg's last stop. null when not planned.
 */
export function plannedTransitMin(t: OperatorTrip): number | null {
  // The way out's TT, by the one rule (shared-types tripTransit).
  return plannedTTMin(transitOf(t));
}

/** The trip as the transit-time rules read it. */
const transitOf = (t: OperatorTrip) => ({ rate_category: t.rate_category ?? null, planned_start: t.planned_start ?? null, actual_start: t.actual_start ?? null, stops: stopsOf(t) });

/**
 * Late by the transit time: the deadline ahead (the loading, a leg's last stop) has passed. A stop in
 * between is never late; the leg's end projected over the TT is a `chance`, not a delay (27 Dec, TRP-0732).
 */
function transitLate(t: OperatorTrip, now: number): { place: string; minutes: number; chance: boolean } | null {
  const tr = transitOf(t);
  const n = nextStopVerdict(tr, now);
  if (!n) return null;
  const st = routeStops(tr.stops);
  if (n.late) return { place: placeName(st[n.late.index]), minutes: n.late.minutes, chance: false };
  const p = n.projection;
  return p && p.lateMin > TRANSIT_GRACE_MIN ? { place: placeName(st[p.lastIndex]), minutes: p.lateMin, chance: true } : null;
}

/** What's wrong with a trip — the pills on its card, most serious first. */
export function flagsOf(t: OperatorTrip, now = Date.now()): Flag[] {
  const flags: Flag[] = [];
  const phase = phaseOf(t.status);
  const st = stopsOf(t);
  const start = t.planned_start ? new Date(t.planned_start).getTime() : null;
  const open = phase === 'draft' || phase === 'planned' || phase === 'running' || phase === 'delayed';

  if (phase === 'delayed') {
    const reason = st.find((s) => s.delay_reason)?.delay_reason;
    flags.push({ key: 'delayed', label: reason ? `Delayed · ${String(reason).replace(/([a-z])([A-Z])/g, '$1 $2')}` : 'Delayed', tone: 'red' });
  }
  if (phase === 'planned' && start != null && now - start > 15 * 60000) {
    flags.push({ key: 'late', label: `Not started · ${shortDuration(minutes(now - start))} late`, tone: 'red' });
  }
  const duty = isDutyCategory(t.rate_category) ? dutyHours(t.rate_category) ?? 12 : null;
  if ((phase === 'running' || phase === 'delayed') && duty) {
    // A 10 / 12 hours duty has no stop to be "late to": the truck works at the place for its
    // hours (TestFlight 7 Nov: started 19:43 for 22:00, still "Late to Riyadh 2h 21m").
    // What matters is running past its hours, counted from when it really started.
    const from = Date.parse(t.actual_start ?? t.planned_start ?? '');
    const over = Number.isFinite(from) ? now - (from + duty * 3600_000) : NaN;
    if (over > 5 * 60000) flags.push({ key: 'overdue', label: `Over ${duty} h duty · ${shortDuration(minutes(over))}`, tone: 'amber' });
  } else if (phase === 'running' || phase === 'delayed') {
    const late = transitLate(t, now);
    if (late) flags.push({ key: 'overdue', label: `${late.chance ? 'Delay chance ·' : 'Late to'} ${late.place} · ${shortDuration(late.minutes)}`, tone: 'amber' });
  }
  if (open && !t.is_third_party && !t.driver) flags.push({ key: 'no-driver', label: 'No driver', tone: 'red' });
  if (open && !t.is_third_party && !plateOf(t)) flags.push({ key: 'no-truck', label: 'No truck', tone: 'red' });
  if (t.is_third_party) flags.push({ key: '3pl', label: '3PL', tone: 'violet' });
  else if (!t.vehicle && t.subcontract?.vehiclePlate) flags.push({ key: 'rented', label: 'Rented truck', tone: 'violet' });
  if (t.driver_workflow === 'EXTERNAL_APP') flags.push({ key: 'ext', label: 'Customer app', tone: 'gray' });
  return flags;
}

/** The reason the driver gave for the delay, in words ("Traffic Jam"). */
/** "45 min", "3 h", "3 h 20 min", "1 d 4 h". */
export function lateFor(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h >= 24) return `${Math.floor(h / 24)} d ${h % 24} h`;
  return m % 60 >= 5 ? `${h} h ${m % 60} min` : `${h} h`;
}

/**
 * How late a delayed trip is and where, for its card (owner, 23 Oct: "Late
 * arriving" said neither): "3 h late · due 05:11 at Jeddah", "Not started ·
 * 17 h past start". Null when it isn't behind its plan.
 */
export function lateLineOf(t: OperatorTrip, now: number, time: (iso: string) => string): string | null {
  if (phaseOf(t.status) !== 'delayed') return null;
  if (isLateToStart(t)) {
    // The driver did start; only the first stop isn't reached / checked yet — "Not started" was
    // wrong for those (TestFlight 6 Nov: "Showing not started" while the trip page said Running).
    if (t.actual_start) {
      const first = stopsOf(t)[0];
      const due = first?.planned_arrival ? Date.parse(first.planned_arrival) : NaN;
      const late = Number.isFinite(due) && due < now ? ` · ${lateFor((now - due) / 60000)} late to ${placeName(first)}` : '';
      return `Started ${time(t.actual_start)}${late}`;
    }
    const start = t.planned_start ? Date.parse(t.planned_start) : NaN;
    return Number.isFinite(start) && start < now ? `Not started · ${lateFor((now - start) / 60000)} past start` : 'Not started';
  }
  // The stop after the furthest one reached — one the truck left counts even without an
  // arrival time (TestFlight 24 Oct: TRP-0013 left Jeddah 20:30, still "due 20:00 at Jeddah").
  // By the transit time (shared-types tripTransit): one that left counts as reached even without an
  // arrival time (TestFlight 24 Oct, TRP-0013); a stop in between only through the leg's projection.
  const late = transitLate(t, now);
  if (late) return late.chance ? `Delay chance · ${late.place} ${lateFor(late.minutes)} over TT` : `${lateFor(late.minutes)} late · to ${late.place}`;
  const end = t.planned_end ? Date.parse(t.planned_end) : NaN;
  return Number.isFinite(end) && end < now ? `${lateFor((now - end) / 60000)} past planned end` : null;
}

export function delayReasonOf(t: OperatorTrip): string | null {
  const reason = stopsOf(t).find((s) => s.delay_reason)?.delay_reason;
  return reason ? String(reason).replace(/([a-z])([A-Z])/g, '$1 $2') : null;
}

/**
 * What makes a trip "need attention", in words for its card — the red / amber flags
 * a card doesn't already show another way (delays have their own late line).
 */
export function attentionOf(t: OperatorTrip, now = Date.now()): string[] {
  const phase = phaseOf(t.status);
  return flagsOf(t, now)
    .filter((x) => (x.tone === 'red' || x.tone === 'amber') && x.key !== 'delayed' && !(phase === 'delayed' && x.key === 'overdue'))
    .map((x) => x.label);
}

export const needsAttention = (t: OperatorTrip, now = Date.now()) =>
  flagsOf(t, now).some((f) => f.tone === 'red' || f.tone === 'amber');

// ── Time & days (deployment timezone) ─────────────────────────────────────────

export function makeTime(tz: string) {
  const fmt = (iso: string | null | undefined, o: Intl.DateTimeFormatOptions) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(d);
    } catch {
      return new Intl.DateTimeFormat('en-GB', o).format(d);
    }
  };
  const dayKey = (iso: string | number | Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  return {
    time: (iso?: string | null) => fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: false }),
    day: (iso?: string | null) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' }),
    dayKey,
    /** Midnight at the start of `key` (YYYY-MM-DD) in tz, as an instant. */
    startOfDay(key: string): Date {
      const [y, m, d] = key.split('-').map(Number);
      const guess = Date.UTC(y, m - 1, d);
      // Offset of tz at that moment, applied once (no DST in the Gulf; good enough elsewhere).
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
      const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
      return new Date(guess - (asUtc - guess));
    },
  };
}
export type TimeFmt = ReturnType<typeof makeTime>;

export const tripDayIso = (t: OperatorTrip) => t.planned_start || t.createdAt || null;
/**
 * History files a trip under the day it started — a trip out on 19 Oct and
 * delivered on the 20th is one of the 19th's trips (TestFlight 21 Oct). The
 * planned day when it never started (cancelled trips).
 */
export const historyDayIso = (t: OperatorTrip) => t.actual_start || tripDayIso(t);

/** "Today", "Tomorrow", "Yesterday" or "Fri 26 Sep". */
export function dayLabel(key: string, todayKey: string, f: TimeFmt): string {
  const toDate = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const diff = Math.round((toDate(key) - toDate(todayKey)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** Days around today for the date strip. */
export function dayRange(todayKey: string, before: number, after: number): string[] {
  const [y, m, d] = todayKey.split('-').map(Number);
  const out: string[] = [];
  for (let i = -before; i <= after; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

/** Whole days from `a` to `b` (YYYY-MM-DD keys); negative when b is before a. */
export function daysBetween(a: string, b: string): number {
  const toDate = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toDate(b) - toDate(a)) / 86400000);
}

/**
 * Open trips that double-book a driver or truck: planned windows that overlap
 * (a trip with no end counts as 4 h). Returns trip id → "Overlaps TRP-0026 · same driver".
 */
export function clashesOf(trips: OperatorTrip[]): Map<string, string> {
  const HOUR = 3_600_000;
  const open = trips.filter((t) => {
    const p = phaseOf(t.status);
    return (p === 'draft' || p === 'planned' || p === 'running' || p === 'delayed') && t.planned_start && !t.is_third_party;
  });
  const span = (t: OperatorTrip) => {
    const a = Date.parse(t.planned_start!);
    return [a, t.planned_end ? Date.parse(t.planned_end) : a + 4 * HOUR] as const;
  };
  const out = new Map<string, string>();
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i];
      const b = open[j];
      const sameDriver = !!a.driver?.id && a.driver.id === b.driver?.id;
      const sameTruck = !!a.vehicle?.id && a.vehicle.id === b.vehicle?.id;
      if (!sameDriver && !sameTruck) continue;
      const [as, ae] = span(a);
      const [bs, be] = span(b);
      if (as >= be || bs >= ae) continue;
      const what = sameDriver && sameTruck ? 'same driver and truck' : sameDriver ? 'same driver' : 'same truck';
      if (!out.has(a.id)) out.set(a.id, `Overlaps ${b.ref_id ?? 'another trip'} · ${what}`);
      if (!out.has(b.id)) out.set(b.id, `Overlaps ${a.ref_id ?? 'another trip'} · ${what}`);
    }
  }
  return out;
}

/** Monthly contract (quotation "Per Month") or an extra trip; null when the server doesn't say. */
export function billingOf(t: OperatorTrip): 'monthly' | 'extra' | null {
  const pb = t.quotation?.pricing_basis ?? t.financials?.quotation_pricing_basis;
  if (t.quotation?.pricing_basis === undefined && t.financials === undefined) return null;
  return /^per[\s_]*month$/i.test(String(pb ?? '').trim()) ? 'monthly' : 'extra';
}

/** The truck size it was quoted for ("10 TON"), when known. */
export const sizeOf = (t: OperatorTrip): string | null =>
  (t.quotation?.vehicle_class ?? t.financials?.quotation_vehicle_class ?? null)?.trim() || null;
