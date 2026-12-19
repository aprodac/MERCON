import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Check, CheckCircle2, ChevronLeft, CircleCheck, ExternalLink, ImagePlus, Loader2, Plus, Sparkles, Truck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { extractApiErrorMessage } from '@/lib/api';
import { formatInDeploymentTz } from '@/lib/datetime';
import { usePermissions } from '@/hooks/usePermissions';
import { tripService } from '@/services/tripService';
import { timeCheckService } from '@/services/timeCheckService';
import { operatorInboxService, type DriverUpdate } from '@/services/operatorInboxService';
import { ShareUpdateDialog } from '@/components/dashboard/inbox/ShareUpdateDialog';
import ShotViewer from './ShotViewer';
import CheckForm, { type SavedInfo } from './CheckForm';
import { capital, dutyOf, nextOpen, nounOf, rowsOf, sortedStops, type CheckTrip, type Group, type Row } from './timeCheckModel';

/** The photo set (WhatsApp share) for one send: keyed `log:<entry>`, else found by its photos. */
function updateForEntry(updates: DriverUpdate[], row: Row | null): DriverUpdate | null {
  if (!row) return null;
  const ids = new Set(row.e.docs.map((d) => d.id));
  return updates.find((u) => u.key === `log:${row.e.id}`) ?? updates.find((u) => u.items.some((m) => ids.has(m.id))) ?? null;
}

interface Props {
  tripId: string;
  group: Group | null;
  tz: string;
  /** The trip to offer once this one is all checked. */
  nextTrip: Group | null;
  onOpenTrip: (tripId: string) => void;
  /** Small screens: back to the list. */
  onBack: () => void;
}

/**
 * One trip's check, send after send: the screenshot big on the left, the stop and times on the
 * right. After each save the next send still to check opens by itself; after the last one the
 * page offers the next trip (one click — it never jumps trip to trip on its own).
 */
