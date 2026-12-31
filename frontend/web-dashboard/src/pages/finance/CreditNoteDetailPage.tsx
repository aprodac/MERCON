import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Banknote, FileMinus2, Printer, Undo2, XCircle } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip } from '@/components/ui/chip';
import { ActivityTimeline, BalanceHeroCard, DocStatusBar, FinanceEmptyState, SidePanelTabs } from '@/components/finance/kit';
import type { ActivityItem } from '@/components/finance/kit';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { RowMenu } from '@/components/finance/credits/CreditNoteList';
import { CreditNoteMenu } from '@/components/finance/credits/CreditNoteMenu';
import { useCreditWorkflow } from '@/components/finance/credits/useCreditWorkflow';
import { StatusChip } from '@/lib/finance/chips';
import { creditDisplayStatus, creditSteps, settledPct } from '@/lib/finance/credits';
import { financeService, type CreditNote } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

const th = 'px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground';

/** Timeline from the note's own data: issued, each use, each refund, voids. Newest first. */
function timeline(n: CreditNote): ActivityItem[] {
  const items: (ActivityItem & { sort: string })[] = [
    { id: 'issued', title: `Issued for ${cur()} ${formatMoney(n.total_amount)}`, meta: `${n.reason}${n.invoice_ref ? ` · on ${n.invoice_ref}` : ''}`, at: n.credit_date, tone: 'brand', sort: `${n.credit_date}0` },
    ...n.applications.map((a) => ({ id: a.id, title: `Used on ${a.invoice_ref ?? 'invoice'}`, meta: `${cur()} ${formatMoney(a.amount)}`, at: a.applied_date, tone: 'positive' as const, sort: `${a.applied_date}1` })),
    ...n.refunds.flatMap((r) => [
      { id: r.id, title: `Refunded ${r.ref_id ?? ''}`.trim(), meta: `${cur()} ${formatMoney(r.amount)}${r.account_name ? ` from ${r.account_name}` : ''}${r.reference ? ` · ${r.reference}` : ''}`, at: r.refund_date, tone: 'positive' as const, sort: `${r.refund_date}2` },
      ...(r.status === 'Void' && r.voided_at ? [{ id: `${r.id}-v`, title: `Refund ${r.ref_id ?? ''} voided`, meta: 'The credit was available again', at: r.voided_at, tone: 'negative' as const, sort: `${r.voided_at}3` }] : []),
    ]),
    ...(n.status === 'Void' && n.voided_at ? [{ id: 'void', title: 'Credit note voided', meta: 'Revenue and VAT put back; invoice balances restored', at: n.voided_at, tone: 'negative' as const, sort: `${n.voided_at}4` }] : []),
  ];
  return items.sort((a, b) => b.sort.localeCompare(a.sort)).map(({ sort: _s, ...i }) => i);
}

/**
 * One credit note (sales return): where its credit went — taken off invoices, refunded, or still
 * left — with Refund / Use on invoices / Void, the posted entry and a timeline.
 */
