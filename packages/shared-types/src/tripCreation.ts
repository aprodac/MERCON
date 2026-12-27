/**
 * Create-trip logic shared by the web dashboard wizard and the operator app,
 * so both build the same rows, save the same quotations and apply the same
 * checks. Pure TypeScript — no React, no date library: the caller passes in
 * how to turn a local date + time into UTC (the web uses date-fns-tz, the
 * operator app uses `zonedWallTimeToUtcIso` below).
 */
import { tripsPerTruckMonth, type QuotationTermsLike } from './quotationPricing';
import { buildTripStops, isRoundTripCategory, type BuiltTripStop } from './tripRoute';
import { quotationMatchesRoute, type RouteLegs, type RouteStopRef } from './quotationMatching';
import { normalizeSaudiPlate } from './saudiPlate';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(str?: string | null): boolean {
  if (!str) return false;
  return UUID_RE.test(str.trim());
}

const safeUuid = (id?: string | null): string | null => (id && isUuid(id) ? id : null);

/* ─── Taxonomy labels ───────────────────────────────────────────────────── */

/** Display names for LINE_TYPES. A new trip type is added here and in LINE_TYPES — both apps pick it up. */
export const LINE_TYPE_LABELS: Record<string, string> = {
  SINGLE_TRIP: 'Single trip',
  ROUND_TRIP: 'Round trip',
  '10_HRS': '10 hours duty',
  '12_HRS': '12 hours duty',
};

export function lineTypeLabel(value?: string | null): string {
  if (!value) return '';
  return LINE_TYPE_LABELS[value] ?? value;
}

/** Truck classes a trip / quotation is priced for (same defaults as the web taxonomy). */
export const TRUCK_CLASSES = ['3-4 TON', '5 TON', '8 TON', '10 TON', '20 TON', '40 FEET'] as const;

/** A free-text class ("6.5M-10TON", "10 ton") as one of TRUCK_CLASSES; unknown → '10 TON'. */
export function normalizeTruckClass(val?: string | null): string {
  if (!val) return '10 TON';
  const s = String(val).toUpperCase().replace(/_/g, ' ').trim();
  if (/\b(40\s*FEET|40\s*FT|CONTAINER)\b/i.test(s)) return '40 FEET';
  if (/\b(20\s*TON|24\s*TON|13\.5M[-_]20TON)\b/i.test(s)) return '20 TON';
  if (/\b(10\s*TON|6\.5M[-_]10TON)\b/i.test(s)) return '10 TON';
  if (/\b(8\s*TON)\b/i.test(s)) return '8 TON';
  if (/\b(5\s*TON|5M[-_]5TON)\b/i.test(s)) return '5 TON';
  if (/\b(3[-–]?4\s*TON|3TON\/4TON|3\s*TON|4\s*TON)\b/i.test(s)) return '3-4 TON';
  return '10 TON';
}

/** The truck classes by capacity: over `over` kg, up to `upTo` (null = no limit). An 8-ton truck is its own class. */
export const TRUCK_CLASS_RANGES: { truckClass: string; over: number; upTo: number | null }[] = [
  { truckClass: '3-4 TON', over: 0, upTo: 4000 },
  { truckClass: '5 TON', over: 4000, upTo: 5000 },
  { truckClass: '8 TON', over: 5000, upTo: 8000 },
  { truckClass: '10 TON', over: 8000, upTo: 10000 },
  { truckClass: '20 TON', over: 10000, upTo: 20000 },
  { truckClass: '40 FEET', over: 20000, upTo: null },
];
export const truckClassRange = (truckClass: string) => TRUCK_CLASS_RANGES.find((r) => r.truckClass === truckClass) ?? null;
export const truckClassOfCapacity = (kg: number | null | undefined): string | null =>
  (kg != null && kg > 0 ? TRUCK_CLASS_RANGES.find((r) => kg > r.over && (r.upTo == null || kg <= r.upTo))!.truckClass : null);

/** The truck models offered on the truck form; any other name can be typed (TestFlight 22 Dec). */
export const TRUCK_MODELS = ['FTR', 'FSR', 'Dyna'];
/** A truck's model year: 4 digits, 1970 to next year (the API checks the same). */
export const isTruckYear = (v: string | number) => /^\d{4}$/.test(String(v)) && Number(v) >= 1970 && Number(v) <= new Date().getFullYear() + 1;

/** A vehicle's class from its capacity, falling back to its asset type text. */
export function truckClassOfVehicle(v: { capacity_kg?: number | null; asset_type?: string | null }): string {
  return truckClassOfCapacity(v.capacity_kg) ?? normalizeTruckClass(v.asset_type);
}

/* ─── Route ─────────────────────────────────────────────────────────────── */

export interface TripSlotRoute {
  origin?: string;
  originName?: string;
  originAddress?: string;
  originLocationId?: string | null;
  originLat?: number | null;
  originLng?: number | null;
  originPrecision?: string;
  updateCanonicalOrigin?: boolean;

  destination?: string;
  destinationName?: string;
  destinationAddress?: string;
  destinationLocationId?: string | null;
  destinationLat?: number | null;
  destinationLng?: number | null;
  destinationPrecision?: string;
  updateCanonicalDestination?: boolean;

  intermediateLocations?: string[];
  intermediateLocationIds?: (string | null)[];
  /** A stop's own pin for this trip (e.g. a warehouse in that city), by index; null = the place's pin. */
  intermediateStopPins?: (SlotStopPin | null)[];
  /** Load or Offload at each stop in between, by index (WhatsApp 5 Nov #8135); missing = Offload. */
  intermediateStopTypes?: (StopKind | null)[];

  returnOrigin?: string;
  returnOriginLocationId?: string | null;
  returnOriginLat?: number | null;
  returnOriginLng?: number | null;

  returnDestination?: string;
  returnDestinationLocationId?: string | null;
  returnDestinationLat?: number | null;
  returnDestinationLng?: number | null;

  returnIntermediateLocations?: string[];
  returnIntermediateLocationIds?: (string | null)[];
  returnIntermediateStopPins?: (SlotStopPin | null)[];
  returnIntermediateStopTypes?: (StopKind | null)[];
}

/** What happens at a stop in between: Load (Pickup) or Offload (Dropoff). */
export type StopKind = 'Pickup' | 'Dropoff';

/** The kind of the stop in between at `index`; Offload unless it was set to Load. */
export const stopKindAt = (types: (StopKind | null)[] | undefined, index: number): StopKind =>
  types?.[index] === 'Pickup' ? 'Pickup' : 'Dropoff';

/** The exact spot of one stop on this trip, set on the create form. */
export interface SlotStopPin {
  lat: number;
  lng: number;
  address?: string | null;
  /** EXACT (pasted link / map moved by hand) or APPROXIMATE (a search pick). */
  precision: string;
}

