import { TripStatus } from '@prisma/client';
import { dateInZone } from '@mercon/shared-types';
import { tripDay, tripHasStarted } from './sameDayTrips';

/**
 * A trip is "not recorded" when its day (deployment time zone) has passed and
 * the driver never started it in the app. Usually the driver did the trip on
 * the road and simply never opened the app; sometimes it never happened.
 *
 * Such a trip is no longer offered to the driver (the driver app shows today's
 * trip, not one from days ago). The office settles it from the operator app /
 * dashboard: mark it completed, or open it to cancel / reassign.
 */

/** Statuses a never-started trip can still have. */
export const NOT_RECORDED_STATUSES: TripStatus[] = [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Delayed];

type Candidate = {
  status: TripStatus;
  planned_start: Date | null;
  actual_start?: Date | null;
  driver_workflow_state?: string | null;
};

/** The trip's day is before today and it was never started. */
export function isNotRecorded(t: Candidate, tz: string, now: Date = new Date()): boolean {
  if (!NOT_RECORDED_STATUSES.includes(t.status)) return false;
  if (tripHasStarted(t)) return false;
  const day = tripDay(t, tz);
  return !!day && day < dateInZone(now.getTime(), tz);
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
