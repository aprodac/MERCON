import {
  TRANSIT_ANY_SIZE as ANY_SIZE, transitPlaceKey as placeKey, type QuotationRoute,
} from '@mercon/shared-types';
import type { TransitTone } from '../../lib/operator';

// The routes, their Given TT and what counts as late are shared with the web's Transit times page.
export {
  TRANSIT_ANY_SIZE as ANY_SIZE, transitAnySizeKey as anySizeKey, transitPlaceKey as placeKey, transitRouteKm as routeKm,
  completeTrips, overviewRoutes, quotationRoutes, runsLate, savedTransitMinutes, type CompleteTrip, type OverviewRoute, type QuotationRoute,
} from '@mercon/shared-types';

/** 225 → "3h 45"; 180 → "3h 00"; 40 → "40 min". */
export const hm = (min: number | null | undefined) => {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}`;
};

/** "+30 min" / "−1h 05" / "on plan" against the planned time. */
export const overText = (actual: number | null, planned: number | null) => {
  if (actual == null || planned == null) return '';
  const d = Math.round(actual - planned);
  return d === 0 ? 'on plan' : `${d > 0 ? '+' : '−'}${hm(Math.abs(d))}`;
};

export const TONE: Record<TransitTone, { fg: string; bg: string }> = {
  green: { fg: '#146C3C', bg: '#E3F4EA' },
  amber: { fg: '#9A5B05', bg: '#FDF0D5' },
  red: { fg: '#B42318', bg: '#FDE8E6' },
};

export const PERIOD_OPTIONS = [7, 30, 90] as const;

/** The skipped-trips line under the list, or null when nothing was left out. */
export function skippedText(s: { missing: number; out_of_order: number; stamped: number; total: number }): string | null {
  if (!s.total) return null;
  const why = [
    s.missing ? `${s.missing} missing times` : '',
    s.out_of_order ? `${s.out_of_order} times out of order` : '',
    s.stamped ? `${s.stamped} created as completed with planned times` : '',
  ].filter(Boolean).join(', ');
  return `${s.total} finished ${s.total === 1 ? 'trip was' : 'trips were'} left out: ${why}.`;
}

/** "All sizes" for an all-sizes row, else the truck size. */
export const sizeLabel = (size: string) => (size === ANY_SIZE ? 'All sizes' : size);

/** The tone of an on-time share: green from 80 %, amber from 60 %, red below. */
export function onTimeTone(pct: number | null): { fg: string; bg: string } | null {
  if (pct == null) return null;
  return TONE[pct >= 80 ? 'green' : pct >= 60 ? 'amber' : 'red'];
}

/** A route row matches a search when its pickup or drop-off contains every typed word. */
export function routeMatches(r: { from: string; to: string }, search: string): boolean {
  const words = placeKey(search).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = `${placeKey(r.from)} ${placeKey(r.to)}`;
  return words.every((w) => hay.includes(w));
}

/** The colours for one actual time against its plan — same bands as the API (15 min grace, 1 h amber). */
export function toneFor(actual: number | null, planned: number | null): { fg: string; bg: string } | null {
  if (actual == null || planned == null) return null;
  const over = actual - planned;
  return TONE[over <= 15 ? 'green' : over <= 60 ? 'amber' : 'red'];
}

/** A route matches a search on its places or a quotation it comes from. */
export const quotationRouteMatches = (r: QuotationRoute, search: string) =>
  routeMatches({ from: r.from, to: `${r.to} ${r.quotes.join(' ')}` }, search);

/** How the actual average compares with the Given TT: null with no trips or no Given TT. */
export const routeTone = (r: { actualAvgMin: number | null; givenMin: number | null; trips: number }) =>
  r.trips ? toneFor(r.actualAvgMin, r.givenMin) : null;
