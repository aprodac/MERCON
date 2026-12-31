import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileCheck2, FilePlus2, HandCoins, Pencil, Send, Trash2, Truck, Undo2, XCircle, type LucideIcon } from 'lucide-react';
import type { Invoice, InvoiceRow } from '@mercon/shared-types';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService, type CreditNote, type InvoiceActivity } from '@/services/financeService';
import { dueText, invoiceState, paidShare } from '@/lib/finance/invoices';
import { periodDays, periodMonths, tripsText } from '@/lib/finance/billPeriod';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { InvoiceActions, InvoiceStateChip } from './InvoiceActions';
import { InvoiceTripSheetButton } from './InvoiceTripSheetButton';
import { CreditNoteList, RowMenu } from '@/components/finance/credits/CreditNoteList';
import { ReversePaymentDialog, type PaymentToReverse } from '@/components/finance/payments/ReversePaymentDialog';
import { useCreditWorkflow } from '@/components/finance/credits/useCreditWorkflow';
import type { InvoiceCommand } from './useInvoiceWorkflow';
import { cur } from '@/lib/currency';

const n = (v: number | string | null | undefined) => Number(v ?? 0);

const ACTIVITY: Record<string, { label: string; icon: LucideIcon; tone?: keyof typeof TONE_CLASSES }> = {
  INVOICE_DRAFT_CREATED: { label: 'Draft created', icon: FilePlus2 },
  INVOICE_DRAFT_UPDATED: { label: 'Draft edited', icon: Pencil },
  INVOICE_ISSUED: { label: 'Approved', icon: FileCheck2, tone: 'info' },
  INVOICE_PAYMENT_RECORDED: { label: 'Payment recorded', icon: HandCoins, tone: 'positive' },
  INVOICE_SENT: { label: 'Sent', icon: Send, tone: 'violet' },
  INVOICE_VOIDED: { label: 'Voided', icon: XCircle, tone: 'negative' },
  INVOICE_DRAFT_DELETED: { label: 'Draft deleted', icon: Trash2, tone: 'negative' },
  INVOICE_PAYMENT_REVERSED: { label: 'Payment reversed', icon: Undo2, tone: 'negative' },
};
const CHANNEL: Record<string, string> = { whatsapp: 'by WhatsApp', email: 'by email', copy: 'message copied', download: 'PDF downloaded', print: 'printed' };

export const invoiceDetailKey = (id: string) => ['invoices', 'detail', id];

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <div className="truncate text-xs font-medium text-foreground">{children}</div>
    </div>
  );
}

