/**
 * Pure helpers for the trip details screen: status → phase / chip / next
 * action, stop names and lateness, money, and the WhatsApp message texts.
 * Mirrors the web's TripDetailsPage (tripStatus.ts, stopEvidence.ts,
 * utils/financialCalculations.ts) so both show the same thing.
 */
import { projectStop, type LiveArrival, type StopProjection } from './stopProjection';
import { stageTitle } from '../../dashboard/actions/actionModel';
import { tone as uiTone, type Tone as UiTone } from '@/ui/tokens';
import type { TripStatus } from '@mercon/mobile-shared/lib/trips';
import { dutyEndsAt, dutyHours, dutyStopsShown, formatTripStatusMessage, haltActivityLabel, truckStandingAt, customerPlaceName, insertByTime, renumberDutyStops, TRANSIT_GRACE_MIN, routeStops, stopVerdict, transitLegs, transitPlan, tripTransitVerdict, tripLogEntries, silenceBeforeLast, type StatusTrip, type TripLogEntry, tripDutyCategory } from '@mercon/shared-types';
import { operatorService, type DriverUpdate, type OperatorTripDetail, type OperatorTripStop, type TripHalt, type TripPhase } from '../../../lib/operator';
import { niceName } from '../create/components/ui';
import { legLabel, liveLegOf, splitLegs } from '../tripLegs';
import { monthlyTripShare } from '@mercon/shared-types';

export type Stop = OperatorTripStop;

/** Within this many minutes of due counts as on time — the one grace everywhere (shared-types tripTransit). */
export const ON_TIME_GRACE_MIN = TRANSIT_GRACE_MIN;

/** Same mapping as the backend's tripPhase (services/tripOverview.ts). */
export function phaseOf(status: string): TripPhase {
  if (status === 'Draft' || status === 'Scheduled') return 'planned';
  if (status === 'Completed' || status === 'Invoiced') return 'done';
  if (status === 'Cancelled') return 'cancelled';
  return 'active';
}

// One tone palette for the whole app (design system, src/ui/tokens.ts).
export type Tone = UiTone;
export const TONE: Record<Tone, { bg: string; fg: string; dot: string }> = uiTone;

/** Status chip colours — the same meaning as the web's statusChip. */
export function statusChip(status: string): { label: string; tone: Tone } {
  switch (status) {
    case 'Draft': return { label: 'Draft', tone: 'violet' };
    case 'Scheduled': return { label: 'Scheduled', tone: 'violet' };
    case 'Loading': return { label: 'Loading', tone: 'sky' };
    case 'InTransit': return { label: 'In transit', tone: 'blue' };
    case 'Delayed': return { label: 'Delayed', tone: 'red' };
    case 'Emergency': return { label: 'Emergency', tone: 'red' };
    case 'Completed': return { label: 'Completed', tone: 'green' };
    case 'Invoiced': return { label: 'Invoiced', tone: 'green' };
    case 'Cancelled': return { label: 'Cancelled', tone: 'gray' };
    default: return { label: status, tone: 'gray' };
  }
}

export interface NextAction {
  label: string;
  run: (id: string) => Promise<unknown>;
  confirm?: { title: string; message: string };
}

/**
 * The one button in the bottom bar. Only moves the backend allows
 * (ALLOWED_TRANSITIONS in services/tripLifecycle.ts).
 */
export function nextActionFor(status: TripStatus | string): NextAction | null {
  switch (status) {
    case 'Draft':
      return { label: 'Schedule trip', run: (id) => operatorService.updateTripStatus(id, 'Scheduled') };
    case 'Scheduled':
      // Stamps the pickup stop's arrival and moves the trip to Loading.
      return { label: 'Arrived at pickup', run: (id) => operatorService.pickupArrive(id) };
    case 'Loading':
      return { label: 'Loaded · depart', run: (id) => operatorService.updateTripStatus(id, 'InTransit') };
    case 'InTransit':
    case 'Delayed':
      return {
        label: 'Confirm delivery',
        run: (id) => operatorService.updateTripStatus(id, 'Completed'),
        confirm: { title: 'Confirm delivery?', message: 'This completes the trip and generates the invoice.' },
      };
    default:
      return null;
  }
}

/**
 * What the bottom bar of a finished trip says, where a running one has "Confirm delivery"
 * (TestFlight 22 Dec, TRP-0548: "farmans trip not showing complete trip option" — it was closed the
 * day before, and nothing said so). Stops with no time are named, and can be filled in.
 */
export function finishedBar(t: OperatorTripDetail, f: Formatters): { title: string; note: string; stopId: string | null } | null {
  if (t.status !== 'Completed' && t.status !== 'Invoiced') return null;
  const title = `Completed${t.actual_end ? ` ${f.dateTime(t.actual_end)}` : ''}`;
  if (t.status === 'Invoiced') return { title, note: 'Invoiced', stopId: null };
  const stops = sortedStops(t);
  const untimed = dutyOf(t) || t.is_third_party ? [] : stops.filter((st) => !st.actual_arrival && !st.actual_departure);
  if (!untimed.length) return { title, note: 'Nothing left to confirm', stopId: null };
  const name = stopName(untimed[0], stops.indexOf(untimed[0]));
  return { title, note: untimed.length === 1 ? `No time saved at ${name}` : `No time saved at ${untimed.length} stops`, stopId: untimed[0].id };
}

/** Driver and truck can still be changed (the server refuses it on a finished trip). */
export const canChangeAssignment = (t: OperatorTripDetail) =>
  !t.is_third_party && !['Completed', 'Invoiced', 'Cancelled'].includes(t.status);

export const canCancel = (t: OperatorTripDetail) => !['Completed', 'Invoiced', 'Cancelled'].includes(t.status);

/** Something on the Edit trip page can still be changed (times and route, or the price). */
export const canEditTrip = (t: OperatorTripDetail) => !['Invoiced', 'Cancelled'].includes(t.status);

const isUuid = (s?: string | null) => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());

/** A stop's display name, never a raw id or the round-trip marker. */
export function stopName(s: Stop | undefined, i: number): string {
  const raw = s?.location_name && !isUuid(s.location_name) ? s.location_name : '';
  const clean = raw.replace(/\[RETURN:.*?\]/gi, '').replace(/🔁\s*/g, '').trim();
  if (clean) return clean;
  if (s && Number.isFinite(s.location_lat) && Number.isFinite(s.location_lng) && (s.location_lat || s.location_lng)) {
    return `${s.location_lat.toFixed(3)}, ${s.location_lng.toFixed(3)}`;
  }
  return `Stop ${i + 1}`;
}

