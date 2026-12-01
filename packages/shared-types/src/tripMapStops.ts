/**
 * Which of a trip's stops go on a map, and which are left off it (owner, 1 Dec — operator app
 * maps: "a pin in Yemen", "Riyadh region" far from a duty's real stops, straight lines across
 * the country). A pin that is plainly wrong pulls the whole map out of shape, so it is not drawn
 * and the screen says how many stops have no usable pin instead.
 *
 * - No coordinates, or 0,0: off the map.
 * - A 10 / 12 h duty works in one city: a stop more than DUTY_RADIUS_KM from the middle of the
 *   duty's exact pins is off the map (it was a city or region centre, not where the truck went).
 * - Any trip: a pin that is only a guess (not EXACT) and is more than GUESS_FAR_KM from every
 *   exact pin is off the map. Exact pins always stay, however far — they are someone's real pin.
 */

export interface MapStopPoint {
  lat: number | null | undefined;
  lng: number | null | undefined;
  /** EXACT, or a guess (APPROXIMATE / UNKNOWN / null). */
  precision?: string | null;
}

export const DUTY_RADIUS_KM = 60;
export const GUESS_FAR_KM = 100;

const valid = (p: MapStopPoint): p is { lat: number; lng: number; precision?: string | null } =>
  typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function placeMapStops<S>(stops: S[], point: (s: S) => MapStopPoint, opts: { duty: boolean }): { placed: S[]; offMap: S[] } {
  const items = stops.map((s) => ({ s, p: point(s) }));
  const located = items.filter((x) => valid(x.p)) as Array<{ s: S; p: { lat: number; lng: number; precision?: string | null } }>;
  const exact = located.filter((x) => x.p.precision === 'EXACT');
  const anchor = exact.length ? exact : located;
  const centre = anchor.length ? { lat: median(anchor.map((x) => x.p.lat)), lng: median(anchor.map((x) => x.p.lng)) } : null;

  const keep = new Set<S>();
  for (const x of located) {
    const isExact = x.p.precision === 'EXACT';
    if (opts.duty && centre && km(x.p, centre) > DUTY_RADIUS_KM) continue;
    if (!isExact && exact.length && exact.every((e) => km(x.p, e.p) > GUESS_FAR_KM)) continue;
    keep.add(x.s);
  }
  return { placed: stops.filter((s) => keep.has(s)), offMap: stops.filter((s) => !keep.has(s)) };
}
