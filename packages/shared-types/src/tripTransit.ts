/**
 * Transit time (TT): one rule for every screen, report and alert.
 *
 * The owner, 15 Nov: the TT the operator sets is the promise to the customer, from leaving the
 * loading place to reaching the leg's last stop (JD / iMile judge exactly that). So:
 *
 *  - A leg is the way out (its first stop, the loading, to its last stop) and, on a round trip,
 *    the way back. A 10 / 12 hours duty has no legs (its clock is `dutyEndsAt`).
 *  - The leg's TT is its last stop's planned arrival minus its loading's planned time (what Create
 *    trip and Edit trip save). Nothing else sets it: no map estimate, no stop times in between.
 *  - Only the leg's LAST stop has a deadline: the departure from the loading + the TT. A truck
 *    that loads late and drives the TT is on time; one that loads early is due early too, not at
 *    its booked time (TestFlight 20 Dec, TRP-0608: "TT is 9:30 hours, left 18:56, due should be
 *    4:26, late by 3:17 hours" — the booked 09:00 had made it look on time).
 *  - The loading itself is due at its booked time.
 *  - A stop in between has a PACE, not a deadline: the TT, less 30 min at each stop in between,
 *    split over the road in proportion to the distance (the map's hours are wrong for a truck, its
 *    proportions are not). It says when to expect the truck there and nothing else: no "late", no
 *    "behind", and it never marks the trip Delayed (TestFlight 27 Dec, TRP-0732: "don't show the tt
 *    late of extra stop if tt not mentioned for that"). TestFlight 14 Nov,
 *    TRP-0344: "the TT given for the whole trip was 14 hours, in between stops no time was
 *    mentioned, but it shows due … which will show delay".
 *  - The leg's last stop is projected from the stops in between; past the TT it is a DELAY CHANCE,
 *    said at the last stop ("if to the final stop projected tt becomes more than 6, show delay
 *    chance"). The trip is late once the last stop's due time has really passed.
 *  - The way back starts when the truck really leaves the turning point: when the offload there has a
 *    later "Left" than the return loading (its two stops at one place, saved the other way round),
 *    the later one counts (owner 22 Dec: left Najran 07:57, + TT 5 h, due 12:57 — not from 04:56).
 *  - A leg with no planned times of its own takes its TT from `given_tt_min` (the customer's saved
 *    TT for that route), else, on the way back of a round trip between the same two places, from
 *    the way out's TT (TestFlight 16 Dec, TRP-0521: "TT was 3 hours .. it took 3.1 hour .. still
 *    not showing delay" — the return stops had no planned time, so there was nothing to judge by).
 *  - Late means more than TRANSIT_GRACE_MIN past due, everywhere.
 *  - A finished leg took from leaving the loading (else arriving there) to reaching its last stop;
 *    over the TT by more than the grace, the trip was "completed with delay" (TestFlight 11 Nov).
 */
import { haversineKm } from './fleetRules';
import { isDutyCategory } from './tripRoute';

/** Minutes past due before anything counts as late — one number for every screen and alert. */
export const TRANSIT_GRACE_MIN = 15;
/** Time allowed at each stop in between when the TT is split over the road. */
export const STOP_ALLOWANCE_MIN = 30;

type When = Date | string | null | undefined;

export interface TransitStop {
  id?: string;
  stop_sequence?: number | null;
  stop_type?: string | null;
  leg_index?: number | null;
  planned_arrival?: When;
  actual_arrival?: When;
  actual_departure?: When;
  location_lat?: number | null;
  location_lng?: number | null;
  location_name?: string | null;
  /** A Location row; its lat / lng (and name) are used when the stop has none of its own. */
  location?: object | null;
}

export interface TransitTrip {
  stops?: TransitStop[] | null;
  rate_category?: string | null;
  planned_start?: When;
  actual_start?: When;
  /** A leg's TT, minutes, for when its stops have no planned times (the customer's saved TT): 0 the way out, 1 the way back. */
  given_tt_min?: Partial<Record<0 | 1, number | null>> | null;
}

export type TransitRole = 'load' | 'pace' | 'deadline';

export interface StopPlan {
  /** Index in the trip's stops, in route order. */
  index: number;
  leg: 0 | 1;
  role: TransitRole;
  /** When it is expected: due (load / deadline) or on pace (stop in between). Null with no TT. */
  due: Date | null;
  /** Its own booked time, if any. */
  booked: Date | null;
}

