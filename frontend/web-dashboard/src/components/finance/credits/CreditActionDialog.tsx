import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { financeService, type CreditNote, type CreditNoteApplication, type CustomerRefund } from '@/services/financeService';
import { formatMoney } from '@/lib/finance/format';
import { apiError, useCreditRefresh } from './useCreditRefresh';
import { cur } from '@/lib/currency';

/** What the user asked to undo; null = closed. */
export type CreditAction =
  | { kind: 'void-note'; note: CreditNote }
  | { kind: 'void-refund'; refund: CustomerRefund }
  | { kind: 'remove-use'; note: CreditNote; use: CreditNoteApplication }
  | null;

/** The reversing entry: every posted line with its sides swapped. */
function useReversal(journalEntryId: string | null | undefined, enabled: boolean) {
  const { data, isLoading } = useQuery({
    queryKey: ['journalEntries', 'detail', journalEntryId],
    queryFn: () => financeService.getJournalEntryById(journalEntryId!),
    enabled: enabled && Boolean(journalEntryId),
  });
  const lines = ((data?.data?.lines ?? []) as any[]).map((l) => ({ id: l.id, account: l.account, debit: l.credit, credit: l.debit, description: l.description }));
  return { lines, isLoading };
}

/**
 * Confirmations for undoing credit work (design principle 4: always show the accounting consequence,
 * principle 8: no inline two-click confirms). Voids show the reversing entry before anything posts.
 */
export function CreditActionDialog({ action, onClose, onSwitch }: { action: CreditAction; onClose: () => void; onSwitch?: (next: CreditAction) => void }) {
  const refresh = useCreditRefresh();
  const [busy, setBusy] = useState(false);
  const open = action !== null;
  const jeId = action?.kind === 'void-note' ? action.note.journal_entry_id : action?.kind === 'void-refund' ? action.refund.journal_entry_id : null;
  const reversal = useReversal(jeId, open);

  const liveRefunds = action?.kind === 'void-note' ? action.note.refunds.filter((r) => r.status === 'Issued') : [];
  const blocked = liveRefunds.length > 0;

  const run = async () => {
    if (!action || busy || blocked) return;
    setBusy(true);
    try {
      if (action.kind === 'void-note') {
        await financeService.voidCreditNote(action.note.id);
        toast.success(`${action.note.ref_id} voided; invoice balances are back`);
      } else if (action.kind === 'void-refund') {
        await financeService.voidRefund(action.refund.id);
        toast.success(`${action.refund.ref_id} voided; the credit is available again`);
      } else {
        await financeService.removeCreditApplication(action.use.id);
        toast.success(`Credit taken back off ${action.use.invoice_ref ?? 'the invoice'}`);
      }
      refresh();
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'That could not be done.'));
    } finally {
      setBusy(false);
    }
  };

  let title = '';
  let body: React.ReactNode = null;
  let cta = '';
  if (action?.kind === 'void-note') {
    const n = action.note;
    title = `Void ${n.ref_id ?? 'credit note'}?`;
    cta = 'Void credit note';
    body = blocked ? (
      <p>
        It has been refunded ({liveRefunds.map((r) => `${r.ref_id} · ${formatMoney(r.amount)}`).join(', ')}). Void the refund first — the money left your bank, so
        that has to be undone before the credit note can be.
      </p>
    ) : (
      <ul className="list-disc space-y-1 pl-4">
        <li>The revenue and VAT it took back are put back on the books (entry below).</li>
        {n.applications.length > 0 ? (
          <li>
            These invoices owe again:{' '}
            {n.applications.map((a) => `${a.invoice_ref ?? 'invoice'} +${formatMoney(a.amount)}`).join(', ')}.
          </li>
        ) : (
          <li>No invoice balance changes — the credit was not used.</li>
        )}
        {n.zatca_status && <li>ZATCA already has this credit note ({n.zatca_status.toLowerCase()}); voiding it here does not cancel it there.</li>}
      </ul>
    );
  } else if (action?.kind === 'void-refund') {
    const r = action.refund;
    title = `Void refund ${r.ref_id ?? ''}?`.trim();
    cta = 'Void refund';
    body = (
      <p>
        Use this only if the money did not actually go out (a bounced transfer, a cheque not cashed). {cur()} {formatMoney(r.amount)} goes back into{' '}
        {r.account_name ?? 'the bank account'} and becomes unused credit on {r.credit_note_ref ?? 'the credit note'} again.
      </p>
    );
  } else if (action?.kind === 'remove-use') {
    title = `Take the credit back off ${action.use.invoice_ref ?? 'the invoice'}?`;
    cta = 'Take it back';
    body = (
      <p>
        {action.use.invoice_ref ?? 'The invoice'} will owe {cur()} {formatMoney(action.use.amount)} more, and {action.note.ref_id} gets that much unused credit back. Nothing posts to the
        ledger — the credit note already reduced the receivable.
      </p>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-xs text-muted-foreground">{body}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!blocked && jeId && (
          reversal.isLoading ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading the entry…</p>
          ) : reversal.lines.length > 0 ? (
            <JournalLinesTable variant="preview" title="Will post (reversal)" lines={reversal.lines} />
          ) : null
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="h-8 text-xs">Keep it</AlertDialogCancel>
          {blocked && onSwitch && liveRefunds.length === 1 && (
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => onSwitch({ kind: 'void-refund', refund: liveRefunds[0] })}>
              Void {liveRefunds[0].ref_id} first…
            </Button>
          )}
          <Button size="sm" variant="destructive" className="h-8 gap-1.5 text-xs" disabled={busy || blocked} onClick={run}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} {cta}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
