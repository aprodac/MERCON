/**
 * Job orders — the arithmetic, kept free of the database so it can be tested on its own.
 *
 * An order's lines are fulfilled two ways:
 *  - Transport: ordinary trips (Trip.jobOrderLineId). Money uses the same per-trip figures as
 *    Trip profitability (services/tripProfitability): price = billing + extra charges; cost =
 *    driver pay (own fleet) or the partner's cost (third party) + the trip's expenses net of VAT.
 *  - Equipment / Manpower: work entries (JobOrderWork), one per machine or per crew. Price =
 *    billable units × unit price × headcount; cost = billable units × unit cost × headcount,
 *    our own running cost for own resources or the partner's price for a partner's.
 */

export type OrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';
export type Service = 'Transport' | 'Equipment' | 'Manpower';
export type RateUnit = 'Trip' | 'Hour' | 'Day' | 'Job';
export type Fulfilment = 'OwnFleet' | 'ThirdParty';
export type WorkStatus = 'Planned' | 'InProgress' | 'Done' | 'Cancelled';

/** Trip statuses that mean the work has started. */
export const STARTED_TRIP_STATUSES = ['Loading', 'InTransit', 'Delayed', 'Completed', 'Invoiced'] as const;
/** Trip statuses that mean the work is done. */
export const DONE_TRIP_STATUSES = ['Completed', 'Invoiced'] as const;
/** Trips an order may still cancel by itself (nothing has happened on them yet). */
export const UNSTARTED_TRIP_STATUSES = ['Draft', 'Scheduled'] as const;

/** A work entry's status in trip terms, so trips and work add up the same way. */
export const WORK_AS_TRIP: Record<WorkStatus, string> = {
  Planned: 'Scheduled', InProgress: 'InTransit', Done: 'Completed', Cancelled: 'Cancelled',
};

export interface MoneyTrip {
  status: string;
  price: number;
  driverPay: number;
  subcontract: number;
  /** Own equipment / manpower running cost. */
  operating?: number;
  expenses: number;
}

