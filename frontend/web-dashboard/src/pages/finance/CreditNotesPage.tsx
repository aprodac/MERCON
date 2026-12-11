import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banknote, Download, Eye, FileMinus2, Plus, Printer, Search, X, XCircle } from 'lucide-react';
import type { Invoice } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { FinanceEmptyState, ScrollTableCard, StatusTabs, SummaryStrip } from '@/components/finance/kit';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import ExportModal, { type ExportColumn } from '@/components/ui/ExportModal';
import { CreditNoteSheet } from '@/components/finance/invoices/CreditNoteSheet';
import { RowMenu } from '@/components/finance/credits/CreditNoteList';
import { CreditNoteMenu } from '@/components/finance/credits/CreditNoteMenu';
import { NewCreditNoteSheet } from '@/components/finance/credits/NewCreditNoteSheet';
import { useCreditWorkflow } from '@/components/finance/credits/useCreditWorkflow';
import { StatusChip } from '@/lib/finance/chips';
import { creditDisplayStatus, settledPct } from '@/lib/finance/credits';
import { financeService, type CreditNote, type CustomerRefund } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

type View = 'notes' | 'refunds';
type NoteTab = 'all' | 'open' | 'used' | 'refunded' | 'void';
const NOTE_TABS: { key: NoteTab; label: string; test: (n: CreditNote) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'open', label: 'Credit left', test: (n) => creditDisplayStatus(n) === 'CreditLeft' },
  { key: 'used', label: 'Used on invoices', test: (n) => creditDisplayStatus(n) === 'CreditUsed' },
  { key: 'refunded', label: 'Refunded', test: (n) => ['Refunded', 'UsedRefunded'].includes(creditDisplayStatus(n)) },
  { key: 'void', label: 'Void', test: (n) => n.status === 'Void' },
];

const th = 'sticky top-0 z-10 border-b bg-background px-3 py-2 text-xs font-semibold text-foreground whitespace-nowrap';
const td = 'px-3 py-2 align-middle';

const thisMonth = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
};

const noteExport: ExportColumn<CreditNote>[] = [
  { id: 'ref', label: 'Credit note', accessor: (n) => n.ref_id ?? '' },
  { id: 'date', label: 'Date', accessor: (n) => formatDate(n.credit_date) },
  { id: 'customer', label: 'Customer', accessor: (n) => n.customer_name ?? '' },
  { id: 'invoice', label: 'Invoice', accessor: (n) => n.invoice_ref ?? '' },
  { id: 'reason', label: 'Reason', accessor: (n) => n.reason },
  { id: 'subtotal', label: `Before VAT (${cur()})`, accessor: (n) => n.subtotal },
  { id: 'vat', label: `VAT (${cur()})`, accessor: (n) => n.tax_amount },
  { id: 'total', label: `Credit (${cur()})`, accessor: (n) => n.total_amount },
  { id: 'applied', label: `Used on invoices (${cur()})`, accessor: (n) => n.applied_amount },
  { id: 'refunded', label: `Refunded (${cur()})`, accessor: (n) => n.refunded_amount },
  { id: 'left', label: `Credit left (${cur()})`, accessor: (n) => n.remaining_amount },
  { id: 'status', label: 'Status', accessor: (n) => creditDisplayStatus(n) },
];
const refundExport: ExportColumn<CustomerRefund>[] = [
  { id: 'ref', label: 'Refund', accessor: (r) => r.ref_id ?? '' },
  { id: 'date', label: 'Date', accessor: (r) => formatDate(r.refund_date) },
  { id: 'customer', label: 'Customer', accessor: (r) => r.customer_name ?? '' },
  { id: 'note', label: 'Credit note', accessor: (r) => r.credit_note_ref ?? '' },
  { id: 'invoice', label: 'Invoice', accessor: (r) => r.invoice_ref ?? '' },
  { id: 'account', label: 'Paid from', accessor: (r) => r.account_name ?? '' },
  { id: 'method', label: 'Method', accessor: (r) => r.payment_method ?? '' },
  { id: 'reference', label: 'Reference', accessor: (r) => r.reference ?? '' },
  { id: 'amount', label: `Amount (${cur()})`, accessor: (r) => r.amount },
  { id: 'status', label: 'Status', accessor: (r) => r.status },
];

/**
 * Sales returns in one place (§4.0a page shell, §4.1 list): every credit note with where its credit
 * went, the customer credit still to use or refund, and the refunds paid. Row → record page.
 */
