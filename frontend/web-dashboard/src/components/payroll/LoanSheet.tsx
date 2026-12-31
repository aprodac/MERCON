import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { loanEnds, nextMonth, payR2 } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { fail, monthLabel, plural, shortMonth, usePayrollInvalidation } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { payrollService, type Loan } from '@/services/payrollService';
import { Columns, Person } from './kit';
import { PaidFromFields, fieldLabel, usePaidFrom } from './PaidFrom';

/** Give someone money, or change how it comes back. Shows every month it will be taken from. */
export function LoanSheet({ open, thisMonth, onClose }: { open: Loan | 'new' | null; thisMonth: string; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const loan = open && open !== 'new' ? open : null;
  const people = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees, enabled: open === 'new' });
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState('');
  const [each, setEach] = useState('');
  const [first, setFirst] = useState('');
  const [memo, setMemo] = useState('');
  const working = (people.data?.employees ?? []).filter((e) => !e.has_left);
  const person = working.find((e) => e.id === who);
  const from = usePaidFrom(open === 'new', person?.pay_method === 'Cash');
  useEffect(() => {
    if (!open) return;
    setWho(''); setMemo(''); setAmount(loan ? String(loan.remaining) : '');
    setEach(loan?.plan ? String(loan.plan.installment) : ''); setFirst(loan?.plan && loan.plan.start_month > thisMonth ? loan.plan.start_month : loan?.next_month ?? thisMonth);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const total = Number(amount) || 0;
  const part = Math.min(Number(each) || 0, total);
  const ends = part > 0 && first ? loanEnds(total, part, first) : null;
  const count = part > 0 ? Math.ceil(payR2(total / part) - 1e-9) : 0;
  const schedule = Array.from({ length: Math.min(count, 24) }, (_, i) => { const m = nextMonth(first || thisMonth, i); return { key: m, label: count <= 12 ? shortMonth(m).slice(0, 3) : '', parts: [{ label: 'Taken back', color: 'var(--pay-1)', value: payR2(Math.min(part, total - i * part)) }] }; });
  const wage = person?.salary?.monthly_total;
  const save = useMutation({
    mutationFn: async () => {
      if (loan) await payrollService.saveLoanPlan(loan.id, part > 0 ? { installment: part, start_month: first } : null);
      else await payrollService.giveLoan({ employee_id: who, amount: total, date: from.date, payment_account_id: from.account, installment: part, start_month: first, memo: memo.trim() || null });
    },
    onSuccess: () => { invalidate(); toast.success(loan ? 'Plan saved' : `${cur()} ${formatMoney(total)} recorded for ${person?.name}`); onClose(); },
    onError: fail,
  });
  const ok = loan ? part === 0 || !!first : !!who && total > 0 && part > 0 && !!first && from.ok;

  return (
    <Sheet open={open !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{loan ? 'How it is paid back' : 'Give a loan or advance'}</SheetTitle>
          <SheetDescription className="text-xs">{loan ? 'Changes the months that are not approved yet.' : 'Any size: next month’s salary early, or a loan over many months.'}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {loan ? (
            <div className="flex items-center justify-between gap-3"><Person name={loan.name} photo={loan.photo} size="md" sub={loan.job_title || loan.ref_id} /><span className="text-right text-xs text-muted-foreground">Still owed<span className="fin-num block text-lg font-semibold text-foreground">{formatMoney(loan.remaining)}</span></span></div>
          ) : (
            <div className="space-y-1">
              <Label className={fieldLabel}>Who</Label>
              <Combobox value={who} onChange={setWho} placeholder="Choose a person…" searchPlaceholder="Search name…" options={working.map((p) => ({ value: p.id, label: p.name, keywords: `${p.ref_id} ${p.job_title}` }))} />
              {wage !== undefined && <p className="text-[11px] text-muted-foreground">Earns {cur()} {formatMoney(wage)} a month</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {!loan && <div className="col-span-2 space-y-1"><Label htmlFor="loan-amount" className={fieldLabel}>Amount ({cur()})</Label><Input id="loan-amount" type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-11 text-lg font-semibold" /></div>}
            <div className="space-y-1"><Label htmlFor="loan-each" className={fieldLabel}>Take back each month</Label><Input id="loan-each" type="number" min={0} step="any" value={each} onChange={(e) => setEach(e.target.value)} className="fin-num h-9 text-sm" /></div>
            <div className="space-y-1"><Label htmlFor="loan-first" className={fieldLabel}>First month</Label><Input id="loan-first" type="month" value={first} onChange={(e) => setFirst(e.target.value)} className="h-9 text-sm" /></div>
            {total > 0 && (
              <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">In
                {[1, 3, 6, 12].map((n) => <button key={n} type="button" aria-pressed={count === n} onClick={() => setEach(String(Math.ceil((total / n) * 100) / 100))} className={cn('rounded-full border px-2.5 py-1 font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', count === n && 'border-ring bg-muted ring-1 ring-ring')}>{plural(n, 'month')}</button>)}
              </div>
            )}
          </div>
          {ends && (
            <div className="rounded-xl border bg-muted/30 p-3.5 text-xs">
              <p className="font-semibold text-foreground">Paid off in {monthLabel(ends)}</p>
              <p className="mb-2 text-[11px] text-muted-foreground">{plural(count, 'salary', 'salaries')}, {cur()} {formatMoney(part)} each{wage ? `, ${Math.round((part / wage) * 100)}% of the pay` : ''}</p>
              <Columns data={schedule} height={56} />
              {!!wage && part / wage > 0.5 && <p className={cn('mt-2', TONE_CLASSES.warning.fg)}>That is more than half of the salary.</p>}
            </div>
          )}
          {loan && part === 0 && <p className="text-xs text-muted-foreground">With nothing here, nothing is taken by itself. You type it in the payroll yourself.</p>}
          {!loan && (
            <div className="grid grid-cols-2 gap-3">
              <PaidFromFields from={from} id="loan" dateLabel="Given on" />
              <div className="col-span-2 space-y-1"><Label htmlFor="loan-memo" className={fieldLabel}>What for</Label><Input id="loan-memo" value={memo} maxLength={200} onChange={(e) => setMemo(e.target.value)} placeholder="Optional. Not a name: others can read it in the ledger" className="h-9 text-sm" /></div>
            </div>
          )}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!ok || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="size-3.5 animate-spin" />} {loan ? 'Save plan' : 'Give loan'}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
