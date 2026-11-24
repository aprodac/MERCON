/**
 * Third-party (3PL) trips: how the partner's driver reports, without the driver
 * app (Lazin, 13 Nov #9380, #9381, #9504 — "how will we get tracking and the
 * driver's status updates? … how will it work for just one trip?").
 *
 * 1. A one-trip link. The operator sends it to the partner's driver on WhatsApp;
 *    the page (web `/p/:token`) lists the stops with Arrived / Left buttons, each
 *    with a photo, and sends the phone's position while it is open. No app, no
 *    login. The link is a `trip_update_shares` row (update_key 'partner') with the
 *    same unguessable token as a tracking link; it stops working when the operator
 *    turns it off, or 12 hours after the trip is finished or cancelled.
 * 2. Hand entry. When the partner sends photos on WhatsApp instead, the operator
 *    records the same step for them (`recordPartnerStep` with source 'office' and
 *    the time they choose).
 *
 * Both write what a company driver's app writes — stop arrival / departure times,
 * photos tagged with the stop and step (POD at a drop-off, Waybill otherwise) and
 * phone positions (`trip_locations`, source 'driver') — so Photos to send, Send
 * update, the stop times and customer tracking work as on an own-fleet trip.
 */
import { DocType, DocStatus, Prisma, PrismaClient, StopType, TripStatus } from '@prisma/client';
import { isValidTransition } from './tripLifecycle';
import { newShareToken } from './operatorInbox';

export const PARTNER_UPDATE_KEY = 'partner';
export const PARTNER_CHANNEL = 'partner_link';
/** A link with no trip end in sight still lapses after this long. */
export const PARTNER_LINK_TTL_DAYS = 30;
/** The partner may still add a delivery photo this long after the trip is closed. */
export const PARTNER_AFTER_CLOSE_MS = 12 * 3_600_000;

export type PartnerStep = 'arrived' | 'left';
export type PartnerSource = 'partner_link' | 'office';
export type PartnerLinkState = 'ok' | 'not_found' | 'expired' | 'closed';

const CLOSED: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];

type Db = PrismaClient | Prisma.TransactionClient;

export class PartnerError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface PartnerLinkInfo {
  token: string;
  expires_at: string;
  created: boolean;
  open_count: number;
  last_opened_at: string | null;
}

const LINK_SELECT = { token: true, expiresAt: true, open_count: true, last_opened_at: true } as const;
const linkInfo = (r: { token: string; expiresAt: Date; open_count: number; last_opened_at: Date | null }, created: boolean): PartnerLinkInfo => ({
  token: r.token,
  expires_at: r.expiresAt.toISOString(),
  created,
  open_count: r.open_count,
  last_opened_at: r.last_opened_at?.toISOString() ?? null,
});

/**
 * The trip's partner link, made on first ask. `renew` turns off every earlier
 * link (whoever holds one sees "expired") and issues a new one. Only for a
 * third-party trip that is still open.
 */
export async function ensurePartnerLink(
  db: PrismaClient,
  tripId: string,
  opts: { userId: string | null; renew?: boolean; now?: Date },
): Promise<PartnerLinkInfo> {
  const now = opts.now ?? new Date();
  const trip = await db.trip.findFirst({ where: { id: tripId, deletedAt: null }, select: { id: true, is_third_party: true, status: true } });
  if (!trip) throw new PartnerError(404, 'NOT_FOUND', 'Trip not found');
  if (!trip.is_third_party) throw new PartnerError(400, 'NOT_THIRD_PARTY', 'Only a third-party trip has a partner driver link');
  if (CLOSED.includes(trip.status)) throw new PartnerError(400, 'TRIP_CLOSED', 'This trip is finished');

  const live = { tripId, update_key: PARTNER_UPDATE_KEY, expiresAt: { gt: now }, revokedAt: null };
  if (opts.renew) {
    await db.tripUpdateShare.updateMany({ where: live, data: { revokedAt: now, revoked_by: opts.userId } });
  } else {
    const existing = await db.tripUpdateShare.findFirst({ where: live, orderBy: { createdAt: 'desc' }, select: LINK_SELECT });
    if (existing) return linkInfo(existing, false);
  }
  const row = await db.tripUpdateShare.create({
    data: {
      tripId,
      update_key: PARTNER_UPDATE_KEY,
      media_ids: [],
      token: newShareToken(),
      channel: PARTNER_CHANNEL,
      recipient: 'partner_driver',
      shared_by: opts.userId,
      expiresAt: new Date(now.getTime() + PARTNER_LINK_TTL_DAYS * 86_400_000),
    },
    select: LINK_SELECT,
  });
  return linkInfo(row, true);
}