/**
 * The trip's stops in order. A duty's "<place> load N" / "offload N" names are recounted in that
 * order (shared-types dutyStopNames), so trips saved before the server kept them in step read
 * "load 1, offload 1, load 2…" too (Lazin, 14 Nov #9581).
 */
export const sortedStops = (t: OperatorTripDetail): Stop[] => {
  const stops = [...(t.stops ?? [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const names = renumberDutyStops(stops);
  return names.size ? stops.map((st) => (names.has(st.id) ? { ...st, location_name: names.get(st.id)! } : st)) : stops;
};

/** The stops each driver send was put on (its screenshots' `stop_id`). */
export const dutySentOn = (t: OperatorTripDetail): Set<string> =>
  new Set((t.documents ?? []).map((d) => d.ai_extracted_json?.stop_id).filter((x): x is string => typeof x === 'string'));

/**
 * The stops to show on the Stops tab and the trip map: a 10 / 12 h duty leaves out its booked
 * Riyadh → Riyadh once a real load / offload has a time (shared-types dutyStopsShown).
 */
export const shownStops = (t: OperatorTripDetail): Stop[] =>
  dutyStopsShown(sortedStops(t), [tripDutyCategory(t.rate_category, t.quotation_line_type)], dutySentOn(t));

/**
 * What the trip is doing, in one line under the trip map (owner, 1 Dec: "sometimes we don't know
 * what it's doing in the trip details"): the GPS state, then where the truck is in the trip —
 * "Live · At Load 3 · 25 min", "GPS 38 min ago · To Al Hofuf · 168 km · 2 hrs",
 * "No GPS yet · 12 h duty · 6 h 10 min used · 4 stops". Planned: when it starts. Null once done.
 */
export function mapStatusOf(
  t: OperatorTripDetail,
  gps: { fresh: boolean; recorded_at: string } | null,
  phase: TripPhase,
  remaining: Remaining | null,
  f: Formatters,
  now = Date.now(),
): { text: string; tone: 'live' | 'stale' | 'none' | 'planned' } | null {
  if (phase === 'planned') return { text: t.planned_start ? `Starts ${f.smart(t.planned_start)}` : 'Not started yet', tone: 'planned' };
  if (phase !== 'active') return null;
  const stops = shownStops(t);
  const parts: string[] = [gps ? (gps.fresh ? 'Live' : `GPS ${ago(gps.recorded_at)}`) : 'No GPS yet'];
  const mins = (iso: string) => Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  const span = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
  // At a stop: the latest stop reached, not left yet.
  const lastReached = stops.reduce((n, x, i) => (x.actual_arrival ? i : n), -1);
  const at = lastReached >= 0 && !stops[lastReached].actual_departure ? stops[lastReached] : null;
  const duty = dutyOf(t);
  if (duty) {
    const start = t.actual_start ?? stops.find((x) => x.actual_arrival)?.actual_arrival ?? null;
    parts.push(`${duty} h duty`);
    if (start) parts.push(`${span(mins(start))} used`);
    if (at) parts.push(`At ${stopName(at, lastReached)} · ${span(mins(at.actual_arrival!))}`);
    else parts.push(`${stops.filter((x) => x.actual_arrival).length} ${stops.filter((x) => x.actual_arrival).length === 1 ? 'stop' : 'stops'}`);
  } else if (at) {
    parts.push(`At ${stopName(at, lastReached)} · ${span(mins(at.actual_arrival!))}`);
  } else {
    const nextI = stops.findIndex((x) => !x.actual_arrival);
    if (nextI >= 0) parts.push(`To ${stopName(stops[nextI], nextI)}`);
    if (remaining) parts.push(`${remaining.approx ? '~' : ''}${Math.round(remaining.km)} km · ${hoursText(remaining.sec).toLowerCase()}`);
  }
  return { text: parts.join(' · '), tone: !gps ? 'none' : gps.fresh ? 'live' : 'stale' };
}

/** A round trip's way out and way back (see tripLegs); a one-way trip is all `outbound`. */
export const tripLegsOf = (t: OperatorTripDetail) => splitLegs(sortedStops(t), t.rate_category || t.rateCard?.rate_category);

/** Minutes late against the plan (negative = early); null when either time is missing. */
export function minutesLate(planned: string | null | undefined, actual: string | null | undefined): number | null {
  if (!planned || !actual) return null;
  return Math.round((new Date(actual).getTime() - new Date(planned).getTime()) / 60000);
}

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);

/** Leaving the first stop → reaching the last one, from the stop times; null when either is missing or out of order. */
function spanOf(stops: Stop[]): { start: string; end: string; sec: number } | null {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last || first === last) return null;
  const start = first.actual_departure || first.actual_arrival;
  const end = last.actual_arrival || last.actual_departure;
  const sec = (ms(end) - ms(start)) / 1000;
  return start && end && sec > 0 ? { start, end, sec } : null;
}

/** The booked time from the first stop to the last (the transit time the trip was allowed), in seconds; null without both plans. */
function plannedSpanOf(stops: Stop[]): number | null {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last || first === last) return null;
  const sec = (ms(last.planned_arrival) - ms(first.planned_arrival)) / 1000;
  return sec > 0 ? sec : null;
}

/**
 * How long the trip really ran. The stop times (taken off the driver's
 * screenshots or GPS) win over the Start / Finish taps, which a driver on the
 * customer's app often makes together at the end (TRP-0039: both 05:04 → "0 min").
 * A round trip also gets each leg's time on the road.
 */
export function runTimes(t: OperatorTripDetail): {
  start: string | null; end: string | null; sec: number | null;
  /** The booked transit time, first stop to last (TestFlight 31 Oct 20:27: "show allowed transit time"). */
  allowed: number | null;
  legs: { label: string; sec: number; allowed: number | null }[];
} {
  const legs = tripLegsOf(t);
  const all = spanOf(sortedStops(t));
  const tapped = t.actual_start && t.actual_end ? (ms(t.actual_end) - ms(t.actual_start)) / 1000 : NaN;
  const run = all ?? (tapped > 0 ? { start: t.actual_start!, end: t.actual_end!, sec: tapped } : null);
  const legTimes = legs.round
    ? ([['Leg 1 going', spanOf(legs.outbound)], ['Leg 2 returning', spanOf(legs.ret)]] as const)
        .flatMap(([label, span]) => (span ? [{ label, sec: span.sec, allowed: plannedSpanOf(label === 'Leg 1 going' ? legs.outbound : legs.ret) }] : []))
    : [];
  return { start: run?.start ?? t.actual_start ?? null, end: run?.end ?? t.actual_end ?? null, sec: run?.sec ?? null, allowed: plannedSpanOf(sortedStops(t)), legs: legTimes };
}