function ActivityList({ id }: { id: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['invoices', 'activity', id], queryFn: () => financeService.getInvoiceActivity(id) });
  const items: InvoiceActivity[] = data?.data ?? [];
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (items.length === 0) return <p className="py-6 text-center text-xs text-muted-foreground">No activity recorded yet.</p>;
  return (
    <ol className="space-y-3">
      {items.map((a) => {
        const meta = ACTIVITY[a.action] ?? { label: a.action.replace(/_/g, ' ').toLowerCase(), icon: FilePlus2 };
        const tone = meta.tone ? TONE_CLASSES[meta.tone] : null;
        return (
          <li key={a.id} className="flex gap-3 text-xs">
            <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border', tone ? cn(tone.bg, tone.fg, tone.border) : 'bg-muted text-muted-foreground')}>
              <meta.icon className="size-3.5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="font-medium text-foreground">
                {meta.label}
                {a.details.channel && <span className="font-normal text-muted-foreground"> {CHANNEL[a.details.channel] ?? a.details.channel}</span>}
                {(a.action === 'INVOICE_PAYMENT_RECORDED' || a.action === 'INVOICE_PAYMENT_REVERSED') && a.details.amount !== undefined && <span className="fin-num font-normal"> · {cur()} {formatMoney(a.details.amount)}</span>}
              </p>
              {a.action === 'INVOICE_PAYMENT_REVERSED' && a.details.reason && <p className="text-[11px] text-foreground">“{a.details.reason}”{a.details.reversal_entry ? ` · ${a.details.reversal_entry}` : ''}</p>}
              <p className="text-[11px] text-muted-foreground">
                {formatDate(a.at)} {new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {a.by && ` · ${a.by}`}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Credit notes on this invoice, and credit from the customer's other notes used on it — each with
 * Refund / Use on another invoice / Void. An invoice that still owes shows the customer's unused credit.
 */
function CreditNotes({ invoice, canTakeCredit }: { invoice: Invoice; canTakeCredit: boolean }) {
  const { data } = useQuery({ queryKey: ['credit-notes', 'customer', invoice.customerId], queryFn: () => financeService.getCreditNotes({ customer_id: invoice.customerId }) });
  const flow = useCreditWorkflow();
  const all: CreditNote[] = data ?? [];
  const own = all.filter((x) => x.invoice_id === invoice.id);
  const usedHere = all.filter((x) => x.invoice_id !== invoice.id && x.status === 'Issued' && x.applications.some((a) => a.invoice_id === invoice.id));
  const available = all.filter((x) => x.status === 'Issued').reduce((t, x) => t + Number(x.remaining_amount), 0);
  if (!own.length && !usedHere.length && !(canTakeCredit && available > 0.005)) return null;
  return (
    <div className="space-y-2">
      {canTakeCredit && available > 0.005 && (
        <div className={cn('flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs', TONE_CLASSES.info.bg, TONE_CLASSES.info.border)}>
          <span className={TONE_CLASSES.info.fg}>
            {invoice.customer?.name ?? 'This customer'} has <span className="fin-num font-semibold">{cur()} {formatMoney(available)}</span> of unused credit.
          </span>
          <button type="button" onClick={() => flow.useOnInvoice(invoice)} className={cn('shrink-0 rounded-md px-2 py-1 text-[11px] font-medium hover:underline', TONE_CLASSES.info.fg)}>
            Use on this invoice
          </button>
        </div>
      )}
      {own.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Credit notes</p>
          <CreditNoteList notes={own} invoiceId={invoice.id} flow={flow} />
        </div>
      )}
      {usedHere.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Credit from other credit notes</p>
          <CreditNoteList notes={usedHere} invoiceId={invoice.id} flow={flow} />
        </div>
      )}
      {flow.sheets}
    </div>
  );
}

function TripLink({ trip }: { trip: InvoiceRow['trips'][number] }) {
  return (
    <Link to={`/trips/${trip.id}`} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline">
      <Truck className="size-3" /> {trip.ref}
      {trip.day && ` · ${formatDate(trip.day)}`}
    </Link>
  );
}

/**
 * One invoice: who and how much, what to do next, then Details / Payments / Activity / Accounting.
 * Used in the list's side panel and on the invoice page.
 */
export function InvoiceRecord({
  id,
  today,
  run,
  busy,
  headerExtra,
}: {
  id: string;
  today: string;
  run: (command: InvoiceCommand, invoice: Invoice) => void;
  busy?: boolean;
  /** e.g. an "Open full page" link in the side panel. */
  headerExtra?: ReactNode;
}) {
  const { data, isLoading, isError } = useQuery({ queryKey: invoiceDetailKey(id), queryFn: () => financeService.getInvoiceById(id) });
  const inv: Invoice | undefined = data?.data;
  const [reversing, setReversing] = useState<PaymentToReverse | null>(null);

  if (isLoading) {
    return (
      <div className="space-y-3 p-5">
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
      </div>
    );
  }
  if (isError || !inv) return <p className="p-8 text-center text-xs text-muted-foreground">This invoice could not be loaded.</p>;

  const state = invoiceState(inv, today);
  const paid = paidShare(inv);
  const payments = inv.payments ?? [];
  const lines = inv.lines ?? [];
  const je = inv.journalEntry;
  const overdue = state === 'overdue';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="fin-num text-base font-semibold">{inv.ref_id ?? inv.id.slice(0, 8)}</h2>
          <InvoiceStateChip invoice={inv} today={today} />
          <span className={cn('text-xs', overdue ? TONE_CLASSES.negative.fg : 'text-muted-foreground')}>{dueText(inv, today)}</span>
          <span className="ml-auto">{headerExtra}</span>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link to={`/customers/${inv.customerId}`} className="text-sm font-medium text-foreground hover:underline">{inv.customer?.name}</Link>
            {periodMonths(inv) && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{periodMonths(inv)}</span> · trips {periodDays(inv)} · {tripsText(inv.trip_count ?? 0)}
              </p>
            )}
            <p className="fin-num text-xl font-semibold leading-tight">
              <span className="mr-1 text-xs font-medium text-muted-foreground">{cur()}</span>
              {formatMoney(state === 'paid' || state === 'draft' || state === 'void' ? inv.total_amount : inv.balance_due)}
              {(state === 'part_paid' || (overdue && paid > 0)) && <span className="ml-1.5 text-xs font-normal text-muted-foreground">left of {formatMoney(inv.total_amount)}</span>}
            </p>
            {n(inv.total_amount) > 0 && state !== 'draft' && state !== 'void' && (
              <div className="mt-1.5 h-1.5 w-48 overflow-hidden rounded-full bg-muted" title={`${paid.toFixed(0)}% paid`}>
                <div className={cn('h-full rounded-full', TONE_CLASSES.positive.dot)} style={{ width: `${paid}%` }} />
              </div>
            )}
          </div>
          <InvoiceActions invoice={inv} today={today} run={run} busy={busy} />
        </div>
      </div>

      <Tabs defaultValue="details" className="flex min-h-0 flex-1 flex-col gap-0">
        <TabsList className="mx-5 mt-3 h-8 w-fit">
          <TabsTrigger value="details" className="text-xs">Details</TabsTrigger>
          <TabsTrigger value="payments" className="text-xs">Payments{n(inv.credited_amount) > 0 ? ' & credits' : ''} {payments.length > 0 && <span className="ml-1 text-muted-foreground">{payments.length}</span>}</TabsTrigger>
          <TabsTrigger value="activity" className="text-xs">Activity</TabsTrigger>
          <TabsTrigger value="accounting" className="text-xs">Accounting</TabsTrigger>
        </TabsList>

        <div className="table-container min-h-0 flex-1 overflow-y-auto p-5">
          <TabsContent value="details" className="mt-0 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Info label="Invoice date">{formatDate(inv.invoice_date)}</Info>
              <Info label="Due date">{inv.due_date ? formatDate(inv.due_date) : '—'}</Info>
              <Info label="Terms">{inv.customer?.payment_terms || '—'}</Info>
              <Info label="VAT rate">{n(inv.tax_rate)}%</Info>
              {inv.trips_from && <Info label="First trip">{formatDate(inv.trips_from)}</Info>}
              {inv.trips_to && <Info label="Last trip">{formatDate(inv.trips_to)}</Info>}
              {inv.po_number && <Info label="PO number">{inv.po_number}</Info>}
            </div>
            {lines.some((l) => l.tripId) && (
              <div className="flex justify-end">
                <InvoiceTripSheetButton invoiceId={inv.id} customerId={inv.customerId} customerName={inv.customer?.name ?? 'this customer'} />
              </div>
            )}
            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Rate</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {/* The rows of the printed invoice, with the trips behind each one */}
                  {(inv.rows ?? []).map((r, i) => (
                    <tr key={i} className="border-b border-border/60 last:border-0">
                      <td className="px-3 py-2">
                        <p className="text-foreground">{r.description}</p>
                        {r.awb && <p className="text-[11px] text-muted-foreground">{r.awb}</p>}
                        {r.trips.length > 1 && !r.charge ? (
                          <details className="mt-0.5 text-[11px] text-muted-foreground">
                            <summary className="w-fit cursor-pointer hover:text-foreground">{r.trips.length} trips</summary>
                            <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
                              {r.trips.map((t) => (
                                <li key={t.id}><TripLink trip={t} /></li>
                              ))}
                            </ul>
                          </details>
                        ) : r.trips[0] ? <p className="mt-0.5"><TripLink trip={r.trips[0]} /></p> : null}
                      </td>
                      <td className="fin-num px-3 py-2 text-right align-top">{r.quantity}</td>
                      <td className="fin-num px-3 py-2 text-right align-top">{formatMoney(r.rate)}</td>
                      <td className="fin-num px-3 py-2 text-right align-top text-foreground">{formatMoney(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto w-full max-w-64 space-y-1 text-xs">
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="fin-num">{formatMoney(inv.subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">VAT {n(inv.tax_rate)}%</dt><dd className="fin-num">{formatMoney(inv.tax_amount)}</dd></div>
              <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd className="fin-num">{formatMoney(inv.total_amount)}</dd></div>
              {n(inv.paid_amount) > 0 && (
                <div className={cn('flex justify-between', TONE_CLASSES.positive.fg)}><dt>Paid</dt><dd className="fin-num">−{formatMoney(inv.paid_amount)}</dd></div>
              )}
              {n(inv.credited_amount) > 0 && (
                <div className={cn('flex justify-between', TONE_CLASSES.warning.fg)}><dt>Credited</dt><dd className="fin-num">−{formatMoney(inv.credited_amount)}</dd></div>
              )}
              {state !== 'draft' && state !== 'void' && (
                <div className={cn('flex justify-between font-semibold', overdue && TONE_CLASSES.negative.fg)}><dt>Balance due</dt><dd className="fin-num">{formatMoney(inv.balance_due)}</dd></div>
              )}
            </dl>
          </TabsContent>

          <TabsContent value="payments" className="mt-0 space-y-3">
            <ReversePaymentDialog payment={reversing} onClose={() => setReversing(null)} />
            <CreditNotes invoice={inv} canTakeCredit={state === 'unpaid' || state === 'part_paid' || state === 'overdue'} />
            {payments.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {state === 'draft' ? 'Approve the invoice before recording payments.' : 'No payments recorded yet.'}
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {payments.map((p: any) => (
                  <li key={p.id} className="group flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <div>
                      <p className="font-medium text-foreground">{formatDate(p.payment_date)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {[p.payment_method, p.reference, p.account ? `into ${p.account.name}` : null].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="flex items-center gap-1">
                      <span className={cn('fin-num font-semibold', TONE_CLASSES.positive.fg)}>{formatMoney(p.amount)}</span>
                      {state !== 'void' && (
                        <RowMenu
                          label={`Actions for payment of ${formatMoney(p.amount)}`}
                          items={[{
                            label: 'Reverse payment…',
                            icon: Undo2,
                            danger: true,
                            onClick: () => setReversing({
                              kind: 'invoice', id: p.id, amount: p.amount, payment_date: p.payment_date, payment_method: p.payment_method, reference: p.reference,
                              account: p.account?.name ?? null, journalEntryId: p.journalEntryId ?? null, docRef: inv.ref_id ?? 'the invoice', docBalance: inv.balance_due,
                            }),
                          }]}
                        />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="activity" className="mt-0">
            <ActivityList id={inv.id} />
          </TabsContent>

          <TabsContent value="accounting" className="mt-0 space-y-2">
            {je ? (
              <>
                <JournalLinesTable variant="posted" title={`Posted when issued · ${formatDate(je.entry_date)}`} lines={je.lines as any} />
                <Link to={`/finance/journal-entries/${je.id}`} className="inline-block text-xs font-medium text-foreground hover:underline">
                  Open journal entry {je.ref_id ?? ''} →
                </Link>
              </>
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nothing posted yet. Issuing posts the invoice to the ledger; the journal entry shows up here.
              </p>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
