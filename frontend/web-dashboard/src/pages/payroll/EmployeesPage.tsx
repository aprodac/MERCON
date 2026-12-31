import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, Truck, Users } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Figure, FigureStrip } from '@/components/finance/kit/FigureStrip';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { AddDriversSheet } from '@/components/payroll/AddDriversSheet';
import { EmployeeSheet } from '@/components/payroll/EmployeeSheet';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService, type Employee } from '@/services/payrollService';

type Show = 'working' | 'salary' | 'papers' | 'bank' | 'left';
const daysTo = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
const TH = 'px-3 py-2 font-medium';

/** Everyone the company pays, drivers and office alike, on one list. No login is needed to be on it. */
export default function EmployeesPage() {
  const q = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees });
  const [show, setShow] = useState<Show>('working');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [addingDrivers, setAddingDrivers] = useState(false);

  const today = q.data?.today ?? '';
  const all = useMemo(() => q.data?.employees ?? [], [q.data]);
  const drivers = q.data?.drivers_to_add ?? [];
  const working = all.filter((e) => !e.has_left);
  const groups: Record<Show, Employee[]> = {
    working,
    salary: working.filter((e) => !e.salary),
    papers: working.filter((e) => e.id_expiry && daysTo(e.id_expiry, today) <= 60),
    bank: working.filter((e) => e.pay_method === 'Bank' && !e.iban),
    left: all.filter((e) => e.has_left),
  };
  const term = search.trim().toLowerCase();
  const rows = groups[show].filter((e) => !term || [e.name, e.full_name_ar, e.ref_id, e.driver_ref, e.job_title, e.department, e.phone, e.id_number].some((v) => v?.toLowerCase().includes(term)));
  const departments = [...new Set(all.map((e) => e.department).filter((d): d is string => !!d))].sort();
  const warn = (n: number) => (n ? TONE_CLASSES.warning.fg : null);

  return (
    <DashboardLayout active="payroll" title="Employees" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-6xl min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <FigureStrip className="flex-none shrink-0">
          <Figure label="Working now" value={working.length} loading={!q.data} onClick={() => setShow('working')} active={show === 'working'} />
          <Figure label="No salary set" value={groups.salary.length} tone={warn(groups.salary.length)} loading={!q.data} onClick={() => setShow('salary')} active={show === 'salary'} />
          <Figure label="Iqama ending in 60 days" value={groups.papers.length} tone={warn(groups.papers.length)} loading={!q.data} onClick={() => setShow('papers')} active={show === 'papers'} />
          <Figure label="No IBAN" value={groups.bank.length} tone={warn(groups.bank.length)} loading={!q.data} onClick={() => setShow('bank')} active={show === 'bank'} />
          <div className="ml-auto flex items-center gap-2 pr-1">
            {drivers.length > 0 && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setAddingDrivers(true)}><Truck className="size-3.5" /> Add drivers ({drivers.length})</Button>
            )}
            <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setOpenId('new')}><Plus className="size-3.5" /> Add employee</Button>
          </div>
        </FigureStrip>

        <ScrollTableCard
          toolbar={
            <>
              <div className="relative w-64 max-w-full">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, job, iqama…" aria-label="Search employees" className="h-8 pl-8 text-xs" />
              </div>
              <SegmentedControl aria-label="Show" value={show === 'left' ? 'left' : 'working'} onChange={(v) => setShow(v)} options={[{ value: 'working', label: 'Working now' }, { value: 'left', label: `Left (${groups.left.length})` }]} />
            </>
          }
        >
          <table className="w-full min-w-[820px] text-xs">
            <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
              <tr className="border-b text-left">
                <th className={TH}>Name</th><th className={TH}>Job</th><th className={TH}>Joined</th><th className={TH}>Iqama / ID</th><th className={TH}>Paid by</th><th className={cn(TH, 'text-right')}>Salary per month</th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading && Array.from({ length: 6 }, (_, i) => <tr key={i} className="border-b border-border/60"><td colSpan={6} className="px-3 py-2"><Skeleton className="h-5 w-full" /></td></tr>)}
              {q.isError && <tr><td colSpan={6} className="px-3 py-12 text-center text-sm text-muted-foreground">The list could not be loaded. Refresh the page.</td></tr>}
              {q.data && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center">
                    <Users className="mx-auto mb-2 size-5 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">{all.length ? 'Nobody here' : 'Nobody on the list yet'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{all.length ? 'Try another search or filter.' : drivers.length ? 'Start with “Add drivers”, then add the office staff.' : 'Add the first person with “Add employee”.'}</p>
                  </td>
                </tr>
              )}
              {rows.map((e) => {
                const left = e.id_expiry ? daysTo(e.id_expiry, today) : null;
                return (
                  <tr key={e.id} onClick={() => setOpenId(e.id)} className="cursor-pointer border-b border-border/60 hover:bg-muted/40">
                    <td className="px-3 py-2">
                      <button type="button" className="font-medium text-foreground outline-none focus-visible:underline">{e.name}</button>
                      <span className="ml-1.5 text-muted-foreground">{e.ref_id}</span>
                      {e.driver_id && <Chip tone="info" size="sm" className="ml-1.5">Driver</Chip>}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{[e.job_title, e.department].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{e.joining_date ? formatDate(e.joining_date) : '—'}{e.leaving_date && ` – ${formatDate(e.leaving_date)}`}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="text-muted-foreground">{e.id_number || '—'}</span>
                      {left !== null && left <= 60 && <span className={cn('ml-1.5', left < 0 ? TONE_CLASSES.negative.fg : TONE_CLASSES.warning.fg)}>{left < 0 ? `expired ${formatDate(e.id_expiry)}` : `${left} days left`}</span>}
                    </td>
                    <td className="px-3 py-2">{e.pay_method === 'Cash' ? 'Cash' : e.iban ? `Bank …${e.iban.slice(-4)}` : <span className={TONE_CLASSES.warning.fg}>No IBAN</span>}</td>
                    <td className="fin-num px-3 py-2 text-right font-semibold">{e.salary ? formatMoney(e.salary.monthly_total) : <span className={cn('font-sans font-normal', TONE_CLASSES.warning.fg)}>Not set</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollTableCard>
      </div>
      <EmployeeSheet employee={openId === 'new' ? 'new' : all.find((e) => e.id === openId) ?? null} onClose={() => setOpenId(null)} departments={departments} />
      <AddDriversSheet open={addingDrivers} onClose={() => setAddingDrivers(false)} drivers={drivers} />
    </DashboardLayout>
  );
}
