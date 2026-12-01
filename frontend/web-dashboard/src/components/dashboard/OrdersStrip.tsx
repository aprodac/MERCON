/**
 * Home page strip for orders-first companies (business pack Multi-service / Equipment, job-orders
 * on — usePackExperience): open orders, what needs attention, drafts and the open value, each a
 * link into the Orders page on the matching tab. Same query as the Orders page's counts.
 * Cues: a count that needs someone is amber; nothing to do shows a green ✓.
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, ClipboardList, FilePen, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { jobOrderService } from '@/services/jobOrderService';
import { cn } from '@/lib/utils';

const sar = (n?: number | null) => `SAR ${Math.round(n ?? 0).toLocaleString('en-US')}`;

function Stat({ to, icon: Icon, label, value, sub, tone = 'plain' }: {
  to: string; icon: LucideIcon; label: string; value: string; sub?: string; tone?: 'plain' | 'warn' | 'good';
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 min-w-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand',
        tone === 'warn' ? 'bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/40' : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800',
      )}
    >
      <span className={cn(
        'relative grid place-items-center h-9 w-9 shrink-0 rounded-lg',
        tone === 'warn' ? 'bg-white text-amber-700 dark:bg-amber-900/50 dark:text-amber-300' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300',
      )}>
        <Icon className="h-4 w-4" aria-hidden />
        {tone === 'good' && (
          <span className="absolute -right-1 -top-1 grid place-items-center h-4 w-4 rounded-full bg-emerald-600 text-white">
            <Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden />
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span className={cn('block text-[11px] font-semibold', tone === 'warn' ? 'text-amber-800 dark:text-amber-300' : 'text-slate-500')}>{label}</span>
        <span className="block text-[17px] font-extrabold tabular-nums text-slate-900 dark:text-slate-100 leading-tight truncate">
          {value}
          {sub && <span className="ml-1.5 text-[11.5px] font-semibold text-slate-500">{sub}</span>}
        </span>
      </span>
    </Link>
  );
}

export default function OrdersStrip() {
  const { data, isLoading } = useQuery({
    queryKey: ['job-orders', 'open-summary'],
    queryFn: () => jobOrderService.list({ status: 'Open', per_page: 1 }),
    staleTime: 30_000,
  });
  // The summary counts only the filtered (open) orders, so drafts are a query of their own.
  const { data: drafts } = useQuery({
    queryKey: ['job-orders', 'draft-count'],
    queryFn: () => jobOrderService.list({ status: 'Draft', per_page: 1 }),
    staleTime: 30_000,
  });
  const s = data?.summary;
  const attention = s?.attention ?? 0;

  return (
    <section aria-label="Orders" className="rounded-2xl bg-white dark:bg-slate-900 shadow-sm p-3 flex flex-col lg:flex-row lg:items-center gap-3">
      <Link to="/orders" className="flex items-center gap-2.5 px-1 shrink-0 group outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-lg">
        <span className="grid place-items-center h-9 w-9 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
          <ClipboardList className="h-4 w-4" aria-hidden />
        </span>
        <span className="text-[15px] font-extrabold text-slate-900 dark:text-slate-100 group-hover:underline underline-offset-4">Orders</span>
      </Link>

      {isLoading ? (
        <div className="grid flex-1 grid-cols-2 xl:grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-[58px] rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />)}
        </div>
      ) : (
        <div className="grid flex-1 grid-cols-2 xl:grid-cols-4 gap-2">
          <Stat to="/orders" icon={ClipboardList} label="Open" value={String(s?.open ?? 0)} />
          <Stat to="/orders?tab=Attention" icon={AlertTriangle} label="Need attention" value={String(attention)} tone={attention > 0 ? 'warn' : 'good'} />
          <Stat to="/orders?tab=Draft" icon={FilePen} label="Drafts" value={String(drafts?.meta?.total ?? 0)} />
          <Stat to="/orders" icon={Wallet} label="Open value" value={sar(s?.money.price)}
            sub={s?.money.margin_pct != null ? `${s.money.margin_pct}%` : undefined} />
        </div>
      )}
    </section>
  );
}
