/**
 * The dashboard's live fleet map, in one payload.
 *
 * The map shows "units": a truck together with whoever is driving it, or a
 * driver on their own when their trip has no MERCON truck on it. Each unit
 * carries both GPS feeds separately — the ICCES tracker on the truck and the
 * driver's phone — so the map can say which feeds are live instead of hiding
 * that behind one merged dot.
 *
 * Which feed positions the unit follows the rules in `locationResolver.ts`:
 * a fresh phone fix wins during a trip, then a fresh tracker fix, then
 * whichever stale fix is newest. Driver GPS never positions a truck outside a
 * trip — it is only recorded against trips in the first place.
 *
 * Nothing here invents a position. A unit with no fix at all is returned with
 * `position: null` so the map can list it as "no signal" rather than drop a
 * pin on a city centre.
 */
import { Prisma, type PrismaClient, type TripStatus } from '@prisma/client';
import { isOnTheRoad } from './sameDayTrips';
import { trucksOnTwoTrips } from './truckOnTwoTrips';
import { dutyEndsAt, dutyHours, dutyStopsShown, isDelayedNotStarted, tripDutyCategory } from '@mercon/shared-types';

interface LatestTripFix {
  tripId: string;
  lat: number;
  lng: number;
  speed_kph: number | null;
  heading: number | null;
  accuracy_m: number | null;
  recordedAt: Date;
  /** When the phone arrived within STOP_RADIUS_M of this fix and stayed (or its oldest fix in the look-back). */
  stoppedSince: Date | null;
}

/** A truck that stays within this of one spot counts as stopped there. */
export const STOP_RADIUS_M = 300;
/** How far back the stopped-since look goes — long enough for any stop worth flagging. */
const STOP_LOOKBACK_HOURS = 6;

export const DRIVER_GPS_FRESH_MS = 120_000;
export const VEHICLE_GPS_FRESH_MS = 180_000;
/** Below this a fresh fix counts as standing still — GPS jitter reads 1–3 km/h. */
export const MOVING_MIN_KPH = 3;

/** Trips the map treats as belonging to a unit. Draft trips aren't planned yet. */
export const LIVE_MAP_TRIP_STATUSES = ['Scheduled', 'Loading', 'InTransit', 'Delayed'] as const;

export type LiveFeed = 'both' | 'vehicle' | 'driver' | 'none';
export type LiveMotion = 'moving' | 'idle' | 'stale' | 'no_signal';
export type LiveTripPhase = 'upcoming' | 'active' | 'delayed';

export interface LiveGpsFix {
  lat: number;
  lng: number;
  speed_kph: number | null;
  heading_deg: number | null;
  accuracy_m: number | null;
  recorded_at: string;
  fresh: boolean;
}

export interface LiveStop {
  id: string;
  sequence: number;
  type: string;
  name: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  planned_arrival: string | null;
  actual_arrival: string | null;
  actual_departure: string | null;
  /** 0 the way out, 1 the way back (round trip). */
  leg_index?: number | null;
  /** The pin is someone's real pin (EXACT), not a guess from a place name — maps leave far-off guesses out (shared-types placeMapStops). */
  exact?: boolean;
}

