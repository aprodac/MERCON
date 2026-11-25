/**
 * Job orders — the arithmetic, kept free of the database so it can be tested on its own.
 *
 * An order's lines are fulfilled by ordinary trips (Trip.jobOrderLineId). Money and status
 * are worked out from those trips with the same per-trip figures as Trip profitability
 * (services/tripProfitability): price = billing + extra charges; cost = driver pay (own fleet)
 * or the partner's cost (third party) + the trip's expenses net of VAT.
 */

export type OrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';

/** Trip statuses that mean the work has started. */
export const STARTED_TRIP_STATUSES = ['Loading', 'InTransit', 'Delayed', 'Completed', 'Invoiced'] as const;
/** Trip statuses that mean the work is done. */
export const DONE_TRIP_STATUSES = ['Completed', 'Invoiced'] as const;
/** Trips an order may still cancel by itself (nothing has happened on them yet). */
export const UNSTARTED_TRIP_STATUSES = ['Draft', 'Scheduled'] as const;

export interface MoneyTrip {
  status: string;
  price: number;
  driverPay: number;
  subcontract: number;
  expenses: number;
}

export interface Money {
  price: number;
  driver_pay: number;
  subcontract: number;
  expenses: number;
  cost: number;
  margin: number;
  margin_pct: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const pct = (part: number, whole: number) => (whole > 0.005 ? Math.round((part / whole) * 1000) / 10 : null);

export function emptyMoney(): Money {
  return { price: 0, driver_pay: 0, subcontract: 0, expenses: 0, cost: 0, margin: 0, margin_pct: null };
}

/** Adds up trips; cancelled trips don't count. */
export function sumTrips(trips: MoneyTrip[]): Money {
  const live = trips.filter((t) => t.status !== 'Cancelled');
  const price = r2(live.reduce((s, t) => s + t.price, 0));
  const driver_pay = r2(live.reduce((s, t) => s + t.driverPay, 0));
  const subcontract = r2(live.reduce((s, t) => s + t.subcontract, 0));
  const expenses = r2(live.reduce((s, t) => s + t.expenses, 0));
  const cost = r2(driver_pay + subcontract + expenses);
  const margin = r2(price - cost);
  return { price, driver_pay, subcontract, expenses, cost, margin, margin_pct: pct(margin, price) };
}

export function addMoney(a: Money, b: Money): Money {
  const price = r2(a.price + b.price);
  const cost = r2(a.cost + b.cost);
  const margin = r2(price - cost);
  return {
    price,
    driver_pay: r2(a.driver_pay + b.driver_pay),
    subcontract: r2(a.subcontract + b.subcontract),
    expenses: r2(a.expenses + b.expenses),
    cost,
    margin,
    margin_pct: pct(margin, price),
  };
}

export interface PlanLine {
  quantity: number;
  unit_price: number | null;
  driver_payout: number | null;
  unit_cost: number | null;
  fulfilment: 'OwnFleet' | 'ThirdParty';
}

/** What the order was sold for, before any trip runs: quantity × the line's prices. */
export function plannedMoney(line: PlanLine): Money {
  const q = Math.max(0, line.quantity);
  const price = r2((line.unit_price ?? 0) * q);
  const own = line.fulfilment === 'OwnFleet';
  const driver_pay = own ? r2((line.driver_payout ?? 0) * q) : 0;
  const subcontract = own ? 0 : r2((line.unit_cost ?? 0) * q);
  const cost = r2(driver_pay + subcontract);
  const margin = r2(price - cost);
  return { price, driver_pay, subcontract, expenses: 0, cost, margin, margin_pct: pct(margin, price) };
}

export interface LineProgress {
  /** Trips the line asks for. */
  wanted: number;
  /** Trips that exist and aren't cancelled. */
  active: number;
  started: number;
  done: number;
  /** Trips still to be created (confirm again to create them). */
  missing: number;
}

export function lineProgress(quantity: number, tripStatuses: string[]): LineProgress {
  const live = tripStatuses.filter((s) => s !== 'Cancelled');
  const started = live.filter((s) => (STARTED_TRIP_STATUSES as readonly string[]).includes(s)).length;
  const done = live.filter((s) => (DONE_TRIP_STATUSES as readonly string[]).includes(s)).length;
  return { wanted: quantity, active: live.length, started, done, missing: Math.max(0, quantity - live.length) };
}

/**
 * Draft and Cancelled are set by people. A confirmed order reads "In progress" once any of
 * its trips has started and "Completed" when every trip it asks for is done.
 */
export function orderStatus(stored: 'Draft' | 'Confirmed' | 'Cancelled', lines: LineProgress[]): OrderStatus {
  if (stored !== 'Confirmed') return stored;
  const wanted = lines.reduce((s, l) => s + l.wanted, 0);
  const done = lines.reduce((s, l) => s + l.done, 0);
  const started = lines.reduce((s, l) => s + l.started, 0);
  if (wanted > 0 && done >= wanted) return 'Completed';
  if (started > 0) return 'InProgress';
  return 'Confirmed';
}

/** Start of the n-th trip (0-based) of a line: the first start plus n × the interval. */
export function tripStart(first: Date, n: number, intervalHours: number): Date {
  return new Date(first.getTime() + n * Math.max(0, intervalHours) * 3_600_000);
}

export interface LineStop {
  stop_type: 'Pickup' | 'Dropoff' | 'Rest';
  leg_index: number;
  location_id: string | null;
  location_name: string | null;
  lat: number | null;
  lng: number | null;
}

/** "Riyadh → Jeddah" from a line's stops: first pickup to last drop-off. */
export function routeLabel(stops: LineStop[] | null | undefined): string | null {
  if (!stops?.length) return null;
  const pickup = stops.find((s) => s.stop_type === 'Pickup') ?? stops[0];
  const drop = [...stops].reverse().find((s) => s.stop_type === 'Dropoff') ?? stops[stops.length - 1];
  const name = (s: LineStop) => s.location_name || '?';
  return pickup === drop ? name(pickup) : `${name(pickup)} → ${name(drop)}`;
}

export interface TripBodyLine extends PlanLine {
  quotationId: string | null;
  vehicle_type: string | null;
  line_type: string | null;
  billing_type: string | null;
  providerId: string | null;
  planned_start: Date | null;
  interval_hours: number;
  duration_hours: number | null;
  stops: LineStop[] | null;
}

/** The create-trip request body for the n-th trip of a line (same shape the Create trip form sends). */
export function tripBodyFor(customerId: string, line: TripBodyLine, n: number) {
  const start = line.planned_start ? tripStart(line.planned_start, n, line.interval_hours) : null;
  const end = start && line.duration_hours && line.duration_hours > 0
    ? new Date(start.getTime() + line.duration_hours * 3_600_000)
    : null;
  const thirdParty = line.fulfilment === 'ThirdParty';
  return {
    customer_id: customerId,
    ...(line.quotationId ? { quotation_id: line.quotationId } : {}),
    ...(line.vehicle_type ? { vehicle_type: line.vehicle_type } : {}),
    ...(line.line_type ? { rate_category: line.line_type } : {}),
    ...(line.billing_type ? { billing_type: line.billing_type } : {}),
    ...(line.unit_price != null ? { billing_amount: line.unit_price } : {}),
    ...(thirdParty
      ? {
        is_third_party: true,
        third_party_provider_id: line.providerId,
        third_party_cost: line.unit_cost ?? 0,
        trip_charges: 0,
      }
      : (line.driver_payout != null ? { trip_charges: line.driver_payout } : {})),
    status: 'Scheduled' as const,
    ...(start ? { planned_start: start.toISOString() } : {}),
    ...(end ? { planned_end: end.toISOString() } : {}),
    stops: (line.stops ?? []).map((s, i) => ({
      stop_type: s.stop_type,
      leg_index: s.leg_index ?? 0,
      stop_sequence: i + 1,
      ...(s.location_id ? { location_id: s.location_id } : {}),
      ...(s.location_name ? { location_name: s.location_name } : {}),
      ...(s.lat != null ? { lat: s.lat } : {}),
      ...(s.lng != null ? { lng: s.lng } : {}),
    })),
  };
}