export default function CreditNoteDetailPage() {
  const { id = '' } = useParams();
  const flow = useCreditWorkflow();
  const [side, setSide] = useState<'journal' | 'timeline'>('journal');
  const { data: note, isLoading, isError, refetch } = useQuery({ queryKey: ['credit-notes', 'detail', id], queryFn: () => financeService.getCreditNote(id) });
  const { data: jeRes } = useQuery({
    queryKey: ['journalEntries', 'detail', note?.journal_entry_id],
    queryFn: () => financeService.getJournalEntryById(note!.journal_entry_id!),
    enabled: Boolean(note?.journal_entry_id),
  });
  const je = jeRes?.data;

  if (isLoading) {
    return (
      <DashboardLayout active="finance" backTo="/finance/credit-notes" backLabel="Credit notes" title="Credit note">
        <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="h-80 rounded-xl" />
            <Skeleton className="h-80 rounded-xl" />
          </div>
        </div>
      </DashboardLayout>
    );
  }
  if (isError || !note) {
    return (
      <DashboardLayout active="finance" backTo="/finance/credit-notes" backLabel="Credit notes" title="Credit note">
        <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4">
          <FinanceEmptyState icon={FileMinus2} title="This credit note could not be loaded" description="It may have been removed, or the connection dropped." action={{ label: 'Retry', onClick: () => refetch() }} />
        </div>
      </DashboardLayout>
    );
  }

  const live = note.status === 'Issued';
  const left = note.remaining_amount > 0.005;
  const { steps, current } = creditSteps(note);
  const own = note.applications.filter((a) => a.invoice_id === note.invoice_id);
  const elsewhere = note.applications.filter((a) => a.invoice_id !== note.invoice_id);

  return (
    <DashboardLayout active="finance" backTo="/finance/credit-notes" backLabel="Credit notes" title={`Credit note ${note.ref_id ?? ''}`.trim()}>
      <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4 animate-fade-in">
        {/* Identity + actions */}
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="fin-num text-xl font-semibold">{note.ref_id}</h2>
              <StatusChip status={creditDisplayStatus(note)} />
              {note.zatca_status && <Chip tone={note.zatca_status === 'REJECTED' ? 'negative' : 'teal'} size="sm">ZATCA {note.zatca_status.toLowerCase()}</Chip>}
            </div>
            <p className="text-xs text-muted-foreground">
              <Link to={`/customers/${note.customer_id}`} className="font-medium text-foreground hover:underline">{note.customer_name ?? 'Customer'}</Link>
              {' · '}on <Link to={`/finance/invoices/${note.invoice_id}`} className="text-foreground hover:underline">{note.invoice_ref ?? 'invoice'}</Link>
              {' · '}{formatDate(note.credit_date)} · {note.reason}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => flow.printNote(note)}>
              <Printer className="size-3.5" /> Print or PDF
            </Button>
            {live && left && (
              <>
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => flow.useOnInvoices(note)}>
                  <ArrowRightLeft className="size-3.5" /> Use on invoices
                </Button>
                <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => flow.refund(note)}>
                  <Banknote className="size-3.5" /> Refund {formatMoney(note.remaining_amount)}
                </Button>
              </>
            )}
            <CreditNoteMenu note={note} flow={flow} hideOpen />
          </div>
        </div>

        <DocStatusBar steps={steps} current={current} voided={note.status === 'Void'} />

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-3">
            {/* What was credited */}
            <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
              <div className="flex items-center justify-between border-b px-4 py-2.5">
                <h3 className="text-[15px] font-semibold">What was credited</h3>
                <span className="text-xs text-muted-foreground">{cur()}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead className="border-b bg-muted/40">
                    <tr>
                      <th className={th}>Item</th>
                      <th className={cn(th, 'text-right')}>Before VAT</th>
                      <th className={cn(th, 'text-right')}>VAT</th>
                      <th className={cn(th, 'text-right')}>Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {note.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 text-foreground">{l.description}</td>
                        <td className="fin-num px-3 py-2 text-right">{formatMoney(l.amount)}</td>
                        <td className="fin-num px-3 py-2 text-right text-muted-foreground">{formatMoney(l.tax_amount ?? 0)} <span className="text-[10px]">({Number(l.tax_rate)}%)</span></td>
                        <td className="fin-num px-3 py-2 text-right font-medium">{formatMoney(Number(l.amount) + Number(l.tax_amount ?? 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t">
                    <tr><td className="px-3 pt-2 text-muted-foreground">Before VAT</td><td colSpan={3} className="fin-num px-3 pt-2 text-right">{formatMoney(note.subtotal)}</td></tr>
                    <tr><td className="px-3 text-muted-foreground">VAT</td><td colSpan={3} className="fin-num px-3 text-right">{formatMoney(note.tax_amount)}</td></tr>
                    <tr><td className="px-3 pb-2.5 pt-1 text-sm font-semibold">Credit</td><td colSpan={3} className={cn('fin-num px-3 pb-2.5 pt-1 text-right text-sm font-semibold', note.status === 'Void' && 'line-through')}>{cur()} {formatMoney(note.total_amount)}</td></tr>
                  </tfoot>
                </table>
              </div>
            </section>

            {/* Where the credit went */}
            <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
              <div className="flex items-center justify-between border-b px-4 py-2.5">
                <h3 className="text-[15px] font-semibold">Where the credit went</h3>
                {note.status === 'Void' && <span className="text-xs text-muted-foreground">Voided {note.voided_at ? formatDate(note.voided_at) : ''} — nothing applies any more</span>}
              </div>
              <ul className="divide-y divide-border/60 text-xs">
                {[...own.map((a) => ({ a, own: true })), ...elsewhere.map((a) => ({ a, own: false }))].map(({ a, own: isOwn }) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md', TONE_CLASSES.positive.bg, TONE_CLASSES.positive.fg)}><ArrowRightLeft className="size-3.5" /></span>
                      <span className="min-w-0">
                        <span className="block text-foreground">
                          {isOwn ? 'Taken off' : 'Used on'} <Link to={`/finance/invoices/${a.invoice_id}`} className="font-medium hover:underline">{a.invoice_ref ?? 'invoice'}</Link>
                        </span>
                        <span className="block text-[11px] text-muted-foreground">{formatDate(a.applied_date)}{isOwn ? ' · what that invoice still owed' : ''}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="fin-num font-medium">{formatMoney(a.amount)}</span>
                      {live && <RowMenu label={`Actions for ${a.invoice_ref ?? 'invoice'}`} items={[{ label: 'Take credit back…', icon: Undo2, onClick: () => flow.removeUse(note, a), danger: true }]} />}
                    </span>
                  </li>
                ))}
                {note.refunds.map((r) => {
                  const rVoid = r.status === 'Void';
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <span className={cn('flex min-w-0 items-center gap-2', rVoid && 'opacity-60')}>
                        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md', rVoid ? 'bg-muted text-muted-foreground' : cn(TONE_CLASSES.negative.bg, TONE_CLASSES.negative.fg))}><Banknote className="size-3.5" /></span>
                        <span className="min-w-0">
                          <span className={cn('block text-foreground', rVoid && 'line-through')}>Refunded <span className="fin-num font-medium">{r.ref_id}</span>{rVoid && ' · void'}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {formatDate(r.refund_date)}{r.account_name ? ` · from ${r.account_name}` : ''}{r.payment_method ? ` · ${r.payment_method}` : ''}{r.reference ? ` · ${r.reference}` : ''}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1">
                        <span className={cn('fin-num font-medium', rVoid && 'line-through opacity-60')}>{formatMoney(r.amount)}</span>
                        <RowMenu
                          label={`Actions for refund ${r.ref_id ?? ''}`}
                          items={[
                            { label: 'Print voucher', icon: Printer, onClick: () => flow.printVoucher(r) },
                            ...(rVoid ? [] : [{ label: 'Void refund…', icon: XCircle, onClick: () => flow.voidRefund(r), danger: true }]),
                          ]}
                        />
                      </span>
                    </li>
                  );
                })}
                {live && (
                  <li className={cn('flex items-center justify-between gap-3 px-4 py-2.5', left && 'bg-muted/40')}>
                    <span className="flex items-center gap-2">
                      <span className={cn('flex size-7 items-center justify-center rounded-md', left ? cn(TONE_CLASSES.info.bg, TONE_CLASSES.info.fg) : 'bg-muted text-muted-foreground')}><FileMinus2 className="size-3.5" /></span>
                      <span>
                        <span className="block font-medium text-foreground">Credit left</span>
                        <span className="block text-[11px] text-muted-foreground">{left ? 'Refund it or use it on another invoice of this customer' : 'Nothing left — fully settled'}</span>
                      </span>
                    </span>
                    <span className={cn('fin-num font-semibold', left ? TONE_CLASSES.info.fg : 'text-muted-foreground')}>{formatMoney(note.remaining_amount)}</span>
                  </li>
                )}
              </ul>
            </section>
          </div>

          <aside className="space-y-3">
            <BalanceHeroCard
              label={note.status === 'Void' ? 'Voided' : 'Credit left'}
              amount={note.status === 'Void' ? 0 : note.remaining_amount}
              appliedPct={settledPct(note)}
              appliedAmount={note.applied_amount + note.refunded_amount}
              totalAmount={note.total_amount}
              footerLeft={`Used ${formatMoney(note.applied_amount)} · Refunded ${formatMoney(note.refunded_amount)}`}
              footerRight={`${settledPct(note)}% settled`}
            />
            <SidePanelTabs
              tabs={[{ key: 'journal', label: 'Journal' }, { key: 'timeline', label: 'Timeline', badge: timeline(note).length }]}
              value={side}
              onChange={(k) => setSide(k as 'journal' | 'timeline')}
            >
              {side === 'journal' ? (
                je ? (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Posted when issued · {formatDate(je.entry_date)}</p>
                    <ul className="divide-y divide-border/60 rounded-lg border text-xs">
                      {((je.lines ?? []) as any[]).map((l) => {
                        const dr = Number(l.debit) > 0;
                        return (
                          <li key={l.id} className={cn('flex items-center justify-between gap-3 px-3 py-2', !dr && 'pl-6')}>
                            <span className="min-w-0">
                              <span className="block truncate text-foreground" title={l.account?.name}>{l.account?.name ?? 'Account'}</span>
                              <span className="block truncate text-[11px] text-muted-foreground" title={l.account?.account_code}>{l.account?.account_code}</span>
                            </span>
                            <span className={cn('fin-num shrink-0 font-medium', dr ? TONE_CLASSES.positive.fg : TONE_CLASSES.negative.fg)}>
                              {dr ? 'Dr' : 'Cr'} {formatMoney(dr ? l.debit : l.credit)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <Link to={`/finance/journal-entries/${je.id}`} className="inline-block text-xs font-medium text-foreground hover:underline">Open {je.ref_id ?? 'journal entry'} →</Link>
                    {note.refunds.some((r) => r.journal_entry_id) && (
                      <ul className="space-y-0.5 border-t pt-2 text-xs">
                        {note.refunds.filter((r) => r.journal_entry_id).map((r) => (
                          <li key={r.id}>
                            <Link to={`/finance/journal-entries/${r.journal_entry_id}`} className="text-muted-foreground hover:text-foreground hover:underline">Refund {r.ref_id}: Dr receivable · Cr {r.account_name ?? 'bank'} →</Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-muted-foreground">No journal entry linked.</p>
                )
              ) : (
                <ActivityTimeline items={timeline(note)} />
              )}
            </SidePanelTabs>
          </aside>
        </div>
      </div>
      {flow.sheets}
    </DashboardLayout>
  );
}
