import { wayBackOf, type OverviewRoute, type TransitBand } from '@mercon/shared-types';
import type { UiTone } from '@/components/customers/customerUi';

export { wayBackOf };

/** 330 → "5 h 30 min", 300 → "5 h", 40 → "40 min" — as the trip's Stops panel writes a TT. */
export function ttText(min: number | null | undefined): string {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return [h ? `${h} h` : '', m % 60 || !h ? `${m % 60} min` : ''].filter(Boolean).join(' ');
}

/**
 * A typed TT in minutes: "11" and "11 h" are hours, "11:30", "11h30" and "11 h 30 min" are 11½ hours,
 * "45 min" is minutes. A dot is part of an hour, as on a calculator (owner, 23 Dec): "1.75" is
 * 1 h 45 min, "1.33" is 1 h 20 min. Blank → null; anything else, or outside 5 min – 7 days → NaN.
 */
export function parseTT(raw: string | null | undefined): number | null {
  const s = String(raw ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').trim().toLowerCase();
  if (!s) return null;
  const ok = (min: number) => (min >= 5 && min <= 7 * 1440 ? min : NaN);
  let m = s.match(/^(\d{1,3})\s*(?:h|hr|hrs|hour|hours)?$/);
  if (m) return ok(Number(m[1]) * 60);
  m = s.match(/^(\d{1,5})\s*(?:m|min|mins|minutes)$/);
  if (m) return ok(Number(m[1]));
  m = s.match(/^(\d{0,3}\.\d{1,4})\s*(?:h|hr|hrs|hour|hours)?$/);
  if (m) return ok(Math.round(Number(m[1]) * 60));
  m = s.match(/^(\d{1,3})\s*(?::|h|hr|hrs|hours?)\s*(\d{1,2})\s*(?:m|min|mins|minutes)?$/);
  return m && Number(m[2]) < 60 ? ok(Number(m[1]) * 60 + Number(m[2])) : NaN;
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
