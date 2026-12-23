import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { savedTransitMinutes, TRANSIT_ANY_SIZE, transitPlaceKey, type SavedTransitTime, type TransitLeg } from '@mercon/shared-types';
import { cn } from '@/lib/utils';
import { transitService } from '@/services/transitService';
import { parseTT, ttText } from './transitUi';

/** What was typed for a route's TT; undefined = left alone, so the saved one stays. */
export interface TypedTT { tt?: string; backTt?: string }
/** The route's places by name: the way there, and the way back of a round trip. */
export interface TTPlaces { from?: string | null; to?: string | null; back?: { from?: string | null; to?: string | null } | null }

/** The TTs already saved for a customer (the same list Create trip plans with). */
export const useSavedTT = (customerId: string) =>
  useQuery({ queryKey: ['transit', customerId, 'saved'], queryFn: () => transitService.saved(customerId), enabled: !!customerId }).data;

/** The route's saved TT: the one for every truck size, else a size's own. */
export function savedTTOf(saved: SavedTransitTime[], leg: TransitLeg, from?: string | null, to?: string | null): number | null {
  return savedTransitMinutes(saved, leg, from, to, TRANSIT_ANY_SIZE)
    ?? saved.find((r) => r.leg === leg && r.origin_key === transitPlaceKey(from) && r.destination_key === transitPlaceKey(to))?.planned_minutes ?? null;
}

/**
 * The way back's TT while nobody typed one: the same as the way there (owner, 23 Dec: "it should come
 * by itself, we edit it if it differs"). A saved one that differs stays, and so does a way back
 * between other places than the way there. NaN while the TT can't be read.
 */
export function backTTDefault(saved: SavedTransitTime[], places: TTPlaces, tt?: string): number | null {
  if (!places.back) return null;
  const there = savedTTOf(saved, 'out', places.from, places.to);
  const back = savedTTOf(saved, 'return', places.back.from, places.back.to);
  const reversed = transitPlaceKey(places.back.from) === transitPlaceKey(places.to) && transitPlaceKey(places.back.to) === transitPlaceKey(places.from);
  if (!reversed || (back != null && back !== there)) return back;
  return tt === undefined ? there : parseTT(tt);
}

/** Saves what the boxes show, for every truck size; emptying a box that had a TT removes it. */
export async function saveTypedTT(customerId: string, saved: SavedTransitTime[], places: TTPlaces, typed: TypedTT): Promise<void> {
  const legs = [
    ...(typed.tt === undefined ? [] : [{ leg: 'out' as const, from: places.from, to: places.to, min: parseTT(typed.tt) }]),
    ...(places.back ? [{ leg: 'return' as const, ...places.back, min: typed.backTt === undefined ? backTTDefault(saved, places, typed.tt) : parseTT(typed.backTt) }] : []),
  ];
  for (const { leg, from, to, min } of legs) {
    if (!transitPlaceKey(from) || !transitPlaceKey(to)) continue;
    const key = [leg, transitPlaceKey(from), transitPlaceKey(to), TRANSIT_ANY_SIZE].join('|');
    const now = savedTTOf(saved, leg, from, to);
    if (min === now || Number.isNaN(min)) continue;
    if (min == null) await transitService.clear(customerId, key);
    else await transitService.set(customerId, key, min);
  }
}

function Box({ label, value, saved, disabled, onChange }: { label: string; value?: string; saved: number | null; disabled?: boolean; onChange: (v: string) => void }) {
  const [typing, setTyping] = useState(false);
  const bad = !typing && Number.isNaN(parseTT(value));
  return (
    <label className="flex flex-col gap-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
      <span className="flex items-center gap-1.5">{label}
        <input
          value={value ?? (saved == null ? '' : ttText(saved))} placeholder="e.g. 1.75" disabled={disabled} autoComplete="off"
          aria-label={label === 'TT' ? 'TT, transit time' : 'Back TT, transit time of the way back'} aria-invalid={bad}
          onFocus={(e) => { setTyping(true); e.currentTarget.select(); }}
          onBlur={() => { setTyping(false); const min = parseTT(value); if (min) onChange(ttText(min)); }}
          onChange={(e) => onChange(e.target.value)}
          className={cn('h-8 w-24 rounded-lg border bg-white px-2 text-xs font-semibold tabular-nums text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-[#FA634E] focus:ring-2 focus:ring-[#FA634E]/20 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500',
            bad ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700')}
        />
      </span>
      {bad && <span className="font-medium text-rose-600">Type hours: 1.75 or 1:45</span>}
    </label>
  );
}

/**
 * TT boxes for a route being typed. One per direction, for every truck size. A route the customer
 * already has a TT for shows it; the way back fills in with the same time until one is typed.
 */
export function RouteTTBoxes({ customerId, places, typed, disabled, onChange }: {
  customerId: string; places: TTPlaces; typed: TypedTT; disabled?: boolean; onChange: (patch: TypedTT) => void;
}) {
  const saved = useSavedTT(customerId) ?? [];
  const there = savedTTOf(saved, 'out', places.from, places.to);
  const back = backTTDefault(saved, places, typed.tt);
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5" title="Transit time, for every truck size">
      <Box label="TT" value={typed.tt} saved={there} disabled={disabled} onChange={(tt) => onChange({ tt })} />
      {places.back && <Box label="Back TT" value={typed.backTt} saved={Number.isNaN(back) ? null : back} disabled={disabled} onChange={(backTt) => onChange({ backTt })} />}
    </div>
  );
}
