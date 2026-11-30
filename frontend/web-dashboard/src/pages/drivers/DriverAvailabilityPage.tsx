import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle, CalendarDays, CalendarOff, Check, ChevronLeft, ChevronRight, Clock, Pencil, Plus, Search, Smartphone, Truck, UserCheck, Users, X,
} from 'lucide-react';
import { DRIVER_LEAVE_TYPES, DRIVER_LEAVE_TYPE_LABEL, type DriverLeaveType } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  LEAVE_TONE, driverLeaveService as api, type Availability, type DriverLeave, type GridCell, type LeaveTab, type LeaveTrip,
} from '@/services/driverLeaveService';

// ─── Day helpers (plain "YYYY-MM-DD" strings; the server says what "today" is) ──

const toUtc = (d: string) => new Date(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => { const x = toUtc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const weekday = (d: string) => toUtc(d).getUTCDay(); // 0 = Sunday
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayNum = (d: string) => Number(d.slice(8, 10));
const monthOf = (d: string) => MONTHS[Number(d.slice(5, 7)) - 1];
const nice = (d: string) => `${dayNum(d)} ${monthOf(d)}`;
const span = (a: string, b: string) => Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000) + 1;
const localToday = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
/** Saudi working week: starts Sunday; Friday and Saturday are the weekend. */
const startOfWeek = (d: string) => addDays(d, -weekday(d));
const isWeekend = (d: string) => weekday(d) === 5 || weekday(d) === 6;

type View = 'week' | '2weeks' | 'month';
function rangeFor(view: View, anchor: string): { from: string; to: string } {
  if (view === 'month') {
    const first = `${anchor.slice(0, 8)}01`;
    const next = toUtc(first); next.setUTCMonth(next.getUTCMonth() + 1);
    return { from: first, to: addDays(next.toISOString().slice(0, 10), -1) };
  }
  const from = startOfWeek(anchor);
  return { from, to: addDays(from, view === 'week' ? 6 : 13) };
}
const step = (view: View, anchor: string, dir: -1 | 1) => {
  if (view !== 'month') return addDays(anchor, dir * (view === 'week' ? 7 : 14));
  const x = toUtc(`${anchor.slice(0, 8)}01`); x.setUTCMonth(x.getUTCMonth() + dir); return x.toISOString().slice(0, 10);
};
const rangeLabel = (from: string, to: string) =>
  from.slice(0, 7) === to.slice(0, 7) ? `${dayNum(from)}–${dayNum(to)} ${monthOf(to)} ${to.slice(0, 4)}` : `${nice(from)} – ${nice(to)} ${to.slice(0, 4)}`;

const apiError = (err: unknown, fallback: string) => (err as any)?.response?.data?.error?.message || fallback;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
const card = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';
const labelCls = 'text-[11px] font-semibold text-slate-500 dark:text-slate-400';

type Tab = 'calendar' | 'requests' | 'leave';

/** Drivers → Availability (module `driver-leave`): who is free, on a trip or on leave, and leave requests. */
export default function DriverAvailabilityPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'calendar';
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); n.delete('leave'); return n; }, { replace: true });

  const [view, setView] = useState<View>(() => (sessionGet('leave-view') as View) || '2weeks');
  const [anchor, setAnchor] = useState(localToday());
  const [search, setSearch] = useState('');
  const [leaveSearch, setLeaveSearch] = useState('');
  const [editor, setEditor] = useState<{ leave?: DriverLeave; driverId?: string; day?: string } | null>(null);
  const [openLeaveId, setOpenLeaveId] = useState<string | null>(params.get('leave'));
  useEffect(() => { sessionSet('leave-view', view); }, [view]);

  const { from, to } = rangeFor(view, anchor);
  const grid = useQuery({ queryKey: ['driver-leave', 'availability', from, to, search], queryFn: () => api.availability(from, to, search.trim() || undefined), placeholderData: (p) => p });
  // Today's numbers come from a one-day grid so they don't depend on the range on screen.
  const todayGrid = useQuery({ queryKey: ['driver-leave', 'availability', 'today'], queryFn: () => { const t = localToday(); return api.availability(t, t); } });
  const listStatus: LeaveTab = tab === 'requests' ? 'Requested' : tab === 'leave' ? 'All' : 'Upcoming';
  const list = useQuery({ queryKey: ['driver-leave', 'list', listStatus, leaveSearch], queryFn: () => api.list(listStatus, leaveSearch.trim() || undefined) });
  const allLeave = useQuery({ queryKey: ['driver-leave', 'list', 'All', ''], queryFn: () => api.list('All'), enabled: !!openLeaveId });

  const today = grid.data?.today ?? todayGrid.data?.today ?? localToday();
  const t0 = todayGrid.data?.days[0];
  const counts = list.data?.counts;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['driver-leave'] });
  const act = useMutation({
    mutationFn: async (job: { do: () => Promise<DriverLeave>; msg: (l: DriverLeave) => string }) => ({ leave: await job.do(), job }),
    onSuccess: ({ leave, job }) => {
      refresh();
      const trips = leave.status === 'Approved' ? leave.trips ?? [] : [];
      if (trips.length) toast.warning(`${job.msg(leave)} ${trips.length} trip${trips.length === 1 ? '' : 's'} on those days still need${trips.length === 1 ? 's' : ''} another driver: ${trips.map((t) => t.ref).join(', ')}.`, { duration: 8000 });
      else toast.success(job.msg(leave));
    },
    onError: (err) => toast.error(apiError(err, 'Could not save')),
  });

  const openLeave = useMemo(() => {
    if (!openLeaveId) return null;
    return [...(list.data?.items ?? []), ...(allLeave.data?.items ?? [])].find((l) => l.id === openLeaveId) ?? null;
  }, [openLeaveId, list.data, allLeave.data]);

  return (
    <DashboardLayout active="/driver-availability" title="Driver availability">
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <Link to="/drivers" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand"><ChevronLeft className="h-3.5 w-3.5" /> Drivers</Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Driver availability</h1>
            <p className="text-sm text-slate-500">Who is free, on a trip or on leave, day by day. Approved leave keeps a driver off trips on those days.</p>
          </div>
          <Button className="gap-1.5" onClick={() => setEditor({})}><Plus className="h-4 w-4" /> Add leave</Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat Icon={UserCheck} tone="text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40" label="Free today" value={t0?.free} />
          <Stat Icon={Truck} tone="text-sky-600 bg-sky-50 dark:bg-sky-950/40" label="On a trip today" value={t0?.busy} />
          <Stat Icon={CalendarOff} tone="text-violet-600 bg-violet-50 dark:bg-violet-950/40" label="On leave today" value={t0?.on_leave} />
          <button type="button" onClick={() => setTab('requests')} className="text-left">
            <Stat Icon={Clock} tone="text-amber-600 bg-amber-50 dark:bg-amber-950/40" label="Leave requests" value={counts?.requested} highlight={!!counts?.requested} sub={counts?.requested ? 'Waiting for you' : 'Nothing waiting'} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800">
          {([['calendar', 'Calendar'], ['requests', 'Requests'], ['leave', 'All leave']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition-colors', tab === k ? 'border-brand text-slate-900 dark:text-slate-50' : 'border-transparent text-slate-500 hover:text-slate-800')}>
              {l}
              {k === 'requests' && !!counts?.requested && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-px text-[10px] font-bold text-white tabular-nums">{counts.requested}</span>}
            </button>
          ))}
        </div>

        {tab === 'calendar' ? (
          <CalendarView
            data={grid.data} loading={grid.isLoading} fetching={grid.isFetching} today={today} from={from} to={to} view={view}
            search={search} onSearch={setSearch} onView={setView}
            onStep={(dir) => setAnchor((a) => step(view, a, dir))} onToday={() => setAnchor(today)}
            onAddLeave={(driverId, day) => setEditor({ driverId, day })}
            onOpenLeave={(id) => setOpenLeaveId(id)}
          />
        ) : (
          <LeaveList
            tab={tab} data={list.data} loading={list.isLoading} busy={act.isPending} search={leaveSearch} onSearch={setLeaveSearch}
            onOpen={(l) => setOpenLeaveId(l.id)}
            onApprove={(l) => act.mutate({ do: () => api.approve(l.id), msg: () => `${l.driver.name}: ${l.type_label.toLowerCase()} ${l.range_text} approved.` })}
          />
        )}
      </div>

      <LeaveEditor
        open={!!editor} initial={editor} drivers={grid.data?.drivers ?? []} today={today} busy={act.isPending}
        onClose={() => setEditor(null)}
        onSave={(p, id) => act.mutate({
          do: () => (id ? api.update(id, { type: p.type, start_date: p.start_date, end_date: p.end_date, reason: p.reason }) : api.create(p)),
          msg: (l) => id ? `Leave changed: ${l.range_text}.` : `${l.driver.name}: ${l.type_label.toLowerCase()} ${l.range_text} ${l.status === 'Approved' ? 'added' : 'saved as a request'}.`,
        }, { onSuccess: () => setEditor(null) })}
      />

      <LeaveDetails
        leave={openLeave} open={!!openLeaveId} loading={!openLeave && (list.isLoading || allLeave.isLoading)} busy={act.isPending}
        onClose={() => { setOpenLeaveId(null); if (params.get('leave')) setParams((p) => { const n = new URLSearchParams(p); n.delete('leave'); return n; }, { replace: true }); }}
        onEdit={(l) => { setOpenLeaveId(null); setEditor({ leave: l }); }}
        onDecide={(l, kind, note) => act.mutate({
          do: () => (kind === 'approve' ? api.approve(l.id, note) : kind === 'reject' ? api.reject(l.id, note) : api.cancel(l.id, note)),
          msg: () => `${l.driver.name}: ${l.type_label.toLowerCase()} ${l.range_text} ${kind === 'approve' ? 'approved' : kind === 'reject' ? 'not approved' : 'cancelled'}.`,
        }, { onSuccess: () => setOpenLeaveId(null) })}
      />
    </DashboardLayout>
  );
}

