/**
 * Daily delay report — one row per trip (a round trip's two legs together): the transit time promised (TT) against the time
 * the truck really took, like the JDL daily delay report the customer sends us (requested in
 * the Mercon history group, #9514–20 / #9840–42).
 *
 * The rule is the app's one transit rule (shared-types `transitLegs`): a leg runs from leaving
 * its loading to reaching its last stop; its TT is the last stop's planned arrival minus the
 * loading's planned time. Late = over the TT by more than TRANSIT_GRACE_MIN. 10 / 12 h duty
 * trips have no legs and are not in this report.
 *
 * `buildTransitRows` and `summarize` / `groupRows` are pure so they can be tested without a
 * database; `loadTransitDelayReport` does the fetch.
 */
import {
  TRANSIT_GRACE_MIN, transitLegs, routeStops,
  type TransitTrip, type TransitRow, type TransitSummary, type TransitGroup, type TransitGroupBy,
  type TransitStatus, type TransitQuery, type TransitReport, type FilterOption,
} from '@mercon/shared-types';

export type { TransitRow, TransitSummary, TransitGroup, TransitGroupBy, TransitStatus, TransitQuery, TransitReport, FilterOption };
import { prisma } from '../../db';
import { deploymentTimezone } from '../sameDayTrips';
import { inlineImageLink, type InlineImageKind } from '../inlineImages';
import { companyText } from '../../utils/companyIdentity';

/** Upper bound on trips pulled into memory for one report. */
const MAX_TRIPS = 5000;

type When = Date | string | null | undefined;
const iso = (v: When) => (v ? new Date(v).toISOString() : null);

interface StopIn {
  id: string;
  stop_sequence: number | null;
  leg_index: number | null;
  stop_type: string | null;
  location_name: string | null;
  location_address?: string | null;
  location_lat: number | null;
  location_lng: number | null;
  planned_arrival: When;
  actual_arrival: When;
  actual_departure: When;
  delay_reason?: string | null;
  delay_note?: string | null;
}

export interface TripIn extends TransitTrip {
  id: string;
  ref_id: string | null;
  awb_number: string | null;
  rate_category: string | null;
  planned_start: When;
  actual_start: When;
  is_third_party: boolean;
  carrier_name: string | null;
  vehicle_type: string | null;
  customer: { id: string; name: string; logo_url?: string | null } | null;
  driver: { id: string; first_name: string; last_name: string; avatar_url?: string | null } | null;
  vehicle: { id: string; plate_number: string; capacity_kg: number | null; image_url?: string | null } | null;
  subcontract: { driverName: string | null; vehiclePlate: string | null; vehicleType: string | null; provider: { name: string } | null } | null;
  stops: StopIn[];
}

function placeName(s: StopIn): string {
  if (s.location_name?.trim()) return s.location_name.trim();
  if (s.location_address?.trim()) return s.location_address.trim();
  if (s.location_lat != null && s.location_lng != null) return `${s.location_lat.toFixed(3)}, ${s.location_lng.toFixed(3)}`;
  return 'Unpinned';
}

/**
 * Pictures are often stored inline (base64, up to 2 MB): send a short signed link instead, made
 * once per record (services/inlineImages). Paths and nulls pass through.
 */
function imageLinker() {
  const memo = new Map<string, string | null>();
  return (kind: InlineImageKind, id: string | null | undefined, value: string | null | undefined) => {
    if (!value || !id) return value ?? null;
    const k = `${kind}:${id}`;
    if (!memo.has(k)) memo.set(k, inlineImageLink(kind, id, value));
    return memo.get(k)!;
  };
}

/** One leg of a trip, measured against its TT. */
interface LegRow {
  leg: 0 | 1;
  first: StopIn;
  last: StopIn;
  startedAt: When;
  arrivedAt: When;
  plan: number | null;
  actual: number | null;
  delay: number | null;
  status: TransitStatus;
}

function legStatus(plan: number | null, actual: number | null, delay: number | null): TransitStatus {
  return plan == null ? 'no_plan' : actual == null ? 'no_times' : delay! > TRANSIT_GRACE_MIN ? 'late' : 'on_time';
}

/**
 * A trip's legs as one status: late if any leg was late; still running (no times) while a leg
 * has not been reached; on time once every timed leg made its TT.
 */