/** A leg's in-between stops as trip stops, each with its place and, when set, this trip's own pin. */
function midStops(
  names: string[] | undefined,
  ids: (string | null)[] | undefined,
  pins: (SlotStopPin | null)[] | undefined,
  types?: (StopKind | null)[],
) {
  return (names || [])
    .map((raw, idx) => {
      const name = (raw || '').trim();
      const pin = pins?.[idx];
      return {
        name,
        location_id: safeUuid(ids?.[idx]),
        stop_type: stopKindAt(types, idx),
        ...(pin ? { lat: pin.lat, lng: pin.lng, coordinate_precision: pin.precision, ...(pin.address ? { address: pin.address } : {}) } : {}),
      };
    })
    .filter((m) => m.name);
}

/**
 * A round trip's return leg that starts / ends at the drop-off / pickup itself
 * is the same spot — when the trip has its own pin there (e.g. the customer's
 * warehouse), the return stop gets it too instead of the place's general pin.
 */
function sameSpotAs(slot: TripSlotRoute, which: 'origin' | 'destination'): { lat?: number; lng?: number; address?: string; coordinate_precision?: string } {
  const lat = which === 'origin' ? slot.originLat : slot.destinationLat;
  const lng = which === 'origin' ? slot.originLng : slot.destinationLng;
  const precision = which === 'origin' ? slot.originPrecision : slot.destinationPrecision;
  if (lat == null || lng == null || !precision) return {};
  const address = which === 'origin' ? slot.originAddress : slot.destinationAddress;
  return { lat, lng, coordinate_precision: precision, ...(address ? { address } : {}) };
}

/** The slot's route as trip stops (outbound, plus the return leg for a round trip). */
export function buildStopsFromSlot(slot: TripSlotRoute, isRound: boolean): BuiltTripStop[] {
  const originStr = (slot.origin || '').trim();
  const destStr = (slot.destination || '').trim();

  const returnStart = (slot.returnOrigin || '').trim() || destStr;
  const returnEnd = (slot.returnDestination || '').trim() || originStr;
  const retStartSpot = slot.returnOriginLat == null && returnStart === destStr ? sameSpotAs(slot, 'destination') : {};
  const retEndSpot = slot.returnDestinationLat == null && returnEnd === originStr ? sameSpotAs(slot, 'origin') : {};

  return buildTripStops({
    origin: {
      name: slot.originName || originStr,
      address: slot.originAddress || null,
      location_id: safeUuid(slot.originLocationId),
      lat: slot.originLat ?? null,
      lng: slot.originLng ?? null,
      coordinate_precision: slot.originPrecision || (slot.originLat != null ? 'APPROXIMATE' : 'UNKNOWN'),
      update_canonical_location: slot.updateCanonicalOrigin === true,
    },
    intermediates: midStops(slot.intermediateLocations, slot.intermediateLocationIds, slot.intermediateStopPins, slot.intermediateStopTypes),
    destination: {
      name: slot.destinationName || destStr,
      address: slot.destinationAddress || null,
      location_id: safeUuid(slot.destinationLocationId),
      lat: slot.destinationLat ?? null,
      lng: slot.destinationLng ?? null,
      coordinate_precision: slot.destinationPrecision || (slot.destinationLat != null ? 'APPROXIMATE' : 'UNKNOWN'),
      update_canonical_location: slot.updateCanonicalDestination === true,
    },
    isRound,
    returnOrigin: isRound
      ? {
          name: returnStart,
          location_id: safeUuid(slot.returnOriginLocationId || (returnStart === destStr ? slot.destinationLocationId : null)),
          ...retStartSpot,
          lat: slot.returnOriginLat ?? retStartSpot.lat ?? null,
          lng: slot.returnOriginLng ?? retStartSpot.lng ?? null,
        }
      : undefined,
    returnIntermediates: isRound
      ? midStops(slot.returnIntermediateLocations, slot.returnIntermediateLocationIds, slot.returnIntermediateStopPins, slot.returnIntermediateStopTypes)
      : undefined,
    returnDestination: isRound
      ? {
          name: returnEnd,
          location_id: safeUuid(slot.returnDestinationLocationId || (returnEnd === originStr ? slot.originLocationId : null)),
          ...retEndSpot,
          lat: slot.returnDestinationLat ?? retEndSpot.lat ?? null,
          lng: slot.returnDestinationLng ?? retEndSpot.lng ?? null,
        }
      : undefined,
  });
}

/**
 * The route as legs for quotation matching: every stop, in order —
 * outbound [origin, …stops, destination] and, for a round trip, return
 * [return loading (default: destination), …return stops, final drop (default: origin)].
 */
export function routeLegsFromSlot(slot: TripSlotRoute, isRound: boolean): RouteLegs {
  // Some fields hold a Location id in the name slot — treat it as the id.
  const ref = (name?: string | null, id?: string | null): RouteStopRef => {
    const n = (name || '').trim();
    const resolvedId = safeUuid(id ?? null) ?? safeUuid(n);
    return { id: resolvedId, name: resolvedId && isUuid(n) ? null : n || null };
  };
  const origin = ref(slot.originName || slot.origin, slot.originLocationId);
  const destination = ref(slot.destinationName || slot.destination, slot.destinationLocationId);
  const mids = (names?: string[], ids?: (string | null)[]) =>
    (names || [])
      .map((n, i) => ({ n: (n || '').trim(), id: ids?.[i] ?? null }))
      .filter((x) => x.n || x.id)
      .map((x) => ref(x.n, x.id));
  const outbound = [origin, ...mids(slot.intermediateLocations, slot.intermediateLocationIds), destination];
  if (!isRound) return [outbound];
  const retStart = (slot.returnOrigin || '').trim() ? ref(slot.returnOrigin, slot.returnOriginLocationId) : destination;
  const retEnd = (slot.returnDestination || '').trim() ? ref(slot.returnDestination, slot.returnDestinationLocationId) : origin;
  return [outbound, [retStart, ...mids(slot.returnIntermediateLocations, slot.returnIntermediateLocationIds), retEnd]];
}

/* ─── Quotations ────────────────────────────────────────────────────────── */

export interface QuotationLike {
  id?: string;
  name?: string | null;
  rate?: number | string | null;
  base_price?: number | string | null;
  driver_payout?: number | string | null;
  driver_charge?: number | string | null;
  default_trip_charge?: number | string | null;
  line_type?: string | null;
  rate_category?: string | null;
  billing_type?: string | null;
  pricing_basis?: string | null;
  vehicle_type?: string | null;
  vehicle_class?: string | null;
  source_vehicle_label?: string | null;
  customer_id?: string | null;
  customerId?: string | null;
  stops?: any[] | null;
}

/**
 * The customer's quotations that cover exactly this route — every stop,
 * outbound and return, in order — and the same trip shape (round or not).
 * Adding a stop therefore leaves no match, which is what opens "Define quotation".
 */
