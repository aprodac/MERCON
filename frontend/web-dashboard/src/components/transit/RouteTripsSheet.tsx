import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { givenBand, transitBand, type OverviewRoute } from '@mercon/shared-types';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Badge, EmptyRow, Segmented, SkeletonRows, ui } from '@/components/customers/customerUi';
import { transitService } from '@/services/transitService';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import { BAND_TONE, againstText, ttText } from './transitUi';

const PART_LABEL = { loading: 'At loading', road: 'On the road', offload: 'At offload' } as const;

/** One route's trips: what they took against the TT, where the time goes, and the last ten. */
export default function RouteTripsSheet({ route, onClose }: { route: OverviewRoute | null; onClose: () => void }) {
  return (
    <Sheet open={!!route} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="flex w-full flex-col overflow-y-auto sm:max-w-md">
        {route && <Body key={route.uid} route={route} />}
      </SheetContent>
    </Sheet>
  );
}

function Body({ route }: { route: OverviewRoute }) {
  const tz = useDeploymentTimezone();
  const [days, setDays] = useState<'30' | '90'>('90');
  const [sizeKey, setSizeKey] = useState(() => [...route.sizes].sort((a, b) => b.trips - a.trips)[0].key);
  const q = useQuery({
    queryKey: ['transit', route.customerId, 'route', sizeKey, days],
    queryFn: () => transitService.route(route.customerId, sizeKey, Number(days)),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const given = d?.plannedSaved ? d.plannedMin : null;
  const band = d ? givenBand({ saved: d.plannedSaved, trips: d.trips, actualAvgMin: d.actualAvgMin, givenMin: d.plannedMin }) : null;
  const parts = d ? ([['loading', d.time.loadingMin], ['road', d.time.roadMin], ['offload', d.time.offloadMin]] as const) : [];
  const longest = Math.max(1, ...parts.map(([, m]) => m ?? 0));

  return (
    <>
      <div className="border-b border-slate-100 p-5 pr-14 dark:border-slate-800">
        <SheetTitle className="text-base font-semibold">{route.from} → {route.to}</SheetTitle>
        <SheetDescription>{route.customerName}{route.leg === 'return' && ' · way back'} · {route.quotes.join(' · ')}</SheetDescription>
      </div>

      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-wrap gap-2">
          <Segmented label="Period" value={days} onChange={setDays} options={[{ id: '30', label: '30 days' }, { id: '90', label: '90 days' }]} />
          {route.sizes.length > 1 && (
            <Segmented label="Truck size" value={sizeKey} onChange={setSizeKey} options={route.sizes.map((s) => ({ id: s.key, label: s.size }))} />
          )}
        </div>

        {q.isLoading ? <SkeletonRows rows={4} /> : q.isError ? (
          <EmptyRow action={<button type="button" onClick={() => q.refetch()} className={cn(ui.btn, ui.btnOutline)}>Try again</button>}>Couldn’t load this route.</EmptyRow>
        ) : !d || !d.trips ? (
          <EmptyRow>No finished trips with real times in the last {days} days.</EmptyRow>
        ) : (
          <div className={cn('flex flex-col gap-5', q.isPlaceholderData && 'opacity-60')}>
            <dl className="grid grid-cols-3 divide-x divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              <Figure label="Given TT" value={given == null ? 'Not set' : ttText(given)} />
              <Figure label="Trips took" value={ttText(d.actualAvgMin)} sub={given != null && d.actualAvgMin != null ? <Badge tone={band ? BAND_TONE[band] : 'slate'}>{againstText(d.actualAvgMin, given)}</Badge> : null} />
              <Figure label="Slowest 1 in 10" value={ttText(d.p90Min)} />
            </dl>

            <section>
              <h3 className={ui.h2}>Where the time goes</h3>
              <div className="mt-3 flex flex-col gap-3">
                {parts.map(([k, min]) => (
                  <div key={k}>
                    <div className="flex justify-between text-[13px]">
                      <span className="text-slate-600 dark:text-slate-300">{PART_LABEL[k]}</span>
                      <span className="font-medium tabular-nums text-slate-900 dark:text-white">{min == null ? 'not recorded' : ttText(min)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className={cn('h-full rounded-full', d.time.biggest === k ? 'bg-[#FA634E]' : 'bg-slate-300 dark:bg-slate-600')} style={{ width: `${min ? Math.max(3, (min / longest) * 100) : 0}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className={ui.h2}>Last trips</h3>
              <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {d.recent.map((t) => {
                  const b = transitBand(t.actualMin, given);
                  return (
                    <li key={t.tripId}>
                      <Link to={`/trips/${t.tripId}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-slate-900 dark:text-white">{t.ref ?? 'Trip'}</span>
                          <span className="block text-xs text-slate-500">Left {formatInDeploymentTz(t.departedAt, tz, 'EEE d MMM, HH:mm')}</span>
                        </span>
                        <span className="text-[13px] font-medium tabular-nums text-slate-900 dark:text-white">{ttText(t.actualMin)}</span>
                        {given != null && b && <Badge tone={BAND_TONE[b]}>{againstText(t.actualMin, given)}</Badge>}
                        <ChevronRight className="size-4 shrink-0 text-slate-400" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        )}
      </div>
    </>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 p-3">
      <dt className={ui.label}>{label}</dt>
      <dd className="text-[15px] font-semibold tabular-nums text-slate-900 dark:text-white">{value}</dd>
      {sub && <dd>{sub}</dd>}
    </div>
  );
}
