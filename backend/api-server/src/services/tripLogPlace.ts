/**
 * Puts one trip-log send (shared-types tripLog) on a stop: added to a stop the
 * trip already has, or made into a new stop in time order. Used by the office
 * (tripLogController.logEntryToStop) and by the driver on a customer-app trip
 * (mobileTripLog.driverPlaceLogEntry — "this screenshot is at <stop>", or an
 * unplanned stop the office didn't set).
 */
import { DocStatus, Prisma, StopType } from '@prisma/client';
import { TRIP_LOG_OPERATION, checkedStopTimes, futureDays, isFuture, isStopScreenshot, leftBeforeArrived, stopOrderClash, stopOrderText, tripLogEntries } from '@mercon/shared-types';
import { prisma } from '../db';
import { settleStopOrder } from './stopOrder';
import { deploymentTimezone } from './sameDayTrips';

export class PlaceLogError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/**
 * Refuses times that would put a stop before the truck left the one before it, whichever of the two
 * is being saved (shared-types stopOrderClash; TestFlight 27 Dec, TRP-0707: "It shouldn't be saved").
 */
export async function refuseWrongOrder(
  db: Pick<Prisma.TransactionClient, 'tripStop'>,
  tripId: string,
  changes: Array<{ id: string; data: { actual_arrival?: Date | null; actual_departure?: Date | null } }>,
): Promise<void> {
  if (!changes.length) return;
  const stops = await db.tripStop.findMany({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'asc' },
    select: { id: true, stop_type: true, location_name: true, locationId: true, actual_arrival: true, actual_departure: true },
  });
  const byId = new Map(changes.map((c) => [c.id, c.data]));
  const clash = stopOrderClash(stops.map((s) => ({ ...s, ...(byId.get(s.id) ?? {}) })), [...byId.keys()]);
  if (!clash) return;
  const tz = await deploymentTimezone();
  const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  throw new PlaceLogError(400, 'ARRIVAL_BEFORE_PREVIOUS_STOP', stopOrderText(clash, time));
}

export interface PlaceLogInput {
  action: 'new' | 'attach';
  stop_id?: string;
  stop_type?: 'Pickup' | 'Dropoff';
  name?: string;
  /** Times read off the screenshots, confirmed by the operator. */
  arrive_at?: string;
  depart_at?: string;
  needs_check?: boolean;
  /** Who placed it — the office user (marks a confirmed read as checked), or null. */
  verifiedBy?: string | null;
  /** The driver placed it: kept as "to check" for the office, and tagged so. */
  byDriver?: boolean;
  /** A new stop: where the phone is now (else the screenshot's GPS). */
  gps?: { lat: number; lng: number };
  /**
   * A new stop goes right after this one (the office said "Load" at a planned Offload stop:
   * a second stop at the same place). Without it, an office stop is placed by time, which put
   * it last when the later stops had no times yet (Lazin, 14 Nov #9579: "saved as the 6th stop").
   */
  after_stop_id?: string;
  /**
   * The same screenshot also shows the offload (a duty: one screenshot with the loading and the
   * offloading time, TRP-0593, 21 Dec). An Offload stop is made right after this send's Load
   * stop, arrived at this time. Undo takes it back with the send.
   */
  offload_at?: string;
}

type Tx = Prisma.TransactionClient;

/**
 * A stop screenshot checked as a send of its own (shared-types asCheckDocs: its id is the
 * document's id) becomes a real send here, so Undo, Move and every later check treat it like one.
 */
export async function adoptStopScreenshot(tripId: string, entry: string) {
  if (!/^[0-9a-f-]{36}$/i.test(entry)) return;
  const d = await prisma.document.findFirst({
    where: { id: entry, entity_type: 'Trip', entity_id: tripId, deletedAt: null },
    select: { id: true, file_url: true, mime_type: true, ai_extracted_json: true },
  });
  if (!d || !isStopScreenshot(d)) return;
  const meta = (d.ai_extracted_json ?? {}) as Record<string, unknown>;
  await prisma.document.update({ where: { id: d.id }, data: { ai_extracted_json: { ...meta, operation: TRIP_LOG_OPERATION, log_entry: d.id } as Prisma.InputJsonValue } });
}