export function quotationsForRoute<T extends QuotationLike>(quotations: T[], slot: TripSlotRoute, rateCategory: string): T[] {
  const isRound = isRoundTripCategory(rateCategory || '');
  const legs = routeLegsFromSlot(slot, isRound);
  return quotations.filter((q) => {
    if (isRound !== isRoundTripCategory(String(q.line_type || q.rate_category || ''))) return false;
    return quotationMatchesRoute(q as any, legs, isRound);
  });
}

/**
 * What a quotation puts into the form when it's applied: the customer rate
 * (the quotation's own rate — a monthly rate is divided per trip at submit),
 * the driver payout, and the truck class it was priced for.
 */
export function pricingFromQuotation(q: QuotationLike): {
  billingAmount: string;
  driverPayout: string;
  vehicleClass: string | null;
} | null {
  const rate = Number(q.rate ?? q.base_price ?? 0);
  if (!(rate > 0)) return null;
  const payout = q.driver_payout ?? q.driver_charge;
  return {
    billingAmount: String(rate),
    driverPayout: payout != null && payout !== '' ? String(payout) : '',
    vehicleClass: q.vehicle_type || q.vehicle_class || q.source_vehicle_label || null,
  };
}

export interface InlineQuotationContext {
  customerId: string;
  vehicleType: string;
  rateCategory: string;
  billingType: string;
  isThirdParty: boolean;
  /** Location ids resolved (or created) for origin / destination before saving. */
  originLocationId?: string | null;
  destinationLocationId?: string | null;
}

/** Fields of a trip slot that define a new quotation saved at submit. */
export interface QuotationSlotInput extends TripSlotRoute {
  origin: string;
  destination: string;
  billingAmount: string;
  tripCharges?: string;
  driverPayout?: string;
  pricingBasis?: string;
  rateReason?: string;
}

/**
 * The POST /quotations body for a price defined while creating a trip. It
 * stores every stop (and the return leg of a round trip) so it only ever
 * matches this exact route again.
 */
export function buildQuotationFromSlot(slot: QuotationSlotInput, ctx: InlineQuotationContext): Record<string, unknown> {
  const origin = (slot.origin || '').trim();
  const destination = (slot.destination || '').trim();
  const origId = ctx.originLocationId ?? slot.originLocationId ?? null;
  const destId = ctx.destinationLocationId ?? slot.destinationLocationId ?? null;

  const intermediateStops = (slot.intermediateLocations || []).map((locVal: string, idx: number) => {
    const locId = slot.intermediateLocationIds?.[idx] || (isUuid(locVal) ? locVal : null);
    return {
      sequence: idx + 2,
      location_id: locId || null,
      source_label: locVal || null,
      stop_type: stopKindAt(slot.intermediateStopTypes, idx),
    };
  });

  const quotationStops: Array<Record<string, unknown>> = [
    { sequence: 1, leg_index: 0, location_id: origId || null, source_label: origin || null, stop_type: 'Pickup' },
    ...intermediateStops.map((st) => ({ ...st, leg_index: 0 })),
    { sequence: intermediateStops.length + 2, leg_index: 0, location_id: destId || null, source_label: destination || null, stop_type: 'Dropoff' },
  ];

  if (isRoundTripCategory(ctx.rateCategory)) {
    const retStartName = (slot.returnOrigin || '').trim() || destination;
    const retStartId = safeUuid(slot.returnOriginLocationId) || (retStartName === destination ? destId || null : null);
    const retEndName = (slot.returnDestination || '').trim() || origin;
    const retEndId = safeUuid(slot.returnDestinationLocationId) || (retEndName === origin ? origId || null : null);
    const retMids = (slot.returnIntermediateLocations || [])
      .map((locVal: string, idx: number) => ({
        locVal: (locVal || '').trim(),
        locId: slot.returnIntermediateLocationIds?.[idx] || (isUuid(locVal) ? locVal : null),
        kind: stopKindAt(slot.returnIntermediateStopTypes, idx),
      }))
      .filter((x) => x.locVal || x.locId);
    let seq = quotationStops.length + 1;
    quotationStops.push({ sequence: seq++, leg_index: 1, location_id: retStartId, source_label: retStartName || null, stop_type: 'Pickup' });
    retMids.forEach((m) =>
      quotationStops.push({ sequence: seq++, leg_index: 1, location_id: m.locId || null, source_label: m.locVal || null, stop_type: m.kind }),
    );
    quotationStops.push({ sequence: seq++, leg_index: 1, location_id: retEndId, source_label: retEndName || null, stop_type: 'Dropoff' });
  }

  const driverPayout = ctx.isThirdParty
    ? null
    : slot.driverPayout !== undefined
    ? Number(slot.driverPayout)
    : Number(slot.tripCharges) || null;

  return {
    name: `${origin || 'Origin'} → ${destination || 'Destination'}`,
    rate: Number(slot.billingAmount),
    base_price: Number(slot.billingAmount),
    driver_payout: driverPayout,
    customerId: ctx.customerId,
    origin_location_id: origId || null,
    destination_location_id: destId || null,
    origin_name: origId ? null : origin || null,
    destination_name: destId ? null : destination || null,
    origin_lat: slot.originLat ?? null,
    origin_lng: slot.originLng ?? null,
    destination_lat: slot.destinationLat ?? null,
    destination_lng: slot.destinationLng ?? null,
    vehicle_class: ctx.vehicleType || null,
    source_vehicle_label: ctx.vehicleType || null,
    vehicle_type: ctx.vehicleType || null,
    line_type: ctx.rateCategory || null,
    billing_type: ctx.billingType || null,
    pricing_basis: slot.pricingBasis || 'Per Trip',
    stops: quotationStops,
    reason:
      slot.rateReason?.trim() ||
      `Created inline during trip dispatch for ${origin || 'origin'} → ${destination || 'destination'} (${ctx.vehicleType || 'Standard'})`,
    source: 'TRIP_CREATION',
  };
}

/* ─── Dates ─────────────────────────────────────────────────────────────── */

/** YYYY-MM-DD plus `days`, calendar arithmetic only (no timezone involved). */
export function addDaysToDateStr(dateStr: string, days: number): string {
  if (!dateStr) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Fixed offsets used when the runtime has no timezone database. */
const FALLBACK_TZ_OFFSET_MIN: Record<string, number> = {
  'Asia/Riyadh': 180,
  'Asia/Dubai': 240,
  'Asia/Kolkata': 330,
  UTC: 0,
};

/** How far `tz` is ahead of UTC at the instant `utcMs`, in ms. */
export function tzOffsetMs(utcMs: number, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(utcMs));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    if (Number.isNaN(asUtc)) throw new Error('bad parts');
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  } catch {
    return (FALLBACK_TZ_OFFSET_MIN[tz] ?? 180) * 60000;
  }
}

/**
 * A wall-clock date (YYYY-MM-DD) + time (HH:mm or HH:mm:ss) in `tz` as a UTC ISO string —
 * the same result as date-fns-tz `fromZonedTime`, without the dependency.
 * Without a time, the date is returned unchanged.
 */
