import { TripStatus } from '@prisma/client';
import { orderDriverQueue, tripDay, tripHasStarted } from './sameDayTrips';

/**
 * A trip is "not recorded" when a full day has passed since it was due to end
 * (its planned end, else its planned start) and the driver never started it in
 * the app.
 *
 * Not "its calendar day has passed" (owner, 21 Dec: TRP-0597 at 23:30 and
 * TRP-0601 at 23:55 became "not recorded" at midnight, half an hour later,
 * while the drivers were on them; their apps jumped to the next trips and the
 * screenshots landed on TRP-0598 / TRP-0602). Usually the driver did the trip on
 * the road and simply never opened the app; sometimes it never happened.
 *
 * Such a trip is no longer offered to the driver (the driver app shows today's
 * trip, not one from days ago). The office settles it from the operator app /
 * dashboard: mark it completed, or open it to cancel / reassign.
 */

/** Statuses a never-started trip can still have. */
export const NOT_RECORDED_STATUSES: TripStatus[] = [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Delayed];

/** How long after its planned end a never-started trip stays the driver's. */
export const NOT_RECORDED_AFTER_H = 24;

type Candidate = {
  status: TripStatus;
  planned_start: Date | null;
  planned_end?: Date | null;
  actual_start?: Date | null;
  driver_workflow_state?: string | null;
};

/** A day has passed since the trip was due to end, and it was never started. */
export function isNotRecorded(t: Candidate, _tz?: string, now: Date = new Date()): boolean {
  if (!NOT_RECORDED_STATUSES.includes(t.status)) return false;
  if (tripHasStarted(t)) return false;
  const due = [t.planned_start, t.planned_end].filter((d): d is Date => !!d).map((d) => d.getTime());
  if (!due.length) return false;
  return now.getTime() - Math.max(...due) > NOT_RECORDED_AFTER_H * 3_600_000;
}

/** How long after its planned end a trip the truck is seen to be on stays the driver's. */
export const DRIVER_KEEPS_H = 72;

type StopTimes = { actual_arrival: Date | null; actual_departure: Date | null };

/**
 * Is a trip still offered to the driver? A not-recorded one is not, unless a stop
 * already has a time (the truck's GPS, or the office): the truck is on that trip even
 * though the driver never tapped Start. TRP-0728 (Hail to Qurayyat, 27 Dec): GPS stamped
 * Hail, the driver opened the app 26 h after the planned end and saw "No active trip",
 * so he could not finish it. The office's own Not recorded list is unchanged.
 */
export function isOfferedToDriver(t: Candidate & { stops: StopTimes[] }, now: Date = new Date()): boolean {
  if (!isNotRecorded(t, undefined, now)) return true;
  if (!t.stops.some((s) => s.actual_arrival || s.actual_departure)) return false;
  const due = Math.max(...[t.planned_start, t.planned_end].filter((d): d is Date => !!d).map((d) => d.getTime()));
  return now.getTime() - due <= DRIVER_KEEPS_H * 3_600_000;
}

/**
 * The driver's queue, with a trip left over from an earlier day after today's trips
 * (Home must show today's trip, not an old one) but before the coming days'.
 */
export function orderDriverOffers<T extends Candidate & { id: string; createdAt: Date }>(trips: T[], tz: string, now: Date = new Date()): T[] {
  const today = tripDay({ planned_start: now }, tz)!;
  const rank = (t: T) => {
    if (isNotRecorded(t, tz, now)) return 1;
    const day = tripDay(t, tz);
    return day != null && day <= today ? 0 : 2;
  };
  return orderDriverQueue(trips, tz).map((t, i) => ({ t, i, r: rank(t) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.t);
}

/**
 * When an office-recorded trip started and ended: its planned times, kept in
 * the past and in order (a planned end still ahead becomes "now").
 */
export function recordedTimes(
  t: { planned_start: Date | null; planned_end: Date | null; stops?: { planned_arrival: Date | null }[] },
  now: Date = new Date(),
): { start: Date; end: Date } | null {
  if (!t.planned_start) return null;
  const start = t.planned_start;
  const lastPlanned = (t.stops ?? [])
    .map((s) => s.planned_arrival)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  let end = t.planned_end ?? lastPlanned ?? start;
  if (end.getTime() > now.getTime()) end = now;
  if (end.getTime() < start.getTime()) end = start;
  return { start, end };
}
