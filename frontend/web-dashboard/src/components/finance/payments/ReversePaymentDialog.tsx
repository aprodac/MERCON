import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { apiError } from '@/components/finance/credits/useCreditRefresh';
import { financeService } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

export const REVERSAL_REASONS = ['Wrong invoice', 'Wrong amount', 'Recorded twice', 'Transfer bounced', 'Cheque returned'] as const;

export interface PaymentToReverse {
  kind: 'invoice' | 'bill';
  id: string;
  amount: number | string;
  payment_date: string;
  payment_method?: string | null;
  reference?: string | null;
  account?: string | null;
  journalEntryId?: string | null;
  docRef: string;
  /** The document's balance today, to say what it will owe after. */
  docBalance: number | string;
}

/**
 * Undo a payment recorded by mistake (roadmap 1.2). Shows what it does before it does it: the
 * reversing entry, and what the invoice or bill will owe again. Needs a reason, which goes to the
 * document's activity with the payment's details.
 */
export function ReversePaymentDialog({ payment, onClose, onDone }: { payment: PaymentToReverse | null; onClose: () => void; onDone?: () => void }) {
  const queryClient = useQueryClient();
  const open = payment !== null;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setReason('');
  }, [open, payment?.id]);

  const { data: jeRes, isLoading } = useQuery({
    queryKey: ['journalEntries', 'detail', payment?.journalEntryId],
    queryFn: () => financeService.getJournalEntryById(payment!.journalEntryId!),
    enabled: open && Boolean(payment?.journalEntryId),
  });
  const reversal = ((jeRes?.data?.lines ?? []) as any[]).map((l) => ({ id: l.id, account: l.account, debit: l.credit, credit: l.debit }));
  const amount = Number(payment?.amount ?? 0);
  const owesAfter = Number(payment?.docBalance ?? 0) + amount;
  const ok = reason.trim().length >= 3;

  const run = async () => {
    if (!payment || busy || !ok) return;
    setBusy(true);
    try {
      if (payment.kind === 'invoice') await financeService.reverseInvoicePayment(payment.id, reason.trim());
      else await financeService.reverseBillPayment(payment.id, reason.trim());
      toast.success(`Payment of ${cur()} ${formatMoney(amount)} reversed; ${payment.docRef} owes ${formatMoney(owesAfter)} again`);
      ['invoices', 'bills', 'finance-reports', 'journalEntries', 'bank-accounts', 'credit-notes'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      onDone?.();
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'The payment could not be reversed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">Reverse this payment on {payment?.docRef}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-xs text-muted-foreground">
              <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-foreground">
                <span>
                  {payment && formatDate(payment.payment_date)}
                  <span className="text-muted-foreground">
                    {[payment?.payment_method, payment?.reference, payment?.account ? `${payment.kind === 'invoice' ? 'into' : 'from'} ${payment.account}` : null].filter(Boolean).map((x) => ` · ${x}`).join('')}
                  </span>
                </span>
                <span className="fin-num font-semibold">{cur()} {formatMoney(amount)}</span>
              </div>
              <p>
                For a payment entered by mistake or one that never arrived. The entry is reversed (both stay in the ledger), the payment comes off, and{' '}
                <span className="font-medium text-foreground">{payment?.docRef} owes {cur()} {formatMoney(owesAfter)}</span> again.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-1">
          <Label htmlFor="rev-reason" className="text-[11px] text-muted-foreground">Reason (kept in the activity)</Label>
          <Input id="rev-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Why is it reversed?" className="h-9 text-sm" />
          <div className="flex flex-wrap gap-1 pt-0.5">
            {REVERSAL_REASONS.map((r) => (
              <button key={r} type="button" onClick={() => setReason(r)} className={cn('rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground', reason === r && 'bg-muted text-foreground')}>
                {r}
              </button>
            ))}
          </div>
        </div>

        {payment?.journalEntryId &&
          (isLoading ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading the entry…</p>
          ) : reversal.length > 0 ? (
            <JournalLinesTable variant="preview" title="Will post (reversal)" lines={reversal} />
          ) : null)}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="h-8 text-xs">Keep it</AlertDialogCancel>
          <Button size="sm" variant="destructive" className="h-8 gap-1.5 text-xs" disabled={busy || !ok} onClick={run}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} Reverse payment
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
