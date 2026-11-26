import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileMinus2, Search } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { FinanceEmptyState, FinancePageHeader, StatusTabs, SummaryStrip } from '@/components/finance/kit';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CreditNoteList } from '@/components/finance/credits/CreditNoteList';
import { financeService, type CreditNote, type CustomerRefund } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

type NoteTab = 'all' | 'open' | 'used' | 'refunded' | 'void';
const NOTE_TABS: { key: NoteTab; label: string; test: (n: CreditNote) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'open', label: 'Credit left', test: (n) => n.status === 'Issued' && n.remaining_amount > 0.005 },
  { key: 'used', label: 'Used on invoices', test: (n) => n.status === 'Issued' && n.remaining_amount <= 0.005 && n.refunded_amount <= 0.005 },
  { key: 'refunded', label: 'Refunded', test: (n) => n.status === 'Issued' && n.refunded_amount > 0.005 },
  { key: 'void', label: 'Void', test: (n) => n.status === 'Void' },
];

const thisMonth = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
};

/**
 * Sales returns in one place: every credit note with where its credit went, the customer credit
 * still to use or refund, and the refunds paid. Credit notes are issued from an invoice (⋯ → Issue
 * credit note / Sales return), so this page doesn't create them.
 */
export default function CreditNotesPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('tab') === 'refunds' ? 'refunds' : 'notes';
  const [tab, setTab] = useState<NoteTab>((params.get('status') as NoteTab) || 'all');
  const [search, setSearch] = useState('');

  const { data: notes = [], isLoading: loadingNotes } = useQuery({ queryKey: ['credit-notes', 'all'], queryFn: () => financeService.getCreditNotes() });
  const { data: refunds = [], isLoading: loadingRefunds } = useQuery({ queryKey: ['refunds', 'all'], queryFn: () => financeService.getRefunds() });

  const q = search.trim().toLowerCase();
  const matches = (...xs: (string | null | undefined)[]) => !q || xs.some((x) => x?.toLowerCase().includes(q));
  const shownNotes = useMemo(
    () => notes.filter((n) => NOTE_TABS.find((t) => t.key === tab)!.test(n) && matches(n.ref_id, n.customer_name, n.invoice_ref, n.reason)),
    [notes, tab, q], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const shownRefunds = useMemo(() => refunds.filter((r) => matches(r.ref_id, r.customer_name, r.credit_note_ref, r.invoice_ref, r.reference)), [refunds, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = notes.filter((n) => n.status === 'Issued');
  const creditLeft = live.reduce((t, n) => t + n.remaining_amount, 0);
  const customersWithCredit = new Set(live.filter((n) => n.remaining_amount > 0.005).map((n) => n.customer_id)).size;
  const creditedThisMonth = live.filter((n) => thisMonth(n.credit_date)).reduce((t, n) => t + n.total_amount, 0);
  const refundedThisMonth = refunds.filter((r) => r.status === 'Issued' && thisMonth(r.refund_date)).reduce((t, r) => t + r.amount, 0);

  const switchView = (v: 'notes' | 'refunds') => {
    const next = new URLSearchParams(params);
    if (v === 'refunds') next.set('tab', 'refunds');
    else next.delete('tab');
    setParams(next, { replace: true });
  };

  return (
    <DashboardLayout active="finance" title="Credit notes & refunds">
      <div className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:p-6">
        <FinancePageHeader
          crumbs={[{ label: 'Finance' }, { label: 'Sales', to: '/finance/invoices' }, { label: 'Credit notes & refunds' }]}
          title="Credit notes & refunds"
          subtitle="Sales returns and price corrections. To issue one, open the invoice → ⋯ → Issue credit note (or Sales return / refund on a paid invoice)."
        />

        <SummaryStrip
          isLoading={loadingNotes || loadingRefunds}
          items={[
            { label: 'Unused customer credit', value: creditLeft, sub: `${customersWithCredit} customer${customersWithCredit === 1 ? '' : 's'} · refund it or use it on an invoice`, tone: creditLeft > 0 ? 'negative' : 'default' },
            { label: 'Credited this month', value: creditedThisMonth, sub: `${live.filter((n) => thisMonth(n.credit_date)).length} credit note(s)` },
            { label: 'Refunded this month', value: refundedThisMonth, sub: `${refunds.filter((r) => r.status === 'Issued' && thisMonth(r.refund_date)).length} refund(s)` },
          ]}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs" role="tablist">
            {(['notes', 'refunds'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => switchView(v)}
                className={cn('rounded-md px-3 py-1.5 font-medium', view === v ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
              >
                {v === 'notes' ? `Credit notes · ${notes.length}` : `Refunds · ${refunds.length}`}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Customer, invoice, CN or RF number" className="h-8 pl-8 text-xs" />
          </div>
        </div>

        {view === 'notes' ? (
          <div className="space-y-3">
            <StatusTabs
              tabs={NOTE_TABS.map((t) => ({ key: t.key, label: t.label, count: notes.filter(t.test).length }))}
              value={tab}
              onChange={(k) => setTab(k as NoteTab)}
            />
            {loadingNotes ? (
              <div className="space-y-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
            ) : shownNotes.length === 0 ? (
              <FinanceEmptyState
                icon={FileMinus2}
                title={notes.length ? 'Nothing matches' : 'No credit notes yet'}
                description={notes.length ? 'Try another tab or search.' : 'Issue one from an invoice when a trip is cancelled, the price changes, or a customer is owed money back.'}
              />
            ) : (
              <CreditNoteList notes={shownNotes} showCustomer />
            )}
          </div>
        ) : loadingRefunds ? (
          <div className="space-y-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : shownRefunds.length === 0 ? (
          <FinanceEmptyState icon={FileMinus2} title={refunds.length ? 'Nothing matches' : 'No refunds yet'} description="Refunds are paid from a credit note's unused credit (Refund on the credit note)." />
        ) : (
          <RefundsTable refunds={shownRefunds} />
        )}
      </div>
    </DashboardLayout>
  );
}

function RefundsTable({ refunds }: { refunds: CustomerRefund[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead className="border-b bg-muted/50 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Refund</th>
            <th className="px-3 py-2 font-medium">Customer</th>
            <th className="px-3 py-2 font-medium">From credit note</th>
            <th className="px-3 py-2 font-medium">Paid from</th>
            <th className="px-3 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {refunds.map((r) => {
            const voided = r.status === 'Void';
            return (
              <tr key={r.id} className={cn('border-b border-border/60 last:border-0', voided && 'text-muted-foreground')}>
                <td className="px-3 py-2">
                  <p className="font-medium text-foreground">{r.ref_id}{voided && <span className="ml-1.5 font-normal text-muted-foreground">· void</span>}</p>
                  <p className="text-[11px] text-muted-foreground">{formatDate(r.refund_date)}{r.payment_method ? ` · ${r.payment_method}` : ''}{r.reference ? ` · ${r.reference}` : ''}</p>
                </td>
                <td className="px-3 py-2">{r.customer_name ?? '—'}</td>
                <td className="px-3 py-2">
                  {r.credit_note_ref}
                  {r.invoice_ref && <span className="text-muted-foreground"> · {r.invoice_ref}</span>}
                </td>
                <td className="px-3 py-2">{r.account_name ?? '—'}</td>
                <td className={cn('fin-num px-3 py-2 text-right font-semibold', voided ? 'line-through' : TONE_CLASSES.negative.fg)}>{formatMoney(r.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