export interface LiveUnit {
  /** Stable map key: `v:<vehicleId>` or `d:<driverId>`. */
  key: string;
  vehicle: {
    id: string;
    ref_id: string | null;
    plate_number: string;
    asset_type: string;
    status: string;
    image_url: string | null;
    has_tracker: boolean;
  } | null;
  driver: {
    id: string;
    ref_id: string | null;
    name: string;
    phone: string | null;
    avatar_url: string | null;
    status: string | null;
  } | null;
  trip: {
    id: string;
    ref_id: string | null;
    status: string;
    phase: LiveTripPhase;
    /**
     * False for a trip that is late but never started (Delayed, nothing
     * reached): it is waiting to start, not on the road.
     */
    started: boolean;
    customer_id: string | null;
    customer_name: string | null;
    /** The customer's logo (uploads path or URL), for the map's cards. */
    customer_logo_url: string | null;
    /** 10 / 12 for a 10 / 12 hours duty ("local"): no route to show, only hours. */
    duty_hours: 10 | 12 | null;
    /** A duty's end: its real start + its hours once started (shared-types dutyEndsAt). */
    duty_ends_at: string | null;
    planned_start: string | null;
    planned_end: string | null;
    /** When it really started, and its line type: what the transit time is judged by (shared-types tripTransit). */
    actual_start: string | null;
    rate_category: string | null;
    stops: LiveStop[];
    /** Index into `stops` of the first stop not yet reached; null when all are. */
    next_stop_index: number | null;
  } | null;
  vehicle_gps: LiveGpsFix | null;
  driver_gps: LiveGpsFix | null;
  /** The fix the marker sits on, or null when the unit has never reported. */
  position: (LiveGpsFix & { source: 'vehicle' | 'driver' }) | null;
  /** Which feeds are live right now. */
  feed: LiveFeed;
  motion: LiveMotion;
  /** Metres between the two feeds when both are live — a large gap means they disagree. */
  feeds_gap_m: number | null;
  /**
   * Since when a running trip's truck has stayed within STOP_RADIUS_M of where
   * it is now — from the driver app's GPS history. Null while moving, or when
   * the trip has no phone history to tell.
   */
  stopped_since: string | null;
  /** The tracker says one place, the trip another (see trackerDoubt); null when they agree. */
  tracker_doubt: TrackerDoubt | null;
  /** The truck is also on these running trips, with another driver: one of them has the wrong truck. */
  also_on: LiveTripRef[];
  /** This truck has no trip and its usual driver is out in another truck. */
  driver_away: LiveTripRef | null;
}

export interface LiveTripRef { trip_id: string; ref_id: string | null; driver: string; plate: string | null }

// ── Inputs (the subset of Prisma rows the builder reads) ─────────────────────

export interface LiveVehicleRow {
  id: string;
  ref_id: string | null;
  plate_number: string;
  asset_type: string;
  status: string;
  image_url: string | null;
  icces_device_id: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_speed_kph: number | null;
  last_heading: number | null;
  last_seen_at: Date | null;
  assignedDriver: LiveDriverRow | null;
}

export interface LiveDriverRow {
  id: string;
  ref_id: string | null;
  first_name: string;
  last_name: string;
  phone_primary: string | null;
  avatar_url: string | null;
  /** Available / OnTrip / OffDuty… — dispatch only accepts an Available driver. Absent on older callers' rows. */
  status?: string | null;
}

export interface LiveTripRow {
  id: string;
  ref_id: string | null;
  status: string;
  vehicleId: string | null;
  actual_start?: Date | null;
  driver_workflow_state?: string | null;
  planned_start: Date | null;
  planned_end: Date | null;
  updatedAt: Date;
  customerId?: string | null;
  rate_category?: string | null;
  /** The quotation's line type — says "10 / 12 hours" when the trip's own category is empty. */
  quotation?: { line_type: string | null } | null;
  customer: { name: string; logo_url: string | null } | null;
  driver: LiveDriverRow | null;
  stops: Array<{
    id: string;
    stop_sequence: number;
    stop_type: string;
    location_name: string | null;
    location_address: string | null;
    location_lat: number | null;
    location_lng: number | null;
    planned_arrival: Date | null;
    actual_arrival: Date | null;
    actual_departure: Date | null;
    leg_index?: number | null;
    location_coordinate_precision?: string | null;
  }>;
}

export interface LiveTripLocationRow {
  tripId: string;
  lat: number;
  lng: number;
  speed_kph: number | null;
  heading: number | null;
  accuracy_m: number | null;
  recordedAt: Date;
  /** See LatestTripFix.stoppedSince; absent from callers that don't look it up. */
  stoppedSince?: Date | null;
}

// ── Pure builder ────────────────────────────────────────────────────────────

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

function validCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Great-circle distance in metres. */
export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function vehicleFix(v: LiveVehicleRow, now: number): LiveGpsFix | null {
  if (!v.last_seen_at || !validCoord(v.last_lat, v.last_lng)) return null;
  return {
    lat: v.last_lat!,
    lng: v.last_lng!,
    speed_kph: v.last_speed_kph ?? null,
    heading_deg: v.last_heading ?? null,
    accuracy_m: null,
    recorded_at: iso(v.last_seen_at)!,
    fresh: now - new Date(v.last_seen_at).getTime() <= VEHICLE_GPS_FRESH_MS,
  };
}

