import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, ChevronRight, Loader2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ConfirmModal from '@/components/ui/ConfirmModal';
import DriverAvatar from '@/components/ui/DriverAvatar';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { notRecordedService, type NotRecordedTrip } from '@/services/notRecordedService';

type Group = { key: string; driver: NotRecordedTrip['driver']; trips: NotRecordedTrip[] };

const at = (t: NotRecordedTrip) => (t.planned_start ? new Date(t.planned_start).getTime() : Infinity);

function groupByDriver(trips: NotRecordedTrip[]): Group[] {
  const map = new Map<string, Group>();
  for (const t of trips) {
    const key = t.driver?.id ?? 'none';
    const g = map.get(key) ?? { key, driver: t.driver, trips: [] };
    g.trips.push(t);
    map.set(key, g);
  }
  const groups = [...map.values()];
  for (const g of groups) g.trips.sort((a, b) => at(a) - at(b));
  return groups.sort((a, b) => at(a.trips[0]) - at(b.trips[0]));
}

/**
 * Not recorded (web) — trips from past days the driver never started in the app (owner, 9 Dec:
 * a driver who doesn't open the app for 3 trips and opens it on the 4th). The driver app shows
 * today's trip instead of these, so the office settles them: tick the ones that happened and mark
 * them completed (recorded at their planned times, then invoicing and driver pay as usual), or
 * open one to cancel or reassign it. Nothing is locked while any wait (owner, 21 Dec).
 */
