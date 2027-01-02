import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { loanEnds, payR2 } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { fail, monthLabel, plural, usePayrollInvalidation } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { payrollService, type Charge } from '@/services/payrollService';
import { Person } from './kit';
import { fieldLabel } from './PaidFrom';

/** A new one, filled in from an expense when it comes from there. */
export interface NewCharge { expense?: { id: string; ref: string; amount: number }; reason?: string; date: string; employee_id?: string | null; next_pay: string }

/** Take a fine or other cost from someone's salary, or change how. */
export function ChargeSheet({ open, onClose }: { open: Charge | NewCharge | null; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const old = open && 'id' in open ? open : null;
  const fresh = open && !('id' in open) ? open : null;
  const people = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees, enabled: !!fresh });
  const [who, setWho] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [each, setEach] = useState('');
  const [first, setFirst] = useState('');
  const [date, setDate] = useState('');
  useEffect(() => {
    if (!open) return;
    const sum = old ? old.amount : fresh?.expense?.amount ?? 0;
    setWho(fresh?.employee_id ?? ''); setReason(open.reason ?? ''); setAmount(sum ? String(sum) : ''); setDate(open.date);
    setEach(old ? String(old.installment) : ''); setFirst(old ? old.start_month : fresh!.next_pay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const working = (people.data?.employees ?? []).filter((e) => !e.has_left);
  const person = working.find((e) => e.id === who);
  const wage = person?.salary?.monthly_total;
  const total = Number(amount) || 0;
  const left = old ? old.remaining : total;
  // Nothing typed = all of it from one salary
  const part = each === '' ? total : Math.min(Number(each) || 0, total);
  const from = old?.next_month && old.next_month > first ? old.next_month : first;
  const count = part > 0 ? Math.ceil(payR2(left / part) - 1e-9) : 0;
  const save = useMutation({
    mutationFn: async () => {
      if (old) await payrollService.changeCharge(old.id, { reason: reason.trim(), installment: part, start_month: first });
      else await payrollService.addCharge({ employee_id: who, expense_id: fresh?.expense?.id ?? null, reason: reason.trim(), date, amount: total, installment: part, start_month: first });
    },
    onSuccess: () => { invalidate(); toast.success(old ? 'Saved' : `${cur()} ${formatMoney(total)} will come off ${person?.name}’s salary`); onClose(); },
    onError: fail,
  });
  const tooMuch = !!fresh?.expense && total - fresh.expense.amount > 0.005;
  const ok = (old || (!!who && !!date)) && reason.trim().length > 1 && total > 0 && part > 0 && !!first && !tooMuch;

  return (
    <Sheet open={open !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{old ? 'Change this charge' : 'Take from a salary'}</SheetTitle>
          <SheetDescription className="text-xs">{old ? 'Changes the months that are not approved yet.' : fresh?.expense ? `From expense ${fresh.expense.ref}. The payroll fills it in by itself.` : 'A fine, damage or anything else they have to pay. The payroll fills it in by itself.'}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {old ? (
            <div className="flex items-center justify-between gap-3"><Person name={old.name} photo={old.photo} size="md" sub={old.job_title || old.ref_id} /><span className="text-right text-xs text-muted-foreground">Still to take<span className="fin-num block text-lg font-semibold text-foreground">{formatMoney(old.remaining)}</span></span></div>
          ) : (
            <div className="space-y-1">
              <Label className={fieldLabel}>Who pays it</Label>
              <Combobox value={who} onChange={setWho} placeholder="Choose a person…" searchPlaceholder="Search name…" options={working.map((p) => ({ value: p.id, label: p.name, keywords: `${p.ref_id} ${p.job_title}` }))} />
              {wage !== undefined && <p className="text-[11px] text-muted-foreground">Earns {cur()} {formatMoney(wage)} a month</p>}
            </div>
          )}
          <div className="space-y-1"><Label htmlFor="ch-reason" className={fieldLabel}>What for</Label><Input id="ch-reason" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Traffic fine 12 Dec" className="h-9 text-sm" /><p className="text-[11px] text-muted-foreground">Printed on the payslip</p></div>
          <div className="grid grid-cols-2 gap-3">
            {!old && <div className="space-y-1"><Label htmlFor="ch-amount" className={fieldLabel}>Amount ({cur()})</Label><Input id="ch-amount" type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-sm font-semibold" /></div>}
            {!old && <div className="space-y-1"><Label htmlFor="ch-date" className={fieldLabel}>Date</Label><Input id="ch-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" /></div>}
            {tooMuch && <p className={cn('col-span-2 text-[11px]', TONE_CLASSES.negative.fg)}>The expense was {cur()} {formatMoney(fresh!.expense!.amount)}.</p>}
            <div className="space-y-1"><Label htmlFor="ch-each" className={fieldLabel}>Take each month</Label><Input id="ch-each" type="number" min={0} step="any" value={each} onChange={(e) => setEach(e.target.value)} placeholder={total ? `All, ${formatMoney(total)}` : 'All at once'} className="fin-num h-9 text-sm" /></div>
            <div className="space-y-1"><Label htmlFor="ch-first" className={fieldLabel}>First salary</Label><Input id="ch-first" type="month" value={first} onChange={(e) => setFirst(e.target.value)} className="h-9 text-sm" /></div>
            {!old && total > 0 && (
              <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">Over
                {[1, 2, 3, 6].map((n) => <button key={n} type="button" aria-pressed={count === n} onClick={() => setEach(n === 1 ? '' : String(Math.ceil((total / n) * 100) / 100))} className={cn('rounded-full border px-2.5 py-1 font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', count === n && 'border-ring bg-muted ring-1 ring-ring')}>{plural(n, 'month')}</button>)}
              </div>
            )}
          </div>
          {part > 0 && left > 0 && from && (
            <div className="rounded-xl border bg-muted/30 p-3.5 text-xs">
              <p className="font-semibold">{count === 1 ? `All of it from the ${monthLabel(from)} salary` : `${cur()} ${formatMoney(part)} a month, done in ${monthLabel(loanEnds(left, part, from) ?? from)}`}</p>
              {!!wage && <p className={cn('mt-0.5 text-[11px]', part / wage > 0.5 ? TONE_CLASSES.warning.fg : 'text-muted-foreground')}>{Math.round((part / wage) * 100)}% of a month&apos;s pay{part / wage > 0.5 && '. That is more than half of the salary.'}</p>}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">The law limits how much can be taken from a salary. Ask your accountant if you are not sure.</p>
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!ok || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="size-3.5 animate-spin" />} {old ? 'Save' : 'Take from salary'}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