export interface LegPlan {
  leg: 0 | 1;
  /** Indexes into the trip's stops, in route order. */
  indexes: number[];
  /** The leg's TT in minutes, or null when there is none (see ttFrom). */
  ttMin: number | null;
  /** Where the TT came from: the leg's planned times, the customer's saved TT, or the way out's (way back only). */
  ttFrom: 'planned' | 'saved' | 'way_out' | null;
  /** When the leg really started: leaving the loading, else arriving there (else the trip's start, way out). */
  startedAt: Date | null;
  /** Reached its last stop. */
  arrivedAt: Date | null;
  /** Start → last stop, minutes, once both happened. */
  actualMin: number | null;
}

const ms = (v: When): number | null => {
  if (!v) return null;
  const t = (v instanceof Date ? v : new Date(v)).getTime();
  return Number.isNaN(t) ? null : t;
};
const MIN = 60_000;
const at = (t: number | null) => (t == null ? null : new Date(t));

/** The stops in route order. */
export function routeStops<S extends TransitStop>(stops: S[] | null | undefined): S[] {
  return [...(stops ?? [])].map((s, i) => ({ s, k: s.stop_sequence ?? i })).sort((a, b) => a.k - b.k).map((x) => x.s);
}

function pointOf(s: TransitStop) {
  const loc = (s.location ?? null) as { lat?: number | null; lng?: number | null } | null;
  const lat = s.location_lat ?? loc?.lat;
  const lng = s.location_lng ?? loc?.lng;
  return lat != null && lng != null && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
}

const nameOf = (s: TransitStop) => {
  const loc = (s.location ?? null) as { name?: string | null } | null;
  return (s.location_name || loc?.name || '').replace(/\[RETURN:.*?\]/gi, '').trim().toLowerCase().replace(/\s+/g, ' ');
};
/** Two stops at the same place: pins under 2 km apart, else the same name. */
function sameEnds(a: TransitStop | undefined, b: TransitStop | undefined): boolean {
  if (!a || !b) return false;
  const pa = pointOf(a);
  const pb = pointOf(b);
  if (pa && pb) return haversineKm(pa, pb) < 2;
  const na = nameOf(a);
  return !!na && na === nameOf(b);
}

/** The legs of a trip: the way out, and the way back on a round trip. None for a 10 / 12 h duty. */
export function transitLegs(trip: TransitTrip): LegPlan[] {
  if (isDutyCategory(trip.rate_category)) return [];
  const st = routeStops(trip.stops);
  const legs: LegPlan[] = [];
  for (const leg of [0, 1] as const) {
    const indexes = st.map((s, i) => ((s.leg_index ?? 0) === leg ? i : -1)).filter((i) => i >= 0);
    if (indexes.length < 2) continue;
    const first = st[indexes[0]];
    const last = st[indexes[indexes.length - 1]];
    const loadPlanned = ms(first.planned_arrival) ?? (leg === 0 ? ms(trip.planned_start) : null);
    const lastPlanned = ms(last.planned_arrival);
    const plannedTT = loadPlanned != null && lastPlanned != null && lastPlanned > loadPlanned ? Math.round((lastPlanned - loadPlanned) / MIN) : null;
    const given = trip.given_tt_min?.[leg];
    const savedTT = given != null && given > 0 ? Math.round(given) : null;
    const out = leg === 1 ? legs.find((L) => L.leg === 0) : undefined;
    const backTT = out?.ttMin != null && sameEnds(st[out.indexes[out.indexes.length - 1]], first) && sameEnds(st[out.indexes[0]], last) ? out.ttMin : null;
    const ttMin = plannedTT ?? savedTT ?? backTT;
    const ttFrom = plannedTT != null ? 'planned' as const : savedTT != null ? 'saved' as const : backTT != null ? 'way_out' as const : null;
    let startedAt = ms(first.actual_departure) ?? ms(first.actual_arrival) ?? (leg === 0 ? ms(trip.actual_start) : null);
    const arrivedAt = ms(last.actual_arrival);
    const outLast = out ? st[out.indexes[out.indexes.length - 1]] : undefined;
    const outLeft = ms(outLast?.actual_departure);
    if (startedAt != null && outLeft != null && outLeft > startedAt && (arrivedAt == null || outLeft <= arrivedAt) && sameEnds(outLast, first)) startedAt = outLeft;
    const actualMin = startedAt != null && arrivedAt != null && arrivedAt >= startedAt ? Math.round((arrivedAt - startedAt) / MIN) : null;
    legs.push({ leg, indexes, ttMin, ttFrom, startedAt: at(startedAt), arrivedAt: at(arrivedAt), actualMin });
  }
  return legs;
}

