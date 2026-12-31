import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CalendarDays, IdCard, Landmark, LayoutGrid, List, Plus, Truck, UserCheck, Users, Wallet } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { AddDriversSheet } from '@/components/payroll/AddDriversSheet';
import { EmployeeSheet } from '@/components/payroll/EmployeeSheet';
import { Empty, Legend, PartsBar, Person, SearchBox, Tile, Tiles, payParts, type Part } from '@/components/payroll/kit';
import { PAY_PARTS, daysTo, plural } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type Employee } from '@/services/payrollService';

type Show = 'working' | 'papers' | 'notready' | 'left';
const ALL = 'all';
const missingOf = (e: Employee) => [!e.salary && 'salary', e.pay_method === 'Bank' && !e.iban && 'IBAN', !e.joining_date && 'joining date'].filter((x): x is string => !!x);

/** Iqama: red once it is over, amber in its last 60 days. */
function Papers({ e, today }: { e: Employee; today: string }) {
  const left = e.id_expiry ? daysTo(e.id_expiry, today) : null;
  const tone = left === null ? 'neutral' : left < 0 ? 'negative' : left <= 60 ? 'warning' : 'positive';
  return <Chip tone={tone} size="sm" title={e.id_number ? `Iqama / ID ${e.id_number}` : undefined} icon={IdCard}>{left === null ? 'No iqama date' : left < 0 ? 'Iqama expired' : left <= 60 ? `Iqama ${plural(left, 'day')}` : 'Iqama OK'}</Chip>;
}
function Bank({ e }: { e: Employee }) {
  if (e.pay_method === 'Cash') return <Chip tone="neutral" size="sm" icon={Banknote}>Cash</Chip>;
  return e.iban ? <Chip tone="positive" size="sm" title={e.iban} icon={Landmark}>…{e.iban.slice(-4)}</Chip> : <Chip tone="warning" size="sm" icon={Landmark}>No IBAN</Chip>;
}
const since = (e: Employee, today: string) => {
  if (e.leaving_date) return `Left ${formatDate(e.leaving_date)}`;
  if (!e.joining_date) return 'No joining date';
  const months = Math.max(0, Math.floor(-daysTo(e.joining_date, today) / 30.44));
  return months < 1 ? 'New this month' : months < 12 ? plural(months, 'month') : plural(Math.floor(months / 12), 'year');
};