export function zonedWallTimeToUtcIso(date: string, time: string | undefined, tz: string): string {
  if (!date || !time) return date;
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss = 0] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm, ss);
  // Take the offset that round-trips; in a DST gap neither does, so keep the first guess.
  // (In the repeated hour when clocks go back this picks the earlier instant — no DST in the Gulf.)
  const first = tzOffsetMs(wall, tz);
  const utc1 = wall - first;
  const second = tzOffsetMs(utc1, tz);
  if (second === first) return new Date(utc1).toISOString();
  const utc2 = wall - second;
  return new Date(tzOffsetMs(utc2, tz) === second ? utc2 : utc1).toISOString();
}

/* ─── Trip rows ─────────────────────────────────────────────────────────── */

export interface TripChargeInput {
  charge_type: string;
  amount: number;
  /** The driver's part of the charge, on top of the trip payout; the rest stays with the company. */
  driver_share?: number;
}

/** A trip slot as both apps hold it in the create-trip form. */
export interface TripSlotDraft extends QuotationSlotInput {
  id: string;
  date: string;
  pickupTime: string;
  dropoffDate?: string;
  dropoffTime: string;
  isOvernight?: boolean;
  /**
   * Minutes after pickup at which the truck reaches each outbound intermediate
   * stop (same order as the stops), from the travel-time estimate. Without it
   * the stops are spaced evenly between pickup and arrival.
   */
  intermediateArrivalOffsets?: number[];
  tripCharges: string;
  driverPayoutModified?: boolean;
  updateQuotationPayout?: boolean;
  saveAsQuotation?: boolean;
  saveAsRateCard?: boolean;
  rateMatched?: boolean;
  rateCardId?: string;
  matchedRateCard?: any;
  intermediateLocations: string[];
  intermediateStopFees?: string[];
  returnIntermediateStopFees?: string[];
  /** Round trip: when the truck loads for the way back, and arrives home. */
  returnPickupDate?: string;
  returnPickupTime?: string;
  returnDropoffDate?: string;
  returnDropoffTime?: string;
  /**
   * Days after the pickup day (0 = same day) for the drop-off, return loading
   * and arrival home. A monthly contract has times but no dates, so these say
   * which day of each run an event falls on (e.g. pickup Day 1 20:00, Jeddah
   * Day 2 10:00, return loading Day 2 20:00, home Day 3 10:00). When set they
   * win over the dates and over the "earlier time means next day" guess.
   */
  dropoffDay?: number;
  returnPickupDay?: number;
  returnDropoffDay?: number;
}

export interface DayAssignmentInput {
  driverId?: string;
  vehicleId?: string;
  coDriverId?: string;
  driverPayoutOverride?: number;
  coDriverPayoutOverride?: number;
}

export interface TripRowsInput {
  customerId: string;
  slots: TripSlotDraft[];
  vehicleType: string;
  rateCategory: string;
  billingType: string;
  assignmentType: string;
  masterDriver: string;
  masterCoDriver: string;
  masterVehicle: string;
  thirdPartyProviderId: string;
  thirdPartyDriverName: string;
  thirdPartyDriverPhone: string;
  thirdPartyVehiclePlate: string;
  thirdPartyCost: string;
  awbNumber: string;
  /** Keyed by date, by `${date}::${slotId}` (several slots), or by slot id. */
  dayAssignments: Record<string, DayAssignmentInput>;
  /** Monthly operating dates (YYYY-MM-DD) — or an extra trip's days when `scheduleDays`. */
  selectedDates: string[];
  /**
   * An extra trip booked on several days (operator app, TestFlight 8–9 Nov: "extra trips also
   * being able to schedule"): one trip per selected date, each priced per trip. Monthly
   * contracts always use the dates.
   */
  scheduleDays?: boolean;
  /** Extra charges added to every trip created (kept apart from billing_amount). */
  charges?: TripChargeInput[];
  /** Local date + time → UTC ISO string in the deployment timezone. */
  toUtcIso: (date: string, time: string) => string;
  /** Used when a slot has no date. Defaults to today's UTC date. */
  todayStr?: string;
}

/** One row of POST /trips/bulk-import. */
export interface TripImportRow {
  customer_id: string;
  planned_start: string;
  planned_end?: string;
  /** Monthly set day chosen by the office (YYYY-MM-DD); absent = automatic (06:00 rule). */
  set_day?: string | null;
  driver_id?: string;
  co_driver_id?: string;
  vehicle_id?: string;
  is_third_party?: boolean;
  third_party_provider_id?: string;
  third_party_driver_name?: string;
  third_party_driver_phone?: string;
  third_party_vehicle_plate?: string;
  third_party_vehicle_type?: string;
  third_party_cost?: number;
  rate_category?: string;
  billing_type?: string;
  vehicle_type?: string;
  origin?: string;
  destination?: string;
  stops: BuiltTripStop[];
  billing_amount?: number;
  trip_charges?: number;
  driver_charge?: number;
  driver_payout?: number;
  co_driver_payout?: number;
  update_quotation_driver_payout?: boolean;
  rate_card_id?: string;
  awb_number?: string;
  status: 'Scheduled' | 'Completed' | 'InTransit' | 'Draft';
  charges?: Array<{ charge_type: string; rate: number; quantity: number; amount: number; driver_share?: number }>;
}

const isMonthlyBilling = (slot: TripSlotDraft, billingType: string) =>
  slot.pricingBasis === 'Per Month' || slot.pricingBasis === 'PER_MONTH' || (billingType || '').toLowerCase().includes('monthly');

/**
 * The customer rate billed on one trip: a monthly rate is spread over the trips one truck does a
 * month (`terms.trips_per_truck_month`, 30 when the quotation doesn't say — quotationPricing).
 */
export function perTripBilling(slot: Pick<TripSlotDraft, 'billingAmount' | 'pricingBasis'>, billingType: string, terms?: QuotationTermsLike | null): number {
  const base = Number(slot.billingAmount) || 0;
  return isMonthlyBilling(slot as TripSlotDraft, billingType) && base > 0 ? base / tripsPerTruckMonth(terms) : base;
}

/** Whole days from one YYYY-MM-DD to another (negative if earlier). */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  if (!y1 || !y2) return 0;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

const validDay = (d: unknown): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0;

type ReturnLegSlot = Pick<
  TripSlotDraft,
  | 'date' | 'pickupTime' | 'dropoffDate' | 'dropoffTime' | 'isOvernight' | 'dropoffDay'
  | 'returnPickupDate' | 'returnPickupTime' | 'returnDropoffDate' | 'returnDropoffTime' | 'returnPickupDay' | 'returnDropoffDay'
>;

/**
 * Which day of the trip (0 = the pickup day) the return loading and arrival
 * home fall on. An explicit day wins, then a date (relative to the slot's
 * date), else a time at or before the previous event rolls to the next day.
 */
