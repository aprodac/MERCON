/**
 * The way out of a route: where it goes, without the way back. A round trip ends where it
 * started, so its last stop said "Riyadh → Riyadh" (TestFlight 26 Dec, QT-0247: it is
 * Riyadh → Hafar Al Batin). The return is its own leg on newer quotations; older ones have
 * every stop on one leg, so there it is cut where the truck turns back.
 */
export function wayOut<T>(stops: readonly T[], opts: { leg: (s: T) => number; name: (s: T) => string; roundTrip: boolean }): T[] {
  const going = stops.filter((s) => opts.leg(s) === 0);
  const list = going.length >= 2 ? going : [...stops];
  const at = (i: number) => opts.name(list[i]).trim().toLowerCase();
  const n = list.length;
  if (!opts.roundTrip || n < 3 || !at(0) || at(0) !== at(n - 1)) return list;
  // Riyadh, HBT, HBT, Riyadh: the same places backwards, so half of it is the way out.
  const mirrored = list.every((_, i) => at(i) === at(n - 1 - i));
  const out = list.slice(0, mirrored ? Math.ceil(n / 2) : n - 1);
  return out.length >= 2 ? out : list;
}