/** The live link, if any — for the trip page ("Link sent · opened 3 times"). */
export async function currentPartnerLink(db: PrismaClient, tripId: string, now = new Date()): Promise<PartnerLinkInfo | null> {
  const row = await db.tripUpdateShare.findFirst({
    where: { tripId, update_key: PARTNER_UPDATE_KEY, expiresAt: { gt: now }, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: LINK_SELECT,
  });
  return row ? linkInfo(row, false) : null;
}

export async function revokePartnerLinks(db: PrismaClient, tripId: string, userId: string | null, now = new Date()): Promise<number> {
  const r = await db.tripUpdateShare.updateMany({
    where: { tripId, update_key: PARTNER_UPDATE_KEY, revokedAt: null, expiresAt: { gt: now } },
    data: { revokedAt: now, revoked_by: userId },
  });
  return r.count;
}

/** Whether a link may still be used: turned off / past its date → expired; trip closed over 12 h → closed. */
export function partnerLinkState(
  share: { expiresAt: Date; revokedAt: Date | null } | null,
  trip: { status: TripStatus; actual_end: Date | null; updatedAt: Date; deletedAt?: Date | null } | null,
  now: Date,
): PartnerLinkState {
  if (!share || !trip || trip.deletedAt) return 'not_found';
  if (share.revokedAt || share.expiresAt <= now) return 'expired';
  if (CLOSED.includes(trip.status)) {
    const closedAt = (trip.actual_end ?? trip.updatedAt).getTime();
    if (trip.status !== TripStatus.Completed || now.getTime() - closedAt > PARTNER_AFTER_CLOSE_MS) return 'closed';
  }
  return 'ok';
}

const TRIP_SELECT = {
  id: true, ref_id: true, status: true, actual_end: true, updatedAt: true, deletedAt: true, is_third_party: true,
  customer: { select: { name: true } },
  subcontract: { select: { driverName: true, vehiclePlate: true, provider: { select: { name: true } } } },
  stops: {
    where: { deletedAt: null },
    orderBy: { stop_sequence: 'asc' as const },
    select: {
      id: true, stop_sequence: true, leg_index: true, stop_type: true, location_name: true, location_address: true,
      location_lat: true, location_lng: true, planned_arrival: true, actual_arrival: true, actual_departure: true,
      location: { select: { name: true, address: true } },
    },
  },
} satisfies Prisma.TripSelect;

type PartnerTrip = Prisma.TripGetPayload<{ select: typeof TRIP_SELECT }>;

/** The trip behind a link token, when the link may be used. Counts the open when `countOpen`. */
export async function resolvePartnerToken(
  db: PrismaClient,
  token: string,
  opts: { now?: Date; countOpen?: boolean } = {},
): Promise<{ state: Exclude<PartnerLinkState, 'ok'> } | { state: 'ok'; shareId: string; trip: PartnerTrip }> {
  const now = opts.now ?? new Date();
  if (typeof token !== 'string' || token.length < 16 || token.length > 64) return { state: 'not_found' };
  const share = await db.tripUpdateShare.findUnique({
    where: { token },
    select: { id: true, tripId: true, update_key: true, expiresAt: true, revokedAt: true, first_opened_at: true },
  });
  if (!share || share.update_key !== PARTNER_UPDATE_KEY) return { state: 'not_found' };
  const trip = await db.trip.findUnique({ where: { id: share.tripId }, select: TRIP_SELECT });
  const state = partnerLinkState(share, trip, now);
  if (state !== 'ok') return { state };
  if (opts.countOpen) {
    await db.tripUpdateShare.update({
      where: { id: share.id },
      data: { open_count: { increment: 1 }, last_opened_at: now, ...(share.first_opened_at ? {} : { first_opened_at: now }) },
    });
  }
  return { state: 'ok', shareId: share.id, trip: trip! };
}

export interface PartnerStopView {
  id: string;
  sequence: number;
  leg: number;
  type: 'Pickup' | 'Dropoff' | 'Rest' | 'Refuel';
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  planned_at: string | null;
  arrived_at: string | null;
  left_at: string | null;
  photos: number;
}

export interface PartnerTripView {
  ref_id: string | null;
  customer: string | null;
  partner: string | null;
  driver_name: string | null;
  plate: string | null;
  status: TripStatus;
  stops: PartnerStopView[];
  /** The first stop not yet left — where the page opens. Null when every stop is done. */
  next_stop_id: string | null;
}

const validCoord = (lat: number | null, lng: number | null): boolean =>
  lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

/** What the partner's page shows: only this trip's stops and progress — no prices, no customer contacts. */
export async function partnerTripView(db: PrismaClient, trip: PartnerTrip): Promise<PartnerTripView> {
  const docs = await db.document.findMany({
    where: { entity_type: 'Trip', entity_id: trip.id, deletedAt: null, doc_type: { in: [DocType.POD, DocType.Waybill] } },
    select: { ai_extracted_json: true },
  });
  const photos = new Map<string, number>();
  for (const d of docs) {
    const sid = (d.ai_extracted_json as { stop_id?: unknown } | null)?.stop_id;
    if (typeof sid === 'string') photos.set(sid, (photos.get(sid) ?? 0) + 1);
  }
  const stops: PartnerStopView[] = trip.stops.map((s) => ({
    id: s.id,
    sequence: s.stop_sequence,
    leg: s.leg_index ?? 0,
    type: s.stop_type,
    name: s.location_name || s.location?.name || s.location_address || `Stop ${s.stop_sequence}`,
    address: s.location_address || s.location?.address || null,
    lat: validCoord(s.location_lat, s.location_lng) ? s.location_lat : null,
    lng: validCoord(s.location_lat, s.location_lng) ? s.location_lng : null,
    planned_at: s.planned_arrival?.toISOString() ?? null,
    arrived_at: s.actual_arrival?.toISOString() ?? null,
    left_at: s.actual_departure?.toISOString() ?? null,
    photos: photos.get(s.id) ?? 0,
  }));
  return {
    ref_id: trip.ref_id,
    customer: trip.customer?.name ?? null,
    partner: trip.subcontract?.provider?.name ?? null,
    driver_name: trip.subcontract?.driverName ?? null,
    plate: trip.subcontract?.vehiclePlate ?? null,
    status: trip.status,
    stops,
    next_stop_id: stops.find((s) => !s.left_at)?.id ?? null,
  };
}

/** The photo's step tag — the same words the driver app uses, so it lands in the right set. */
export function partnerOperation(stopType: StopType, step: PartnerStep): string {
  if (step === 'arrived') return 'arrival';
  if (stopType === StopType.Pickup) return 'pickup';
  if (stopType === StopType.Dropoff) return 'delivery';
  return 'intermediate';
}

export interface PartnerStepInput {
  stopId: string;
  step: PartnerStep;
  source: PartnerSource;
  /** When it happened. The link uses now; the office types the time from the WhatsApp message. */
  at?: Date;
  /** An uploaded photo / video (already on disk), its public url and type. */
  file?: { url: string; mime: string } | null;
  note?: string | null;
  gps?: { lat: number; lng: number } | null;
  userId?: string | null;
}

export interface PartnerStepResult {
  stop_id: string;
  step: PartnerStep;
  /** The stop time was written (false when it was already there and the link can't overwrite it). */
  time_set: boolean;
  status: TripStatus;
  status_changed: boolean;
  document_id: string | null;
  /** The last drop-off has been left: the office should finish the trip. */
  all_done: boolean;
}

/**
 * Records one step at one stop for a third-party trip. The link never overwrites
 * a time already there (a second tap or a retried upload only adds its photo);
 * the office does — it is correcting from what the partner sent. The first step
 * moves a planned trip to Loading, leaving a loading stop moves it to In transit
 * (and stamps the start); finishing stays with the office, which closes the trip
 * as usual.
 */
export async function recordPartnerStep(db: PrismaClient, tripId: string, input: PartnerStepInput): Promise<PartnerStepResult> {
  const at = input.at ?? new Date();
  if (Number.isNaN(at.getTime())) throw new PartnerError(400, 'BAD_TIME', 'That time is not valid');
  if (at.getTime() > Date.now() + 10 * 60_000) throw new PartnerError(400, 'FUTURE_TIME', 'That time is in the future');

  return db.$transaction(async (tx) => {
    const trip = await tx.trip.findFirst({
      where: { id: tripId, deletedAt: null },
      select: {
        id: true, status: true, is_third_party: true, actual_start: true,
        stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { id: true, stop_type: true, leg_index: true, actual_arrival: true, actual_departure: true } },
      },
    });
    if (!trip) throw new PartnerError(404, 'NOT_FOUND', 'Trip not found');
    if (!trip.is_third_party) throw new PartnerError(400, 'NOT_THIRD_PARTY', 'Not a third-party trip');
    const stop = trip.stops.find((s) => s.id === input.stopId);
    if (!stop) throw new PartnerError(400, 'UNKNOWN_STOP', 'That stop is not on this trip');

    const field = input.step === 'arrived' ? 'actual_arrival' : 'actual_departure';
    const office = input.source === 'office';
    const data: Prisma.TripStopUpdateInput = {};
    if (office || stop[field] == null) data[field] = at;
    // Left without an Arrived first: it was there, so it arrived (at the same moment at the latest).
    if (input.step === 'left' && stop.actual_arrival == null) data.actual_arrival = at;
    if (input.step === 'arrived' && office && stop.actual_departure && stop.actual_departure < at) {
      throw new PartnerError(400, 'ORDER', 'Arrival must be before the time it left this stop');
    }
    if (input.step === 'left' && stop.actual_arrival && stop.actual_arrival > at) {
      throw new PartnerError(400, 'ORDER', 'It left before it arrived — check the time');
    }
    const timeSet = field in data;
    if (Object.keys(data).length) await tx.tripStop.update({ where: { id: stop.id }, data: { ...data, updated_by: input.userId ?? null } });

    // Trip status follows the steps, forward only.
    let status = trip.status;
    const leftLoading = input.step === 'left' && stop.stop_type === StopType.Pickup;
    const target = leftLoading || stop.stop_type === StopType.Dropoff ? TripStatus.InTransit : TripStatus.Loading;
    const rank: Partial<Record<TripStatus, number>> = { Draft: 0, Scheduled: 0, Delayed: 1, Loading: 1, InTransit: 2 };
    if ((rank[status] ?? 9) < (rank[target] ?? 0) && isValidTransition(status, target)) status = target;
    const tripData: Prisma.TripUpdateInput = {};
    if (status !== trip.status) tripData.status = status;
    if (!trip.actual_start && (status === TripStatus.InTransit || leftLoading)) tripData.actual_start = at;
    if (Object.keys(tripData).length) await tx.trip.update({ where: { id: trip.id }, data: tripData });

    let documentId: string | null = null;
    if (input.file) {
      const doc = await tx.document.create({
        data: {
          entity_type: 'Trip',
          entity_id: trip.id,
          doc_type: input.step === 'left' && stop.stop_type === StopType.Dropoff ? DocType.POD : DocType.Waybill,
          status: DocStatus.PendingReview,
          file_url: input.file.url,
          mime_type: input.file.mime,
          ai_extracted_json: {
            source: input.source,
            stop_id: stop.id,
            leg_index: stop.leg_index ?? 0,
            operation: partnerOperation(stop.stop_type, input.step),
            step_at: at.toISOString(),
            ...(input.note ? { note: input.note.slice(0, 500) } : {}),
            ...(input.gps ? { gps: { latitude: input.gps.lat, longitude: input.gps.lng, captured_at: at.toISOString() } } : {}),
          },
          created_by: input.userId ?? undefined,
        },
        select: { id: true },
      });
      documentId = doc.id;
    }

    const after = trip.stops.map((s) => (s.id === stop.id ? { ...s, actual_departure: input.step === 'left' ? at : s.actual_departure } : s));
    const lastDrop = [...after].reverse().find((s) => s.stop_type === StopType.Dropoff);
    return {
      stop_id: stop.id,
      step: input.step,
      time_set: timeSet,
      status,
      status_changed: status !== trip.status,
      document_id: documentId,
      all_done: !!lastDrop?.actual_departure && after.every((s) => s.actual_departure != null),
    };
  });
}

