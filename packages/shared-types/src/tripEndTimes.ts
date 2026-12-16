/**
 * A trip's end time and the stop times recorded after it.
 *
 * TRP-0509 (JDL, 16 Dec): the trip really ended at offload 3 on 15 Dec 17:14,
 * but the driver tapped the last stop and Finish the next afternoon. Changing
 * the end time to 17:14 left the last stop "arrived 16 Dec 13:53", so the trip
 * still read 20.7 h on the road and the office had no way to take that time
 * back. Now the end time pulls the stops recorded after it back with it:
 * moved to the end time, or cleared when the stop wasn't really reached.
 *
 * One function, used by the API (what is saved) and the Operator app (the
 * preview the office sees before saving), so the two never disagree.
 */

/** What to do with a stop time recorded after the trip's end. */
export type StopsAfterEnd = 'move' | 'clear';
export const STOPS_AFTER_END: readonly StopsAfterEnd[] = ['move', 'clear'];

export interface EndTimeStop {
  id: string;
  stop_sequence?: number | null;
  actual_arrival?: string | Date | null;
  actual_departure?: string | Date | null;
}

/** One time of a stop: what it was and what it becomes (null: cleared). */
export interface EndTimeChange {
  from: string;
  to: string | null;
}

export interface EndTimeStopChange {
  stopId: string;
  arrival: EndTimeChange | null;
  departure: EndTimeChange | null;
}

const msOf = (v: string | Date | null | undefined): number => {
  if (!v) return NaN;
  return v instanceof Date ? v.getTime() : Date.parse(v);
};
const isoOf = (v: string | Date): string => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

/**
 * The stops with a time after `endedAt`, and what each time becomes.
 *
 * - move: every time after the end becomes the end ("arrived 16 Dec 13:53"
 *   becomes "15 Dec 17:14").
 * - clear: a stop reached after the end was not reached on this trip — both its
 *   times go. A stop reached before the end but left after it only has its
 *   "left" moved back to the end: the arrival is real.
 *
 * In stop order. Empty when nothing was recorded after the end.
 */
export function stopsPastEnd(
  stops: readonly EndTimeStop[],
  endedAt: string | Date,
  mode: StopsAfterEnd,
): EndTimeStopChange[] {
  const end = msOf(endedAt);
  if (!Number.isFinite(end)) return [];
  const endIso = new Date(end).toISOString();
  const out: EndTimeStopChange[] = [];
  const ordered = [...stops].sort((a, b) => (a.stop_sequence ?? 0) - (b.stop_sequence ?? 0));
  for (const s of ordered) {
    const arr = msOf(s.actual_arrival);
    const dep = msOf(s.actual_departure);
    const arrAfter = Number.isFinite(arr) && arr > end;
    const depAfter = Number.isFinite(dep) && dep > end;
    if (!arrAfter && !depAfter) continue;
    if (mode === 'clear' && arrAfter) {
      out.push({
        stopId: s.id,
        arrival: { from: isoOf(s.actual_arrival as string | Date), to: null },
        departure: Number.isFinite(dep) ? { from: isoOf(s.actual_departure as string | Date), to: null } : null,
      });
      continue;
    }
    out.push({
      stopId: s.id,
      arrival: arrAfter ? { from: isoOf(s.actual_arrival as string | Date), to: endIso } : null,
      departure: depAfter ? { from: isoOf(s.actual_departure as string | Date), to: endIso } : null,
    });
  }
  return out;
}

/**
 * A long silence before the driver's last time: the driver stopped sending
 * after `before`, then tapped `last` much later (forgot to close the trip).
 * `times` are the driver's stop taps and screenshot times, in any order.
 * Null when the last time follows the one before it within `minGapMs`.
 */
export function silenceBeforeLast<T extends { at: string }>(
  times: readonly T[],
  minGapMs: number,
): { before: T; last: T; gapMs: number } | null {
  const sorted = times.filter((t) => Number.isFinite(Date.parse(t.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (sorted.length < 2) return null;
  const last = sorted[sorted.length - 1];
  // Everything within a few minutes of the last tap belongs to it (arrived + screenshot + finish).
  const BURST = 15 * 60_000;
  let i = sorted.length - 2;
  while (i >= 0 && Date.parse(last.at) - Date.parse(sorted[i].at) < BURST) i--;
  if (i < 0) return null;
  const before = sorted[i];
  const gapMs = Date.parse(sorted[i + 1].at) - Date.parse(before.at);
  return gapMs >= minGapMs ? { before, last, gapMs } : null;
}

/**
 * The driver's first tap after a long silence: no update for `minGapMs`, and
 * the next stop (if it has a planned time) is well overdue — so the trip has
 * most likely ended at the last update and the driver forgot to close it.
 * A long drive that is on its planned time is not a silence.
 */
export function driverSilence(
  lastActivityAt: string | null | undefined,
  nextPlannedAt: string | null | undefined,
  now: number,
  minGapMs = 4 * 3600_000,
  overdueMs = 2 * 3600_000,
): { since: string; gapMs: number } | null {
  const last = msOf(lastActivityAt ?? null);
  if (!Number.isFinite(last)) return null;
  const gapMs = now - last;
  if (gapMs < minGapMs) return null;
  const planned = msOf(nextPlannedAt ?? null);
  if (Number.isFinite(planned) && now < planned + overdueMs) return null;
  return { since: new Date(last).toISOString(), gapMs };
}
