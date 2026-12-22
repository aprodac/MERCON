import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronRight, CircleDashed, Pencil, Plus, Route as RouteIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  actualToOffer, givenBand, overviewRoutes, runsLate, transitAnySizeKey, transitRouteKm, transitRouteMatches, type OverviewRoute,
} from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Badge, EmptyBlock, SearchField, Segmented, SkeletonRows, Stat, ui } from '@/components/customers/customerUi';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import RouteTripsSheet from '@/components/transit/RouteTripsSheet';
import SetTTForm from '@/components/transit/SetTTForm';
import { BAND_TONE, againstText, differsBySize, groupRoutes, ttText, wayBackOf } from '@/components/transit/transitUi';
import { transitService, type CustomerRouteTransits } from '@/services/transitService';
import { cn } from '@/lib/utils';

type View = 'all' | 'unset' | 'set' | 'late';
const VIEWS: Record<View, (r: OverviewRoute) => boolean> = { all: () => true, unset: (r) => !r.saved, set: (r) => r.saved, late: runsLate };

const OVERVIEW = ['transit', 'overview'];
const errorText = (err: any) => err?.response?.data?.error?.message || 'Couldn’t save. Check the connection and try again.';

/**
 * Transit times: every customer's quotation routes with the TT given to each, what the last 90 days'
 * trips really took, and the difference. The TT is set right in the row; new trips plan with it.
 */
