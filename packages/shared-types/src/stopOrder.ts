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

/** Left before Arrived, to the minute (times are set without seconds). */
export function leftBeforeArrived(arrival: When, departure: When): boolean {
  const a = msOf(arrival);
  const d = msOf(departure);
  return a != null && d != null && Math.floor(d / MIN) < Math.floor(a / MIN);
}

/**
 * The times to save when the office checks a stop: a Left before Arrived is never saved.
 *  - `bad`: a time the operator gave makes Left earlier than Arrived — refuse it.
 *  - Only Arrived was given (an offload's check has no Left field) and the stop still has an earlier,
 *    automatic Left: that Left can't be right, so it moves to Arrived — as the Check times sheet does
 *    (owner 22 Dec: "Arrived 04:57, Left 04:56 .. don't let them save that way").
 */
export function checkedStopTimes(
  saved: { actual_arrival: When; actual_departure: When },
  given: { arrival: Date | null; departure: Date | null },
): { bad: boolean; arrival: Date | null; departure: Date | null } {
  const { arrival, departure } = given;
  if (leftBeforeArrived(arrival ?? saved.actual_arrival, departure)) return { bad: true, arrival, departure };
  if (arrival && !departure && leftBeforeArrived(arrival, saved.actual_departure)) return { bad: false, arrival, departure: arrival };
  return { bad: false, arrival, departure };
}

export interface ClashStop {
  id: string;
  stop_type?: string | null;
  location_name?: string | null;
  locationId?: string | null;
  actual_arrival: When;
  actual_departure: When;
}

/** Offload then loading at one place is one visit; clocks a little apart there are not a wrong order. */
const SAME_VISIT_MS = 3 * HOUR;

const samePlace = (a: ClashStop, b: ClashStop) =>
  (!!a.locationId && a.locationId === b.locationId)
  || (!!a.location_name?.trim() && a.location_name.trim().toLowerCase() === b.location_name?.trim().toLowerCase());

/**
 * A stop reached before the truck left the one before it: such times are never saved (TestFlight
 * 27 Dec, TRP-0707: Hafar Al Batin left 08:50, Riyadh arrived 08:25 — "It shouldn't be saved").
 * `stops` in trip order, with the new times on them; only pairs with a stop in `changedIds` count,
 * so an old mistake elsewhere on the trip never blocks a save.
 *  - An offload's Left isn't shown to the office, so only its Arrived counts.
 *  - A duty's numbered loads / offloads are put in time order instead (dutyStopOrder).
 */
export function stopOrderClash<S extends ClashStop>(stops: readonly S[], changedIds: readonly string[]): { earlier: S; later: S; before: When; left: boolean } | null {
  const reached = stops.filter((s) => msOf(s.actual_arrival) != null || msOf(s.actual_departure) != null);
  for (let i = 1; i < reached.length; i++) {
    const earlier = reached[i - 1];
    const later = reached[i];
    if (!changedIds.includes(earlier.id) && !changedIds.includes(later.id)) continue;
    if (dutyStopName(earlier.location_name ?? null) || dutyStopName(later.location_name ?? null)) continue;
    const arrived = msOf(later.actual_arrival);
    if (arrived == null) continue;
    const same = samePlace(earlier, later);
    const left = earlier.stop_type !== 'Dropoff' && !same && msOf(earlier.actual_departure) != null;
    const before = left ? earlier.actual_departure : earlier.actual_arrival;
    const b = msOf(before);
    if (b == null || Math.floor(arrived / MIN) >= Math.floor(b / MIN)) continue;
    if (same && b - arrived <= SAME_VISIT_MS) continue;
    return { earlier, later, before, left };
  }
  return null;
}

/** The refusal in plain words; `time` writes an instant ("08:25" or "27 Dec 08:25"). */
export function stopOrderText(c: { earlier: ClashStop; later: ClashStop; before: When; left: boolean }, time: (iso: string) => string): string {
  const at = (w: When) => time(new Date(msOf(w)!).toISOString());
  return `${c.later.location_name || 'The next stop'}: arrived ${at(c.later.actual_arrival)} is before the truck ${c.left ? 'left' : 'reached'} ${c.earlier.location_name || 'the stop before'} (${at(c.before)}). Correct one of the two.`;
}
