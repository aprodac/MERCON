import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, FileText, Printer } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Skeleton } from '@/components/ui/skeleton';
import { Empty, Legend, PartsBar, Person, SearchBox, type Part } from '@/components/payroll/kit';
import { monthLabel, openPayslips, plural } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type PayslipRow } from '@/services/payrollService';

const LINES = { base: { label: 'Basic', color: 'var(--pay-1)' }, allow: { label: 'Allowances', color: 'var(--pay-2)' }, extra: { label: 'Overtime and bonus', color: 'var(--pay-3)' } };
const earned = (s: PayslipRow): Part[] => [{ ...LINES.base, value: s.base_salary }, { ...LINES.allow, value: s.allowances }, { ...LINES.extra, value: s.extra }];

/** Payslips of approved months, one a person, in English and Arabic. */
export default function PayslipsPage() {
  const [pick, setPick] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['payroll', 'payslips', 'all'], queryFn: () => payrollService.payslips({}) });
  const slips = useMemo(() => q.data?.slips ?? [], [q.data]);
  const months = q.data?.months ?? [];
  const month = pick ?? months[0] ?? '';
  const ofMonth = slips.filter((s) => s.month === month);
  const term = search.trim().toLowerCase();
  // A name searches every month, so one person's payslips are together
  const rows = term ? slips.filter((s) => [s.name, s.ref_id, s.job_title].some((v) => v?.toLowerCase().includes(term))) : ofMonth;
  const paid = ofMonth.filter((s) => s.paid_date);

  return (
    <DashboardLayout active="payroll" title="Payslips">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        {q.isLoading && <Skeleton className="h-20 rounded-xl" />}
        {months.length > 0 && (
          <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Month">
            {months.map((m) => {
              const all = slips.filter((s) => s.month === m);
              const done = all.filter((s) => s.paid_date).length;
              const on = !term && m === month;
              return (
                <button key={m} type="button" aria-pressed={on} onClick={() => { setPick(m); setSearch(''); }} className={cn('flex w-40 shrink-0 flex-col gap-1 rounded-xl border bg-card p-3 text-left text-xs shadow-xs outline-none transition hover:border-ring/40 focus-visible:ring-2 focus-visible:ring-ring', on && 'border-ring ring-1 ring-ring')}>
                  <span className="font-semibold text-foreground">{monthLabel(m)}</span>
                  <span className="fin-num text-[11px] text-muted-foreground">{cur()} {whole(all.reduce((t, s) => t + s.net, 0))}</span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chip-positive-dot" style={{ width: `${(done / all.length) * 100}%` }} /></span>
                  <span className="text-[11px] text-muted-foreground">{done === all.length ? 'All paid' : `${done} of ${all.length} paid`}</span>
                </button>
              );
            })}
          </div>
        )}

        {months.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={search} onChange={setSearch} placeholder="Search a name in all months…" className="w-72" />
            <Legend parts={Object.values(LINES)} className="px-1" />
            <span className="flex-1" />
            {!term && ofMonth.length > 0 && <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => openPayslips(ofMonth[0].run_id)}><Printer className="size-3.5" /> Print all {ofMonth.length}</Button>}
          </div>
        )}

        {q.data && rows.length === 0 && (
          <div className="rounded-xl border bg-card shadow-xs">
            <Empty icon={FileText} tone="info" title={slips.length ? 'Nobody here' : 'No payslips yet'} text={slips.length ? 'Try another name.' : 'They are made when a month’s payroll is approved.'} />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((s) => (
            <article key={s.id} className="flex flex-col rounded-xl border bg-card text-xs shadow-xs">
              <div className="flex items-start gap-2 p-4 pb-3">
                <Person size="md" name={s.name} photo={s.photo} sub={term ? monthLabel(s.month) : s.job_title || s.ref_id} className="flex-1 text-sm" />
                {s.paid_date ? <Chip tone="positive" size="sm" icon={CheckCircle2}>{formatDate(s.paid_date)}</Chip> : <Chip tone="warning" size="sm" icon={Clock}>Not paid</Chip>}
              </div>
              <div className="space-y-1.5 px-4">
                <PartsBar plain parts={earned(s)} />
                <p className="flex justify-between text-muted-foreground"><span>Earned</span><span className="fin-num">{formatMoney(s.gross)}</span></p>
                <p className="flex justify-between text-muted-foreground"><span>Taken off</span><span className="fin-num">{s.taken_off > 0 ? `−${formatMoney(s.taken_off)}` : '—'}</span></p>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2 rounded-b-xl border-t border-dashed bg-muted/40 px-4 py-3">
                <span><span className="block text-[11px] text-muted-foreground">Net pay</span><span className="mr-1 text-[11px] text-muted-foreground">{cur()}</span><span className="fin-num text-lg font-semibold">{formatMoney(s.net)}</span></span>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" onClick={() => openPayslips(s.run_id, [s.id])}><FileText className="size-3.5" />Open payslip</Button>
              </div>
            </article>
          ))}
        </div>
        {ofMonth.length > 0 && !term && <p className="text-center text-[11px] text-muted-foreground">{plural(ofMonth.length, 'payslip')}, {paid.length} paid</p>}
      </div>
    </DashboardLayout>
  );
}
