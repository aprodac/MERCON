/**
 * Single source of truth for trip route, round-trip detection, stop helpers,
 * timeline construction, and driver workflow state evaluation across MERCON.
 * Shared between backend API server, web dashboard, and mobile app.
 */

export interface TripStopLike {
  id: string;
  trip_id?: string;
  stop_sequence: number;
  leg_index?: number | null;
  stop_type?: string | null;
  location_id?: string | null;
  locationId?: string | null;
  source_label?: string | null;
  location_name?: string | null;
  location_address?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  arrived_at?: Date | string | null;
  departure_time?: Date | string | null;
  planned_arrival?: Date | string | null;
  actual_arrival?: Date | string | null;
  actual_departure?: Date | string | null;
  status?: string | null;
  notes?: string | null;
  location?: {
    id?: string;
    name?: string | null;
    address?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
}

export interface TripLike {
  id?: string | null;
  ref_id?: string | null;
  status?: string | null;
  driver_workflow_state?: string | null;
  origin?: string | null;
  destination?: string | null;
  line_type_name?: string | null;
  line_type?: { name?: string | null } | null;
  rate_category?: string | null;
  quotation_line_type?: string | null;
  trip_type?: string | null;
  stops?: TripStopLike[] | null;
  route_timeline?: unknown[] | null;
  planned_distance?: number | null;
  planned_end?: string | null;
}

export interface TimelineStop {
  id: string;
  typeUrdu: string;
  typeEn: string;
  name: string;
  address: string | null;
  iconType: 'House' | 'MapPin' | 'Route';
  isIntermediate?: boolean;
  isReturnStop?: boolean;
  legIndex?: number;
  stopSequence?: number;
  stopId?: string | null;
  plannedArrival?: Date | string | null;
  actualArrival?: Date | string | null;
  actualDeparture?: Date | string | null;
}

export const DRIVER_WORKFLOW_STATES = [
  'ASSIGNED',
  'GOING_TO_PICKUP',
  'ARRIVED_AT_PICKUP',
  'LOADING',
  'LOADING_COMPLETED',
  'GOING_TO_STOP',
  'ARRIVED_AT_STOP',
  'STOP_VERIFICATION',
  'IN_TRANSIT',
  'ARRIVED_AT_DELIVERY',
  'DELIVERY_VERIFICATION',
  'DELIVERY_COMPLETED',
  'FIRST_DELIVERY_COMPLETED',
  'RETURN_LOADING',
  'RETURN_LOADING_COMPLETED',
  'GOING_TO_RETURN_STOP',
  'ARRIVED_AT_RETURN_STOP',
  'RETURN_STOP_VERIFICATION',
  'IN_TRANSIT_RETURN',
  'ARRIVED_AT_FINAL_DELIVERY',
  'FINAL_DELIVERY_VERIFICATION',
  'RETURN_DELIVERY_COMPLETED',
  'REVIEW_COMPLETE',
  'COMPLETED',
  // Customer-app trip run as a trip log (tripLog.ts): started, screenshots only.
  'TRIP_LOG',
] as const;

export type DriverWorkflowState = (typeof DRIVER_WORKFLOW_STATES)[number];

export const ROUTE_EDITABLE_STATUSES: string[] = ['Draft', 'Scheduled'];
export const STOPS_FROZEN_IN: string[] = ['Completed', 'Invoiced', 'Cancelled'];

export function isRouteEditable(status?: string | null): boolean {
  if (!status) return true;
  return ROUTE_EDITABLE_STATUSES.includes(status);
}

/**
 * Delayed only because it is late to start: nothing reached, never left, the
 * driver hasn't tapped Start. Such a trip is still fully editable (TestFlight
 * feedback: a late trip's Edit page said "on the road" and locked its times).
 */
export function isDelayedNotStarted(trip?: {
  status?: string | null;
  actual_start?: unknown;
  driver_workflow_state?: string | null;
  stops?: Array<{ actual_arrival?: unknown; actual_departure?: unknown }> | null;
} | null): boolean {
  if (!trip || trip.status !== 'Delayed' || trip.actual_start) return false;
  if (trip.driver_workflow_state && trip.driver_workflow_state !== 'ASSIGNED') return false;
  return !(trip.stops ?? []).some((s) => isStopReached(s));
}

/**
 * Delayed, but no stop reached yet: waiting to start, not on the road. Also when
 * the driver tapped Start but hasn't reached the first pickup. The one rule for
 * "Starting late" vs "Late arriving" in every app (the operator app's Trips and
 * Ledger, the web Trip ledger's badge, filters and leg chip). The API's
 * `?status=StartingLate` / `LateOnRoad` filter mirrors it in Prisma
 * (`lateToStartWhere` in tripController).
 */
export function isLateToStart(trip?: {
  status?: string | null;
  actual_start?: unknown;
  driver_workflow_state?: string | null;
  stops?: Array<{ actual_arrival?: unknown; actual_departure?: unknown }> | null;
} | null): boolean {
  if (!trip || trip.status !== 'Delayed') return false;
  const stops = trip.stops ?? [];
  return isDelayedNotStarted(trip) || (stops.length > 0 && !stops.some((s) => isStopReached(s)));
}

/** "Starting late" / "Late arriving" for a Delayed trip, else null. */
export function delayedStatusLabel(trip?: Parameters<typeof isLateToStart>[0]): 'Starting late' | 'Late arriving' | null {
  if (!trip || trip.status !== 'Delayed') return null;
  return isLateToStart(trip) ? 'Starting late' : 'Late arriving';
}

/** Times and every stop can change: Draft / Scheduled, or late but not started. */
export function isTripRouteEditable(trip?: Parameters<typeof isDelayedNotStarted>[0]): boolean {
  return isRouteEditable(trip?.status) || isDelayedNotStarted(trip);
}

export function isRouteLocked(status?: string | null): boolean {
  if (!status) return false;
  return !isRouteEditable(status);
}

/** Statuses where the trip is under way: stops not reached yet can still change. */
export const STOPS_EDITABLE_WHILE_RUNNING: string[] = ['Loading', 'InTransit', 'Delayed'];

export type StopsEditMode = 'full' | 'unreached' | 'locked';

/**
 * How far a trip's stops may be edited: Draft/Scheduled fully, a running trip
 * only the stops it has not reached yet, finished trips not at all.
 */
export function stopsEditMode(status?: string | null): StopsEditMode {
  if (!status || ROUTE_EDITABLE_STATUSES.includes(status)) return 'full';
  if (STOPS_EDITABLE_WHILE_RUNNING.includes(status)) return 'unreached';
  return 'locked';
}

/** A stop is reached once the driver has arrived at (or left) it. */
export function isStopReached(stop?: { actual_arrival?: unknown; actual_departure?: unknown } | null): boolean {
  return !!stop && (!!stop.actual_arrival || !!stop.actual_departure);
}

type StopIdentity = {
  location_id?: string | null;
  locationId?: string | null;
  location_name?: string | null;
  name?: string | null;
  leg_index?: number | null;
};

function stopName(stop: StopIdentity): string {
  return String(stop.location_name ?? stop.name ?? '').trim().toLowerCase();
}

/**
 * Same place on the same leg: by location id when both sides have one, else by
 * name (a stop saved by name only gets a location id when the server resolves it).
 */
export function sameStop(a: StopIdentity, b: StopIdentity): boolean {
  if ((a.leg_index ?? 0) !== (b.leg_index ?? 0)) return false;
  const ia = a.location_id || a.locationId;
  const ib = b.location_id || b.locationId;
  if (ia && ib) return ia === ib;
  const na = stopName(a);
  return !!na && na === stopName(b);
}

export type StopsEditPlan =
  | { ok: true; frozenCount: number; frozenIds: string[] }
  | { ok: false; code: 'ROUTE_LOCKED' | 'STOP_ALREADY_REACHED'; message: string };

/**
 * Checks a proposed full stop list against the stops a trip already has.
 * `frozenIds` are the stops that must be kept untouched (everything up to the
 * last reached stop); the rest of the list may be added, removed or reordered.
 */
export function planStopsEdit(
  status: string | null | undefined,
  existing: Array<StopIdentity & { id: string; stop_sequence: number; actual_arrival?: unknown; actual_departure?: unknown }>,
  incoming: StopIdentity[],
): StopsEditPlan {
  const mode = stopsEditMode(status);
  if (mode === 'locked') {
    return { ok: false, code: 'ROUTE_LOCKED', message: `Trip is in status ${status} — route stops cannot be edited.` };
  }
  if (mode === 'full') return { ok: true, frozenCount: 0, frozenIds: [] };

  const sorted = [...existing].sort((a, b) => a.stop_sequence - b.stop_sequence);
  let lastReached = -1;
  sorted.forEach((s, i) => { if (isStopReached(s)) lastReached = i; });
  const frozen = sorted.slice(0, lastReached + 1);
  for (let i = 0; i < frozen.length; i++) {
    if (!incoming[i] || !sameStop(incoming[i], frozen[i])) {
      return {
        ok: false,
        code: 'STOP_ALREADY_REACHED',
        message: `"${frozen[i].location_name ?? 'A stop'}" has already been reached — it cannot be moved or removed. Only stops not reached yet can change.`,
      };
    }
  }
  return { ok: true, frozenCount: frozen.length, frozenIds: frozen.map((s) => s.id) };
}

export function isRoundTripCategory(category: string): boolean {
  if (!category) return false;
  const c = String(category).toLowerCase().replace(/_/g, ' ').trim();
  return c.includes('round') || c === 'round trip' || c === 'trip/round trip';
}

/**
 * The trip's new kind when an edit takes its way back off, else null (nothing to change). Left as a
 * round trip, the app made a "leg 2" out of the way out's own stops (TestFlight 22 Dec, TRP-0637).
 */
export function kindAfterStopsEdit(category: string | null | undefined, before: StopIdentity[], after: StopIdentity[]): 'SINGLE_TRIP' | null {
  const back = (list: StopIdentity[]) => list.some((s) => Number(s.leg_index ?? 0) > 0);
  return back(before) && !back(after) && !isDutyCategory(category) ? 'SINGLE_TRIP' : null;
}

/**
 * A 10 / 12 hours duty ("10_HRS", "12 hours duty", "10 HRS"): the truck works
 * the hours in one city (Riyadh to Riyadh), loading and offloading as often as
 * the customer needs, so it has no fixed list of stops.
 */
export function isDutyCategory(category?: string | null): boolean {
  if (!category) return false;
  const c = String(category).toLowerCase().replace(/_/g, ' ');
  return /\b1[02]\s*(h|hr|hrs|hours?)\b/.test(c) || /\bduty\b/.test(c);
}

/**
 * A trip's duty category: its own rate_category decides once it has one; the quotation's line type
 * (or another copy) only when it has none. A 10 hours duty edited into Riyadh → Makkah and saved as a
 * single trip is a trip, even though it was priced on a duty quotation (voice note 20 Dec: "edited
 * it to Riyadh to Makkah but the driver's app still shows the Riyadh local screenshot method").
 */
export function tripDutyCategory(own?: string | null, ...fallbacks: Array<string | null | undefined>): string | null {
  if (own && String(own).trim()) return isDutyCategory(own) ? own : null;
  return fallbacks.find((c) => isDutyCategory(c)) ?? null;
}

/**
 * The stops to show for a trip. A 10 / 12 hours duty is booked with placeholder stops (Riyadh →
 * Riyadh) the truck never checks in at; its real stops are the loads / offloads made from the
 * driver's sends ("Riyadh load 1", "offload 1"). Once one has a time, a stop with no time and no
 * send on it is just the plan and is left out — else it sat between the real ones, ticked done on
 * the customer link, as a stray map pin, and as the "next stop" (TestFlight 14 Nov TRP-0252; owner
 * 1 Dec, iMile link "order fully wrong"). Before the first one the plan is all there is, so it
 * stays. Any other trip: every stop. `categories`: the trip's rate category / quotation line type.
 */
export function dutyStopsShown<S extends { id?: string; actual_arrival?: unknown; actual_departure?: unknown }>(
  stops: S[],
  categories: string | null | undefined | Array<string | null | undefined>,
  sentOn?: ReadonlySet<string>,
): S[] {
  const cats = Array.isArray(categories) ? categories : [categories];
  if (!cats.some((c) => isDutyCategory(c))) return stops;
  const timed = (s: S) => s.actual_arrival != null || s.actual_departure != null;
  if (!stops.some(timed)) return stops;
  return stops.filter((s) => timed(s) || (s.id != null && !!sentOn?.has(s.id)));
}

/**
 * Can this stop be taken off a running trip, reached or not? (A stop the driver added twice —
 * TestFlight 22 Dec, TRP-0578.) Not where a leg starts or ends, and a duty keeps at least one.
 * Photos on it, and whether the driver runs the trip as a trip log, are checked by the caller.
 */
export function canRemoveStop(
  trip: { status?: string | null; stops: Array<{ id: string; leg_index?: number | null; stop_sequence?: number | null }> },
  stopId: string,
  duty: boolean,
): boolean {
  if (stopsEditMode(trip.status) === 'locked') return false;
  const sorted = [...trip.stops].sort((a, b) => (a.stop_sequence ?? 0) - (b.stop_sequence ?? 0));
  const stop = sorted.find((s) => s.id === stopId);
  if (!stop) return false;
  if (duty) return sorted.length > 1;
  const leg = sorted.filter((s) => (s.leg_index ?? 0) === (stop.leg_index ?? 0));
  return leg[0].id !== stopId && leg[leg.length - 1].id !== stopId;
}

/**
 * When a 10 / 12 hours duty ends: its real start + its hours once started (TestFlight 9 Nov:
 * "Kashif started at 20:01, 10 hours duty, it should end at 06:01 but shows 08:00" — the
 * planned end was shown). Not started yet: the planned start + its hours, else the planned end.
 */
export function dutyEndsAt(
  trip: { actual_start?: string | Date | null; planned_start?: string | Date | null; planned_end?: string | Date | null },
  hours: number | null | undefined,
): string | null {
  const at = (d: string | Date | null | undefined) => (d ? new Date(d).getTime() : NaN);
  const plus = (ms: number) => new Date(ms + (hours ?? 0) * 3_600_000).toISOString();
  if (hours && Number.isFinite(at(trip.actual_start))) return plus(at(trip.actual_start));
  if (hours && Number.isFinite(at(trip.planned_start))) return plus(at(trip.planned_start));
  return trip.planned_end ? new Date(trip.planned_end).toISOString() : null;
}

/**
 * The hours a trip really takes up, for "is the driver free then?": from its real start
 * (else the planned one) to its real end, else — once started — a duty's start + hours or
 * the planned end moved by as much as the start moved. TestFlight 10 Nov: Safiullah's 10 h
 * duty planned 17:30 started at 06:00 (ends 16:00), yet a 21:00 trip was refused as
 * "booked at 17:30". Times are epoch ms; null without any start.
 */
export function tripWindow(
  t: { planned_start?: string | Date | null; planned_end?: string | Date | null; actual_start?: string | Date | null; actual_end?: string | Date | null; rate_category?: string | null },
  fallbackHours = 8,
): { start: number; end: number } | null {
  const ms = (d: string | Date | null | undefined) => (d ? new Date(d).getTime() : NaN);
  const ps = ms(t.planned_start); const pe = ms(t.planned_end); const as = ms(t.actual_start); const ae = ms(t.actual_end);
  const start = Number.isFinite(as) ? as : ps;
  if (!Number.isFinite(start)) return null;
  if (Number.isFinite(ae)) return { start, end: ae };
  const hours = dutyHours(t.rate_category);
  if (hours) return { start, end: start + hours * 3_600_000 };
  if (Number.isFinite(pe)) return { start, end: Number.isFinite(as) && Number.isFinite(ps) ? pe + (as - ps) : pe };
  return { start, end: start + fallbackHours * 3_600_000 };
}

/** Hours of a duty trip (10 or 12), else null. */
export function dutyHours(category?: string | null): 10 | 12 | null {
  if (!isDutyCategory(category)) return null;
  return /\b12/.test(String(category)) ? 12 : /\b10/.test(String(category)) ? 10 : null;
}

export function isRoundTrip(trip?: Partial<TripLike> | null): boolean {
  if (!trip) return false;

  // Primary signal: an explicit return leg in structured stops.
  if (Array.isArray(trip.stops) && trip.stops.some((s) => (s.leg_index ?? 0) === 1)) {
    return true;
  }

  const lineType = (
    trip.line_type_name ||
    trip.line_type?.name ||
    trip.quotation_line_type ||
    trip.trip_type ||
    trip.rate_category ||
    ''
  ).toLowerCase();
  if (lineType.includes('round')) return true;

  if (trip.destination?.includes('[RETURN:')) return true;
  if (trip.stops?.some((s) => (s.location_name || '').includes('[RETURN:'))) return true;

  // A later Load meant "the way back starts here" only on old trips saved without legs. With legs
  // (every trip since), a Load in between is just a stop where the truck loads more (#8135, and
  // Check stop times' Load stops) — a one-way trip must not turn into a round trip because of it.
  const stops = trip.stops ?? [];
  const hasStructuredLegs = stops.some((s) => s.leg_index !== undefined && s.leg_index !== null);
  const hasSecondPickup = stops.some((s, idx) => idx > 0 && s.stop_type === 'Pickup');
  if (hasSecondPickup && !hasStructuredLegs) return true;

  // Circular round trip: first and last stop are the same place (LEGACY ONLY for trips with no explicit leg_index).
  if (!hasStructuredLegs && stops.length >= 3) {
    const first = (stops[0].location_name || stops[0].location?.name || '').toLowerCase().trim();
    const last = (stops[stops.length - 1].location_name || stops[stops.length - 1].location?.name || '').toLowerCase().trim();
    if (first && last && first === last) return true;
  }

  return false;
}

export function stopLabel(stop: TripStopLike): string {
  return stop.location_name || stop.location?.name || stop.location_address || 'Stop';
}

export function stopAddress(stop: TripStopLike): string | null {
  return stop.location_address || stop.location?.address || null;
}

function rawStopName(s: TripStopLike): string {
  return stopLabel(s) || 'Location';
}

function splitChain(str: string): string[] {
  if (!str || !str.trim()) return [];
  return str
    .split(/\s*(?:→|->|-->)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isChain(str: string): boolean {
  return /→|->|-->/.test(str);
}

function expandStops(stops: TripStopLike[]): string[] {
  const names: string[] = [];
  for (const s of stops) {
    const raw = rawStopName(s);
    const cleaned = raw.replace(/\s*\[RETURN:.*?\]/gi, '').trim();
    if (isChain(cleaned)) {
      names.push(...splitChain(cleaned));
    } else if (cleaned) {
      names.push(cleaned);
    }
  }
  return names;
}

function extractReturnChain(trip: TripLike): string {
  if (trip.destination?.includes('[RETURN:')) {
    const m = trip.destination.match(/\[RETURN:\s*(.*?)\s*\]/i);
    if (m?.[1]) return m[1].trim();
  }
  for (const s of trip.stops ?? []) {
    const raw = s.location_name || s.location?.name || '';
    if (raw.includes('[RETURN:')) {
      const m = raw.match(/\[RETURN:\s*(.*?)\s*\]/i);
      if (m?.[1]) return m[1].trim();
    }
  }
  return '';
}

function buildTimeline(
  outboundNodes: string[],
  returnNodes: string[],
  dbStops?: TripStopLike[],
): TimelineStop[] {
  const result: TimelineStop[] = [];
  let seq = 1;

  const node = (
    id: string,
    typeEn: string,
    typeUrdu: string,
    name: string,
    iconType: 'House' | 'MapPin' | 'Route',
    opts?: Partial<TimelineStop>,
  ): TimelineStop => ({
    id,
    typeEn,
    typeUrdu,
    name,
    address: null,
    iconType,
    stopSequence: seq++,
    ...opts,
  });

  if (outboundNodes.length === 0) return result;

  const [origin, ...outboundRest] = outboundNodes;
  result.push(node('origin', 'Pickup', 'پک اپ', origin, 'House', { legIndex: 0 }));

  let outboundDelivery = '';
  if (outboundRest.length > 1) {
    const outboundIntermediates = outboundRest.slice(0, -1);
    outboundDelivery = outboundRest[outboundRest.length - 1];
    outboundIntermediates.forEach((name, idx) => {
      result.push(
        node(
          `outbound-stop-${idx}`,
          `Outbound Stop #${idx + 1}`,
          `آؤٹ باؤنڈ اسٹاپ #${idx + 1}`,
          name,
          'Route',
          { legIndex: 0, isIntermediate: true },
        ),
      );
    });
    result.push(node('outbound-delivery', 'Delivery', 'ڈلیوری', outboundDelivery, 'MapPin', { legIndex: 0 }));
  } else if (outboundRest.length === 1) {
    outboundDelivery = outboundRest[0];
    result.push(node('outbound-delivery', 'Delivery', 'ڈلیوری', outboundDelivery, 'MapPin', { legIndex: 0 }));
  }

  if (returnNodes.length > 0) {
    const [returnPickup, ...returnRest] = returnNodes;
    result.push(node('return-pickup', 'Return Loading', 'واپسی لوڈنگ', returnPickup, 'House', { legIndex: 1 }));

    if (returnRest.length > 1) {
      const returnIntermediates = returnRest.slice(0, -1);
      const returnDelivery = returnRest[returnRest.length - 1];
      returnIntermediates.forEach((name, idx) => {
        result.push(
          node(
            `return-stop-${idx}`,
            `Return Stop #${idx + 1}`,
            `واپسی اسٹاپ #${idx + 1}`,
            name,
            'Route',
            { legIndex: 1, isIntermediate: true, isReturnStop: true },
          ),
        );
      });
      result.push(node('return-delivery', 'Return Delivery', 'واپسی ڈلیوری', returnDelivery, 'MapPin', { legIndex: 1 }));
    } else if (returnRest.length === 1) {
      result.push(node('return-delivery', 'Return Delivery', 'واپسی ڈلیوری', returnRest[0], 'MapPin', { legIndex: 1 }));
    }
  }

  if (dbStops && dbStops.length > 0) {
    const usedStopIds = new Set<string>();
    result.forEach((r) => {
      const match = dbStops.find((s) => {
        if (usedStopIds.has(s.id)) return false;
        if ((s.leg_index ?? 0) !== (r.legIndex ?? 0)) return false;
        return rawStopName(s).toLowerCase().trim() === r.name.toLowerCase().trim();
      });
      if (match) {
        usedStopIds.add(match.id);
        r.address = stopAddress(match);
        r.stopId = match.id;
        r.plannedArrival = match.planned_arrival ?? null;
        r.actualArrival = match.actual_arrival ?? null;
        r.actualDeparture = match.actual_departure ?? null;
      }
    });
  }

  return result;
}

export function parseTripRouteNodes(trip: TripLike | null): TimelineStop[] {
  if (!trip) return [];

  const dbStops = trip.stops ?? [];
  const isRound = isRoundTrip(trip);

  // Strategy 0: Explicit DB Stops with leg_index (Primary Source of Truth)
  const returnLegStops = dbStops.filter((s) => (s.leg_index ?? 0) === 1);
  const outboundLegStops = dbStops.filter((s) => (s.leg_index ?? 0) === 0);

  if (returnLegStops.length > 0) {
    const outboundNames = outboundLegStops.map(rawStopName);
    const returnNames = returnLegStops.map(rawStopName);
    if (outboundNames.length >= 2 && returnNames.length >= 1) {
      return buildTimeline(outboundNames, returnNames, dbStops);
    }
  }

  if (outboundLegStops.length >= 2 && returnLegStops.length === 0 && !isRound) {
    const outboundNames = outboundLegStops.map(rawStopName);
    return buildTimeline(outboundNames, [], dbStops);
  }

  // Strategy 1: Expand DB stops + [RETURN:] chain
  const returnChain = extractReturnChain(trip);
  if (dbStops.length > 0) {
    const expandedNames = expandStops(dbStops);
    const deduped = expandedNames.filter((n, i) => i === 0 || n !== expandedNames[i - 1]);

    if (returnChain) {
      const returnNodes = splitChain(returnChain);
      return buildTimeline(deduped, returnNodes, dbStops);
    }

    // Strategy 2: Detect second Pickup in DB stops for return leg split
    const secondPickupIdx = dbStops.findIndex((s, i) => i > 0 && s.stop_type === 'Pickup');
    if (isRound && secondPickupIdx > 0) {
      const outboundPart = expandStops(dbStops.slice(0, secondPickupIdx));
      const returnPart = expandStops(dbStops.slice(secondPickupIdx));
      if (outboundPart.length >= 2 && returnPart.length >= 1) {
        return buildTimeline(outboundPart, returnPart, dbStops);
      }
    }

    if (!isRound) {
      return buildTimeline(deduped, [], dbStops);
    }
  }

  // Strategy 3: Origin & Destination string parsing
  const originStr = trip.origin || '';
  const destStr = trip.destination || '';
  const originChain = splitChain(originStr);
  const destChain = splitChain(destStr.replace(/\s*\[RETURN:.*?\]/gi, '').trim());

  let outboundNodes: string[] = [];
  if (originChain.length > 1) {
    outboundNodes = [...originChain];
    if (destChain.length > 0 && destChain[destChain.length - 1] !== originChain[originChain.length - 1]) {
      outboundNodes.push(...destChain);
    }
  } else if (originStr && destStr) {
    outboundNodes = [originStr, ...destChain];
  } else if (destChain.length >= 2) {
    outboundNodes = destChain;
  }

  let returnNodes: string[] = [];
  if (returnChain) {
    returnNodes = splitChain(returnChain);
  } else if (isRound && outboundNodes.length >= 2) {
    returnNodes = [outboundNodes[outboundNodes.length - 1], outboundNodes[0]];
  }

  if (outboundNodes.length >= 2) {
    return buildTimeline(outboundNodes, returnNodes, dbStops);
  }

  return [];
}

/** Canonical name for API responses; same function as parseTripRouteNodes. */
export const buildTripRouteTimeline = parseTripRouteNodes;

export function getEffectiveWorkflowState(trip: Partial<TripLike> | null | undefined): string {
  if (!trip) return 'ASSIGNED';
  const ws = trip.driver_workflow_state;
  const stops = [...(trip.stops || [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const isRound = isRoundTrip(trip);

  if (trip.status === 'Completed' || trip.status === 'Invoiced' || ws === 'COMPLETED') {
    return 'COMPLETED';
  }

  if (stops.length > 0) {
    const outboundStops = stops.filter((s) => (s.leg_index ?? 0) === 0);
    const returnStops = stops.filter((s) => (s.leg_index ?? 0) === 1);
    const hasExplicitLegs = returnStops.length > 0;

    const s1 = outboundStops[0] || stops[0];
    // One-way trip: the delivery is the LAST stop. "stop_sequence 2" is only a
    // valid guess for legacy round trips without leg_index data — on a one-way
    // trip with intermediate stops it is the first intermediate stop, and once
    // that stop's departure is stamped the whole trip would read as COMPLETED.
    const s2 = hasExplicitLegs
      ? (outboundStops.filter((s) => s.stop_type === 'Dropoff').pop() || outboundStops[outboundStops.length - 1])
      : isRound
        ? (stops.find((s) => s.stop_sequence === 2) || stops[1] || stops[stops.length - 1])
        : stops[stops.length - 1];

    const s3 = isRound
      ? (hasExplicitLegs
          ? (returnStops.find((s) => s.stop_type === 'Pickup') || returnStops[0])
          : stops.find((s) => s.stop_sequence === 3))
      : null;

    const s4 = isRound
      ? (hasExplicitLegs
          ? (returnStops.filter((s) => s.stop_type === 'Dropoff').pop() || returnStops[returnStops.length - 1])
          : (stops.find((s) => s.stop_sequence === 4) || stops[stops.length - 1]))
      : null;

    // 1. Final Delivery (Stop 4 for round trip, Stop 2 for single trip)
    if (isRound && s4) {
      if (s4.actual_departure || ws === 'RETURN_DELIVERY_COMPLETED' || ws === 'COMPLETED') {
        return 'COMPLETED';
      }
      if (s4.actual_arrival || ws === 'ARRIVED_AT_FINAL_DELIVERY' || ws === 'FINAL_DELIVERY_VERIFICATION') {
        return ws && ['ARRIVED_AT_FINAL_DELIVERY', 'FINAL_DELIVERY_VERIFICATION'].includes(ws) ? ws : 'ARRIVED_AT_FINAL_DELIVERY';
      }
    }

    // 2. Return Loading (Stop 3 for round trip)
    if (isRound && s3) {
      if (s3.actual_departure) {
        return (ws && (['IN_TRANSIT_RETURN', 'ARRIVED_AT_FINAL_DELIVERY', 'FINAL_DELIVERY_VERIFICATION'].includes(ws) || parseStopWorkflowState(ws)?.leg === 1))
          ? ws
          : 'IN_TRANSIT_RETURN';
      }
      if (s3.actual_arrival || ws === 'RETURN_LOADING' || ws === 'RETURN_LOADING_COMPLETED') {
        return ws && ['RETURN_LOADING', 'RETURN_LOADING_COMPLETED'].includes(ws) ? ws : 'RETURN_LOADING';
      }
    }

    // 3. Outbound Delivery (Stop 2)
    if (s2) {
      if (s2.actual_departure) {
        if (isRound) {
          return (ws && (['RETURN_LOADING', 'RETURN_LOADING_COMPLETED', 'IN_TRANSIT_RETURN', 'ARRIVED_AT_FINAL_DELIVERY'].includes(ws) || parseStopWorkflowState(ws)?.leg === 1))
            ? ws
            : 'RETURN_LOADING';
        } else {
          return 'COMPLETED';
        }
      }
      if (s2.actual_arrival || ws === 'ARRIVED_AT_DELIVERY' || ws === 'DELIVERY_VERIFICATION' || ws === 'FIRST_DELIVERY_COMPLETED') {
        return ws && ['ARRIVED_AT_DELIVERY', 'DELIVERY_VERIFICATION', 'FIRST_DELIVERY_COMPLETED'].includes(ws) ? ws : 'ARRIVED_AT_DELIVERY';
      }
    }

    // 4. Initial Pickup (Stop 1)
    if (s1) {
      if (s1.actual_departure) {
        return (ws && (['IN_TRANSIT', 'GOING_TO_STOP', 'ARRIVED_AT_STOP', 'STOP_VERIFICATION', 'ARRIVED_AT_DELIVERY', 'DELIVERY_VERIFICATION'].includes(ws) || parseStopWorkflowState(ws)?.leg === 0))
          ? ws
          : 'IN_TRANSIT';
      }
      if (s1.actual_arrival || ws === 'ARRIVED_AT_PICKUP' || ws === 'LOADING' || ws === 'LOADING_COMPLETED') {
        return ws && ['ARRIVED_AT_PICKUP', 'LOADING', 'LOADING_COMPLETED'].includes(ws) ? ws : 'ARRIVED_AT_PICKUP';
      }
    }
  }

  return ws || 'ASSIGNED';
}

/**
 * True while a round trip is at its return pickup (arriving there or loading).
 * Also true for a trip stuck on the round-1 states ARRIVED_AT_PICKUP / LOADING
 * after its outbound delivery was done, which older app builds left behind —
 * those screens would otherwise resolve to the round-1 origin and loop.
 */
export function isReturnLoadingPhase(trip: Partial<TripLike> | null | undefined): boolean {
  if (!trip || !isRoundTrip(trip)) return false;
  const ws = getEffectiveWorkflowState(trip);
  if (ws === 'RETURN_LOADING' || ws === 'FIRST_DELIVERY_COMPLETED') return true;
  const raw = trip.driver_workflow_state;
  if (raw !== 'ARRIVED_AT_PICKUP' && raw !== 'LOADING') return false;
  const delivery = getLegEndpoints(trip, 0).delivery;
  return !!(delivery && delivery.actual_departure);
}

export interface AuthoritativeActiveStop {
  activeStop: TripStopLike | null;
  activeStopId: string | null;
  activeStopSequence: number | null;
  currentLegIndex: number;
  nextStop: TripStopLike | null;
  nextStopId: string | null;
  isOutboundCompleted: boolean;
  isReturnAllowedToStart: boolean;
  isTripCompleted: boolean;
  effectiveWorkflowState: string;
}

export function resolveAuthoritativeActiveStop(
  tripOrStops?: { stops?: TripStopLike[] | null; status?: string | null; driver_workflow_state?: string | null } | TripStopLike[] | null,
  workflowStateArg?: string | null,
  tripStatusArg?: string | null
): AuthoritativeActiveStop {
  let trip: { stops?: TripStopLike[] | null; status?: string | null; driver_workflow_state?: string | null } | null = null;
  if (Array.isArray(tripOrStops)) {
    trip = { stops: tripOrStops, driver_workflow_state: workflowStateArg, status: tripStatusArg };
  } else {
    trip = tripOrStops ?? null;
  }

  const stops = trip?.stops || [];
  const statusUpper = (trip?.status || '').toUpperCase();
  const ws = trip?.driver_workflow_state || null;
  const sortedStops = [...stops].sort((a, b) => a.stop_sequence - b.stop_sequence);

  if (statusUpper === 'COMPLETED' || statusUpper === 'INVOICED' || ws === 'COMPLETED') {
    return {
      activeStop: null,
      activeStopId: null,
      activeStopSequence: null,
      currentLegIndex: sortedStops.some((s) => (s.leg_index ?? 0) === 1) ? 1 : 0,
      nextStop: null,
      nextStopId: null,
      isOutboundCompleted: true,
      isReturnAllowedToStart: true,
      isTripCompleted: true,
      effectiveWorkflowState: 'COMPLETED',
    };
  }

  if (sortedStops.length === 0) {
    return {
      activeStop: null,
      activeStopId: null,
      activeStopSequence: null,
      currentLegIndex: 0,
      nextStop: null,
      nextStopId: null,
      isOutboundCompleted: false,
      isReturnAllowedToStart: false,
      isTripCompleted: false,
      effectiveWorkflowState: ws || (['IN_TRANSIT', 'DISPATCHED', 'ACTIVE'].includes(statusUpper) ? 'AT_PICKUP' : 'SCHEDULED'),
    };
  }

  const outboundStops = sortedStops.filter((s) => (s.leg_index ?? 0) === 0);
  const returnStops = sortedStops.filter((s) => (s.leg_index ?? 0) === 1);
  const isRound = returnStops.length > 0 || (trip ? isRoundTrip(trip) : false);

  const outboundDelivery = outboundStops.filter((s) => s.stop_type === 'Dropoff').pop() ||
    (outboundStops.length > 0 ? outboundStops[outboundStops.length - 1] : null);

  const isOutboundCompleted = Boolean(
    outboundDelivery && (outboundDelivery.actual_departure != null || outboundDelivery.actual_arrival != null)
  );

  const isReturnAllowedToStart = isRound ? isOutboundCompleted : false;

  // Find active stop: first stop that has not departed yet
  let activeIdx = sortedStops.findIndex((s) => !s.actual_departure);

  if (activeIdx === -1) {
    return {
      activeStop: null,
      activeStopId: null,
      activeStopSequence: null,
      currentLegIndex: returnStops.length > 0 ? 1 : 0,
      nextStop: null,
      nextStopId: null,
      isOutboundCompleted: true,
      isReturnAllowedToStart: true,
      isTripCompleted: true,
      effectiveWorkflowState: 'COMPLETED',
    };
  }

  let activeStop = sortedStops[activeIdx];
  const activeLeg = activeStop.leg_index ?? 0;

  // STRICT RETURN START GUARD:
  if (activeLeg === 1 && !isOutboundCompleted && outboundDelivery) {
    activeStop = outboundDelivery;
    activeIdx = sortedStops.findIndex((s) => s.id === outboundDelivery.id);
  }

  const nextStop = activeIdx + 1 < sortedStops.length ? sortedStops[activeIdx + 1] : null;

  return {
    activeStop,
    activeStopId: activeStop?.id || null,
    activeStopSequence: activeStop?.stop_sequence || null,
    currentLegIndex: activeStop?.leg_index ?? 0,
    nextStop,
    nextStopId: nextStop?.id || null,
    isOutboundCompleted,
    isReturnAllowedToStart,
    isTripCompleted: false,
    effectiveWorkflowState: getEffectiveWorkflowState(trip),
  };
}

export function parseStopWorkflowState(ws?: string | null): { leg: 0 | 1; stopIndex: number } | null {
  const m = (ws || '').match(/^(?:GOING_TO_|ARRIVED_AT_)?(RETURN_)?STOP(?:_VERIFICATION)?(?:_(\d+))?$/);
  if (!m) return null;
  return { leg: m[1] ? 1 : 0, stopIndex: m[2] ? parseInt(m[2], 10) : 0 };
}

export function getLegIntermediateDbStops<T extends TripStopLike = TripStopLike>(
  trip: { stops?: T[] | null } | null | undefined,
  leg: 0 | 1
): T[] {
  const sorted = [...(trip?.stops ?? [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const legStops = sorted.filter((s) => (s.leg_index ?? 0) === leg);
  return legStops.length >= 3 ? legStops.slice(1, -1) : [];
}

/**
 * The intermediate stop a stop-workflow state points at, only while that stop
 * still exists. The state stores an index; if an operator removed the stop the
 * driver was heading to (route edited mid-trip), the index is stale and must
 * not send the driver back to a stop already done.
 */
export function pendingStopFromWorkflow(
  ws: string | null | undefined,
  trip: { stops?: TripStopLike[] | null } | null | undefined,
): { leg: 0 | 1; stopIndex: number } | null {
  const parsed = parseStopWorkflowState(ws);
  if (!parsed) return null;
  return getLegIntermediateDbStops(trip, parsed.leg)[parsed.stopIndex] ? parsed : null;
}

export type TimelineTarget =
  | { kind: 'pickup'; leg: 0 | 1 }
  | { kind: 'stop'; leg: 0 | 1; stopIndex: number }
  | { kind: 'delivery'; leg: 0 | 1 }
  | { kind: 'completed' };

export function targetFromWorkflowState(ws: string | null | undefined, isRound: boolean): TimelineTarget {
  const stop = parseStopWorkflowState(ws);
  if (stop) return { kind: 'stop', ...stop };

  switch (ws) {
    case 'COMPLETED':
    case 'RETURN_DELIVERY_COMPLETED':
    case 'REVIEW_COMPLETE':
      return { kind: 'completed' };
    case 'DELIVERY_COMPLETED':
    case 'FIRST_DELIVERY_COMPLETED':
      return isRound ? { kind: 'pickup', leg: 1 } : { kind: 'completed' };
    case 'RETURN_LOADING':
      return { kind: 'pickup', leg: 1 };
    case 'LOADING_COMPLETED':
    case 'IN_TRANSIT':
    case 'ARRIVED_AT_DELIVERY':
    case 'DELIVERY_VERIFICATION':
      return { kind: 'delivery', leg: 0 };
    case 'RETURN_LOADING_COMPLETED':
    case 'IN_TRANSIT_RETURN':
    case 'ARRIVED_AT_FINAL_DELIVERY':
    case 'FINAL_DELIVERY_VERIFICATION':
      return { kind: 'delivery', leg: 1 };
    default:
      return { kind: 'pickup', leg: 0 };
  }
}

export type TimelineStopProgress = 'completed' | 'current' | 'upcoming';

/**
 * Progress of each timeline node from the recorded stop timestamps, for
 * route-progress displays (web trip details). A stop is only done once the
 * driver has LEFT it: arriving at the pickup (loading) keeps the pickup
 * current — marking it done on arrival put the truck on the next stop while
 * the driver was still loading. The current node is the one after the last
 * departure, or a later stop the driver has already arrived at (covers
 * legacy trips whose intermediate stops were never timestamped).
 */
export function getTimelineProgress(
  nodes: Pick<TimelineStop, 'actualArrival' | 'actualDeparture'>[],
  tripCompleted: boolean,
): TimelineStopProgress[] {
  if (tripCompleted) return nodes.map(() => 'completed');
  let lastDeparted = -1;
  let lastArrived = -1;
  nodes.forEach((n, i) => {
    if (n.actualDeparture) lastDeparted = i;
    if (n.actualArrival) lastArrived = i;
  });
  const current = Math.min(Math.max(lastDeparted + 1, lastArrived), nodes.length - 1);
  return nodes.map((_, i) => (i < current ? 'completed' : i === current ? 'current' : 'upcoming'));
}

/**
 * Where to draw the vehicle on a route-progress bar. `index` is the current
 * node (see getTimelineProgress). `enRoute` is true when the driver has LEFT
 * the previous stop but not yet arrived at `index` — the vehicle belongs on
 * the line between node index-1 and index, not on the next stop.
 */
export function getTimelineVehiclePosition(
  nodes: Pick<TimelineStop, 'actualArrival' | 'actualDeparture'>[],
  tripCompleted: boolean,
): { index: number; enRoute: boolean } {
  if (nodes.length === 0) return { index: 0, enRoute: false };
  if (tripCompleted) return { index: nodes.length - 1, enRoute: false };
  const index = Math.max(0, getTimelineProgress(nodes, false).indexOf('current'));
  const enRoute = index > 0 && !nodes[index]?.actualArrival && !!nodes[index - 1]?.actualDeparture;
  return { index, enRoute };
}

// ─── Stop role colours (one palette everywhere) ──────────────────────────────

/** Role of a stop within its leg: where it loads, where it delivers, or in between. */
export type StopRole = 'origin' | 'stop' | 'destination';

/**
 * Owner-set colours for stop roles, used on every route display (web create
 * trip, web trip details, driver app stepper): origin/loading = blue,
 * destination/delivery = green, every stop in between = red.
 */
export const STOP_ROLE_COLORS: Record<StopRole, { main: string; soft: string; text: string }> = {
  origin: { main: '#2563EB', soft: '#DBEAFE', text: '#1D4ED8' },
  stop: { main: '#DC2626', soft: '#FEE2E2', text: '#B91C1C' },
  destination: { main: '#16A34A', soft: '#DCFCE7', text: '#15803D' },
};

/** Short labels for each role, for legends and badges. */
export const STOP_ROLE_LABELS: Record<StopRole, string> = {
  origin: 'Origin',
  stop: 'Stop',
  destination: 'Destination',
};

/**
 * Role of the stop at `indexInLeg` in a leg of `legLength` stops — the one rule
 * every other role helper uses: first = origin (loading), last = destination
 * (delivery), everything in between = stop. Use this for form rows too
 * (e.g. the create-trip wizard's origin / stop #n / destination fields).
 */
export function stopRoleAt(indexInLeg: number, legLength: number): StopRole {
  if (indexInLeg <= 0) return 'origin';
  if (indexInLeg >= legLength - 1) return 'destination';
  return 'stop';
}

/** Role of a timeline node: first stop of a leg = origin, last = destination, rest = stop. */
export function timelineStopRole(node: Pick<TimelineStop, 'isIntermediate' | 'iconType'>): StopRole {
  if (node.isIntermediate || node.iconType === 'Route') return 'stop';
  return node.iconType === 'House' ? 'origin' : 'destination';
}

/** Role of a stored trip stop (DB row / API stop) within its own leg. */
export function tripStopRole(
  trip: { stops?: TripStopLike[] | null } | null | undefined,
  stop: Pick<TripStopLike, 'id'>,
): StopRole {
  for (const leg of [0, 1] as const) {
    const legStops = getLegStops(trip, leg);
    const i = legStops.findIndex((s) => s.id === stop.id);
    if (i !== -1) return stopRoleAt(i, legStops.length);
  }
  return 'stop';
}

export function findTimelineIndex(nodes: TimelineStop[], target: TimelineTarget): number {
  if (target.kind === 'completed') return nodes.length;

  const legOf = (n: TimelineStop) => n.legIndex ?? (n.isReturnStop ? 1 : 0);
  const inLeg = nodes
    .map((n, i) => ({ n, i }))
    .filter(({ n }) => legOf(n) === target.leg);
  const pool = inLeg.length > 0 ? inLeg : nodes.map((n, i) => ({ n, i }));
  const endpoints = pool.filter(({ n }) => !n.isIntermediate);

  let idx = -1;
  if (target.kind === 'pickup') {
    idx = endpoints[0]?.i ?? -1;
  } else if (target.kind === 'delivery') {
    idx = endpoints[endpoints.length - 1]?.i ?? -1;
  } else {
    const stops = pool.filter(({ n }) => n.isIntermediate);
    idx = (stops[target.stopIndex] ?? stops[stops.length - 1])?.i ?? -1;
  }
  return idx === -1 ? 0 : idx;
}

export interface LegEndpoints<T = TripStopLike> {
  loading: T | null;
  delivery: T | null;
  intermediates: T[];
}

export function getLegStops<T extends TripStopLike = TripStopLike>(
  trip: { stops?: T[] | null } | null | undefined,
  leg: 0 | 1
): T[] {
  if (!trip?.stops || !Array.isArray(trip.stops)) return [];
  return [...trip.stops]
    .filter((s) => (s.leg_index ?? 0) === leg)
    .sort((a, b) => ((a.stop_sequence ?? (a as any).sequence ?? 0) - (b.stop_sequence ?? (b as any).sequence ?? 0)));
}

export function getLegEndpoints<T extends TripStopLike = TripStopLike>(
  trip: { stops?: T[] | null } | null | undefined,
  leg: 0 | 1
): LegEndpoints<T> {
  const legStops = getLegStops(trip, leg);
  if (legStops.length === 0) {
    return { loading: null, delivery: null, intermediates: [] };
  }
  if (legStops.length === 1) {
    return { loading: legStops[0], delivery: null, intermediates: [] };
  }
  return {
    loading: legStops[0],
    delivery: legStops[legStops.length - 1],
    intermediates: legStops.slice(1, -1),
  };
}

export function getIntermediateStops(trip: TripLike | null): TimelineStop[] {
  return parseTripRouteNodes(trip).filter((s) => s.isIntermediate);
}

export function getOutboundIntermediateStops(trip: TripLike | null): TimelineStop[] {
  return parseTripRouteNodes(trip).filter((s) => s.isIntermediate && !s.isReturnStop);
}

export function getReturnIntermediateStops(trip: TripLike | null): TimelineStop[] {
  return parseTripRouteNodes(trip).filter((s) => s.isIntermediate && s.isReturnStop);
}

export interface BuildTripStopLocationInput {
  name?: string | null;
  location_name?: string | null;
  address?: string | null;
  location_address?: string | null;
  location_id?: string | null;
  lat?: number | null;
  lng?: number | null;
  coordinate_precision?: string | null;
  update_canonical_location?: boolean | null;
  planned_arrival?: Date | string | null;
  notes?: string | null;
  /**
   * A stop in between: Load or Offload there (WhatsApp 5 Nov #8135: "offload and pick-up
   * selecting for location add"). Unset = Offload, as every stop in between was before.
   * Ignored for the start / end of a leg, whose kind is fixed.
   */
  stop_type?: 'Pickup' | 'Dropoff' | null;
}

export interface BuildTripStopsInput {
  origin: BuildTripStopLocationInput;
  intermediates?: BuildTripStopLocationInput[];
  destination: BuildTripStopLocationInput;
  isRound?: boolean;
  returnOrigin?: BuildTripStopLocationInput;
  returnIntermediates?: BuildTripStopLocationInput[];
  returnDestination?: BuildTripStopLocationInput;
}

export interface BuiltTripStop {
  stop_sequence: number;
  leg_index: 0 | 1;
  stop_type: 'Pickup' | 'Dropoff';
  location_name: string;
  location_address?: string | null;
  location_id?: string | null;
  lat?: number | null;
  lng?: number | null;
  coordinate_precision?: string | null;
  update_canonical_location?: boolean;
  planned_arrival?: Date | string | null;
  notes?: string | null;
}

export function buildTripStops(input: BuildTripStopsInput): BuiltTripStop[] {
  const result: BuiltTripStop[] = [];
  let seq = 1;

  const sanitizeName = (loc?: BuildTripStopLocationInput | null): string => {
    if (!loc) return '';
    return (loc.name ?? loc.location_name ?? '').trim();
  };

  const sanitizeLocationId = (loc?: BuildTripStopLocationInput | null): string | null => {
    if (!loc || !loc.location_id) return null;
    const trimmed = String(loc.location_id).trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  const makeStop = (
    loc: BuildTripStopLocationInput,
    legIndex: 0 | 1,
    stopType: 'Pickup' | 'Dropoff',
    fallbackName?: string,
    fallbackLocationId?: string | null
  ): BuiltTripStop => {
    const locName = sanitizeName(loc) || fallbackName || '';
    const locId = sanitizeLocationId(loc) ?? fallbackLocationId ?? null;

    const stop: BuiltTripStop = {
      stop_sequence: seq++,
      leg_index: legIndex,
      stop_type: stopType,
      location_name: locName,
    };

    if (locId != null) stop.location_id = locId;
    if (loc.address ?? loc.location_address) stop.location_address = (loc.address ?? loc.location_address) || null;
    if (loc.lat !== undefined) stop.lat = loc.lat;
    if (loc.lng !== undefined) stop.lng = loc.lng;
    if (loc.coordinate_precision !== undefined) stop.coordinate_precision = loc.coordinate_precision;
    if (loc.update_canonical_location !== undefined && loc.update_canonical_location !== null) {
      stop.update_canonical_location = Boolean(loc.update_canonical_location);
    }
    if (loc.planned_arrival !== undefined) stop.planned_arrival = loc.planned_arrival;
    if (loc.notes !== undefined) stop.notes = loc.notes;

    return stop;
  };

  // 1. Outbound Origin (leg 0)
  result.push(makeStop(input.origin, 0, 'Pickup'));

  // 2. Outbound Intermediates (leg 0)
  if (Array.isArray(input.intermediates)) {
    for (const inter of input.intermediates) {
      if (sanitizeName(inter) || inter.location_id) {
        result.push(makeStop(inter, 0, inter.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff'));
      }
    }
  }

  // 3. Outbound Destination (leg 0)
  result.push(makeStop(input.destination, 0, 'Dropoff'));

  // 4. Return Leg (leg 1) if round trip
  if (input.isRound) {
    const defaultReturnOriginName = sanitizeName(input.destination);
    const defaultReturnOriginLocId = sanitizeLocationId(input.destination);
    const returnOriginInput = input.returnOrigin || {};
    result.push(
      makeStop(
        returnOriginInput,
        1,
        'Pickup',
        defaultReturnOriginName,
        defaultReturnOriginLocId
      )
    );

    if (Array.isArray(input.returnIntermediates)) {
      for (const inter of input.returnIntermediates) {
        if (sanitizeName(inter) || inter.location_id) {
          result.push(makeStop(inter, 1, inter.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff'));
        }
      }
    }

    const defaultReturnDestName = sanitizeName(input.origin);
    const defaultReturnDestLocId = sanitizeLocationId(input.origin);
    const returnDestInput = input.returnDestination || {};
    result.push(
      makeStop(
        returnDestInput,
        1,
        'Dropoff',
        defaultReturnDestName,
        defaultReturnDestLocId
      )
    );
  }

  return result;
}