export default function TripCheckPanel({ tripId, group, tz, nextTrip, onOpenTrip, onBack }: Props) {
  const queryClient = useQueryClient();
  const { userRole, isSuperAdmin } = usePermissions();
  const isAdmin = isSuperAdmin || userRole === 'Admin';

  const tripQ = useQuery({
    queryKey: ['time-check-trip', tripId],
    queryFn: () => tripService.getById(tripId),
    refetchInterval: 30_000,
  });
  const updatesQ = useQuery({
    queryKey: ['operator-inbox', 'trip-driver-updates', tripId],
    queryFn: () => operatorInboxService.getTripDriverUpdates(tripId),
  });

  const trip = tripQ.data as (CheckTrip & { customer?: { name?: string } | null; driver?: { first_name: string; last_name: string } | null; vehicle?: { plate_number: string } | null; status?: string }) | undefined;
  const stops = useMemo(() => (trip ? sortedStops(trip) : []), [trip]);
  const rows = useMemo(() => (trip ? rowsOf(trip, stops) : []), [trip, stops]);
  const duty = trip ? dutyOf(trip) : null;
  const noun = trip ? nounOf(trip) : 'screenshot';
  const todo = rows.filter((r) => !r.checked);

  const [currentId, setCurrentId] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; removed?: boolean } | null>(null);
  const [sharing, setSharing] = useState<{ update: DriverUpdate; fromId: string } | null>(null);
  const [filling, setFilling] = useState(false);
  const [fillNote, setFillNote] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState(false);
  const [addingSend, setAddingSend] = useState(false);
  const newSendPicker = useRef<HTMLInputElement>(null);

  // Open on the first one still to check (or the first send when all are checked).
  useEffect(() => {
    if (!rows.length) return;
    if (!currentId || !rows.some((r) => r.e.id === currentId)) setCurrentId((nextOpen(rows, null) ?? rows[0]).e.id);
  }, [rows, currentId]);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);

  const row = rows.find((r) => r.e.id === currentId) ?? null;
  const idx = row ? rows.indexOf(row) : -1;
  const allDone = rows.length > 0 && todo.length === 0;
  const [reviewing, setReviewing] = useState(false);

  const go = (d: -1 | 1) => {
    const r = rows[idx + d];
    if (r) { setCurrentId(r.e.id); setReviewing(true); }
  };

  // ← / → between sends when not typing.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((ev.target as HTMLElement)?.tagName ?? '') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(-1); }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); go(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['times-to-check'] });
    void queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
    void queryClient.invalidateQueries({ queryKey: ['documents', 'Trip', tripId] });
  };

  /** After a save: reload the trip, then open the next one still to check (after it, then earlier ones). */
  const advance = async (fromId: string, text: string, removed?: boolean) => {
    const fresh = await tripQ.refetch();
    refreshAll();
    const t = fresh.data as CheckTrip | undefined;
    const freshRows = t ? rowsOf(t, sortedStops(t)) : rows;
    const next = nextOpen(freshRows, fromId);
    setNote({ text, removed });
    if (next) setCurrentId(next.e.id);
    else if (!freshRows.some((r) => r.e.id === fromId)) setCurrentId(freshRows[0]?.e.id ?? null);
    setReviewing(false);
  };

  const onSaved = async (info: SavedInfo) => {
    const text = info.removed ? info.what : `#${rows.find((r) => r.e.id === info.fromId)?.n ?? ''} saved · ${info.what}`;
    if (info.send) {
      const up = await updatesQ.refetch();
      const u = updateForEntry(up.data?.updates ?? [], row);
      if (u) {
        setNote({ text });
        setSharing({ update: u, fromId: info.fromId });
        return;
      }
    }
    await advance(info.fromId, text, info.removed);
  };

  const fill = async () => {
    setFilling(true);
    setFillNote(null);
    try {
      const r = await timeCheckService.autoCheck(tripId);
      const parts: string[] = [];
      if (r.checked) parts.push(`${r.checked} filled`);
      if (r.unsure) parts.push(`${r.unsure} read but not sure — times filled in, check them`);
      if (r.no_times) parts.push(`${r.no_times} show no time`);
      if (r.failed) parts.push(`AI couldn’t read ${r.failed}${r.error ? `: ${r.error}` : ''}`);
      setFillNote(!r.reader ? 'Screenshot reading isn’t set up on this server.'
        : parts.length ? `${parts.join(' · ')}${r.checked && !r.left ? ' · all done' : ''}`
          : 'Nothing to read: every screenshot is already checked.');
      await tripQ.refetch();
      refreshAll();
    } catch (err) {
      setFillNote(extractApiErrorMessage(err));
    } finally {
      setFilling(false);
    }
  };

  /** Delete one picture (to Recently deleted). The last picture of a send takes the send with it. */
  const removePicture = async (docId: string): Promise<boolean> => {
    if (!row || !trip) return false;
    const whole = row.e.docs.length <= 1;
    try {
      if (whole) {
        // Same as the form's Remove: on a normal trip the stop and its times stay.
        if (row.stop) await timeCheckService.logEntryOffStop(trip.id, row.e.id, { keepStop: !duty });
        await timeCheckService.deleteTripPhoto(trip.id, docId);
        await advance(row.e.id, `${capital(noun)} #${row.n} deleted — it is in Recently deleted`, true);
      } else {
        await timeCheckService.deleteTripPhoto(trip.id, docId);
        await tripQ.refetch();
        refreshAll();
        setNote({ text: `Picture deleted from #${row.n} — it is in Recently deleted`, removed: true });
      }
      return true;
    } catch (err) {
      toast.error('Could not delete', { description: extractApiErrorMessage(err) });
      return false;
    }
  };

  /** Add pictures to the send on show. */
  const addPictures = async (files: File[]) => {
    if (!row || !trip) return;
    try {
      await timeCheckService.addPictures(trip.id, files, row.e.id);
      await tripQ.refetch();
      refreshAll();
      setNote({ text: `${files.length} picture${files.length === 1 ? '' : 's'} added to #${row.n}` });
    } catch (err) {
      toast.error('Could not add the picture', { description: extractApiErrorMessage(err) });
    }
  };

  /** A send of the office's own (on no stop yet): opens it to check. */
  const addSend = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (newSendPicker.current) newSendPicker.current.value = '';
    if (!files.length || !trip) return;
    setAddingSend(true);
    try {
      const id = await timeCheckService.addPictures(trip.id, files, 'new');
      await tripQ.refetch();
      refreshAll();
      setCurrentId(id);
      setReviewing(true);
      setNote({ text: `New ${noun} added — set its stop and times` });
    } catch (err) {
      toast.error(`Could not add the ${noun}`, { description: extractApiErrorMessage(err) });
    } finally {
      setAddingSend(false);
    }
  };

  const dismiss = async () => {
    setDismissing(true);
    try {
      const n = await timeCheckService.dismissTrip(tripId);
      toast.success(`${n} marked as checked`);
      await tripQ.refetch();
      refreshAll();
    } catch (err) {
      toast.error('Could not mark them checked', { description: extractApiErrorMessage(err) });
    } finally {
      setDismissing(false);
    }
  };

  if (tripQ.isLoading) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" /> Loading the trip…</div>;
  }
  if (tripQ.isError || !trip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        Could not load this trip. <Button variant="outline" size="sm" onClick={() => void tripQ.refetch()}>Try again</Button>
      </div>
    );
  }

  const customer = trip.customer?.name?.trim() || group?.trip.customer || 'the customer';
  const driver = trip.driver ? `${trip.driver.first_name} ${trip.driver.last_name}`.trim() : group?.trip.driver;
  const plate = trip.vehicle?.plate_number ?? group?.trip.plate;
  const route = group?.trip.from || group?.trip.to ? `${group?.trip.from ?? '—'} ${group?.trip.round ? '⇄' : '→'} ${group?.trip.to ?? '—'}` : null;
  const upd = updateForEntry(updatesQ.data?.updates ?? [], row);
  const sentAlready = !!upd && (upd.unsent_count === 0 || !!upd.marked_read);
  const fmt = (iso: string) => formatInDeploymentTz(iso, tz, 'EEE d MMM, HH:mm');
  const showDone = allDone && !reviewing;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <input ref={newSendPicker} type="file" accept="image/*" multiple hidden onChange={(e) => void addSend(e.target.files)} />
      {/* Trip header */}
      <div className="rounded-2xl border border-black/[0.06] bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" onClick={onBack} className="-ml-1 flex size-8 items-center justify-center rounded-lg hover:bg-muted lg:hidden" aria-label="Back to the list">
            <ChevronLeft className="size-5" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold tracking-tight">{customer}</span>
              <Link to={`/trips/${trip.id}`} className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold hover:bg-muted/70">
                {trip.ref_id} <ExternalLink className="size-3" />
              </Link>
              {duty && <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800 dark:bg-violet-950/50 dark:text-violet-300">{duty} hours duty</span>}
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">{capital(noun)}s</span>
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              {route && <span>{route}</span>}
              {driver && <span className="inline-flex items-center gap-1"><UserRound className="size-3" />{driver}</span>}
              {plate && <span className="inline-flex items-center gap-1"><Truck className="size-3" />{plate}</span>}
            </p>
          </div>
          {noun === 'screenshot' && todo.length > 0 && (
            <Button variant="outline" size="sm" className="h-8 rounded-lg border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300" disabled={filling} onClick={() => void fill()}
              title="Read every screenshot with AI and save the times it is sure of">
              {filling ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {filling ? 'Reading…' : 'Fill with AI'}
            </Button>
          )}
        </div>
        {fillNote && <p className="mt-2 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200">{fillNote}</p>}

        {/* Every send as a box: ✓ checked, filled = open now, outlined = to check. */}
        {rows.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {rows.map((r) => {
              const on = r.e.id === currentId && !showDone;
              return (
                <button key={r.e.id} type="button" onClick={() => { setCurrentId(r.e.id); setReviewing(true); }}
                  aria-label={`${capital(noun)} ${r.n}${r.checked ? ', checked' : ', to check'}`} aria-current={on ? 'step' : undefined}
                  className={cn('flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-lg border px-1.5 text-xs font-bold tabular-nums transition',
                    on ? 'border-[#1c1b1c] bg-[#1c1b1c] text-white dark:border-white dark:bg-white dark:text-black'
                      : r.checked ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300')}>
                  {r.checked && !on && <Check className="size-3" strokeWidth={3} />}{r.n}
                </button>
              );
            })}
            <span className={cn('ml-1 text-xs font-semibold', todo.length ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}>
              {todo.length ? `${todo.length} left` : 'All checked'}
            </span>
            <button type="button" onClick={() => newSendPicker.current?.click()} disabled={addingSend}
              title={`Add a ${noun} the driver didn’t send`}
              className="ml-1 inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-black/20 px-2 text-xs font-semibold text-muted-foreground transition hover:bg-muted dark:border-white/20">
              {addingSend ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add {noun}
            </button>
            <div className="ml-auto hidden h-1.5 w-40 overflow-hidden rounded-full bg-amber-100 sm:block dark:bg-amber-950/50" aria-hidden>
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${((rows.length - todo.length) / rows.length) * 100}%` }} />
            </div>
          </div>
        )}
        {note && (
          <p role="status" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <CircleCheck className="size-3.5" /> {note.text}{todo.length ? ` · ${todo.length} left` : ' · all checked'}
          </p>
        )}
      </div>

      {/* Body */}
      {rows.length === 0 ? (
        <EmptyCard>
          <p className="font-semibold">No {noun}s on this trip’s log.</p>
          <p className="max-w-md text-center text-xs text-muted-foreground">
            {group?.count ? `${group.count} send${group.count === 1 ? '' : 's'} still show as to check, but none is on the trip log (sent before it, or on no stop). Check them on the trip page.` : 'The driver hasn’t sent anything yet.'}
          </p>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm"><Link to={`/trips/${trip.id}`}>Open the trip</Link></Button>
            <Button variant="outline" size="sm" disabled={addingSend} onClick={() => newSendPicker.current?.click()}>
              {addingSend ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />} Add a {noun}
            </Button>
            {isAdmin && !!group?.count && (
              <Button size="sm" variant="secondary" disabled={dismissing} onClick={() => void dismiss()}>
                {dismissing && <Loader2 className="size-3.5 animate-spin" />} Mark all as checked
              </Button>
            )}
          </div>
        </EmptyCard>
      ) : showDone ? (
        <EmptyCard>
          <CheckCircle2 className="size-12 text-emerald-500" strokeWidth={1.5} />
          <p className="text-lg font-bold">All {rows.length} {noun}{rows.length === 1 ? '' : 's'} checked</p>
          <p className="text-xs text-muted-foreground">{customer} · {trip.ref_id}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {nextTrip ? (
              <Button className="h-10 rounded-xl bg-[#1c1b1c] px-4 font-semibold text-white hover:bg-black dark:bg-white dark:text-black" onClick={() => onOpenTrip(nextTrip.tripId)}>
                Next: {nextTrip.trip.customer ?? 'Trip'} {nextTrip.trip.ref_id} · {nextTrip.count} <ArrowRight className="size-4" />
              </Button>
            ) : <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Nothing else is waiting. 🎉</p>}
            <Button variant="outline" className="h-10 rounded-xl" onClick={() => setReviewing(true)}>Review this trip</Button>
          </div>
        </EmptyCard>
      ) : row ? (
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
          <ShotViewer
            row={row}
            noun={noun}
            total={rows.length}
            sentLabel={`Sent ${fmt(row.e.at)}${row.e.place ? ` · near ${row.e.place}` : ''}${row.checked ? ' · checked' : ''}${row.e.docs.length > 1 ? ` · ${row.e.docs.length} pictures` : ''}`}
            onPrev={idx > 0 ? () => go(-1) : undefined}
            onNext={idx < rows.length - 1 ? () => go(1) : undefined}
            onRemovePicture={removePicture}
            onAddPictures={addPictures}
          />
          <CheckForm
            key={row.e.id}
            tripId={trip.id}
            row={row}
            rows={rows}
            stops={stops}
            duty={!!duty}
            tz={tz}
            noun={noun}
            customer={customer}
            canSend={!!upd}
            alreadySent={sentAlready}
            onSaved={onSaved}
            onReloaded={() => { void tripQ.refetch(); }}
          />
        </div>
      ) : null}

      {sharing && (
        <ShareUpdateDialog
          update={sharing.update}
          apiAvailable={!!updatesQ.data?.whatsapp_api_available}
          onClose={() => {
            const from = sharing.fromId;
            setSharing(null);
            void updatesQ.refetch();
            void advance(from, note?.text ?? 'Saved');
          }}
        />
      )}
    </div>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-black/[0.06] bg-white p-6 shadow-sm dark:border-white/10 dark:bg-slate-900">
      {children}
    </div>
  );
}