export function returnLegDayOffsets(slot: ReturnLegSlot): { pickup?: number; arrival?: number } {
  if (!slot.returnPickupTime) return {};
  const outbound = dropoffDayOffset(slot);
  const pickup = validDay(slot.returnPickupDay)
    ? slot.returnPickupDay
    : slot.returnPickupDate && slot.date
    ? Math.max(0, daysBetween(slot.date, slot.returnPickupDate))
    : slot.dropoffTime && slot.returnPickupTime < slot.dropoffTime
    ? outbound + 1
    : outbound;
  if (!slot.returnDropoffTime) return { pickup };
  const arrival = validDay(slot.returnDropoffDay)
    ? slot.returnDropoffDay
    : slot.returnDropoffDate && slot.date
    ? Math.max(0, daysBetween(slot.date, slot.returnDropoffDate))
    : slot.returnDropoffTime <= slot.returnPickupTime
    ? pickup + 1
    : pickup;
  return { pickup, arrival };
}

/**
 * The return leg's times for one trip date, as UTC ISO strings. Days are
 * relative to the pickup day, so a monthly contract shifts them to every
 * operating day.
 */
export function returnLegTimes(
  slot: ReturnLegSlot,
  tripDate: string,
  toUtcIso: (date: string, time: string) => string,
): { pickup?: string; arrival?: string } {
  const days = returnLegDayOffsets(slot);
  if (days.pickup === undefined || !slot.returnPickupTime) return {};
  const pickup = toUtcIso(addDaysToDateStr(tripDate, days.pickup), slot.returnPickupTime);
  if (days.arrival === undefined || !slot.returnDropoffTime) return { pickup };
  return { pickup, arrival: toUtcIso(addDaysToDateStr(tripDate, days.arrival), slot.returnDropoffTime) };
}

/**
 * Drops the schedule fields that don't apply to this kind of trip, so a value
 * left over from switching modes can't move a time: a monthly contract runs on
 * days ("Day 2"), so its return-leg dates go; a single trip runs on dates, so
 * its days go; days are only offered for round trips.
 */
export function slotScheduleFor<T extends TripSlotDraft>(slot: T, isMonthly: boolean, isRound: boolean): T {
  const noDays = { dropoffDay: undefined, returnPickupDay: undefined, returnDropoffDay: undefined };
  if (!isMonthly) return { ...slot, ...noDays };
  return { ...slot, returnPickupDate: '', returnDropoffDate: '', ...(isRound ? {} : noDays) };
}

/**
 * Days between pickup and drop-off. An explicit later drop-off date wins (a
 * trip can run several nights); otherwise a drop-off at or before the pickup
 * time — or a slot marked overnight — lands on the next day. For a monthly
 * contract the same offset is applied to every operating date.
 */
export function dropoffDayOffset(slot: Pick<TripSlotDraft, 'date' | 'pickupTime' | 'dropoffDate' | 'dropoffTime' | 'isOvernight' | 'dropoffDay'>): number {
  // An explicit day (monthly round trips) — 0 only when the drop-off is after pickup that day.
  if (validDay(slot.dropoffDay) && (slot.dropoffDay > 0 || !slot.pickupTime || !slot.dropoffTime || slot.dropoffTime > slot.pickupTime)) {
    return slot.dropoffDay;
  }
  if (slot.date && slot.dropoffDate && slot.dropoffDate > slot.date) {
    const [y1, m1, d1] = slot.date.split('-').map(Number);
    const [y2, m2, d2] = slot.dropoffDate.split('-').map(Number);
    const days = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
    if (days > 0) return days;
  }
  if (slot.isOvernight || (slot.pickupTime && slot.dropoffTime && slot.dropoffTime <= slot.pickupTime)) return 1;
  return 0;
}

/**
 * The driver payout for one trip of this slot: the first value actually
 * entered — an edited payout, then the lane's trip charge, then the matched
 * quotation's payout. Blank strings are skipped (a cleared field is not 0).
 */
export function resolveSlotDriverPayout(slot: Pick<TripSlotDraft, 'driverPayout' | 'tripCharges' | 'matchedRateCard'>): number {
  const candidates = [
    slot.driverPayout,
    slot.tripCharges,
    slot.matchedRateCard?.driver_payout,
    slot.matchedRateCard?.default_trip_charge,
    (slot as any).quotation?.driver_payout,
  ];
  for (const v of candidates) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
  }
  return 0;
}

/** Totals over built rows — what the review screen shows is exactly what is saved. */
export function summarizeTripRows(rows: TripImportRow[]): {
  trips: number;
  billing: number;
  charges: number;
  payout: number;
  thirdPartyCost: number;
} {
  const sum = (f: (r: TripImportRow) => number) => rows.reduce((a, r) => a + (f(r) || 0), 0);
  return {
    trips: rows.length,
    billing: sum((r) => Number(r.billing_amount)),
    charges: sum((r) => (r.charges || []).reduce((a, c) => a + (Number(c.amount) || 0), 0)),
    payout: sum((r) => (r.is_third_party ? 0 : Number(r.driver_payout) + Number(r.co_driver_payout || 0))),
    thirdPartyCost: sum((r) => (r.is_third_party ? Number(r.third_party_cost) : 0)),
  };
}

/**
 * Gives the stops between a leg's first and last stop a planned time. With
 * `offsetsMinutes` (minutes after `startIso`, one per middle stop) those are
 * used — clamped inside the leg; otherwise the stops are spaced evenly.
 * Exported for tests.
 */
export function fillIntermediateStopTimes(
  leg: Array<{ planned_arrival?: Date | string | null }>,
  startIso?: string,
  endIso?: string,
  offsetsMinutes?: number[],
): void {
  const middle = leg.slice(1, -1);
  if (middle.length === 0 || !startIso || !endIso) return;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return;
  const useOffsets =
    Array.isArray(offsetsMinutes) &&
    offsetsMinutes.length === middle.length &&
    offsetsMinutes.every((m) => Number.isFinite(m) && m > 0);
  middle.forEach((stop, i) => {
    const at = useOffsets
      ? Math.min(start + offsetsMinutes![i] * 60000, end)
      : start + ((end - start) * (i + 1)) / (middle.length + 1);
    stop.planned_arrival = new Date(Math.round(at / 60000) * 60000).toISOString();
  });
}

/**
 * The bulk-import rows for the form: one per slot, or one per slot per
 * operating date for a monthly contract.
 */
