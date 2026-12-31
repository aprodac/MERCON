import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Coins, Layers, TrendingUp, Users, Wallet } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip } from '@/components/ui/chip';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Empty, Faces, Legend, PartsBar, Person, SearchBox, payParts, type Part } from '@/components/payroll/kit';
import { PresetsPanel } from '@/components/payroll/PresetsPanel';
import { SalarySheet } from '@/components/payroll/SalarySheet';
import { PAY_PARTS, monthLabel, plural } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type Employee } from '@/services/payrollService';

const TEAM = 'No department';
/** How much the last raise was, when there is a salary before the present one. */
const lastRaise = (e: Employee) => {
  const i = e.salaries.findIndex((s) => s.id === e.salary?.id);
  const before = i >= 0 ? e.salaries[i + 1] : undefined;
  return e.salary && before && before.monthly_total > 0 ? ((e.salary.monthly_total - before.monthly_total) / before.monthly_total) * 100 : null;
};

/** What everyone earns each month. A raise is a new salary from a day, so past months keep the old one. */
export default function SalarySetupPage() {
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ['payroll', 'employees'], queryFn: payrollService.employees });
  const t = useQuery({ queryKey: ['payroll', 'templates'], queryFn: payrollService.templates });
  const [tab, setTab] = useState<'people' | 'presets'>('people');
  const [search, setSearch] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);

  const working = useMemo(() => (q.data?.employees ?? []).filter((e) => !e.has_left), [q.data]);
  const missing = working.filter((e) => !e.salary);
  const paid = working.filter((e) => e.salary);
  const term = search.trim().toLowerCase();
  const rows = (onlyMissing ? missing : working).filter((e) => !term || [e.name, e.ref_id, e.job_title, e.department].some((v) => v?.toLowerCase().includes(term)));
  const teams = [...new Set(rows.map((e) => e.department || TEAM))].sort((a, b) => Number(a === TEAM) - Number(b === TEAM) || a.localeCompare(b));
  const chosen = working.filter((e) => picked.has(e.id));
  const personId = params.get('person');
  const person = personId ? (q.data?.employees ?? []).find((e) => e.id === personId) : undefined;
  const openPerson = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('person', id); else n.delete('person'); return n; }, { replace: true });
  const sheet = bulk ? chosen : person ? [person] : null;
  const pick = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const total = paid.reduce((s, e) => s + e.salary!.monthly_total, 0);
  const parts = PAY_PARTS.map((p): Part & { value: number } => ({ label: p.label, color: p.color, value: paid.reduce((s, e) => s + e.salary![p.key], 0) }));
  const planned = working.filter((e) => e.next_salary);
  const top = Math.max(1, ...working.map((e) => e.salary?.monthly_total ?? 0));
  const byTeam = [...new Set(paid.map((e) => e.department || TEAM))].map((d) => ({ d, n: paid.filter((e) => (e.department || TEAM) === d) })).map(({ d, n }) => ({ d, count: n.length, sum: n.reduce((s, e) => s + e.salary!.monthly_total, 0) })).sort((a, b) => b.sum - a.sum);

  return (
    <DashboardLayout active="payroll" title="Salary setup">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <div className="grid gap-3 lg:grid-cols-5">
          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs lg:col-span-3">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Wallet className="size-4" />Salaries every month</span>
            {q.data ? (
              <>
                <p className="text-4xl font-bold leading-none tracking-tight"><span className="mr-1.5 text-base font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(total)}</span></p>
                <p className="text-xs text-muted-foreground">{plural(paid.length, 'person', 'people')}, {cur()} {whole(paid.length ? total / paid.length : 0)} each on average. Pay per trip is apart, in <Link to="/finance/driver-pay" className="font-medium underline underline-offset-2">Driver pay</Link>.</p>
                <PartsBar parts={parts} height="h-3" className="mt-1" />
                <Legend parts={parts} values />
              </>
            ) : <Skeleton className="h-28 w-full" />}
          </section>
          <section className="flex flex-col gap-2.5 rounded-xl border bg-card p-4 shadow-xs lg:col-span-2">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Users className="size-4" />By department</span>
            {byTeam.length === 0 && <p className="my-auto text-center text-xs text-muted-foreground">Shows once salaries are set.</p>}
            {byTeam.slice(0, 5).map((x) => (
              <div key={x.d} className="text-xs">
                <p className="flex justify-between gap-3"><span className="truncate font-medium text-foreground">{x.d} <span className="font-normal text-muted-foreground">· {x.count}</span></span><span className="fin-num font-medium">{whole(x.sum)}</span></p>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(x.sum / byTeam[0].sum) * 100}%`, background: 'var(--pay-1)' }} /></span>
              </div>
            ))}
          </section>
        </div>

        {(missing.length > 0 || planned.length > 0) && (
          <div className="flex flex-wrap gap-2 text-xs">
            {missing.length > 0 && (
              <button type="button" aria-pressed={onlyMissing} onClick={() => { setTab('people'); setOnlyMissing((v) => !v); }} className={cn('flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}>
                <AlertTriangle className={cn('size-4', TONE_CLASSES.warning.fg)} />
                <Faces people={missing} max={5} />
                <span><span className="font-semibold text-foreground">{plural(missing.length, 'person has', 'people have')} no salary.</span> <span className="underline underline-offset-2">{onlyMissing ? 'Show everyone' : 'Show them'}</span></span>
              </button>
            )}
            {planned.length > 0 && (
              <span className={cn('flex items-center gap-2.5 rounded-xl border px-3.5 py-2', TONE_CLASSES.positive.bg, TONE_CLASSES.positive.border)}>
                <TrendingUp className={cn('size-4', TONE_CLASSES.positive.fg)} /><Faces people={planned} max={5} />
                <span><span className="font-semibold text-foreground">{plural(planned.length, 'raise')} planned:</span> {planned.slice(0, 2).map((e) => `${e.name}, ${monthLabel(e.next_salary!.effective_from)}`).join('; ')}{planned.length > 2 && ` and ${planned.length - 2} more`}</span>
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl aria-label="View" value={tab} onChange={setTab} options={[{ value: 'people', label: 'People' }, { value: 'presets', label: `Presets${t.data?.length ? ` (${t.data.length})` : ''}` }]} />
          {tab === 'people' && <SearchBox value={search} onChange={setSearch} placeholder="Search name or job…" />}
          <span className="flex-1" />
          {tab === 'people' && rows.length > 0 && (
            <>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={rows.every((r) => picked.has(r.id))} aria-label="Choose everyone shown" onCheckedChange={(c) => pick(rows.map((r) => r.id), !!c)} />Everyone</label>
              <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!chosen.length} title={chosen.length ? undefined : 'Tick people first'} onClick={() => setBulk(true)}><Coins className="size-3.5" />Set salary{chosen.length ? ` for ${chosen.length}` : ''}</Button>
            </>
          )}
        </div>

        {tab === 'presets' ? <PresetsPanel templates={t.data ?? []} /> : (
          <>
            {q.isLoading && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
            {q.data && rows.length === 0 && (
              <div className="rounded-xl border bg-card shadow-xs">
                <Empty icon={Coins} tone="info" title={working.length ? 'Nobody here' : 'Nobody on the list yet'} text={working.length ? 'Try another search.' : <>Add people on the <Link to="/payroll/employees" className="font-medium underline underline-offset-2">Employees</Link> page first.</>} />
              </div>
            )}
            {teams.map((team) => {
              const group = rows.filter((e) => (e.department || TEAM) === team);
              return (
                <section key={team} className="overflow-hidden rounded-xl border bg-card text-xs shadow-xs">
                  <header className="flex items-center gap-2.5 border-b bg-muted/40 px-4 py-2">
                    <Checkbox checked={group.every((e) => picked.has(e.id))} aria-label={`Choose everyone in ${team}`} onCheckedChange={(c) => pick(group.map((e) => e.id), !!c)} />
                    <Layers className="size-3.5 text-muted-foreground" />
                    <span className="font-semibold text-foreground">{team}</span><span className="text-muted-foreground">{plural(group.length, 'person', 'people')}</span>
                    <span className="fin-num ml-auto font-semibold">{whole(group.reduce((s, e) => s + (e.salary?.monthly_total ?? 0), 0))}</span>
                  </header>
                  <ul>
                    {group.map((e) => {
                      const s = e.salary;
                      const raise = lastRaise(e);
                      return (
                        <li key={e.id} onClick={() => openPerson(e.id)} className={cn('grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5 last:border-0 hover:bg-muted/40 md:grid-cols-[auto_minmax(0,15rem)_minmax(0,1fr)_10rem]', picked.has(e.id) && 'bg-muted/40')}>
                          <span onClick={(ev) => ev.stopPropagation()}><Checkbox checked={picked.has(e.id)} onCheckedChange={(c) => pick([e.id], !!c)} aria-label={`Choose ${e.name}`} /></span>
                          <button type="button" className="min-w-0 text-left outline-none focus-visible:underline"><Person name={e.name} photo={e.photo} sub={e.job_title || e.ref_id} /></button>
                          <span className="max-md:order-last max-md:col-span-3">
                            {s ? (
                              <>
                                <PartsBar plain max={top} parts={payParts(s)} height="h-2.5" />
                                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1"><Legend values parts={payParts(s).filter((p) => p.value > 0)} />{s.fixed_deduction > 0 && <span className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>−{whole(s.fixed_deduction)} every month</span>}</span>
                              </>
                            ) : <span className={cn('font-medium', TONE_CLASSES.warning.fg)}>No salary set. Click to set it.</span>}
                          </span>
                          <span className="text-right">
                            <span className="fin-num block text-base font-semibold">{s ? whole(s.monthly_total) : '—'}</span>
                            <span className="flex flex-wrap items-center justify-end gap-1 text-[11px] text-muted-foreground">
                              {raise !== null && Math.abs(raise) >= 0.5 && <Chip tone={raise > 0 ? 'positive' : 'negative'} size="sm">{raise > 0 ? '+' : '−'}{Math.abs(raise).toFixed(0)}%</Chip>}
                              {s && <span className="whitespace-nowrap">since {formatDate(s.effective_from)}</span>}
                            </span>
                            {e.next_salary && <span className={cn('block text-[11px]', TONE_CLASSES.info.fg)}>{whole(e.next_salary.monthly_total)} from {formatDate(e.next_salary.effective_from)}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </div>
      <SalarySheet people={sheet} today={q.data?.today ?? ''} templates={t.data ?? []} onClose={() => { if (bulk) { setBulk(false); setPicked(new Set()); } openPerson(null); }} />
    </DashboardLayout>
  );
}
