import { Search, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Pieces the Home card pages share: a segmented filter, a search box and the empty state. */

export function Segmented<T extends string>({ value, onChange, options }: {
  value: T;
  onChange: (v: T) => void;
  /** `tone`: the count's colour while it is above 0 (e.g. bg-rose-600). */
  options: { value: T; label: string; count?: number; tone?: string }[];
}) {
  return (
    <div role="radiogroup" className="flex rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-bold transition-all',
              on ? 'bg-charcoal text-white shadow-sm dark:bg-white dark:text-slate-900' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200',
            )}
          >
            {o.label}
            {o.count != null && (
              <span
                className={cn(
                  'min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 tabular-nums',
                  o.count > 0 && o.tone ? `${o.tone} text-white` : on ? 'bg-white/20 dark:bg-slate-900/15' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200',
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={cn('flex h-10 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:ring-2 focus-within:ring-brand/30 sm:w-64 dark:border-slate-800 dark:bg-slate-900', className)}>
      <Search className="size-4 shrink-0 text-slate-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
      {value && (
        <button type="button" onClick={() => onChange('')} className="text-slate-400 hover:text-slate-600" aria-label="Clear">
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

export function Empty({ icon: Icon, title, text, tone = 'text-emerald-500', children }: {
  icon: LucideIcon; title: string; text: string; tone?: string; children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[22px] border border-dashed border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
      <Icon className={cn('size-12', tone)} strokeWidth={1.5} />
      <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">{title}</p>
      <p className="max-w-sm text-sm text-slate-500 dark:text-slate-400">{text}</p>
      {children}
    </div>
  );
}
