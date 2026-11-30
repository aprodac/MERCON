import { TripStatus } from '@prisma/client';
import { dateInZone, type SameDayConflict } from '@mercon/shared-types';
import { prisma } from '../db';

/**
 * A driver with two trips on one day does them one after the other: the trip
 * created first goes first, the later one waits until that one is finished.
 * Create Trip warns before booking the second (POST /trips/same-day-check);
 * the driver app shows the trips in that order and the driver can't start the
 * later one early (mobileTripController).
 */

/** Trips that hold the driver's day — planned or on the road, not finished. */
export const DAY_QUEUE_STATUSES: TripStatus[] = [TripStatus.Scheduled, TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed];

export async function deploymentTimezone(): Promise<string> {
  const settings = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { timezone: true } });
  return settings?.timezone || 'Asia/Riyadh';
}

const DAY = 86_400_000;

type QueueTrip = { id: string; ref_id?: string | null; planned_start: Date | null; createdAt: Date };

/** The day a trip belongs to (deployment time zone), or null with no start. */
export const tripDay = (t: { planned_start: Date | null }, tz: string) =>
  t.planned_start ? dateInZone(t.planned_start.getTime(), tz) : null;

/**
 * Upcoming trips in the order the driver does them: by day, and within a day
 * by when each was created. Trips with no date come last.
 */
export function orderDriverQueue<T extends QueueTrip>(trips: T[], tz: string): T[] {
  const day = new Map(trips.map((t) => [t.id, tripDay(t, tz)]));
  return [...trips].sort((a, b) => {
    const da = day.get(a.id), db = day.get(b.id);
    if (da !== db) return da == null ? 1 : db == null ? -1 : da < db ? -1 : 1;
    const c = a.createdAt.getTime() - b.createdAt.getTime();
    if (c !== 0) return c;
    return (a.planned_start?.getTime() ?? 0) - (b.planned_start?.getTime() ?? 0);
  });
}

/** The open same-day trip, created earlier, that `trip` waits for — from `others`. */
export function tripAheadIn<T extends QueueTrip & { status: TripStatus }>(trip: QueueTrip, others: T[], tz: string): T | null {
  const day = tripDay(trip, tz);
  if (!day) return null;
  const ahead = others
    .filter((o) => o.id !== trip.id && DAY_QUEUE_STATUSES.includes(o.status) && tripDay(o, tz) === day && o.createdAt < trip.createdAt)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return ahead[0] ?? null;
}

/** Same as tripAheadIn, read from the database for one driver. */
export async function findTripAhead(trip: QueueTrip, driverId: string, tz?: string) {
  if (!trip.planned_start) return null;
  const zone = tz ?? (await deploymentTimezone());
  const t = trip.planned_start.getTime();
  const others = await prisma.trip.findMany({
    where: {
      driverId,
      deletedAt: null,
      id: { not: trip.id },
      status: { in: DAY_QUEUE_STATUSES },
      createdAt: { lt: trip.createdAt },
      planned_start: { gte: new Date(t - DAY), lte: new Date(t + DAY) },
    },
    select: { id: true, ref_id: true, status: true, planned_start: true, createdAt: true },
  });
  return tripAheadIn(trip, others, zone);
}

/** Statuses a trip on the road can have. Delayed counts only once the trip was started (isOnTheRoad). */
export const ON_THE_ROAD_STATUSES: TripStatus[] = [TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed];

type StartFields = { status: TripStatus; actual_start?: Date | null; driver_workflow_state?: string | null };

/** The trip was started: it has a start time, or the driver moved it past ASSIGNED. */
export const tripHasStarted = (t: { actual_start?: Date | null; driver_workflow_state?: string | null }) =>
  !!t.actual_start || (!!t.driver_workflow_state && t.driver_workflow_state !== 'ASSIGNED');

/**
 * The trip is on the road: Loading / In transit, or Delayed after it was started.
 * The delay monitor also marks a trip Delayed when it is late to *start*; that
 * trip is still waiting, not on the road. Counting it as on the road made two
 * late, unstarted trips of one driver block each other ("Finish TRP-0308
 * first" on TRP-0340, Lazin 14 Nov #9570) and put the wrong one on Home.
 */
export const isOnTheRoad = (t: StartFields) =>
  t.status === TripStatus.Loading || t.status === TripStatus.InTransit || (t.status === TripStatus.Delayed && tripHasStarted(t));

/** The trip has not started yet: Draft / Scheduled with no driver step, or Delayed (late to start) and never started. */
export const isWaitingToStart = (t: StartFields) =>
  ((t.status === TripStatus.Draft || t.status === TripStatus.Scheduled) && !t.driver_workflow_state) ||
  (t.status === TripStatus.Delayed && !tripHasStarted(t));

/** The driver's other trip that is on the road (any day), from `others`. Oldest start first. */
export function tripOnTheRoadIn<T extends StartFields & { id: string; createdAt: Date }>(tripId: string, others: T[]): T | null {
  const open = others
    .filter((o) => o.id !== tripId && isOnTheRoad(o))
    .sort((a, b) => (a.actual_start ?? a.createdAt).getTime() - (b.actual_start ?? b.createdAt).getTime());
  return open[0] ?? null;
}