/**
 * Checked times that have not happened yet were put on the wrong day: they go back whole days,
 * Arrived and Left together (app builds up to 177 save a load just before midnight on the next day).
 * A Left that still hasn't happened is refused.
 */
export function pastTimes(arrival: Date | null, departure: Date | null, now = Date.now()): { arrival: Date | null; departure: Date | null; days: number } {
  const back = (d: Date | null, days: number) => (d && days ? new Date(d.getTime() - days * 86_400_000) : d);
  const days = futureDays(arrival, now);
  const a = back(arrival, days);
  const d = back(departure, days);
  if (isFuture(d, now)) throw new PlaceLogError(400, 'TIME_IN_FUTURE', 'Left is in the future — check the day');
  return { arrival: a, departure: d, days };
}

/** How a send was put on a stop: a stop made for it, or an existing stop and the times it had before. */
type LogPlaced =
  | { action: 'new'; stop_id: string; placed_at?: string; also_stop_id?: string }
  | { action: 'attach'; stop_id: string; placed_at?: string; prev_arrival: string | null; prev_departure: string | null; prev_type?: 'Pickup' | 'Dropoff'; also_stop_id?: string };

/** Where a stop sits in time: when it was reached, else when it was planned. */
const whenOf = (s: { actual_arrival: Date | null; planned_arrival: Date | null }) =>
  (s.actual_arrival ?? s.planned_arrival)?.getTime() ?? null;