function driverFix(loc: LiveTripLocationRow | undefined, now: number): LiveGpsFix | null {
  if (!loc || !validCoord(loc.lat, loc.lng)) return null;
  return {
    lat: loc.lat,
    lng: loc.lng,
    speed_kph: loc.speed_kph ?? null,
    heading_deg: loc.heading ?? null,
    accuracy_m: loc.accuracy_m ?? null,
    recorded_at: iso(loc.recordedAt)!,
    fresh: now - new Date(loc.recordedAt).getTime() <= DRIVER_GPS_FRESH_MS,
  };
}

function pickPosition(vehicle: LiveGpsFix | null, driver: LiveGpsFix | null): LiveUnit['position'] {
  if (driver?.fresh) return { ...driver, source: 'driver' };
  if (vehicle?.fresh) return { ...vehicle, source: 'vehicle' };
  if (driver && vehicle) {
    return new Date(driver.recorded_at) >= new Date(vehicle.recorded_at)
      ? { ...driver, source: 'driver' }
      : { ...vehicle, source: 'vehicle' };
  }
  if (driver) return { ...driver, source: 'driver' };
  if (vehicle) return { ...vehicle, source: 'vehicle' };
  return null;
}

function driverOut(d: LiveDriverRow | null): LiveUnit['driver'] {
  if (!d) return null;
  return {
    id: d.id,
    ref_id: d.ref_id,
    name: `${d.first_name ?? ''} ${d.last_name ?? ''}`.trim() || 'Driver',
    phone: d.phone_primary,
    avatar_url: d.avatar_url,
    status: d.status ?? null,
  };
}

export function tripOut(t: LiveTripRow | undefined): LiveUnit['trip'] {
  if (!t) return null;
  const stops: LiveStop[] = dutyStopsShown([...t.stops].sort((a, b) => a.stop_sequence - b.stop_sequence), [tripDutyCategory(t.rate_category, t.quotation?.line_type)])
    .map((s) => ({
      id: s.id,
      sequence: s.stop_sequence,
      type: s.stop_type,
      name: s.location_name,
      address: s.location_address,
      lat: validCoord(s.location_lat, s.location_lng) ? s.location_lat : null,
      lng: validCoord(s.location_lat, s.location_lng) ? s.location_lng : null,
      planned_arrival: iso(s.planned_arrival),
      actual_arrival: iso(s.actual_arrival),
      actual_departure: iso(s.actual_departure),
      leg_index: s.leg_index ?? null,
      exact: s.location_coordinate_precision === 'EXACT',
    }));
  // Same rule the driver app routes by: the first stop not yet arrived at.
  const next = stops.findIndex((s) => s.actual_arrival === null);
  return {
    id: t.id,
    ref_id: t.ref_id,
    status: t.status,
    phase: t.status === 'Delayed' ? 'delayed' : t.status === 'Scheduled' ? 'upcoming' : 'active',
    started: t.status !== 'Scheduled' && !isDelayedNotStarted(t),
    customer_id: t.customerId ?? null,
    customer_name: t.customer?.name ?? null,
    customer_logo_url: t.customer?.logo_url ?? null,
    duty_hours: dutyHours(t.rate_category ?? null),
    duty_ends_at: dutyHours(t.rate_category ?? null) ? dutyEndsAt(t, dutyHours(t.rate_category ?? null)) : null,
    planned_start: iso(t.planned_start),
    planned_end: iso(t.planned_end),
    actual_start: iso(t.actual_start ?? null),
    rate_category: t.rate_category ?? null,
    stops,
    next_stop_index: next === -1 ? null : next,
  };
}

/** Running trips outrank scheduled ones; ties go to the most recently touched. */
function tripRank(t: LiveTripRow): number {
  return t.status === 'Scheduled' ? 0 : 1;
}

/** Still "at the pickup" within this of it. */
const AT_START_KM = 40;
/** Only for trips whose next stop is at least this far from the pickup. */
const FAR_STOP_KM = 100;
/** No phone to compare with: how long a truck may sit at the pickup before the map asks. */
const DOUBT_AFTER_H = 4;
/** No truck covers more than this in an hour, in a straight line. */
const MAX_TRUCK_KPH = 120;

