import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, Banknote, Undo2 } from 'lucide-react';
import { toast } from 'sonner';

import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService, type CreditNote, type CustomerRefund } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { ApplyCreditSheet } from './ApplyCreditSheet';
import { RefundSheet } from './RefundSheet';
import { apiError, useCreditRefresh } from './useCreditRefresh';

/** Where a note's credit stands, in one word. */
function creditState(n: CreditNote): { label: string; tone: keyof typeof TONE_CLASSES } {
  if (n.status === 'Void') return { label: 'Void', tone: 'neutral' };
  if (n.remaining_amount > 0.005) return { label: 'Credit left', tone: 'info' };
  if (n.refunded_amount > 0.005) return { label: n.applied_amount > 0.005 ? 'Used & refunded' : 'Refunded', tone: 'positive' };
  return { label: 'Used', tone: 'positive' };
}

/** A two-step button: first click asks, second does it. */
function Confirm({ label, busyLabel, onConfirm, busy }: { label: string; busyLabel: string; onConfirm: () => void; busy: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="text-[11px] text-muted-foreground hover:text-foreground">
        {label}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <button type="button" disabled={busy} onClick={onConfirm} className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', TONE_CLASSES.negative.bg, TONE_CLASSES.negative.fg)}>
        {busy ? busyLabel : `Confirm ${label.toLowerCase()}`}
      </button>
      <button type="button" onClick={() => setAsking(false)} className="text-[11px] text-muted-foreground hover:text-foreground">Keep</button>
    </span>
  );
}

/**
 * Credit notes with where their credit went — taken off invoices, refunded, or still left — and the
 * actions on each: Refund, Use on an invoice, Void; void a refund; take a use back off its invoice.
 * `invoiceId` marks the invoice being looked at, so its own row isn't linked to itself.
 */
export function CreditNoteList({ notes, invoiceId, showCustomer = false }: { notes: CreditNote[]; invoiceId?: string; showCustomer?: boolean }) {
  const refresh = useCreditRefresh();
  const [refundFor, setRefundFor] = useState<CreditNote | null>(null);
  const [applyFor, setApplyFor] = useState<CreditNote | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      refresh();
    } catch (err) {
      toast.error(apiError(err, fail));
    } finally {
      setBusy(null);
    }
  };

  if (!notes.length) return null;
  return (
    <>
      <ul className="divide-y rounded-lg border">
        {notes.map((n) => {
          const voided = n.status === 'Void';
          const st = creditState(n);
          const liveRefunds = n.refunds.filter((r) => r.status === 'Issued');
          return (
            <li key={n.id} className={cn('space-y-1.5 px-3 py-2.5 text-xs', voided && 'text-muted-foreground')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {n.ref_id}
                    <span className="font-normal text-muted-foreground">
                      {' · '}
                      {formatDate(n.credit_date)}
                      {showCustomer && n.customer_name ? ` · ${n.customer_name}` : ''}
                      {n.invoice_id !== invoiceId && n.invoice_ref ? ' · on ' : ''}
                    </span>
                    {n.invoice_id !== invoiceId && n.invoice_ref && (
                      <Link to={`/finance/invoices/${n.invoice_id}`} className="font-normal text-muted-foreground hover:text-foreground hover:underline">{n.invoice_ref}</Link>
                    )}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground" title={n.lines.map((l) => l.description).join(', ')}>{n.reason}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className={cn('fin-num font-semibold', voided ? 'line-through' : TONE_CLASSES.warning.fg)}>−{formatMoney(n.total_amount)}</span>
                  <span className={cn('rounded px-1.5 py-px text-[10px] font-medium', TONE_CLASSES[st.tone].bg, TONE_CLASSES[st.tone].fg)}>{st.label}</span>
                </div>
              </div>

              {!voided && (
                <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px]">
                  <div><p className="text-muted-foreground">Off invoices</p><p className="fin-num font-medium text-foreground">{formatMoney(n.applied_amount)}</p></div>
                  <div><p className="text-muted-foreground">Refunded</p><p className="fin-num font-medium text-foreground">{formatMoney(n.refunded_amount)}</p></div>
                  <div><p className="text-muted-foreground">Credit left</p><p className={cn('fin-num font-semibold', n.remaining_amount > 0.005 ? TONE_CLASSES.info.fg : 'text-foreground')}>{formatMoney(n.remaining_amount)}</p></div>
                </div>
              )}

              {!voided && n.applications.length > 0 && (
                <ul className="space-y-0.5 pl-1 text-[11px]">
                  {n.applications.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <ArrowRightLeft className="size-3" /> Used on{' '}
                        {a.invoice_id === invoiceId ? <span className="text-foreground">this invoice</span> : <Link to={`/finance/invoices/${a.invoice_id}`} className="text-foreground hover:underline">{a.invoice_ref ?? 'invoice'}</Link>}
                        {' · '}{formatDate(a.applied_date)}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="fin-num">{formatMoney(a.amount)}</span>
                        <Confirm
                          label="Remove"
                          busyLabel="Removing…"
                          busy={busy === a.id}
                          onConfirm={() => act(a.id, () => financeService.removeCreditApplication(a.id), `Credit taken back off ${a.invoice_ref ?? 'the invoice'}`, 'Could not remove the credit.')}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {n.refunds.length > 0 && (
                <ul className="space-y-0.5 pl-1 text-[11px]">
                  {n.refunds.map((r: CustomerRefund) => (
                    <li key={r.id} className={cn('flex items-center justify-between gap-2', r.status === 'Void' && 'text-muted-foreground line-through')}>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Banknote className="size-3" /> {r.ref_id} refunded {formatDate(r.refund_date)}
                        {r.account_name ? ` · from ${r.account_name}` : ''}
                        {r.reference ? ` · ${r.reference}` : ''}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="fin-num">{formatMoney(r.amount)}</span>
                        {r.status === 'Issued' && (
                          <Confirm
                            label="Void"
                            busyLabel="Voiding…"
                            busy={busy === r.id}
                            onConfirm={() => act(r.id, () => financeService.voidRefund(r.id), `${r.ref_id} voided; the credit is back`, 'Could not void the refund.')}
                          />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {!voided && (
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  {n.remaining_amount > 0.005 && (
                    <>
                      <button type="button" onClick={() => setRefundFor(n)} className="flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline">
                        <Banknote className="size-3.5" /> Refund SAR {formatMoney(n.remaining_amount)}
                      </button>
                      <button type="button" onClick={() => setApplyFor(n)} className="flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline">
                        <ArrowRightLeft className="size-3.5" /> Use on another invoice
                      </button>
                    </>
                  )}
                  <span className="ml-auto">
                    {liveRefunds.length > 0 ? (
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground" title="Void its refunds first">
                        <Undo2 className="size-3" /> Void its refund to void this note
                      </span>
                    ) : (
                      <Confirm
                        label="Void"
                        busyLabel="Voiding…"
                        busy={busy === n.id}
                        onConfirm={() => act(n.id, () => financeService.voidCreditNote(n.id), `${n.ref_id} voided; invoice balances are back`, 'Could not void the credit note.')}
                      />
                    )}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <RefundSheet note={refundFor} onOpenChange={(o) => !o && setRefundFor(null)} />
      <ApplyCreditSheet target={applyFor ? { note: applyFor } : null} onOpenChange={(o) => !o && setApplyFor(null)} />
    </>
  );
}