export const delayText = (s: Stop) =>
  s.delay_note || (s.delay_reason ? String(s.delay_reason).replace(/([a-z])([A-Z])/g, '$1 $2') : null);

// ── Time ────────────────────────────────────────────────────────────────────

/** Formats in the deployment's timezone (not the phone's), like the web. */
export function makeFormatters(tz: string) {
  const fmt = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts }).format(d);
    } catch {
      return new Intl.DateTimeFormat('en-GB', opts).format(d);
    }
  };
  return {
    time: (iso?: string | null) => fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: false }),
    dateTime: (iso?: string | null) => fmt(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
    dayTime: (iso?: string | null) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
    date: (iso?: string | null) => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' }),
    /** Day + month only ("12 Oct"), for a line under a time. */
    dayMonth: (iso?: string | null) => fmt(iso, { day: 'numeric', month: 'short' }),
    /** The calendar day in the deployment's timezone, to compare two times. */
    dayKey: (iso?: string | null) => fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' }),
    /** A stop time: just the time when it's today, else day + time. */
    smart: (iso?: string | null) => {
      if (!iso) return '';
      const sameDay = fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' }) === fmt(new Date().toISOString(), { year: 'numeric', month: '2-digit', day: '2-digit' });
      return sameDay
        ? fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: false })
        : fmt(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
    },
  };
}
export type Formatters = ReturnType<typeof makeFormatters>;

/** "2 h 15 min", "40 min". */
export function formatDuration(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d} d ${h % 24} h`;
  if (h > 0) return `${h} h ${m % 60} min`;
  return `${m} min`;
}

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

// ── Header facts ──────────────────────────────────────────────────────────────

/** 10 or 12 when the trip is a 10 / 12 hours duty ("local"), wherever its type is kept; else null. */
export function dutyOf(trip: OperatorTripDetail): 10 | 12 | null {
  const c = tripDutyCategory(trip.rate_category, trip.quotation_line_type, trip.rateCard?.rate_category);
  return c ? dutyHours(c) ?? 12 : null;
}

export function lineType(t: OperatorTripDetail): string {
  const raw = t.rate_category || t.quotation_line_type || t.rateCard?.rate_category;
  if (raw) {
    const s = String(raw).trim();
    if (/round/i.test(s)) return 'Round trip';
    if (/single/i.test(s) || /one.?way/i.test(s)) return 'Single trip';
    // "10_HRS" / "12 hours duty" / "10 HRS" (the 10_HRS form fell through to the raw value).
    const duty = dutyHours(s);
    if (duty) return `${duty} hours duty`;
    return s;
  }
  const stops = t.stops ?? [];
  if (stops.some((s) => (s.leg_index ?? 0) === 1)) return 'Round trip';
  return 'Single trip';
}

export function isMonthly(t: OperatorTripDetail): boolean {
  const pb = String(t.quotation?.pricing_basis || t.pricing_basis || '').trim().toUpperCase();
  return pb === 'PER_MONTH' || pb === 'PER MONTH';
}

export function billingLabel(t: OperatorTripDetail): string {
  if (isMonthly(t)) return 'Monthly contract';
  if ((t.quotation?.pricing_basis || t.pricing_basis) === 'Extra') return 'Extra trip';
  if (t.quotationId) return 'Quotation rate';
  return 'Single trip rate';
}

/** One short phrase beside the status: what matters about the trip right now. */
export function statePhrase(t: OperatorTripDetail, phase: TripPhase, f: Formatters): string | null {
  const stops = sortedStops(t);
  if (phase === 'planned') {
    if (!t.planned_start) return null;
    const ms = new Date(t.planned_start).getTime() - Date.now();
    return ms > 0 ? `Starts in ${formatDuration(ms / 1000)}` : 'Start time has passed';
  }
  // A duty has hours, not a next stop.
  if (phase === 'active' && dutyOf(t)) {
    const ends = dutyEndsAt(t, dutyOf(t));
    return `On duty${ends ? ` · ends ${f.smart(ends)}` : ''}`;
  }
  if (phase === 'active') {
    const i = tripStopProgress(t).next;
    if (i < 0) return 'At the last stop';
    const timing = stopTiming(t, stops[i]);
    const due = timing.due ? ` · ${timing.role === 'pace' ? 'expected about' : 'due'} ${f.smart(timing.due)}` : '';
    const legs = tripLegsOf(t);
    // The same leg everywhere (list, map, driver app): still leg 1 at the turn-around until the truck leaves.
    const leg = liveLegOf(legs, t.status);
    const legText = leg ? `${legLabel(leg)} · ` : '';
    return `${legText}Heading to ${stopName(stops[i], i)}${due}`;
  }
  if (phase === 'done') return t.actual_end ? `Finished ${f.dateTime(t.actual_end)}` : 'Finished';
  if (phase === 'cancelled') return t.updatedAt ? `Cancelled ${f.dateTime(t.updatedAt)}` : 'Cancelled';
  return null;
}

// ── Money ─────────────────────────────────────────────────────────────────────

export interface Money {
  billing: number;
  driverPayout: number;
  coDriverPayout: number;
  charges: number;
  chargesCount: number;
  margin: number;
  marginPercent: number;
  paid: number;
  balanceDue: number;
  is3PL: boolean;
  isMonthly: boolean;
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.-]+/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * The web's computeTripFinancials for one trip: billing (monthly rate ÷ 30),
 * payout (co-driver split, 3PL cost), charges, margin, amount due.
 */
export function moneyOf(t: OperatorTripDetail): Money {
  const monthly = isMonthly(t);
  const is3PL = !!t.is_third_party;
  const rawBilling = num(t.billing_amount || t.applied_rate || t.quotation?.rate);
  let billing = rawBilling;
  if (monthly) {
    const rate = num(t.quotation?.rate);
    billing = rate > 0 ? monthlyTripShare(rate, t.quotation as any) : rawBilling > 3000 ? monthlyTripShare(rawBilling, t.quotation as any) : rawBilling;
  }

  const co = num(t.co_driver_payout);
  const rawPrimary = num(t.driver_payout ?? t.driver_charge ?? t.trip_charges);
  const quotePayout = num(t.quotation?.driver_payout);
  let primary = 0;
  let coPayout = co;
  if (is3PL) {
    primary = num(t.third_party_cost);
    coPayout = 0;
  } else if (co > 0) {
    if (rawPrimary > 0) primary = rawPrimary >= co * 2 && rawPrimary !== co ? rawPrimary - co : rawPrimary;
    else if (quotePayout > 0) primary = quotePayout > co ? quotePayout - co : quotePayout;
    else primary = co;
  } else {
    primary = rawPrimary > 0 ? rawPrimary : quotePayout;
    coPayout = 0;
  }
  const payout = Math.max(0, primary) + Math.max(0, coPayout) + num(t.extra_driver_payment);

  const chargesList = t.charges ?? [];
  const charges = chargesList.reduce((s, c) => s + num(c.amount), 0);
  const total = billing + charges;
  const margin = total - payout;
  const paid = num(t.paid_amount);
  const balanceDue = t.balance_due != null ? num(t.balance_due) : total - paid;
  return {
    billing: total,
    driverPayout: Math.max(0, primary),
    coDriverPayout: Math.max(0, coPayout),
    charges,
    chargesCount: chargesList.length,
    margin,
    marginPercent: total > 0 ? Math.round((margin / total) * 1000) / 10 : 0,
    paid,
    balanceDue,
    is3PL,
    isMonthly: monthly,
  };
}

export const sar = (n: number) => `SAR ${Math.round(n).toLocaleString('en-US')}`;

// ── Driver updates (photos) ───────────────────────────────────────────────────


export function updateTitle(u: DriverUpdate): string {
  // One name per photo set across the app (Home, Notifications, trip page, WhatsApp caption).
  return stageTitle(u);
}

const RECIPIENT_LABEL: Record<string, string> = {
  customer_contact: 'customer',
  customer_group: 'customer group',
  internal: 'our team',
  other: 'another number',
};
export const recipientLabel = (r: string) => RECIPIENT_LABEL[r] ?? r;

export type SendState = 'sent' | 'partial' | 'unsent';

/** Has this photo set reached the customer? One line for the viewer and the stop list. */
export function sendStatus(u: DriverUpdate): { state: SendState; text: string } {
  const last = [...u.shares].sort((a, b) => new Date(b.shared_at).getTime() - new Date(a.shared_at).getTime())[0];
  const state: SendState = u.unsent_count === 0 && u.items.length > 0 ? 'sent' : u.sent_ids.length > 0 ? 'partial' : 'unsent';
  if (state === 'unsent' || !last) return { state: 'unsent', text: 'Not sent to the customer yet' };
  const to = `to ${recipientLabel(last.recipient)}${last.shared_by ? ` by ${niceName(last.shared_by)}` : ''} · ${ago(last.shared_at)}`;
  // Usually one photo of a set is sent; the others are kept and marked not sent, not asked for again.
  return state === 'sent'
    ? { state, text: `Sent ${to}` }
    : { state, text: `${u.sent_ids.length} of ${u.items.length} sent ${to} · ${u.unsent_count} not sent` };
}

/**
 * The photo set (DriverUpdate) for one screenshot send of a customer-app trip: the
 * server keys a send's set `log:<entry>`; an older set is found by its photos.
 */
export function updateForLogEntry(updates: DriverUpdate[], entry: { id: string; docs: { id: string }[] }): DriverUpdate | null {
  const ids = new Set(entry.docs.map((d) => d.id));
  return updates.find((u) => u.key === `log:${entry.id}`) ?? updates.find((u) => u.items.some((m) => ids.has(m.id))) ?? null;
}

// ── WhatsApp texts ────────────────────────────────────────────────────────────

export const digits = (p?: string | null) => (p ?? '').replace(/[^0-9]/g, '');

export function waLink(phone: string | null | undefined, text: string): string {
  const d = digits(phone);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function mapsLink(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat},${lng}`;
}