/** Everyone the company pays, drivers and office alike, on one list. No login is needed to be on it. */
export default function EmployeesPage() {
  const q = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees });
  const [show, setShow] = useState<Show>('working');
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [team, setTeam] = useState(ALL);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [addingDrivers, setAddingDrivers] = useState(false);

  const today = q.data?.today ?? '';
  const all = useMemo(() => q.data?.employees ?? [], [q.data]);
  const drivers = q.data?.drivers_to_add ?? [];
  const working = all.filter((e) => !e.has_left);
  const until = (e: Employee) => (e.id_expiry ? daysTo(e.id_expiry, today) : null);
  const expired = working.filter((e) => (until(e) ?? 1) < 0);
  const soon = working.filter((e) => { const d = until(e); return d !== null && d >= 0 && d <= 60; });
  const undated = working.filter((e) => until(e) === null);
  const notReady = working.filter((e) => missingOf(e).length > 0);
  const groups: Record<Show, Employee[]> = { working, papers: [...expired, ...soon], notready: notReady, left: all.filter((e) => e.has_left) };
  const term = search.trim().toLowerCase();
  const departments = [...new Set(all.map((e) => e.department).filter((d): d is string => !!d))].sort();
  const rows = groups[show].filter((e) => (team === ALL || e.department === team) && (!term || [e.name, e.full_name_ar, e.ref_id, e.driver_ref, e.job_title, e.department, e.phone, e.id_number].some((v) => v?.toLowerCase().includes(term))));
  const onDrivers = working.filter((e) => e.driver_id).length;
  const monthly = PAY_PARTS.map((p): Part => ({ label: p.label, color: p.color, value: working.reduce((t, e) => t + (e.salary?.[p.key] ?? 0), 0) }));
  const topPay = Math.max(1, ...rows.map((e) => e.salary?.monthly_total ?? 0));
  const pick = (s: Show) => setShow((x) => (x === s ? 'working' : s));

  return (
    <DashboardLayout active="payroll" title="Employees">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <Tiles>
          <Tile icon={Users} tone="info" label="People working" value={working.length} loading={!q.data} onClick={() => setShow('working')} active={show === 'working'}
            foot={<Legend values parts={[{ label: 'Drivers', color: 'var(--pay-1)', value: onDrivers }, { label: 'Office and others', color: 'var(--pay-2)', value: working.length - onDrivers }]} />}>
            <PartsBar plain parts={[{ label: 'Drivers', color: 'var(--pay-1)', value: onDrivers }, { label: 'Office and others', color: 'var(--pay-2)', value: working.length - onDrivers }]} />
          </Tile>
          <Tile icon={Wallet} tone="violet" label="Salaries a month" unit={cur()} value={whole(working.reduce((t, e) => t + (e.salary?.monthly_total ?? 0), 0))} loading={!q.data} to="/payroll/salaries" foot="Open salary setup">
            <PartsBar plain parts={monthly} />
          </Tile>
          <Tile icon={IdCard} tone={expired.length ? 'negative' : soon.length ? 'warning' : 'positive'} label="Iqamas to renew" value={expired.length + soon.length} loading={!q.data} onClick={() => pick('papers')} active={show === 'papers'}
            foot={<>{expired.length > 0 && <span className={cn('font-semibold', TONE_CLASSES.negative.fg)}>{expired.length} expired</span>}{soon.length > 0 && <span className={cn('font-semibold', TONE_CLASSES.warning.fg)}>{soon.length} in 60 days</span>}{!expired.length && !soon.length && <span>Nothing in the next 60 days</span>}{undated.length > 0 && <span>{undated.length} without a date</span>}</>}>
            <PartsBar plain max={working.length} parts={[{ label: 'Expired', color: 'var(--chip-negative-dot)', value: expired.length }, { label: 'In 60 days', color: 'var(--chip-warning-dot)', value: soon.length }, { label: 'OK', color: 'var(--chip-positive-dot)', value: working.length - expired.length - soon.length - undated.length }]} />
          </Tile>
          <Tile icon={UserCheck} tone={notReady.length ? 'warning' : 'positive'} label="Ready to be paid" value={`${working.length - notReady.length} of ${working.length}`} loading={!q.data} onClick={() => pick('notready')} active={show === 'notready'}
            foot={notReady.length ? <span className={cn('font-semibold', TONE_CLASSES.warning.fg)}>{plural(notReady.length, 'person', 'people')} missing something</span> : 'Salary, bank and joining date are set'}>
            <PartsBar plain max={Math.max(1, working.length)} parts={[{ label: 'Ready', color: 'var(--chip-positive-dot)', value: working.length - notReady.length }]} />
          </Tile>
        </Tiles>

        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={search} onChange={setSearch} placeholder="Search name, job, iqama…" />
          {departments.length > 1 && (
            <Select value={team} onValueChange={(v) => v && setTeam(v)}>
              <SelectTrigger className="h-8 w-40 bg-card text-xs" aria-label="Department"><SelectValue>{team === ALL ? 'All departments' : team}</SelectValue></SelectTrigger>
              <SelectContent><SelectItem value={ALL} className="text-xs">All departments</SelectItem>{departments.map((d) => <SelectItem key={d} value={d} className="text-xs">{d}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <SegmentedControl aria-label="Show" value={show === 'left' ? 'left' : 'working'} onChange={(v) => setShow(v)} options={[{ value: 'working', label: 'Working' }, { value: 'left', label: `Left (${groups.left.length})` }]} />
          <span className="flex-1" />
          <span className="flex rounded-lg border bg-muted p-[3px]">
            {([['cards', LayoutGrid, 'Cards'], ['list', List, 'List']] as const).map(([v, Icon, l]) => <button key={v} type="button" aria-label={l} title={l} aria-pressed={view === v} onClick={() => setView(v)} className={cn('flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', view === v ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground')}><Icon className="size-3.5" /></button>)}
          </span>
          {drivers.length > 0 && <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setAddingDrivers(true)}><Truck className="size-3.5" /> Add drivers ({drivers.length})</Button>}
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setOpenId('new')}><Plus className="size-3.5" /> Add employee</Button>
        </div>

        {q.isLoading && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>}
        {q.isError && <Empty icon={Users} title="The list could not be loaded" text="Refresh the page to try again." />}
        {q.data && rows.length === 0 && (
          <div className="rounded-xl border bg-card shadow-xs">
            <Empty icon={Users} tone="info" title={all.length ? 'Nobody here' : 'Nobody on the list yet'} text={all.length ? 'Try another search or filter.' : 'Bring in your drivers first, then add the office staff. Nobody needs a login.'}>
              {!all.length && drivers.length > 0 && <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setAddingDrivers(true)}><Truck className="size-3.5" /> Add {plural(drivers.length, 'driver')}</Button>}
            </Empty>
          </div>
        )}

        {view === 'cards' && rows.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((e) => {
              const missing = missingOf(e).filter((m) => m !== 'IBAN');
              return (
                <button key={e.id} type="button" onClick={() => setOpenId(e.id)} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left text-xs shadow-xs outline-none transition hover:border-ring/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-start gap-3">
                    <Person size="lg" name={e.name} photo={e.photo} sub={[e.job_title, e.department !== e.job_title && e.department].filter(Boolean).join(' · ') || 'No job set'} className="flex-1 text-sm" />
                    <span className="shrink-0 text-[11px] text-muted-foreground">{e.ref_id}</span>
                  </span>
                  <span className="block">
                    <span className="flex items-baseline justify-between gap-2">
                      {e.salary ? <span><span className="mr-1 text-[11px] text-muted-foreground">{cur()}</span><span className="fin-num text-lg font-semibold text-foreground">{whole(e.salary.monthly_total)}</span><span className="text-[11px] text-muted-foreground"> a month</span></span>
                        : <span className={cn('text-sm font-semibold', TONE_CLASSES.warning.fg)}>No salary set</span>}
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><CalendarDays className="size-3" />{since(e, today)}</span>
                    </span>
                    <PartsBar plain className="mt-2" parts={e.salary ? payParts(e.salary) : []} />
                  </span>
                  <span className="flex flex-wrap gap-1.5"><Papers e={e} today={today} /><Bank e={e} />{e.driver_id && <Chip tone="info" size="sm" icon={Truck}>Driver</Chip>}{missing.includes('joining date') && <Chip tone="warning" size="sm">No joining date</Chip>}</span>
                </button>
              );
            })}
          </div>
        )}

        {view === 'list' && rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
            <table className="w-full min-w-[860px] text-xs">
              <thead className="text-[11px] text-muted-foreground"><tr className="border-b text-left">{['Name', 'With us', 'Iqama', 'Paid by'].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}<th className="w-[34%] px-4 py-2.5 font-medium">Salary a month</th></tr></thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id} onClick={() => setOpenId(e.id)} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/40">
                    <td className="px-4 py-2"><button type="button" className="text-left outline-none focus-visible:underline"><Person name={e.name} photo={e.photo} sub={[e.ref_id, e.job_title].filter(Boolean).join(' · ')} /></button></td>
                    <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">{since(e, today)}</td>
                    <td className="px-4 py-2"><Papers e={e} today={today} /></td>
                    <td className="px-4 py-2"><Bank e={e} /></td>
                    <td className="px-4 py-2">{e.salary ? <span className="flex items-center gap-3"><span className="fin-num w-16 shrink-0 text-right font-semibold">{whole(e.salary.monthly_total)}</span><PartsBar plain max={topPay} parts={payParts(e.salary)} /></span> : <span className={cn('font-medium', TONE_CLASSES.warning.fg)}>No salary set</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.some((e) => e.salary) && <div className="flex items-center justify-center gap-3 pb-2 text-[11px] text-muted-foreground"><Legend parts={PAY_PARTS} /></div>}
      </div>
      <EmployeeSheet employee={openId === 'new' ? 'new' : all.find((e) => e.id === openId) ?? null} onClose={() => setOpenId(null)} departments={departments} />
      <AddDriversSheet open={addingDrivers} onClose={() => setAddingDrivers(false)} drivers={drivers} />
    </DashboardLayout>
  );
}
