import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { DoorOpen, FileX2, Loader2, UserMinus, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { LEAVING_REASON_LABEL, LEAVING_REASONS, leaveValue, payR2, type LeavingReason } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { cur } from '@/lib/currency';
import { extractApiErrorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { fail, usePayrollInvalidation } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { payrollService, type ServicePerson, type Settlement } from '@/services/payrollService';
import { Legend, PartsBar, Person } from './kit';
import { PaidFromFields, fieldLabel, usePaidFrom } from './PaidFrom';

const REASON_ICON: Record<LeavingReason, LucideIcon> = { Ended: DoorOpen, Resigned: UserMinus, Dismissed: FileX2 };
export const PARTS = { service: { label: 'End of service', color: 'var(--pay-1)' }, leave: { label: 'Unused leave', color: 'var(--pay-3)' }, other: { label: 'Other pay', color: 'var(--pay-4)' } };
type Money = { service: string; leave: string; other: string; off: string; loan: string };

/** Someone is leaving: work out what they get, check it, approve it. */
export function SettlementSheet({ person, today, onClose }: { person: ServicePerson | null; today: string; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const [last, setLast] = useState('');
  const [reason, setReason] = useState<LeavingReason>('Ended');
  const [v, setV] = useState<Money>({ service: '', leave: '', other: '', off: '', loan: '' });
  const [note, setNote] = useState('');
  const typed = useRef(new Set<keyof Money>()); // a new day or reason must not wipe what someone typed
  const id = person?.employee_id;
  useEffect(() => { if (person) { setLast(person.leaving_date ?? today); setReason('Ended'); setNote(''); typed.current = new Set(); setV({ service: '', leave: '', other: '', off: '', loan: '' }); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const q = useQuery({ queryKey: ['payroll', 'settlement', id, last, reason], queryFn: () => payrollService.settlementFigures(id!, last, reason), enabled: !!id && !!last, placeholderData: keepPreviousData, retry: false });
  const f = q.data;
  useEffect(() => {
    if (!f) return;
    setV((x) => ({
      ...x,
      ...(typed.current.has('service') ? {} : { service: String(f.amount) }),
      ...(typed.current.has('leave') ? {} : { leave: String(Math.max(0, f.leave_left)) }),
      ...(typed.current.has('loan') ? {} : { loan: f.owes ? String(f.owes) : '' }),
      ...(typed.current.has('off') ? {} : { off: f.charges ? String(f.charges) : '' }),
    }));
  }, [f]);
  const n = (k: keyof Money) => Number(v[k]) || 0;
  const leavePay = f ? leaveValue(n('leave'), f.wage) : 0;
  const gets = payR2(n('service') + leavePay + n('other'));
  const total = payR2(gets - n('off') - n('loan'));
  const save = useMutation({
    mutationFn: () => payrollService.settle(id!, { last_day: last, reason, service_amount: n('service'), leave_days: n('leave'), other_amount: n('other'), deduction_amount: n('off'), loan_amount: n('loan'), note: note.trim() || null }),
    onSuccess: () => { invalidate(); toast.success(`${person?.name} is settled. ${cur()} ${formatMoney(total)} to pay.`); onClose(); }, onError: fail,
  });
  const field = (k: keyof Money, label: string, unit: string, hint?: React.ReactNode) => (
    <div className="space-y-1">
      <Label htmlFor={`st-${k}`} className={fieldLabel}>{label}</Label>
      <div className="relative"><Input id={`st-${k}`} type="number" min={0} step="any" value={v[k]} onChange={(e) => { typed.current.add(k); setV((x) => ({ ...x, [k]: e.target.value })); }} className="fin-num h-9 pr-12 text-sm" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">{unit}</span></div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
  return (
    <Sheet open={person !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Final settlement</SheetTitle>
          <SheetDescription className="text-xs">What they get when they leave. Their last month&apos;s salary is not here: it is in that month&apos;s payroll.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {person && <Person name={person.name} photo={person.photo} size="md" sub={`${person.job_title || person.ref_id}${person.joining_date ? ` · joined ${formatDate(person.joining_date)}` : ''}`} />}
          <div className="space-y-1.5">
            <p className={fieldLabel}>Why they leave</p>
            <div className="grid grid-cols-3 gap-2">
              {LEAVING_REASONS.map((r) => {
                const Icon = REASON_ICON[r];
                return <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={cn('flex flex-col gap-1.5 rounded-lg border p-2.5 text-left text-[11px] leading-snug outline-none transition hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring', reason === r && 'border-ring bg-muted/50 font-semibold ring-1 ring-ring')}><Icon className="size-4 text-muted-foreground" />{LEAVING_REASON_LABEL[r]}</button>;
              })}
            </div>
          </div>
          <div className="space-y-1"><Label htmlFor="st-last" className={fieldLabel}>Last day of work</Label><Input id="st-last" type="date" value={last} onChange={(e) => setLast(e.target.value)} className="h-9 w-44 text-sm" /></div>
          {q.isError && <p className={cn('text-xs', TONE_CLASSES.negative.fg)}>{extractApiErrorMessage(q.error)}</p>}
          {f && !q.isError && (
            <>
              <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/30 p-3 text-xs">
                {[['Worked', `${f.years.toFixed(1)} years`], ['Monthly wage', formatMoney(f.wage)], ['By law they get', f.share === 1 ? 'All of it' : f.share === 0 ? 'Nothing' : `${Math.round(f.share * 3)} of 3 parts`]].map(([k, x]) => <div key={k}><p className="text-[11px] text-muted-foreground">{k}</p><p className="font-semibold">{x}</p></div>)}
              </div>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">They get</h3>
                <div className="grid grid-cols-2 gap-3">
                  {field('service', 'End of service', cur(), f.share < 1 ? `Full amount is ${formatMoney(f.full)}` : 'Half a month a year, a full month after 5 years')}
                  {field('leave', 'Unused leave', 'days', `Worth ${cur()} ${formatMoney(leavePay)}`)}
                  {field('other', 'Other pay', cur(), 'Ticket home, bonus, notice')}
                </div>
                {!f.leave_opening && <p className={cn('text-[11px]', TONE_CLASSES.warning.fg)}>Leave from before this list is not counted. Check the days.</p>}
              </section>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Taken off</h3>
                <div className="grid grid-cols-2 gap-3">{field('loan', 'Loans to take back', cur(), f.owes ? `They owe ${formatMoney(f.owes)}` : 'They owe nothing')}{field('off', 'Fines and other', cur(), f.charges ? `${formatMoney(f.charges)} in open fines and charges` : 'Damage, fines')}</div>
              </section>
              <div className="space-y-1"><Label htmlFor="st-note" className={fieldLabel}>Note</Label><Input id="st-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className="h-9 text-sm" /></div>
            </>
          )}
        </div>
        {f && !q.isError && (
          <div className="space-y-2 border-t bg-muted/30 px-5 py-3">
            <PartsBar parts={[{ ...PARTS.service, value: n('service') }, { ...PARTS.leave, value: leavePay }, { ...PARTS.other, value: n('other') }]} />
            <div className="flex items-end justify-between gap-3"><Legend parts={Object.values(PARTS)} /><p className="text-right"><span className="block text-[11px] text-muted-foreground">To pay</span><span className={cn('fin-num text-xl font-bold', total < 0 && TONE_CLASSES.negative.fg)}>{cur()} {formatMoney(total)}</span></p></div>
            {total < 0 && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>More is taken off than they get. Lower the loan; the rest stays open.</p>}
          </div>
        )}
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!f || q.isError || q.isFetching || total < 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="size-3.5 animate-spin" />} Approve settlement</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function PaySettlementDialog({ settlement: s, onClose }: { settlement: Settlement | null; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const from = usePaidFrom(s !== null);
  const [reference, setReference] = useState('');
  useEffect(() => setReference(''), [s?.id]);
  const pay = useMutation({ mutationFn: () => payrollService.paySettlement(s!.id, { payment_account_id: from.account, paid_date: from.date, reference: reference.trim() || null }), onSuccess: () => { invalidate(); toast.success('Payment recorded'); onClose(); }, onError: fail });
  return (
    <Dialog open={s !== null} onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Pay {s?.name}</DialogTitle><DialogDescription className="text-xs">Final settlement. This records the payment; send the money from your bank yourself.</DialogDescription></DialogHeader>
        <p className="fin-num text-2xl font-semibold"><span className="mr-1 text-sm font-medium text-muted-foreground">{cur()}</span>{formatMoney(s?.total ?? 0)}</p>
        <div className="grid grid-cols-2 gap-3">
          <PaidFromFields from={from} id="settle-paid" />
          <div className="col-span-2 space-y-1"><Label htmlFor="settle-ref" className={fieldLabel}>Reference</Label><Input id="settle-ref" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="Transfer number, as on the bank statement" className="h-9 text-sm" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={pay.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!from.ok || pay.isPending} onClick={() => pay.mutate()}>{pay.isPending && <Loader2 className="size-3.5 animate-spin" />} Record payment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
