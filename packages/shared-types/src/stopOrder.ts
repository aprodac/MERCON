/**
 * The day and the order of a checked stop.
 *
 * A trip's stops are kept in a saved order (stop_sequence) that everything reads: both apps, the
 * customer's link, the reports. A duty's stops are made from screenshots, so their order is simply
 * the order they happened in. Two things kept breaking it (Lazin 14, 16, 21 Nov; TestFlight 22 Dec,
 * TRP-0586 "Order": offload 3 above load 3):
 *
 *  1. The day. A load sent at 01:08 opens on 01:08 of that day; turning the wheel to 22:36 kept the
 *     day, so it was saved 21 hours after its own screenshot, in the future, and sorted after the
 *     offload that followed it. → arriveOnClock, futureDays.
 *  2. The order was set once, when the stop was made, and never again when a time was corrected.
 *     → dutyStopOrder, run by the server after every change.
 */
import { isoToWall } from './evidenceTimes';
import { zonedWallTimeToUtcIso } from './tripCreation';
import { dutyStopName } from './dutyStopNames';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Clocks differ a little between phones and the server. */
export const FUTURE_SKEW_MS = 10 * MIN;

type When = string | Date | null | undefined;
const msOf = (w: When): number | null => {
  if (!w) return null;
  const ms = w instanceof Date ? w.getTime() : Date.parse(w);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Arrived, from a clock typed or turned on the wheel. `anchor` is the time shown before the wheel
 * was touched (never the wheel's last value, or the day would stick while it spins). The truck
 * arrived before the driver sent the screenshot, so:
 *  - a clock close to the anchor crosses midnight with it (23:50 → 00:05 is the next day);
 *  - else it stays on the anchor's day;
 *  - unless that is well after the send: then it was the day before (sent 01:08, arrived 22:36).
 * `dayChosen`: the operator picked the day themselves; it is kept as is.
 */
export function arriveOnClock(anchor: string, clock: string, sent: string, tz: string, dayChosen = false): string {
  const day = isoToWall(anchor, tz).date;
  const on = (shift: number) => zonedWallTimeToUtcIso(new Date(Date.parse(`${day}T00:00:00Z`) + shift * DAY).toISOString().slice(0, 10), clock, tz);
  const same = on(0);
  if (dayChosen) return same;
  const sentMs = Date.parse(sent);
  const near = [same, on(-1), on(1)].find((c) => Math.abs(Date.parse(c) - Date.parse(anchor)) <= 3 * HOUR && Date.parse(c) <= sentMs + FUTURE_SKEW_MS);
  if (near) return near;
  return Date.parse(same) <= sentMs + 3 * HOUR ? same : on(-1);
}

/** A time that has not happened yet: a stop can't have been reached then. */
export const isFuture = (when: When, now: number = Date.now()): boolean => (msOf(when) ?? -Infinity) > now + FUTURE_SKEW_MS;

/** How many whole days a time must go back to have happened by `now` (0 when it already has). */
export function futureDays(when: When, now: number = Date.now()): number {
  const ms = msOf(when);
  return ms == null || ms <= now + FUTURE_SKEW_MS ? 0 : Math.ceil((ms - now - FUTURE_SKEW_MS) / DAY);
}

export interface OrderedStop {
  id: string;
  location_name: string | null;
  actual_arrival: When;
  actual_departure?: When;
}

/**
 * The order a trip's stops should be in: a duty's numbered loads / offloads by the time they
 * happened. Every other stop keeps its place — a planned route is the plan's order, not the clock's.
 */
export function dutyStopOrder(stops: readonly OrderedStop[]): string[] {
  const at = (s: OrderedStop) => msOf(s.actual_arrival) ?? msOf(s.actual_departure);
  const moves = (s: OrderedStop) => !!dutyStopName(s.location_name) && at(s) != null;
  const sorted = stops.filter(moves).sort((a, b) => at(a)! - at(b)!);
  let i = 0;
  return stops.map((s) => (moves(s) ? sorted[i++].id : s.id));
}