/**
 * When each stop is expected. The loading: its booked time. The last stop: the leg's start + the TT
 * (its booked time only while the leg has no start and no TT). A stop in between: on pace — the leg's start (else its booked start)
 * + its share of the TT. Indexes are the trip's stops in route order.
 */
export function transitPlan(trip: TransitTrip): StopPlan[] {
  const st = routeStops(trip.stops);
  const out: StopPlan[] = st.map((s, i) => ({ index: i, leg: ((s.leg_index ?? 0) === 1 ? 1 : 0) as 0 | 1, role: 'pace' as TransitRole, due: null, booked: at(ms(s.planned_arrival)) }));
  for (const L of transitLegs(trip)) {
    const [firstIdx, ...rest] = L.indexes;
    const lastIdx = L.indexes[L.indexes.length - 1];
    const middle = rest.slice(0, -1);
    const first = st[firstIdx];
    const bookedStart = ms(first.planned_arrival) ?? (L.leg === 0 ? ms(trip.planned_start) : null);
    out[firstIdx] = { ...out[firstIdx], role: 'load', due: at(bookedStart) };
    const base = L.startedAt?.getTime() ?? bookedStart;
    const bookedLast = ms(st[lastIdx].planned_arrival);
    const lastDue = base != null && L.ttMin != null ? base + L.ttMin * MIN : bookedLast;
    out[lastIdx] = { ...out[lastIdx], role: 'deadline', due: at(lastDue) };
    if (!middle.length) continue;
    if (base == null || L.ttMin == null) {
      // No TT to pace by: a stop in between keeps its booked time, as a pace only.
      for (const i of middle) out[i] = { ...out[i], role: 'pace', due: out[i].booked };
      continue;
    }
    const drive = Math.max(0, L.ttMin - middle.length * STOP_ALLOWANCE_MIN);
    const shares = roadShares(L.indexes.map((i) => st[i]));
    middle.forEach((i, k) => {
      const share = shares[k + 1];
      out[i] = { ...out[i], role: 'pace', due: new Date(base + (drive * share + k * STOP_ALLOWANCE_MIN) * MIN) };
    });
  }
  return out;
}

/** A live-map trip (API fleetLiveMap): its stops by id and sequence, as the server sends them. */
export interface LiveTransitTrip {
  rate_category?: string | null;
  planned_start?: When;
  actual_start?: When;
  stops: Array<{
    id: string; sequence: number; type?: string | null; leg_index?: number | null;
    planned_arrival?: When; actual_arrival?: When; actual_departure?: When; lat?: number | null; lng?: number | null;
  }>;
}

/** A live-map trip in the shape the TT rules read. */
export function liveTransitTrip(trip: LiveTransitTrip): TransitTrip {
  return {
    rate_category: trip.rate_category ?? null, planned_start: trip.planned_start, actual_start: trip.actual_start ?? null,
    stops: trip.stops.map((s) => ({ id: s.id, stop_sequence: s.sequence, stop_type: s.type ?? null, leg_index: s.leg_index ?? null, planned_arrival: s.planned_arrival, actual_arrival: s.actual_arrival, actual_departure: s.actual_departure, location_lat: s.lat ?? null, location_lng: s.lng ?? null })),
  };
}

/**
 * How late a running trip is, in minutes, by the same rule the server uses to mark it Delayed
 * (API tripDelayMonitor): the next stop against its TT due time (a stop in between through the
 * leg's projected end), else a leg that already finished over its TT, else, on the way out with
 * no plan for the stop, the trip's planned end. Null when none of these says late.
 * TestFlight 20 Dec, TRP-0600: the Delayed list said "7h 45m late" from the way back's booked
 * time while the way back was 29 min over its TT; TRP-0554 showed no time at all.
 */