export function tripStatus(legs: Array<{ status: TransitStatus }>): TransitStatus {
  if (legs.some((l) => l.status === 'late')) return 'late';
  if (legs.some((l) => l.status === 'no_times')) return 'no_times';
  if (legs.every((l) => l.status === 'no_plan')) return 'no_plan';
  return 'on_time';
}

const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * One row per trip. A round trip's out and return legs are one trip, so they make one row: its
 * TT and time taken are the two legs added together, and its delay is the time lost on the legs
 * that were late. `companyName` is the vendor for our own trucks.
 */
export function buildTransitRows(trips: TripIn[], companyName: string): TransitRow[] {
  const rows: TransitRow[] = [];
  const link = imageLinker();
  for (const t of trips) {
    const st = routeStops(t.stops);
    const sub = t.is_third_party ? t.subcontract : null;
    const driver = sub ? sub.driverName || 'Third party' : t.driver ? `${t.driver.first_name} ${t.driver.last_name}`.trim() : 'Unassigned';
    const vehicle = (sub ? sub.vehiclePlate : t.vehicle?.plate_number ?? t.subcontract?.vehiclePlate) || 'Unassigned';
    const vehicleType = sub
      ? sub.vehicleType || t.vehicle_type || ''
      : t.vehicle_type || (t.vehicle?.capacity_kg ? `${Math.round(t.vehicle.capacity_kg / 1000)} TON` : '');
    const vendor = t.carrier_name || sub?.provider?.name || companyName;

    const legs: LegRow[] = transitLegs(t).map((L) => {
      const plan = L.ttMin;
      const actual = L.actualMin;
      const delay = plan != null && actual != null ? actual - plan : null;
      return {
        leg: L.leg === 1 ? 1 : 0,
        first: st[L.indexes[0]],
        last: st[L.indexes[L.indexes.length - 1]],
        startedAt: L.startedAt,
        arrivedAt: L.arrivedAt,
        plan, actual, delay,
        status: legStatus(plan, actual, delay),
      };
    });
    if (!legs.length) continue;

    const out = legs[0];
    const end = legs[legs.length - 1];
    const status = tripStatus(legs);
    const late = legs.filter((l) => l.status === 'late');
    const planned = legs.filter((l) => l.plan != null);
    const allTimed = legs.every((l) => l.actual != null);
    const plan = planned.length ? sumOf(planned.map((l) => l.plan!)) : null;
    const actual = allTimed ? sumOf(legs.map((l) => l.actual!)) : null;
    const delay = status === 'late'
      ? sumOf(late.map((l) => l.delay!))
      : plan != null && actual != null && planned.length === legs.length ? actual - plan : null;
    // The reason the operator logged sits on the stop that was late: a late leg's last stop first.
    const reasonStop = [...late, ...legs].flatMap((l) => [l.last, l.first]).find((s) => s.delay_reason);
    const places = [placeName(out.first), ...legs.map((l) => placeName(l.last))];

    rows.push({
      trip_id: t.id,
      trip_ref: t.ref_id,
      shipment_no: t.awb_number || null,
      leg: legs.length > 1 ? 'round' : out.leg === 1 ? 'return' : 'out',
      legs_detail: legs.length > 1
        ? legs.map((l) => ({
            leg: l.leg === 1 ? 'return' : 'out',
            route: `${placeName(l.first)} → ${placeName(l.last)}`,
            departed_at: iso(l.startedAt),
            arrived_at: iso(l.arrivedAt),
            plan_min: l.plan,
            actual_min: l.actual,
            delay_min: l.delay,
            status: l.status,
          }))
        : undefined,
      date: iso(out.startedAt ?? out.first.planned_arrival ?? (out.leg === 0 ? t.actual_start ?? t.planned_start : null)),
      route: places.join(' → '),
      customer_id: t.customer?.id ?? null,
      customer: t.customer?.name ?? 'Unknown customer',
      driver_id: sub ? null : t.driver?.id ?? null,
      driver,
      vehicle_id: sub ? null : t.vehicle?.id ?? null,
      vehicle,
      vehicle_type: vehicleType,
      customer_logo: link('customer', t.customer?.id, t.customer?.logo_url),
      driver_avatar: sub ? null : link('driver', t.driver?.id, t.driver?.avatar_url),
      vehicle_image: sub ? null : link('vehicle', t.vehicle?.id, t.vehicle?.image_url),
      vendor,
      third_party: t.is_third_party,
      departed_at: iso(out.startedAt),
      arrived_at: allTimed ? iso(end.arrivedAt) : null,
      plan_min: plan,
      actual_min: actual,
      delay_min: delay,
      status,
      reason: reasonStop?.delay_reason ?? null,
      reason_note: reasonStop?.delay_note ?? null,
    });
  }
  return rows.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

export function summarize(rows: TransitRow[]): TransitSummary {
  const measured = rows.filter((r) => r.status === 'late' || r.status === 'on_time');
  const late = measured.filter((r) => r.status === 'late');
  const worst = late.reduce<TransitRow | null>((w, r) => (!w || r.delay_min! > w.delay_min! ? r : w), null);
  return {
    legs: rows.length,
    measured: measured.length,
    late: late.length,
    on_time: measured.length - late.length,
    pct_late: pct(late.length, measured.length),
    pct_on_time: pct(measured.length - late.length, measured.length),
    avg_late_min: avg(late.map((r) => r.delay_min!)),
    worst: worst ? { delay_min: worst.delay_min!, trip_ref: worst.trip_ref, date: worst.date, route: worst.route } : null,
    grace_min: TRANSIT_GRACE_MIN,
  };
}

function keyOf(r: TransitRow, by: TransitGroupBy): { key: string; label: string; image: string | null } {
  switch (by) {
    case 'driver': return { key: r.driver_id ?? `name:${r.driver}`, label: r.driver, image: r.driver_avatar ?? null };
    case 'vehicle': return { key: r.vehicle_id ?? `plate:${r.vehicle}`, label: r.vehicle, image: r.vehicle_image ?? null };
    case 'customer': return { key: r.customer_id ?? 'unknown', label: r.customer, image: r.customer_logo ?? null };
    case 'route':
    default: return { key: r.route.toLowerCase(), label: r.route, image: null };
  }
}

/** Rows rolled up per driver / vehicle / route / customer, the worst (most late) first. */
export function groupRows(rows: TransitRow[], by: TransitGroupBy): TransitGroup[] {
  const map = new Map<string, { label: string; image: string | null; rows: TransitRow[] }>();
  for (const r of rows) {
    const { key, label, image } = keyOf(r, by);
    const g = map.get(key) ?? { label, image, rows: [] };
    g.rows.push(r);
    map.set(key, g);
  }
  return [...map.entries()]
    .map(([key, g]) => {
      const measured = g.rows.filter((r) => r.status === 'late' || r.status === 'on_time');
      const late = measured.filter((r) => r.status === 'late');
      return {
        key,
        label: g.label,
        image: g.image,
        legs: g.rows.length,
        measured: measured.length,
        late: late.length,
        pct_late: pct(late.length, measured.length),
        pct_on_time: pct(measured.length - late.length, measured.length),
        avg_late_min: avg(late.map((r) => r.delay_min!)),
        worst_min: late.length ? Math.max(...late.map((r) => r.delay_min!)) : null,
        avg_plan_min: avg(g.rows.filter((r) => r.plan_min != null).map((r) => r.plan_min!)),
        avg_actual_min: avg(measured.map((r) => r.actual_min!)),
      };
    })
    .sort((a, b) => b.late - a.late || (b.pct_late ?? -1) - (a.pct_late ?? -1) || a.label.localeCompare(b.label));
}

/** How far the zone's wall clock is ahead of UTC at that instant, ms. */
function zoneOffsetMs(at: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return wall - Math.floor(at / 1000) * 1000;
}

/** Midnight of a yyyy-mm-dd day in the zone, as an instant. */
export function dayStartInZone(ymd: string, tz: string): Date {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - zoneOffsetMs(guess, tz);
  return new Date(guess - zoneOffsetMs(first, tz));
}

const YMD = /^\d{4}-\d{2}-\d{2}/;
const todayInZone = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

/** The window the report covers: whole days in the deployment zone, the last 7 by default. */
export function parseRange(q: TransitQuery, tz: string): { start: Date; end: Date } {
  const endDay = q.endDate && YMD.test(q.endDate) ? q.endDate.slice(0, 10) : todayInZone(tz);
  const endStart = dayStartInZone(endDay, tz);
  const end = new Date(dayStartInZone(new Date(endStart.getTime() + 36 * 3_600_000).toISOString().slice(0, 10), tz).getTime() - 1);
  const start = q.startDate && YMD.test(q.startDate)
    ? dayStartInZone(q.startDate.slice(0, 10), tz)
    : dayStartInZone(new Date(endStart.getTime() - 6 * 86_400_000 + 12 * 3_600_000).toISOString().slice(0, 10), tz);
  return { start, end };
}

/** Rows narrowed by the filters. Filtering happens on the built rows so the options stay whole. */
export function filterRows(rows: TransitRow[], q: TransitQuery): TransitRow[] {
  const route = q.route?.trim().toLowerCase();
  const onlyLate = q.only_late === true || q.only_late === 'true';
  return rows.filter((r) =>
    (!q.customer_id || r.customer_id === q.customer_id) &&
    (!q.driver_id || r.driver_id === q.driver_id) &&
    (!q.vehicle_id || r.vehicle_id === q.vehicle_id) &&
    (!q.third_party || (q.third_party === 'hired') === r.third_party) &&
    (!route || r.route.toLowerCase().includes(route)) &&
    (!onlyLate || r.status === 'late'));
}

/** Who and what ran in the period, for the filter pickers: only choices that have trips. */
export function filterOptions(rows: TransitRow[]): TransitReport['options'] {
  const collect = (pick: (r: TransitRow) => { id: string | null; label: string; image?: string | null }) => {
    const m = new Map<string, FilterOption>();
    for (const r of rows) {
      const { id, label, image } = pick(r);
      if (!id) continue;
      const o = m.get(id) ?? { id, label, count: 0, image: image ?? null };
      o.count += 1;
      m.set(id, o);
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  };
  return {
    customers: collect((r) => ({ id: r.customer_id, label: r.customer, image: r.customer_logo })),
    drivers: collect((r) => ({ id: r.driver_id, label: r.driver, image: r.driver_avatar })),
    vehicles: collect((r) => ({ id: r.vehicle_id, label: r.vehicle, image: r.vehicle_image })),
    routes: collect((r) => ({ id: r.route, label: r.route })),
  };
}

export async function loadTransitDelayReport(q: TransitQuery): Promise<TransitReport> {
  const tz = await deploymentTimezone();
  const { start, end } = parseRange(q, tz);
  const settings = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { companyLegalName: true } });
  const companyName = settings?.companyLegalName || companyText('MERCON Logistics', null);

  const inWindow = { gte: start, lte: end };
  const trips = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      // A trip belongs to the day it ran: it started, or a stop was reached, in the window;
      // a trip not run yet counts by its planned start.
      OR: [
        { actual_start: inWindow },
        { stops: { some: { deletedAt: null, actual_arrival: inWindow } } },
        { actual_start: null, planned_start: inWindow },
      ],
    },
    select: {
      id: true, ref_id: true, awb_number: true, rate_category: true, planned_start: true, actual_start: true,
      is_third_party: true, carrier_name: true, vehicle_type: true,
      customer: { select: { id: true, name: true, logo_url: true } },
      driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true } },
      vehicle: { select: { id: true, plate_number: true, capacity_kg: true, image_url: true } },
      subcontract: { select: { driverName: true, vehiclePlate: true, vehicleType: true, provider: { select: { name: true } } } },
      stops: {
        where: { deletedAt: null },
        orderBy: { stop_sequence: 'asc' },
        select: {
          id: true, stop_sequence: true, leg_index: true, stop_type: true, location_name: true, location_address: true,
          location_lat: true, location_lng: true, planned_arrival: true, actual_arrival: true, actual_departure: true,
          delay_reason: true, delay_note: true,
        },
      },
    },
    orderBy: { planned_start: 'desc' },
    take: MAX_TRIPS + 1,
  });
  const truncated = trips.length > MAX_TRIPS;
  const all = buildTransitRows((truncated ? trips.slice(0, MAX_TRIPS) : trips) as unknown as TripIn[], companyName);
  const rows = filterRows(all, q);
  return {
    rows,
    summary: summarize(rows),
    groups: {
      driver: groupRows(rows, 'driver'),
      vehicle: groupRows(rows, 'vehicle'),
      route: groupRows(rows, 'route'),
      customer: groupRows(rows, 'customer'),
    },
    options: filterOptions(all),
    range: { start: start.toISOString(), end: end.toISOString(), timezone: tz },
    truncated,
  };
}
