import { Fragment, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, FileSpreadsheet, MoonStar, RefreshCw, Truck } from 'lucide-react';
import { boardCrew, firstAfterMidnightIndex, mergeMonthlyBoards, monthlySetDay, setKindCounts, setStatusKind, shiftDay, statusHeadline } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import { cn } from '@/lib/utils';
import { Face, KIND, KINDS, Logo, niceName } from '@/components/dashboard/MonthlyExtraCard';
import { useDeploymentTimezone } from '@/lib/datetime';
import { tripService, type MonthlyBoardCompany } from '@/services/tripService';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { downloadOverallSheet } from '@/components/trips/OverallSheetMenuItems';
import { formatLocationClean } from './monthlyBoardUtils';
import {
  LIVE_BOARD, busiestMonthlyCustomer, loadingSpan, loadingTime, previousSetBanner, setCounts, setProgressLine, setStatusChip,
  setWhatsAppMessage, tripsInSet, type SetChipTone,
} from './monthlySets';

const TONE: Record<SetChipTone, string> = {
  neutral: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  red: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};

const monthOf = (day: string) => day.slice(0, 7);
const heading = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/**
 * "Daily sets" tab: one day's monthly roster for one customer, grouped by the
 * shared set-day rule (loads 00:00–05:59 belong to the previous day's set).
 * Reuses GET /trips/monthly; the neighbouring month is fetched when the set
 * (or the previous-set banner) reaches across a month boundary.
 */
