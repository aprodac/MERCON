import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banknote, FileMinus2, Search } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { FinanceEmptyState, ScrollTableCard, StatusTabs, SummaryStrip } from '@/components/finance/kit';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SupplierCreditList, useSupplierCreditWorkflow } from '@/components/finance/bills/SupplierCreditFlow';
import { creditDisplayStatus } from '@/lib/finance/credits';
import { financeService, type SupplierCredit } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

type Tab = 'all' | 'open' | 'settled' | 'void';
const TABS: { key: Tab; label: string; test: (c: SupplierCredit) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'open', label: 'Credit left', test: (c) => creditDisplayStatus(c) === 'CreditLeft' },
  { key: 'settled', label: 'Used / received', test: (c) => c.status === 'Issued' && c.remaining_amount <= 0.005 },
  { key: 'void', label: 'Void', test: (c) => c.status === 'Void' },
];

/**
 * Supplier credits (debit notes / purchase returns) and money received back from suppliers.
 * Issued from a bill (⋯ → Supplier credit / return); this page tracks what is left to use.
 */
export default function SupplierCreditsPage() {
  const flow = useSupplierCreditWorkflow();
  const [view, setView] = useState<'credits' | 'refunds'>('credits');
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const { data: credits = [], isLoading } = useQuery({ queryKey: ['supplier-credits', 'all'], queryFn: () => financeService.getSupplierCredits() });
  const { data: refunds = [], isLoading: loadingRefunds } = useQuery({ queryKey: ['supplier-refunds', 'all'], queryFn: () => financeService.getSupplierRefunds() });
  const s = q.trim().toLowerCase();
  const searched = useMemo(() => credits.filter((c) => !s || [c.ref_id, c.supplier_name, c.bill_ref, c.reason].some((x) => x?.toLowerCase().includes(s))), [credits, s]);
  const shown = searched.filter(TABS.find((t) => t.key === tab)!.test);
  const live = credits.filter((c) => c.status === 'Issued');
  const left = live.reduce((t, c) => t + c.remaining_amount, 0);
  const received = refunds.filter((r) => r.status === 'Issued').reduce((t, r) => t + r.amount, 0);

  return (
    <DashboardLayout active="finance" title="Supplier credits" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-[1400px] min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b pb-2">
          <div className="flex w-fit items-center gap-1 rounded-lg bg-muted p-[3px]" role="tablist">
            {(['credits', 'refunds'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cn('flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium', view === v ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {v === 'credits' ? <FileMinus2 className={cn('size-3.5', view === v && 'text-brand')} /> : <Banknote className={cn('size-3.5', view === v && 'text-brand')} />}
                {v === 'credits' ? 'Supplier credits' : 'Money received back'}
                <span className={cn('fin-num rounded-full px-1.5 text-[10px] font-semibold', view === v ? 'bg-brand text-white' : 'bg-muted-foreground/10')}>{v === 'credits' ? credits.length : refunds.length}</span>
              </button>
            ))}
          </div>
          <p className="hidden text-xs text-muted-foreground md:block">Issue one from a bill: ⋯ → Supplier credit / return.</p>
        </div>

        <SummaryStrip
          className="shrink-0 rounded-xl p-3.5"
          isLoading={isLoading || loadingRefunds}
          items={[
            { label: 'Supplier credit to use', value: left, sub: 'Use it on their next bill, or get the money back', tone: left > 0 ? 'positive' : 'default' },
            { label: 'Credited by suppliers', value: live.reduce((t, c) => t + c.total_amount, 0), sub: `${live.length} supplier credit${live.length === 1 ? '' : 's'}` },
            { label: 'Money received back', value: received, sub: `${refunds.filter((r) => r.status === 'Issued').length} refund(s)` },
          ]}
        />

        {view === 'credits' ? (
          <ScrollTableCard
            toolbar={
              <>
                <StatusTabs tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: searched.filter(t.test).length }))} value={tab} onChange={(k) => setTab(k as Tab)} />
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier, bill, DN no." className="h-8 pl-8 text-xs" aria-label="Search" />
                </div>
              </>
            }
            footer={<><span className="text-muted-foreground">Showing {shown.length} of {credits.length}</span><span className="text-muted-foreground">Credit left in view <span className="fin-num font-semibold text-foreground">{cur()} {formatMoney(shown.filter((c) => c.status === 'Issued').reduce((t, c) => t + c.remaining_amount, 0))}</span></span></>}
          >
            {isLoading ? (
              <div className="space-y-2 p-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
            ) : shown.length === 0 ? (
              <FinanceEmptyState icon={FileMinus2} title={credits.length ? 'Nothing matches' : 'No supplier credits yet'} description={credits.length ? 'Try another tab or search.' : 'When a supplier takes goods back, overcharged you or agrees a discount, open the bill → ⋯ → Supplier credit / return.'} />
            ) : (
              <div className="p-3"><SupplierCreditList credits={shown} flow={flow} showBill /></div>
            )}
          </ScrollTableCard>
        ) : (
          <ScrollTableCard footer={<span className="text-muted-foreground">{refunds.length} refund(s)</span>}>
            {loadingRefunds ? (
              <div className="space-y-2 p-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : refunds.length === 0 ? (
              <FinanceEmptyState icon={Banknote} title="No money received back yet" description="Record it from a supplier credit: ⋯ → Money back." />
            ) : (
              <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left text-xs">
                <thead><tr>{['Refund', 'Supplier', 'Supplier credit', 'Into', 'Amount'].map((h, i) => <th key={h} className={cn('sticky top-0 border-b bg-background px-3 py-2 font-semibold', i === 4 && 'text-right')}>{h}</th>)}</tr></thead>
                <tbody className="[&>tr>td]:border-b [&>tr>td]:border-border/60">
                  {refunds.map((r) => (
                    <tr key={r.id} className={cn(r.status === 'Void' && 'text-muted-foreground')}>
                      <td className="px-3 py-2"><p className="fin-num font-semibold text-foreground">{r.ref_id}{r.status === 'Void' && ' · void'}</p><p className="text-[11px] text-muted-foreground">{formatDate(r.refund_date)}{r.reference ? ` · ${r.reference}` : ''}</p></td>
                      <td className="px-3 py-2">{r.supplier_name ?? '—'}</td>
                      <td className="px-3 py-2">{r.credit_ref}{r.bill_ref && <span className="text-muted-foreground"> · <Link to="/finance/bills" className="hover:underline">{r.bill_ref}</Link></span>}</td>
                      <td className="px-3 py-2">{r.account_name ?? '—'}</td>
                      <td className={cn('fin-num px-3 py-2 text-right font-semibold', r.status === 'Void' && 'line-through')}>{formatMoney(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </ScrollTableCard>
        )}
      </div>
      {flow.sheets}
    </DashboardLayout>
  );
}