export interface TrackerDoubt {
  /** The pickup the tracker is still at. */
  near: string | null;
  /** When the trip set off. */
  started_at: string;
  /** The driver's phone has left it, so the phone places the truck. */
  phone_moved: boolean;
}

/**
 * A tracker that reports happily from the pickup while the trip is hours down
 * the road (30 Dec: DSA-3078 "Live" in Riyadh, 14 h into TRP-0801 to Al Bahah).
 * Either the tracker is stuck, or the trip has the wrong truck on it.
 *  - The phone was last somewhere the truck could not have driven back from: the phone is right.
 *  - No word from the phone: we can't tell, so only say so. Not when the phone was
 *    lately at the pickup too, nor once there was time to go and come back.
 */
export function trackerDoubt(trip: LiveTripRow | undefined, vehicle: LiveGpsFix | null, driver: LiveGpsFix | null, now: number): TrackerDoubt | null {
  if (!trip || !vehicle || !isOnTheRoad(trip as LiveTripRow & { status: TripStatus })) return null;
  const stops = [...trip.stops].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const first = stops[0];
  const next = stops.find((s) => !s.actual_arrival);
  if (!first || !next || !validCoord(first.location_lat, first.location_lng) || !validCoord(next.location_lat, next.location_lng)) return null;
  const setOff = first.actual_departure ?? trip.actual_start ?? first.actual_arrival;
  if (!setOff) return null;

  const start = { lat: first.location_lat!, lng: first.location_lng! };
  const legKm = haversineMeters(start, { lat: next.location_lat!, lng: next.location_lng! }) / 1000;
  if (legKm < FAR_STOP_KM || haversineMeters(start, vehicle) / 1000 > AT_START_KM) return null;

  const left = new Date(setOff).getTime();
  const out = { near: first.location_name, started_at: iso(new Date(setOff))! };
  const phoneAt = driver ? new Date(driver.recorded_at).getTime() : 0;
  if (driver && phoneAt >= left) {
    const apartKm = haversineMeters(vehicle, driver) / 1000;
    const apartH = Math.abs(new Date(vehicle.recorded_at).getTime() - phoneAt) / 3_600_000;
    if (apartKm > 2 * AT_START_KM) return apartKm > MAX_TRUCK_KPH * apartH ? { ...out, phone_moved: true } : null;
    if (now - phoneAt < DOUBT_AFTER_H * 3_600_000) return null;
  }
  const hours = (now - left) / 3_600_000;
  const thereAndBackH = (2 * legKm) / 80;
  return hours >= DOUBT_AFTER_H && hours < thereAndBackH ? { ...out, phone_moved: false } : null;
}

function finishUnit(
  base: Pick<LiveUnit, 'key' | 'vehicle' | 'driver' | 'trip'>,
  vehicle_gps: LiveGpsFix | null,
  driver_gps: LiveGpsFix | null,
  stoppedSince: Date | null = null,
  extra: { also_on?: LiveTripRef[]; driver_away?: LiveTripRef | null; doubt?: TrackerDoubt | null } = {},
): LiveUnit {
  const also_on = extra.also_on ?? [];
  // On two trips we don't know which phone is in the cab: only the truck's own tracker places it.
  const doubt = also_on.length ? null : extra.doubt ?? null;
  const position = pickPosition(doubt?.phone_moved ? null : vehicle_gps, also_on.length && vehicle_gps ? null : driver_gps);
  const vLive = !!vehicle_gps?.fresh && !doubt?.phone_moved;
  const dLive = !!driver_gps?.fresh;
  const feed: LiveFeed = vLive && dLive ? 'both' : vLive ? 'vehicle' : dLive ? 'driver' : 'none';
  const motion: LiveMotion = !position
    ? 'no_signal'
    : !position.fresh
      ? 'stale'
      : (position.speed_kph ?? 0) > MOVING_MIN_KPH
        ? 'moving'
        : 'idle';
  const feeds_gap_m = vLive && dLive ? Math.round(haversineMeters(vehicle_gps!, driver_gps!)) : null;
  // Only a running trip standing still has a stop worth timing.
  const running = !!base.trip && base.trip.phase !== 'upcoming';
  const stopped_since = running && motion === 'idle' && stoppedSince ? iso(stoppedSince) : null;
  return { ...base, vehicle_gps, driver_gps, position, feed, motion, feeds_gap_m, stopped_since, tracker_doubt: doubt, also_on, driver_away: extra.driver_away ?? null };
}