export default function TransitTimesPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: OVERVIEW, queryFn: transitService.overview });
  const all = useMemo(() => overviewRoutes(q.data ?? []), [q.data]);

  const view = (params.get('show') ?? 'all') in VIEWS ? ((params.get('show') ?? 'all') as View) : 'all';
  const customer = params.get('customer') ?? '';
  const setParam = (key: string, value: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); return n; }, { replace: true });
  const setView = (v: View) => setParam('show', v === 'all' || v === view ? '' : v);

  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState<OverviewRoute | null>(null);

  // The cards and tabs count within the chosen customer.
  const scope = useMemo(() => all.filter((r) => !customer || r.customerId === customer), [all, customer]);
  const count = (v: View) => scope.filter(VIEWS[v]).length;
  const groups = useMemo(() => groupRoutes(scope.filter((r) => VIEWS[view](r) && transitRouteMatches(r, search)), all), [scope, all, view, search]);
  const listed = groups.flatMap((g) => g.routes);
  const nextUnset = (r: OverviewRoute, skip?: string) => listed.slice(listed.findIndex((x) => x.uid === r.uid) + 1).find((x) => !x.saved && x.uid !== skip) ?? null;

  /** Writes the new TT (null = removed) into the list at once, then to the server. */
  const write = async (changes: { route: OverviewRoute; minutes: number | null }[]) => {
    queryClient.setQueryData<CustomerRouteTransits[]>(OVERVIEW, (old) => old?.map((c) => ({
      ...c,
      quotations: c.quotations.map((quote) => ({
        ...quote,
        legs: quote.legs.map((l) => {
          const change = changes.find((x) => x.route.customerId === c.customerId && x.route.key === transitAnySizeKey(l.key));
          return change ? { ...l, savedMin: change.minutes } : l;
        }),
      })),
    })));
    try {
      for (const { route, minutes } of changes) {
        if (minutes == null) await transitService.clear(route.customerId, route.key);
        else await transitService.set(route.customerId, route.key, minutes);
      }
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    } finally {
      queryClient.invalidateQueries({ queryKey: ['transit'] });
    }
  };

  const change = async (routes: OverviewRoute[], minutes: number | null) => {
    const before = routes.map((route) => ({ route, minutes: route.saved ? route.givenMin : null }));
    if (!(await write(routes.map((route) => ({ route, minutes }))))) return;
    const name = `${routes[0].from} → ${routes[0].to}${routes.length > 1 ? ' and back' : ''}`;
    toast.success(minutes == null ? `${name}: TT removed` : `${name}: TT ${ttText(minutes)}`, {
      description: minutes == null ? 'New trips use the map’s time again.' : 'New trips plan with it. Trips already made keep their times.',
      // Times that differed by truck size can't be put back with one value.
      action: routes.some(differsBySize) ? undefined : { label: 'Undo', onClick: () => { void write(before); } },
    });
  };

  const save = (r: OverviewRoute, minutes: number, opts: { wayBack: boolean; next: boolean }) => {
    const back = opts.wayBack ? wayBackOf(r, all) : null;
    setEditing(opts.next ? nextUnset(r, back?.uid)?.uid ?? null : null);
    void change(back ? [r, back] : [r], minutes);
  };

  const late = count('late');
  const customers = (q.data ?? []).map((c) => ({ id: c.customerId, name: c.name }));

  return (
    <DashboardLayout active="Transit times" title="Transit times">
      <div className={ui.page}>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat label="Routes" icon={RouteIcon} tone="brand" value={q.data ? scope.length : '—'} sub="from active quotations" active={view === 'all'} onClick={() => setView('all')} />
          <Stat label="No TT yet" icon={CircleDashed} tone="amber" value={q.data ? count('unset') : '—'} sub="new trips use the map’s time" active={view === 'unset'} onClick={() => setView('unset')} />
          <Stat label="TT set" icon={CheckCircle2} tone="emerald" value={q.data ? count('set') : '—'} sub="new trips plan with it" active={view === 'set'} onClick={() => setView('set')} />
          <Stat label="Running late" icon={AlertTriangle} tone="rose" value={q.data ? late : '—'} sub="over TT by more than 15 min" subTone={late ? 'rose' : undefined} active={view === 'late'} onClick={() => setView('late')} />
        </div>

        <section className={cn(ui.card, 'overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <Segmented<View>
              label="Show"
              value={view}
              onChange={setView}
              options={[{ id: 'all', label: 'All', count: count('all') }, { id: 'unset', label: 'No TT yet', count: count('unset') }, { id: 'set', label: 'TT set', count: count('set') }, { id: 'late', label: 'Running late', count: late }]}
            />
            <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {customers.length > 1 && (
                <Select value={customer || 'all'} onValueChange={(v) => setParam('customer', v === 'all' ? '' : v)}>
                  <SelectTrigger aria-label="Customer" className="h-8 w-full rounded-md text-[13px] text-slate-900 sm:w-52 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All customers</SelectItem>
                    {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <SearchField value={search} onChange={setSearch} placeholder="Search place or #quotation" />
            </div>
          </div>

          {q.isLoading ? <SkeletonRows rows={8} /> : q.isError ? (
            <div className="p-4"><EmptyBlock icon={AlertTriangle} title="Couldn’t load the routes" action={<button type="button" onClick={() => q.refetch()} className={cn(ui.btn, ui.btnOutline)}>Try again</button>} /></div>
          ) : !listed.length ? (
            <div className="p-4">
              {!all.length ? <EmptyBlock icon={RouteIcon} title="No routes yet" text="A customer’s quotation with a pickup and a drop-off adds its route here." />
                : view === 'unset' && !search ? <EmptyBlock icon={CheckCircle2} title="Every route has a TT" />
                : view === 'late' && !search ? <EmptyBlock icon={CheckCircle2} title="No route is running late" text="On average, trips reach within 15 min of the TT." />
                : <EmptyBlock icon={RouteIcon} title="No route matches" text="Change the search or the filters." />}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-y border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                  <tr>
                    <th className={ui.th}>Route</th>
                    <th className={ui.th}>Given TT</th>
                    <th className={cn(ui.th, 'hidden sm:table-cell')}>Trips took</th>
                    <th className={cn(ui.th, 'hidden md:table-cell')}>Against TT</th>
                    <th className={cn(ui.th, 'hidden lg:table-cell')}>Trips · 90 days</th>
                    <th className="w-10" aria-label="Open" />
                  </tr>
                </thead>
                {groups.map((g) => (
                  <tbody key={g.customerId} className={ui.tbody}>
                    <tr>
                      <th colSpan={6} scope="rowgroup" className="border-t border-slate-100 bg-slate-50/50 px-4 py-2 text-left dark:border-slate-800 dark:bg-slate-800/20">
                        <span className="text-[13px] font-semibold text-slate-900 dark:text-white">{g.name}</span>
                        <span className="ml-2 text-xs font-normal text-slate-500">{g.set === g.total ? 'all set' : `${g.set} of ${g.total} set`}</span>
                      </th>
                    </tr>
                    {g.routes.map((r) => (
                      <RouteRow
                        key={r.uid}
                        r={r}
                        wayBack={wayBackOf(r, all)}
                        hasNext={!!nextUnset(r)}
                        editing={editing === r.uid}
                        onEdit={(open) => setEditing((cur) => (open ? r.uid : cur === r.uid ? null : cur))}
                        onSave={(min, opts) => save(r, min, opts)}
                        onRemove={() => { setEditing(null); void change([r], null); }}
                        onOpen={() => setOpened(r)}
                      />
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          )}
        </section>

        <p className={ui.muted}>TT counts from leaving the loading to reaching the offload, for every truck size. Up to 15 min over is still on time.</p>
      </div>
      <RouteTripsSheet route={opened} onClose={() => setOpened(null)} />
    </DashboardLayout>
  );
}

function RouteRow({ r, wayBack, hasNext, editing, onEdit, onSave, onRemove, onOpen }: {
  r: OverviewRoute; wayBack: OverviewRoute | null; hasNext: boolean; editing: boolean;
  onEdit: (open: boolean) => void;
  onSave: (minutes: number, opts: { wayBack: boolean; next: boolean }) => void;
  onRemove: () => void; onOpen: () => void;
}) {
  const band = givenBand(r);
  const offer = actualToOffer(r);
  const km = transitRouteKm(r.points);
  const about = [
    r.leg === 'return' && 'Way back', r.source === 'duty' && 'Duty', r.via > 0 && `${r.via} stop${r.via === 1 ? '' : 's'} between`, km && `~${km} km`, r.quotes.join(' '),
  ].filter(Boolean).join(' · ');
  // A click inside the TT popover reaches the row through React's tree, so the cell stops it.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <tr onClick={onOpen} className={cn(ui.row, editing && 'bg-orange-50/50 dark:bg-orange-950/20')}>
      <td className={ui.td}>
        <button type="button" onClick={(e) => { stop(e); onOpen(); }} className="cursor-pointer text-left text-sm font-medium text-slate-900 group-hover:text-[#E5533F] dark:text-white">{r.from} → {r.to}</button>
        <p className="mt-0.5 text-xs text-slate-500">{about}</p>
      </td>
      <td className={cn(ui.td, 'cursor-default whitespace-nowrap')} onClick={stop} onKeyDown={stop}>
        <Popover open={editing} onOpenChange={onEdit}>
          <PopoverTrigger asChild>
            {r.saved ? (
              <button type="button" aria-label={`Change TT for ${r.from} to ${r.to}, now ${ttText(r.givenMin)}`} className="-ml-2 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-[15px] font-semibold tabular-nums text-slate-900 hover:bg-slate-100 dark:text-white dark:hover:bg-slate-800">
                {ttText(r.givenMin)} <Pencil className="size-3.5 text-slate-400" />
              </button>
            ) : (
              <button type="button" aria-label={`Set TT for ${r.from} to ${r.to}`} className={cn(ui.btn, 'h-8 border border-dashed border-slate-300 px-3 text-[13px] text-slate-600 hover:border-[#FA634E] hover:text-[#E5533F] dark:border-slate-600 dark:text-slate-300')}>
                <Plus className="size-3.5" /> Set TT
              </button>
            )}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 p-4">
            <SetTTForm route={r} wayBack={wayBack} hasNext={hasNext} onSave={onSave} onRemove={onRemove} />
          </PopoverContent>
        </Popover>
        {r.trips > 0 && (
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 whitespace-normal text-xs text-slate-500 sm:hidden">took {ttText(r.actualAvgMin)}{band && <Badge tone={BAND_TONE[band]}>{againstText(r.actualAvgMin!, r.givenMin!)}</Badge>}</p>
        )}
        {r.saved && differsBySize(r) && <p className="text-xs text-slate-500">differs by truck size</p>}
      </td>
      <td className={cn(ui.td, 'hidden whitespace-nowrap sm:table-cell')}>
        <span className="text-sm tabular-nums text-slate-700 dark:text-slate-200">{r.trips ? ttText(r.actualAvgMin) : <span className="text-slate-400">No trips yet</span>}</span>
        {offer != null && (
          <button type="button" onClick={(e) => { stop(e); onSave(offer, { wayBack: false, next: false }); }} title={`Set the TT to ${ttText(offer)}`} className="ml-2 cursor-pointer rounded-md px-1.5 py-0.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40">Use as TT</button>
        )}
      </td>
      <td className={cn(ui.td, 'hidden whitespace-nowrap md:table-cell')}>
        {band ? <Badge tone={BAND_TONE[band]}>{againstText(r.actualAvgMin!, r.givenMin!)}</Badge> : <span className="text-slate-400">—</span>}
      </td>
      <td className={cn(ui.td, 'hidden text-sm tabular-nums text-slate-700 lg:table-cell dark:text-slate-200')}>{r.trips}</td>
      <td className={cn(ui.td, 'pl-0')}><ChevronRight className="size-4 text-slate-400" /></td>
    </tr>
  );
}
