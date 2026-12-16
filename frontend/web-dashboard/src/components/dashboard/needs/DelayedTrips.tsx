import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CircleCheckBig, Navigation, Phone, SignalLow, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import { cn } from '@/lib/utils';
import { driverPhotoUrl } from '@/lib/documents';
import { whatsAppLink } from '@/lib/share';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { fleetLiveService, type LiveUnit } from '@/services/fleetLiveService';
import { Empty, SearchBox } from './parts';

const mins = (ms: number) => Math.max(0, Math.round(ms / 60_000));
/** "45 min" / "2 h 10 min" / "1 d 3 h". */
function span(m: number): string {
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.floor(m / 1440)} d${Math.floor((m % 1440) / 60) ? ` ${Math.floor((m % 1440) / 60)} h` : ''}`;
}
const initials = (name?: string | null) => (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** How late a trip is: against its next stop's planned arrival, else its planned end. */
function lateness(u: LiveUnit, now: number): number | null {
  const t = u.trip;
  if (!t) return null;
  const next = t.next_stop_index != null ? t.stops[t.next_stop_index] : null;
  const due = next?.planned_arrival ?? t.planned_end;
  if (!due) return null;
  const late = now - new Date(due).getTime();
  return late > 0 ? mins(late) : null;
}

/**
 * Delayed (Home → the red card): the trucks the live map marks late, worst first — who, where they
 * are heading, by how much, and when GPS last heard from them — with call / WhatsApp the driver,
 * track live and open the trip. When nothing is late it says so, with how many are on the road.
 */
export default function DelayedTrips() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const q = useQuery({ queryKey: ['fleet-live-map'], queryFn: fleetLiveService.getLiveMap, refetchInterval: 15_000 });
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => setNow(Date.now()), [q.dataUpdatedAt]);

  const units = useMemo(() => q.data?.units ?? [], [q.data]);
  const onRoad = units.filter((u) => u.trip && u.trip.phase !== 'upcoming').length;
  const delayed = useMemo(
    () => units
      .filter((u) => u.trip?.phase === 'delayed')
      .map((u) => ({ u, late: lateness(u, now) }))
      .sort((a, b) => (b.late ?? 0) - (a.late ?? 0)),
    [units, now],
  );
  const needle = search.trim().toLowerCase();
  const list = delayed.filter(({ u }) => !needle
    || [u.trip?.ref_id, u.trip?.customer_name, u.vehicle?.plate_number, u.driver?.name].some((v) => v?.toLowerCase().includes(needle)));

  if (q.isLoading) return <div className="grid gap-3 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-[190px] rounded-2xl" />)}</div>;

  if (delayed.length === 0) {
    return (
      <Empty icon={CircleCheckBig} title="Nothing is delayed" text={`${onRoad} ${onRoad === 1 ? 'trip is' : 'trips are'} on the road right now, all on time.`}>
        <Button variant="outline" onClick={() => navigate('/trips')} className="mt-2 rounded-xl font-bold">
          Open trips <ArrowRight className="size-4" />
        </Button>
      </Empty>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-2xl bg-rose-50 px-3.5 py-2 text-sm font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
          <span className="size-2 animate-pulse rounded-full bg-rose-500" />
          {delayed.length} of {onRoad} on the road {delayed.length === 1 ? 'is' : 'are'} late
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="Trip, customer, truck, driver…" className="ml-auto" />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {list.map(({ u, late }) => {
          const t = u.trip!;
          const next = t.next_stop_index != null ? t.stops[t.next_stop_index] : null;
          const done = t.stops.filter((s) => s.actual_departure || s.actual_arrival).length;
          const first = t.stops[0]?.name;
          const last = t.stops[t.stops.length - 1]?.name;
          const quiet = u.position ? mins(now - new Date(u.position.recorded_at).getTime()) : null;
          const phone = u.driver?.phone;
          const photo = driverPhotoUrl(u.driver?.avatar_url);
          return (
            <article key={t.id} className="flex flex-col gap-3.5 rounded-2xl border border-rose-200/70 bg-white p-4 shadow-2xs transition-shadow hover:shadow-md dark:border-rose-900/50 dark:bg-slate-900">
              <header className="flex items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-rose-500 bg-slate-100 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {photo ? <img src={photo} alt="" className="size-full object-cover object-top" /> : initials(u.driver?.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => navigate(`/trips/${t.id}`)} className="font-mono text-sm font-extrabold text-brand hover:underline">{t.ref_id}</button>
                    {t.customer_name && <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{t.customer_name}</span>}
                  </div>
                  <p className="flex items-center gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
                    <span>{u.driver?.name ?? 'No driver'}</span>
                    {u.vehicle && <span className="inline-flex items-center gap-0.5 font-mono"><Truck className="size-3" />{u.vehicle.plate_number}</span>}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[11px] font-bold tracking-wide text-rose-500 uppercase">Late</p>
                  <p className="text-xl leading-none font-extrabold tabular-nums text-rose-600 dark:text-rose-400">{late != null ? span(late) : '—'}</p>
                </div>
              </header>

              {/* Route with the stops as dots: done, next (red), ahead. */}
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span className="truncate">{first ?? '—'}</span>
                  <span className="truncate text-right">{last ?? '—'}</span>
                </div>
                <div className="mt-2 flex items-center gap-1">
                  {t.stops.map((s, i) => (
                    <span key={s.id} className="flex flex-1 items-center gap-1">
                      <span className={cn('size-2.5 shrink-0 rounded-full', i < done ? 'bg-emerald-500' : i === t.next_stop_index ? 'bg-rose-500 ring-4 ring-rose-500/20' : 'bg-slate-300 dark:bg-slate-600')} />
                      {i < t.stops.length - 1 && <span className={cn('h-0.5 flex-1 rounded', i < done ? 'bg-emerald-400' : 'bg-slate-200 dark:bg-slate-700')} />}
                    </span>
                  ))}
                </div>
                {next && (
                  <p className="mt-2 truncate text-xs text-slate-500 dark:text-slate-400">
                    Heading to <span className="font-bold text-slate-800 dark:text-slate-100">{next.name ?? 'next stop'}</span>
                    {next.planned_arrival && <> · due {formatInDeploymentTz(next.planned_arrival, tz, 'dd MMM, HH:mm')}</>}
                  </p>
                )}
              </div>

              <footer className="flex flex-wrap items-center gap-2">
                <span className={cn('flex items-center gap-1 text-xs font-semibold', quiet == null || quiet > 30 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400')}>
                  {quiet == null || quiet > 30 ? <SignalLow className="size-3.5" /> : <span className="size-2 rounded-full bg-emerald-500" />}
                  {quiet == null ? 'No GPS' : quiet < 1 ? 'GPS just now' : `GPS ${span(quiet)} ago`}
                  {u.position && <span className="font-normal text-slate-400">· {u.position.source === 'vehicle' ? 'tracker' : 'phone'}</span>}
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  {phone && (
                    <>
                      <Button asChild size="sm" variant="outline" className="h-8 rounded-lg px-2.5"><a href={`tel:${phone}`}><Phone className="size-3.5" /> Call</a></Button>
                      <Button asChild size="sm" variant="outline" className="h-8 rounded-lg px-2.5 text-emerald-700">
                        <a href={whatsAppLink(phone, `Hi ${u.driver?.name ?? ''}, trip ${t.ref_id ?? ''} is running late. What is your status and new ETA?`)} target="_blank" rel="noreferrer"><WhatsAppIcon className="size-3.5" /> Ask</a>
                      </Button>
                    </>
                  )}
                  <Button size="sm" onClick={() => navigate(`/trips/${t.id}/track`)} className="h-8 rounded-lg bg-charcoal px-3 text-white hover:opacity-90">
                    <Navigation className="size-3.5" /> Track
                  </Button>
                </div>
              </footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}
