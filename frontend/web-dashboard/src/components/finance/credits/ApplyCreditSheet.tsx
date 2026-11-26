import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Invoice } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService, type CreditNote } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { apiError, useCreditRefresh } from './useCreditRefresh';

const r2 = (n: number) => Math.round(n * 100) / 100;

interface Choice {
  id: string;
  title: string;
  sub: string;
  available: number;
}

/**
 * Use customer credit on an open invoice of the same customer. Start from a credit note (pick the
 * invoice) or from an invoice (pick the credit note). No journal entry: the note already credited
 * the receivable; this only says which invoice it settles.
 */
export function ApplyCreditSheet({
  target,
  onOpenChange,
}: {
  target: { note: CreditNote } | { invoice: Invoice } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const open = target !== null;
  const fromNote = target && 'note' in target ? target.note : null;
  const fromInvoice = target && 'invoice' in target ? target.invoice : null;
  const customerId = fromNote?.customer_id ?? fromInvoice?.customerId ?? '';
  const refresh = useCreditRefresh();

  const { data: invoicesRes, isLoading: loadingInvoices } = useQuery({
    queryKey: ['invoices', 'unpaid', customerId],
    queryFn: () => financeService.getInvoices({ customer_id: customerId, status: 'unpaid', per_page: 200 }),
    enabled: open && Boolean(fromNote) && Boolean(customerId),
  });
  const { data: notes, isLoading: loadingNotes } = useQuery({
    queryKey: ['credit-notes', 'open', customerId],
    queryFn: () => financeService.getCreditNotes({ customer_id: customerId, open_credit: 1 }),
    enabled: open && Boolean(fromInvoice) && Boolean(customerId),
  });

  const choices: Choice[] = useMemo(() => {
    if (fromNote) {
      return ((invoicesRes?.data ?? []) as Invoice[])
        .filter((i) => Number(i.balance_due) > 0.005)
        .map((i) => ({ id: i.id, title: i.ref_id ?? 'Invoice', sub: `${formatDate(i.invoice_date)}${i.due_date ? ` · due ${formatDate(i.due_date)}` : ''}`, available: Number(i.balance_due) }));
    }
    return (notes ?? []).map((n) => ({ id: n.id, title: n.ref_id ?? 'Credit note', sub: `${formatDate(n.credit_date)} · ${n.reason}${n.invoice_ref ? ` · from ${n.invoice_ref}` : ''}`, available: Number(n.remaining_amount) }));
  }, [fromNote, invoicesRes, notes]);

  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);

  const creditLeft = fromNote ? Number(fromNote.remaining_amount) : 0;
  const owed = fromInvoice ? Number(fromInvoice.balance_due) : 0;
  const chosen = choices.find((c) => c.id === pick);
  const max = chosen ? r2(Math.min(chosen.available, fromNote ? creditLeft : owed)) : 0;

  useEffect(() => {
    if (!open) return;
    setPick('');
    setAmount('');
    setDate(todayIso());
  }, [open, fromNote?.id, fromInvoice?.id]);
  useEffect(() => {
    if (open && !pick && choices.length) setPick(choices[0].id);
  }, [open, choices, pick]);
  useEffect(() => {
    if (chosen) setAmount(String(max));
  }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = r2(Number(amount) || 0);
  const problem = !chosen ? null : !(value > 0) ? 'Enter the amount to use.' : value - max > 0.005 ? `At most ${formatMoney(max)} can be used here.` : null;

  const save = async () => {
    if (!chosen || problem || saving) return;
    setSaving(true);
    try {
      const noteId = fromNote ? fromNote.id : chosen.id;
      const invoiceId = fromNote ? chosen.id : fromInvoice!.id;
      await financeService.applyCreditNote(noteId, { invoice_id: invoiceId, amount: value, applied_date: date });
      toast.success(`SAR ${formatMoney(value)} of credit used on ${fromNote ? chosen.title : fromInvoice?.ref_id ?? 'the invoice'}`);
      refresh();
      onOpenChange(false);
    } catch (err) {
      toast.error(apiError(err, 'The credit could not be used.'));
    } finally {
      setSaving(false);
    }
  };

  const loading = fromNote ? loadingInvoices : loadingNotes;
  return (
    <Sheet open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[520px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{fromNote ? `Use ${fromNote.ref_id ?? 'credit'} on an invoice` : `Use credit on ${fromInvoice?.ref_id ?? 'this invoice'}`}</SheetTitle>
          <SheetDescription className="text-xs">
            {fromNote ? (
              <>
                <span className="fin-num font-medium text-foreground">SAR {formatMoney(creditLeft)}</span> of credit left for {fromNote.customer_name ?? 'this customer'}. Pick an unpaid invoice of theirs.
              </>
            ) : (
              <>
                {fromInvoice?.ref_id ?? 'The invoice'} still owes <span className="fin-num font-medium text-foreground">SAR {formatMoney(owed)}</span>. Pick the credit note to take it from.
              </>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">{fromNote ? 'Unpaid invoices' : 'Credit available'}</p>
            {loading ? (
              <p className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading…</p>
            ) : choices.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">
                {fromNote ? 'This customer has no unpaid invoices. You can refund the credit instead.' : 'This customer has no unused credit.'}
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {choices.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setPick(c.id)}
                      className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/40', pick === c.id && 'bg-muted/60')}
                      aria-pressed={pick === c.id}
                    >
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">{c.title}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{c.sub}</span>
                      </span>
                      <span className="fin-num shrink-0 font-semibold">{formatMoney(c.available)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {chosen && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ac-amount" className="text-[11px] text-muted-foreground">Amount to use (SAR)</Label>
                <Input id="ac-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-right text-sm" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ac-date" className="text-[11px] text-muted-foreground">Date</Label>
                <Input id="ac-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" />
              </div>
            </div>
          )}
          {problem && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>{problem}</p>}
          <p className="text-[11px] text-muted-foreground">No journal entry: the credit note already reduced the receivable. This only marks which invoice it settles.</p>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || !chosen || Boolean(problem)}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Use credit
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
