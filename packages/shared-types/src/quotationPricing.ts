/**
 * Quotation pricing: the one place that says what a quotation line is worth per trip and per
 * month. Every screen (web, apps, PDF) and the API use it, so no copy of "monthly ÷ 30" is left
 * to drift (Mercon team, 19 Dec: "Hail–Qurayyat is 14,500 a month, but its 12-hour transit means
 * one trip every two days — 15 trips, not 30 — and there are two trucks, so 29,000 a month").
 *
 * A line is built from blocks the person making the quotation combines freely:
 *  - what is charged for: per trip, or per truck per month;
 *  - for a monthly line: how many trucks, and how many trips one truck does in a month.
 * Quotations made before these fields keep 1 truck and 30 trips a month, so their numbers
 * stay exactly what they were.
 */

/** Trips a month one truck is assumed to do when the quotation doesn't say (one a day). */
export const DEFAULT_TRIPS_PER_MONTH = 30;

export interface QuotationTermsLike {
  /** Number, numeric string or a Prisma Decimal (read with String()). */
  rate?: unknown;
  driver_payout?: unknown;
  trucks_committed?: unknown;
  trips_per_truck_month?: unknown;
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Trips one truck does in a month on this line (30 when not set). */
export function tripsPerTruckMonth(q: QuotationTermsLike | null | undefined): number {
  const n = Math.floor(num(q?.trips_per_truck_month));
  return n > 0 ? n : DEFAULT_TRIPS_PER_MONTH;
}

/** Trucks on this line (1 when not set). */
export function trucksCommitted(q: QuotationTermsLike | null | undefined): number {
  const n = Math.floor(num(q?.trucks_committed));
  return n > 0 ? n : 1;
}

/**
 * One trip's share of a monthly rate: the monthly rate (per truck) ÷ the trips one truck does in
 * a month. 14,500 at 15 trips → 966.67; at the default 30 → 483.33 (what it always was).
 */
export function monthlyTripShare(monthlyRate: unknown, q?: QuotationTermsLike | null): number {
  const r = num(monthlyRate);
  return r > 0 ? round2(r / tripsPerTruckMonth(q)) : 0;
}

/** How often one truck runs, as offered on the form; any other number can be typed. */
export const TRIP_FREQUENCY_PRESETS: ReadonlyArray<{ label: string; trips: number }> = [
  { label: 'Twice a day', trips: 60 },
  { label: 'Every day', trips: 30 },
  { label: 'Every 2 days', trips: 15 },
  { label: 'Every 3 days', trips: 10 },
  { label: 'Once a week', trips: 4 },
];

export type PricingBasis = 'PER_TRIP' | 'PER_MONTH';

export interface LineMoney {
  basis: PricingBasis;
  trucks: number;
  /** Trips one truck does a month (monthly lines). */
  tripsPerTruck: number;
  /** What one trip brings in. */
  perTrip: number;
  /** Monthly lines: what the customer pays a month for all trucks. Per-trip lines: null. */
  monthTotal: number | null;
  /** Driver pay per trip (as entered). */
  driverPerTrip: number;
  /** What is left per trip after the driver. */
  marginPerTrip: number;
  /** Monthly lines: driver pay and margin a month for all trucks. */
  driverMonth: number | null;
  marginMonth: number | null;
}

/** The numbers the form previews for one line, and the PDF prints. */
export function lineMoney(input: QuotationTermsLike & { pricing_basis?: string | null }): LineMoney {
  const monthly = String(input.pricing_basis ?? '').toUpperCase().replace(/\s+/g, '_') === 'PER_MONTH';
  const rate = num(input.rate);
  const pay = num(input.driver_payout);
  const trucks = trucksCommitted(input);
  const tripsPerTruck = tripsPerTruckMonth(input);
  if (!monthly) {
    return { basis: 'PER_TRIP', trucks, tripsPerTruck, perTrip: rate, monthTotal: null, driverPerTrip: pay, marginPerTrip: round2(rate - pay), driverMonth: null, marginMonth: null };
  }
  const perTrip = monthlyTripShare(rate, input);
  const trips = trucks * tripsPerTruck;
  const monthTotal = round2(rate * trucks);
  const driverMonth = round2(pay * trips);
  return { basis: 'PER_MONTH', trucks, tripsPerTruck, perTrip, monthTotal, driverPerTrip: pay, marginPerTrip: round2(perTrip - pay), driverMonth, marginMonth: round2(monthTotal - driverMonth) };
}

// ── The route: one ordered list of stops per leg ─────────────────────────────

export type RouteStopKind = 'Pickup' | 'Dropoff';

export interface RouteBuilderStop {
  /** Location id, when it is a saved place. */
  locationId?: string | null;
  /** The place's name (also for places typed in). */
  name?: string | null;
  /** Load (Pickup) or Offload (Dropoff). */
  kind: RouteStopKind;
  /** 0 going, 1 return. */
  leg: 0 | 1;
}

/** The return leg as the way out backwards, loading at the far end: the usual round trip, then editable. */
export function defaultReturnLeg(going: RouteBuilderStop[]): RouteBuilderStop[] {
  const out = going.filter((s) => s.leg === 0);
  if (out.length < 2) return [];
  const last = out[out.length - 1];
  const first = out[0];
  return [
    { locationId: last.locationId ?? null, name: last.name ?? null, kind: 'Pickup', leg: 1 },
    { locationId: first.locationId ?? null, name: first.name ?? null, kind: 'Dropoff', leg: 1 },
  ];
}

const hasPlace = (s: RouteBuilderStop) => !!(s.locationId || (s.name ?? '').trim());

export interface PricingCheck {
  /** error blocks saving; warn is shown but saving goes on. */
  level: 'error' | 'warn';
  text: string;
}

/**
 * What is wrong or unusual with one route line. Only real mistakes block (no place on a stop,
 * a leg that doesn't start with a load or end with an offload, a monthly line with no trucks);
 * the unusual but possible only warns.
 */
export function routeChecks(stops: RouteBuilderStop[], roundTrip: boolean): PricingCheck[] {
  const out: PricingCheck[] = [];
  const legs: Array<[0 | 1, string]> = roundTrip ? [[0, 'Going'], [1, 'Return']] : [[0, 'Going']];
  for (const [leg, word] of legs) {
    const ls = stops.filter((s) => s.leg === leg);
    if (ls.length < 2) { out.push({ level: 'error', text: `${word}: add at least a loading and an offloading place.` }); continue; }
    const blank = ls.findIndex((s) => !hasPlace(s));
    if (blank !== -1) out.push({ level: 'error', text: `${word}: stop ${blank + 1} has no place — choose one or remove it.` });
    if (ls[0].kind !== 'Pickup') out.push({ level: 'error', text: `${word}: the first stop must be a load.` });
    if (ls[ls.length - 1].kind !== 'Dropoff') out.push({ level: 'error', text: `${word}: the last stop must be an offload.` });
  }
  return out;
}

/** Checks on a line's money. */
export function pricingChecks(input: QuotationTermsLike & { pricing_basis?: string | null }): PricingCheck[] {
  const out: PricingCheck[] = [];
  const m = lineMoney(input);
  if (num(input.rate) <= 0) return out;
  if (m.basis === 'PER_MONTH') {
    if (num(input.trucks_committed) > 50) out.push({ level: 'warn', text: `${m.trucks} trucks on one line — check the number.` });
    if (m.tripsPerTruck > 90) out.push({ level: 'warn', text: `${m.tripsPerTruck} trips a month for one truck is 3+ a day — check the number.` });
  }
  if (m.driverPerTrip > 0 && m.marginPerTrip < 0) out.push({ level: 'warn', text: `Driver pay (${m.driverPerTrip}) is more than one trip brings in (${m.perTrip}).` });
  return out;
}