export type QuickKind = 'status' | 'eta' | 'location' | 'delay' | 'assignment';

/** The person at the customer the assignment message @tags — whoever asked for the truck. */
export interface TagPerson {
  name: string;
  phone?: string | null;
}

/** The customer's saved contacts, offered as the @tag (primary first). */
export function customerContacts(trip: OperatorTripDetail): TagPerson[] {
  const c = trip.customer;
  if (!c) return [];
  const out: TagPerson[] = [];
  for (const [name, phone] of [
    [c.primary_contact_person, c.primary_contact_phone],
    [c.secondary_contact_person, c.secondary_contact_phone],
  ] as const) {
    const n = name?.trim();
    if (n && !out.some((p) => p.name.toLowerCase() === n.toLowerCase())) out.push({ name: n, phone: phone?.trim() || null });
  }
  return out;
}

/** Puts the @tag line at the top of a message, replacing the one already there. */
export function withTag(text: string, tag: TagPerson | null): string {
  const body = text.replace(/^@[^\n]*\n?/, '');
  return tag ? `@${tag.name}\n${body}` : body;
}

/** Road distance / drive time from the truck to the trip's destination. */
export interface Remaining {
  km: number;
  sec: number;
  /** Destination as the customer writes it ("AL BAHA"). */
  to: string;
  /** Straight-line guess because routing was unavailable. */
  approx: boolean;
}

export interface QuickContext {
  trip: OperatorTripDetail;
  phase: TripPhase;
  f: Formatters;
  position: { lat: number; lng: number } | null;
  remaining: Remaining | null;
  /** The customer tracking link, ending status messages when there is one. */
  trackingUrl?: string | null;
  /** Assignment message only: who to @tag. */
  tag?: TagPerson | null;
}

/** A stop as a short place code for the route line ("RUH"), else its name. */
export function placeCode(s: Stop | undefined, i: number): string {
  const code = s?.location?.code?.trim();
  return (code || s?.location?.city?.trim() || stopName(s, i)).toUpperCase();
}

/** "5 HRS 45 MIN", "40 MIN". */
export function hoursText(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h === 0) return `${mm} MIN`;
  return mm ? `${h} HRS ${mm} MIN` : `${h} HRS`;
}

/** Average truck speed for the straight-line guess when routing is down. */
const FALLBACK_KMH = 70;
/** Straight line → road distance, roughly. */
const ROAD_FACTOR = 1.25;
/**
 * The router times a car; a loaded truck averages less. Same cap as the
 * customer tracking page (backend `customerTracking.ts`), so the ETA in the
 * status message matches what the customer's link shows.
 */
