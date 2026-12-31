import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookCheck, CheckCircle2, DoorOpen, Loader2, Undo2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { LEAVING_REASON_LABEL, monthEnd, nextMonth, payR2 } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Empty, Legend, Panel, PartsBar, Person, SearchBox } from '@/components/payroll/kit';
import { PARTS, PaySettlementDialog, SettlementSheet } from '@/components/payroll/SettlementSheet';
import { fail, monthLabel, plural, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type ServicePerson, type Settlement } from '@/services/payrollService';

/** Years worked on a line; the mark at five is where each year starts to count double. */
function Years({ years, max }: { years: number; max: number }) {
  return (
    <span className="flex items-center gap-2" title="After 5 years, each year earns a full month instead of half">
      <span className="relative block h-2 flex-1 rounded-full bg-muted">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (years / max) * 100)}%`, background: years >= 5 ? 'var(--pay-1)' : 'color-mix(in oklab, var(--pay-1) 55%, var(--card))' }} />
        <span className="absolute -inset-y-1 w-px bg-foreground/40" style={{ left: `${(5 / max) * 100}%` }} />
      </span>
      <span className="fin-num w-14 text-right text-[11px] text-muted-foreground">{years.toFixed(1)} yrs</span>
    </span>
  );
}

/** What people would get if they left, what the books hold for it, and settling those who leave. */
export default function EndOfServicePage() {
  const invalidate = usePayrollInvalidation();
  const q = useQuery({ queryKey: ['payroll', 'service'], queryFn: payrollService.service });
  const [search, setSearch] = useState('');
  const [leaving, setLeaving] = useState<ServicePerson | null>(null);
  const [paying, setPaying] = useState<Settlement | null>(null);
  const [undoing, setUndoing] = useState<Settlement | null>(null);
  const [month, setMonth] = useState('');
  const d = q.data;
  const people = d?.people ?? [];
  const settlements = d?.settlements ?? [];
  const thisMonth = d?.today.slice(0, 7) ?? '';
  const months = thisMonth ? [0, -1, -2, -3].map((n) => nextMonth(thisMonth, n)) : [];
  const book = month || (d && d.today === monthEnd(thisMonth) ? thisMonth : months[1] ?? '');
  const service = people.reduce((t, p) => t + p.service_amount, 0);
  const leave = people.reduce((t, p) => t + p.leave_amount, 0);
  const earned = service + leave;
  const held = d ? d.held.service + d.held.leave : 0;
  const gap = payR2(earned - held);
  const max = Math.max(10, ...people.map((p) => p.years ?? 0));
  const top = Math.max(1, ...people.map((p) => p.service_amount + p.leave_amount));
  const left = people.filter((p) => p.has_left);
  const term = search.trim().toLowerCase();
  const rows = people.filter((p) => !term || [p.name, p.ref_id, p.job_title].some((v) => v?.toLowerCase().includes(term)));
  const noDate = people.filter((p) => !p.joining_date).length;
  const provision = useMutation({ mutationFn: () => payrollService.bookProvision(book), onSuccess: (r) => { invalidate(); toast.success(`${r.ref_id}: ${cur()} ${formatMoney(r.amount)} booked for ${monthLabel(book)}`); }, onError: fail });
  const undo = useMutation({ mutationFn: () => payrollService.undoSettlement(undoing!.id), onSuccess: (r) => { invalidate(); toast.success(r.undone === 'payment' ? 'Payment undone' : 'Settlement undone'); setUndoing(null); }, onError: fail });

  return (
    <DashboardLayout active="payroll" title="End of service">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <div className="grid gap-3 lg:grid-cols-5">
          <section className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-xs lg:col-span-3">
            {!d ? <Skeleton className="h-40 w-full" /> : (
              <>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">If everyone left today, you would pay</p>
                  <p className="text-4xl font-bold leading-tight tracking-tight"><span className="mr-1.5 text-base font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(earned)}</span></p>
                </div>
                {([['Earned by staff', service, leave], ['Set aside in the books', d.held.service, d.held.leave]] as const).map(([label, s, l]) => (
                  <div key={label} className="space-y-1.5 text-xs">
                    <p className="flex justify-between"><span className="text-muted-foreground">{label}</span><span className="fin-num font-semibold">{whole(s + l)}</span></p>
                    <PartsBar height="h-3" max={Math.max(earned, held)} parts={[{ ...PARTS.service, value: s }, { ...PARTS.leave, value: l }]} />
                  </div>
                ))}
                <Legend values parts={[{ ...PARTS.service, value: service }, { ...PARTS.leave, value: leave }]} />
              </>
            )}
          </section>
          <section className="flex flex-col gap-3 rounded-xl border bg-card p-5 text-xs shadow-xs lg:col-span-2">
            <span className="flex items-center gap-2"><span className={cn('flex size-8 items-center justify-center rounded-lg border', TONE_CLASSES[gap > 1 ? 'warning' : 'positive'].bg, TONE_CLASSES[gap > 1 ? 'warning' : 'positive'].fg, TONE_CLASSES[gap > 1 ? 'warning' : 'positive'].border)}><BookCheck className="size-4" /></span><span className="text-sm font-semibold">{!d ? 'Books' : gap > 1 ? `${cur()} ${whole(gap)} not in the books yet` : 'The books are up to date'}</span></span>
            <p className="text-muted-foreground">Leaving pay is earned a little every month. Book it once a month, so the cost shows in the right month and not all on the last day.</p>
            <p className="text-muted-foreground">{d?.last_booked ? <>Last booked to {formatDate(d.last_booked.date)}, <Link to={`/finance/journal-entries/${d.last_booked.id}`} className="font-medium text-foreground underline underline-offset-2">{d.last_booked.ref_id}</Link></> : 'Never booked yet.'}</p>
            <span className="flex-1" />
            {d && !d.accounts_ready ? <p className={TONE_CLASSES.warning.fg}>Choose the accounts first in <Link to="/payroll/settings" className="font-semibold underline underline-offset-2">Payroll settings</Link>.</p> : (
              <div className="flex flex-wrap gap-2">
                <Select value={book} onValueChange={(v) => v && setMonth(v)}>
                  <SelectTrigger className="h-9 w-40 text-xs" aria-label="Month to book"><SelectValue>{book && monthLabel(book)}</SelectValue></SelectTrigger>
                  <SelectContent>{months.map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}</SelectContent>
                </Select>
                <Button size="sm" className="h-9 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!d || !people.length || provision.isPending} onClick={() => provision.mutate()}>{provision.isPending && <Loader2 className="size-3.5 animate-spin" />} Book the month</Button>
              </div>
            )}
          </section>
        </div>

        {left.length > 0 && (
          <Panel title="Left, not settled yet">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {left.map((p) => <li key={p.employee_id} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-xs', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}><Person name={p.name} photo={p.photo} sub={`Last day ${formatDate(p.leaving_date)}`} className="flex-1" /><Button size="sm" className="h-7 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setLeaving(p)}>Settle</Button></li>)}
            </ul>
          </Panel>
        )}

        {settlements.length > 0 && (
          <Panel title="Final settlements" bodyClassName="px-0 pb-0">
            <ul className="text-xs">
              {settlements.map((s) => (
                <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-border/60 px-4 py-3 md:grid-cols-[13rem_minmax(0,1fr)_8rem_auto]">
                  <Person name={s.name} photo={s.photo} sub={`Last day ${formatDate(s.last_day)}`} />
                  <span className="max-md:order-last max-md:col-span-2">
                    <PartsBar parts={[{ ...PARTS.service, value: s.service_amount }, { ...PARTS.leave, value: s.leave_amount }, { ...PARTS.other, value: s.other_amount }]} />
                    <span className="mt-1 block truncate text-[11px] text-muted-foreground">{s.years.toFixed(1)} years · {LEAVING_REASON_LABEL[s.reason]}{s.loan_amount + s.deduction_amount > 0 && ` · ${formatMoney(s.loan_amount + s.deduction_amount)} taken off`}</span>
                  </span>
                  <span className="text-right"><span className="fin-num block text-base font-semibold">{formatMoney(s.total)}</span>{s.status === 'Paid' ? <Chip tone="positive" size="sm" icon={CheckCircle2}>{s.paid_date ? formatDate(s.paid_date) : 'Nothing to pay'}</Chip> : <Chip tone="warning" size="sm">To pay</Chip>}</span>
                  <span className="flex items-center justify-end gap-1 max-md:col-span-2">
                    {s.status !== 'Paid' && <Button size="sm" className="h-8 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setPaying(s)}>Pay</Button>}
                    {s.journal_entry_id && <Button variant="outline" size="sm" className="h-8 text-xs" asChild><Link to={`/finance/journal-entries/${s.journal_entry_id}`}>Entry</Link></Button>}
                    <Button variant="ghost" size="icon" className="size-8" aria-label={`Undo the ${s.payment_entry_id ? 'payment' : 'settlement'} of ${s.name}`} title={s.payment_entry_id ? 'Undo the payment' : 'Undo the settlement'} onClick={() => setUndoing(s)}><Undo2 className="size-3.5" /></Button>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <Panel title="What each person has earned" note={noDate ? `${plural(noDate, 'person has', 'people have')} no joining date` : 'Full amount, before the rule for people who resign'} action={<SearchBox value={search} onChange={setSearch} placeholder="Search name…" className="w-44" />} bodyClassName="px-0 pb-0">
          {d && people.length === 0 && <Empty icon={Users} tone="info" title="Nobody on the list yet" text={<>Add people on the <Link to="/payroll/employees" className="font-medium underline underline-offset-2">Employees</Link> page first.</>} />}
          {!d && <div className="p-4"><Skeleton className="h-48 w-full" /></div>}
          <ul className="text-xs">
            {rows.map((p) => (
              <li key={p.employee_id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2 border-t border-border/60 px-4 py-2.5 md:grid-cols-[13rem_11rem_minmax(0,1fr)_6rem_auto]">
                <Person name={p.name} photo={p.photo} sub={p.job_title || p.ref_id} />
                <span className="max-md:order-last max-md:col-span-3">{p.years !== null ? <Years years={p.years} max={max} /> : <span className={TONE_CLASSES.warning.fg}>{!p.joining_date ? 'No joining date' : 'No salary set'}</span>}</span>
                <span className="max-md:order-last max-md:col-span-3">
                  <PartsBar plain max={top} parts={[{ ...PARTS.service, value: p.service_amount }, { ...PARTS.leave, value: p.leave_amount }]} />
                  <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground"><span>End of service <span className="fin-num text-foreground">{whole(p.service_amount)}</span></span><span>{Math.max(0, Math.floor(p.leave_left * 10) / 10)} leave days <span className="fin-num text-foreground">{whole(p.leave_amount)}</span></span>{p.owes > 0 && <span className={TONE_CLASSES.negative.fg}>owes {whole(p.owes)}</span>}</span>
                </span>
                <span className="fin-num text-right text-sm font-semibold">{whole(p.service_amount + p.leave_amount)}</span>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={!p.joining_date || p.wage === null} title={!p.joining_date ? 'Set the joining date first' : p.wage === null ? 'Set a salary first' : undefined} onClick={() => setLeaving(p)}><DoorOpen className="size-3.5" />Leaving</Button>
              </li>
            ))}
          </ul>
        </Panel>
        <p className="flex items-start justify-center gap-1.5 pb-2 text-[11px] text-muted-foreground"><AlertTriangle className="mt-px size-3 shrink-0" />Worked out by the Saudi Labour Law. Let your accountant check a settlement before you pay it.</p>
      </div>
      <SettlementSheet person={leaving} today={d?.today ?? ''} onClose={() => setLeaving(null)} />
      <PaySettlementDialog settlement={paying} onClose={() => setPaying(null)} />
      <ConfirmModal isOpen={!!undoing} onClose={() => setUndoing(null)} onConfirm={() => undo.mutate()} isLoading={undo.isPending} variant="destructive" title={undoing?.payment_entry_id ? 'Undo the payment?' : 'Undo this settlement?'} confirmLabel="Undo" cancelLabel="Keep it" description={undoing?.payment_entry_id ? 'Its entry in the ledger is reversed. The settlement stays, ready to be paid again.' : 'Its entry in the ledger is reversed, loans are open again, and they are back on the list.'} />
    </DashboardLayout>
  );
}
