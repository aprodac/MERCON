import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Printer, Search } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { monthLabel, openPayslips } from '@/lib/payroll';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService } from '@/services/payrollService';

const ALL = 'all';
const TH = 'px-3 py-2 font-medium';

/** Payslips of approved months, one a person, in English and Arabic. */
export default function PayslipsPage() {
  const [pick, setPick] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const months = useQuery({ queryKey: ['payroll', 'payslips', 'all'], queryFn: () => payrollService.payslips({}) });
  const month = pick ?? months.data?.months[0] ?? ALL;
  const term = search.trim().toLowerCase();
  const rows = (months.data?.slips ?? []).filter((s) => (month === ALL || s.month === month) && (!term || [s.name, s.ref_id, s.job_title].some((v) => v?.toLowerCase().includes(term))));
  const oneRun = rows.length > 0 && rows.every((r) => r.run_id === rows[0].run_id);
  return (
    <DashboardLayout active="payroll" title="Payslips" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-5xl min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <ScrollTableCard
          toolbar={
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={month} onValueChange={(v) => v && setPick(v)}>
                  <SelectTrigger className="h-8 w-44 text-xs" aria-label="Month"><SelectValue>{month === ALL ? 'All months' : monthLabel(month)}</SelectValue></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL} className="text-xs">All months</SelectItem>
                    {months.data?.months.map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="relative w-56 max-w-full">
                  <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name…" aria-label="Search payslips" className="h-8 pl-8 text-xs" />
                </div>
              </div>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={!oneRun} title={oneRun ? undefined : 'Choose one month first'} onClick={() => openPayslips(rows[0].run_id, term ? rows.map((r) => r.id) : undefined)}>
                <Printer className="size-3.5" /> Print {oneRun ? `these ${rows.length}` : 'all'}
              </Button>
            </>
          }
        >
          <table className="w-full min-w-[640px] text-xs">
            <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
              <tr className="border-b text-left"><th className={TH}>Name</th><th className={TH}>Month</th><th className={cn(TH, 'text-right')}>Pay before deductions</th><th className={cn(TH, 'text-right')}>Net pay</th><th className={TH}>Paid on</th><th className={TH} /></tr>
            </thead>
            <tbody>
              {months.isLoading && Array.from({ length: 5 }, (_, i) => <tr key={i} className="border-b border-border/60"><td colSpan={6} className="px-3 py-2"><Skeleton className="h-5 w-full" /></td></tr>)}
              {months.data && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center">
                    <FileText className="mx-auto mb-2 size-5 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">{months.data.slips.length ? 'Nobody here' : 'No payslips yet'}</p>
                    {!months.data.slips.length && <p className="mt-1 text-muted-foreground">They are made when a month&apos;s payroll is approved.</p>}
                  </td>
                </tr>
              )}
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-border/60 hover:bg-muted/40">
                  <td className="px-3 py-2"><span className="font-medium text-foreground">{s.name}</span><span className="ml-1.5 text-muted-foreground">{s.job_title || s.ref_id}</span></td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{monthLabel(s.month)}</td>
                  <td className="fin-num px-3 py-2 text-right">{formatMoney(s.gross)}</td>
                  <td className="fin-num px-3 py-2 text-right font-semibold">{formatMoney(s.net)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{s.paid_date ? formatDate(s.paid_date) : <span className={TONE_CLASSES.warning.fg}>Not yet</span>}</td>
                  <td className="px-3 py-2 text-right"><Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => openPayslips(s.run_id, [s.id])}>Open payslip</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTableCard>
      </div>
    </DashboardLayout>
  );
}