function sessionGet(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionSet(k: string, v: string) { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } }

function Stat({ Icon, tone, label, value, sub, highlight }: { Icon: typeof Users; tone: string; label: string; value?: number; sub?: string; highlight?: boolean }) {
  return (
    <div className={cn(card, 'px-4 py-3 flex items-center gap-3 h-full', highlight && 'ring-2 ring-amber-300/60 dark:ring-amber-700/60')}>
      <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', tone)}><Icon className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
        <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">{value ?? '–'}</p>
        {sub && <p className="text-xs text-slate-500 truncate">{sub}</p>}
      </div>
    </div>
  );
}

// ─── Calendar ─────────────────────────────────────────────────────────────────

function CalendarView({ data, loading, fetching, today, from, to, view, search, onSearch, onView, onStep, onToday, onAddLeave, onOpenLeave }: {
  data?: Availability; loading: boolean; fetching: boolean; today: string; from: string; to: string; view: View; search: string;
  onSearch: (s: string) => void; onView: (v: View) => void; onStep: (dir: -1 | 1) => void; onToday: () => void;
  onAddLeave: (driverId: string, day: string) => void; onOpenLeave: (id: string) => void;
}) {
  const days = data && data.from === from && data.to === to ? data.days : [];
  const compact = view === 'month';
  const colW = compact ? 'min-w-[38px]' : view === '2weeks' ? 'min-w-[76px]' : 'min-w-[120px]';

  return (
    <div className={cn(card, 'overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Earlier" onClick={() => onStep(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button size="sm" variant="outline" className="h-9" onClick={onToday}>Today</Button>
          <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Later" onClick={() => onStep(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <span className="text-sm font-bold text-slate-900 dark:text-slate-50 tabular-nums">{rangeLabel(from, to)}</span>
        {fetching && !loading && <span className="text-xs text-slate-400">Updating…</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div role="radiogroup" aria-label="Days shown" className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {([['week', 'Week'], ['2weeks', '2 weeks'], ['month', 'Month']] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => onView(v)}
                className={cn('rounded-md px-3 py-1 text-xs font-semibold', view === v ? 'bg-white dark:bg-slate-950 shadow-sm text-slate-900 dark:text-slate-50' : 'text-slate-500')}>{l}</button>
            ))}
          </div>
          <div className="relative flex-1 sm:w-56">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input id="availability-search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Find a driver" className="h-9 pl-8" />
          </div>
        </div>
      </div>

      {loading ? <div className="h-72 animate-pulse bg-slate-50 dark:bg-slate-800/40" /> : !data || data.drivers.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500">{search ? `No driver matches “${search}”.` : 'No active drivers.'}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 bg-white dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wider text-slate-400 min-w-[180px] sm:min-w-[220px]">
                  Driver <span className="font-semibold normal-case tracking-normal">· {data.drivers.length}</span>
                </th>
                {days.map((d) => (
                  <th key={d.day} className={cn('border-b border-slate-200 dark:border-slate-800 px-1 py-1.5 text-center font-normal', colW, isWeekend(d.day) && 'bg-slate-50/80 dark:bg-slate-800/30', d.day === today && 'bg-brand/10')}>
                    <div className={cn('text-[10px] font-semibold uppercase', d.day === today ? 'text-brand' : 'text-slate-400')}>{compact ? WD[weekday(d.day)][0] : WD[weekday(d.day)]}</div>
                    <div className={cn('text-sm font-bold tabular-nums', d.day === today ? 'text-brand' : 'text-slate-800 dark:text-slate-100')}>{dayNum(d.day)}{!compact && dayNum(d.day) === 1 ? ` ${monthOf(d.day)}` : ''}</div>
                  </th>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-20 bg-slate-50 dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-800 px-3 py-1 text-left text-[11px] font-semibold text-slate-500">Free drivers</th>
                {days.map((d) => {
                  const total = d.free + d.busy + d.on_leave;
                  const pct = total ? d.free / total : 0;
                  return (
                    <td key={d.day} title={`${d.free} free · ${d.busy} on trips · ${d.on_leave} on leave`}
                      className={cn('border-b border-slate-200 dark:border-slate-800 px-1 py-1 text-center bg-slate-50 dark:bg-slate-900', d.day === today && 'bg-brand/10')}>
                      <span className={cn('inline-block min-w-[24px] rounded-md px-1 text-xs font-bold tabular-nums', pct === 0 ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' : pct < 0.25 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300')}>{d.free}</span>
                    </td>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.drivers.map((dr) => (
                <tr key={dr.id} className="group">
                  <th scope="row" className="sticky left-0 z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/60 border-b border-r border-slate-100 dark:border-slate-800 px-3 py-1.5 text-left font-normal">
                    <Link to={`/drivers/${dr.id}`} className="flex items-center gap-2 min-w-0">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">{initials(dr.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-brand">{dr.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">{[dr.ref, dr.plate].filter(Boolean).join(' · ') || '—'}</span>
                      </span>
                    </Link>
                  </th>
                  {days.map((d) => (
                    <DayCell key={d.day} day={d.day} cell={dr.cells[d.day]} compact={compact} view={view} today={today}
                      prevLeave={dr.cells[addDays(d.day, -1)]?.leave?.id} nextLeave={dr.cells[addDays(d.day, 1)]?.leave?.id}
                      onAdd={() => onAddLeave(dr.id, d.day)} onOpenLeave={onOpenLeave} driverName={dr.name} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
        {DRIVER_LEAVE_TYPES.map((t) => <span key={t} className="inline-flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-sm', LEAVE_TONE[t].dot)} />{t === 'Other' ? 'Other leave' : DRIVER_LEAVE_TYPE_LABEL[t]}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-400" />Asked, not approved yet</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />Trip</span>
        <span className="ml-auto hidden sm:inline">Click an empty day to add leave</span>
      </div>
    </div>
  );
}

function DayCell({ day, cell, compact, view, today, prevLeave, nextLeave, onAdd, onOpenLeave, driverName }: {
  day: string; cell?: GridCell; compact: boolean; view: View; today: string; prevLeave?: string; nextLeave?: string;
  onAdd: () => void; onOpenLeave: (id: string) => void; driverName: string;
}) {
  const base = cn('border-b border-slate-100 dark:border-slate-800 p-0 h-11 align-middle', isWeekend(day) && 'bg-slate-50/80 dark:bg-slate-800/30', day === today && 'bg-brand/5');
  if (!cell) return <td className={base} />;
  const l = cell.leave;
  if (l) {
    const tone = LEAVE_TONE[l.type];
    const approved = l.status === 'Approved';
    const starts = prevLeave !== l.id, ends = nextLeave !== l.id;
    return (
      <td className={base}>
        <button type="button" onClick={() => onOpenLeave(l.id)} title={`${driverName}: ${l.label} ${nice(l.from)}${l.from !== l.to ? ` – ${nice(l.to)}` : ''}${approved ? '' : ' (asked, not approved yet)'}${cell.trips.length ? ` · ${cell.trips.length} trip${cell.trips.length === 1 ? '' : 's'} booked` : ''}`}
          className={cn('relative flex h-8 w-full items-center gap-1 overflow-hidden px-1.5 text-[11px] font-semibold',
            approved ? tone.fill : cn(tone.chip, 'border border-dashed border-current/50'),
            starts ? 'ml-0.5 rounded-l-md' : '', ends ? 'mr-0.5 rounded-r-md' : '', starts && ends && 'w-[calc(100%-4px)]')}>
          {starts && !compact && <span className="truncate">{approved ? l.label.replace(' leave', '') : 'Asked'}</span>}
          {cell.trips.length > 0 && <AlertTriangle className={cn('h-3.5 w-3.5 shrink-0', approved ? 'text-white' : 'text-amber-600', !compact && starts && 'ml-auto')} aria-label="Trips booked on leave" />}
        </button>
      </td>
    );
  }
  if (cell.trips.length) {
    const first = cell.trips[0];
    return (
      <td className={base}>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={cn('mx-0.5 flex h-8 w-[calc(100%-4px)] items-center justify-center gap-1 rounded-md bg-sky-50 dark:bg-sky-950/40 px-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100')}>
              {compact ? <span className="tabular-nums">{cell.trips.length}</span> : (
                <>
                  <Truck className="h-3 w-3 shrink-0" />
                  <span className="truncate">{view === 'week' ? first.ref : first.ref?.replace(/^TRP-0*/, '#')}</span>
                  {cell.trips.length > 1 && <span className="shrink-0 rounded bg-sky-200/70 dark:bg-sky-900 px-1">+{cell.trips.length - 1}</span>}
                </>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2">
            <p className="px-1 pb-1.5 text-xs font-bold text-slate-500">{driverName} · {WD[weekday(day)]} {nice(day)}</p>
            <ul className="flex flex-col gap-1">
              {cell.trips.map((t) => (
                <li key={t.id}>
                  <Link to={`/trips/${t.ref ?? t.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Truck className="h-4 w-4 text-sky-600 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{t.ref}{t.co && <span className="ml-1 text-[11px] font-normal text-slate-500">(co-driver)</span>}</span>
                      {t.route && <span className="block truncate text-xs text-slate-500">{t.route}</span>}
                    </span>
                    <span className="text-[11px] text-slate-500 shrink-0">{t.status}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="ghost" className="mt-1 w-full justify-start gap-1.5 text-slate-600" onClick={onAdd}><CalendarOff className="h-4 w-4" /> Add leave from this day</Button>
          </PopoverContent>
        </Popover>
      </td>
    );
  }
  return (
    <td className={base}>
      <button type="button" onClick={onAdd} aria-label={`Add leave for ${driverName} on ${nice(day)}`}
        className="group/cell flex h-8 w-full items-center justify-center rounded-md text-slate-300 opacity-0 hover:opacity-100 focus:opacity-100 hover:bg-slate-100 dark:hover:bg-slate-800">
        <Plus className="h-3.5 w-3.5" />
      </button>
    </td>
  );
}

// ─── Leave list ───────────────────────────────────────────────────────────────

function LeaveList({ tab, data, loading, busy, search, onSearch, onOpen, onApprove }: {
  tab: Tab; data?: { items: DriverLeave[]; today: string }; loading: boolean; busy: boolean; search: string;
  onSearch: (s: string) => void; onOpen: (l: DriverLeave) => void; onApprove: (l: DriverLeave) => void;
}) {
  const items = data?.items ?? [];
  return (
    <div className={cn(card, 'overflow-hidden')}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <p className="text-sm text-slate-500">{tab === 'requests' ? 'Leave drivers asked for in the driver app, or saved as a request. Approve to block those days.' : 'Every leave, newest first.'}</p>
        <div className="relative w-full sm:w-56">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input id="leave-search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Find a driver" className="h-9 pl-8" />
        </div>
      </div>
      {loading ? <div className="h-40 animate-pulse" /> : items.length === 0 ? (
        <div className="p-10 text-center flex flex-col items-center gap-2">
          <CalendarDays className="h-8 w-8 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{tab === 'requests' ? 'No requests waiting' : 'No leave yet'}</p>
          <p className="text-xs text-slate-500">{tab === 'requests' ? 'Requests from the driver app show up here.' : 'Add leave with the button above, or from an empty day on the calendar.'}</p>
        </div>
      ) : (
        <ul>
          {items.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
              <button type="button" onClick={() => onOpen(l)} className="flex flex-1 min-w-[260px] items-center gap-3 text-left">
                <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold', LEAVE_TONE[l.type].chip)}>{initials(l.driver.name)}</span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-50">{l.driver.name}</span>
                    <span className={cn('rounded-md px-1.5 py-px text-[11px] font-bold', LEAVE_TONE[l.type].chip)}>{l.type_label}</span>
                    <StatusPill l={l} />
                  </span>
                  <span className="block text-sm text-slate-600 dark:text-slate-300 tabular-nums">{l.range_text} {l.start_date.slice(0, 4)} · {l.days} day{l.days === 1 ? '' : 's'}</span>
                  <span className="flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                    {l.from_driver && <span className="inline-flex items-center gap-1"><Smartphone className="h-3 w-3" /> From the driver app</span>}
                    {l.reason && <span className="truncate max-w-[340px]">“{l.reason}”</span>}
                  </span>
                </span>
              </button>
              {!!l.trips?.length && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> {l.trips.length} trip{l.trips.length === 1 ? '' : 's'} booked
                </span>
              )}
              {l.status === 'Requested' ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => onOpen(l)}>Review</Button>
                  <Button size="sm" className="gap-1" disabled={busy} onClick={() => onApprove(l)}><Check className="h-4 w-4" /> Approve</Button>
                </div>
              ) : <Button size="sm" variant="ghost" onClick={() => onOpen(l)}>Open</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusPill({ l }: { l: DriverLeave }) {
  const s = l.status === 'Approved' ? (l.state === 'now' ? ['On leave now', 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300'] : l.state === 'past' ? ['Taken', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'] : ['Approved', 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'])
    : l.status === 'Requested' ? ['Waiting', 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300']
      : l.status === 'Rejected' ? ['Not approved', 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'] : ['Cancelled', 'bg-slate-100 text-slate-500 dark:bg-slate-800'];
  return <span className={cn('rounded-full px-2 py-px text-[11px] font-bold', s[1])}>{s[0]}</span>;
}

function TripsWarning({ trips, approved }: { trips: LeaveTrip[]; approved: boolean }) {
  if (!trips.length) return null;
  return (
    <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300"><AlertTriangle className="h-4 w-4" />
        {trips.length} trip{trips.length === 1 ? '' : 's'} booked on these days {approved ? 'need another driver' : 'would need another driver'}
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {trips.map((t) => (
          <li key={t.id}><Link to={`/trips/${t.ref ?? t.id}`} className="inline-flex items-center gap-1 rounded-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-400">
            <Truck className="h-3 w-3" /> {t.ref} · {nice(t.start.slice(0, 10))}
          </Link></li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-amber-700/80 dark:text-amber-300/80">Leave doesn't change these trips: open each one and pick another driver.</p>
    </div>
  );
}

// ─── Leave details ────────────────────────────────────────────────────────────

function LeaveDetails({ leave, open, loading, busy, onClose, onEdit, onDecide }: {
  leave: DriverLeave | null; open: boolean; loading: boolean; busy: boolean; onClose: () => void;
  onEdit: (l: DriverLeave) => void; onDecide: (l: DriverLeave, kind: 'approve' | 'reject' | 'cancel', note?: string) => void;
}) {
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<'reject' | 'cancel' | null>(null);
  useEffect(() => { setNote(''); setAsking(null); }, [leave?.id, open]);
  const live = leave && (leave.status === 'Requested' || (leave.status === 'Approved' && leave.state !== 'past'));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {!leave ? (
          <div className="py-8 text-center text-sm text-slate-500">{loading ? 'Loading…' : 'This leave could not be found.'}</div>
        ) : (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('rounded-md px-1.5 py-px text-[11px] font-bold', LEAVE_TONE[leave.type].chip)}>{leave.type_label}</span>
                <StatusPill l={leave} />
              </div>
              <DialogTitle className="text-xl">{leave.driver.name}</DialogTitle>
              <DialogDescription className="tabular-nums">{leave.range_text} {leave.start_date.slice(0, 4)} · {leave.days} day{leave.days === 1 ? '' : 's'}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
              <dt className="text-slate-500">Asked by</dt><dd>{leave.from_driver ? <span className="inline-flex items-center gap-1"><Smartphone className="h-3.5 w-3.5" /> The driver, in the app</span> : 'The office'}</dd>
              {leave.reason && <><dt className="text-slate-500">Reason</dt><dd>{leave.reason}</dd></>}
              {leave.decision_note && <><dt className="text-slate-500">Note</dt><dd>{leave.decision_note}</dd></>}
              {leave.driver.phone && <><dt className="text-slate-500">Phone</dt><dd><a className="hover:text-brand" href={`tel:${leave.driver.phone}`}>{leave.driver.phone}</a></dd></>}
            </dl>
            {live && <TripsWarning trips={leave.trips ?? []} approved={leave.status === 'Approved'} />}
            {asking && (
              <label className="flex flex-col gap-1"><span className={labelCls}>Note for the driver (optional)</span>
                <Input id="leave-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={asking === 'reject' ? 'e.g. Busy week, try the week after' : 'Why it is cancelled'} autoFocus maxLength={500} />
              </label>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {live ? (
                <>
                  {asking ? (
                    <div className="flex gap-2 sm:ml-auto">
                      <Button variant="ghost" onClick={() => setAsking(null)}>Back</Button>
                      <Button variant="destructive" disabled={busy} onClick={() => onDecide(leave, asking, note.trim())}>{asking === 'reject' ? 'Don’t approve' : 'Cancel the leave'}</Button>
                    </div>
                  ) : (
                    <>
                      <Button variant="ghost" className="gap-1.5" onClick={() => onEdit(leave)}><Pencil className="h-4 w-4" /> Change days</Button>
                      <div className="flex gap-2">
                        {leave.status === 'Requested' ? (
                          <>
                            <Button variant="outline" className="gap-1" onClick={() => setAsking('reject')}><X className="h-4 w-4" /> Don’t approve</Button>
                            <Button className="gap-1" disabled={busy} onClick={() => onDecide(leave, 'approve')}><Check className="h-4 w-4" /> Approve</Button>
                          </>
                        ) : <Button variant="outline" className="text-rose-600" onClick={() => setAsking('cancel')}>Cancel leave</Button>}
                      </div>
                    </>
                  )}
                </>
              ) : <Button variant="ghost" className="sm:ml-auto" onClick={onClose}>Close</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Add / change leave ───────────────────────────────────────────────────────

function LeaveEditor({ open, initial, drivers, today, busy, onClose, onSave }: {
  open: boolean; initial: { leave?: DriverLeave; driverId?: string; day?: string } | null;
  drivers: Availability['drivers']; today: string; busy: boolean; onClose: () => void;
  onSave: (p: { driver_id: string; type: DriverLeaveType; start_date: string; end_date: string; reason: string | null; approve: boolean }, id?: string) => void;
}) {
  const editing = initial?.leave;
  const [driverId, setDriverId] = useState('');
  const [type, setType] = useState<DriverLeaveType>('Annual');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [approve, setApprove] = useState(true);
  useEffect(() => {
    if (!open) return;
    const l = initial?.leave;
    setDriverId(l?.driver.id ?? initial?.driverId ?? '');
    setType(l?.type ?? 'Annual');
    setFrom(l?.start_date ?? initial?.day ?? today);
    setTo(l?.end_date ?? initial?.day ?? today);
    setReason(l?.reason ?? '');
    setApprove(true);
  }, [open, initial, today]);

  const valid = !!driverId && !!from && !!to && to >= from;
  const preview = useQuery({
    queryKey: ['driver-leave', 'preview', driverId, from, to, editing?.id],
    queryFn: () => api.preview(driverId, from, to, editing?.id),
    enabled: open && valid,
    placeholderData: (p) => p,
  });
  const overlap = preview.data?.overlap;
  const days = valid ? span(from, to) : 0;
  const driverOptions = drivers.map((d) => ({ value: d.id, label: d.name, keywords: `${d.ref ?? ''} ${d.phone ?? ''} ${d.plate ?? ''}`, selectedLabel: d.name }));
  if (editing && !drivers.some((d) => d.id === editing.driver.id)) driverOptions.unshift({ value: editing.driver.id, label: editing.driver.name, keywords: '', selectedLabel: editing.driver.name });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Change leave' : 'Add leave'}</DialogTitle>
          <DialogDescription>Whole days, first and last day included. Approved leave keeps the driver off trips on those days.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (valid && !overlap) onSave({ driver_id: driverId, type, start_date: from, end_date: to, reason: reason.trim() || null, approve }, editing?.id); }}>
          <label className="flex flex-col gap-1"><span className={labelCls}>Driver *</span>
            <Combobox id="leave-driver" options={driverOptions} value={driverId} onChange={setDriverId} placeholder="Pick a driver" searchPlaceholder="Name, ID, phone or plate" emptyText="No driver found" disabled={!!editing} />
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className={cn(labelCls, 'mb-1.5')}>Kind of leave</legend>
            <div className="flex flex-wrap gap-1.5">
              {DRIVER_LEAVE_TYPES.map((t) => (
                <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}
                  className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors', type === t ? cn(LEAVE_TONE[t].chip, 'border-current') : 'border-slate-200 dark:border-slate-700 text-slate-600 hover:border-slate-300')}>
                  <span className={cn('h-2 w-2 rounded-full', LEAVE_TONE[t].dot)} />{t === 'Other' ? 'Other' : DRIVER_LEAVE_TYPE_LABEL[t].replace(' leave', '')}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1"><span className={labelCls}>First day *</span>
              <DatePicker value={from} onChange={(_, s) => { setFrom(s); if (s && (!to || to < s)) setTo(s); }} clearable={false} /></label>
            <label className="flex flex-col gap-1"><span className={labelCls}>Last day *</span>
              <DatePicker value={to} onChange={(_, s) => setTo(s)} minDate={from ? toUtc(from) : undefined} clearable={false} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 -mt-1">
            {[1, 3, 7, 14].map((n) => (
              <button key={n} type="button" disabled={!from} onClick={() => setTo(addDays(from, n - 1))}
                className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', days === n ? 'bg-brand/10 text-brand' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 hover:bg-slate-200')}>{n === 1 ? '1 day' : n === 7 ? '1 week' : n === 14 ? '2 weeks' : `${n} days`}</button>
            ))}
            {valid && <span className="ml-auto text-xs font-semibold text-slate-500 tabular-nums">{days} day{days === 1 ? '' : 's'}</span>}
            {from && to && to < from && <span className="ml-auto text-xs font-semibold text-rose-600">The last day is before the first.</span>}
          </div>
          <label className="flex flex-col gap-1"><span className={labelCls}>Reason</span>
            <Input id="leave-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional, e.g. Family visit" maxLength={500} />
          </label>
          {!editing && (
            <label htmlFor="leave-approve" className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
              <span>
                <span className="block text-sm font-semibold">Approve now</span>
                <span className="block text-[11px] text-slate-500">{approve ? 'Blocks these days for trips straight away' : 'Saved as a request, approve it later'}</span>
              </span>
              <Switch id="leave-approve" checked={approve} onCheckedChange={setApprove} />
            </label>
          )}
          {overlap && (
            <p className="flex items-center gap-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4" /> Already has leave {overlap.range_text} ({overlap.status === 'Requested' ? 'asked for' : 'approved'}).
            </p>
          )}
          {valid && preview.isFetching && !preview.data && <p className="text-xs text-slate-400">Checking trips booked on these days…</p>}
          {!overlap && <TripsWarning trips={preview.data?.trips ?? []} approved={false} />}
          {valid && preview.data && !overlap && !preview.data.trips.length && <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> No trips booked for this driver on these days.</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!valid || !!overlap || busy}>{busy ? 'Saving…' : editing ? 'Save changes' : approve ? 'Add leave' : 'Save request'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