export default function DailySetsPanel() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const sheets = useModuleEnabled('company-reports');
  // Home's Monthly & Extra card links here with ?customer=…&day=… (its set row).
  const [params] = useSearchParams();
  const [customerId, setCustomerId] = useState<string | null>(params.get('customer'));
  const [dayState, setDay] = useState<string | null>(/^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day') : null);
  const day = dayState ?? monthlySetDay(new Date(), tz);

  // Months holding the set, the previous set and the loads that spill past midnight.
  const months = useMemo(
    () => [...new Set([shiftDay(day, -1), day, shiftDay(day, 1)].map(monthOf))],
    [day],
  );
  const queries = useQueries({
    queries: months.map((month) => ({
      queryKey: ['trips', 'monthly-board', { month, billing_type: 'Monthly' }],
      queryFn: () => tripService.getMonthlyBoard({ month, billing_type: 'Monthly' }),
      ...LIVE_BOARD,
    })),
  });
  const loading = queries.some((q) => q.isLoading);
  const refreshing = queries.some((q) => q.isFetching);
  const failed = queries.some((q) => q.isError);
  const companies = useMemo<MonthlyBoardCompany[]>(
    // One entry per customer across the months (shared-types mergeMonthlyBoards).
    () => mergeMonthlyBoards(queries.map((q) => q.data?.companies ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queries.map((q) => q.dataUpdatedAt).join(',')],
  );

  // Every monthly customer, with how many trucks it has in this day's set (busiest first).
  const customers = useMemo(() => {
    const m = new Map<string, { id: string; name: string; logo: string | null }>();
    for (const c of companies) m.set(c.customer.id, { id: c.customer.id, name: c.customer.name, logo: c.customer.logo_url ?? null });
    return [...m.values()]
      .map((c) => ({ ...c, n: tripsInSet(companies, c.id, day, tz).length }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [companies, day, tz]);
  const chosen = customerId ?? busiestMonthlyCustomer(companies);
  const chosenCustomer = customers.find((c) => c.id === chosen);
  const customerName = chosenCustomer?.name ?? '';

  const trips = useMemo(() => (chosen ? tripsInSet(companies, chosen, day, tz) : []), [companies, chosen, day, tz]);
  const counts = setCounts(trips);
  const span = loadingSpan(trips, day, tz);
  const banner = chosen ? previousSetBanner(companies, chosen, day, tz) : null;
  const todaySet = monthlySetDay(new Date(), tz);

  const sendOnWhatsApp = () => {
    const text = setWhatsAppMessage(trips, customerName, tz);
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  const kinds = setKindCounts(trips);
  const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
  const midnight = firstAfterMidnightIndex(trips, day, tz);
  const step = 'grid size-9 place-items-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800';

  return (
    <div className="flex flex-col gap-4" data-testid="daily-sets">
      {/* Day: ‹ Wed 16 Dec › + back to today's set */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button type="button" aria-label="Previous day" className={step} onClick={() => setDay(shiftDay(day, -1))}><ChevronLeft className="size-4" /></button>
          <label className="relative flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-extrabold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800">
            <CalendarDays className="size-4 text-violet-600" />
            {heading(day)}
            {day === todaySet && <span className="rounded-full bg-violet-100 px-2 text-[10px] leading-5 font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-300">Today</span>}
            <input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
          </label>
          <button type="button" aria-label="Next day" className={step} onClick={() => setDay(shiftDay(day, 1))}><ChevronRight className="size-4" /></button>
        </div>
        {day !== todaySet && (
          <button type="button" className="h-9 rounded-xl px-3 text-xs font-bold text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950/40" onClick={() => setDay(null)}>
            Back to today’s set
          </button>
        )}
        <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">A set runs 06:00 → 06:00 the next morning</span>
        {sheets && (
          <Button variant="outline" onClick={() => void downloadOverallSheet({ start: day, end: day })} title="This day's trips of every company, as Excel" className="h-9 gap-2 rounded-xl px-3 text-xs font-bold">
            <FileSpreadsheet className="size-3.5" /> Overall trip sheet
          </Button>
        )}
        <Button variant="outline" disabled={refreshing} onClick={() => queries.forEach((q) => { void q.refetch(); })} className="h-9 gap-2 rounded-xl px-3 text-xs font-bold">
          <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} /> Refresh
        </Button>
      </div>

      {/* Customers as logo chips with their truck count for this set. */}
      <div role="radiogroup" aria-label="Customer" className="flex flex-wrap gap-2">
        {customers.length === 0 && !loading && <span className="text-xs text-slate-500">No monthly customers</span>}
        {customers.map((c) => {
          const on = c.id === chosen;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setCustomerId(c.id)}
              className={cn(
                'flex h-11 items-center gap-2 rounded-2xl border py-1 pr-3 pl-1 text-sm font-bold transition-all',
                on ? 'border-charcoal bg-charcoal text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                c.n === 0 && !on && 'opacity-60',
              )}
            >
              <Logo name={c.name} src={c.logo} size="size-8" />
              <span className="max-w-[12rem] truncate">{niceName(c.name)}</span>
              <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 tabular-nums', on ? 'bg-white/20 dark:bg-slate-900/10' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>{c.n}</span>
            </button>
          );
        })}
      </div>

      {banner && (
        <button
          type="button"
          onClick={() => setDay(banner.day)}
          data-testid="prev-set-banner"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span className="size-2 animate-pulse rounded-full bg-amber-500" />
          <span className="font-bold">{heading(banner.day)}’s set: {banner.counts.done} of {banner.counts.total} done</span>
          <span className="text-amber-800/80 dark:text-amber-300/80">· still running: {banner.unfinished.map((t) => boardCrew(t).plate ?? t.ref_id ?? 'trip').join(', ')}</span>
          <span className="ml-auto flex items-center gap-1 font-bold">Open set <ChevronRight className="size-4" /></span>
        </button>
      )}

      {loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-[150px] w-full rounded-[22px]" />
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[120px] rounded-2xl" />)}</div>
        </div>
      ) : failed ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-6 py-10 text-center text-sm text-rose-700">Failed to load trips.</div>
      ) : !chosen || trips.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[22px] border border-dashed border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
          <CalendarDays className="size-10 text-slate-300" strokeWidth={1.5} />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No monthly trucks in {heading(day)}’s set{customerName ? ` for ${niceName(customerName)}` : ''}.</p>
        </div>
      ) : (
        <>
          {/* The set at a glance: customer, progress by state, loading window, send. */}
          <section className="flex flex-col gap-4 rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-sm dark:border-white/10 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-4">
              <Logo name={customerName} src={chosenCustomer?.logo} size="size-14" />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg break-words sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">{niceName(customerName)}</h2>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>{heading(day)} · set of {counts.total}</span>
                  {span && (
                    <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" /> Loading {span.first.time} → {span.last.time}{span.last.nextDay ? ' (+1 day)' : ''}</span>
                  )}
                </p>
              </div>
              <div className="text-right">
                <p className="text-3xl leading-none font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                  {counts.done}<span className="text-base font-bold text-slate-400">/{counts.total}</span>
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-500">done · {pct}%</p>
              </div>
              <Button onClick={sendOnWhatsApp} className="h-10 gap-2 rounded-xl bg-[#25D366] px-4 font-bold text-white hover:bg-[#1ebe5b]">
                <WhatsAppIcon className="size-4" /> Send set on WhatsApp
              </Button>
            </div>

            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {KINDS.filter((k) => kinds[k.kind] > 0).map((k) => (
                <span key={k.kind} className={k.bar} style={{ flex: kinds[k.kind] }} title={`${kinds[k.kind]} ${k.label.toLowerCase()}`} />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <span key={k.kind} className={cn('flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300', !kinds[k.kind] && 'opacity-45')}>
                  <span className={cn('size-2 rounded-full', k.bar)} /> {k.label} <span className="font-extrabold tabular-nums text-slate-900 dark:text-slate-100">{kinds[k.kind]}</span>
                </span>
              ))}
            </div>
          </section>

          {/* One card per truck, in loading order; a line marks the loads after midnight. */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {trips.map((t, i) => {
              const chip = setStatusChip(t, tz);
              const lt = loadingTime(t, day, tz);
              const k = KIND[setStatusKind(t)];
              const progress = setProgressLine(t, tz);
              return (
                <Fragment key={t.id}>
                  {i === midnight && i > 0 && (
                    <div className="col-span-full flex items-center gap-2 pt-1 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      <MoonStar className="size-4" /> After midnight · {trips.length - i} loading {heading(shiftDay(day, 1))} early morning
                      <span className="h-px flex-1 bg-indigo-200 dark:bg-indigo-900" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate(`/trips/${t.id}`)}
                    className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <span className="w-5 shrink-0 text-center text-xs font-bold tabular-nums text-slate-400">{t.set_no ?? i + 1}</span>
                    <span className={cn('shrink-0 rounded-full border-2 p-px', k.border)}>
                      <Face name={boardCrew(t).driverName ?? '?'} src={t.driver?.avatar_url} className="size-11 text-xs" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-extrabold break-words', boardCrew(t).driverName ? 'text-slate-900 dark:text-slate-100' : 'text-amber-700')}>{boardCrew(t).driverName ?? 'No driver yet'}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <Truck className="size-3.5 shrink-0" />
                        <span className={cn('font-mono', !boardCrew(t).plate && 'text-amber-700')}>{boardCrew(t).plate ?? 'No truck'}</span>
                        {boardCrew(t).partner && <span className="rounded bg-violet-100 px-1.5 text-[10px] font-bold text-violet-800 dark:bg-violet-950 dark:text-violet-300">{boardCrew(t).partner}</span>}
                        {t.vehicle_type && <span className="rounded bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{t.vehicle_type}</span>}
                      </p>
                      <p className="mt-0.5 text-xs break-words text-slate-500 dark:text-slate-400">
                        {statusHeadline({ from: formatLocationClean(t.origin), to: formatLocationClean(t.destination), vehicleClass: null, lineType: t.rate_category })}
                      </p>
                      {/* Where it is: loaded at, last stop done, next stop and its due time by the TT */}
                      {progress && (
                        <p className="mt-1 text-[11px] break-words font-semibold text-slate-700 dark:text-slate-300" title={progress}>{progress}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-base font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                        {lt ? lt.time : '—'}
                        {lt?.nextDay && <span className="ml-1 align-middle text-[10px] font-bold text-indigo-600">+1</span>}
                      </span>
                      <span className={cn('max-w-[130px] text-right rounded-md px-2 py-0.5 text-[11px] font-bold', TONE[chip.tone])}>{chip.label}</span>
                    </div>
                  </button>
                </Fragment>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
