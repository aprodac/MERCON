import { useState } from 'react';
import type { OverviewRoute } from '@mercon/shared-types';
import { cn } from '@/lib/utils';
import { ui } from '@/components/customers/customerUi';
import { differsBySize, ttText } from './transitUi';

const MIN_TT = 5;
const MAX_TT = 7 * 1440;

/** Type hours and minutes, or tap a suggestion. Enter saves. */
export default function SetTTForm({ route, wayBack, hasNext, onSave, onRemove }: {
  route: OverviewRoute;
  /** The other direction, offered the same time in one go. */
  wayBack: OverviewRoute | null;
  /** Another route without a TT follows in the list. */
  hasNext: boolean;
  onSave: (minutes: number, opts: { wayBack: boolean; next: boolean }) => void;
  onRemove: () => void;
}) {
  const start = route.saved ? route.givenMin : null;
  const [h, setH] = useState(start == null ? '' : String(Math.floor(start / 60)));
  const [m, setM] = useState(start == null ? '' : String(start % 60));
  // The way back takes the same time unless it has its own (owner, 23 Dec); setting the way back alone leaves the way there.
  const [both, setBoth] = useState(!!wayBack && (!wayBack.saved || (route.leg === 'out' && wayBack.givenMin === start && !differsBySize(wayBack))));

  const minutes = Math.round((Number(h) || 0) * 60) + (Number(m) || 0);
  const ok = minutes >= MIN_TT && minutes <= MAX_TT && Number(m || 0) < 60;
  const pick = (min: number) => { setH(String(Math.floor(min / 60))); setM(String(min % 60)); };
  const round5 = (min: number) => Math.round(min / 5) * 5;
  const suggestions = [
    route.actualAvgMin != null && route.source !== 'duty' ? { label: 'Trips took', min: round5(route.actualAvgMin), note: `${route.trips} trip${route.trips === 1 ? '' : 's'}` } : null,
    route.estimatedMin != null ? { label: route.source === 'duty' ? 'Duty length' : 'Map says', min: round5(route.estimatedMin), note: '' } : null,
  ].filter((x): x is { label: string; min: number; note: string } => !!x && x.min >= MIN_TT);

  const box = 'h-11 w-16 rounded-lg border border-slate-200 bg-white text-center text-lg font-semibold tabular-nums text-slate-900 outline-none focus:border-[#FA634E] focus:ring-2 focus:ring-[#FA634E]/15 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
  /** "1.75" hours becomes 1 h 45 min on leaving the box. */
  const splitHours = () => { if (h.includes('.')) pick(minutes); };
  const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => { e.preventDefault(); if (ok) onSave(minutes, { wayBack: both, next: false }); }}
    >
      <div>
        <p className="text-sm font-semibold text-slate-900 dark:text-white">{route.from} → {route.to}</p>
        <p className="text-xs text-slate-500">From leaving {route.from} to reaching {route.to}</p>
      </div>

      <div className="flex items-center gap-2">
        <input autoFocus onFocus={(e) => e.target.select()} inputMode="decimal" aria-label="Hours" placeholder="0" value={h} onBlur={splitHours}
          onChange={(e) => setH(e.target.value.replace(/[^\d.]/g, '').match(/^\d{0,3}(?:\.\d{0,4})?/)?.[0] ?? '')} className={box} />
        <span className="text-sm text-slate-500">h</span>
        <input onFocus={(e) => e.target.select()} inputMode="numeric" aria-label="Minutes" placeholder="00" value={m} onChange={(e) => setM(digits(e.target.value, 2))} className={box} />
        <span className="text-sm text-slate-500">min</span>
      </div>
      {Number(m || 0) > 59 && <p className="text-xs font-medium text-rose-600">Minutes go up to 59</p>}
      {minutes > MAX_TT && <p className="text-xs font-medium text-rose-600">Use 7 days or less</p>}

      {suggestions.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {suggestions.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => pick(s.min)}
              aria-pressed={minutes === s.min}
              className={cn(
                'rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer',
                minutes === s.min ? 'border-[#FA634E] bg-orange-50 dark:bg-orange-950/40' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
              )}
            >
              <span className="block text-xs text-slate-500">{s.label}{s.note && ` · ${s.note}`}</span>
              <span className="block text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{ttText(s.min)}</span>
            </button>
          ))}
        </div>
      )}

      {wayBack && (
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} className="size-4 accent-[#FA634E]" />
          <span>Same TT for {wayBack.leg === 'return' ? 'the way back' : 'the way there'}{wayBack.saved && ` (now ${ttText(wayBack.givenMin)})`}</span>
        </label>
      )}

      <div className="flex items-center gap-2">
        <button type="submit" disabled={!ok} className={cn(ui.btn, ui.btnPrimary)}>Save</button>
        {hasNext && (
          <button type="button" disabled={!ok} onClick={() => onSave(minutes, { wayBack: both, next: true })} className={cn(ui.btn, ui.btnOutline)}>Save & next</button>
        )}
        {route.saved && <button type="button" onClick={onRemove} className={cn(ui.btn, 'ml-auto px-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40')}>Remove</button>}
      </div>
    </form>
  );
}
