import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, Clock3, Image as ImageIcon, Loader2, RefreshCw, Search, Truck, UserRound } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { cn } from '@/lib/utils';
import { resolveFileUrl } from '@/lib/documents';
import { useDeploymentTimezone } from '@/lib/datetime';
import { timeCheckService } from '@/services/timeCheckService';
import TripCheckPanel from '@/components/trips/timeCheck/TripCheckPanel';
import { groupsOf, isFresh, matchesSearch, nextTripAfter, waitOf, type Group, type WaitTone } from '@/components/trips/timeCheck/timeCheckModel';

type Filter = 'all' | 'screenshot' | 'photo';

const WAIT_STYLE: Record<WaitTone, string> = {
  blue: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  red: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
};

/**
 * Check timestamp (web) — the office's routine from the operator app: every driver send whose stop
 * time is still to check (customer-app screenshots and our own customers' photos), one trip at a
 * time. The list on the left, longest waiting first (trips quiet for 3+ days fold under "Older");
 * the trip's sends on the right, checked one after the other.
 */
export default function CheckTimestampPage() {
  const tz = useDeploymentTimezone();
  const [params, setParams] = useSearchParams();
  const selected = params.get('trip');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showOlder, setShowOlder] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const queue = useQuery({
    queryKey: ['times-to-check'],
    queryFn: timeCheckService.timesToCheck,
    refetchInterval: 30_000,
  });
  useEffect(() => { setNow(Date.now()); }, [queue.dataUpdatedAt]);

  const groups = useMemo(() => groupsOf(queue.data ?? []), [queue.data]);
  // The open trip stays in its place in the list even once it is all checked (it leaves the queue).
  const [kept, setKept] = useState<Group | null>(null);
  useEffect(() => {
    const g = groups.find((x) => x.tripId === selected);
    if (g) setKept(g);
  }, [groups, selected]);
  const selectedGroup = groups.find((g) => g.tripId === selected) ?? (kept?.tripId === selected ? kept : null);

  const shown = groups.filter((g) => matchesSearch(g, q) && (filter === 'all' || (filter === 'screenshot' ? g.screenshots : !g.screenshots)));
  const fresh = shown.filter((g) => isFresh(g, now));
  const older = shown.filter((g) => !isFresh(g, now));
  const totalSends = groups.reduce((n, g) => n + g.count, 0);

  const open = (tripId: string | null) => {
    const next = new URLSearchParams(params);
    if (tripId) next.set('trip', tripId); else next.delete('trip');
    setParams(next, { replace: !!selected && !!tripId });
  };

  // Desktop: start on the trip waiting longest so the first click is already a check.
  useEffect(() => {
    if (selected || !groups.length || window.innerWidth < 1024) return;
    const first = groups.find((g) => isFresh(g, Date.now())) ?? groups[0];
    open(first.tripId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups.length > 0]);

  const nextTrip = selected ? nextTripAfter(groups, selected, now) : null;
  const olderOpen = showOlder || !!q || older.some((g) => g.tripId === selected);

  return (
    <DashboardLayout active="Trips" title="Check timestamp" pageSub="Confirm the stop times drivers send, then share them with the customer">
      <div className="grid gap-3 px-4 pb-4 sm:px-6 lg:h-[calc(100vh-8.5rem)] lg:min-h-[560px] lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* ── Queue ─────────────────────────────────────────── */}
        <aside className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900', selected && 'hidden lg:flex')}>
          <div className="space-y-2.5 border-b border-black/[0.06] p-3 dark:border-white/10">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold">To check</p>
                <p className="text-xs text-muted-foreground">
                  {queue.isLoading ? 'Loading…' : `${totalSends} send${totalSends === 1 ? '' : 's'} · ${groups.length} trip${groups.length === 1 ? '' : 's'}`}
                </p>
              </div>
              <button type="button" onClick={() => void queue.refetch()} title="Refresh" aria-label="Refresh"
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
                <RefreshCw className={cn('size-4', queue.isFetching && 'animate-spin')} />
              </button>
            </div>
            <label className="flex h-9 items-center gap-2 rounded-lg border border-input px-2.5 focus-within:ring-2 focus-within:ring-[#FA634E]/30">
              <Search className="size-4 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Trip, customer, driver, truck…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
            </label>
            <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5">
              {([['all', 'All'], ['screenshot', 'Screenshots'], ['photo', 'Photos']] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                  className={cn('h-7 rounded-md text-xs font-semibold transition', filter === k ? 'bg-white shadow-sm dark:bg-slate-800' : 'text-muted-foreground hover:text-foreground')}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {queue.isLoading ? (
              <div className="space-y-2 p-1">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[76px] animate-pulse rounded-xl bg-muted" />)}</div>
            ) : queue.isError ? (
              <p className="p-4 text-center text-sm text-muted-foreground">Could not load the list. <button type="button" className="font-semibold underline" onClick={() => void queue.refetch()}>Try again</button></p>
            ) : shown.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                <CheckCircle2 className="size-10 text-emerald-500" strokeWidth={1.5} />
                <p className="text-sm font-semibold">{groups.length ? 'Nothing matches' : 'All caught up'}</p>
                <p className="text-xs text-muted-foreground">{groups.length ? 'Try another search or filter.' : 'Every stop time the drivers sent is checked.'}</p>
              </div>
            ) : (
              <>
                {fresh.map((g) => <QueueCard key={g.tripId} g={g} now={now} on={g.tripId === selected} onClick={() => open(g.tripId)} />)}
                {older.length > 0 && (
                  <>
                    <button type="button" onClick={() => setShowOlder((s) => !s)} aria-expanded={olderOpen}
                      className="mt-2 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted">
                      <ChevronDown className={cn('size-4 transition', olderOpen && 'rotate-180')} />
                      Older · {older.length} trip{older.length === 1 ? '' : 's'}
                      <span className="font-normal">(nothing new for 3+ days)</span>
                    </button>
                    {olderOpen && older.map((g) => <QueueCard key={g.tripId} g={g} now={now} on={g.tripId === selected} onClick={() => open(g.tripId)} />)}
                  </>
                )}
              </>
            )}
          </div>
          <p className="hidden border-t border-black/[0.06] px-3 py-2 text-[11px] text-muted-foreground lg:block dark:border-white/10">
            <kbd className="rounded border px-1">←</kbd> <kbd className="rounded border px-1">→</kbd> previous / next ·{' '}
            <kbd className="rounded border px-1">L</kbd> <kbd className="rounded border px-1">O</kbd> load / offload ·{' '}
            <kbd className="rounded border px-1">Ctrl ↵</kbd> save
          </p>
        </aside>

        {/* ── Check ─────────────────────────────────────────── */}
        <section className={cn('min-h-0', !selected && 'hidden lg:block')}>
          {selected ? (
            <TripCheckPanel key={selected} tripId={selected} group={selectedGroup} tz={tz} nextTrip={nextTrip} onOpenTrip={open} onBack={() => open(null)} />
          ) : (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-black/10 text-center dark:border-white/10">
              {queue.isLoading ? <Loader2 className="size-6 animate-spin text-muted-foreground" /> : groups.length ? (
                <>
                  <Clock3 className="size-10 text-muted-foreground" strokeWidth={1.5} />
                  <p className="text-sm font-semibold">Pick a trip on the left to start checking</p>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-12 text-emerald-500" strokeWidth={1.5} />
                  <p className="text-base font-bold">All caught up</p>
                  <p className="text-xs text-muted-foreground">New screenshots and photos show up here as drivers send them.</p>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}

function QueueCard({ g, now, on, onClick }: { g: Group; now: number; on: boolean; onClick: () => void }) {
  const wait = waitOf(g.oldest, now);
  const t = g.trip;
  const route = t.from || t.to ? `${t.from ?? '—'} ${t.round ? '⇄' : '→'} ${t.to ?? '—'}` : null;
  return (
    <button type="button" onClick={onClick} aria-current={on ? 'true' : undefined}
      className={cn('mb-1.5 flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition',
        on ? 'border-[#FA634E]/60 bg-[#FA634E]/[0.06] ring-1 ring-[#FA634E]/30' : 'border-transparent hover:border-black/[0.08] hover:bg-muted/60 dark:hover:border-white/10')}>
      <div className="relative size-12 shrink-0">
        {g.thumbs[0] ? (
          <img src={resolveFileUrl(g.thumbs[0])} alt="" className="size-12 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10" loading="lazy" />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-lg bg-muted"><ImageIcon className="size-5 text-muted-foreground" /></span>
        )}
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FA634E] px-1 text-[11px] font-bold text-white ring-2 ring-white dark:ring-slate-900">{g.count}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold">{t.customer ?? 'Customer'}</span>
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{t.ref_id}</span>
        </div>
        {route && <p className="truncate text-xs text-muted-foreground">{route}</p>}
        <p className="flex items-center gap-2 truncate text-[11px] text-muted-foreground">
          {t.driver && <span className="inline-flex min-w-0 items-center gap-0.5 truncate"><UserRound className="size-3 shrink-0" />{t.driver}</span>}
          {t.plate && <span className="inline-flex shrink-0 items-center gap-0.5"><Truck className="size-3" />{t.plate}</span>}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold', WAIT_STYLE[wait.tone])} title="Waiting since the oldest one came in">{wait.text}</span>
        <span className="text-[10px] text-muted-foreground">{g.screenshots ? 'screenshots' : 'photos'}</span>
      </div>
    </button>
  );
}
