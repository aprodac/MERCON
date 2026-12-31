import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, CalendarPlus, CheckCircle2, ChevronRight, Circle, Loader2, Play, Rocket } from 'lucide-react';
import { nextMonth } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Columns, Empty, Faces, Legend, Panel, Ring, Steps } from '@/components/payroll/kit';
import { STATUS_TONE, daysTo, fail, monthLabel, plural, shortMonth, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type PayrollRunRow } from '@/services/payrollService';

const MONEY = { net: { label: 'To staff', color: 'var(--pay-1)' }, rest: { label: 'GOSI and taken off', color: 'var(--pay-2)' } };

function PayDay({ day, today, paid }: { day: string; today: string; paid: boolean }) {
  const left = daysTo(day, today);
  if (paid) return <Chip tone="positive" icon={CheckCircle2}>All paid</Chip>;
  return <Chip tone={left < 0 ? 'negative' : left <= 5 ? 'warning' : 'neutral'} icon={CalendarClock}>{left < 0 ? `${plural(-left, 'day')} late` : left === 0 ? 'Pay day is today' : `Pay day in ${plural(left, 'day')}`}</Chip>;
}

/** The payroll of every month. One a month: start it, fill it in, approve it, pay it. */
export default function PayrollPage() {
  const navigate = useNavigate();
  const invalidate = usePayrollInvalidation();
  const q = useQuery({ queryKey: ['payroll', 'runs'], queryFn: payrollService.runs });
  const settings = useQuery({ queryKey: ['payroll', 'settings'], queryFn: payrollService.settings });
  const people = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees });
  const [pick, setPick] = useState('');

  const runs = q.data?.runs ?? [];
  const today = q.data?.today ?? '';
  const thisMonth = q.data?.this_month ?? '';
  const has = (m: string) => runs.find((r) => r.month === m);
  // The month to work on: the oldest one not finished, else this month, else the next
  const open = [...runs].reverse().find((r) => r.status !== 'Paid');
  const focus: PayrollRunRow | undefined = open ?? has(thisMonth);
  const month = open?.month ?? (has(thisMonth) ? '' : thisMonth);
  // Beside an unfinished older month, this month can still be started
  const upcoming = !thisMonth ? '' : !has(thisMonth) ? (open ? thisMonth : '') : !open ? nextMonth(thisMonth) : '';
  const start = useMutation({
    mutationFn: (m: string) => payrollService.startRun(m),
    onSuccess: ({ id }) => { invalidate(); navigate(`/payroll/runs/${id}`); },
    onError: fail,
  });

  const working = (people.data?.employees ?? []).filter((e) => !e.has_left);
  const withSalary = working.filter((e) => e.salary);
  const setup = [
    { done: working.length > 0, label: 'Put everyone on the list', text: 'Drivers come over in one click', to: '/payroll/employees' },
    { done: working.length > 0 && working.every((e) => e.salary || e.next_salary), label: 'Set their salaries', text: 'Use a preset for many people', to: '/payroll/salaries' },
    { done: !!settings.data?.ready, label: 'Choose the ledger accounts', text: 'One button sets them up', to: '/payroll/settings' },
  ];
  const ready = settings.data && people.data;
  // Only until the first month is approved: after that a new joiner must not hide the figures
  const setupLeft = ready && !runs.some((r) => r.status !== 'Draft') ? setup.filter((s) => !s.done).length : 0;
  const year = thisMonth.slice(0, 4);
  const approved = runs.filter((r) => r.status !== 'Draft');
  const thisYear = approved.filter((r) => r.month.startsWith(year || '-'));
  const chart = Array.from({ length: 12 }, (_, i) => (thisMonth ? nextMonth(thisMonth, i - 11) : String(i))).map((m) => ({ m, r: approved.find((r) => r.month === m) }));
  const estimate = withSalary.reduce((t, e) => t + e.salary!.monthly_total, 0);
  const at = !focus ? 0 : focus.status === 'Draft' ? 1 : focus.status === 'Approved' ? 2 : 4;
  const shownMonth = focus?.month ?? month;

  return (
    <DashboardLayout active="payroll" title="Payroll">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <div className="grid gap-3 lg:grid-cols-5">
          <section className="flex flex-col rounded-xl border bg-card p-5 shadow-xs lg:col-span-3">
            {!q.data ? <Skeleton className="h-60 w-full" /> : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-semibold leading-6 text-foreground">{monthLabel(shownMonth)}</p>
                    <p className="text-xs text-muted-foreground">{focus ? (focus.status === 'Draft' ? 'Draft: nothing is in the ledger yet' : focus.status === 'Approved' ? 'Approved and in the ledger' : 'Finished') : 'Not started yet'}</p>
                  </div>
                  {focus && <PayDay day={focus.pay_day} today={today} paid={focus.status === 'Paid'} />}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-muted-foreground">{!focus ? 'About' : focus.status === 'Approved' ? 'Still to pay' : 'Net pay'}</p>
                    <p className="text-4xl font-bold leading-tight tracking-tight"><span className="mr-1.5 text-base font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(!focus ? estimate : focus.status === 'Approved' ? focus.net - focus.paid : focus.net)}</span></p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {!focus ? `${plural(withSalary.length, 'person has', 'people have')} a salary` : focus.status === 'Approved' ? `${plural(focus.unpaid_people, 'person', 'people')} of ${focus.people} waiting, ${whole(focus.paid)} paid` : `${plural(focus.people, 'person', 'people')}, ${whole(focus.gross)} before deductions`}
                    </p>
                  </div>
                  {focus && focus.status !== 'Draft' && <Ring size={76} value={focus.net ? focus.paid / focus.net : 1} label={`${Math.round((focus.paid / (focus.net || 1)) * 100)}% paid`}><span className="text-sm">{Math.round((focus.net ? focus.paid / focus.net : 1) * 100)}%</span></Ring>}
                  {!focus && withSalary.length > 0 && <Faces people={withSalary} max={6} />}
                </div>
                <Steps className="mt-6" at={at} steps={[{ label: 'Start', sub: 'Everyone filled in' }, { label: 'Check', sub: 'Overtime, absence' }, { label: 'Approve and pay', sub: 'Goes in the books' }, { label: 'Done', sub: 'Payslips ready' }]} />
                <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-4">
                  {focus ? (
                    <Button size="sm" className="h-9 gap-1.5 bg-brand px-4 text-xs text-white hover:bg-brand-hover" onClick={() => navigate(`/payroll/runs/${focus.id}`)}>{focus.status === 'Draft' ? 'Continue' : focus.status === 'Approved' ? 'Pay salaries' : 'Open'} <ArrowRight className="size-3.5" /></Button>
                  ) : (
                    <Button size="sm" className="h-9 gap-1.5 bg-brand px-4 text-xs text-white hover:bg-brand-hover" disabled={!month || start.isPending} onClick={() => start.mutate(month)}>{start.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Start {monthLabel(shownMonth)}</Button>
                  )}
                  {upcoming && <Button size="sm" variant="outline" className="h-9 text-xs" disabled={start.isPending} onClick={() => start.mutate(upcoming)}>Start {monthLabel(upcoming)}</Button>}
                  <span className="flex-1" />
                  <Input type="month" value={pick} max={thisMonth ? nextMonth(thisMonth) : undefined} onChange={(e) => setPick(e.target.value)} aria-label="Another month" className="h-9 w-40 text-xs" />
                  <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs" disabled={!/^\d{4}-\d{2}$/.test(pick) || start.isPending} onClick={() => { const r = has(pick); if (r) navigate(`/payroll/runs/${r.id}`); else start.mutate(pick); }}><CalendarPlus className="size-3.5" />{has(pick) ? 'Open' : 'Start'} this month</Button>
                </div>
              </>
            )}
          </section>

          {setupLeft > 0 ? (
            <Panel className="lg:col-span-2" title="Before the first payroll" note={`${3 - setupLeft} of 3 done`}>
              <ul className="flex flex-1 flex-col justify-center gap-2.5">
                {setup.map((s) => (
                  <li key={s.to}>
                    <Link to={s.to} className={cn('group flex items-center gap-3 rounded-lg border p-3 text-xs outline-none transition hover:border-ring/40 focus-visible:ring-2 focus-visible:ring-ring', s.done && 'bg-muted/40')}>
                      {s.done ? <CheckCircle2 className={cn('size-5 shrink-0', TONE_CLASSES.positive.fg)} /> : <Circle className="size-5 shrink-0 text-muted-foreground/50" />}
                      <span className="flex-1"><span className={cn('block font-semibold', s.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{s.label}</span>{!s.done && <span className="text-[11px] text-muted-foreground">{s.text}</span>}</span>
                      {!s.done && <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : (
            <Panel className="lg:col-span-2" title={`Salary cost in ${year}`} action={<Link to="/payroll/reports" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">Reports<ArrowRight className="size-3" /></Link>}>
              {q.data ? (
                <>
                  <p className="text-2xl font-semibold tracking-tight"><span className="mr-1 text-xs font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(thisYear.reduce((s, r) => s + r.cost, 0))}</span></p>
                  <p className="text-[11px] text-muted-foreground">{plural(thisYear.length, 'approved month')}, with the GOSI the company pays</p>
                  <span className="flex-1" />
                  {approved.length > 0 ? (
                    <>
                      <Columns className="mt-4" height={104} data={chart.map(({ m, r }) => ({ key: m, label: shortMonth(m).slice(0, 3), active: m === approved[0].month, onClick: r ? () => navigate(`/payroll/runs/${r.id}`) : undefined, parts: [{ ...MONEY.net, value: r?.net ?? 0 }, { ...MONEY.rest, value: r ? Math.max(0, r.cost - r.net) : 0 }] }))} />
                      <Legend className="mt-3" parts={Object.values(MONEY)} />
                    </>
                  ) : <p className="flex flex-1 items-center justify-center py-8 text-center text-xs text-muted-foreground">Months show here once they are approved.</p>}
                </>
              ) : <Skeleton className="h-48 w-full" />}
            </Panel>
          )}
        </div>

        <Panel title="All months" bodyClassName="px-0 pb-0">
          {q.data && runs.length === 0 && <Empty icon={Rocket} tone="info" title="No payroll yet" text="Start the first month above. Nothing reaches the ledger until you approve it." />}
          <ul>
            {runs.map((r) => {
              const done = r.net ? r.paid / r.net : 0;
              return (
                <li key={r.id} className="border-t border-border/60">
                  <Link to={`/payroll/runs/${r.id}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 text-xs outline-none hover:bg-muted/40 focus-visible:bg-muted/40 md:grid-cols-[11rem_8rem_minmax(0,1fr)_9rem_1rem]">
                    <span><span className="block text-sm font-medium text-foreground">{monthLabel(r.month)}</span><span className="text-[11px] text-muted-foreground">{plural(r.people, 'person', 'people')}</span></span>
                    <span><Chip tone={STATUS_TONE[r.status]} size="sm">{r.status === 'Approved' && r.paid > 0 ? `${r.unpaid_people} left to pay` : r.status}</Chip></span>
                    <span className="max-md:order-last max-md:col-span-3">
                      <span className="block h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chip-positive-dot" style={{ width: `${done * 100}%` }} /></span>
                      <span className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{r.status === 'Draft' ? 'Not approved yet' : `${whole(r.paid)} paid`}</span><span>Pay day {formatDate(r.pay_day)}</span></span>
                    </span>
                    <span className="text-right"><span className="fin-num block text-sm font-semibold">{formatMoney(r.net)}</span><span className="text-[11px] text-muted-foreground">net pay</span></span>
                    <ChevronRight className="size-4 text-muted-foreground max-md:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </DashboardLayout>
  );
}
