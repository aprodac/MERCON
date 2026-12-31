import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { OpenPeriodLink } from '@/components/finance/kit/FixLink';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AccountingPeriod, BankAccount } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BankAccountPicker } from '@/components/finance/settlement/BankAccountPicker';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { financeService, type CreditNote } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { apiError, useCreditRefresh } from './useCreditRefresh';
import { cur } from '@/lib/currency';

const METHODS = ['Bank transfer', 'Cheque', 'Cash', 'Card'];

const NO_PERIOD = 'No open accounting period covers this date.';

/** Pay a credit note's unused credit back to the customer: Dr receivable · Cr the bank / cash account. */
export function RefundSheet({ note, onOpenChange }: { note: CreditNote | null; onOpenChange: (open: boolean) => void }) {
  const open = note !== null;
  const refresh = useCreditRefresh();
  const { data: bankRes } = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const { data: periodsRes } = useQuery({ queryKey: ['accountingPeriods'], queryFn: () => financeService.getAccountingPeriods(), enabled: open });
  const banks: BankAccount[] = ((bankRes?.data ?? []) as BankAccount[]).filter((b) => b.isActive !== false);

  const left = Number(note?.remaining_amount ?? 0);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmount(left ? String(left) : '');
    setDate(todayIso());
    setMethod('Bank transfer');
    setReference('');
    setNotes('');
  }, [open, note?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !accountId && banks.length) setAccountId(banks.find((b) => !b.is_cash)?.accountId ?? banks[0].accountId);
  }, [open, banks, accountId]);

  const periodOpen = useMemo(() => {
    const d = new Date(`${date}T12:00:00`);
    return ((periodsRes?.data ?? []) as AccountingPeriod[]).some((p) => p.status === 'Open' && d >= new Date(p.start_date) && d <= new Date(p.end_date));
  }, [date, periodsRes]);
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const bank = banks.find((b) => b.accountId === accountId);
  const problem =
    !(value > 0) ? 'Enter the amount to refund.'
    : value - left > 0.005 ? `Only ${formatMoney(left)} is left to refund.`
    : !accountId ? 'Pick the account the refund is paid from.'
    : !periodOpen ? NO_PERIOD
    : null;

  const save = async () => {
    if (!note || problem || saving) return;
    setSaving(true);
    try {
      const r = await financeService.refundCreditNote(note.id, { amount: value, refund_date: date, account_id: accountId, payment_method: method, reference: reference.trim() || null, notes: notes.trim() || null });
      toast.success(`${r.ref_id} recorded: ${cur()} ${formatMoney(r.amount)} refunded to ${note.customer_name ?? 'the customer'}`);
      refresh();
      onOpenChange(false);
    } catch (err) {
      toast.error(apiError(err, 'The refund could not be recorded.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[560px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Refund {note?.ref_id ?? 'credit'}</SheetTitle>
          <SheetDescription className="text-xs">
            {note?.customer_name ?? 'The customer'} has <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(left)}</span> of unused credit from this credit note
            {note?.invoice_ref ? ` (on ${note.invoice_ref})` : ''}. Record the money you paid back.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="rf-amount" className="text-[11px] text-muted-foreground">Amount refunded ({cur()})</Label>
              <Input id="rf-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-right text-sm" />
              {left > 0 && Number(amount) !== left && (
                <button type="button" onClick={() => setAmount(String(left))} className="text-[11px] text-muted-foreground hover:text-foreground">
                  Refund all · {formatMoney(left)}
                </button>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="rf-date" className="text-[11px] text-muted-foreground">Refund date</Label>
              <Input id="rf-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn('h-9 text-sm', !periodOpen && 'border-chip-warning-border')} />
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Paid from</p>
            <BankAccountPicker accounts={banks} value={accountId} onChange={setAccountId} idPrefix="refund" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m} className="text-xs">{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="rf-ref" className="text-[11px] text-muted-foreground">Reference</Label>
              <Input id="rf-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="Transfer or cheque no." className="h-9 text-xs" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rf-notes" className="text-[11px] text-muted-foreground">Note (optional)</Label>
            <Input id="rf-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="e.g. returned to customer's IBAN" className="h-9 text-xs" />
          </div>

          {value > 0 && (
            <JournalLinesTable
              variant="preview"
              lines={[
                { account: { name: 'Accounts receivable' }, debit: value, credit: 0, description: `Refund of ${note?.ref_id ?? 'credit note'}` },
                { account: { name: bank ? bank.bank_name || (bank.is_cash ? 'Cash' : 'Bank') : 'Bank / cash' }, debit: 0, credit: value },
              ]}
            />
          )}
          {problem && amount !== '' && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>{problem}{problem === NO_PERIOD && <OpenPeriodLink />}</p>}
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || Boolean(problem)}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Record refund
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
