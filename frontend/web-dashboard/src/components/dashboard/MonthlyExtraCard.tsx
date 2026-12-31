import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { ArrowRight, CalendarDays, ChevronRight, Clock3, MoonStar, Truck, Zap } from 'lucide-react';
import {
  boardCrew, dayInZone, extraTripsOn, fmtClock, mergeMonthlyBoards, monthlySetDay, monthlySetSummaries, previousSetBanner,
  setStatusChip, setStatusKind, shiftDay, tripsInSet, type SetChipTone, type SetStatusKind,
} from '@mercon/shared-types';
import { cn } from '@/lib/utils';
import { useDeploymentTimezone } from '@/lib/datetime';
import { driverPhotoUrl } from '@/lib/documents';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { tripService, type MonthlyBoardCompany, type MonthlyBoardTrip } from '@/services/tripService';
import { LIVE_BOARD } from '@/components/trips/monthly/monthlySets';

type Mode = 'monthly' | 'extra';
const KEY = 'web_home_monthly_extra_v1';

/** The trip states, in the bar's order, with the operator app's colours. */
export const KINDS: { kind: SetStatusKind; label: string; bar: string; border: string }[] = [
  { kind: 'done', label: 'Done', bar: 'bg-emerald-600', border: 'border-emerald-600' },
  { kind: 'leg2', label: 'Return leg', bar: 'bg-violet-600', border: 'border-violet-600' },
  { kind: 'road', label: 'On the road', bar: 'bg-blue-600', border: 'border-blue-600' },
  { kind: 'loading', label: 'Loading', bar: 'bg-orange-500', border: 'border-orange-500' },
  { kind: 'delayed', label: 'Delayed', bar: 'bg-rose-600', border: 'border-rose-600' },
  { kind: 'scheduled', label: 'To start', bar: 'bg-slate-300 dark:bg-slate-600', border: 'border-slate-300 dark:border-slate-600' },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<SetStatusKind, (typeof KINDS)[number]>;

export const CHIP: Record<SetChipTone, string> = {
  neutral: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  red: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};

/** Faces on a customer card before "+N". */
const FACES = 8;
/** Extra rows before "See all". */
const EXTRA_ROWS = 8;

const dayTitle = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
/** "RUH — Riyadh" → "Riyadh"; plain names stay as they are. */
const place = (s: string | null) => (s ? (s.split(' — ')[1] ?? s).trim() : null);
const initials = (name?: string | null) => (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
/** "IMILE DELIVERY SAUDI LLC" → "Imile Delivery Saudi Llc"; acronyms (JDL) and mixed case stay (operator app's niceName). */
export function niceName(s?: string | null): string {
  const v = (s || '').trim();
  if (!v || (v !== v.toLowerCase() && v !== v.toUpperCase())) return v;
  if (/^[A-Z0-9&]{2,4}$/.test(v)) return v;
  return v.toLowerCase().replace(/(^|[\s\-/(→'’])([a-zÀ-ɏ])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}
/**
 * Home's Monthly | Extra, the web twin of the operator app's BillingSplitCard. Replaces the old
 * "Active Transit Fleet" table (the full ledger and board live on /trips).
 *   Monthly · one card per customer with a monthly roster in today's set (06:00 cut-off,
 *             shared-types monthlySetDay): logo, done / total, a bar of the trip states,
 *             "2 running · 3 to start · 1 after midnight" and the set's drivers ringed in their
 *             trip's colour. Card → that customer's Daily set; face → the trip. Yesterday's set
 *             still running gets its own amber line.
 *   Extra   · today's extra trips by calendar day: driver, route, customer, truck, loading
 *             time and status. Row → the trip.
 * Data: GET /trips/monthly — the same query keys as the Monthly trips page, so a shared cache.
 */
export default function MonthlyExtraCard() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem(KEY) === 'extra' ? 'extra' : 'monthly'));
  const setMode = (m: Mode) => { setModeState(m); localStorage.setItem(KEY, m); };

  const now = new Date();
  const setDay = monthlySetDay(now, tz);
  const today = dayInZone(now, tz);
  // Months holding the set, the previous set, the loads past midnight and today's extras.
  const months = useMemo(
    () => [...new Set([shiftDay(setDay, -1), setDay, shiftDay(setDay, 1), today].map((d) => d.slice(0, 7)))],
    [setDay, today],
  );
  const queries = useQueries({
    queries: months.map((month) => ({
      queryKey: ['trips', 'monthly-board', { month }],
      queryFn: () => tripService.getMonthlyBoard({ month }),
      ...LIVE_BOARD,
    })),
  });
  const loading = queries.some((q) => q.isLoading);
  const failed = !loading && queries.every((q) => q.isError);
  const companies = useMemo<MonthlyBoardCompany[]>(
    () => mergeMonthlyBoards(queries.map((q) => q.data?.companies ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queries.map((q) => q.dataUpdatedAt).join(',')],
  );

  const sets = useMemo(() => monthlySetSummaries(companies, setDay, tz), [companies, setDay, tz]);
  const leftovers = useMemo(
    () => companies
      .map((c) => ({ c, b: previousSetBanner(companies, c.customer.id, setDay, tz) }))
      .filter((x): x is { c: MonthlyBoardCompany; b: NonNullable<typeof x.b> } => !!x.b),
    [companies, setDay, tz],
  );
  const extra = useMemo(() => extraTripsOn(companies, today, tz) as MonthlyBoardTrip[], [companies, today, tz]);
  const customerOf = useMemo(() => {
    const m = new Map<string, MonthlyBoardCompany['customer']>();
    for (const c of companies) for (const d of c.days) for (const t of d.trips) if (!m.has(t.id)) m.set(t.id, c.customer);
    return m;
  }, [companies]);

  const totals = sets.reduce(
    (a, s) => ({ total: a.total + s.counts.total, done: a.done + s.counts.done, running: a.running + s.counts.running }),
    { total: 0, done: 0, running: 0 },
  );
  const openSet = (customer: string, day: string) => navigate(`/trips/monthly?tab=sets&customer=${customer}&day=${day}`);

  return (
    <section className="flex flex-col gap-4 rounded-[22px] border border-black/[0.06] bg-white p-4 shadow-sm sm:p-5 dark:border-white/10 dark:bg-slate-900">
      {/* Heading: title + the day, the day's totals, and Monthly | Extra */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-300">
          <CalendarDays className="size-[18px]" strokeWidth={2.3} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            Monthly &amp; Extra <span className="font-semibold text-slate-400">· {dayTitle(setDay)}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mode === 'monthly'
              ? `${totals.total} trucks in today’s sets · ${totals.done} done · ${totals.running} running · set closes 06:00`
              : `${extra.length} extra ${extra.length === 1 ? 'trip' : 'trips'} loading ${dayTitle(today)}`}
          </p>
        </div>

        <div role="radiogroup" className="ml-auto flex rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
          {([['monthly', 'Monthly', CalendarDays, totals.total], ['extra', 'Extra', Zap, extra.length]] as const).map(([m, label, Icon, n]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                'flex items-center gap-2 rounded-xl px-4 py-1.5 text-sm font-bold transition-all',
                mode === m ? 'bg-charcoal text-white shadow-sm dark:bg-white dark:text-slate-900' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200',
              )}
            >
              <Icon className="size-4" />
              {label}
              <span className={cn('min-w-5 rounded-full px-1.5 text-xs leading-5 tabular-nums', mode === m ? 'bg-white/20 dark:bg-slate-900/15' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200')}>
                {n}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[132px] rounded-2xl" />)}
        </div>
      ) : failed ? (
        <Empty>Couldn’t load the monthly board. It retries on its own.</Empty>
      ) : mode === 'monthly' ? (
        <>
          {sets.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {KINDS.map((k) => (
                <span key={k.kind} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', k.bar)} />{k.label}</span>
              ))}
            </div>
          )}
          {sets.length === 0 && leftovers.length === 0 && <Empty>No monthly trucks in {dayTitle(setDay)}’s set.</Empty>}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {sets.map((st) => {
              const trips = tripsInSet(companies, st.customer.id, setDay, tz) as MonthlyBoardTrip[];
              const pct = st.counts.total ? Math.round((st.counts.done / st.counts.total) * 100) : 0;
              return (
                <div
                  key={st.customer.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openSet(st.customer.id, setDay)}
                  onKeyDown={(e) => { if (e.key === 'Enter') openSet(st.customer.id, setDay); }}
                  className="group flex cursor-pointer flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                >
                  <div className="flex items-center gap-3">
                    <Logo name={st.customer.name} src={st.customer.logo_url} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold text-slate-900 dark:text-slate-100">{niceName(st.customer.name)}</span>
                        <span className="shrink-0 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                          {st.counts.done}<span className="text-xs font-bold text-slate-400">/{st.counts.total} done</span>
                        </span>
                      </div>
                      <div className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        {KINDS.filter((k) => st.kinds[k.kind] > 0).map((k) => (
                          <span key={k.kind} className={k.bar} style={{ flex: st.kinds[k.kind] }} title={`${st.kinds[k.kind]} ${k.label.toLowerCase()}`} />
                        ))}
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <Stat icon={Truck} tone="text-blue-700 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-300" text={`${st.counts.running} running`} />
                    <Stat icon={Clock3} tone="text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300" text={`${st.counts.scheduled} to start`} />
                    {st.afterMidnight > 0 && <Stat icon={MoonStar} tone="text-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 dark:text-indigo-300" text={`${st.afterMidnight} after midnight`} />}
                    <span className="ml-auto text-[11px] font-bold tabular-nums text-slate-400">{pct}%</span>
                  </div>

                  <Faces trips={trips} onOpenTrip={(id) => navigate(`/trips/${id}`)} />
                </div>
              );
            })}
          </div>

          {leftovers.map(({ c, b }) => (
            <button
              key={`prev-${c.customer.id}`}
              type="button"
              onClick={() => openSet(c.customer.id, shiftDay(setDay, -1))}
              className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-sm font-bold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <span className="size-2 animate-pulse rounded-full bg-amber-500" />
              <span className="min-w-0 flex-1 truncate">{dayTitle(b.day)}’s set ({niceName(c.customer.name)}) · {b.unfinished.length} still running</span>
              <ChevronRight className="size-4" />
            </button>
          ))}
        </>
      ) : (
        <>
          {extra.length === 0 ? <Empty>No extra trips today.</Empty> : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {extra.slice(0, EXTRA_ROWS).map((t) => (
                <ExtraRow key={t.id} t={t} tz={tz} customer={customerOf.get(t.id) ?? null} onClick={() => navigate(`/trips/${t.id}`)} />
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => navigate('/trips/monthly?tab=extra')}
            className="flex items-center justify-center gap-1.5 self-center rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {extra.length > EXTRA_ROWS ? `See all ${extra.length} extra trips` : 'Extra trips this month'} <ArrowRight className="size-4" />
          </button>
        </>
      )}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500 dark:border-slate-800">{children}</p>;
}

function Stat({ icon: Icon, tone, text }: { icon: typeof Truck; tone: string; text: string }) {
  return (
    <span className={cn('flex items-center gap-1 rounded-lg px-2 py-1', tone)}>
      <Icon className="size-3.5" /> {text}
    </span>
  );
}

export function Logo({ name, src, size = 'size-11' }: { name: string; src?: string | null; size?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-white text-xs font-extrabold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300', size)}>
      {src && !broken ? <img src={src} alt="" className="size-full object-contain p-0.5" onError={() => setBroken(true)} /> : initials(name)}
    </span>
  );
}

export function Face({ name, src, className }: { name?: string | null; src?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  const url = driverPhotoUrl(src);
  return (
    <span className={cn('flex items-center justify-center overflow-hidden rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-200', className)}>
      {url && !broken ? <img src={url} alt="" className="size-full object-cover object-top" onError={() => setBroken(true)} /> : initials(name)}
    </span>
  );
}

/** The set's drivers, each ringed in its trip's state colour; no driver shows "?". Face → the trip. */
function Faces({ trips, onOpenTrip }: { trips: MonthlyBoardTrip[]; onOpenTrip: (id: string) => void }) {
  if (!trips.length) return null;
  const shown = trips.slice(0, FACES);
  const rest = trips.length - shown.length;
  return (
    <div className="flex items-center pl-0.5">
      {shown.map((t, i) => {
        const k = KIND[setStatusKind(t)];
        return (
          <Tooltip key={t.id}>
            <TooltipTrigger
              onClick={(e) => { e.stopPropagation(); onOpenTrip(t.id); }}
              className={cn('relative rounded-full border-2 bg-white p-px ring-2 ring-white transition-transform hover:z-20 hover:-translate-y-0.5 dark:bg-slate-900 dark:ring-slate-900', k.border, i > 0 && '-ml-2')}
              style={{ zIndex: FACES - i }}
              aria-label={`${boardCrew(t).driverName ?? 'No driver'}, ${boardCrew(t).plate ?? t.ref_id ?? 'trip'}. Open the trip`}
            >
              <Face name={boardCrew(t).driverName ?? '?'} src={t.driver?.avatar_url} className="size-8" />
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              <p className="font-bold">{boardCrew(t).driverName ?? 'No driver yet'}</p>
              <p className="opacity-75">{[boardCrew(t).plate, t.ref_id, k.label].filter(Boolean).join(' · ')}</p>
            </TooltipContent>
          </Tooltip>
        );
      })}
      {rest > 0 && (
        <span className="-ml-2 flex size-9 items-center justify-center rounded-full bg-slate-100 text-[11px] font-extrabold text-slate-500 ring-2 ring-white dark:bg-slate-800 dark:ring-slate-900">+{rest}</span>
      )}
    </div>
  );
}

function ExtraRow({ t, tz, customer, onClick }: { t: MonthlyBoardTrip; tz: string; customer: MonthlyBoardCompany['customer'] | null; onClick: () => void }) {
  const chip = setStatusChip(t, tz);
  const from = place(t.origin);
  const to = place(t.destination);
  const route = from && to ? `${from} → ${to}` : from || to || t.ref_id || 'Trip';
  const time = t.planned_start ? fmtClock(t.planned_start, tz) : null;
  const k = KIND[setStatusKind(t)];
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 p-3 text-left transition-all hover:border-slate-300 hover:shadow-sm dark:border-slate-800 dark:hover:border-slate-700"
    >
      <span className={cn('rounded-full border-2 p-px', k.border)}>
        <Face name={boardCrew(t).driverName ?? '?'} src={t.driver?.avatar_url} className="size-10 text-xs" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-extrabold text-slate-900 dark:text-slate-100">{route}</p>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          {customer?.logo_url && <Logo name={customer.name} src={customer.logo_url} size="size-4" />}
          <span className="truncate">
            {[niceName(customer?.name) || null, boardCrew(t).plate, t.is_third_party ? boardCrew(t).partner : boardCrew(t).driverName?.split(/\s+/)[0]].filter(Boolean).join(' · ') || 'No driver or truck yet'}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {time && <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-slate-100">{time}</span>}
        <span className={cn('max-w-[140px] truncate rounded-md px-2 py-0.5 text-[11px] font-bold', CHIP[chip.tone])}>{chip.label}</span>
      </div>
    </button>
  );
}
