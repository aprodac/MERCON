import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, ChevronRight, ClipboardX, Loader2, Phone } from 'lucide-react';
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
 * open one to cancel or reassign it. While any wait, NotRecordedGate keeps every other page shut.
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

  return (
    <DashboardLayout active="Trips" title="Not recorded" pageSub="Trips from past days the driver never started in the app">
      <div className="mx-auto max-w-4xl space-y-4 px-4 pb-28 sm:px-6">
        {query.isLoading ? (
          <div className="flex items-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : trips.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-black/[0.06] bg-white p-12 text-center dark:border-white/10 dark:bg-slate-900">
            <CheckCircle2 className="h-10 w-10 text-emerald-500" />
            <p className="text-base font-bold text-slate-800 dark:text-slate-100">All clear</p>
            <p className="text-sm text-slate-500">Every trip from past days was recorded. New ones show up the day after.</p>
            <Link to="/" className="mt-2 rounded-xl bg-[#3E3C3D] px-4 py-2 text-sm font-bold text-white hover:bg-black">Go to the dashboard</Link>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-4 rounded-2xl bg-[#3E3C3D] p-5 text-white">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/25"><ClipboardX className="h-6 w-6 text-amber-300" /></div>
              <div className="space-y-1">
                <p className="text-2xl font-extrabold tabular-nums">{trips.length} <span className="text-base font-bold text-white/75">{trips.length === 1 ? 'trip' : 'trips'} not recorded</span></p>
                <p className="text-sm font-semibold text-white/65">{groups.length} driver{groups.length === 1 ? '' : 's'} · {span([...trips].sort((a, b) => at(a) - at(b)))}</p>
                <p className="pt-1 text-sm text-white/80">The driver never started these in the app. Drivers no longer see them — their app shows today’s trip. Mark the ones that happened as completed; open a trip to cancel or reassign it.</p>
                <p className="mt-2 rounded-lg bg-[#FA634E]/20 px-3 py-2 text-sm font-bold text-[#FFD3CF]">Settle these first — the rest of the dashboard opens once every trip here is completed or cancelled.</p>
              </div>
            </div>

            {groups.map((g) => {
              const all = g.trips.every((t) => picked.has(t.id));
              const [first = '', ...rest] = (g.driver?.name ?? 'No driver').split(' ');
              return (
                <section key={g.key} className="space-y-2 rounded-2xl border border-black/[0.06] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-900">
                  <div className="flex items-center gap-3">
                    <DriverAvatar src={g.driver?.avatar_url ?? undefined} firstName={first} lastName={rest.join(' ')} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-extrabold text-slate-800 dark:text-slate-100">{g.driver?.name ?? 'No driver'}</p>
                      <p className="text-sm font-semibold text-slate-500">{g.trips.length} trip{g.trips.length === 1 ? '' : 's'} · {span(g.trips)}</p>
                    </div>
                    {g.driver?.phone ? (
                      <a href={`tel:${g.driver.phone}`} className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"><Phone className="h-4 w-4" />{g.driver.phone}</a>
                    ) : null}
                    <button type="button" onClick={() => update((s) => g.trips.forEach((t) => (all ? s.delete(t.id) : s.add(t.id))))} className="text-sm font-bold text-[#FA634E] hover:underline">
                      {all ? 'Untick all' : 'Tick all'}
                    </button>
                  </div>
                  {g.trips.map((t) => {
                    const on = picked.has(t.id);
                    return (
                      <label key={t.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors', on ? 'border-[#FA634E] bg-[#FFF6F4] dark:bg-orange-950/20' : 'border-black/[0.08] hover:bg-slate-50 dark:border-white/10 dark:hover:bg-slate-800/50')}>
                        <input type="checkbox" className="h-5 w-5 accent-[#FA634E]" checked={on} onChange={() => update((s) => (on ? s.delete(t.id) : s.add(t.id)))} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-slate-800 dark:text-slate-100">{t.ref_id ?? 'Trip'}</span>
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">{day(t.planned_start)}</span>
                          </div>
                          {t.from || t.to ? <p className="truncate text-sm font-semibold text-slate-700 dark:text-slate-300">{t.from ?? '?'} → {t.to ?? '?'}</p> : null}
                          <p className="truncate text-xs font-semibold text-slate-500">{[t.customer, t.plate].filter(Boolean).join(' · ')}</p>
                        </div>
                        <Link to={`/trips/${t.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-0.5 text-sm font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                          Open <ChevronRight className="h-4 w-4" />
                        </Link>
                      </label>
                    );
                  })}
                </section>
              );
            })}
          </>
        )}
      </div>

      {trips.length > 0 ? (
        <div className="fixed bottom-5 left-1/2 z-30 flex w-[min(640px,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#3E3C3D] py-2.5 pl-5 pr-2.5 text-white shadow-xl lg:ml-32">
          <span className="flex-1 text-sm font-bold">{pickedIds.length ? `${pickedIds.length} selected` : 'Tick the trips that happened'}</span>
          <button type="button" disabled={!pickedIds.length || busy} onClick={() => setConfirm(true)} className="flex items-center gap-2 rounded-xl bg-[#FA634E] px-4 py-2.5 text-sm font-extrabold disabled:opacity-45">
            <CheckCircle2 className="h-4 w-4" /> Mark completed
          </button>
        </div>
      ) : null}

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
