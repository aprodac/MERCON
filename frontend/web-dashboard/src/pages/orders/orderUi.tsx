import type { Cue, CrewClash, IqamaStatus, Look } from '@mercon/shared-types';
import { Chip, type ChipTone } from '@/components/ui/chip';
import { Construction, Truck, Users, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/finance/format';
import { JOB_ORDER_STATUS_LABEL, WORK_STATUS_LABEL, type JobOrderService, type JobOrderStatus, type JobOrderWorkStatus } from '@/services/jobOrderService';

/** Small pieces shared by the Orders pages. */

const STATUS_TONE: Record<JobOrderStatus, string> = {
  Draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  Confirmed: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  InProgress: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  Completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Cancelled: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
};

const pillCls = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap';

export function OrderStatusPill({ status, className }: { status: JobOrderStatus; className?: string }) {
  return <span className={cn(pillCls, STATUS_TONE[status], className)}>{JOB_ORDER_STATUS_LABEL[status]}</span>;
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
  return <span className={cn(pillCls, TRIP_TONE[status] ?? STATUS_TONE.Draft)}>{TRIP_LABEL[status] ?? status}</span>;
}

const WORK_TONE: Record<JobOrderWorkStatus, string> = {
  Planned: STATUS_TONE.Draft, InProgress: STATUS_TONE.InProgress, Done: STATUS_TONE.Completed, Cancelled: STATUS_TONE.Cancelled,
};

export function WorkStatusPill({ status, late }: { status: JobOrderWorkStatus; late?: boolean }) {
  if (late) return <span className={cn(pillCls, 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300')}>Not started</span>;
  return <span className={cn(pillCls, WORK_TONE[status])}>{WORK_STATUS_LABEL[status]}</span>;
}

/** Each service keeps one colour and icon everywhere. */
/**
 * Service colours, the same as the operator app (orderBits.tsx SERVICE_LOOK): never red, amber /
 * orange or green, which mean problem, needs something and ready / done.
 */
export const SERVICE_META: Record<JobOrderService, { Icon: LucideIcon; tile: string; dot: string; hint: string }> = {
  Transport: { Icon: Truck, tile: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300', dot: 'bg-blue-600', hint: 'Trucks from A to B, run as trips' },
  Equipment: { Icon: Construction, tile: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300', dot: 'bg-violet-600', hint: 'Cranes, forklifts, lifts on site' },
  Manpower: { Icon: Users, tile: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300', dot: 'bg-cyan-600', hint: 'Labourers, riggers, supervisors' },
};

/** `compact` = a smaller chip for tables and summaries. */
export function ServiceBadge({ service, compact }: { service: JobOrderService; compact?: boolean }) {
  const M = SERVICE_META[service];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md font-bold whitespace-nowrap', compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs', M.tile)}>
      <M.Icon className="h-3.5 w-3.5" aria-hidden />{service}
    </span>
  );
}

/** Just the icons of the services an order has, for tight rows. */
export function ServiceIcons({ services }: { services: JobOrderService[] }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label={services.join(', ')}>
      {services.map((s) => {
        const M = SERVICE_META[s];
        return <span key={s} title={s} className={cn('grid h-6 w-6 place-items-center rounded-md', M.tile)}><M.Icon className="h-3.5 w-3.5" aria-hidden /></span>;
      })}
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

/** "Needs a driver ×2", "1 not created", "Late" — what to fix on an order. */
export function AttentionChips({ attention }: { attention: { needs_driver: number; missing: number; overdue: boolean; crew_clashes?: number; unsigned_days?: number } }) {
  const chips: string[] = [];
  if (attention.unsigned_days) chips.push(`${attention.unsigned_days} timesheet day${attention.unsigned_days === 1 ? '' : 's'} to sign`);
  if (attention.crew_clashes) chips.push(`${attention.crew_clashes} double-booked`);
  if (attention.needs_driver) chips.push(`${attention.needs_driver} need${attention.needs_driver === 1 ? 's' : ''} a driver`);
  if (attention.missing) chips.push(`${attention.missing} not created`);
  if (attention.overdue) chips.push('Past needed-by');
  if (!chips.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {chips.map((c) => <span key={c} className={cn(pillCls, 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200')}>{c}</span>)}
    </span>
  );
}

export const apiError = (err: unknown, fallback: string) =>
  (err as any)?.response?.data?.error?.message || (err as any)?.message || fallback;

/* ─── Crew (workers named on work entries) ─── */

const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** "2 Dec – 5 Dec" for the days a work entry takes up. */
export const daysText = (days: string[]) => (!days.length ? 'No start yet' : days.length === 1 ? dayText(days[0]) : `${dayText(days[0])} – ${dayText(days[days.length - 1])}`);
/** "ORD-0015 · Riggers 1 · 2 Dec": where else a worker is booked. */
export const clashText = (c: CrewClash) => `${c.order_ref ?? 'Another order'} · ${c.what} ${c.work_no} · ${c.days.map(dayText).join(', ')}`;

/* ─── Multi-service states: one look (shared-types multiServiceLook) on the dashboard's Chip ─── */

export const CUE_TONE: Record<Cue, ChipTone> = { bad: 'negative', warn: 'warning', good: 'positive', info: 'info', partner: 'violet', quiet: 'neutral' };

/** A Multi-service state as a chip: Iqama, crew, timesheet day, work, partner bill. */
export function CueChip({ look, icon, short, size = 'sm', className, title }: { look: Look; icon?: LucideIcon; short?: boolean; size?: 'sm' | 'md'; className?: string; title?: string }) {
  return (
    <Chip tone={CUE_TONE[look.cue]} size={size} dot={!icon} icon={icon} className={className} title={title ?? (short ? look.label : undefined)}>
      {short ? look.short : look.label}
    </Chip>
  );
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';

/**
 * A worker's initials on their supplier's colour (violet = a partner's, grey = our own), with a red
 * or amber dot when their Iqama is expired or due — the same as the phone's worker cards.
 */
export function WorkerAvatar({ name, partner, iqama, size = 36 }: { name: string; partner?: boolean; iqama?: IqamaStatus; size?: number }) {
  const dot = iqama === 'expired' ? 'bg-rose-600' : iqama === 'due' ? 'bg-amber-500' : null;
  return (
    <span className={cn('relative grid shrink-0 place-items-center rounded-xl font-bold', partner ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden>
      {initials(name)}
      {dot && <span className={cn('absolute -right-1 -top-1 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900', dot)} />}
    </span>
  );
}