export async function placeLogEntry(tripId: string, entry: string, input: PlaceLogInput): Promise<string> {
  const { action, stop_id, stop_type, name, arrive_at, depart_at, needs_check, verifiedBy = null, byDriver = false, gps, after_stop_id, offload_at } = input;
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, deletedAt: null },
    select: {
      id: true,
      stops: {
        where: { deletedAt: null },
        orderBy: { stop_sequence: 'asc' },
        select: { id: true, stop_sequence: true, leg_index: true, stop_type: true, actual_arrival: true, actual_departure: true, planned_arrival: true },
      },
    },
  });
  if (!trip) throw new PlaceLogError(404, 'NOT_FOUND', 'Trip not found');
  await adoptStopScreenshot(tripId, entry);

  const docs = await prisma.document.findMany({
    where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, ai_extracted_json: { path: ['log_entry'], equals: entry } },
    select: { id: true, file_url: true, createdAt: true, ai_extracted_json: true },
  });
  const [e] = tripLogEntries(docs);
  if (!e) throw new PlaceLogError(404, 'NOT_FOUND', 'That update is not on this trip');
  const at = new Date(e.at);
  const { arrival, departure, days } = pastTimes(arrive_at ? new Date(arrive_at) : null, depart_at ? new Date(depart_at) : null);
  if (leftBeforeArrived(arrival, departure)) throw new PlaceLogError(400, 'DEPARTURE_BEFORE_ARRIVAL', 'Left is before arrived');
  const offload = offload_at ? new Date(Date.parse(offload_at) - days * 86_400_000) : null;
  if (offload && stop_type !== 'Pickup') throw new PlaceLogError(400, 'OFFLOAD_NEEDS_LOAD', 'Only a Load can have an offload on the same screenshot');
  if (offload && offload < (departure ?? arrival ?? at)) throw new PlaceLogError(400, 'OFFLOAD_BEFORE_LOAD', 'The offload is before the load');
  if (isFuture(offload)) throw new PlaceLogError(400, 'TIME_IN_FUTURE', 'The offload is in the future — check the day');
  const placedAt = arrival ?? at;
  // The driver sends a stop's images when the work there is done, so the send is when the truck
  // left it — what lateness by transit time is measured from (owner 30 Oct: one workflow for every
  // trip; a MERCON trip has no screenshot for the office to read the time off).
  // Never before the arrival: the phone's clock can be a little ahead of the server's.
  const driverLeft = byDriver && !departure ? new Date(Math.max(Date.now(), placedAt.getTime())) : null;

  return prisma.$transaction(async (tx) => {
    let target: string;
    /** What this did, kept on the screenshots so "Undo" can take it back (unplaceLogEntry). */
    let placed: LogPlaced;
    if (action === 'attach') {
      const stop = trip.stops.find((s) => s.id === stop_id);
      if (!stop) throw new PlaceLogError(400, 'UNKNOWN_STOP', 'That stop is not on this trip');
      placed = { action: 'attach', stop_id: stop.id, prev_arrival: stop.actual_arrival?.toISOString() ?? null, prev_departure: stop.actual_departure?.toISOString() ?? null };
      // The office said Load where the plan had Offload (or the other way) on a stop nothing else is on:
      // the planned stop becomes that kind, instead of a second stop at the same place next to an
      // empty planned one (Lazin, 21 Nov #10059: "it shows up as a double stop").
      const wantType = stop_type === 'Pickup' ? StopType.Pickup : stop_type === 'Dropoff' ? StopType.Dropoff : null;
      if (wantType && wantType !== stop.stop_type && !byDriver) {
        const othersOnStop = await prisma.document.count({
          where: { deletedAt: null, entity_type: 'Trip', entity_id: tripId, id: { notIn: e.docs.map((d) => d.id) }, ai_extracted_json: { path: ['stop_id'], equals: stop.id } },
        });
        if (othersOnStop) throw new PlaceLogError(409, 'STOP_IN_USE', 'Another screenshot is already on that stop — save it as a new stop instead');
        placed.prev_type = stop.stop_type === StopType.Pickup ? 'Pickup' : 'Dropoff';
        await tx.tripStop.update({ where: { id: stop.id }, data: { stop_type: wantType } });
      }
      if (arrival || departure) {
        // The operator confirmed these times: they are what gets saved.
        const t = checkedStopTimes(stop, { arrival, departure });
        if (t.bad) throw new PlaceLogError(400, 'DEPARTURE_BEFORE_ARRIVAL', 'Left is before arrived');
        // The office's times only: a driver on the road is never stopped by a wrong time elsewhere.
        if (!byDriver) await refuseWrongOrder(tx, tripId, [{ id: stop.id, data: { ...(t.arrival ? { actual_arrival: t.arrival } : {}), ...(t.departure ? { actual_departure: t.departure } : {}) } }]);
        await tx.tripStop.update({ where: { id: stop.id }, data: { ...(t.arrival ? { actual_arrival: t.arrival } : {}), ...(t.departure ? { actual_departure: t.departure } : {}) } });
      } else {
        // Only fills an empty arrival — a time already set (or corrected) wins.
        await tx.tripStop.updateMany({ where: { id: stop.id, actual_arrival: null }, data: { actual_arrival: at } });
      }
      if (driverLeft) await tx.tripStop.updateMany({ where: { id: stop.id, actual_departure: null }, data: { actual_departure: driverLeft } });
      target = stop.id;
    } else {
      // The driver adds the stop they are at: right before the next stop not reached yet (planned
      // times are often already past). The office places a send in time order: before the first
      // stop that comes later than it.
      const lastReached = trip.stops.reduce((n, s, i) => (s.actual_arrival ? i : n), -1);
      const later = trip.stops.findIndex((s) => { const w = whenOf(s); return w != null && w > placedAt.getTime(); });
      const after = after_stop_id ? trip.stops.findIndex((s) => s.id === after_stop_id) : -1;
      if (after_stop_id && after === -1) throw new PlaceLogError(400, 'UNKNOWN_STOP', 'That stop is not on this trip');
      const pos = after !== -1 ? after + 1 : byDriver ? lastReached + 1 : later === -1 ? trip.stops.length : later;
      const created = await tx.tripStop.create({
        data: {
          tripId,
          stop_sequence: trip.stops.length + 1,
          leg_index: (after !== -1 ? trip.stops[after] : trip.stops[pos] ?? trip.stops[trip.stops.length - 1])?.leg_index ?? 0,
          stop_type: stop_type === 'Pickup' ? StopType.Pickup : StopType.Dropoff,
          location_name: (name?.trim() || e.place || (byDriver ? 'Stop added by driver' : 'Stop')).slice(0, 120),
          location_lat: gps?.lat ?? e.gps?.lat ?? null,
          location_lng: gps?.lng ?? e.gps?.lng ?? null,
          actual_arrival: placedAt,
          ...(departure ?? driverLeft ? { actual_departure: departure ?? driverLeft } : {}),
        },
        select: { id: true },
      });
      const order = [...trip.stops.slice(0, pos).map((s) => s.id), created.id, ...trip.stops.slice(pos).map((s) => s.id)];
      for (const [i, sid] of order.entries()) {
        await tx.tripStop.update({ where: { id: sid }, data: { stop_sequence: i + 1 } });
      }
      target = created.id;
      placed = { action: 'new', stop_id: created.id };
    }
    if (offload) {
      // Right after the Load stop, at the same place; settleStopOrder makes it "<place> offload N".
      const now = await tx.tripStop.findMany({ where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { id: true, leg_index: true, location_name: true, location_lat: true, location_lng: true } });
      const at = now.findIndex((x) => x.id === target);
      const load = now[at];
      const place = (load?.location_name ?? e.place ?? 'Stop').replace(/\s+load(\s+\d+)?$/i, '');
      const off = await tx.tripStop.create({
        data: {
          tripId, stop_sequence: now.length + 1, leg_index: load?.leg_index ?? 0, stop_type: StopType.Dropoff,
          location_name: `${place} offload 1`.slice(0, 120), location_lat: load?.location_lat ?? null, location_lng: load?.location_lng ?? null,
          actual_arrival: offload,
        },
        select: { id: true },
      });
      const order = [...now.slice(0, at + 1).map((x) => x.id), off.id, ...now.slice(at + 1).map((x) => x.id)];
      for (const [i, sid] of order.entries()) await tx.tripStop.update({ where: { id: sid }, data: { stop_sequence: i + 1 } });
      placed.also_stop_id = off.id;
    }
    for (const d of e.docs) {
      const meta = (d.ai_extracted_json ?? {}) as Record<string, unknown>;
      await tx.document.update({
        where: { id: d.id },
        data: {
          ai_extracted_json: { ...meta, stop_id: target, log_placed: { ...placed, placed_at: new Date().toISOString() }, ...(byDriver ? { placed_by: 'driver', ...(action === 'new' ? { added_by_driver: true } : {}) } : {}) } as Prisma.InputJsonValue,
          // A sure read, confirmed by the operator, is a checked time; an unsure one stays "to confirm".
          ...((arrival || departure) && !needs_check && !byDriver ? { status: DocStatus.Verified, verified_by: verifiedBy } : {}),
        },
      });
    }
    await settleStopOrder(tx, tripId);
    return target;
  });
}

