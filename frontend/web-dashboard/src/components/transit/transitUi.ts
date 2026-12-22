import type { OverviewRoute, TransitBand } from '@mercon/shared-types';
import type { UiTone } from '@/components/customers/customerUi';

/** 330 → "5 h 30 min", 300 → "5 h", 40 → "40 min" — as the trip's Stops panel writes a TT. */
export function ttText(min: number | null | undefined): string {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return [h ? `${h} h` : '', m % 60 || !h ? `${m % 60} min` : ''].filter(Boolean).join(' ');
}

/** "+18 min", "−1 h 5 min", "same as TT". */
export function againstText(actual: number, given: number): string {
  const d = Math.round(actual - given);
  return d === 0 ? 'same as TT' : `${d > 0 ? '+' : '−'}${ttText(Math.abs(d))}`;
}

export const BAND_TONE: Record<TransitBand, UiTone> = { green: 'emerald', amber: 'amber', red: 'rose' };

/** A size's own saved time differs from another's (times saved per size before one TT covered them all). */
export const differsBySize = (r: Pick<OverviewRoute, 'sizes'>) => new Set(r.sizes.map((s) => s.savedMin)).size > 1;

export interface RouteGroup { customerId: string; name: string; set: number; total: number; routes: OverviewRoute[] }

const endsKey = (r: OverviewRoute) => r.id.split('|').slice(1, 3);

/** The other direction of a round trip, among the same customer's routes. */
export function wayBackOf(r: OverviewRoute, all: OverviewRoute[]): OverviewRoute | null {
  const [a, b] = endsKey(r);
  return all.find((x) => {
    const [c, d] = endsKey(x);
    return x.customerId === r.customerId && x.leg !== r.leg && x.source !== 'duty' && r.source !== 'duty' && c === b && d === a;
  }) ?? null;
}

/** Customers in name order; each way back right under its way out. `all` gives the "5 of 8 set" of the whole customer. */
export function groupRoutes(shown: OverviewRoute[], all: OverviewRoute[]): RouteGroup[] {
  const groups = new Map<string, OverviewRoute[]>();
  for (const r of shown) groups.set(r.customerId, [...(groups.get(r.customerId) ?? []), r]);
  return [...groups].map(([customerId, routes]) => {
    const placed = new Set<string>();
    const ordered: OverviewRoute[] = [];
    const place = (r: OverviewRoute | null) => { if (r && !placed.has(r.uid)) { placed.add(r.uid); ordered.push(r); } };
    for (const r of [...routes].sort((x, y) => Number(x.leg === 'return') - Number(y.leg === 'return') || y.trips - x.trips || x.from.localeCompare(y.from))) {
      place(r);
      if (r.leg === 'out') place(wayBackOf(r, routes));
    }
    const mine = all.filter((r) => r.customerId === customerId);
    return { customerId, name: routes[0].customerName, set: mine.filter((r) => r.saved).length, total: mine.length, routes: ordered };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
