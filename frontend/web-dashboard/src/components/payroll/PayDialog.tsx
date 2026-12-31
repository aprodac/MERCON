import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AccountingPeriod } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FixLink } from '@/components/finance/kit/FixLink';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { payFromOptions } from '@/lib/expenses/expenseForm';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { financeService } from '@/services/financeService';
import { payrollService, type PayrollItem, type PayrollRunDetail } from '@/services/payrollService';
import { fail, monthLabel } from '@/lib/payroll';

const label = 'text-[11px] font-medium text-muted-foreground';

/** Record paying the chosen people, or the month's GOSI. */
export function PayDialog({ run, what, onClose, onPaid }: { run: PayrollRunDetail; what: PayrollItem[] | 'GOSI' | null; onClose: () => void; onPaid: (r: PayrollRunDetail) => void }) {
  const open = what !== null;
  const banks = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const periods = useQuery({ queryKey: ['accountingPeriods'], queryFn: () => financeService.getAccountingPeriods(), enabled: open });
  const payFrom = useMemo(() => payFromOptions((banks.data?.data ?? []) as any[]), [banks.data]);
  const [date, setDate] = useState(todayIso());
  const [account, setAccount] = useState('');
  const [reference, setReference] = useState('');
  const people = Array.isArray(what) ? what : [];
  const allCash = people.length > 0 && people.every((p) => p.pay_method === 'Cash');

  useEffect(() => { if (open) { setDate(todayIso()); setReference(''); setAccount(''); } }, [open]);
  useEffect(() => {
    if (open && !account && payFrom.length) setAccount((payFrom.find((p) => p.is_cash === allCash) ?? payFrom[0]).accountId);
  }, [open, account, payFrom, allCash]);

  const amount = what === 'GOSI' ? run.items.filter((i) => i.included).reduce((t, i) => t + i.gosi_employee + i.gosi_employer, 0) : people.reduce((t, i) => t + i.net, 0);
  const periodOpen = !periods.data || ((periods.data.data ?? []) as AccountingPeriod[]).some((p) => p.status === 'Open' && String(p.start_date).slice(0, 10) <= date && date <= String(p.end_date).slice(0, 10));
  const chosen = payFrom.find((p) => p.accountId === account);
  const mixed = people.length > 0 && !allCash && people.some((p) => p.pay_method === 'Cash');
  const noIban = chosen && !chosen.is_cash ? people.filter((p) => p.pay_method === 'Bank' && !p.has_iban) : [];

  const pay = useMutation({
    mutationFn: () => payrollService.pay(run.id, { kind: what === 'GOSI' ? 'GOSI' : 'Salary', item_ids: what === 'GOSI' ? undefined : people.map((p) => p.id), payment_account_id: account, paid_date: date, reference: reference.trim() || null }),
    onSuccess: (r) => { toast.success(`${cur()} ${formatMoney(amount)} recorded as paid`); onPaid(r); onClose(); },
    onError: fail,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{what === 'GOSI' ? 'Pay GOSI' : `Pay ${people.length} ${people.length === 1 ? 'person' : 'people'}`}</DialogTitle>
          <DialogDescription className="text-xs">{monthLabel(run.month)}. This records the payment; send the money from your bank yourself.</DialogDescription>
        </DialogHeader>
        <p className="fin-num text-2xl font-semibold"><span className="mr-1 text-sm font-medium text-muted-foreground">{cur()}</span>{formatMoney(amount)}</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className={label}>Paid from</Label>
            <Select value={account || undefined} onValueChange={(v) => v && setAccount(v)}>
              <SelectTrigger className="h-9 w-full text-xs" aria-label="Paid from"><SelectValue placeholder="Bank or cash…">{chosen?.name}</SelectValue></SelectTrigger>
              <SelectContent>{payFrom.map((p) => <SelectItem key={p.accountId} value={p.accountId} className="text-xs">{p.name} <span className="text-muted-foreground">· {p.is_cash ? 'cash' : 'bank'}</span></SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="payroll-paid-on" className={label}>Paid on</Label>
            <Input id="payroll-paid-on" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="payroll-ref" className={label}>Reference</Label>
            <Input id="payroll-ref" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="Transfer number, as on the bank statement" className="h-9 text-sm" />
          </div>
        </div>
        <div className={cn('space-y-1 text-xs', TONE_CLASSES.warning.fg)}>
          {!periodOpen && <p className={TONE_CLASSES.negative.fg}>This date is not in an open accounting period.<FixLink to="/finance/periods" label="Open one" refresh="accountingPeriods" /></p>}
          {banks.isSuccess && payFrom.length === 0 && <p>There is no bank or cash account yet.<FixLink to="/finance/bank-accounts" label="Add one" refresh="bank-accounts" /></p>}
          {mixed && <p>Some of these people are paid in cash. Pay bank and cash people separately so your bank balance stays right.</p>}
          {noIban.length > 0 && <p>No IBAN: {noIban.map((p) => p.name).join(', ')}.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={pay.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!account || !date || !periodOpen || pay.isPending} onClick={() => pay.mutate()}>
            {pay.isPending && <Loader2 className="size-3.5 animate-spin" />} Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
