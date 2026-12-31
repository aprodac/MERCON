import type { ReactNode } from 'react';
import { ArrowRight, CircleAlert, Clock3, FilePenLine, HandCoins, Truck, type LucideIcon } from 'lucide-react';

import type { ChipTone } from '@/components/ui/chip';
import { Skeleton } from '@/components/ui/skeleton';
import { PartyAvatar } from '@/components/finance/ageing/PartyAvatar';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import type { InvoiceListStatus, InvoiceSummary, UnbilledTrips } from '@/services/financeService';
import { formatMoney } from '@/lib/finance/format';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function Kpi({ icon: Icon, tone, label, value, money = true, sub, corner, strong, active, loading, disabled, onClick }: {
  icon: LucideIcon;
  tone: ChipTone;
  label: string;
  value: string;
  money?: boolean;
  sub: ReactNode;
  corner?: ReactNode;
  /** Colour the figure too: something needs attention, or came in. */
  strong?: boolean;
  /** The list below shows this card's invoices; undefined for a card that does something else. */
  active?: boolean;
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        'group flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3 text-left shadow-xs outline-none transition last:col-span-2 hover:shadow-md md:last:col-span-1 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none',
        active && cn(t.border, t.bg),
      )}
    >
      <span className="flex h-7 w-full items-center gap-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg border', t.bg, t.fg, t.border)}><Icon className="size-4" /></span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{label}</span>
        {corner}
      </span>
      {loading ? (
        <><Skeleton className="h-6 w-24" /><Skeleton className="h-4 w-16" /></>
      ) : (
        <>
          <span className={cn('h-6 max-w-full truncate text-lg font-semibold leading-6', strong ? t.fg : 'text-foreground')}>
            {money && <span className="mr-1 text-[11px] font-medium text-muted-foreground">{cur()}</span>}
            <span className="fin-num">{value}</span>
          </span>
          <span className="block w-full truncate text-[11px] leading-4 text-muted-foreground">{sub}</span>
        </>
      )}
    </button>
  );
}

/** The invoices page in five cards, in the order money moves: to bill, drafts, unpaid, overdue, received. */
export function InvoiceKpis({ summary, unbilled, loading, loadingUnbilled, tab, onTab, onBill }: {
  summary: InvoiceSummary | undefined;
  unbilled: UnbilledTrips | undefined;
  loading: boolean;
  loadingUnbilled: boolean;
  tab: InvoiceListStatus;
  onTab: (tab: InvoiceListStatus) => void;
  onBill: () => void;
}) {
  const counts = summary?.counts;
  const unpaid = summary?.unpaid_balance ?? 0;
  const overdue = summary?.overdue_balance ?? 0;
  const late = unpaid > 0 ? Math.min(100, (overdue / unpaid) * 100) : 0;
  const waiting = (unbilled?.customers ?? []).filter((c) => c.trip_ids.length > 0);
  const pick = (t: InvoiceListStatus) => () => onTab(tab === t ? 'all' : t);

  return (
    <div className="grid shrink-0 grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
      <Kpi
        icon={Truck}
        tone="brand"
        label="Ready to bill"
        value={formatMoney(unbilled?.amount ?? 0)}
        loading={loadingUnbilled}
        disabled={!unbilled}
        onClick={onBill}
        corner={
          <span className="flex shrink-0 -space-x-2 max-xl:hidden">
            {waiting.slice(0, 3).map((c) => <PartyAvatar key={c.customer_id} name={c.customer_name} logo={c.logo_url} className="size-6 text-[9px] ring-2 ring-card" />)}
          </span>
        }
        sub={waiting.length ? (
          <span className="flex items-center gap-1">
            <span className="truncate">{plural(unbilled?.trip_count ?? 0, 'trip')} · {plural(waiting.length, 'customer')}</span>
            <ArrowRight className="size-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </span>
        ) : 'Every trip is invoiced'}
      />
      <Kpi icon={FilePenLine} tone="violet" label="Drafts" value={String(counts?.Draft ?? 0)} money={false} loading={loading} active={tab === 'Draft'} onClick={pick('Draft')} sub={counts?.Draft ? 'Waiting for approval' : 'Nothing to approve'} />
      <Kpi
        icon={Clock3}
        tone="info"
        label="Unpaid"
        value={formatMoney(unpaid)}
        loading={loading}
        active={tab === 'unpaid'}
        onClick={pick('unpaid')}
        sub={
          <span className="flex items-center gap-2">
            <span className="shrink-0">{plural(counts?.unpaid ?? 0, 'invoice')}</span>
            {unpaid > 0 && (
              <span className={cn('h-1.5 min-w-0 flex-1 overflow-hidden rounded-full', TONE_CLASSES.info.dot)} title={`${late.toFixed(0)}% of this is overdue`}>
                <span className={cn('block h-full', TONE_CLASSES.negative.dot)} style={{ width: `${late}%` }} />
              </span>
            )}
          </span>
        }
      />
      <Kpi icon={CircleAlert} tone={overdue > 0 ? 'negative' : 'neutral'} strong={overdue > 0} label="Overdue" value={formatMoney(overdue)} loading={loading} active={tab === 'overdue'} onClick={pick('overdue')} sub={counts?.overdue ? `${plural(counts.overdue, 'invoice')} · ${late.toFixed(0)}% of unpaid` : 'Nothing overdue'} />
      <Kpi icon={HandCoins} tone="positive" strong={(summary?.paid_this_month ?? 0) > 0} label="Received this month" value={formatMoney(summary?.paid_this_month ?? 0)} loading={loading} active={tab === 'Paid'} onClick={pick('Paid')} sub={plural(summary?.payments_this_month ?? 0, 'payment')} />
    </div>
  );
}