export interface Money {
  price: number;
  driver_pay: number;
  subcontract: number;
  operating: number;
  expenses: number;
  cost: number;
  margin: number;
  margin_pct: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const pct = (part: number, whole: number) => (whole > 0.005 ? Math.round((part / whole) * 1000) / 10 : null);

function money(price: number, driver_pay: number, subcontract: number, operating: number, expenses: number): Money {
  const cost = r2(driver_pay + subcontract + operating + expenses);
  const margin = r2(price - cost);
  return { price: r2(price), driver_pay: r2(driver_pay), subcontract: r2(subcontract), operating: r2(operating), expenses: r2(expenses), cost, margin, margin_pct: pct(margin, price) };
}

export function emptyMoney(): Money {
  return money(0, 0, 0, 0, 0);
}

/** Adds up trips or work; cancelled ones don't count. */
export function sumTrips(trips: MoneyTrip[]): Money {
  const live = trips.filter((t) => t.status !== 'Cancelled');
  const add = (f: (t: MoneyTrip) => number) => live.reduce((s, t) => s + f(t), 0);
  return money(add((t) => t.price), add((t) => t.driverPay), add((t) => t.subcontract), add((t) => t.operating ?? 0), add((t) => t.expenses));
}

export function addMoney(a: Money, b: Money): Money {
  return money(a.price + b.price, a.driver_pay + b.driver_pay, a.subcontract + b.subcontract, a.operating + b.operating, a.expenses + b.expenses);
}

export interface PlanLine {
  service?: Service;
  quantity: number;
  rate_unit?: RateUnit;
  /** Hours / days each machine or person is booked for (equipment / manpower). */
  planned_units?: number | null;
  unit_price: number | null;
  driver_payout: number | null;
  unit_cost: number | null;
  fulfilment: Fulfilment;
}

/** Units one machine / person is billed for: 1 for a whole-job price, else the booked hours or days. */
export function plannedUnitsOf(line: Pick<PlanLine, 'rate_unit' | 'planned_units'>): number {
  if (!line.rate_unit || line.rate_unit === 'Trip' || line.rate_unit === 'Job') return 1;
  return Math.max(0, line.planned_units ?? 0);
}

/** What the order was sold for, before anything runs. */
export function plannedMoney(line: PlanLine): Money {
  const q = Math.max(0, line.quantity);
  const own = line.fulfilment === 'OwnFleet';
  if (!line.service || line.service === 'Transport') {
    const price = (line.unit_price ?? 0) * q;
    return money(price, own ? (line.driver_payout ?? 0) * q : 0, own ? 0 : (line.unit_cost ?? 0) * q, 0, 0);
  }
  const units = plannedUnitsOf(line) * q;
  const price = (line.unit_price ?? 0) * units;
  const cost = (line.unit_cost ?? 0) * units;
  return money(price, 0, own ? 0 : cost, own ? cost : 0, 0);
}

export interface WorkLike {
  status: WorkStatus;
  headcount: number;
  actual_units: number | null;
  /** Signed timesheets (Multi-service phase 3): when set, they are the billed units and the cost. */
  sheet?: { units: number; cost: number } | null;
}

/** Billable units of one work entry: what was entered when it finished, else the plan. */
export function workUnits(line: Pick<PlanLine, 'rate_unit' | 'planned_units'>, w: Pick<WorkLike, 'actual_units'>): number {
  if (line.rate_unit === 'Job' || line.rate_unit === 'Trip' || !line.rate_unit) return 1;
  return Math.max(0, w.actual_units ?? line.planned_units ?? 0);
}

export function workMoney(line: PlanLine, w: WorkLike): MoneyTrip {
  const units = w.sheet ? w.sheet.units : workUnits(line, w) * Math.max(1, w.headcount);
  const price = r2(units * (line.unit_price ?? 0));
  const cost = w.sheet ? r2(w.sheet.cost) : r2(units * (line.unit_cost ?? 0));
  const own = line.fulfilment === 'OwnFleet';
  return { status: WORK_AS_TRIP[w.status], price, driverPay: 0, subcontract: own ? 0 : cost, operating: own ? cost : 0, expenses: 0 };
}

/** Units for a finished piece of work from its times: hours to the quarter hour, or started days. */
export function unitsFromTimes(rate: RateUnit, start: Date, end: Date): number {
  const hours = Math.max(0, (end.getTime() - start.getTime()) / 3_600_000);
  if (rate === 'Hour') return Math.round(hours * 4) / 4;
  if (rate === 'Day') return Math.max(1, Math.ceil(hours / 24 - 1e-9));
  return 1;
}

/** Planned end of a piece of work: start + its booked hours / days, or the line's hours per job. */
export function workPlannedEnd(start: Date, rate: RateUnit, plannedUnits: number | null, durationHours: number | null): Date | null {
  const hours = rate === 'Hour' ? (plannedUnits ?? 0)
    : rate === 'Day' ? (plannedUnits ?? 0) * 24
      : (durationHours ?? 0);
  return hours > 0 ? new Date(start.getTime() + hours * 3_600_000) : null;
}

export interface LineProgress {
  /** Trips / machines / crews the line asks for. */
  wanted: number;
  /** That exist and aren't cancelled. */
  active: number;
  started: number;
  done: number;
  /** Still to be created (confirm again to create them). */
  missing: number;
}

/** `statuses` in trip terms (see WORK_AS_TRIP). A manpower line wants one crew. */
export function lineProgress(wantedBase: number, tripStatuses: string[]): LineProgress {
  const live = tripStatuses.filter((s) => s !== 'Cancelled');
  const started = live.filter((s) => (STARTED_TRIP_STATUSES as readonly string[]).includes(s)).length;
  const done = live.filter((s) => (DONE_TRIP_STATUSES as readonly string[]).includes(s)).length;
  // Extra work added on top of the plan (another shift) has to finish too.
  const wanted = Math.max(wantedBase, live.length);
  return { wanted, active: live.length, started, done, missing: Math.max(0, wantedBase - live.length) };
}

/** How many trips / machines / crews a line asks for. */
export function wantedFor(service: Service, quantity: number): number {
  return service === 'Manpower' ? 1 : quantity;
}

/**
 * Draft and Cancelled are set by people. A confirmed order reads "In progress" once anything
 * has started and "Completed" when everything it asks for is done.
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

/** Start of the n-th trip / machine (0-based): the first start plus n × the interval. */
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

/** Who drives trip n of a line (own fleet); a missing entry or nulls = left for dispatch. */
export interface TripAssignment {
  driver_id?: string | null;
  vehicle_id?: string | null;
  co_driver_id?: string | null;
}

/** Keeps only entries that pick someone, cut to the line's trip count; null when nobody is picked. */
export function cleanAssignments(list: TripAssignment[] | null | undefined, quantity: number): TripAssignment[] | null {
  if (!list?.length) return null;
  const out = list.slice(0, quantity).map((a) => ({
    driver_id: a?.driver_id || null,
    vehicle_id: a?.vehicle_id || null,
    co_driver_id: a?.co_driver_id && a.co_driver_id !== a.driver_id ? a.co_driver_id : null,
  }));
  return out.some((a) => a.driver_id || a.vehicle_id || a.co_driver_id) ? out : null;
}

export interface PlannedSlot { line_no: number; trip_number: number; start: Date; end: Date; driverIds: string[]; vehicleId: string | null }

/**
 * Trips of the same order that would put one driver or truck in two places at once.
 * A trip without a planned end counts as 4 hours, like the schedule clash check.
 */
export function internalClashes(slots: PlannedSlot[]): { a: PlannedSlot; b: PlannedSlot; by: 'driver' | 'truck' }[] {
  const out: { a: PlannedSlot; b: PlannedSlot; by: 'driver' | 'truck' }[] = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]; const b = slots[j];
      if (!(a.start < b.end && b.start < a.end)) continue;
      if (a.driverIds.some((d) => b.driverIds.includes(d))) out.push({ a, b, by: 'driver' });
      else if (a.vehicleId && a.vehicleId === b.vehicleId) out.push({ a, b, by: 'truck' });
    }
  }
  return out;
}