export function buildLiveUnits(
  input: { vehicles: LiveVehicleRow[]; trips: LiveTripRow[]; tripLocations: LiveTripLocationRow[] },
  now: number = Date.now(),
): LiveUnit[] {
  const locByTrip = new Map(input.tripLocations.map((l) => [l.tripId, l]));

  // One trip per truck: prefer a running trip over a scheduled one.
  const tripByVehicle = new Map<string, LiveTripRow>();
  for (const t of input.trips) {
    if (!t.vehicleId) continue;
    const cur = tripByVehicle.get(t.vehicleId);
    if (
      !cur ||
      tripRank(t) > tripRank(cur) ||
      (tripRank(t) === tripRank(cur) && new Date(t.updatedAt) > new Date(cur.updatedAt))
    ) {
      tripByVehicle.set(t.vehicleId, t);
    }
  }
  // Out with two drivers at once: it is with the trip that set off first, and the map says so.
  const shared = trucksOnTwoTrips(input.trips);
  for (const [vehicleId, trips] of shared) tripByVehicle.set(vehicleId, trips[0]);
  const plates = new Map(input.vehicles.map((v) => [v.id, v.plate_number]));
  const refOf = (t: LiveTripRow): LiveTripRef => ({
    trip_id: t.id, ref_id: t.ref_id, driver: driverOut(t.driver)?.name ?? 'Driver', plate: plates.get(t.vehicleId ?? '') ?? null,
  });
  const outWith = new Map(input.trips.filter((t) => t.driver && isOnTheRoad(t as LiveTripRow & { status: TripStatus })).map((t) => [t.driver!.id, t]));

  const units: LiveUnit[] = [];
  const driversOnTrucks = new Set<string>();

  for (const v of input.vehicles) {
    const trip = tripByVehicle.get(v.id);
    const vFix = vehicleFix(v, now);
    const dFix = trip ? driverFix(locByTrip.get(trip.id), now) : null;
    // The trip's driver is who is actually in the cab; the standing assignment is the fallback.
    const driver = trip?.driver ?? v.assignedDriver ?? null;
    const away = !trip && v.assignedDriver ? outWith.get(v.assignedDriver.id) : undefined;
    if (driver && !away) driversOnTrucks.add(driver.id);
    units.push(
      finishUnit(
        {
          key: `v:${v.id}`,
          vehicle: {
            id: v.id,
            ref_id: v.ref_id,
            plate_number: v.plate_number,
            asset_type: v.asset_type,
            status: v.status,
            image_url: v.image_url,
            has_tracker: !!v.icces_device_id,
          },
          driver: driverOut(driver),
          trip: tripOut(trip),
        },
        vFix,
        dFix,
        trip ? locByTrip.get(trip.id)?.stoppedSince ?? null : null,
        { also_on: (shared.get(v.id) ?? []).slice(1).map(refOf), driver_away: away ? refOf(away) : null, doubt: trackerDoubt(trip, vFix, dFix, now) },
      ),
    );
  }

  // Drivers on a trip with no MERCON truck (or one not in the list) — only
  // worth showing when their phone has reported a position. Also the other driver
  // of a truck that is on two trips: their phone is not where that truck is.
  const knownVehicles = new Set(input.vehicles.map((v) => v.id));
  const seenDrivers = new Set<string>();
  for (const t of input.trips) {
    const otherDriver = !!t.vehicleId && (shared.get(t.vehicleId) ?? []).slice(1).some((x) => x.id === t.id);
    if (!t.driver || (t.vehicleId && knownVehicles.has(t.vehicleId) && !otherDriver)) continue;
    if (driversOnTrucks.has(t.driver.id) || seenDrivers.has(t.driver.id)) continue;
    const fix = driverFix(locByTrip.get(t.id), now);
    if (!fix) continue;
    seenDrivers.add(t.driver.id);
    units.push(finishUnit({ key: `d:${t.driver.id}`, vehicle: null, driver: driverOut(t.driver), trip: tripOut(t) }, null, fix, locByTrip.get(t.id)?.stoppedSince ?? null));
  }

  return units;
}