/**
 * Takes a send back off its stop (TestFlight 31 Oct 20:33: "Undo of make stop"): its screenshots
 * are unplaced and "to check" again. A stop made for it goes (when nothing else sits on it); a stop
 * it was added to gets back the times it had. A send placed before this was recorded only comes off.
 *
 * `keepStop`: the screenshot is being removed, not the stop (Lazin, 14 Nov #9579: "Tap to remove"
 * on a wrong screenshot took the Muhayil stop away with it). A stop made for it stays, with its times;
 * a stop it was added to gets back its earlier times, as with Undo. The right screenshot can then go on it.
 */
export async function unplaceLogEntry(tripId: string, entry: string, { keepStop = false }: { keepStop?: boolean } = {}): Promise<{ stop_removed: boolean }> {
  await adoptStopScreenshot(tripId, entry);
  const docs = await prisma.document.findMany({
    where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, ai_extracted_json: { path: ['log_entry'], equals: entry } },
    select: { id: true, updatedAt: true, ai_extracted_json: true },
  });
  if (!docs.length) throw new PlaceLogError(404, 'NOT_FOUND', 'That update is not on this trip');
  const metaOf = (d: { ai_extracted_json: unknown }) => (d.ai_extracted_json ?? {}) as Record<string, unknown>;
  const stopId = docs.map((d) => metaOf(d).stop_id).find((x): x is string => typeof x === 'string');
  if (!stopId) throw new PlaceLogError(409, 'NOT_PLACED', 'That update is not on a stop');
  const placed = docs.map((d) => metaOf(d).log_placed as LogPlaced | undefined).find((p) => p?.stop_id === stopId);

  return prisma.$transaction(async (tx) => {
    for (const d of docs) {
      const { stop_id: _s, log_placed: _p, placed_by: _b, added_by_driver: _a, ...rest } = metaOf(d);
      await tx.document.update({
        where: { id: d.id },
        data: { ai_extracted_json: rest as Prisma.InputJsonValue, status: DocStatus.PendingReview, verified_by: null },
      });
    }
    let stopRemoved = false;
    if (placed?.also_stop_id) {
      // The offload made from the same screenshot goes with it (unless something else sits on it).
      const onIt = await tx.document.count({ where: { deletedAt: null, ai_extracted_json: { path: ['stop_id'], equals: placed.also_stop_id } } });
      if (!onIt) {
        await tx.tripStop.updateMany({ where: { id: placed.also_stop_id, deletedAt: null }, data: { deletedAt: new Date() } });
        const rest = await tx.tripStop.findMany({ where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { id: true } });
        for (const [i, s] of rest.entries()) await tx.tripStop.update({ where: { id: s.id }, data: { stop_sequence: i + 1 } });
      }
    }
    if (placed?.action === 'new' && !keepStop) {
      // Anything else on that stop since (another send, a photo) keeps it.
      const others = await tx.document.count({
        where: { deletedAt: null, id: { notIn: docs.map((d) => d.id) }, ai_extracted_json: { path: ['stop_id'], equals: stopId } },
      });
      if (!others) {
        await tx.tripStop.update({ where: { id: stopId }, data: { deletedAt: new Date() } });
        const rest = await tx.tripStop.findMany({ where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { id: true } });
        for (const [i, s] of rest.entries()) await tx.tripStop.update({ where: { id: s.id }, data: { stop_sequence: i + 1 } });
        stopRemoved = true;
      }
    } else if (placed?.action === 'attach') {
      // Another send put on this stop after this one: the times are that one's now, so they stay.
      // Giving the earlier ones back here wiped a load that had just been saved — "make the second
      // one ready and the first one is gone" (TRP-0661, 23 Dec). That send takes over what the stop
      // had before, for its own Undo.
      const others = await tx.document.findMany({
        where: { deletedAt: null, entity_type: 'Trip', entity_id: tripId, id: { notIn: docs.map((d) => d.id) }, ai_extracted_json: { path: ['stop_id'], equals: stopId } },
        select: { id: true, updatedAt: true, ai_extracted_json: true },
      });
      const mine = Math.max(...docs.map((d) => d.updatedAt.getTime()));
      const placedAt = (p: LogPlaced | undefined, fallback: number) => (p?.placed_at ? Date.parse(p.placed_at) : fallback);
      const later = others
        .map((d) => ({ id: d.id, meta: metaOf(d), placed: metaOf(d).log_placed as LogPlaced | undefined, touched: d.updatedAt.getTime() }))
        .filter((o) => o.placed?.action === 'attach' && o.placed.stop_id === stopId && placedAt(o.placed, o.touched) > placedAt(placed, mine))
        .sort((a, b) => placedAt(a.placed, a.touched) - placedAt(b.placed, b.touched));
      if (later.length) {
        const heir = (later[0].meta.log_entry ?? later[0].id) as string;
        for (const o of later.filter((x) => (x.meta.log_entry ?? x.id) === heir)) {
          await tx.document.update({
            where: { id: o.id },
            data: { ai_extracted_json: { ...o.meta, log_placed: { ...o.placed, prev_arrival: placed.prev_arrival, prev_departure: placed.prev_departure, ...(placed.prev_type ? { prev_type: placed.prev_type } : {}) } } as Prisma.InputJsonValue },
          });
        }
        await settleStopOrder(tx, tripId);
        return { stop_removed: stopRemoved };
      }
      await tx.tripStop.update({
        where: { id: stopId },
        data: {
          actual_arrival: placed.prev_arrival ? new Date(placed.prev_arrival) : null,
          actual_departure: placed.prev_departure ? new Date(placed.prev_departure) : null,
          // A planned stop whose Load / Offload was changed for this send gets its planned kind back.
          ...(placed.prev_type ? { stop_type: placed.prev_type === 'Pickup' ? StopType.Pickup : StopType.Dropoff } : {}),
        },
      });
    }
    await settleStopOrder(tx, tripId);
    return { stop_removed: stopRemoved };
  });
}