const TRUCK_MAX_AVG_KMH = 80;
const truckDriveSeconds = (meters: number, providerSec: number) => Math.max(providerSec, meters / (TRUCK_MAX_AVG_KMH / 3.6));

/** Road distance and truck drive time from a position to a place; a straight-line guess when routing is down. */
export async function remainingTo(from: { lat: number; lng: number }, to: { lat: number; lng: number }, toName: string): Promise<Remaining> {
  const r = await operatorService.routeEstimate(from, to).catch(() => null);
  if (r) return { km: r.distanceMeters / 1000, sec: truckDriveSeconds(r.distanceMeters, r.durationSeconds), to: toName, approx: false };
  const km = haversineKm(from, to) * ROAD_FACTOR;
  return { km, sec: (km / FALLBACK_KMH) * 3600, to: toName, approx: true };
}

/**
 * Where the truck is heading to end this leg: the last stop, or for a round
 * trip on its way out the turn-around point (Jeddah, not back in Riyadh).
 */
export function legDestinationStop(t: OperatorTripDetail): { stop: Stop; index: number } | null {
  const stops = sortedStops(t);
  if (stops.length === 0) return null;
  const legs = tripLegsOf(t);
  const dest = legs.round && legs.currentLeg !== 2 ? legs.outbound[legs.outbound.length - 1] : stops[stops.length - 1];
  return { stop: dest, index: stops.indexOf(dest) };
}

/** Where the truck is heading — that stop's position and the name customers use ("AL BAHA"). */
export function destinationOf(t: OperatorTripDetail): { lat: number; lng: number; name: string } | null {
  const target = legDestinationStop(t);
  const dest = target?.stop;
  if (!dest || !Number.isFinite(dest.location_lat) || (!dest.location_lat && !dest.location_lng)) return null;
  return { lat: dest.location_lat, lng: dest.location_lng, name: (dest.location?.city || stopName(dest, target!.index)).toUpperCase() };
}

/** Great-circle distance in km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Truck class as the customer knows it ("10 TON"): the quotation's, the trip's, or the 3PL truck's. */
export function vehicleClassOf(t: OperatorTripDetail): string | null {
  return t.vehicle_type || t.rateCard?.vehicle_type || (t.is_third_party ? t.third_party_vehicle_type : null) || null;
}

/**
 * A trip as the shared WhatsApp status message reads it. `remaining` is the live
 * road distance / drive time to the destination, when the truck has a position.
 */
export function statusTripOf(
  trip: OperatorTripDetail,
  { phase, f, remaining, trackingUrl, position }: { phase: TripPhase; f: Formatters; remaining: Remaining | null; trackingUrl?: string | null; position?: { lat: number; lng: number } | null },
  now = Date.now(),
): StatusTrip {
  const stops = sortedStops(trip);
  const last = stops.length - 1;
  const driver = trip.is_third_party
    ? trip.third_party_driver_name
    : trip.driver ? `${trip.driver.first_name} ${trip.driver.last_name}`.trim() : null;
  // Due time of where the truck is heading now (a round trip's way out ends at the turn-around point).
  const lastPlanned = legDestinationStop(trip)?.stop.planned_arrival || stops[last]?.planned_arrival || trip.planned_end || null;
  let eta: StatusTrip['eta'] = null;
  // Reached a stop and still there → "Status: Arrived at JEDDAH · 09:36", no ETA (owner, 22 Dec, SHIPA).
  const nextIdx = stops.findIndex((s) => !s.actual_arrival);
  const nextStop = nextIdx >= 0 ? stops[nextIdx] : null;
  const kmToNext = position && nextStop && nextStop.location_lat != null && nextStop.location_lng != null
    ? haversineKm(position, { lat: nextStop.location_lat, lng: nextStop.location_lng }) : null;
  const standing = phase === 'active' ? truckStandingAt(stops.map((s, i) => ({ ...s, name: stopName(s, i) })), kmToNext) : null;
  const arrivedAt = standing ? { place: customerPlaceName(standing.stop.name), time: f.smart(standing.at) } : null;
  if (phase === 'active' && remaining && !arrivedAt) {
    const arrival = new Date(now + remaining.sec * 1000);
    const lateMin = lastPlanned ? Math.round((arrival.getTime() - new Date(lastPlanned).getTime()) / 60000) : null;
    eta = {
      time: f.smart(arrival.toISOString()),
      inText: formatDuration(remaining.sec),
      minutes: Math.round(remaining.sec / 60),
      kmLeft: remaining.approx ? null : remaining.km,
      to: remaining.to,
      late: lateMin != null && lateMin > ON_TIME_GRACE_MIN ? `${formatDuration(lateMin * 60)} late` : null,
    };
  }
  // A round trip reads as its way out (RIYADH → JEDDAH), not first → last stop (RIYADH → RIYADH).
  const legs = tripLegsOf(trip);
  const outEnd = legs.round ? stops.indexOf(legs.outbound[legs.outbound.length - 1]) : last;
  return {
    from: last >= 0 ? placeCode(stops[0], 0) : null,
    to: outEnd >= 0 ? placeCode(stops[outEnd], outEnd) : null,
    local: outEnd > 0 && sameCity(stops[0], stops[outEnd]),
    vehicleClass: vehicleClassOf(trip),
    lineType: lineType(trip),
    driverName: driver,
    driverPhone: trip.is_third_party ? trip.third_party_driver_phone : trip.driver?.phone_primary,
    plate: trip.is_third_party ? trip.third_party_vehicle_plate : trip.vehicle?.plate_number,
    status: trip.status,
    setNo: trip.set_no ?? null,
    startsAt: trip.planned_start ? f.dayTime(trip.planned_start) : null,
    eta,
    arrivedAt,
    plannedArrival: lastPlanned ? f.smart(lastPlanned) : null,
    deliveredAt: trip.actual_end ? f.smart(trip.actual_end) : null,
    trackingUrl: trackingUrl ?? null,
  };
}

/** The trip's status message for a customer: their name on top, the billing line while it hasn't started. */
export function statusMessageOf(trip: OperatorTripDetail, ctx: { phase: TripPhase; f: Formatters; remaining: Remaining | null; trackingUrl?: string | null; position?: { lat: number; lng: number } | null }): string {
  return formatTripStatusMessage(statusTripOf(trip, ctx), {
    tag: trip.customer?.name,
    billing: ctx.phase === 'planned' ? (isMonthly(trip) ? 'MONTHLY' : 'EXTRA') : null,
  });
}