export function buildTripRows(input: TripRowsInput): TripImportRow[] {
  const {
    customerId, slots, vehicleType, rateCategory, billingType, assignmentType,
    masterDriver, masterCoDriver, masterVehicle, thirdPartyProviderId, thirdPartyDriverName,
    thirdPartyDriverPhone, thirdPartyVehiclePlate, thirdPartyCost, awbNumber, dayAssignments,
    selectedDates, toUtcIso,
  } = input;
  const todayStr = input.todayStr || new Date().toISOString().slice(0, 10);
  const charges = (input.charges || [])
    .filter((c) => c.charge_type?.trim() && Number(c.amount) > 0)
    .map((c) => ({ charge_type: c.charge_type.trim(), rate: Number(c.amount), quantity: 1, amount: Number(c.amount),
      // Only our own drivers get a share; a hired truck is paid through its partner cost.
      ...(assignmentType !== 'third_party' && Number(c.driver_share) > 0 ? { driver_share: Math.min(Number(c.driver_share), Number(c.amount)) } : {}),
    }));

  const rows: TripImportRow[] = [];
  const isMonthlyMode = (billingType === 'Monthly' || input.scheduleDays === true) && selectedDates.length > 0;
  const datesToSchedule: Array<string | null> = isMonthlyMode ? selectedDates : [null];
  const isRound = isRoundTripCategory(rateCategory);

  datesToSchedule.forEach((currentDateStr) => {
    slots.forEach((slot) => {
      const date = currentDateStr || slot.date || todayStr;
      const dateKey = slots.length > 1 ? `${date}::${slot.id}` : date;
      const assignment: DayAssignmentInput =
        dayAssignments[dateKey] || dayAssignments[date] || dayAssignments[slot.id] || { driverId: '', vehicleId: '' };

      const outboundFeesSum = (slot.intermediateStopFees || []).reduce((sum, f) => sum + (Number(f) || 0), 0);
      const returnFeesSum = (slot.returnIntermediateStopFees || []).reduce((sum, f) => sum + (Number(f) || 0), 0);
      const totalAmount = perTripBilling(slot, billingType, slot.matchedRateCard as QuotationTermsLike | null | undefined) + outboundFeesSum + returnFeesSum;

      const origin = (slot.origin || '').trim();
      const destination = (slot.destination || '').trim();
      const structuredStops = buildStopsFromSlot(slot, isRound);

      let outboundArrival: string | undefined;
      if (slot.dropoffTime) {
        outboundArrival = toUtcIso(addDaysToDateStr(date, dropoffDayOffset(slot)), slot.dropoffTime);
      }
      const plannedStart = toUtcIso(date, slot.pickupTime);
      const ret = isRound ? returnLegTimes(slot, date, toUtcIso) : {};
      // A round trip ends when the truck is back; otherwise at the outbound drop.
      const plannedEnd = ret.arrival || outboundArrival;

      // Planned time on each stop: pickup, outbound drop, return loading, final drop.
      const stopsWithTimes = structuredStops.map((st) => ({ ...st }));
      const leg0 = stopsWithTimes.filter((st) => st.leg_index === 0);
      const leg1 = stopsWithTimes.filter((st) => st.leg_index === 1);
      if (leg0[0] && slot.pickupTime) leg0[0].planned_arrival = plannedStart;
      if (leg0.length > 1 && outboundArrival) leg0[leg0.length - 1].planned_arrival = outboundArrival;
      if (leg1[0] && ret.pickup) leg1[0].planned_arrival = ret.pickup;
      if (leg1.length > 1 && ret.arrival) leg1[leg1.length - 1].planned_arrival = ret.arrival;
      // Stops in between: from the estimate's per-stop times, else spaced evenly.
      fillIntermediateStopTimes(leg0, plannedStart, outboundArrival, slot.intermediateArrivalOffsets);
      fillIntermediateStopTimes(leg1, ret.pickup, ret.arrival);

      const common = {
        customer_id: customerId,
        planned_start: plannedStart,
        planned_end: plannedEnd,
        rate_category: rateCategory || undefined,
        billing_type: billingType || undefined,
        vehicle_type: vehicleType || undefined,
        origin: origin || undefined,
        destination: destination || undefined,
        stops: stopsWithTimes,
        billing_amount: totalAmount > 0 ? totalAmount : undefined,
        awb_number: awbNumber?.trim() || undefined,
        status: 'Scheduled' as const,
        ...(charges.length > 0 ? { charges } : {}),
      };

      if (assignmentType === 'third_party') {
        const costVal = thirdPartyCost ? Number(thirdPartyCost) : Number(slot.tripCharges) || 0;
        rows.push({
          ...common,
          is_third_party: true,
          third_party_provider_id: safeUuid(thirdPartyProviderId) || undefined,
          third_party_driver_name: thirdPartyDriverName.trim() || undefined,
          third_party_driver_phone: thirdPartyDriverPhone.trim() || undefined,
          third_party_vehicle_plate: tidyPlate(thirdPartyVehiclePlate),
          third_party_vehicle_type: vehicleType || undefined,
          third_party_cost: costVal,
          trip_charges: costVal,
          rate_card_id: safeUuid(slot.rateCardId) || undefined,
        });
        return;
      }

      // A day set to 'unassigned' ("assign later") has nobody — it must not
      // fall back to the main driver. An empty day value inherits the main one.
      const pick = (dayValue?: string, master?: string) =>
        dayValue === 'unassigned'
          ? undefined
          : dayValue
          ? dayValue
          : master && master !== 'unassigned'
          ? master
          : undefined;
      const driverId = pick(assignment.driverId, masterDriver);
      const vehicleId = pick(assignment.vehicleId, masterVehicle);
      const coDriverId = pick(assignment.coDriverId, masterCoDriver);

      const baseRateCardPayout = resolveSlotDriverPayout(slot);
      // An explicit updateQuotationPayout (e.g. "Save it on the quotation too" unticked) wins;
      // otherwise an edited payout is written back to the quotation.
      const shouldUpdateQuotation = Boolean(slot.updateQuotationPayout ?? slot.driverPayoutModified);

      let finalDriverPayout = baseRateCardPayout;
      let finalCoDriverPayout = 0;
      if (coDriverId) {
        // Equal 50/50 split of the payout unless the day says otherwise.
        finalDriverPayout =
          assignment.driverPayoutOverride !== undefined
            ? Number(assignment.driverPayoutOverride)
            : Math.round((baseRateCardPayout / 2) * 100) / 100;
        finalCoDriverPayout =
          assignment.coDriverPayoutOverride !== undefined
            ? Number(assignment.coDriverPayoutOverride)
            : Math.round((baseRateCardPayout / 2) * 100) / 100;
      } else if (assignment.driverPayoutOverride !== undefined) {
        finalDriverPayout = Number(assignment.driverPayoutOverride);
      }

      rows.push({
        ...common,
        driver_id: safeUuid(driverId) || undefined,
        co_driver_id: safeUuid(coDriverId) || undefined,
        vehicle_id: safeUuid(vehicleId) || undefined,
        trip_charges: baseRateCardPayout,
        driver_charge: finalDriverPayout,
        driver_payout: finalDriverPayout,
        co_driver_payout: finalCoDriverPayout,
        update_quotation_driver_payout: shouldUpdateQuotation,
        rate_card_id: safeUuid(slot.rateCardId || slot.matchedRateCard?.id) || undefined,
      });
    });
  });

  return rows;
}

/* ─── Monthly roster ────────────────────────────────────────────────────── */

