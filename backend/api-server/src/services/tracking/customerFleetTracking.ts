/**
 * The customer-wide tracking page: one link per customer showing every truck
 * of theirs that is on the road or about to load, plus the trips delivered in
 * the last few days ("did yesterday's truck reach?"). Built for
 * monthly contracts (JD, iMile) where the customer bookmarks one page instead
 * of collecting a link per trip.
 *
 * Each truck is the same customer view as the trip page (`buildTripTracking`,
 * cached per trip), cut down to a card, with the trip's own tracking token so
 * the customer can open the full page. The same per-customer settings apply,
 * with this link's own view settings (LinkView) on top.
 */
import type { PrismaClient } from '@prisma/client';
import { logger } from '../../utils/logger';
import { newShareToken } from '../operatorInbox';
import {
  CUSTOMER_TRACKING_SELECT, LINK_VIEW_SELECT, TRACKING_META_SELECT, buildTripTracking, dutyPlace, ensureTrackingLink, lateMinutes, loadTrackingContext, teamWhatsApp,
  optionsOf, placeName, routeLabel, bookedRouteLabel, tripBilling, type TripBilling, type PublicTracking, type TrackingBrand, type TrackingCustomerSettings, type TrackingOptions, type TrackingTripMeta,
} from './customerTracking';
import { publicImage } from './publicImages';
import { tripDutyCategory, tripTransitVerdict, whatsAppGroupUrl } from '@mercon/shared-types';
import { localDateToUtc } from '../../controllers/financeReportsController';
import { logLinkOpen } from './linkOpens';

/** Scheduled trips show up this long before they're due to start. */
export const UPCOMING_WINDOW_MS = 24 * 60 * 60_000;
/** Delivered trips listed on the page — today's and the past few days'. */
export const DELIVERED_WINDOW_MS = 30 * 24 * 60 * 60_000;
export const MAX_DELIVERED = 200;
/** Cap on trucks per page — keeps the page and the routing behind it bounded. */
export const MAX_FLEET_TRUCKS = 40;
const FLEET_TTL_MS = 30_000;
const FLEET_CONCURRENCY = 4;

export interface FleetTruck {
  /** The trip's own tracking token — opens /t/:token. */
  token: string;
  ref: string | null;
  phase: PublicTracking['trip']['phase'];
  /** "Khamis Mushayt ⇄ Muhayil" — what the customer recognises a trip by. */
  route_label: string | null;
  /** Monthly contract trip or an extra one. */
  billing: TripBilling;
  plate: string | null;
  type: string | null;
  vehicle_photo_url: string | null;
  driver_first_name: string | null;
  driver_photo_url: string | null;
  position: PublicTracking['position'];
  next_stop_name: string | null;
  last_stop_name: string | null;
  eta: { arrival: string; seconds: number } | null;
  /** Due by the transit time at `name` (see PublicTracking.due); shown instead of the ETA. */
  due: { name: string; at: string } | null;
  eta_gap: PublicTracking['eta_gap'];
  punctuality: PublicTracking['punctuality'];
  delay: PublicTracking['delay'];
  progress_pct: number | null;
  stops_done: number;
  stops_total: number;
  planned_start: string | null;
  started_at: string | null;
  finished_at: string | null;
  /** A 10 / 12 h duty shows its hours instead of an arrival time (see PublicTracking.trip). */
  duty_hours: 10 | 12 | null;
  duty_ends_at: string | null;
}

export interface CustomerFleetTracking {
  brand: TrackingBrand;
  timezone: string;
  options: TrackingOptions;
  customer: { name: string; logo_url: string | null };
  /** On the road or loading soon. */
  trucks: FleetTruck[];
  /** Delivered in the last DELIVERED_WINDOW_MS, newest first. */
  delivered: DeliveredTrip[];
  month: MonthSummary | null;
  generated_at: string;
}

/** A finished trip on the customer page — no live data, just what and when. */
export interface DeliveredTrip {
  token: string;
  ref: string | null;
  plate: string | null;
  type: string | null;
  route_label: string | null;
  billing: TripBilling;
  started_at: string | null;
  /** Left the loading (else reached it, else the trip's start) — "Loaded 23:56 · Delivered 04:20" (TestFlight 19 Dec). */
  loaded_at: string | null;
  finished_at: string | null;
  /** First delivery photo (POD), when the customer's settings show photos. */
  pod_url?: string | null;
  /** How many delivery photos the trip has (same condition). */
  pod_count?: number;
}