export function liveTripLateMin(
  trip: LiveTransitTrip & { status?: string | null; planned_end?: When; next_stop_index?: number | null },
  now: number = Date.now(),
): number | null {
  const board = monthlyBoardTransit({ ...liveTransitTrip(trip), status: trip.status ?? null }, now);
  if (board?.late) return board.late.minutes;
  const sorted = [...trip.stops].sort((a, b) => a.sequence - b.sequence);
  const next = trip.next_stop_index != null ? sorted[trip.next_stop_index] ?? null : null;
  const end = ms(trip.planned_end);
  if (next && (next.leg_index ?? 0) === 0 && end != null && !next.planned_arrival) {
    const min = Math.round((now - end) / MIN);
    if (min > TRANSIT_GRACE_MIN) return min;
  }
  return null;
}

/** Minutes a delayed truck is late (liveTripLateMin); null when it is not delayed or nothing says how late. */
export function lateMin(
  u: { trip: (LiveTransitTrip & { phase?: string | null; status?: string | null; planned_end?: When; next_stop_index?: number | null }) | null },
  now: number = Date.now(),
): number | null {
  if (u.trip?.phase !== 'delayed') return null;
  return liveTripLateMin(u.trip, now);
}

/**
 * When a live trip's stop is due by the TT: the loading at its booked time, a leg's last stop at
 * leaving the loading + the TT, a stop in between on pace only (pace: true — never "late" on its own).
 */
export function liveStopDue(trip: LiveTransitTrip, stopId: string): { due: Date; pace: boolean } | null {
  const plan = transitPlan(liveTransitTrip(trip));
  const i = [...trip.stops].sort((a, b) => a.sequence - b.sequence).findIndex((s) => s.id === stopId);
  const p = i >= 0 ? plan[i] : null;
  return p?.due ? { due: p.due, pace: p.role === 'pace' } : null;
}

/**
 * How far along the road each stop of a leg is, 0 at the loading to 1 at the last stop — by the
 * straight-line distance between pins, else evenly when a pin is missing.
 */
export function roadShares(legStops: TransitStop[]): number[] {
  const pts = legStops.map(pointOf);
  const n = legStops.length;
  if (pts.every(Boolean)) {
    const seg = pts.slice(1).map((p, i) => haversineKm(pts[i]!, p!));
    const total = seg.reduce((a, b) => a + b, 0);
    if (total > 1) {
      let run = 0;
      return [0, ...seg.map((d) => (run += d) / total)];
    }
  }
  return legStops.map((_, i) => (n > 1 ? i / (n - 1) : 0));
}

export type StopState = 'on_time' | 'late' | 'early' | 'no_plan' | 'not_yet';

export interface StopVerdict {
  role: TransitRole;
  state: StopState;
  /**
   * Minutes past due (negative = early); null without a due time. For a stop not reached: minutes overdue now.
   * At a stop in between ('pace') it only feeds the projection of the last stop — never show it as lateness.
   */
  minutes: number | null;
  due: Date | null;
}

/**
 * A stop's verdict: a deadline or the loading is late past the grace, a stop in between never is.
 * Not reached yet: overdue counts against now.
 */
export function stopVerdict(trip: TransitTrip, index: number, now: number = Date.now(), plan: StopPlan[] = transitPlan(trip)): StopVerdict {
  const p = plan[index];
  if (!p) return { role: 'pace', state: 'no_plan', minutes: null, due: null };
  const st = routeStops(trip.stops)[index];
  if (!p.due) return { role: p.role, state: 'no_plan', minutes: null, due: null };
  const arrived = ms(st.actual_arrival);
  const when = arrived ?? now;
  const minutes = Math.round((when - p.due.getTime()) / MIN);
  const over = minutes > TRANSIT_GRACE_MIN;
  if (arrived == null) return { role: p.role, state: over && p.role !== 'pace' ? 'late' : 'not_yet', minutes: over ? minutes : null, due: p.due };
  const state: StopState = over ? (p.role === 'pace' ? 'on_time' : 'late') : minutes < -TRANSIT_GRACE_MIN ? 'early' : 'on_time';
  return { role: p.role, state, minutes, due: p.due };
}

export interface LegProjection {
  leg: 0 | 1;
  /** The leg's last stop, index in the trip's stops. */
  lastIndex: number;
  /** When it should reach the last stop going on as it is, and how late that is (≤ 0: on time). */
  projected: Date;
  lateMin: number;
}

/**
 * Once the truck reached a stop in between, where it ends up: its arrival there + what the plan left
 * for the rest of the leg. Null before it reached one, after it reached the last stop, or with no TT.
 */