// ── Loader ──────────────────────────────────────────────────────────────────

export const DRIVER_SELECT = {
  id: true,
  ref_id: true,
  first_name: true,
  last_name: true,
  phone_primary: true,
  avatar_url: true,
  status: true,
} as const;

/**
 * Latest phone fix per trip, with when it stopped moving (see LatestTripFix).
 */
export async function loadLatestTripFixes(db: PrismaClient, tripIds: string[]): Promise<LatestTripFix[]> {
  // The driver app's fixes only (source 'driver'): the tracker's history rows are
  // the vehicle feed, which the live map takes from the vehicle itself.
  // Latest phone fix per trip. Prisma's `distinct` runs in memory — it read every
  // GPS ping of every live trip (thousands per multi-day trip) on each 15 s map
  // refresh. One index-backed LIMIT 1 per trip instead.
  // Stopped since: the first ping after the last one more than STOP_RADIUS_M from
  // the latest (when it arrived where it is), else the oldest ping in the look-back.
  // Both are range scans on the (tripId, recordedAt) index, bounded by the look-back.
  const stopDeg = STOP_RADIUS_M / 111_320;
  const lookback = Prisma.raw(`interval '${STOP_LOOKBACK_HOURS} hours'`);
  return tripIds.length
    ? await db.$queryRaw<LatestTripFix[]>(Prisma.sql`
        SELECT l."tripId", l.lat, l.lng, l.speed_kph, l.heading, l.accuracy_m, l."recordedAt",
          (SELECT min(p."recordedAt") FROM "TripLocation" p
            WHERE p."tripId" = t.id AND p."source" = 'driver'
              AND p."recordedAt" > COALESCE(
                (SELECT max(q."recordedAt") FROM "TripLocation" q
                  WHERE q."tripId" = t.id AND q."source" = 'driver'
                    AND q."recordedAt" > l."recordedAt" - ${lookback}
                    AND power(q.lat - l.lat, 2) + power((q.lng - l.lng) * cos(radians(l.lat)), 2) > ${stopDeg * stopDeg}),
                l."recordedAt" - ${lookback})
          ) AS "stoppedSince"
        FROM unnest(${tripIds}::uuid[]) AS t(id)
        CROSS JOIN LATERAL (
          SELECT "tripId", lat, lng, speed_kph, heading, accuracy_m, "recordedAt"
          FROM "TripLocation"
          WHERE "tripId" = t.id AND "source" = 'driver'
          ORDER BY "recordedAt" DESC
          LIMIT 1
        ) l
      `)
    : [];
}

export async function loadLiveUnits(db: PrismaClient): Promise<LiveUnit[]> {
  const [vehicles, trips] = await Promise.all([
    db.vehicle.findMany({
      where: { deletedAt: null, isActive: true },
      select: {
        id: true,
        ref_id: true,
        plate_number: true,
        asset_type: true,
        status: true,
        image_url: true,
        icces_device_id: true,
        last_lat: true,
        last_lng: true,
        last_speed_kph: true,
        last_heading: true,
        last_seen_at: true,
        assignedDriver: { select: DRIVER_SELECT },
      },
      orderBy: { plate_number: 'asc' },
    }),
    db.trip.findMany({
      where: { deletedAt: null, status: { in: [...LIVE_MAP_TRIP_STATUSES] } },
      select: {
        id: true,
        ref_id: true,
        status: true,
        vehicleId: true,
        customerId: true,
        rate_category: true,
        quotation: { select: { line_type: true } },
        actual_start: true,
        driver_workflow_state: true,
        planned_start: true,
        planned_end: true,
        updatedAt: true,
        customer: { select: { name: true, logo_url: true } },
        driver: { select: DRIVER_SELECT },
        stops: {
          where: { deletedAt: null },
          select: {
            id: true,
            stop_sequence: true,
            stop_type: true,
            location_name: true,
            location_address: true,
            location_lat: true,
            location_lng: true,
            planned_arrival: true,
            actual_arrival: true,
            actual_departure: true,
            leg_index: true,
            location_coordinate_precision: true,
          },
        },
      },
    }),
  ]);

  const tripIds = trips.map((t) => t.id);
  const tripLocations = await loadLatestTripFixes(db, tripIds);

  return buildLiveUnits({
    vehicles: vehicles as unknown as LiveVehicleRow[],
    trips: trips as unknown as LiveTripRow[],
    tripLocations,
  });
}