/** Both stops in the same city — the route then reads "RUH>>>RUH(LOCAL)". */
function sameCity(a: Stop | undefined, b: Stop | undefined): boolean {
  const key = (s: Stop | undefined) => (s?.location?.city || s?.location?.code || '').trim().toLowerCase();
  return !!key(a) && key(a) === key(b);
}

/**
 * The reply in the customer's group once a truck is assigned, in the operators' own format:
 *   @Taha / *(MONTHLY VEHICLE)*
 *   1. KHA>>>NAJ 05 TON (ROUND TRIP)
 *   Driver Name # SHAHBAZ / Number # +966 51 078 5259 / Truck no # DRA-6487
 *   WITH TAILGATE (when the truck has one) · the tracking link
 */
function assignmentMessage(trip: OperatorTripDetail, trackingUrl: string | null | undefined, tag: TagPerson | null | undefined, f: Formatters): string {
  // The one shared format (@mercon/shared-types statusMessage): the dispatch layout.
  const t = statusTripOf(trip, { phase: 'planned', f, remaining: null, trackingUrl });
  const notes = !trip.is_third_party && trip.vehicle?.has_tailgate ? ['WITH TAILGATE'] : null;
  return formatTripStatusMessage({ ...t, notes }, { tag: tag?.name ?? null, billing: isMonthly(trip) ? 'MONTHLY' : 'EXTRA', brief: true });
}

/** The message for a quick send — every line the operator can still edit before sending. */
export function quickMessage(kind: QuickKind, { trip, phase, f, position, remaining, trackingUrl, tag }: QuickContext): string {
  if (kind === 'assignment') return assignmentMessage(trip, trackingUrl, tag, f);
  const stops = sortedStops(trip);
  const nextIdx = stops.findIndex((s) => !s.actual_arrival);
  const next = nextIdx >= 0 ? stops[nextIdx] : null;
  const ref = trip.ref_id || trip.id.slice(0, 8);
  const truck = trip.is_third_party ? trip.third_party_vehicle_plate : trip.vehicle?.plate_number;
  const driver = trip.is_third_party
    ? trip.third_party_driver_name
    : trip.driver ? `${trip.driver.first_name} ${trip.driver.last_name}`.trim() : null;
  const who = [truck ? `Truck ${truck}` : '', driver ? `Driver ${driver}` : ''].filter(Boolean).join(' · ');
  const lines: string[] = [];

  if (kind === 'status' || kind === 'eta') {
    // One format everywhere (@mercon/shared-types statusMessage) — the live link carries the rest.
    return statusMessageOf(trip, { phase, f, remaining, trackingUrl, position });
  } else if (kind === 'location') {
    lines.push(`*${ref} · Truck location*`);
    if (position) lines.push(mapsLink(position.lat, position.lng));
    else lines.push('Live location not available right now');
    if (next) lines.push(`On the way to ${stopName(next, nextIdx)}`);
    if (who) lines.push(who);
  } else {
    lines.push(`*${ref} · Delay notice*`);
    const reported = stops.find((s) => s.delay_reason || s.delay_note);
    lines.push(reported ? `Reason: ${delayText(reported)}` : 'Reason: [reason]');
    // The new ETA from the truck's position when we have it, so there is no "[time]" to fill in by hand.
    const eta = remaining ? f.time(new Date(Date.now() + remaining.sec * 1000).toISOString()) : null;
    if (next) lines.push(`Next stop: ${stopName(next, nextIdx)} · new ETA ${eta ? `${remaining?.approx ? 'about ' : ''}${eta}` : '[time]'}`);
    if (who) lines.push(who);
    if (trackingUrl) lines.push('', `Track live: ${trackingUrl}`);
  }
  return lines.join('\n');
}

// ── Activity log ──────────────────────────────────────────────────────────────

export type ActivityStep = { label: string; time: string | null; done: boolean; tone?: Tone; at: number | null };

/**
 * The trip's activity: created, started, each stop (arrived, delay, left), and
 * from the GPS history every stop and break on the way with how long it took
 * (the API's trip overview `halts`), in time order.
 */
export function activitySteps(t: OperatorTripDetail, f: Formatters, halts?: TripHalt[] | null): ActivityStep[] {
  const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : null);
  const steps: ActivityStep[] = [
    { label: 'Trip created', time: f.dateTime(t.createdAt) || null, done: true, at: ms(t.createdAt) },
  ];
  if (t.actual_start) steps.push({ label: 'Trip started', time: f.dateTime(t.actual_start), done: true, at: ms(t.actual_start) });
  const names = new Map<string, string>();
  sortedStops(t).forEach((s, i) => {
    const name = stopName(s, i);
    names.set(s.id, name);
    steps.push({
      label: s.actual_arrival ? `Arrived at ${name}` : `Planned arrival at ${name}`,
      // A stop with no planned time says so, instead of a blank line under its name.
      time: f.dateTime(s.actual_arrival || s.planned_arrival) || (t.status === 'Cancelled' ? null : 'No time set · Edit trip to add it'),
      done: !!s.actual_arrival,
      at: ms(s.actual_arrival),
    });
    if (s.delay_reason || s.delay_note) {
      steps.push({ label: `Delay at ${name}: ${delayText(s)}`, time: f.dateTime(s.delay_logged_at) || null, done: true, tone: 'red', at: ms(s.delay_logged_at) });
    }
    if (s.actual_departure) steps.push({ label: `Left ${name}`, time: f.dateTime(s.actual_departure), done: true, at: ms(s.actual_departure) });
  });
  if (t.status === 'Cancelled') steps.push({ label: 'Trip cancelled', time: f.dateTime(t.updatedAt) || null, done: true, tone: 'gray', at: ms(t.updatedAt) });
  else steps.push({
    label: t.status === 'Completed' || t.status === 'Invoiced' ? 'Trip completed' : 'Expected finish',
    time: f.dateTime(t.actual_end || t.planned_end) || null,
    done: t.status === 'Completed' || t.status === 'Invoiced',
    at: t.status === 'Completed' || t.status === 'Invoiced' ? ms(t.actual_end) : null,
  });
  const fromGps: ActivityStep[] = (halts ?? []).map((h) => ({
    label: haltActivityLabel(h, h.stop_id ? names.get(h.stop_id) : null),
    time: `${f.dateTime(h.from)} – ${h.ongoing ? 'now' : f.time(h.to)}`,
    done: true,
    tone: h.kind === 'break' ? (h.ongoing ? 'amber' : 'gray') : undefined,
    at: ms(h.from),
  }));
  return insertByTime(steps, fromGps);
}