/**
 * Another trip of this driver still on the road, whatever day it was planned
 * for. findTripAhead only covers the same day: TRP-0054 (22 Oct) was started
 * while TRP-0053 (21 Oct) was still open, and the driver's screenshots and
 * Finish went to the wrong trip. Driver-side starts only; the office can still
 * start or step a trip forward from the dashboard/operator app.
 */
export async function findTripOnTheRoad(tripId: string, driverId: string) {
  const others = await prisma.trip.findMany({
    where: { driverId, deletedAt: null, id: { not: tripId }, status: { in: ON_THE_ROAD_STATUSES } },
    select: { id: true, ref_id: true, status: true, actual_start: true, driver_workflow_state: true, createdAt: true },
  });
  return tripOnTheRoadIn(tripId, others);
}

/** 409 body for a driver-side start refused because another trip is on the road. */
export const tripWaitingError = (blocking: { ref_id?: string | null }) => ({
  code: 'TRIP_WAITING',
  message: `Finish ${blocking.ref_id ?? 'your trip on the road'} first — this trip starts after it.`,
});

/**
 * A driver's Finish on a trip-log trip must name the trip the driver is on:
 * the body's trip id (when sent) must be the one in the URL, and the trip must
 * actually have been started as a trip log. Returns the reason to refuse, or null.
 */
export function tripLogFinishProblem(
  trip: { id: string; driver_workflow_state: string | null },
  bodyTripId: unknown,
): string | null {
  if (typeof bodyTripId === 'string' && bodyTripId && bodyTripId !== trip.id) return 'trip id mismatch';
  if (trip.driver_workflow_state !== 'TRIP_LOG') return 'trip not started';
  return null;
}

/**
 * A driver's Finish on a trip log that was started (workflow TRIP_LOG) is a real
 * end of the trip, whatever status the trip has drifted to since. The status
 * machine only lets In transit / Delayed go to Completed, but a started trip log
 * can sit at Loading or Scheduled: the delay monitor puts a late trip "back on
 * time" at the stage its stops show (Loading when the first stop was reached and
 * not left), and the office can move the status by hand. Finish was then refused
 * with "That status change is not allowed" and the office had to close the trip
 * (driver Umair, 12 h duty, 9–11 Nov). A trip never started stays refused.
 */
export function tripLogFinishAllowed(trip: { status: string; driver_workflow_state: string | null }): boolean {
  return trip.driver_workflow_state === 'TRIP_LOG' && ['Draft', 'Scheduled', 'Loading', 'InTransit', 'Delayed'].includes(trip.status);
}

export interface SameDayCheckItem {
  driverIds: string[];
  plannedStart: string;
}

/** For each new trip: its drivers' open trips already on that day. */
export async function findSameDayTrips(items: SameDayCheckItem[], tz?: string): Promise<SameDayConflict[]> {
  const valid = items
    .map((it, index) => ({ index, driverIds: [...new Set(it.driverIds.filter(Boolean))], ms: Date.parse(it.plannedStart) }))
    .filter((it) => it.driverIds.length > 0 && Number.isFinite(it.ms));
  if (!valid.length) return [];
  const zone = tz ?? (await deploymentTimezone());
  const driverIds = [...new Set(valid.flatMap((it) => it.driverIds))];
  const times = valid.map((it) => it.ms);
  const existing = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      status: { in: DAY_QUEUE_STATUSES },
      planned_start: { gte: new Date(Math.min(...times) - DAY), lte: new Date(Math.max(...times) + DAY) },
      OR: [{ driverId: { in: driverIds } }, { co_driver_id: { in: driverIds } }],
    },
    select: {
      id: true, ref_id: true, status: true, planned_start: true, driverId: true, co_driver_id: true,
      driver: { select: { id: true, first_name: true, last_name: true } },
      coDriver: { select: { id: true, first_name: true, last_name: true } },
      stops: {
        where: { deletedAt: null },
        orderBy: { stop_sequence: 'asc' },
        select: { location_name: true, location: { select: { name: true } } },
      },
    },
    orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }],
  });
  const names = await prisma.driver.findMany({ where: { id: { in: driverIds } }, select: { id: true, first_name: true, last_name: true } });
  const nameOf = (id: string) => {
    const d = names.find((n) => n.id === id);
    return [d?.first_name, d?.last_name].filter(Boolean).join(' ') || 'The driver';
  };
  const stopName = (s: { location_name: string | null; location: { name: string } | null } | undefined) => s?.location?.name || s?.location_name || null;

  const out: SameDayConflict[] = [];
  for (const it of valid) {
    const date = dateInZone(it.ms, zone);
    for (const driverId of it.driverIds) {
      const trips = existing.filter((t) => (t.driverId === driverId || t.co_driver_id === driverId) && tripDay(t, zone) === date);
      if (!trips.length) continue;
      out.push({
        index: it.index,
        driverId,
        driverName: nameOf(driverId),
        date,
        trips: trips.map((t) => {
          const from = stopName(t.stops[0]);
          const to = stopName(t.stops[t.stops.length - 1]);
          return {
            id: t.id,
            ref_id: t.ref_id,
            status: t.status,
            planned_start: t.planned_start?.toISOString() ?? null,
            route: from && to ? `${from} → ${to}` : from || to,
          };
        }),
      });
    }
  }
  return out;
}