/** A position from the partner's page, saved like a phone fix so tracking and the map use it. */
export async function recordPartnerLocation(
  db: PrismaClient,
  tripId: string,
  p: { lat: number; lng: number; accuracy_m?: number | null; speed_kph?: number | null; heading?: number | null },
  now = new Date(),
): Promise<boolean> {
  if (!validCoord(p.lat, p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return false;
  // One fix a minute is plenty for a page that is only open now and then.
  const recent = await db.tripLocation.findFirst({
    where: { tripId, source: 'driver', recordedAt: { gt: new Date(now.getTime() - 50_000) } },
    select: { id: true },
  });
  if (recent) return false;
  const num = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  await db.tripLocation.create({
    data: { tripId, lat: p.lat, lng: p.lng, accuracy_m: num(p.accuracy_m), speed_kph: num(p.speed_kph), heading: num(p.heading), recordedAt: now, source: 'driver' },
  });
  return true;
}

export interface PartnerWatchRow {
  id: string;
  ref_id: string | null;
  status: TripStatus;
  customer: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  plate: string | null;
  planned_start: string | null;
  /** The last thing heard from the partner: a stop time, a photo or a position. Null when nothing yet. */
  last_heard_at: string | null;
  link_sent: boolean;
  link_opened: boolean;
}

/**
 * Third-party trips on the road or due to start, with when the partner was last
 * heard from — the operator to-do flags one that has gone quiet (owner idea, 14 Nov:
 * third-party trips were left out of the to-do list, so a missed update went unseen).
 */
export async function partnerTripsToWatch(db: PrismaClient, now = new Date()): Promise<PartnerWatchRow[]> {
  const trips = await db.trip.findMany({
    where: {
      deletedAt: null,
      is_third_party: true,
      OR: [
        { status: { in: [TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed] } },
        { status: { in: [TripStatus.Draft, TripStatus.Scheduled] }, planned_start: { lte: now, gte: new Date(now.getTime() - 3 * 86_400_000) } },
      ],
    },
    take: 200,
    select: {
      id: true, ref_id: true, status: true, planned_start: true,
      customer: { select: { name: true } },
      subcontract: { select: { driverName: true, driverPhone: true, vehiclePlate: true } },
      stops: { where: { deletedAt: null }, select: { actual_arrival: true, actual_departure: true } },
    },
  });
  if (!trips.length) return [];
  const ids = trips.map((t) => t.id);
  const [docs, fixes, links] = await Promise.all([
    db.document.groupBy({ by: ['entity_id'], where: { entity_type: 'Trip', entity_id: { in: ids }, deletedAt: null, doc_type: { in: [DocType.POD, DocType.Waybill] } }, _max: { createdAt: true } }),
    db.tripLocation.groupBy({ by: ['tripId'], where: { tripId: { in: ids } }, _max: { recordedAt: true } }),
    db.tripUpdateShare.findMany({ where: { tripId: { in: ids }, update_key: PARTNER_UPDATE_KEY, revokedAt: null }, select: { tripId: true, open_count: true } }),
  ]);
  const docAt = new Map(docs.map((d) => [d.entity_id, d._max.createdAt]));
  const fixAt = new Map(fixes.map((f) => [f.tripId, f._max.recordedAt]));
  return trips.map((t) => {
    const times = [docAt.get(t.id), fixAt.get(t.id), ...t.stops.flatMap((s) => [s.actual_arrival, s.actual_departure])]
      .filter((d): d is Date => !!d)
      .map((d) => d.getTime());
    const mine = links.filter((l) => l.tripId === t.id);
    return {
      id: t.id,
      ref_id: t.ref_id,
      status: t.status,
      customer: t.customer?.name ?? null,
      driver_name: t.subcontract?.driverName ?? null,
      driver_phone: t.subcontract?.driverPhone ?? null,
      plate: t.subcontract?.vehiclePlate ?? null,
      planned_start: t.planned_start?.toISOString() ?? null,
      last_heard_at: times.length ? new Date(Math.max(...times)).toISOString() : null,
      link_sent: mine.length > 0,
      link_opened: mine.some((l) => l.open_count > 0),
    };
  });
}