/**
 * This month so far, for contract customers: trips delivered, how many arrived
 * on time (only when the customer sees planned times), how many were delayed
 * and the most common reason (only when they see delay reasons).
 */
export interface MonthSummary {
  /** "2026-10" in the deployment's timezone. */
  month: string;
  trips: number;
  /** Trips with planned and actual times at every timed stop… */
  measured: number | null;
  /** …and how many of those were on time at every stop. */
  on_time: number | null;
  delayed: number | null;
  /** Delay reason category (e.g. "CustomerNotReady") seen most this month. */
  top_reason: string | null;
}

/** Which of a customer's trips belong on the page right now. */
export function fleetTripFilter(customerId: string, now: Date) {
  return {
    customerId,
    deletedAt: null,
    OR: [
      { status: { in: ['Loading', 'InTransit', 'Delayed'] as never[] } },
      { status: 'Scheduled' as never, OR: [{ planned_start: null }, { planned_start: { lte: new Date(now.getTime() + UPCOMING_WINDOW_MS) } }] },
    ],
  };
}

/** The customer's trips delivered in the last few days. */
export function deliveredTripFilter(customerId: string, now: Date) {
  return {
    customerId,
    deletedAt: null,
    status: { in: ['Completed', 'Invoiced'] as never[] },
    actual_end: { gte: new Date(now.getTime() - DELIVERED_WINDOW_MS) },
  };
}

const PHASE_ORDER: Record<string, number> = { active: 0, planned: 1, done: 2, cancelled: 3 };

export function toFleetTruck(token: string, t: PublicTracking): FleetTruck {
  const next = t.next_stop_index != null ? t.stops[t.next_stop_index] : null;
  return {
    token,
    ref: t.trip.ref,
    phase: t.trip.phase,
    route_label: t.trip.route_label,
    billing: t.trip.billing,
    plate: t.vehicle.plate,
    type: t.vehicle.type,
    vehicle_photo_url: t.vehicle.photo_url,
    driver_first_name: t.driver_first_name,
    driver_photo_url: t.driver_photo_url,
    position: t.position,
    next_stop_name: next?.name ?? null,
    last_stop_name: t.stops.length ? t.stops[t.stops.length - 1].name : null,
    eta: t.eta ? { arrival: t.eta.arrival, seconds: t.eta.seconds } : null,
    due: t.due ? { name: t.stops[t.due.stop_index]?.name ?? '', at: t.due.at } : null,
    eta_gap: t.eta_gap,
    punctuality: t.punctuality,
    delay: t.delay,
    progress_pct: t.progress?.pct ?? null,
    stops_done: t.stops.filter((s) => s.state === 'done').length,
    stops_total: t.stops.length,
    planned_start: t.trip.planned_start,
    started_at: t.trip.started_at,
    finished_at: t.trip.finished_at,
    duty_hours: t.trip.duty_hours,
    duty_ends_at: t.trip.duty_ends_at,
  };
}

export function toDeliveredTrip(
  token: string,
  trip: TrackingTripMeta & { stops: Array<{ location_name: string | null; location_address: string | null; stop_type?: string | null; actual_arrival?: Date | null; actual_departure?: Date | null }> },
  options?: Pick<TrackingOptions, 'show_plate'>,
): DeliveredTrip {
  const third = trip.is_third_party ? trip.subcontract : null;
  const names = trip.stops
    .map((s) => s.location_name?.trim() || s.location_address?.split(',')[0]?.trim() || '')
    .filter(Boolean)
    .map(placeName);
  return {
    token,
    ref: trip.ref_id,
    plate: options && !options.show_plate ? null : third ? third.vehiclePlate : trip.vehicle?.plate_number ?? trip.subcontract?.vehiclePlate ?? null,
    type: (third ? third.vehicleType : null) || trip.vehicle_type || trip.vehicle?.asset_type || null,
    route_label: bookedRouteLabel(trip) ?? routeLabel(tripDutyCategory(trip.rate_category, trip.quotation?.line_type) ? names.map(dutyPlace) : names),
    billing: tripBilling(trip),
    started_at: trip.actual_start?.toISOString() ?? null,
    loaded_at: (() => {
      const load = trip.stops.find((s) => s.stop_type === 'Pickup');
      return (load?.actual_departure ?? load?.actual_arrival ?? trip.actual_start)?.toISOString() ?? null;
    })(),
    finished_at: trip.actual_end?.toISOString() ?? null,
  };
}

