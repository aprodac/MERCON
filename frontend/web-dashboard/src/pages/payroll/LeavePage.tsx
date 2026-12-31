import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, CalendarOff, ChevronLeft, ChevronRight, Palmtree, Pencil, Plus, UserX } from 'lucide-react';
import { addDays, leaveOverlap, monthEnd, nextMonth, payR2, unpaidLeaveDays } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Empty, Faces, Legend, PartsBar, Person, SearchBox, Tile, Tiles } from '@/components/payroll/kit';
import { LeaveSheet, type LeaveDraft } from '@/components/payroll/LeaveSheet';
import { LeaveTermsDialog } from '@/components/payroll/LeaveTermsDialog';
import { LEAVE_KINDS, leaveColor, monthLabel, plural } from '@/lib/payroll';
import { formatDate } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService, type LeavePerson } from '@/services/payrollService';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const GRID = 'grid grid-cols-[8.5rem_minmax(44rem,1fr)_6.5rem] md:grid-cols-[13rem_minmax(44rem,1fr)_8rem]';

/** Who is away and when, a month at a time, and how much annual leave everyone has left. */
export default function LeavePage() {
  const [params, setParams] = useSearchParams();
  const now = new Date();
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const go = (m: string) => setParams({ month: m }, { replace: true });
  const q = useQuery({ queryKey: ['payroll', 'leave', month], queryFn: () => payrollService.leave(month), placeholderData: keepPreviousData });
  const [view, setView] = useState<'calendar' | 'balances'>('calendar');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<LeaveDraft | null>(null);
  const [terms, setTerms] = useState<LeavePerson | null>(null);

  const today = q.data?.today ?? '';
  const people = q.data?.people ?? [];
  const term = search.trim().toLowerCase();
  const rows = people.filter((p) => !term || [p.name, p.ref_id, p.job_title, p.department].some((v) => v?.toLowerCase().includes(term)));
  const first = `${month}-01`; const last = monthEnd(month);
  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => addDays(first, i));
  const away = people.flatMap((p) => p.leaves.filter((l) => l.start_date <= today && today <= l.end_date).map((l) => ({ p, l })));
  const soon = people.flatMap((p) => p.leaves.filter((l) => l.start_date > today && l.start_date <= addDays(today || first, 30)).map((l) => ({ p, l }))).sort((a, b) => a.l.start_date.localeCompare(b.l.start_date));
  const byKind = LEAVE_KINDS.map((k) => ({ label: k.label, color: k.color, value: people.reduce((t, p) => t + p.leaves.filter((l) => l.type === k.type).reduce((n, l) => n + leaveOverlap(l, first, last), 0), 0) }));
  const awayDays = byKind.reduce((t, k) => t + k.value, 0);
  const lost = people.map((p) => ({ p, d: unpaidLeaveDays(p.leaves, month) })).filter((x) => x.d > 0);
  const busiest = Math.max(1, ...days.map((d) => people.filter((p) => p.leaves.some((l) => l.start_date <= d && d <= l.end_date)).length));
  const start = today.startsWith(month) ? today : first;
  const add = (p: LeavePerson | null, day = start) => setDraft({ person: p, leave: null, start: day });

  return (
    <DashboardLayout active="payroll" title="Leave">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <Tiles>
          <Tile icon={CalendarOff} tone="info" label="Away today" value={away.length} loading={!q.data} foot={away.length ? <span className="truncate">Back: {away.slice(0, 2).map(({ p, l }) => `${p.name.split(' ')[0]} ${formatDate(addDays(l.end_date, 1))}`).join(', ')}</span> : 'Everyone is at work'}>
            {away.length > 0 ? <Faces people={away.map((a) => a.p)} max={6} /> : null}
          </Tile>
          <Tile icon={CalendarClock} tone="violet" label="Going in the next 30 days" value={soon.length} loading={!q.data} foot={soon.length ? <span className="truncate">{soon.slice(0, 2).map(({ p, l }) => `${p.name.split(' ')[0]} ${formatDate(l.start_date)}`).join(', ')}</span> : 'Nothing booked'}>
            {soon.length > 0 ? <Faces people={soon.map((a) => a.p)} max={6} /> : null}
          </Tile>
          <Tile icon={Palmtree} tone="teal" label={`Days away in ${monthLabel(month)}`} value={awayDays} loading={!q.data} foot={`${plural(people.filter((p) => p.leaves.some((l) => leaveOverlap(l, first, last) > 0)).length, 'person', 'people')}`}><PartsBar parts={byKind} /></Tile>
          <Tile icon={UserX} tone={lost.length ? 'negative' : 'positive'} label="Days without pay" value={payR2(lost.reduce((t, x) => t + x.d, 0))} loading={!q.data} foot={lost.length ? `Comes off the ${monthLabel(month)} payroll` : 'Nothing comes off salaries'}>
            {lost.length > 0 ? <Faces people={lost.map((x) => x.p)} max={6} /> : null}
          </Tile>
        </Tiles>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl aria-label="View" value={view} onChange={setView} options={[{ value: 'calendar', label: 'Calendar' }, { value: 'balances', label: 'Leave left' }]} />
          {view === 'calendar' && (
            <span className="flex items-center rounded-lg border bg-card">
              <Button variant="ghost" size="icon" className="size-8" aria-label="Month before" onClick={() => go(nextMonth(month, -1))}><ChevronLeft className="size-4" /></Button>
              <span className="w-32 text-center text-xs font-semibold">{monthLabel(month)}</span>
              <Button variant="ghost" size="icon" className="size-8" aria-label="Month after" onClick={() => go(nextMonth(month))}><ChevronRight className="size-4" /></Button>
            </span>
          )}
          {view === 'calendar' && today && !today.startsWith(month) && <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => go(today.slice(0, 7))}>This month</Button>}
          <SearchBox value={search} onChange={setSearch} placeholder="Search name or job…" className="w-48" />
          <span className="flex-1" />
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!people.length} onClick={() => add(null)}><Plus className="size-3.5" /> Add leave</Button>
        </div>

        {!q.data ? <Skeleton className="h-96 rounded-xl" /> : people.length === 0 ? (
          <div className="rounded-xl border bg-card shadow-xs"><Empty icon={Palmtree} tone="teal" title="Nobody on the list yet" text={<>Add people on the <Link to="/payroll/employees" className="font-medium underline underline-offset-2">Employees</Link> page first.</>} /></div>
        ) : view === 'calendar' ? (
          <section className={cn('rounded-xl border bg-card shadow-xs transition-opacity', q.isPlaceholderData && 'opacity-60')}>
            <div className="overflow-x-auto rounded-t-xl">
              <div className="min-w-max text-xs md:min-w-0">
                <div className={cn(GRID, 'border-b')}>
                  <span className="sticky left-0 z-20 flex items-end bg-card px-3 pb-1.5 text-[11px] text-muted-foreground">{plural(rows.length, 'person', 'people')}</span>
                  <span className="grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
                    {days.map((d) => {
                      const n = people.filter((p) => p.leaves.some((l) => l.start_date <= d && d <= l.end_date)).length;
                      return (
                        <span key={d} title={n ? `${plural(n, 'person', 'people')} away` : undefined} className={cn('flex flex-col items-center justify-end gap-0.5 pb-1.5 pt-2 text-[10px] text-muted-foreground', [5, 6].includes(dow(d)) && 'bg-muted/50')}>
                          <span className="flex h-5 items-end"><span className="w-2 rounded-t-sm bg-muted-foreground/35" style={{ height: n ? Math.max(3, (n / busiest) * 20) : 0 }} /></span>
                          {WEEK[dow(d)]}
                          <span className={cn('fin-num flex size-5 items-center justify-center rounded-full text-[11px] font-medium text-foreground', d === today && 'bg-brand font-bold text-white')}>{Number(d.slice(8))}</span>
                        </span>
                      );
                    })}
                  </span>
                  <span className="flex items-end justify-end px-3 pb-1.5 text-right text-[11px] text-muted-foreground">Leave left</span>
                </div>
                {rows.map((p) => {
                  const shown = p.leaves.filter((l) => leaveOverlap(l, first, last) > 0);
                  return (
                    <div key={p.employee_id} className={cn(GRID, 'group border-b border-border/60 last:border-0')}>
                      <button type="button" onClick={() => add(p)} title={`Add leave for ${p.name}`} className="sticky left-0 z-20 flex min-w-0 items-center gap-1 bg-card px-3 py-1.5 text-left outline-none group-hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <Person name={p.name} photo={p.photo} sub={p.job_title || p.ref_id} className="flex-1 max-md:[&>div]:hidden" /><Plus className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                      </button>
                      <div
                        className="relative cursor-cell" title="Click a day to add leave"
                        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); add(p, days[Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * days.length)))]); }}
                      >
                        <span className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
                          {days.map((d) => <span key={d} className={cn('border-l border-border/40', [5, 6].includes(dow(d)) && 'bg-muted/50', d === today && 'bg-brand/10', ((p.joining_date && d < p.joining_date) || (p.leaving_date && d > p.leaving_date)) && 'bg-muted')} />)}
                        </span>
                        {shown.map((l) => {
                          const from = l.start_date < first ? 0 : days.indexOf(l.start_date);
                          const n = leaveOverlap(l, first, last);
                          const label = LEAVE_KINDS.find((k) => k.type === l.type)!.label;
                          return (
                            <button key={l.id} type="button" onClick={(e) => { e.stopPropagation(); setDraft({ person: p, leave: l, start: l.start_date }); }}
                              title={`${label}: ${formatDate(l.start_date)} to ${formatDate(l.end_date)}, ${plural(l.days, 'day')}${l.pay_percent < 100 ? `, ${l.pay_percent ? `${l.pay_percent}% pay` : 'no pay'}` : ''}${l.note ? `. ${l.note}` : ''}`}
                              className={cn('absolute inset-y-2 z-10 flex items-center overflow-hidden border-l-[3px] px-1.5 text-left text-[11px] font-medium text-foreground outline-none transition hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring', l.start_date >= first && 'rounded-l-md', l.end_date <= last && 'rounded-r-md')}
                              style={{ left: `calc(${(from / days.length) * 100}% + 1px)`, width: `calc(${(n / days.length) * 100}% - 2px)`, borderColor: leaveColor(l.type), background: `color-mix(in oklab, ${leaveColor(l.type)} 28%, var(--card))` }}>
                              {n >= 3 && <span className="truncate">{n >= 5 ? label : plural(l.days, 'day')}</span>}
                            </button>
                          );
                        })}
                      </div>
                      <button type="button" onClick={() => setTerms(p)} title="Change the leave balance" className="flex flex-col items-end justify-center px-3 text-right outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        {p.balance ? <><span className={cn('fin-num font-semibold', p.balance.left < 0 && TONE_CLASSES.negative.fg)}>{Math.floor(p.balance.left * 10) / 10} days</span><span className="text-[11px] text-muted-foreground">{p.balance.booked ? `${p.balance.booked} booked` : `${p.balance.per_year} a year`}</span></> : <span className={cn('text-[11px]', TONE_CLASSES.warning.fg)}>No joining date</span>}
                      </button>
                    </div>
                  );
                })}
                {rows.length === 0 && <p className="py-12 text-center text-muted-foreground">Nobody by that name.</p>}
              </div>
            </div>
            <Legend parts={LEAVE_KINDS} className="border-t px-4 py-2.5" />
          </section>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((p) => {
              const b = p.balance;
              const free = b ? Math.max(0, b.left - b.booked) : 0;
              return (
                <button key={p.employee_id} type="button" onClick={() => setTerms(p)} className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-left text-xs shadow-xs outline-none transition hover:border-ring/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-start gap-2"><Person name={p.name} photo={p.photo} size="md" sub={p.job_title || p.ref_id} className="flex-1 text-sm" /><Pencil className="size-3.5 text-muted-foreground" /></span>
                  {b ? (
                    <>
                      <span className="flex items-end justify-between"><span><span className={cn('fin-num text-2xl font-semibold leading-none', b.left < 0 && TONE_CLASSES.negative.fg)}>{Math.floor(b.left * 10) / 10}</span><span className="ml-1 text-muted-foreground">days left</span></span><span className="text-[11px] text-muted-foreground">{b.per_year} a year</span></span>
                      <PartsBar plain parts={[{ label: 'Taken', color: 'var(--pay-1)', value: b.taken }, { label: 'Booked', color: 'color-mix(in oklab, var(--pay-1) 45%, var(--card))', value: b.booked }]} max={b.taken + b.booked + free} />
                      <Legend values parts={[{ label: 'Taken', color: 'var(--pay-1)', value: b.taken }, { label: 'Booked', color: 'color-mix(in oklab, var(--pay-1) 45%, var(--card))', value: b.booked }]} />
                      {b.opening ? <span className="text-[11px] text-muted-foreground">Counted from {formatDate(b.since)}</span> : <Chip tone="warning" size="sm">Counted from {formatDate(b.since)}. Older leave not entered</Chip>}
                    </>
                  ) : <span className={TONE_CLASSES.warning.fg}>Set the joining date on the Employees page, and leave is counted from it.</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <LeaveSheet open={draft} people={people} approved={q.data?.approved_months ?? []} onClose={() => setDraft(null)} />
      <LeaveTermsDialog person={terms} today={today} onClose={() => setTerms(null)} />
    </DashboardLayout>
  );
}