/** Planned start and end of trip n of a line. */
export function tripWindow(first: Date, n: number, intervalHours: number, durationHours: number | null): { start: Date; end: Date } {
  const start = tripStart(first, n, intervalHours);
  const hours = durationHours && durationHours > 0 ? durationHours : 4;
  return { start, end: new Date(start.getTime() + hours * 3_600_000) };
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
  assignments?: TripAssignment[] | null;
}

/** The create-trip request body for the n-th trip of a line (same shape the Create trip form sends). */
export function tripBodyFor(customerId: string, line: TripBodyLine, n: number) {
  const start = line.planned_start ? tripStart(line.planned_start, n, line.interval_hours) : null;
  const end = start && line.duration_hours && line.duration_hours > 0
    ? new Date(start.getTime() + line.duration_hours * 3_600_000)
    : null;
  const thirdParty = line.fulfilment === 'ThirdParty';
  const who = thirdParty ? undefined : line.assignments?.[n];
  return {
    customer_id: customerId,
    ...(who?.driver_id ? { driver_id: who.driver_id } : {}),
    ...(who?.vehicle_id ? { vehicle_id: who.vehicle_id } : {}),
    ...(who?.co_driver_id ? { co_driver_id: who.co_driver_id } : {}),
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

/** Moves a past start forward by whole days until it is in the future (repeating an order). */
export function nextFutureStart(start: Date, now: Date): Date {
  if (start.getTime() > now.getTime()) return start;
  const days = Math.floor((now.getTime() - start.getTime()) / 86_400_000) + 1;
  return new Date(start.getTime() + days * 86_400_000);
}

/* ─── Invoicing ──────────────────────────────────────────────────────────── */

export interface WorkBillLine {
  service: Service;
  resource_type: string | null;
  site_name: string | null;
  rate_unit: RateUnit;
  planned_units: number | null;
  unit_price: number | null;
}

/**
 * The invoice line for a finished machine / crew: quantity = billable units × headcount, at the
 * line's price. Main text "Crane 50 TON · 8.25 h"; details "Jeddah – Site A · CR-50-07 · TS-5521"
 * (printed on the second row of the tax invoice, with the catalogue answers after them).
 */
export function workInvoiceLine(line: WorkBillLine, w: { headcount: number; actual_units: number | null; resource_label: string | null; reference: string | null },
  sheet?: { units: number; days_signed: number; people_text: string } | null) {
  const what0 = line.resource_type || line.service;
  if (sheet) {
    // Signed timesheets: the hours / person-days the client signed, with who worked how much.
    const unitText = line.rate_unit === 'Hour' ? `${sheet.units} h` : `${sheet.units} person-day${sheet.units === 1 ? '' : 's'}`;
    const description = `${what0} · ${unitText} · ${sheet.days_signed} signed timesheet${sheet.days_signed === 1 ? '' : 's'}`;
    const details = [line.site_name, w.resource_label, w.reference, sheet.people_text].filter(Boolean).join(' · ');
    return { description, details, quantity: Math.round(sheet.units * 100) / 100, rate: line.unit_price ?? 0 };
  }
  const units = workUnits(line, w);
  const people = Math.max(1, w.headcount);
  const unitText = line.rate_unit === 'Hour' ? `${units} h` : line.rate_unit === 'Day' ? `${units} day${units === 1 ? '' : 's'}` : 'whole job';
  const what = line.resource_type || line.service;
  const description = `${what} · ${unitText}${people > 1 ? ` × ${people} people` : ''}`;
  const details = [line.site_name, w.resource_label, w.reference].filter(Boolean).join(' · ');
  return { description, details, quantity: Math.round(units * people * 100) / 100, rate: line.unit_price ?? 0 };
}

/** Days to pay for the customer payment terms the web uses (net15, net30…); null = not set. */
const TERM_DAYS: Record<string, number> = { due_on_receipt: 0, net15: 15, net30: 30, net45: 45, net60: 60, net90: 90 };

export function dueDateFromTerms(terms: string | null | undefined, invoiceDate: Date): Date | null {
  const key = (terms || '').trim().toLowerCase().replace(/[\s-]+/g, '');
  const days = TERM_DAYS[key] ?? (/^net(\d{1,3})$/.exec(key) ? Number(/^net(\d{1,3})$/.exec(key)![1]) : null);
  return days == null ? null : new Date(invoiceDate.getTime() + days * 86_400_000);
}