export function projectLeg(trip: TransitTrip, leg: 0 | 1, plan: StopPlan[] = transitPlan(trip)): LegProjection | null {
  const L = transitLegs(trip).find((x) => x.leg === leg);
  if (!L || L.ttMin == null || L.arrivedAt) return null;
  const st = routeStops(trip.stops);
  const lastIndex = L.indexes[L.indexes.length - 1];
  const lastDue = plan[lastIndex]?.due;
  if (!lastDue) return null;
  const reached = L.indexes.slice(1, -1).filter((i) => ms(st[i].actual_arrival) != null).pop();
  if (reached == null) return null;
  const pace = plan[reached]?.due;
  const arrived = ms(st[reached].actual_arrival);
  if (!pace || arrived == null) return null;
  const projected = arrived + (lastDue.getTime() - pace.getTime());
  return { leg, lastIndex, projected: new Date(projected), lateMin: Math.round((projected - lastDue.getTime()) / MIN) };
}

export interface TripTransitVerdict {
  /** Every leg that has both a TT and an actual time. */
  legs: Array<{ leg: 0 | 1; ttMin: number; actualMin: number; overMin: number }>;
  /** A leg took longer than its TT by more than the grace. */
  delayed: boolean;
  /** The most any leg went over its TT, minutes (0 when none did). */
  overMin: number;
}

/** A trip's finished legs against their TT — "Completed · 1 h over TT" (TestFlight 11 Nov, TRP-0214). */
export function tripTransitVerdict(trip: TransitTrip): TripTransitVerdict {
  const legs = transitLegs(trip)
    .filter((L) => L.ttMin != null && L.actualMin != null)
    .map((L) => ({ leg: L.leg, ttMin: L.ttMin!, actualMin: L.actualMin!, overMin: L.actualMin! - L.ttMin! }));
  const overMin = Math.max(0, ...legs.map((l) => l.overMin));
  return { legs, delayed: overMin > TRANSIT_GRACE_MIN, overMin };
}

/** The way out's TT in minutes (what the driver app and the trips list show), else null. */
export function plannedTTMin(trip: TransitTrip, leg: 0 | 1 = 0): number | null {
  return transitLegs(trip).find((L) => L.leg === leg)?.ttMin ?? null;
}

/**
 * The trip's next stop not reached yet and whether it is overdue now — what a list, a map card or
 * the delay monitor flags. `late`: the deadline ahead has passed — the next stop's own, or, going to a
 * stop in between, the leg's last stop's. `projection`: where the leg ends up; late there, with the
 * deadline still ahead, is only a delay chance.
 */
export function nextStopVerdict(trip: TransitTrip, now: number = Date.now()): {
  index: number; verdict: StopVerdict; projection: LegProjection | null; late: { index: number; minutes: number } | null;
} | null {
  const st = routeStops(trip.stops);
  let reached = -1;
  st.forEach((s, i) => { if (s.actual_arrival || s.actual_departure) reached = i; });
  const index = st.findIndex((s, i) => i > reached && !s.actual_arrival);
  if (index < 0) return null;
  const plan = transitPlan(trip);
  const verdict = stopVerdict(trip, index, now, plan);
  let projection = projectLeg(trip, plan[index].leg, plan);
  const lateAt = (i: number, v: StopVerdict) => (v.state === 'late' && v.minutes != null ? { index: i, minutes: v.minutes } : null);
  if (verdict.role !== 'pace') return { index, verdict, projection, late: lateAt(index, verdict) };
  const L = transitLegs(trip).find((x) => x.leg === plan[index].leg);
  const lastIndex = L ? L.indexes[L.indexes.length - 1] : -1;
  const lastDue = lastIndex >= 0 ? plan[lastIndex]?.due : null;
  // Not at the stop in between yet and already past the time it was expected: the last stop slips by as much.
  if (lastDue && verdict.minutes != null && (!projection || projection.lateMin < verdict.minutes)) {
    projection = { leg: plan[index].leg, lastIndex, projected: new Date(lastDue.getTime() + verdict.minutes * MIN), lateMin: verdict.minutes };
  }
  return { index, verdict, projection, late: lastIndex >= 0 ? lateAt(lastIndex, stopVerdict(trip, lastIndex, now, plan)) : null };
}

