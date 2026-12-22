import { customerPlaceName } from './updateHeadline';

/**
 * Where the truck is standing now, if it has reached a stop and not moved on.
 * Owner, 22 Dec (SHIPA TRP-0614): the truck reached Jeddah at 09:36, but the
 * status picture still read "Arrives Jeddah 10:00 · in 1 min · 0.1 km" — its next
 * stop was the return loading at the same place. A customer should read
 * "Arrived at Jeddah 09:36" instead.
 *
 *  - The last stop with an arrival has no departure → the truck is there.
 *  - Or it left that stop, but the next stop is the same place and the truck is
 *    within 1 km of it (offload → loading at one site).
 */
export interface ArrivalStop {
  name: string | null;
  actual_arrival?: string | Date | null;
  actual_departure?: string | Date | null;
}

export const SAME_SPOT_KM = 1;

export function truckStandingAt<S extends ArrivalStop>(
  stops: S[],
  /** km from the truck to the next stop not reached yet, when known. */
  kmToNext?: number | null,
): { index: number; stop: S; at: string } | null {
  let i = -1;
  stops.forEach((s, k) => { if (s.actual_arrival) i = k; });
  if (i < 0) return null;
  const s = stops[i];
  const at = new Date(s.actual_arrival as string | Date).toISOString();
  const next = stops[i + 1];
  // Arrived at the last stop: the trip is finishing, not "standing".
  if (!next) return null;
  if (!s.actual_departure) return { index: i, stop: s, at };
  const place = (x: ArrivalStop) => customerPlaceName(x.name ?? '').toLowerCase();
  if (kmToNext != null && kmToNext <= SAME_SPOT_KM && place(s) && place(s) === place(next)) return { index: i, stop: s, at };
  return null;
}
