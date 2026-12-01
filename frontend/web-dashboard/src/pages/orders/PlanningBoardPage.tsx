/**
 * Planning board (Multi-service round 2, phase 4; module job-orders, Admin + Operator): who and what
 * is where, a week at a time. Rows grouped Trucks · Drivers · Machines · Workers · Crews to name;
 * a column per day; each booking a block (trip or job order work) that opens its order or trip.
 * A clash is red (a worker on two jobs the same day; a truck, driver or machine on two bookings at
 * the same time); a free day is an empty cell, so "who is free tomorrow" is a glance down a column.
 * GET /job-orders/board.
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Construction, HardHat, Search, Truck, UserPlus, Users, type LucideIcon } from 'lucide-react';
import { iqamaLook, type BoardBlock, type BoardGroup, type PlanningBoard } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import KpiCard from '@/components/ui/KpiCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Chip } from '@/components/ui/chip';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { CueChip } from './orderUi';

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const dayHead = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const GROUP_ICON: Record<BoardGroup['key'], LucideIcon> = { trucks: Truck, drivers: Users, machines: Construction, workers: HardHat, crews: UserPlus };

export default function PlanningBoardPage() {
  const tz = useDeploymentTimezone();
  const [params, setParams] = useSearchParams();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
  const from = params.get('from') ?? today;
  const to = addDays(from, 6);
  const [group, setGroup] = useState<BoardGroup['key'] | 'all'>('all');
  const [onlyBusy, setOnlyBusy] = useState(false);
  const [search, setSearch] = useState('');
  const { data, isLoading, isError } = useQuery({
    queryKey: ['planning-board', from, to],
    queryFn: () => api.get('/job-orders/board', { params: { from, to } }).then((r) => r.data as PlanningBoard),
    placeholderData: keepPreviousData, refetchInterval: 60_000,
  });
  const go = (n: number) => { params.set('from', addDays(from, n)); setParams(params, { replace: true }); };
  const s = data?.summary;

  const groups = useMemo(() => (data?.groups ?? [])
    .filter((g) => group === 'all' || g.key === group)
    .map((g) => ({ ...g, rows: g.rows.filter((r) => (!onlyBusy || r.blocks.length) && (!search.trim() || `${r.label} ${r.sub ?? ''} ${r.partner ?? ''} ${r.blocks.map((b) => `${b.ref} ${b.title}`).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))) }))
    .filter((g) => g.rows.length), [data, group, onlyBusy, search]);
  const freeDay = s?.free_on ? dayHead(s.free_on) : '';

  return (
    <DashboardLayout active="/orders/board" title="Planning board">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Planning board</h1>
            <p className="text-sm text-slate-500">Who and what is where, by day: trucks, drivers, machines and crews. Red is booked twice; an empty day is free.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => go(-7)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" className="gap-1.5" onClick={() => { params.delete('from'); setParams(params, { replace: true }); }}><CalendarDays className="h-4 w-4" /> This week</Button>
            <Button variant="outline" size="icon" aria-label="Next week" onClick={() => go(7)}><ChevronRight className="h-4 w-4" /></Button>
            <span className="text-sm font-semibold text-slate-600 dark:text-slate-300 tabular-nums">{dayHead(from)} – {dayHead(to)}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard title="BOOKED TWICE" icon={AlertTriangle} variant={s?.clashes ? 'rose' : 'slate'} value={s?.clashes ?? '—'} trend="neutral" trendValue={s?.clashes ? 'Row-days to sort out' : 'No clashes'} />
          {data?.trips_on && <KpiCard title={`FREE TRUCKS · ${freeDay.toUpperCase()}`} icon={Truck} variant="blue" value={s?.free_trucks ?? '—'} trend="neutral" trendValue={`${s?.free_drivers ?? 0} drivers free`} onClick={() => setGroup('trucks')} isActive={group === 'trucks'} />}
          <KpiCard title={`FREE WORKERS · ${freeDay.toUpperCase()}`} icon={HardHat} variant="purple" value={s?.free_workers ?? '—'} trend="neutral" trendValue="Own and partners'" onClick={() => setGroup('workers')} isActive={group === 'workers'} />
          <KpiCard title="CREWS TO NAME" icon={UserPlus} variant={s?.crews_to_name ? 'amber' : 'slate'} value={s?.crews_to_name ?? '—'} trend="neutral" trendValue={s?.crews_to_name ? 'People still to name' : 'All crews named'} onClick={() => setGroup('crews')} isActive={group === 'crews'} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="tablist" aria-label="Show">
            {([['all', 'All'], ...(data?.groups ?? []).map((g) => [g.key, g.title])] as [BoardGroup['key'] | 'all', string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={group === k} onClick={() => setGroup(k)}
                className={cn('px-3 py-2 text-xs font-semibold', group === k ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>{label}</button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plate, name, order or customer" className="pl-9" aria-label="Search the board" />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300"><Switch checked={onlyBusy} onCheckedChange={setOnlyBusy} /> Only booked</label>
        </div>

        {isLoading ? <div className="h-64 rounded-xl bg-white dark:bg-slate-900 animate-pulse" />
          : isError || !data ? <p className="text-sm text-rose-600">Could not load the planning board.</p>
            : !groups.length ? <p className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-10 text-center text-sm text-slate-500">Nothing to show for these filters.</p>
              : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full min-w-[1100px] table-fixed text-sm border-collapse">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <th className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2.5 font-bold w-56">Who / what</th>
                        {data.days.map((d) => (
                          <th key={d} className={cn('px-2 py-2.5 font-bold', d === data.today && 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200')}>{d === data.today ? `Today · ${dayHead(d)}` : dayHead(d)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => {
                        const Icon = GROUP_ICON[g.key];
                        return [
                          <tr key={`${g.key}-head`} className="bg-slate-50 dark:bg-slate-800/60">
                            <td colSpan={data.days.length + 1} className="sticky left-0 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                              <span className="inline-flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" />{g.title} · {g.rows.length}</span>
                            </td>
                          </tr>,
                          ...g.rows.map((r) => (
                            <tr key={`${g.key}-${r.id}`} className="border-b border-slate-100 dark:border-slate-800 align-top">
                              <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2">
                                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{r.label}</div>
                                <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                  {r.sub && <span className="truncate">{r.sub}</span>}
                                  {r.partner && <Chip tone="violet" size="sm">{r.partner}</Chip>}
                                  {r.iqama_status === 'expired' || r.iqama_status === 'due' ? <CueChip look={iqamaLook({ iqama_status: r.iqama_status })} short /> : null}
                                </div>
                              </td>
                              {data.days.map((d) => {
                                const here = r.blocks.filter((b) => b.days.includes(d));
                                return (
                                  <td key={d} className={cn('px-1.5 py-1.5', d === data.today && 'bg-sky-50/50 dark:bg-sky-950/20')}>
                                    <div className="flex flex-col gap-1">
                                      {here.map((b) => <Block key={b.id} b={b} day={d} tz={tz} />)}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          )),
                        ];
                      })}
                    </tbody>
                  </table>
                </div>
              )}
      </div>
    </DashboardLayout>
  );
}

/** One booking in a day cell: red when it clashes that day, grey once done, sky while running. */
function Block({ b, day, tz }: { b: BoardBlock; day: string; tz: string }) {
  const clash = b.clash_days.includes(day);
  const done = b.status === 'Done' || b.status === 'Completed' || b.status === 'Invoiced';
  const running = b.status === 'InProgress' || b.status === 'Loading' || b.status === 'InTransit' || b.status === 'Delayed';
  const time = b.start && formatInDeploymentTz(b.start, tz, 'yyyy-MM-dd') === day ? formatInDeploymentTz(b.start, tz, 'HH:mm') : null;
  const to = b.order_id ? `/orders/${b.order_id}` : b.trip_id ? `/trips/${b.trip_id}` : '#';
  return (
    <Link to={to} title={`${b.ref}\n${b.title}${clash ? '\nBooked twice this day' : ''}`}
      className={cn('block rounded-md border px-1.5 py-1 text-[11px] leading-tight hover:brightness-95',
        clash ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
          : done ? 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/60'
            : running ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200'
              : b.kind === 'trip' ? 'border-blue-200 bg-white text-blue-800 dark:border-blue-900 dark:bg-slate-900 dark:text-blue-200'
                : 'border-violet-200 bg-white text-violet-800 dark:border-violet-900 dark:bg-slate-900 dark:text-violet-200')}>
      <span className="flex items-center gap-1 font-bold">
        {clash && <AlertTriangle className="h-3 w-3 shrink-0" />}
        {b.kind === 'trip' ? <Truck className="h-3 w-3 shrink-0" /> : <HardHat className="h-3 w-3 shrink-0" />}
        <span className="truncate">{time ? `${time} ` : ''}{b.ref}</span>
      </span>
      <span className="block truncate opacity-80">{b.title}</span>
    </Link>
  );
}
