import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Advance, BankAccount } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BankAccountPicker } from '@/components/finance/settlement/BankAccountPicker';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { apiError } from '@/components/finance/credits/useCreditRefresh';
import { api } from '@/lib/api';
import { financeService } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

const refreshKeys = ['advance', 'advances', 'invoices', 'bills', 'finance-reports', 'journalEntries', 'bank-accounts'];

/** Undo one use of an advance (on an invoice / bill), or a money-back. Reason required. */
export function ReverseAdvanceUseDialog({ use, onClose }: { use: { id: string; label: string; amount: number | string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setReason(''), [use?.id]);
  const run = async () => {
    if (!use || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await api.post(`/advances/applications/${use.id}/reverse`, { reason: reason.trim() });
      toast.success(`Reversed: ${cur()} ${formatMoney(use.amount)} is back on the advance`);
      refreshKeys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'Could not reverse it.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog open={use !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">Reverse “{use?.label}”?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-xs text-muted-foreground">Its entry is reversed and {cur()} {formatMoney(use?.amount ?? 0)} is available on the advance again. If it was used on an invoice or bill, that document owes it again.</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1">
          <Label htmlFor="rau-reason" className="text-[11px] text-muted-foreground">Reason</Label>
          <Input id="rau-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. used on the wrong invoice" className="h-9 text-sm" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="h-8 text-xs">Keep it</AlertDialogCancel>
          <Button size="sm" variant="destructive" className="h-8 gap-1.5 text-xs" disabled={busy || reason.trim().length < 3} onClick={run}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} Reverse
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Give unused advance money back: a customer's advance refunded to them (Dr customer advances ·
 * Cr bank), or a provider / employee paying an advance back (Dr bank · Cr their advance).
 */
export function ReturnAdvanceSheet({ advance, onClose }: { advance: Advance | null; onClose: () => void }) {
  const open = advance !== null;
  const qc = useQueryClient();
  const out = advance?.direction === 'Received';
  const left = Number(advance?.remaining_amount ?? 0);
  const { data: bankRes } = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const banks: BankAccount[] = ((bankRes?.data ?? []) as BankAccount[]).filter((b) => b.isActive !== false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAmount(String(left));
    setDate(todayIso());
    setReference('');
  }, [open, advance?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !accountId && banks.length) setAccountId(advance?.accountId && banks.some((b) => b.accountId === advance.accountId) ? advance.accountId : banks[0].accountId);
  }, [open, banks, accountId, advance]);
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const bank = banks.find((b) => b.accountId === accountId);
  const problem = !(value > 0) ? 'Enter the amount.' : value - left > 0.005 ? `Only ${formatMoney(left)} is unused.` : !accountId ? 'Pick the account.' : null;
  const party = advance?.party?.name ?? (advance?.party_type === 'Customer' ? 'the customer' : advance?.party_type === 'Employee' ? 'the employee' : 'the supplier');
  const holding = advance?.party_type === 'Customer' ? 'Customer advances' : advance?.party_type === 'Employee' ? 'Employee advances' : 'Provider advances';
  const bankName = bank?.bank_name || (bank?.is_cash ? 'Cash' : 'Bank');

  const save = async () => {
    if (!advance || problem || saving) return;
    setSaving(true);
    try {
      await api.post(`/advances/${advance.id}/return`, { amount: value, return_date: date, account_id: accountId, payment_method: method, reference: reference.trim() || null });
      toast.success(out ? `${cur()} ${formatMoney(value)} refunded to ${party}` : `${cur()} ${formatMoney(value)} received back from ${party}`);
      refreshKeys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'Could not record it.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[540px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{out ? `Refund ${advance?.ref_id ?? 'advance'} to ${party}` : `Money back on ${advance?.ref_id ?? 'advance'}`}</SheetTitle>
          <SheetDescription className="text-xs">
            <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(left)}</span> of this advance is unused. {out ? 'Record what you paid back.' : `Record what ${party} paid back.`}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ra-amount" className="text-[11px] text-muted-foreground">Amount ({cur()})</Label>
              <Input id="ra-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-right text-sm" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ra-date" className="text-[11px] text-muted-foreground">Date</Label>
              <Input id="ra-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">{out ? 'Paid from' : 'Received into'}</p>
            <BankAccountPicker accounts={banks} value={accountId} onChange={setAccountId} idPrefix="ra" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{['Bank transfer', 'Cheque', 'Cash', 'Payroll deduction'].map((m) => <SelectItem key={m} value={m} className="text-xs">{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ra-ref" className="text-[11px] text-muted-foreground">Reference</Label>
              <Input id="ra-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="Transfer or cheque no." className="h-9 text-xs" />
            </div>
          </div>
          {value > 0 && (
            <JournalLinesTable
              variant="preview"
              lines={out ? [{ account: { name: holding }, debit: value, credit: 0 }, { account: { name: bankName }, debit: 0, credit: value }] : [{ account: { name: bankName }, debit: value, credit: 0 }, { account: { name: holding }, debit: 0, credit: value }]}
            />
          )}
          {problem && amount !== '' && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>{problem}</p>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || Boolean(problem)}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} {out ? 'Record refund' : 'Record money back'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
