/**
 * The Transit times page (web and operator app): every quotation route once, with the TT given to it,
 * what finished trips really took, and how the two compare. Pure functions, shared so both screens
 * list the same routes and call the same ones late.
 */

export type TransitLeg = 'out' | 'return';
export type TransitBand = 'green' | 'amber' | 'red';

/** Same grouping key as the API: lower-cased, single-spaced place name. */
export const transitPlaceKey = (name: string | null | undefined) => (name ?? '').trim().toLowerCase().replace(/[\s|]+/g, ' ');

/** A time saved for every truck size of a route (owner: "every vehicle type has the same TT"). */
export const TRANSIT_ANY_SIZE = 'ANY';
/** The same route and leg as a key, for every truck size. */
export const transitAnySizeKey = (key: string) => key.split('|').slice(0, 3).concat(TRANSIT_ANY_SIZE).join('|');

export interface SavedTransitTime { origin_key: string; destination_key: string; leg: string; truck_class: string; planned_minutes: number }

/** The TT saved for a leg and truck size (its own, else the all-sizes one), or null — what Create trip plans with. */
export function savedTransitMinutes(
  saved: SavedTransitTime[], leg: TransitLeg, from: string | null | undefined, to: string | null | undefined, size: string | null | undefined,
): number | null {
  const a = transitPlaceKey(from);
  const b = transitPlaceKey(to);
  if (!a || !b || !size) return null;
  const on = saved.filter((r) => r.leg === leg && r.origin_key === a && r.destination_key === b);
  return (on.find((r) => r.truck_class === size) ?? on.find((r) => r.truck_class === TRANSIT_ANY_SIZE))?.planned_minutes ?? null;
}

/** Green within 15 min of the TT, amber up to an hour over, red beyond — the API's bands. */
export function transitBand(actual: number | null, planned: number | null): TransitBand | null {
  if (actual == null || planned == null) return null;
  const over = actual - planned;
  return over <= 15 ? 'green' : over <= 60 ? 'amber' : 'red';
}

/** One leg of one quotation, as `GET /customers/transit-overview` sends it. */
export interface QuotationTransitLeg {
  key: string;
  leg: TransitLeg;
  from: string;
  to: string;
  via: number;
  estimatedMin: number | null;
  estimateSource: 'road' | 'approx' | 'duty' | null;
  savedMin: number | null;
  actualAvgMin: number | null;
  trips: number;
  points?: [number, number][];
}

/** One route: every quotation leg with the same places (any truck size) shown once. */
export interface QuotationRoute {
  id: string;
  /** All-sizes key — what Set TT / Use actual / Reset save against. */
  key: string;
  leg: TransitLeg;
  from: string;
  to: string;
  via: number;
  /** Given TT: the saved time, else what Create trip works out. */
  givenMin: number | null;
  saved: boolean;
  source: 'road' | 'approx' | 'duty' | null;
  /** What Create trip works out with no TT set. */
  estimatedMin: number | null;
  actualAvgMin: number | null;
  trips: number;
  /** "#2", "#5 Khamis daily" — the quotations it comes from. */
  quotes: string[];
  /** The truck sizes it is quoted in; `key` opens that size's trips. */
  sizes: { size: string; key: string; trips: number; savedMin: number | null }[];
  /** The located stops of the route, [lng, lat] — the map preview; empty when not located. */
  points: [number, number][];
}

/** Groups the quotations' legs by route (places + leg; a duty line apart), across truck sizes. */
export function quotationRoutes(quotes: { number: number | null; name: string; legs: QuotationTransitLeg[] }[]): QuotationRoute[] {
  const by = new Map<string, QuotationRoute & { sum: number }>();
  // The same leg key in two quotations is the same finished trips — counted once.
  const counted = new Set<string>();
  for (const q of quotes) {
    const label = q.number != null ? `#${q.number}` : q.name;
    for (const l of q.legs) {
      const duty = l.estimateSource === 'duty';
      const id = `${l.leg}|${transitPlaceKey(l.from)}|${transitPlaceKey(l.to)}${duty ? '|duty' : ''}`;
      const g = by.get(id) ?? { id, key: transitAnySizeKey(l.key), leg: l.leg, from: l.from, to: l.to, via: l.via, givenMin: null, saved: false, source: l.estimateSource, estimatedMin: null, actualAvgMin: null, trips: 0, quotes: [], sizes: [], points: [], sum: 0 };
      if (l.savedMin != null && !g.saved) { g.givenMin = l.savedMin; g.saved = true; }
      if (g.estimatedMin == null && l.estimatedMin != null) {
        g.estimatedMin = l.estimatedMin;
        if (!g.saved) { g.givenMin = l.estimatedMin; g.source = l.estimateSource; }
      }
      if (l.actualAvgMin != null && l.trips && !counted.has(l.key)) {
        counted.add(l.key);
        g.sum += l.actualAvgMin * l.trips;
        g.trips += l.trips;
      }
      const size = l.key.split('|')[3] ?? '';
      if (size && !g.sizes.some((x) => x.size === size)) g.sizes.push({ size, key: l.key, trips: l.trips, savedMin: l.savedMin });
      if (g.points.length < 2 && (l.points?.length ?? 0) >= 2) g.points = l.points!;
      if (!g.quotes.includes(label)) g.quotes.push(label);
      by.set(id, g);
    }
  }
  return [...by.values()].map(({ sum, ...g }) => ({ ...g, actualAvgMin: g.trips ? Math.round(sum / g.trips) : null }));
}

