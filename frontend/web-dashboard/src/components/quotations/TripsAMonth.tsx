import { MoreHorizontal } from 'lucide-react';
import { TRIP_FREQUENCY_PRESETS } from '@mercon/shared-types';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/**
 * "⋯" on a monthly route: how many trips one truck does a month, as on the phone's New quotation
 * (customer, 26 Dec: "bring the 15 days / month option to the laptop, behind three dots").
 * Blank is 30. It splits the monthly rate over the trips and is for every truck size on the route.
 */
export function TripsAMonth({ value, mixed, changed, error, disabled, label, onChange }: {
  value: string;
  /** The prices on this route have different numbers saved. */
  mixed?: boolean;
  changed?: boolean;
  error?: string;
  disabled?: boolean;
  label: string;
  onChange: (v: string) => void;
}) {
  const now = value.trim() || (mixed ? '' : '30');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={`Trips a month, ${label}`} title="Trips a month"
          className={cn('inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-semibold outline-none hover:border-slate-300 focus:border-[#FA634E]',
            error ? 'border-rose-400 text-rose-600' : changed ? 'border-emerald-500/70 bg-emerald-50 dark:bg-emerald-950/30' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300')}>
          {now ? `${now} trips a month` : 'Trips differ'} <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 space-y-2 p-3">
        <p className="text-xs font-bold text-[#3E3C3D] dark:text-slate-100">Trips one truck does a month</p>
        <div className="flex flex-col gap-1">
          {TRIP_FREQUENCY_PRESETS.map((p) => {
            const on = Number(now) === p.trips;
            return (
              <button key={p.trips} type="button" aria-pressed={on} onClick={() => onChange(String(p.trips))}
                className={cn('flex items-center justify-between rounded-md px-2 py-1.5 text-xs font-semibold', on ? 'bg-[#3E3C3D] text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800')}>
                <span>{p.label}</span><span className="tabular-nums">{p.trips}</span>
              </button>
            );
          })}
        </div>
        <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          Another number
          <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="numeric" placeholder="30" aria-label="Another number of trips a month"
            className="h-8 w-20 rounded-md border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold outline-none focus:border-[#FA634E] dark:border-slate-700 dark:bg-slate-900" />
        </label>
        {error && <p className="text-[11px] text-rose-600">{error}</p>}
      </PopoverContent>
    </Popover>
  );
}
