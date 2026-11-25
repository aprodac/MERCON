import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/finance/format';
import { JOB_ORDER_STATUS_LABEL, type JobOrderStatus } from '@/services/jobOrderService';

/** Small pieces shared by the three Orders pages. */

const STATUS_TONE: Record<JobOrderStatus, string> = {
  Draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  Confirmed: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  InProgress: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  Completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Cancelled: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
};

export function OrderStatusPill({ status, className }: { status: JobOrderStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap', STATUS_TONE[status], className)}>
      {JOB_ORDER_STATUS_LABEL[status]}
    </span>
  );
}

const TRIP_TONE: Record<string, string> = {
  Draft: STATUS_TONE.Draft,
  Scheduled: STATUS_TONE.Draft,
  Loading: STATUS_TONE.InProgress,
  InTransit: STATUS_TONE.InProgress,
  Delayed: 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300',
  Completed: STATUS_TONE.Completed,
  Invoiced: STATUS_TONE.Completed,
  Cancelled: STATUS_TONE.Cancelled,
};
const TRIP_LABEL: Record<string, string> = { InTransit: 'In transit' };

export function TripStatusPill({ status }: { status: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap', TRIP_TONE[status] ?? STATUS_TONE.Draft)}>
      {TRIP_LABEL[status] ?? status}
    </span>
  );
}

export const sar = (n: number | null | undefined) => `SAR ${formatMoney(n ?? 0)}`;

export function MarginText({ margin, pct, className }: { margin: number; pct: number | null; className?: string }) {
  return (
    <span className={cn('font-bold tabular-nums', margin < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400', className)}>
      {sar(margin)}{pct != null && <span className="ml-1 text-xs font-semibold opacity-80">({pct}%)</span>}
    </span>
  );
}

/** Done / running / waiting as one bar. */
export function ProgressBar({ done, started, wanted }: { done: number; started: number; wanted: number }) {
  const w = Math.max(wanted, 1);
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex" aria-hidden>
      <div className="h-full bg-emerald-500" style={{ width: `${(done / w) * 100}%` }} />
      <div className="h-full bg-sky-500" style={{ width: `${(Math.max(0, started - done) / w) * 100}%` }} />
    </div>
  );
}

export const apiError = (err: unknown, fallback: string) =>
  (err as any)?.response?.data?.error?.message || (err as any)?.message || fallback;