/** What the Monthly sets card shows about the transit time (GET /trips/monthly `transit`). */
export interface BoardTransit {
  /** A leg running late right now: which leg (0 way out, 1 way back) and by how many minutes. */
  late: { leg: 0 | 1; minutes: number } | null;
  /** The trip finished over its TT by this many minutes (past the grace) — "completed (delayed)". */
  finished_late_min: number | null;
  /** Not late yet, but the leg's last stop is projected over the TT by this much. Absent: no such sign. */
  chance?: { leg: 0 | 1; minutes: number };
}

/**
 * Late against the transit time, for a roster card (TestFlight 19 Dec: "first leg is delayed ..
 * show it", "trip was delayed, show it as completed (delayed)"). Finished: any leg over its TT.
 * Running: the deadline ahead has passed (`late`), or the leg's end is projected past it (`chance`).
 */
export function monthlyBoardTransit(trip: TransitTrip & { status?: string | null; actual_end?: When }, now: number = Date.now()): BoardTransit | null {
  const finished = trip.status === 'Completed' || trip.status === 'Invoiced';
  if (finished) {
    const v = tripTransitVerdict(trip);
    return v.delayed ? { late: null, finished_late_min: v.overMin } : null;
  }
  if (trip.status === 'Cancelled' || trip.status === 'Draft') return null;
  // A leg already over its TT (it finished late) stays late while the trip goes on.
  const done = tripTransitVerdict(trip).legs.filter((l) => l.overMin > TRANSIT_GRACE_MIN).pop();
  const next = nextStopVerdict(trip, now);
  const leg = next ? transitPlan(trip)[next.index]?.leg ?? 0 : 0;
  let late: BoardTransit['late'] = next && next.verdict.role !== 'load' && next.late ? { leg, minutes: next.late.minutes } : null;
  if (!late && done) late = { leg: done.leg, minutes: done.overMin };
  if (!late && next?.projection && next.projection.lateMin > TRANSIT_GRACE_MIN) {
    return { late: null, finished_late_min: null, chance: { leg, minutes: next.projection.lateMin } };
  }
  return late ? { late, finished_late_min: null } : null;
}

/** Where a trip is on its route, for a roster card (GET /trips/monthly `progress`). */
export interface BoardProgress {
  /** When the truck left its loading (or, with no Left, arrived there). */
  loaded_at: string | null;
  /** The last stop reached, and when (left if it has left, else arrived). */
  last: { name: string; at: string; left: boolean } | null;
  /** The stop it is going to now, its due time by the TT (null with no TT) and its booked time. */
  next: { name: string; due: string | null; booked: string | null; load: boolean } | null;
}

const displayName = (s: TransitStop) => {
  const loc = (s.location ?? null) as { name?: string | null } | null;
  return (loc?.name || s.location_name || '').replace(/\[RETURN:.*?\]/gi, '').trim();
};
const iso = (d: When | Date | null | undefined) => (d ? new Date(d as string | Date).toISOString() : null);

/**
 * Which stop is done, which is next and when it is due (owner 21 Dec, Monthly trips:
 * "give detail .. which stop completed, which stop going, at what time loaded, due time").
 */
export function boardProgress(trip: TransitTrip & { status?: string | null }, now: number = Date.now()): BoardProgress | null {
  if (trip.status === 'Cancelled' || trip.status === 'Draft') return null;
  const st = routeStops(trip.stops);
  if (!st.length) return null;
  const plan = transitPlan(trip);
  const load = st.findIndex((s) => (s.stop_type ?? '').toLowerCase() === 'pickup');
  const ls = load >= 0 ? st[load] : null;
  let reached = -1;
  st.forEach((s, i) => { if (s.actual_arrival || s.actual_departure) reached = i; });
  const last = reached >= 0 ? st[reached] : null;
  const ni = nextStopVerdict(trip, now)?.index ?? -1;
  const next = ni >= 0 ? st[ni] : null;
  return {
    loaded_at: ls ? iso(ls.actual_departure ?? ls.actual_arrival) : null,
    // At the last stop it arrived; "left" there is only the end of the trip.
    last: !last ? null
      : !next ? { name: displayName(last), at: iso(last.actual_arrival ?? last.actual_departure)!, left: false }
      : { name: displayName(last), at: iso(last.actual_departure ?? last.actual_arrival)!, left: !!last.actual_departure },
    next: next
      ? { name: displayName(next), due: iso(plan[ni]?.due), booked: iso(next.planned_arrival), load: (next.stop_type ?? '').toLowerCase() === 'pickup' }
      : null,
  };
}