/** A route of the Transit times page: a quotation route with its customer. */
export interface OverviewRoute extends QuotationRoute { customerId: string; customerName: string; uid: string }

/** Every customer's routes, each once. */
export function overviewRoutes(customers: { customerId: string; name: string; quotations: { number: number | null; name: string; legs: QuotationTransitLeg[] }[] }[]): OverviewRoute[] {
  return customers.flatMap((c) => quotationRoutes(c.quotations).map((r) => ({ ...r, customerId: c.customerId, customerName: c.name, uid: `${c.customerId}~${r.id}` })));
}

const endsKey = (r: OverviewRoute) => r.id.split('|').slice(1, 3);

/** The other direction of a round trip, among the same customer's routes. */
export function wayBackOf(r: OverviewRoute, all: OverviewRoute[]): OverviewRoute | null {
  const [a, b] = endsKey(r);
  return all.find((x) => {
    const [c, d] = endsKey(x);
    return x.customerId === r.customerId && x.leg !== r.leg && x.source !== 'duty' && r.source !== 'duty' && c === b && d === a;
  }) ?? null;
}

/** A complete trip: the way out with its way back (none on a one-way route). */
export interface CompleteTrip {
  uid: string;
  legs: OverviewRoute[];
  round: boolean;
  /** The TTs of all its legs together; null until every leg has one set. */
  givenMin: number | null;
  /** What the legs took on average, together; null until every leg has been driven. */
  actualMin: number | null;
}

/** Routes as complete trips, not single legs (TestFlight 22 Dec: "Show complete trip not leg sets"). */
export function completeTrips(routes: OverviewRoute[]): CompleteTrip[] {
  const used = new Set<string>();
  const outs = routes.filter((r) => r.leg === 'out');
  // A way back with no way out of its own still shows, by itself, after the trips.
  return [...outs, ...routes.filter((r) => r.leg === 'return')].flatMap((r) => {
    if (used.has(r.uid)) return [];
    const back = r.leg === 'out' ? wayBackOf(r, routes) : null;
    const legs = back ? [r, back] : [r];
    legs.forEach((l) => used.add(l.uid));
    const total = (pick: (l: OverviewRoute) => number | null) => legs.reduce<number | null>((sum, l) => { const v = pick(l); return sum == null || v == null ? null : sum + v; }, 0);
    return [{ uid: r.uid, legs, round: !!back, givenMin: total((l) => (l.saved ? l.givenMin : null)), actualMin: total((l) => (l.trips ? l.actualAvgMin : null)) }];
  });
}

/** How the trips compare with the TT someone set; with none set there is nothing to be late against. */
export const givenBand = (r: Pick<QuotationRoute, 'actualAvgMin' | 'givenMin' | 'trips' | 'saved'>): TransitBand | null =>
  (r.saved && r.trips ? transitBand(r.actualAvgMin, r.givenMin) : null);

/** Trips on this route run over the TT set for it by more than the 15 min margin. */
export const runsLate = (r: Parameters<typeof givenBand>[0]) => { const b = givenBand(r); return b === 'amber' || b === 'red'; };

/**
 * The actual average to the nearest 5 min, offered as the TT from 3 trips up when none is set or it is
 * more than 15 min off; never on a duty line, whose length is the duty. */
export function actualToOffer(r: Pick<QuotationRoute, 'actualAvgMin' | 'trips' | 'givenMin' | 'saved' | 'source'>): number | null {
  if (r.actualAvgMin == null || r.trips < 3 || r.source === 'duty') return null;
  const min = Math.round(r.actualAvgMin / 5) * 5;
  return r.saved && r.givenMin != null && Math.abs(min - r.givenMin) <= 15 ? null : min;
}

/** A route matches when its places, quotations or customer contain every typed word. */
export function transitRouteMatches(r: Pick<OverviewRoute, 'from' | 'to' | 'quotes'> & { customerName?: string }, search: string): boolean {
  const hay = transitPlaceKey(`${r.from} ${r.to} ${r.quotes.join(' ')} ${r.customerName ?? ''}`);
  return transitPlaceKey(search).split(' ').every((w) => hay.includes(w));
}

/** Road-ish km between the stops (straight line × 1.22, as the API's fallback estimate). */
export function transitRouteKm(points: [number, number][]): number | null {
  if (points.length < 2) return null;
  let km = 0;
  const r = Math.PI / 180;
  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1];
    const [lng2, lat2] = points[i];
    const h = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
    km += 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.22;
  }
  return Math.round(km);
}
