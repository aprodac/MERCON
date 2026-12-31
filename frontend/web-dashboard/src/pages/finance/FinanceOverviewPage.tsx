import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { FinanceEmptyState } from '@/components/finance/kit/FinanceEmptyState';
import { PeriodControl } from '@/components/finance/kit/PeriodControl';
import { asOfPresetDate } from '@/components/finance/kit/AsOfControl';
import { MoneyTiles } from '@/components/finance/overview/MoneyTiles';
import { OverviewCard } from '@/components/finance/overview/OverviewCard';
import { Debtors, Earners, Outlook } from '@/components/finance/overview/OverviewPanels';
import { ProfitPanel } from '@/components/finance/overview/ProfitPanel';
import { TodoList } from '@/components/finance/overview/TodoList';
import { Skeleton } from '@/components/ui/skeleton';
import { financeService } from '@/services/financeService';
import { resolvePeriodPreset, type PeriodPreset } from '@/lib/finance/pnlPeriodHelpers';
import { cn } from '@/lib/utils';

/**
 * The company's money on one page, for owners: what there is today, what is owed both ways, what to do
 * about it, and whether the work makes money. Every figure opens the page it comes from.
 */
export default function FinanceOverviewPage() {
  const [params, setParams] = useSearchParams();
  const preset = (params.get('preset') as PeriodPreset) || 'this_month';
  const range = preset === 'custom' ? { from: params.get('from') || '', to: params.get('to') || '' } : resolvePeriodPreset(preset);
  // Up to today, so a month under way is compared with the same days of the month before
  const now = asOfPresetDate('today');
  const to = range.to > now && range.from <= now ? now : range.to;

  const money = useQuery({ queryKey: ['finance-overview', 'today'], queryFn: financeService.getFinanceDashboard });
  const profit = useQuery({ queryKey: ['finance-overview', 'profit', range.from, to], queryFn: () => financeService.getFinanceProfit(range.from, to), placeholderData: (prev) => prev });
  const books = useQuery({ queryKey: ['finance-overview', 'books', range.from, to], queryFn: () => financeService.getProfitAndLoss({ date_from: range.from, date_to: to }) });

  const m = money.data;
  const p = profit.data;
  const retry = (what: string, q: { refetch: () => unknown }) => <FinanceEmptyState icon={CircleAlert} title={`Could not load ${what}`} action={{ label: 'Try again', onClick: () => q.refetch() }} />;
  const half = (q: { isError: boolean; refetch: () => unknown }, what: string, ready: ReactNode) => (ready ? ready : q.isError ? retry(what, q) : <Skeleton className="min-h-40 w-full flex-1 rounded-lg" />);

  return (
    <DashboardLayout active="finance" title="Finance overview">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 p-4">
        {m ? <MoneyTiles d={m} /> : money.isError ? <OverviewCard title="Money today">{retry('the money of today', money)}</OverviewCard> : (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
        )}

        <div className="grid gap-3 lg:grid-cols-5">
          <OverviewCard
            className={cn('lg:col-span-3', profit.isPlaceholderData && 'opacity-60')}
            title={p && p.summary.after_all_costs < 0 ? 'Loss' : 'Profit'}
            action={<PeriodControl preset={preset} from={range.from} to={to} onChange={(next) => setParams(next.preset === 'custom' ? { preset: 'custom', from: next.from, to: next.to } : { preset: next.preset })} />}
          >
            {half(profit, 'the profit', p && <ProfitPanel d={p} books={books.data?.data?.net_profit ?? null} />)}
          </OverviewCard>
          <OverviewCard className="lg:col-span-2" title="What needs you">{half(money, 'the list', m && <TodoList today={m} profit={p} />)}</OverviewCard>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <OverviewCard title="Next 30 days" note="Will the cash be enough?">{half(money, 'the next 30 days', m && <Outlook d={m} />)}</OverviewCard>
          <OverviewCard title="Who owes you most" link={{ to: '/finance/ar-ageing', label: 'All' }}>
            {half(money, 'the customers', m && <Debtors rows={m.receivable.top} max={Math.max(1, ...m.receivable.top.map((t) => t.total))} />)}
          </OverviewCard>
          <OverviewCard className="md:col-span-2 xl:col-span-1" title="Who earns, who loses" note={PERIOD_NOTE[preset]}>{half(profit, 'the earners', p && <Earners d={p} />)}</OverviewCard>
        </div>
      </div>
    </DashboardLayout>
  );
}

const PERIOD_NOTE: Partial<Record<PeriodPreset, string>> = { this_month: 'This month', last_month: 'Last month', this_quarter: 'This quarter', last_quarter: 'Last quarter', ytd: 'This year', this_year: 'This year', last_year: 'Last year' };