/** One driver (with truck and optional co-driver) of a monthly contract's crew. */
export interface MonthlyCrewMember {
  driverId: string;
  vehicleId: string;
  coDriverId?: string;
  /** Per-trip split when there is a co-driver; the default is 50/50 of the lane payout. */
  driverPayoutOverride?: number;
  coDriverPayoutOverride?: number;
}

/**
 * Who works each operating day. With one crew member every day is theirs; with
 * several they take turns day by day in date order. Days changed by hand
 * (`overrides`) win over the rotation, field by field.
 */
export function buildMonthlyRoster(input: {
  dates: string[];
  crew: MonthlyCrewMember[];
  overrides?: Record<string, Partial<DayAssignmentInput>>;
}): Record<string, DayAssignmentInput & { driverId: string; vehicleId: string }> {
  const crew = input.crew.length > 0 ? input.crew : [{ driverId: '', vehicleId: '' }];
  const out: Record<string, DayAssignmentInput & { driverId: string; vehicleId: string }> = {};
  [...input.dates].sort().forEach((date, idx) => {
    const base = crew[idx % crew.length];
    const day: DayAssignmentInput & { driverId: string; vehicleId: string } = {
      driverId: base.driverId,
      vehicleId: base.vehicleId,
      ...(base.coDriverId ? { coDriverId: base.coDriverId } : {}),
      ...(base.driverPayoutOverride !== undefined ? { driverPayoutOverride: base.driverPayoutOverride } : {}),
      ...(base.coDriverPayoutOverride !== undefined ? { coDriverPayoutOverride: base.coDriverPayoutOverride } : {}),
    };
    const o = input.overrides?.[date];
    if (o) {
      Object.assign(day, o);
      day.driverId = day.driverId ?? '';
      day.vehicleId = day.vehicleId ?? '';
      // Removing the co-driver on a day also drops that day's split.
      if (o.coDriverId === '') {
        delete day.coDriverId;
        delete day.driverPayoutOverride;
        delete day.coDriverPayoutOverride;
      }
    }
    out[date] = day;
  });
  return out;
}

/* ─── Validation ────────────────────────────────────────────────────────── */

export interface TripValidationInput {
  customerId: string;
  /** Needed to check round-trip return times. */
  rateCategory?: string;
  slots: TripSlotDraft[];
  billingType: string;
  assignmentType: string;
  masterDriver: string;
  masterVehicle: string;
  thirdPartyProviderId: string;
  thirdPartyDriverName: string;
  thirdPartyCost: string;
  /** Optional: when given, must be a Saudi plate (or empty / "Assign Later"). */
  thirdPartyVehiclePlate?: string;
  selectedDates: string[];
  /** An extra trip booked on several days: the dates stand in for the slot's own date. */
  scheduleDays?: boolean;
  toUtcIso: (date: string, time: string) => string;
}

export type TripValidationSection = 'customer' | 'route' | 'price' | 'schedule' | 'assignment';

export interface TripValidationIssue {
  section: TripValidationSection;
  /** Field key, suffixed with `-${slotId}` for per-slot fields. */
  field: string;
  message: string;
}

const hasValue = (v: unknown) => v !== undefined && v !== null && v !== '';

/** "dra 6484" → "DRA-6484"; anything that isn't a plate is sent as typed (the API refuses it). */
function tidyPlate(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  const checked = normalizeSaudiPlate(t);
  return checked.ok ? checked.plate : t;
}

/**
 * Everything that must be right before a trip can be created. Sections let
 * each screen show only its own issues (e.g. the route step checks 'customer',
 * 'route' and 'price').
 */
export function validateTripDraft(input: TripValidationInput): TripValidationIssue[] {
  const issues: TripValidationIssue[] = [];
  // Booked on operating days (a monthly contract, or an extra trip on several days): the dates
  // stand in for the slot's own date.
  const isMonthly = (input.billingType || '').toLowerCase() === 'monthly' || input.scheduleDays === true;
  const is3PL = input.assignmentType === 'third_party' || input.assignmentType === '3pl';

  if (!input.customerId) issues.push({ section: 'customer', field: 'customer', message: 'Customer is required' });

  if (!input.slots || input.slots.length === 0) {
    issues.push({ section: 'route', field: 'route', message: 'At least 1 route slot is required' });
  }

  (input.slots || []).forEach((slot, idx) => {
    // Name the route only when a trip has several — "Slot #1: …" read like a code error to operators.
    const many = (input.slots || []).length > 1;
    const label = !many ? '' : slot.origin && slot.destination ? `${slot.origin} → ${slot.destination}: ` : `Route ${idx + 1}: `;
    const key = (f: string) => `${f}-${slot.id}`;

    if (!slot.origin?.trim()) issues.push({ section: 'route', field: key('origin'), message: `${label}Choose the pickup place` });
    if (!slot.destination?.trim()) issues.push({ section: 'route', field: key('destination'), message: `${label}Choose the drop-off place` });

    const hasRateMatched = Boolean(slot.matchedRateCard || slot.rateMatched);
    const hasBilling = hasValue(slot.billingAmount) && Number(slot.billingAmount) > 0;
    if (!hasRateMatched && !hasBilling) {
      issues.push({ section: 'price', field: key('billingAmount'), message: `${label}Choose a quotation or enter the customer price` });
    }
    if (!is3PL) {
      if (!(resolveSlotDriverPayout(slot) > 0)) issues.push({ section: 'price', field: key('driverPayout'), message: `${label}Enter the driver payout` });
    }

    if (!isMonthly && !slot.date) issues.push({ section: 'schedule', field: key('date'), message: `${label}Choose the trip date` });
    if (!slot.pickupTime) issues.push({ section: 'schedule', field: key('pickup'), message: `${label}Choose the pickup time` });
    if (!slot.dropoffTime) issues.push({ section: 'schedule', field: key('dropoff'), message: `${label}Choose the drop-off time` });

    // A monthly contract's slot has no date of its own: check one operating day.
    const anchorDay = isMonthly ? [...input.selectedDates].sort()[0] || slot.date : slot.date;
    if (isRoundTripCategory(input.rateCategory || '') && slot.returnPickupTime && anchorDay) {
      try {
        const out = slot.dropoffTime ? new Date(input.toUtcIso(addDaysToDateStr(anchorDay, dropoffDayOffset(slot)), slot.dropoffTime)).getTime() : NaN;
        const ret = returnLegTimes(slot, anchorDay, input.toUtcIso);
        const rp = ret.pickup ? new Date(ret.pickup).getTime() : NaN;
        const ra = ret.arrival ? new Date(ret.arrival).getTime() : NaN;
        if (!isNaN(out) && !isNaN(rp) && rp < out) {
          issues.push({ section: 'schedule', field: key('returnPickup'), message: `${label}Return loading must be after the outbound arrival` });
        } else if (!isNaN(rp) && !isNaN(ra) && ra <= rp) {
          issues.push({ section: 'schedule', field: key('returnDropoff'), message: `${label}Return arrival must be after return loading` });
        }
      } catch {
        /* times are validated above */
      }
    }

    if (!isMonthly && slot.date && slot.pickupTime && slot.dropoffTime) {
      const dropoffDate = slot.dropoffDate || slot.date;
      if (dropoffDate < slot.date) {
        issues.push({ section: 'schedule', field: key('dropoff'), message: `${label}The drop-off date can't be before the trip date` });
      } else {
        try {
          const start = new Date(input.toUtcIso(slot.date, slot.pickupTime)).getTime();
          const end = new Date(input.toUtcIso(dropoffDate, slot.dropoffTime)).getTime();
          if (isNaN(start) || isNaN(end) || end <= start) {
            issues.push({ section: 'schedule', field: key('dropoff'), message: `${label}The drop-off time must be after the pickup time` });
          }
        } catch {
          issues.push({ section: 'schedule', field: key('dropoff'), message: `${label}Check the pickup and drop-off times` });
        }
      }
    }
  });

  if (is3PL && (!input.thirdPartyCost || Number(input.thirdPartyCost) <= 0)) {
    issues.push({ section: 'assignment', field: 'thirdPartyCost', message: '3PL Cost (SAR) is required' });
  }

  if (isMonthly && input.selectedDates.length === 0) {
    issues.push({ section: 'schedule', field: 'selectedDates', message: input.scheduleDays && (input.billingType || '').toLowerCase() !== 'monthly' ? 'Select at least 1 day on the calendar' : 'Select at least 1 operating date on the calendar' });
  }

  if (is3PL) {
    if (!input.thirdPartyProviderId && !input.thirdPartyDriverName) {
      issues.push({ section: 'assignment', field: 'thirdPartyProvider', message: '3PL Logistics Partner selection is required' });
    }
    const plate = (input.thirdPartyVehiclePlate ?? '').trim();
    if (plate && !/^assign later$/i.test(plate)) {
      const checked = normalizeSaudiPlate(plate);
      if (!checked.ok) issues.push({ section: 'assignment', field: 'thirdPartyVehiclePlate', message: `3PL plate: ${checked.reason}` });
    }
  } else if (!input.masterDriver && !input.masterVehicle) {
    issues.push({ section: 'assignment', field: 'assignment', message: 'Select an assignment choice: Driver & Vehicle or Assign Later' });
  }

  return issues;
}