// ── Stop timing & photo geotags ───────────────────────────────────────────────

/** "40 m", "1.2 km", "18 km". */
export function metersText(m: number): string {
  if (m < 1000) return `${Math.max(1, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** The trip as the transit-time rules read it (shared-types tripTransit). */
export function transitTripOf(trip: OperatorTripDetail) {
  return {
    rate_category: trip.rate_category ?? null,
    planned_start: trip.planned_start ?? null,
    actual_start: trip.actual_start ?? null,
    given_tt_min: trip.given_tt_min ?? null,
    stops: (trip.stops ?? []).filter((s) => !(s as { deletedAt?: string | null }).deletedAt),
  };
}

/** Where a stop sits in the transit-time plan: its role, when it is expected, how it went. */
function planFor(trip: OperatorTripDetail, st: Stop) {
  const t = transitTripOf(trip);
  const i = routeStops(t.stops).findIndex((x) => x.id === st.id);
  if (i < 0) return null;
  const plan = transitPlan(t);
  return { t, i, plan, p: plan[i], v: stopVerdict(t, i, Date.now(), plan) };
}

/**
 * When a stop is expected, for "due …" / "expected …" text: the loading at its booked time, the
 * leg's last stop at leaving the loading + the TT, a stop in between on pace (shared-types
 * tripTransit). Null with nothing planned.
 */
export function stopDueIso(trip: OperatorTripDetail, st: Stop): string | null {
  return planFor(trip, st)?.p?.due?.toISOString() ?? null;
}

/**
 * A stop against the transit time: a deadline (the loading, the leg's last stop) is late past the
 * grace; a stop in between is only behind pace (TestFlight 14 Nov, TRP-0344). Also its time there,
 * and when it was due when that isn't its booked time.
 */
export function stopTiming(trip: OperatorTripDetail, st: Stop) {
  const x = planFor(trip, st);
  const role = x?.p?.role ?? 'pace';
  const minutes = st.actual_arrival && x?.v.due ? x.v.minutes : null;
  const due = x?.p?.due ?? null;
  const movedDue = due && (!st.planned_arrival || Math.abs(due.getTime() - new Date(st.planned_arrival).getTime()) >= 60_000) ? due.toISOString() : null;
  const dwell = st.actual_arrival && st.actual_departure
    ? Math.max(0, Math.round((new Date(st.actual_departure).getTime() - new Date(st.actual_arrival).getTime()) / 60000))
    : null;
  const ttFrom = x?.p ? transitLegs(x.t).find((L) => L.leg === x.p!.leg)?.ttFrom ?? null : null;
  return {
    role,
    /** Where the leg's TT came from: its planned times, the customer's saved TT, or the way out's. */
    ttFrom,
    /** Minutes past due at a deadline (negative = early); null for a stop in between. */
    late: role === 'pace' ? null : minutes,
    /** Minutes behind pace at a stop in between (negative = ahead). */
    behind: role === 'pace' ? minutes : null,
    due: due?.toISOString() ?? null,
    dwell,
    movedDue,
  };
}

/**
 * The arrival at the leg's last stop from the truck's position: when the GPS was taken + the drive
 * left from there. Null without a recent GPS or a drive time.
 */
export function liveArrivalOf(trip: OperatorTripDetail, gps: { fresh: boolean; recorded_at: string } | null | undefined, remaining: Remaining | null, now = Date.now()): LiveArrival | null {
  const target = legDestinationStop(trip)?.stop;
  const taken = gps?.fresh ? Date.parse(gps.recorded_at) : NaN;
  // A spot nobody could place says nothing about the road left.
  if (!target || target.actual_arrival || target.location_coordinate_precision === 'UNKNOWN' || !remaining || !Number.isFinite(taken)) return null;
  // The stop on a guessed spot (city middle) is about right, never exact.
  const approx = remaining.approx || target.location_coordinate_precision !== 'EXACT';
  return { stopId: target.id, at: Math.max(now, taken + remaining.sec * 1000), approx };
}

/** Where the truck ends its leg, for the leg's last stop not reached yet — the rule is in `stopProjection.ts`. */
export const stopProjection = (trip: OperatorTripDetail, st: Stop, live: LiveArrival | null = null, now = Date.now()): StopProjection | null =>
  projectStop(transitTripOf(trip), st.id, live, now);

/** The projection's line: "Projected ~19:05 · on time · live", or that its time is over. */
export function projectionLine(p: StopProjection, f: Pick<Formatters, 'smart'>): { text: string; tone: 'good' | 'warn' | 'bad' } {
  const late = p.lateMin > ON_TIME_GRACE_MIN;
  if (p.passed) return { text: `Was projected ${f.smart(p.projected)} · not arrived yet`, tone: late ? 'bad' : 'warn' };
  return { text: `Projected ${p.approx ? '~' : ''}${f.smart(p.projected)} · ${late ? `${minutesText(p.lateMin)} late` : 'on time'}${p.live ? ' · live' : ''}`, tone: late ? 'bad' : 'good' };
}

/** A finished trip against its TT: "Completed · 1 h over TT" (TestFlight 11 Nov, TRP-0214). */
export function tripOverTT(trip: OperatorTripDetail) {
  return tripTransitVerdict(transitTripOf(trip));
}

/** "22 min", "1 h 05 min". */
export function minutesText(min: number): string {
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** A place a driver photo was taken at (its geotag) — offered as the stop's pin. */
export interface PhotoPin {
  id: string;
  lat: number;
  lng: number;
  captured_at: string;
  label: string;
}

/** The geotagged photos taken at a stop, oldest first. */
export function photoPinsForStop(updates: DriverUpdate[], stopId: string): PhotoPin[] {
  const out: PhotoPin[] = [];
  for (const u of updates) {
    if (u.stop?.id !== stopId) continue;
    for (const m of u.items) {
      if (m.gps && m.kind !== 'video') out.push({ id: m.id, lat: m.gps.lat, lng: m.gps.lng, captured_at: m.captured_at, label: updateTitle(u) });
    }
  }
  return out.sort((a, b) => a.captured_at.localeCompare(b.captured_at));
}

/** Distance from a stop's current pin to a point, or null when the stop has no pin. */
export function distanceFromStop(st: Pick<Stop, 'location_lat' | 'location_lng'>, p: { lat: number; lng: number }): number | null {
  if (!Number.isFinite(st.location_lat) || !(st.location_lat || st.location_lng)) return null;
  return haversineKm({ lat: st.location_lat, lng: st.location_lng }, p) * 1000;
}

/** A driver's-log send this close to a stop counts as the truck being there. */
const LOG_NEAR_STOP_KM = 25;

/**
 * How far along the stops the truck has got. A stop is passed when it has a
 * time, when a later stop has one, or — on a customer-app trip, where the driver
 * only sends screenshots — when a driver's-log send was made at it (made into
 * that stop, or its GPS within 25 km, walking the sends in time order so a
 * round trip's start and end at the same city aren't mixed up; a send never
 * moves on to a stop at the same place as the one already reached).
 * TestFlight 21 Oct: "it should also update the stops, which stop has been covered" —
 * the list kept "Next" on stop 1 while the driver was already at the drop-off.
 */
export function stopProgress(stops: Stop[], log: Pick<TripLogEntry, 'at' | 'gps' | 'place' | 'stop_id'>[]): {
  /** Index of the furthest stop passed, -1 for none. */
  last: number;
  /** Stops passed on the driver's log's word only (no time recorded): when and where it was sent. */
  fromLog: Map<string, { at: string; place: string | null }>;
} {
  let last = -1;
  stops.forEach((st, i) => { if (st.actual_arrival || st.actual_departure) last = i; });
  const fromLog = new Map<string, { at: string; place: string | null }>();
  let walked = -1;
  for (const e of [...log].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    let hit = e.stop_id ? stops.findIndex((st) => st.id === e.stop_id) : -1;
    if (hit < 0 && e.gps) {
      const gps = e.gps;
      const near = (st: Stop | undefined, p: { lat: number; lng: number }) => !!st && Number.isFinite(st.location_lat) && Number.isFinite(st.location_lng)
        && !!(st.location_lat || st.location_lng) && haversineKm(p, { lat: st.location_lat, lng: st.location_lng }) <= LOG_NEAR_STOP_KM;
      hit = stops.findIndex((st, i) => i > walked && near(st, gps));
      // A send at the stop it's already at says nothing about the next one there too
      // (a drop-off then loading at one place, or a short trip inside one city).
      const at = stops[walked];
      if (hit >= 0 && at && near(at, { lat: stops[hit].location_lat, lng: stops[hit].location_lng })) hit = -1;
    }
    if (hit < 0) continue;
    walked = Math.max(walked, hit);
    if (!stops[hit].actual_arrival && !fromLog.has(stops[hit].id)) fromLog.set(stops[hit].id, { at: e.at, place: e.place });
  }
  return { last: Math.max(last, walked), fromLog };
}

/** stopProgress for a trip, from its stops and its driver's log, plus the stop it is heading to (-1 when none). */
export function tripStopProgress(t: OperatorTripDetail) {
  const stops = sortedStops(t);
  const p = stopProgress(stops, tripLogEntries(t.documents ?? []));
  return { ...p, next: p.last + 1 < stops.length ? p.last + 1 : -1 };
}

/**
 * The latest time the driver showed something: their last screenshot / photo
 * send, or the last stop time on the trip, whichever is later (never after now).
 * Confirm delivery suggests it as the trip's end (TestFlight 4 Nov, TRP-0136).
 */
export function lastDriverTimeOf(trip: OperatorTripDetail, now = Date.now()): { at: string; kind: 'screenshot' | 'stop'; what: string | null } | null {
  const stops = sortedStops(trip);
  let best: { ms: number; kind: 'screenshot' | 'stop'; what: string | null } | null = null;
  const consider = (iso: string | null | undefined, kind: 'screenshot' | 'stop', what: string | null) => {
    const ms = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(ms) || ms > now) return;
    // A screenshot and its own stop time a minute apart: call it the screenshot.
    if (!best || ms > best.ms + (kind === 'stop' && best.kind === 'screenshot' ? 60_000 : 0)) best = { ms, kind, what };
  };
  for (const e of tripLogEntries(trip.documents ?? [])) {
    const st = e.stop_id ? stops.find((s) => s.id === e.stop_id) : undefined;
    const what = st ? (/drop|deliver/i.test(st.stop_type ?? '') ? 'Offload' : 'Load') : e.place ? `near ${e.place}` : null;
    consider(e.at, 'screenshot', what);
  }
  stops.forEach((s, i) => {
    consider(s.actual_departure, 'stop', stopName(s, i));
    consider(s.actual_arrival, 'stop', stopName(s, i));
  });
  const b = best as { ms: number; kind: 'screenshot' | 'stop'; what: string | null } | null;
  return b ? { at: new Date(b.ms).toISOString(), kind: b.kind, what: b.what } : null;
}

/** A driver time with what it was: a stop tap, or a screenshot / photo send (and its stop). */
export interface DriverTime { at: string; kind: 'screenshot' | 'stop'; what: string | null }

/** Every time the driver recorded on the trip — stop taps and sends — up to now, in no order. */
export function driverTimesOf(trip: OperatorTripDetail, now = Date.now()): DriverTime[] {
  const stops = sortedStops(trip);
  const out: DriverTime[] = [];
  const add = (iso: string | null | undefined, kind: DriverTime['kind'], what: string | null) => {
    const ms = iso ? Date.parse(iso) : NaN;
    if (Number.isFinite(ms) && ms <= now) out.push({ at: new Date(ms).toISOString(), kind, what });
  };
  for (const e of tripLogEntries(trip.documents ?? [])) {
    const i = e.stop_id ? stops.findIndex((s) => s.id === e.stop_id) : -1;
    add(e.at, 'screenshot', i >= 0 ? stopName(stops[i], i) : e.place ? `near ${e.place}` : null);
  }
  stops.forEach((s, i) => {
    add(s.actual_arrival, 'stop', stopName(s, i));
    add(s.actual_departure, 'stop', stopName(s, i));
  });
  return out;
}

/** A silence this long before the driver's last tap means the trip most likely ended before it. */
export const DRIVER_SILENCE_MS = 3 * 3600_000;

/**
 * The driver's last time before a long silence: they stopped sending, then
 * tapped the last stop / Finish hours later because they forgot to close the
 * trip (TRP-0509: offload 3 at 15 Dec 17:19, then "Riyadh" 16 Dec 13:53). The
 * end time sheet suggests it as the real end. Null when there is no such gap.
 */
export function beforeSilenceOf(trip: OperatorTripDetail, now = Date.now()): (DriverTime & { gapMs: number }) | null {
  const g = silenceBeforeLast(driverTimesOf(trip, now), DRIVER_SILENCE_MS);
  return g ? { ...g.before, gapMs: g.gapMs } : null;
}
