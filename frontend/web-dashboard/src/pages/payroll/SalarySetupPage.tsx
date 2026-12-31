import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Coins, Search } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Figure, FigureStrip } from '@/components/finance/kit/FigureStrip';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { PresetsPanel } from '@/components/payroll/PresetsPanel';
import { SalarySheet } from '@/components/payroll/SalarySheet';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService } from '@/services/payrollService';

const amount = (v?: number) => (v ? formatMoney(v) : '—');
const TH = 'px-3 py-2 font-medium';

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
  const term = search.trim().toLowerCase();
  const rows = (onlyMissing ? missing : working).filter((e) => !term || [e.name, e.ref_id, e.job_title, e.department].some((v) => v?.toLowerCase().includes(term)));
  const chosen = working.filter((e) => picked.has(e.id));
  const personId = params.get('person');
  const person = personId ? (q.data?.employees ?? []).find((e) => e.id === personId) : undefined;
  const openPerson = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('person', id); else n.delete('person'); return n; }, { replace: true });
  const sheet = bulk ? chosen : person ? [person] : null;
  const toggle = (id: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));

  return (
    <DashboardLayout active="payroll" title="Salary setup" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-6xl min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <FigureStrip className="flex-none shrink-0">
          <Figure label="Salaries per month" count={working.length - missing.length} value={`${cur()} ${formatMoney(working.reduce((s, e) => s + (e.salary?.monthly_total ?? 0), 0))}`} loading={!q.data} onClick={() => setOnlyMissing(false)} active={!onlyMissing} />
          <Figure label="No salary set" value={missing.length} tone={missing.length ? TONE_CLASSES.warning.fg : null} loading={!q.data} onClick={() => setOnlyMissing(true)} active={onlyMissing} />
          <span className="ml-auto max-w-72 px-2 text-[11px] text-muted-foreground">Fixed monthly salaries. Pay per trip stays on the trip and is paid in Finance → Driver pay.</span>
        </FigureStrip>
        <ScrollTableCard
          toolbar={
            <>
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl aria-label="View" value={tab} onChange={setTab} options={[{ value: 'people', label: 'People' }, { value: 'presets', label: `Presets${t.data?.length ? ` (${t.data.length})` : ''}` }]} />
                {tab === 'people' && (
                  <div className="relative w-56 max-w-full">
                    <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or job…" aria-label="Search people" className="h-8 pl-8 text-xs" />
                  </div>
                )}
              </div>
              {tab === 'people' && (
                <Button size="sm" className="h-8 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!chosen.length} onClick={() => setBulk(true)}>
                  Set salary{chosen.length ? ` for ${chosen.length}` : ''}
                </Button>
              )}
            </>
          }
        >
          {tab === 'presets' ? <PresetsPanel templates={t.data ?? []} /> : (
            <table className="w-full min-w-[860px] text-xs">
              <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted-foreground">
                <tr className="border-b text-left">
                  <th className="w-8 px-3 py-2"><Checkbox checked={allPicked} aria-label="Choose everyone shown" onCheckedChange={(c) => setPicked((p) => { const n = new Set(p); rows.forEach((r) => (c ? n.add(r.id) : n.delete(r.id))); return n; })} /></th>
                  <th className={TH}>Name</th>
                  {['Basic', 'Housing', 'Transport', 'Food', 'Other', 'Taken off', 'Per month'].map((h) => <th key={h} className={cn(TH, 'text-right')}>{h}</th>)}
                  <th className={TH}>Since</th>
                </tr>
              </thead>
              <tbody>
                {q.isLoading && Array.from({ length: 6 }, (_, i) => <tr key={i} className="border-b border-border/60"><td colSpan={10} className="px-3 py-2"><Skeleton className="h-5 w-full" /></td></tr>)}
                {q.data && rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-12 text-center">
                      <Coins className="mx-auto mb-2 size-5 text-muted-foreground" />
                      <p className="text-sm font-medium text-foreground">{working.length ? 'Nobody here' : 'Nobody on the list yet'}</p>
                      {!working.length && <p className="mt-1 text-muted-foreground">Add people on the <Link to="/payroll/employees" className="font-medium underline underline-offset-2">Employees</Link> page first.</p>}
                    </td>
                  </tr>
                )}
                {rows.map((e) => {
                  const s = e.salary;
                  return (
                    <tr key={e.id} onClick={() => openPerson(e.id)} className={cn('cursor-pointer border-b border-border/60 hover:bg-muted/40', picked.has(e.id) && 'bg-muted/30')}>
                      <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}><Checkbox checked={picked.has(e.id)} onCheckedChange={(c) => toggle(e.id, !!c)} aria-label={`Choose ${e.name}`} /></td>
                      <td className="px-3 py-2">
                        <button type="button" className="font-medium text-foreground outline-none focus-visible:underline">{e.name}</button>
                        <span className="ml-1.5 text-muted-foreground">{e.job_title}</span>
                      </td>
                      {[s?.base_salary, s?.housing_allowance, s?.transport_allowance, s?.food_allowance, s?.other_allowance, s?.fixed_deduction].map((v, i) => <td key={i} className="fin-num px-3 py-2 text-right text-muted-foreground">{amount(v)}</td>)}
                      <td className="fin-num px-3 py-2 text-right font-semibold">{s ? formatMoney(s.monthly_total) : <span className={cn('font-sans font-normal', TONE_CLASSES.warning.fg)}>Not set</span>}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {s ? formatDate(s.effective_from) : '—'}
                        {e.next_salary && <span className={cn('ml-1.5', TONE_CLASSES.info.fg)}>{formatMoney(e.next_salary.monthly_total)} from {formatDate(e.next_salary.effective_from)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </ScrollTableCard>
      </div>
      <SalarySheet people={sheet} today={q.data?.today ?? ''} templates={t.data ?? []} onClose={() => { if (bulk) { setBulk(false); setPicked(new Set()); } openPerson(null); }} />
    </DashboardLayout>
  );
}
