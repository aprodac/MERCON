import { cn } from '@/lib/utils';
import type { TripDayCount } from '@/services/tripService';

const PARTS: { key: 'delivered' | 'late' | 'on_road' | 'scheduled' | 'cancelled'; label: string; dot: string }[] = [
  { key: 'delivered', label: 'Delivered', dot: 'bg-emerald-500' },
  { key: 'late', label: 'Late', dot: 'bg-rose-500' },
  { key: 'on_road', label: 'On the road', dot: 'bg-amber-500' },
  { key: 'scheduled', label: 'Scheduled', dot: 'bg-indigo-400' },
  { key: 'cancelled', label: 'Cancelled', dot: 'bg-slate-400' },
];

/** The day's own date, whatever zone the browser is in. */
const dayText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/**
 * A day in the trip list: the date, all its trips (extra ones included, and said) and how they
 * stand (owner 22 Dec: "make it date wise .. and its status: delivered, late, schedule").
 */
export default function TripDayHeader({ day, today, counts }: { day: string; today: string; counts?: TripDayCount }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <span className="font-bold text-slate-900 dark:text-slate-100">
        {dayText(day)}
        {day === today && <span className="ml-1.5 font-semibold text-brand">Today</span>}
      </span>
      {counts && (
        <>
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {counts.total} trip{counts.total === 1 ? '' : 's'}
            {counts.extra > 0 && counts.extra < counts.total && ` · ${counts.extra} extra`}
            {counts.extra > 0 && counts.extra === counts.total && ' · all extra'}
          </span>
          {PARTS.filter((p) => counts[p.key] > 0 || ['delivered', 'late', 'scheduled'].includes(p.key)).map((p) => (
            <span key={p.key} className={cn('inline-flex items-center gap-1.5', counts[p.key] ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400')}>
              <span className={cn('size-1.5 rounded-full', counts[p.key] ? p.dot : 'bg-slate-300 dark:bg-slate-600')} />
              {p.label} <strong className="tabular-nums">{counts[p.key]}</strong>
            </span>
          ))}
        </>
      )}
    </div>
  );
}
