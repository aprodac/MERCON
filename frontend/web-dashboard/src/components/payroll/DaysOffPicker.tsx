import { WEEKDAYS } from '@mercon/shared-types';
import { cn } from '@/lib/utils';

/** Which days of the week are off. At least one stays a working day. */
export function DaysOffPicker({ value, onChange, label }: { value: number[]; onChange: (v: number[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {WEEKDAYS.map((name, d) => {
        const on = value.includes(d);
        return (
          <button key={name} type="button" aria-pressed={on} aria-label={name} disabled={!on && value.length >= 6} onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
            className={cn('h-8 min-w-10 rounded-md border px-2 text-xs outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40', on && 'border-ring bg-muted font-semibold ring-1 ring-ring')}>{name.slice(0, 3)}</button>
        );
      })}
    </div>
  );
}