// ── Trip media (loading / delivery photos, delay videos) per stop ────────────

export type LiveMediaKind = 'pod' | 'photo' | 'video';

/** What the photo is of, from the driver app's `operation` tag. */
export type LiveMediaStage = 'loaded' | 'arrived' | 'stop' | 'delivered' | 'delay' | 'log' | 'other';

export interface LiveMediaItem {
  id: string;
  kind: LiveMediaKind;
  stage: LiveMediaStage;
  url: string;
  mime: string | null;
  /** When the photo was taken (the phone's GPS fix time), else when it was uploaded. */
  captured_at: string;
  /** When it reached the server. */
  uploaded_at?: string;
  /** Where the phone was when the photo was taken (geotag), if the app sent it. */
  gps?: { lat: number; lng: number } | null;
  /** Set when the office moved it here while taking the trip back a step (services/tripStepBack). */
  moved_at?: string | null;
  /** Trip log screenshots (shared-types tripLog): which send it came in, and where. */
  log_entry?: string | null;
  place?: string | null;
}

export interface LiveStopMedia {
  stop_id: string;
  sequence: number;
  delay: { reason: string | null; note: string | null; logged_at: string | null } | null;
  media: LiveMediaItem[];
}

export interface LiveTripMedia {
  stops: LiveStopMedia[];
  /** Uploads that can't be tied to a stop (older app builds). */
  unplaced: LiveMediaItem[];
}

export interface TripMediaStopRow {
  id: string;
  stop_sequence: number;
  actual_arrival: Date | null;
  delay_reason: string | null;
  delay_note: string | null;
  delay_logged_at: Date | null;
}

export interface TripMediaDocRow {
  id: string;
  doc_type: string | null;
  file_url: string;
  mime_type: string | null;
  ai_extracted_json: unknown;
  createdAt: Date;
  files: Array<{ id: string; file_url: string; mime_type: string | null }>;
}

const VIDEO_EXT = /\.(mp4|mov|webm|avi|mkv|3gp|ogv)$/i;

function mediaKind(docType: string | null, url: string, mime: string | null): LiveMediaKind {
  if ((mime ?? '').startsWith('video/') || VIDEO_EXT.test(url)) return 'video';
  return docType === 'POD' ? 'pod' : 'photo';
}

/**
 * The driver app tags each upload with the step it was taken at: `pickup`,
 * `return_loading`, `pickup_arrival`, `intermediate_stop`, `delivery`,
 * `delay`, … Older uploads have no tag and fall back to the document type.
 */
export function mediaStage(operation: unknown, docType: string | null): LiveMediaStage {
  const op = typeof operation === 'string' ? operation.toLowerCase() : '';
  if (op === 'log') return 'log';
  if (op.includes('delay')) return 'delay';
  if (op.includes('arrival')) return 'arrived';
  if (op.includes('intermediate') || op === 'stop') return 'stop';
  if (op.includes('delivery') || op.includes('pod')) return 'delivered';
  if (op.includes('loading') || op.includes('pickup')) return 'loaded';
  if (!op) return docType === 'POD' ? 'delivered' : docType === 'Waybill' ? 'loaded' : 'other';
  return 'other';
}

/**
 * The stop the truck was heading for at a moment: the first stop not yet
 * arrived at by then. Used for the delay video, which the app uploads without
 * a stop — a delay is always on the way to the next stop.
 */
function stopHeadingAt(stops: TripMediaStopRow[], at: Date): TripMediaStopRow | undefined {
  const t = new Date(at).getTime();
  return stops.find((s) => s.actual_arrival == null || new Date(s.actual_arrival).getTime() > t);
}