/* ─── Past-dated trips ──────────────────────────────────────────────────── */

/** The calendar date (YYYY-MM-DD) of an instant in `tz`. */
export function dateInZone(ms: number, tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const y = get('year'), m = get('month'), d = get('day');
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    /* fall through */
  }
  return new Date(ms + (FALLBACK_TZ_OFFSET_MIN[tz] ?? 180) * 60000).toISOString().slice(0, 10);
}

/** One planned moment of a trip: where the truck is and when. */
export interface RunEvent {
  at: string;
  place: string;
  kind: 'pickup' | 'stop' | 'drop' | 'returnLoad' | 'returnStop' | 'home';
}

const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/**
 * A trip row's stops in order with their planned times — the whole run, way
 * back included (pickup → drop-off → return loading → home). Stops without a
 * time are left out.
 */
export function runEvents(row: Pick<TripImportRow, 'stops'>): RunEvent[] {
  const stops = [...(row.stops || [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const out = stops.filter((s) => s.leg_index === 0);
  const back = stops.filter((s) => s.leg_index === 1);
  const kindOf = (s: BuiltTripStop): RunEvent['kind'] => {
    if (s.leg_index === 1) return s === back[0] ? 'returnLoad' : s === back[back.length - 1] ? 'home' : 'returnStop';
    return s === out[0] ? 'pickup' : s === out[out.length - 1] ? 'drop' : 'stop';
  };
  return stops
    .filter((s) => s.planned_arrival)
    .map((s, i) => ({
      at: new Date(s.planned_arrival as string | Date).toISOString(),
      place: s.location_name && !UUIDISH.test(s.location_name) ? s.location_name : `Stop ${i + 1}`,
      kind: kindOf(s),
    }));
}

/** Two runs that overlap: the same driver or truck is still on the first when the second starts. */
export interface RosterClash {
  /** Indexes into the rows passed in. */
  first: number;
  second: number;
  driver: boolean;
  truck: boolean;
}

const realId = (id?: string) => Boolean(id && id !== 'unassigned');

/**
 * Runs whose crew or truck can't be in two places: a round trip that takes
 * 32 hours, booked every day with one driver and one truck, overlaps the next
 * day's run.
 */
export function rosterClashes(rows: Pick<TripImportRow, 'planned_start' | 'planned_end' | 'driver_id' | 'vehicle_id'>[]): RosterClash[] {
  const order = rows.map((_, i) => i).sort((a, b) => Date.parse(rows[a].planned_start) - Date.parse(rows[b].planned_start));
  const out: RosterClash[] = [];
  order.forEach((a, k) => {
    const end = rows[a].planned_end ? Date.parse(rows[a].planned_end as string) : NaN;
    if (isNaN(end)) return;
    for (const b of order.slice(k + 1)) {
      const start = Date.parse(rows[b].planned_start);
      if (isNaN(start) || start >= end) break;
      const driver = realId(rows[a].driver_id) && rows[a].driver_id === rows[b].driver_id;
      const truck = realId(rows[a].vehicle_id) && rows[a].vehicle_id === rows[b].vehicle_id;
      if (driver || truck) out.push({ first: a, second: b, driver, truck });
    }
  });
  return out;
}

/** How many rows start before `now`. */
export function countPastTrips(rows: Pick<TripImportRow, 'planned_start'>[], now: number = Date.now()): number {
  return rows.filter((r) => {
    const t = new Date(r.planned_start).getTime();
    return !isNaN(t) && t < now;
  }).length;
}

/**
 * Status for trips entered after the fact. Only rows that start before now
 * change: 'Completed' marks them done; 'Incomplete' keeps them live —
 * Scheduled if they were due today or yesterday (the server makes a past
 * Scheduled trip Delayed, shown as "Starting late" until the driver starts),
 * Draft if older. Future rows always stay Scheduled.
 *
 * 'Incomplete' used to give In Transit: a trip created at 11:12 for 11:00 read
 * "On the road" before the driver had even accepted it (TestFlight 3 Nov, TRP-0137).
 */
export function applyPastTripStatus<T extends Pick<TripImportRow, 'planned_start' | 'status'>>(
  rows: T[],
  choice: 'Completed' | 'Incomplete',
  tz: string,
  now: number = Date.now(),
): T[] {
  const yesterday = addDaysToDateStr(dateInZone(now, tz), -1);
  return rows.map((row) => {
    const t = new Date(row.planned_start).getTime();
    if (isNaN(t) || t >= now) return { ...row, status: 'Scheduled' };
    if (choice === 'Completed') return { ...row, status: 'Completed' };
    return { ...row, status: dateInZone(t, tz) < yesterday ? 'Draft' : 'Scheduled' };
  });
}