/** On the road first, then about to load (soonest first). */
export function sortFleet(trucks: FleetTruck[]): FleetTruck[] {
  return [...trucks].sort((a, b) =>
    (PHASE_ORDER[a.phase] ?? 9) - (PHASE_ORDER[b.phase] ?? 9) ||
    (a.eta?.arrival ?? a.planned_start ?? '').localeCompare(b.eta?.arrival ?? b.planned_start ?? ''),
  );
}

const fleetCache = new Map<string, { at: number; data: CustomerFleetTracking }>();

/** The first delivery photo and the photo count of each delivered trip — one query for the page. */
async function deliveryPhotos(db: PrismaClient, tripIds: string[]): Promise<Map<string, { url: string; count: number }>> {
  const out = new Map<string, { url: string; count: number }>();
  if (tripIds.length === 0) return out;
  const docs = await db.document.findMany({
    where: { entity_type: 'Trip', entity_id: { in: tripIds }, deletedAt: null, doc_type: 'POD' },
    select: {
      entity_id: true, file_url: true, mime_type: true,
      files: { where: { deletedAt: null }, orderBy: { displayOrder: 'asc' }, select: { file_url: true, mime_type: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  const isImage = (url: string, mime: string | null) => !(mime ?? '').startsWith('video/') && !/\.(mp4|mov|m4v|webm|3gp|mkv)(\?|$)/i.test(url);
  for (const d of docs) {
    if (!d.entity_id) continue;
    const images = [{ file_url: d.file_url, mime_type: d.mime_type }, ...d.files.filter((f) => f.file_url !== d.file_url)].filter((f) => f.file_url && isImage(f.file_url, f.mime_type));
    if (images.length === 0) continue;
    const seen = out.get(d.entity_id);
    out.set(d.entity_id, { url: seen?.url ?? images[0].file_url, count: (seen?.count ?? 0) + images.length });
  }
  return out;
}

const monthCache = new Map<string, { at: number; data: MonthSummary }>();
const MONTH_TTL_MS = 10 * 60_000;

/** This month so far for one customer — see MonthSummary. Cached 10 minutes. */
export async function loadMonthSummary(db: PrismaClient, customerId: string, tz: string, options: TrackingOptions, now: Date): Promise<MonthSummary> {
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
  const key = `${customerId}:${month}:${options.show_deadline}:${options.show_delay_reason}`;
  const hit = monthCache.get(key);
  if (hit && now.getTime() - hit.at < MONTH_TTL_MS) return hit.data;

  const trips = await db.trip.findMany({
    where: { customerId, deletedAt: null, status: { in: ['Completed', 'Invoiced'] as never[] }, actual_end: { gte: localDateToUtc(`${month}-01`, tz, false) } },
    select: {
      rate_category: true, planned_start: true, actual_start: true,
      stops: { where: { deletedAt: null }, select: { stop_sequence: true, stop_type: true, leg_index: true, planned_arrival: true, actual_arrival: true, actual_departure: true, delay_reason: true } },
    },
    take: 5000,
  });
  const data = summarizeMonth(month, trips, options);
  if (monthCache.size > 500) monthCache.clear();
  monthCache.set(key, { at: now.getTime(), data });
  return data;
}

/** Pure part of loadMonthSummary, for tests. */
export function summarizeMonth(
  month: string,
  trips: Array<{
    rate_category?: string | null; planned_start?: Date | null; actual_start?: Date | null;
    stops: Array<{ stop_sequence?: number; stop_type?: string; leg_index?: number | null; planned_arrival: Date | null; actual_arrival: Date | null; actual_departure?: Date | null; delay_reason: string | null }>;
  }>,
  options: TrackingOptions,
): MonthSummary {
  let measured = 0, onTime = 0, delayed = 0;
  const reasons = new Map<string, number>();
  for (const t of trips) {
    // On time by the transit time (shared-types tripTransit): every leg reached its last stop
    // within its TT + the grace. A trip with no TT to judge by: every timed stop on its booked time.
    const tt = tripTransitVerdict(t);
    if (tt.legs.length > 0) {
      measured++;
      if (!tt.delayed) onTime++;
    } else {
      const timed = t.stops.filter((s) => s.planned_arrival && s.actual_arrival);
      if (timed.length > 0) {
        measured++;
        if (timed.every((s) => (lateMinutes(s.actual_arrival, s.planned_arrival) ?? 0) === 0)) onTime++;
      }
    }
    const tripReasons = t.stops.map((s) => s.delay_reason).filter((r): r is string => Boolean(r));
    if (tripReasons.length > 0) {
      delayed++;
      for (const r of new Set(tripReasons)) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
  }
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    month,
    trips: trips.length,
    measured: options.show_deadline && measured > 0 ? measured : null,
    on_time: options.show_deadline && measured > 0 ? onTime : null,
    delayed: options.show_delay_reason ? delayed : null,
    top_reason: options.show_delay_reason ? top : null,
  };
}

export type FleetLookup =
  | { state: 'ok'; data: CustomerFleetTracking }
  | { state: 'not_found' | 'expired' | 'disabled' };

export async function loadCustomerFleetTracking(
  db: PrismaClient,
  token: string,
  opts: { now?: Date; countView?: boolean; device?: string | null; ip?: string | null } = {},
): Promise<FleetLookup> {
  const now = opts.now ?? new Date();
  if (token.length < 16 || token.length > 64) return { state: 'not_found' };
  const link = await db.customerTrackingLink.findUnique({
    where: { token },
    select: { id: true, revokedAt: true, expiresAt: true, ...LINK_VIEW_SELECT, customer: { select: { id: true, name: true, logo_url: true, deletedAt: true, ...CUSTOMER_TRACKING_SELECT } } },
  });
  if (!link || link.customer.deletedAt) return { state: 'not_found' };
  if (link.revokedAt || (link.expiresAt && link.expiresAt <= now)) return { state: 'expired' };
  if (!link.customer.tracking_enabled) return { state: 'disabled' };

  if (opts.countView) {
    db.customerTrackingLink
      .update({ where: { id: link.id }, data: { open_count: { increment: 1 }, last_opened_at: now } })
      .catch((err) => logger.warn({ err }, '[tracking] could not record a customer page open'));
    logLinkOpen(db, { customerLinkId: link.id }, now, opts.device ?? null, opts.ip ?? null);
  }

  // Per link: two links of one customer can show different things.
  const ctx = await loadTrackingContext(db);
  const options = optionsOf(link.customer, link, ctx.show_eta);
  const cached = fleetCache.get(link.id);
  if (cached && now.getTime() - cached.at < FLEET_TTL_MS) return { state: 'ok', data: cached.data };

  const [trips, finished] = await Promise.all([
    db.trip.findMany({
      where: fleetTripFilter(link.customer.id, now),
      select: { id: true, ...TRACKING_META_SELECT },
      orderBy: { planned_start: 'asc' },
      take: MAX_FLEET_TRUCKS,
    }),
    db.trip.findMany({
      where: deliveredTripFilter(link.customer.id, now),
      select: {
        id: true, ...TRACKING_META_SELECT,
        stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { location_name: true, location_address: true, stop_type: true, actual_arrival: true, actual_departure: true } },
      },
      orderBy: { actual_end: 'desc' },
      take: MAX_DELIVERED,
    }),
  ]);

  // A few trucks at a time: each may need a road route, and the routing
  // provider shouldn't get forty requests at once on a cold cache.
  const trucks: FleetTruck[] = [];
  const queue = [...trips];
  const worker = async () => {
    for (let trip = queue.shift(); trip; trip = queue.shift()) {
      const [tracking, tripLink] = await Promise.all([
        buildTripTracking(db, trip.id, trip as unknown as TrackingTripMeta & { customer: TrackingCustomerSettings | null }, ctx, now, link),
        ensureTrackingLink(db, trip.id, { userId: null, now }),
      ]);
      if (tracking && tripLink?.token) trucks.push(toFleetTruck(tripLink.token, tracking));
    }
  };
  await Promise.all(Array.from({ length: FLEET_CONCURRENCY }, worker));

  // Delivered trips need no live data or routing — just their link, when, and the delivery photo.
  const [photos, month] = await Promise.all([
    options.show_photos ? deliveryPhotos(db, finished.map((t) => t.id)) : Promise.resolve(new Map<string, { url: string; count: number }>()),
    loadMonthSummary(db, link.customer.id, ctx.timezone, options, now).catch((err) => {
      logger.warn({ err }, '[tracking] month summary failed');
      return null;
    }),
  ]);
  const delivered: DeliveredTrip[] = [];
  for (const trip of finished) {
    const tripLink = await ensureTrackingLink(db, trip.id, { userId: null, now });
    if (!tripLink?.token) continue;
    const pod = photos.get(trip.id);
    delivered.push({ ...toDeliveredTrip(tripLink.token, trip, options), pod_url: pod?.url ?? null, pod_count: pod?.count ?? 0 });
  }

  // "Ask" on this page: the customer's group, else the team member behind their latest trip, else the company number.
  let teamPhone: string | null = null;
  const creators = [...new Set([...finished, ...[...trips].reverse()].map((t) => (t as { created_by?: string | null }).created_by).filter(Boolean))].slice(0, 5);
  for (const id of creators) {
    teamPhone = await teamWhatsApp(db, id as string, now.getTime());
    if (teamPhone) break;
  }

  const data: CustomerFleetTracking = {
    brand: { ...ctx.brand, ask_group_url: whatsAppGroupUrl(link.customer.whatsapp_group_link), support_whatsapp: teamPhone ?? ctx.brand.support_whatsapp },
    timezone: ctx.timezone,
    options,
    customer: { name: link.customer.name, logo_url: await publicImage(db, { table: 'customer', field: 'logo_url' }, link.customer.id, link.customer.logo_url) },
    trucks: sortFleet(trucks),
    delivered,
    month,
    generated_at: now.toISOString(),
  };
  if (fleetCache.size > 200) fleetCache.clear();
  fleetCache.set(link.id, { at: now.getTime(), data });
  return { state: 'ok', data };
}

export interface CustomerTrackingLinkInfo {
  enabled: boolean;
  token: string | null;
  created: boolean;
  open_count: number;
  last_opened_at: string | null;
}

/** The customer's page link, created on first ask; `renew` revokes the current one and issues a new one. */
export async function ensureCustomerTrackingLink(
  db: PrismaClient,
  customerId: string,
  opts: { userId: string | null; renew?: boolean; now?: Date },
): Promise<CustomerTrackingLinkInfo | null> {
  const now = opts.now ?? new Date();
  const customer = await db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { tracking_enabled: true } });
  if (!customer) return null;
  if (!customer.tracking_enabled) return { enabled: false, token: null, created: false, open_count: 0, last_opened_at: null };

  const live = { customerId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
  // A new link keeps the old one's label, expiry and view settings.
  let carried: Record<string, unknown> = {};
  if (opts.renew) {
    const prev = await db.customerTrackingLink.findFirst({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      select: { label: true, expiresAt: true, ...LINK_VIEW_SELECT },
    });
    if (prev) {
      const { expiresAt, ...rest } = prev;
      carried = expiresAt && expiresAt <= now ? rest : { ...rest, expiresAt };
    }
    await db.customerTrackingLink.updateMany({ where: { customerId, revokedAt: null }, data: { revokedAt: now, revoked_by: opts.userId } });
  } else {
    const existing = await db.customerTrackingLink.findFirst({
      where: live,
      orderBy: { createdAt: 'desc' },
      select: { token: true, open_count: true, last_opened_at: true },
    });
    if (existing) {
      return { enabled: true, token: existing.token, created: false, open_count: existing.open_count, last_opened_at: existing.last_opened_at?.toISOString() ?? null };
    }
  }
  const row = await db.customerTrackingLink.create({
    data: { customerId, token: newShareToken(), created_by: opts.userId, ...carried },
    select: { token: true },
  });
  return { enabled: true, token: row.token, created: true, open_count: 0, last_opened_at: null };
}