/**
 * Sorts a trip's driver uploads onto the stops they were taken at, using the
 * stop the app recorded (`ai_extracted_json.stop_id`). Delay videos carry no
 * stop, so they go on the stop the truck was heading for when uploaded.
 * Anything else without a stop is returned as `unplaced` rather than guessed.
 * The driver's typed delay reason is on the stop itself (`delay_note`),
 * written when the delay is reported.
 */
export function groupTripMedia(stops: TripMediaStopRow[], docs: TripMediaDocRow[]): LiveTripMedia {
  const ordered = [...stops].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const byStop = new Map<string, LiveStopMedia>(
    ordered.map((s) => [
      s.id,
      {
        stop_id: s.id,
        sequence: s.stop_sequence,
        delay: s.delay_reason || s.delay_note
          ? { reason: s.delay_reason, note: s.delay_note, logged_at: iso(s.delay_logged_at) }
          : null,
        media: [],
      },
    ]),
  );
  const unplaced: LiveMediaItem[] = [];

  for (const d of [...docs].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())) {
    const meta = (d.ai_extracted_json ?? {}) as {
      stop_id?: unknown; operation?: unknown; log_entry?: unknown; place?: unknown;
      gps?: { captured_at?: unknown; latitude?: unknown; longitude?: unknown };
      moved_by_step_back?: { at?: unknown };
      moved_by_office?: { at?: unknown };
    };
    const captured = typeof meta.gps?.captured_at === 'string' ? meta.gps.captured_at : iso(d.createdAt)!;
    const stage = mediaStage(meta.operation, d.doc_type);
    const lat = Number(meta.gps?.latitude);
    const lng = Number(meta.gps?.longitude);
    const gps = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
    const movedAt = typeof meta.moved_by_office?.at === 'string' ? meta.moved_by_office.at
      : typeof meta.moved_by_step_back?.at === 'string' ? meta.moved_by_step_back.at : null;
    const item = (id: string, url: string, mime: string | null): LiveMediaItem => ({
      id, kind: mediaKind(d.doc_type, url, mime), stage, url, mime, captured_at: captured,
      uploaded_at: iso(d.createdAt)!, gps, moved_at: movedAt,
      ...(stage === 'log' && typeof meta.log_entry === 'string'
        ? { log_entry: meta.log_entry, place: typeof meta.place === 'string' ? meta.place : null }
        : {}),
    });
    // An office upload keeps its first file both on the document and in `files`: one photo, listed
    // once (TestFlight 26 Dec: "one photo added … becomes 2").
    const items = [item(d.id, d.file_url, d.mime_type), ...d.files.filter((f) => f.file_url !== d.file_url).map((f) => item(f.id, f.file_url, f.mime_type))];

    let target = typeof meta.stop_id === 'string' ? byStop.get(meta.stop_id) : undefined;
    if (!target && stage === 'delay') {
      const s = stopHeadingAt(ordered, d.createdAt);
      target = s ? byStop.get(s.id) : undefined;
    }
    (target ? target.media : unplaced).push(...items);
  }

  return { stops: [...byStop.values()], unplaced };
}

/** Media for one trip. Null when the trip does not exist. */
export async function loadTripMedia(db: PrismaClient, tripId: string): Promise<LiveTripMedia | null> {
  const trip = await db.trip.findFirst({
    where: { id: tripId, deletedAt: null },
    select: {
      stops: {
        where: { deletedAt: null },
        select: { id: true, stop_sequence: true, actual_arrival: true, delay_reason: true, delay_note: true, delay_logged_at: true },
      },
    },
  });
  if (!trip) return null;
  const docs = await db.document.findMany({
    where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, doc_type: { in: ['POD', 'Waybill'] } },
    select: {
      id: true,
      doc_type: true,
      file_url: true,
      mime_type: true,
      ai_extracted_json: true,
      createdAt: true,
      files: { where: { deletedAt: null }, orderBy: { displayOrder: 'asc' }, select: { id: true, file_url: true, mime_type: true } },
    },
  });
  return groupTripMedia(trip.stops as TripMediaStopRow[], docs as unknown as TripMediaDocRow[]);
}