export default function CreditNotesPage() {
  const navigate = useNavigate();
  const flow = useCreditWorkflow();
  const [params, setParams] = useSearchParams();
  const view: View = params.get('tab') === 'refunds' ? 'refunds' : 'notes';
  const tab = (NOTE_TABS.some((t) => t.key === params.get('status')) ? params.get('status') : 'all') as NoteTab;
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [exportOpen, setExportOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [creditFor, setCreditFor] = useState<Invoice | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const setParam = (k: string, v: string | null) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: true },
    );
  };
  useEffect(() => {
    const t = setTimeout(() => setParam('q', search.trim() || null), 250);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  // "/" focuses search, "N" starts a new credit note (§8 keyboard)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setPicking(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const { data: notes = [], isLoading: loadingNotes, isError: notesError, refetch: refetchNotes } = useQuery({ queryKey: ['credit-notes', 'all'], queryFn: () => financeService.getCreditNotes() });
  const { data: refunds = [], isLoading: loadingRefunds, isError: refundsError, refetch: refetchRefunds } = useQuery({ queryKey: ['refunds', 'all'], queryFn: () => financeService.getRefunds() });

  const q = search.trim().toLowerCase();
  const matches = (...xs: (string | null | undefined)[]) => !q || xs.some((x) => x?.toLowerCase().includes(q));
  const searched = useMemo(() => notes.filter((n) => matches(n.ref_id, n.customer_name, n.invoice_ref, n.reason)), [notes, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownNotes = searched.filter(NOTE_TABS.find((t) => t.key === tab)!.test);
  const shownRefunds = useMemo(() => refunds.filter((r) => matches(r.ref_id, r.customer_name, r.credit_note_ref, r.invoice_ref, r.reference, r.account_name)), [refunds, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = notes.filter((n) => n.status === 'Issued');
  const creditLeft = live.reduce((t, n) => t + n.remaining_amount, 0);
  const customersWithCredit = new Set(live.filter((n) => n.remaining_amount > 0.005).map((n) => n.customer_id)).size;
  const monthNotes = live.filter((n) => thisMonth(n.credit_date));
  const monthRefunds = refunds.filter((r) => r.status === 'Issued' && thisMonth(r.refund_date));
  const leftInView = shownNotes.filter((n) => n.status === 'Issued').reduce((t, n) => t + n.remaining_amount, 0);
  const refundedInView = shownRefunds.filter((r) => r.status === 'Issued').reduce((t, r) => t + r.amount, 0);

  const viewTab = (v: View, label: string, Icon: typeof FileMinus2, count: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      onClick={() => setParam('tab', v === 'refunds' ? 'refunds' : null)}
      className={cn(
        'flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
        view === v ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className={cn('size-3.5', view === v && 'text-brand')} />
      {label}
      <span className={cn('fin-num rounded-full px-1.5 text-[10px] font-semibold', view === v ? 'bg-brand text-white' : 'bg-muted-foreground/10')}>{count}</span>
    </button>
  );

  const searchBox = (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Customer, invoice, CN / RF no." aria-label="Search" className="h-8 pl-8 pr-8 text-xs" />
      {search ? (
        <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear search"><X className="size-3.5" /></button>
      ) : (
        <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border px-1 text-[10px] text-muted-foreground">/</kbd>
      )}
    </div>
  );

  return (
    <DashboardLayout active="finance" title="Credit notes & refunds" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-[1400px] min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        {/* Row 1 · toolbar */}
        <div className="flex shrink-0 flex-col justify-between gap-3 border-b pb-2 md:flex-row md:items-center">
          <div className="flex w-fit items-center gap-1 rounded-lg bg-muted p-[3px]" role="tablist" aria-label="Credit notes or refunds">
            {viewTab('notes', 'Credit notes', FileMinus2, notes.length)}
            {viewTab('refunds', 'Refunds', Banknote, refunds.length)}
          </div>
          <div className="flex items-center gap-2 self-end md:self-auto">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setExportOpen(true)}>
              <Download className="size-3.5" /> Export
            </Button>
            <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setPicking(true)} title="New credit note (N)">
              <Plus className="size-3.5" /> New credit note
            </Button>
          </div>
        </div>

        {/* Row 2 · figures */}
        <SummaryStrip
          className="shrink-0 rounded-xl p-3.5"
          isLoading={loadingNotes || loadingRefunds}
          items={[
            {
              label: 'Unused customer credit',
              value: creditLeft,
              sub:
                creditLeft > 0 ? (
                  <button
                    type="button"
                    className="hover:text-foreground hover:underline"
                    onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.delete('tab'); n.set('status', 'open'); return n; }, { replace: true })}
                  >
                    {customersWithCredit} customer{customersWithCredit === 1 ? '' : 's'} · refund it or use it →
                  </button>
                ) : 'Nothing waiting',
              tone: creditLeft > 0 ? 'negative' : 'default',
            },
            { label: 'Credited this month', value: monthNotes.reduce((t, n) => t + n.total_amount, 0), sub: `${monthNotes.length} credit note${monthNotes.length === 1 ? '' : 's'}` },
            { label: 'Refunded this month', value: monthRefunds.reduce((t, r) => t + r.amount, 0), sub: `${monthRefunds.length} refund${monthRefunds.length === 1 ? '' : 's'}` },
          ]}
        />

        {/* Row 3 · table */}
        {view === 'notes' ? (
          <ScrollTableCard
            toolbar={
              <>
                <StatusTabs tabs={NOTE_TABS.map((t) => ({ key: t.key, label: t.label, count: searched.filter(t.test).length }))} value={tab} onChange={(k) => setParam('status', k === 'all' ? null : k)} />
                {searchBox}
              </>
            }
            footer={
              <>
                <span className="text-muted-foreground">Showing {shownNotes.length} of {notes.length}</span>
                <span className="text-muted-foreground">Credit left in view <span className="fin-num font-semibold text-foreground">{cur()} {formatMoney(leftInView)}</span></span>
              </>
            }
          >
            {loadingNotes ? (
              <div className="space-y-2 p-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
            ) : notesError ? (
              <FinanceEmptyState icon={FileMinus2} title="Credit notes could not be loaded" action={{ label: 'Retry', onClick: () => refetchNotes() }} />
            ) : shownNotes.length === 0 ? (
              <FinanceEmptyState
                icon={FileMinus2}
                title={notes.length ? 'Nothing matches' : 'No credit notes yet'}
                description={notes.length ? 'Try another tab or search.' : 'Issue one when a trip is cancelled, a price changes, goods come back, or a customer is owed money.'}
                action={notes.length ? undefined : { label: 'New credit note', onClick: () => setPicking(true) }}
              />
            ) : (
              <table className="w-full min-w-[920px] border-separate border-spacing-0 text-left text-xs">
                <thead>
                  <tr>
                    <th className={th}>Credit note</th>
                    <th className={th}>Customer</th>
                    <th className={th}>Reason</th>
                    <th className={cn(th, 'text-right')}>Credit</th>
                    <th className={cn(th, 'w-40')}>Used / refunded</th>
                    <th className={cn(th, 'text-right')}>Credit left</th>
                    <th className={th}>Status</th>
                    <th className={cn(th, 'w-10')} aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="[&>tr>td]:border-b [&>tr>td]:border-border/60">
                  {shownNotes.map((n) => {
                    const voided = n.status === 'Void';
                    const pct = settledPct(n);
                    return (
                      <tr
                        key={n.id}
                        tabIndex={0}
                        onClick={() => navigate(`/finance/credit-notes/${n.id}`)}
                        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && navigate(`/finance/credit-notes/${n.id}`)}
                        className={cn('group cursor-pointer transition-colors duration-150 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none', voided && 'text-muted-foreground')}
                      >
                        <td className={td}>
                          <p className="fin-num font-semibold text-foreground">{n.ref_id}</p>
                          <p className="whitespace-nowrap text-[11px] text-muted-foreground">{formatDate(n.credit_date)}</p>
                        </td>
                        <td className={cn(td, 'max-w-[220px]')}>
                          <p className="truncate text-foreground" title={n.customer_name ?? ''}>{n.customer_name ?? '—'}</p>
                          <p className="text-[11px] text-muted-foreground">on {n.invoice_ref ?? 'invoice'}</p>
                        </td>
                        <td className={cn(td, 'max-w-[220px]')}><p className="truncate" title={n.reason}>{n.reason}</p></td>
                        <td className={cn(td, 'fin-num text-right font-semibold', voided ? 'line-through' : 'text-foreground')}>{formatMoney(n.total_amount)}</td>
                        <td className={td}>
                          {voided ? <span className="text-muted-foreground">—</span> : (
                            <div className="space-y-1" title={`Used ${formatMoney(n.applied_amount)} · Refunded ${formatMoney(n.refunded_amount)}`}>
                              <Progress value={pct} className="h-1.5 bg-muted" />
                              <p className="text-[11px] text-muted-foreground">{pct}% settled</p>
                            </div>
                          )}
                        </td>
                        <td className={cn(td, 'fin-num text-right', n.remaining_amount > 0.005 && !voided ? cn('font-semibold', TONE_CLASSES.info.fg) : 'text-muted-foreground')}>
                          {voided || n.remaining_amount <= 0.005 ? '—' : formatMoney(n.remaining_amount)}
                        </td>
                        <td className={td}><StatusChip status={creditDisplayStatus(n)} /></td>
                        <td className={cn(td, 'text-right')}>
                          <span className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100">
                            <CreditNoteMenu note={n} flow={flow} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </ScrollTableCard>
        ) : (
          <ScrollTableCard
            toolbar={
              <>
                <p className="text-xs text-muted-foreground">Money paid back to customers out of credit notes.</p>
                {searchBox}
              </>
            }
            footer={
              <>
                <span className="text-muted-foreground">Showing {shownRefunds.length} of {refunds.length}</span>
                <span className="text-muted-foreground">Refunded in view <span className="fin-num font-semibold text-foreground">{cur()} {formatMoney(refundedInView)}</span></span>
              </>
            }
          >
            {loadingRefunds ? (
              <div className="space-y-2 p-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
            ) : refundsError ? (
              <FinanceEmptyState icon={Banknote} title="Refunds could not be loaded" action={{ label: 'Retry', onClick: () => refetchRefunds() }} />
            ) : shownRefunds.length === 0 ? (
              <FinanceEmptyState icon={Banknote} title={refunds.length ? 'Nothing matches' : 'No refunds yet'} description="Refunds are paid from a credit note's unused credit (Refund on the credit note)." />
            ) : (
              <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-xs">
                <thead>
                  <tr>
                    <th className={th}>Refund</th>
                    <th className={th}>Customer</th>
                    <th className={th}>From credit note</th>
                    <th className={th}>Paid from</th>
                    <th className={cn(th, 'text-right')}>Amount</th>
                    <th className={th}>Status</th>
                    <th className={cn(th, 'w-10')} aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="[&>tr>td]:border-b [&>tr>td]:border-border/60">
                  {shownRefunds.map((r) => {
                    const voided = r.status === 'Void';
                    return (
                      <tr key={r.id} onClick={() => navigate(`/finance/credit-notes/${r.credit_note_id}`)} className={cn('group cursor-pointer transition-colors duration-150 hover:bg-muted/50', voided && 'text-muted-foreground')}>
                        <td className={td}>
                          <p className="fin-num font-semibold text-foreground">{r.ref_id}</p>
                          <p className="whitespace-nowrap text-[11px] text-muted-foreground">{formatDate(r.refund_date)}{r.payment_method ? ` · ${r.payment_method}` : ''}</p>
                        </td>
                        <td className={cn(td, 'max-w-[220px]')}><p className="truncate text-foreground">{r.customer_name ?? '—'}</p></td>
                        <td className={td}>
                          <p className="fin-num text-foreground">{r.credit_note_ref}</p>
                          {r.invoice_ref && <p className="text-[11px] text-muted-foreground">on {r.invoice_ref}</p>}
                        </td>
                        <td className={td}>
                          <p className="text-foreground">{r.account_name ?? '—'}</p>
                          {r.reference && <p className="text-[11px] text-muted-foreground">{r.reference}</p>}
                        </td>
                        <td className={cn(td, 'fin-num text-right font-semibold', voided ? 'line-through' : 'text-foreground')}>{formatMoney(r.amount)}</td>
                        <td className={td}><StatusChip status={voided ? 'Void' : 'Paid'} /></td>
                        <td className={cn(td, 'text-right')}>
                          <span className="opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
                            <RowMenu
                              label={`Actions for ${r.ref_id ?? 'refund'}`}
                              items={[
                                { label: 'Open credit note', icon: Eye, onClick: () => navigate(`/finance/credit-notes/${r.credit_note_id}`) },
                                { label: 'Print voucher', icon: Printer, onClick: () => flow.printVoucher(r) },
                                ...(voided ? [] : [{ label: 'Void refund…', icon: XCircle, onClick: () => flow.voidRefund(r), danger: true }]),
                              ]}
                            />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </ScrollTableCard>
        )}
      </div>

      {view === 'notes' ? (
        <ExportModal<CreditNote> isOpen={exportOpen} onClose={() => setExportOpen(false)} title="Export credit notes" fileNamePrefix="credit-notes" columns={noteExport} filteredData={shownNotes} allData={notes} rowDateAccessor={(n) => n.credit_date} />
      ) : (
        <ExportModal<CustomerRefund> isOpen={exportOpen} onClose={() => setExportOpen(false)} title="Export refunds" fileNamePrefix="refunds" columns={refundExport} filteredData={shownRefunds} allData={refunds} rowDateAccessor={(r) => r.refund_date} />
      )}
      <NewCreditNoteSheet open={picking} onOpenChange={setPicking} onPick={(inv) => { setPicking(false); setCreditFor(inv); }} />
      <CreditNoteSheet invoice={creditFor} onOpenChange={(o) => !o && setCreditFor(null)} />
      {flow.sheets}
    </DashboardLayout>
  );
}