export default function NotRecordedTripsPage() {
  const tz = useDeploymentTimezone();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['trips', 'not-recorded'], queryFn: notRecordedService.list, refetchInterval: 120_000 });
  const trips = useMemo(() => query.data ?? [], [query.data]);
  const groups = useMemo(() => groupByDriver(trips), [trips]);

  // Every trip ticked to start with, until the operator changes it.
  const [choice, setChoice] = useState<Set<string> | null>(null);
  const picked = choice ?? new Set(trips.map((t) => t.id));
  const pickedIds = trips.filter((t) => picked.has(t.id)).map((t) => t.id);
  const update = (fn: (s: Set<string>) => void) => setChoice(() => { const n = new Set(picked); fn(n); return n; });

  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const complete = async () => {
    setBusy(true);
    try {
      const r = await notRecordedService.complete(pickedIds);
      toast.success(r.message);
      setChoice(new Set());
      await queryClient.invalidateQueries({ queryKey: ['trips'] });
    } catch {
      toast.error("Couldn't complete the trips. Try again.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const day = (iso: string | null) => (iso ? formatInDeploymentTz(iso, tz, 'EEE d MMM · HH:mm') : 'No date');
  const span = (list: NotRecordedTrip[]) => {
    const d = list.filter((t) => t.planned_start).map((t) => formatInDeploymentTz(t.planned_start, tz, 'd MMM'));
    return d.length ? (d[0] === d[d.length - 1] ? d[0] : `${d[0]} – ${d[d.length - 1]}`) : '';
  };

  const allOn = pickedIds.length === trips.length;
  const toggle = (id: string) => update((s) => (s.has(id) ? s.delete(id) : s.add(id)));
  const toggleGroup = (g: Group, on: boolean) => update((s) => g.trips.forEach((t) => (on ? s.add(t.id) : s.delete(t.id))));

  const th = 'border-b border-black/[0.06] px-3 py-2 text-left text-xs font-semibold text-slate-500 dark:border-white/10';
  const td = 'px-3 py-2 align-middle';
  const panel = 'rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900';

  return (
    <DashboardLayout active="Trips" title="Not recorded" pageSub="Trips from past days the driver never started in the app" fixedViewport>
      <div className="flex h-full flex-col px-4 pb-4 sm:px-6">
        {query.isLoading ? (
          <div className="flex items-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : query.isError && !query.data ? (
          <p className={cn(panel, 'p-8 text-center text-sm text-slate-500')}>
            Could not load the trips. <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
          </p>
        ) : trips.length === 0 ? (
          <div className={cn(panel, 'flex flex-col items-center gap-2 p-12 text-center')}>
            <CheckCircle2 className="h-10 w-10 text-emerald-500" />
            <p className="text-base font-bold text-slate-800 dark:text-slate-100">All clear</p>
            <p className="text-sm text-slate-500">Every trip from past days was recorded. New ones show up the day after.</p>
            <Link to="/" className="mt-2 rounded-xl bg-[#3E3C3D] px-4 py-2 text-sm font-bold text-white hover:bg-black">Go to the dashboard</Link>
          </div>
        ) : (
          // Fits the screen: the summary and the action stay put, only a long list scrolls inside.
          <section className={cn(panel, 'flex max-h-full min-h-0 flex-col overflow-hidden')}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-black/[0.06] px-4 py-3 dark:border-white/10">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {trips.length} trip{trips.length === 1 ? '' : 's'} · {groups.length} driver{groups.length === 1 ? '' : 's'}
                  <span className="font-medium text-slate-500"> · {span([...trips].sort((a, b) => at(a) - at(b)))}</span>
                </p>
                <p className="text-xs text-slate-500">Tick the trips that happened. Open a trip to cancel or reassign it.</p>
              </div>
              <span className="text-sm font-semibold tabular-nums text-slate-500">{pickedIds.length} selected</span>
              <button type="button" disabled={!pickedIds.length || busy} onClick={() => setConfirm(true)} className="flex items-center gap-2 rounded-xl bg-[#FA634E] px-4 py-2 text-sm font-bold text-white hover:bg-[#e9523d] disabled:opacity-45">
                <CheckCircle2 className="h-4 w-4" /> Mark completed
              </button>
            </div>

            {/* A long list gets room at the end so the assistant button never covers the last rows. */}
            <div className={cn('min-h-0 flex-1 overflow-y-auto', trips.length > 5 && 'pb-20')}>
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className={cn(th, 'hidden pl-4 md:table-cell')}>Driver</th>
                    <th className={cn(th, 'w-10 pl-4 md:pl-3')}>
                      <input
                        type="checkbox"
                        aria-label="Select all trips"
                        className="block h-4 w-4 cursor-pointer accent-[#FA634E]"
                        checked={allOn}
                        ref={(el) => { if (el) el.indeterminate = !allOn && pickedIds.length > 0; }}
                        onChange={() => setChoice(new Set(allOn ? [] : trips.map((t) => t.id)))}
                      />
                    </th>
                    <th className={th}>Trip</th>
                    <th className={cn(th, 'hidden sm:table-cell')}>Planned start</th>
                    <th className={cn(th, 'hidden sm:table-cell')}>Route</th>
                    <th className={cn(th, 'hidden xl:table-cell')}>Customer</th>
                    <th className={cn(th, 'hidden xl:table-cell')}>Truck</th>
                    <th className={th}><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                {groups.map((g) => {
                  const groupOn = g.trips.every((t) => picked.has(t.id));
                  const driver = <DriverCell group={g} allOn={groupOn} onToggle={() => toggleGroup(g, !groupOn)} />;
                  return (
                    <tbody key={g.key} className="[&>tr>td]:border-b [&>tr>td]:border-black/[0.06] dark:[&>tr>td]:border-white/10">
                      <tr className="md:hidden"><td colSpan={8} className="bg-slate-50/60 px-4 py-2 dark:bg-slate-800/40">{driver}</td></tr>
                      {g.trips.map((t, i) => {
                        const on = picked.has(t.id);
                        const cell = cn(td, 'group-hover:bg-slate-50 dark:group-hover:bg-slate-800/50');
                        const route = t.from || t.to ? `${t.from ?? '?'} → ${t.to ?? '?'}` : '—';
                        return (
                          <tr key={t.id} onClick={() => toggle(t.id)} className="group cursor-pointer">
                            {i === 0 ? (
                              <td rowSpan={g.trips.length} onClick={(e) => e.stopPropagation()} className={cn(td, 'hidden cursor-default pl-4 align-top md:table-cell')}>{driver}</td>
                            ) : null}
                            <td className={cn(cell, 'pl-4 md:pl-3')}>
                              <input type="checkbox" aria-label={`Select ${t.ref_id ?? 'trip'}`} className="block h-4 w-4 cursor-pointer accent-[#FA634E]" checked={on} onClick={(e) => e.stopPropagation()} onChange={() => toggle(t.id)} />
                            </td>
                            <td className={cell}>
                              <span className="whitespace-nowrap font-bold text-slate-800 dark:text-slate-100">{t.ref_id ?? 'Trip'}</span>
                              <div className="text-xs text-slate-500 sm:hidden">
                                <p>{day(t.planned_start)}</p>
                                <p className="text-slate-700 dark:text-slate-300">{route}</p>
                                <p>{[t.customer, t.plate].filter(Boolean).join(' · ')}</p>
                              </div>
                            </td>
                            <td className={cn(cell, 'hidden whitespace-nowrap tabular-nums text-slate-700 sm:table-cell dark:text-slate-300')}>{day(t.planned_start)}</td>
                            <td className={cn(cell, 'hidden text-slate-700 sm:table-cell dark:text-slate-300')}>
                              {route}
                              <p className="text-xs text-slate-500 xl:hidden">{[t.customer, t.plate].filter(Boolean).join(' · ')}</p>
                            </td>
                            <td className={cn(cell, 'hidden text-slate-600 xl:table-cell dark:text-slate-400')}>{t.customer ?? '—'}</td>
                            <td className={cn(cell, 'hidden whitespace-nowrap text-slate-600 xl:table-cell dark:text-slate-400')}>{t.plate ?? '—'}</td>
                            <td className={cn(cell, 'pr-4')}>
                              <Link to={`/trips/${t.id}`} aria-label={`Open ${t.ref_id ?? 'trip'}`} onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-0.5 font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                                Open <ChevronRight className="h-4 w-4" />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </section>
        )}
      </div>

      <ConfirmModal
        isOpen={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={complete}
        isLoading={busy}
        title={`Mark ${pickedIds.length} trip${pickedIds.length === 1 ? '' : 's'} completed?`}
        message="Recorded at their planned start and end times, as if the driver had used the app. They go on to invoicing and driver pay as usual. You can correct the times on each trip."
        confirmLabel="Mark completed"
      />
    </DashboardLayout>
  );
}

/** Driver, phone and (with more than one trip) a shortcut to tick all of the driver's trips. */
function DriverCell({ group, allOn, onToggle }: { group: Group; allOn: boolean; onToggle: () => void }) {
  const { driver, trips } = group;
  const [first = '', ...rest] = (driver?.name ?? 'No driver').split(' ');
  return (
    <div className="flex items-center gap-2.5">
      <DriverAvatar src={driver?.avatar_url ?? undefined} firstName={first} lastName={rest.join(' ')} size="sm" />
      <div className="min-w-0">
        <p className="font-semibold leading-tight text-slate-800 dark:text-slate-100">{driver?.name ?? 'No driver'}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          {driver?.phone ? <a href={`tel:${driver.phone}`} className="tabular-nums hover:text-slate-800 hover:underline dark:hover:text-slate-200">{driver.phone}</a> : null}
          {trips.length > 1 ? (
            <button type="button" onClick={onToggle} className="font-semibold text-[#FA634E] hover:underline">{allOn ? 'Untick' : 'Tick'} all {trips.length}</button>
          ) : null}
        </p>
      </div>
    </div>
  );
}
