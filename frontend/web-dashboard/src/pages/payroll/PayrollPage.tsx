import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarRange, CheckCircle2, Circle, Loader2 } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Figure, FigureStrip } from '@/components/finance/kit/FigureStrip';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { STATUS_TONE, fail, monthLabel, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService } from '@/services/payrollService';

const TH = 'px-3 py-2 font-medium';

/** The payroll of every month. One a month: start it, fill it in, approve it, pay it. */
export default function PayrollPage() {
  const navigate = useNavigate();
  const invalidate = usePayrollInvalidation();
  const q = useQuery({ queryKey: ['payroll', 'runs'], queryFn: payrollService.runs });
  const settings = useQuery({ queryKey: ['payroll', 'settings'], queryFn: payrollService.settings });
  const people = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees });
  const [pick, setPick] = useState('');

  const runs = q.data?.runs ?? [];
  const month = pick || q.data?.this_month || '';
  const existing = runs.find((r) => r.month === month);
  const start = useMutation({
    mutationFn: () => payrollService.startRun(month),
    onSuccess: ({ id }) => { invalidate(); navigate(`/payroll/runs/${id}`); },
    onError: fail,
  });

  const working = (people.data?.employees ?? []).filter((e) => !e.has_left);
  const steps = [
    { done: working.length > 0, label: 'Put everyone on the list', to: '/payroll/employees' },
    { done: working.length > 0 && working.every((e) => e.salary || e.next_salary), label: 'Set their salaries', to: '/payroll/salaries' },
    { done: !!settings.data?.ready, label: 'Choose the ledger accounts', to: '/payroll/settings' },
  ];
  const ready = settings.data && people.data;
  const unpaid = runs.filter((r) => r.status === 'Approved');
  const year = q.data?.this_month.slice(0, 4);
  const thisYear = runs.filter((r) => r.month.startsWith(year ?? '-') && r.status !== 'Draft');

  return (
    <DashboardLayout active="payroll" title="Payroll" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-5xl min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <FigureStrip className="flex-none shrink-0">
          <Figure label="Salaries still to pay" count={unpaid.reduce((n, r) => n + r.unpaid_people, 0)} value={`${cur()} ${formatMoney(unpaid.reduce((s, r) => s + r.net - r.paid, 0))}`} tone={unpaid.length ? TONE_CLASSES.warning.fg : null} loading={!q.data} />
          <Figure label={`Salary cost in ${year ?? ''}`} value={`${cur()} ${formatMoney(thisYear.reduce((s, r) => s + r.cost, 0))}`} sub="Approved months, with company GOSI" loading={!q.data} />
          <div className="ml-auto flex items-center gap-2 pr-1">
            <Input type="month" value={month} onChange={(e) => setPick(e.target.value)} aria-label="Month" className="h-8 w-40 text-xs" />
            {existing ? (
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigate(`/payroll/runs/${existing.id}`)}>Open {monthLabel(month)}</Button>
            ) : (
              <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!/^\d{4}-\d{2}$/.test(month) || start.isPending} onClick={() => start.mutate()}>
                {start.isPending && <Loader2 className="size-3.5 animate-spin" />} Start {month && monthLabel(month)}
              </Button>
            )}
          </div>
        </FigureStrip>

        {ready && steps.some((s) => !s.done) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border bg-card px-4 py-2.5 text-xs shadow-xs">
            <span className="flex items-center gap-1.5 font-medium"><AlertTriangle className={cn('size-3.5', TONE_CLASSES.warning.fg)} /> Before the first payroll</span>
            {steps.map((s) => (
              <Link key={s.to} to={s.to} className={cn('flex items-center gap-1.5 hover:underline', s.done ? 'text-muted-foreground' : 'font-medium text-foreground')}>
                {s.done ? <CheckCircle2 className={cn('size-3.5', TONE_CLASSES.positive.fg)} /> : <Circle className="size-3.5 text-muted-foreground" />} {s.label}
              </Link>
            ))}
          </div>
        )}

        <ScrollTableCard>
          <table className="w-full min-w-[680px] text-xs">
            <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
              <tr className="border-b text-left">
                <th className={TH}>Month</th><th className={TH}>Status</th><th className={cn(TH, 'text-right')}>People</th><th className={cn(TH, 'text-right')}>Pay before deductions</th><th className={cn(TH, 'text-right')}>Net pay</th><th className={cn(TH, 'text-right')}>Paid</th><th className={TH}>Pay day</th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading && Array.from({ length: 4 }, (_, i) => <tr key={i} className="border-b border-border/60"><td colSpan={7} className="px-3 py-2"><Skeleton className="h-5 w-full" /></td></tr>)}
              {q.data && runs.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-12 text-center">
                    <CalendarRange className="mx-auto mb-2 size-5 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">No payroll yet</p>
                    <p className="mt-1 text-muted-foreground">Choose the month at the top and start it. Nothing reaches the ledger until you approve.</p>
                  </td>
                </tr>
              )}
              {runs.map((r) => {
                const late = r.status !== 'Paid' && !!q.data && r.pay_day < q.data.today;
                return (
                  <tr key={r.id} onClick={() => navigate(`/payroll/runs/${r.id}`)} className="cursor-pointer border-b border-border/60 hover:bg-muted/40">
                    <td className="px-3 py-2.5"><Link to={`/payroll/runs/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-foreground hover:underline">{monthLabel(r.month)}</Link></td>
                    <td className="px-3 py-2.5"><Chip tone={STATUS_TONE[r.status]} size="sm">{r.status === 'Approved' && r.paid > 0 ? `${r.unpaid_people} left to pay` : r.status}</Chip></td>
                    <td className="fin-num px-3 py-2.5 text-right">{r.people}</td>
                    <td className="fin-num px-3 py-2.5 text-right">{formatMoney(r.gross)}</td>
                    <td className="fin-num px-3 py-2.5 text-right font-semibold">{formatMoney(r.net)}</td>
                    <td className="fin-num px-3 py-2.5 text-right text-muted-foreground">{r.paid ? formatMoney(r.paid) : '—'}</td>
                    <td className={cn('whitespace-nowrap px-3 py-2.5', late ? TONE_CLASSES.negative.fg : 'text-muted-foreground')}>{formatDate(r.pay_day)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollTableCard>
      </div>
    </DashboardLayout>
  );
}
