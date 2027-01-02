import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Banknote, CalendarOff, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Lock, MoreHorizontal, Palmtree, Pencil, Plus, UserCheck, UserX } from 'lucide-react';
import { addDays, monthEnd, nextMonth, payR2 } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { AttendanceDay } from '@/components/payroll/AttendanceDay';
import { AttendanceMonth, SheetLegend } from '@/components/payroll/AttendanceMonth';
import { Empty, Faces, Legend, PartsBar, Person, SearchBox, Tile, Tiles } from '@/components/payroll/kit';
import { LeaveSheet, type LeaveDraft } from '@/components/payroll/LeaveSheet';
import { LeaveTermsDialog } from '@/components/payroll/LeaveTermsDialog';
import { MarkDay, type Picked } from '@/components/payroll/MarkDay';
import { SHEET_KEY, dayCell, sheetPerson, sheetTable } from '@/lib/attendance';
import { changesFor, doneText, useMarkDays } from '@/lib/markDays';
import { STATUS_TONE, monthLabel, plural } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { exportExcelTable, exportPDFTable } from '@/utils/exportUtils';
import { payrollService, type LeavePerson } from '@/services/payrollService';

type View = 'month' | 'day' | 'balances';
const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

/** Who was at work and who was away, a month or a day at a time, and how much annual leave everyone has left. */
export default function AttendancePage() {
  const [params, setParams] = useSearchParams();
  const now = new Date();
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') ?? '') ? params.get('month')! : localToday.slice(0, 7);
  const q = useQuery({ queryKey: ['payroll', 'leave', month], queryFn: () => payrollService.leave(month), placeholderData: keepPreviousData });
  const [view, setView] = useState<View>(() => (isPhone() ? 'day' : 'month'));
  const [search, setSearch] = useState('');
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [draft, setDraft] = useState<LeaveDraft | null>(null);
  const [terms, setTerms] = useState<LeavePerson | null>(null);
  const mark = useMarkDays();

  const today = q.data?.today ?? localToday;
  const first = `${month}-01`;
  const day = chosenDay?.startsWith(month) ? chosenDay : today.startsWith(month) ? today : first;
  const go = (m: string, d: string | null = null) => { setPicked(null); setChosenDay(d); setParams({ month: m }, { replace: true }); };
  const goDay = (d: string) => (d.startsWith(month) ? setChosenDay(d) : go(d.slice(0, 7), d));

  // While another month loads, the old one stays on screen with its own days
  const shownMonth = q.data?.month ?? month;
  const days = useMemo(() => Array.from({ length: Number(monthEnd(shownMonth).slice(8)) }, (_, i) => addDays(`${shownMonth}-01`, i)), [shownMonth]);
  const people = useMemo(() => (q.data?.people ?? []).map(sheetPerson), [q.data]);
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return people.filter((p) => !term || [p.name, p.ref_id, p.job_title, p.department].some((v) => v?.toLowerCase().includes(term)));
  }, [people, search]);
  const pick = useCallback((ids: string[], d: string, at: HTMLElement) => setPicked({ ids, day: d, at }), []);

  const approved = q.data?.approved_months ?? [];
  const run = q.data?.run;
  const todays = people.map((p) => ({ p, x: dayCell(p, today, today) }));
  const working = todays.filter(({ x }) => x.tone === 'work' || x.tone === 'offWorked');
  const offToday = todays.filter(({ x }) => x.tone === 'off').length;
  const away = todays.filter(({ x }) => x.leave).map(({ p, x }) => ({ p, l: x.leave! }));
  const soon = people.flatMap((p) => p.leaves.filter((l) => l.start_date > today && l.start_date <= addDays(today, 30)).map((l) => ({ p, l }))).sort((a, b) => a.l.start_date.localeCompare(b.l.start_date));
  const lost = people.map((p) => ({ p, d: (p.pay?.days ?? 0) + (p.pay?.typed_days ?? 0) })).filter((x) => x.d > 0);
  const cut = payR2(people.reduce((t, p) => t + (p.pay?.amount ?? 0), 0));
  const stepDay = view === 'day';

  const save = async (kind: 'excel' | 'pdf') => {
    const { heads, rows: cells } = sheetTable(rows, days, today);
    const file = `attendance-${shownMonth}`; const title = `Attendance ${monthLabel(shownMonth)}`;
    if (kind === 'excel') await exportExcelTable(title, heads, cells, `${file}.xlsx`, { subtitle: SHEET_KEY, sheetName: 'Attendance' });
    else await exportPDFTable(title, heads.map((h) => h.replace(/ amount$/, '')), cells, `${file}.pdf`, { subtitle: SHEET_KEY, orientation: 'landscape' });
  };

  return (
    <DashboardLayout active="payroll" title="Attendance & leave">
      <div className="mx-auto text-foreground flex w-full max-w-[1400px] flex-col gap-4 p-4">
        <Tiles>
          <Tile icon={UserCheck} tone="positive" label="At work today" value={working.length} loading={!q.data} foot={offToday ? `${plural(offToday, 'person has', 'people have')} the day off` : `Of ${plural(todays.filter(({ x }) => x.tone !== 'out').length, 'person', 'people')}`} />
          <Tile icon={CalendarOff} tone="info" label="Away today" value={away.length} loading={!q.data} foot={<span className="truncate">{away.length ? `Back: ${away.slice(0, 2).map(({ p, l }) => `${p.name.split(' ')[0]} ${formatDate(addDays(l.end_date, 1))}`).join(', ')}` : soon.length ? `Next: ${soon.slice(0, 2).map(({ p, l }) => `${p.name.split(' ')[0]} ${formatDate(l.start_date)}`).join(', ')}` : 'Nobody is away'}</span>}>
            {away.length > 0 ? <Faces people={away.map((a) => a.p)} max={6} /> : undefined}
          </Tile>
          <Tile icon={UserX} tone={lost.length ? 'negative' : 'positive'} label="Days without pay" value={payR2(lost.reduce((t, x) => t + x.d, 0))} loading={!q.data} foot={lost.length ? `${plural(lost.length, 'person', 'people')} in ${monthLabel(shownMonth)}` : `None in ${monthLabel(shownMonth)}`}>
            {lost.length > 0 ? <Faces people={lost.map((x) => x.p)} max={6} /> : undefined}
          </Tile>
          <Tile icon={Banknote} tone={cut ? 'negative' : 'positive'} label="Comes off pay" unit={cur()} value={formatMoney(cut)} loading={!q.data} to={run ? `/payroll/runs/${run.id}` : undefined} foot={run ? <>{monthLabel(shownMonth)} payroll <Chip tone={STATUS_TONE[run.status]} size="sm">{run.status}</Chip></> : `When the ${monthLabel(shownMonth)} payroll is made`} />
        </Tiles>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl aria-label="View" value={view} onChange={(v) => { setPicked(null); setView(v); }} options={[{ value: 'month', label: 'Month' }, { value: 'day', label: 'Day' }, { value: 'balances', label: 'Leave left' }]} />
          {view !== 'balances' && (
            <span className="flex items-center rounded-lg border bg-card">
              <Button variant="ghost" size="icon" className="size-8" aria-label={stepDay ? 'Day before' : 'Month before'} onClick={() => (stepDay ? goDay(addDays(day, -1)) : go(nextMonth(month, -1)))}><ChevronLeft className="size-4" /></Button>
              {stepDay ? <Input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && goDay(e.target.value)} className="h-8 w-36 border-0 text-center text-xs font-semibold shadow-none" /> : <span className="w-32 text-center text-xs font-semibold">{monthLabel(month)}</span>}
              <Button variant="ghost" size="icon" className="size-8" aria-label={stepDay ? 'Day after' : 'Month after'} onClick={() => (stepDay ? goDay(addDays(day, 1)) : go(nextMonth(month)))}><ChevronRight className="size-4" /></Button>
            </span>
          )}
          {view !== 'balances' && (stepDay ? day !== today : !today.startsWith(month)) && <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => go(today.slice(0, 7), today)}>{stepDay ? 'Today' : 'This month'}</Button>}
          <SearchBox value={search} onChange={setSearch} placeholder="Search name or job…" className="w-48 max-sm:flex-1" />
          <span className="flex-1 max-sm:hidden" />
          {view !== 'balances' && (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="Save the sheet" title="Save the sheet" disabled={!rows.length} className="flex size-8 items-center justify-center rounded-md border bg-card outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem className="gap-2 text-xs" onClick={() => void save('excel')}><FileSpreadsheet className="size-3.5" /> Month as Excel</DropdownMenuItem>
                <DropdownMenuItem className="gap-2 text-xs" onClick={() => void save('pdf')}><FileText className="size-3.5" /> Month as PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!people.length} onClick={() => setDraft({ person: null, leave: null, start: view === 'day' ? day : today.startsWith(month) ? today : first })}><Plus className="size-3.5" /> Add leave</Button>
        </div>

        {view !== 'balances' && people.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {run && run.status !== 'Draft' ? <><Lock className="size-3.5" /> The {monthLabel(shownMonth)} payroll is {run.status.toLowerCase()}, so its pay can’t change here. <Link to={`/payroll/runs/${run.id}`} className="font-medium text-foreground underline underline-offset-2">Open the payroll</Link></>
              : <>Working days turn green by themselves. Mark only who was away{run ? '; the draft payroll follows at once.' : '.'}</>}
          </p>
        )}

        {!q.data ? <Skeleton className="h-96 rounded-xl" /> : people.length === 0 ? (
          <div className="rounded-xl border bg-card shadow-xs"><Empty icon={Palmtree} tone="teal" title="Nobody on the list yet" text={<>Add people on the <Link to="/payroll/employees" className="font-medium underline underline-offset-2">Employees</Link> page first.</>} /></div>
        ) : view === 'month' ? <AttendanceMonth people={rows} days={days} today={today} onPick={pick} busy={q.isPlaceholderData} />
          : view === 'day' ? (
            <div className={cn('space-y-2', q.isPlaceholderData && 'pointer-events-none opacity-60')}>
              <AttendanceDay people={rows} day={day} today={today} locked={approved.includes(month)} pending={mark.isPending} onPick={pick} onMark={(p, m) => mark.mutate({ changes: changesFor([p], day, day, m), done: doneText([p], day, day, m) })} />
              <div className="rounded-xl border bg-card [&>div]:border-t-0"><SheetLegend /></div>
            </div>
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
      {/* A new box for each square: one reused while it is closing would close the next one too */}
      <MarkDay key={picked ? `${picked.day}|${picked.ids.length}|${picked.ids[0]}` : 'none'} picked={picked} people={people} today={today} approved={approved} mark={mark} onClose={(was) => setPicked((p) => (p === was ? null : p))} onEdit={(person, leave, start) => setDraft({ person, leave, start })} />
      <LeaveSheet open={draft} people={people} approved={approved} onClose={() => setDraft(null)} />
      <LeaveTermsDialog person={terms} today={today} company={q.data?.weekly_off ?? []} onClose={() => setTerms(null)} />
    </DashboardLayout>
  );
}
