import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, Copy, Loader2, Plus, ScanText, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { TRIP_LOG_READ_SURE, arriveOnClock, entryRead, isFuture, readForStop, stopOrderClash, stopOrderText, suggestForEntry } from '@mercon/shared-types';
import { Button } from '@/components/ui/button';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import { cn } from '@/lib/utils';
import { extractApiErrorMessage } from '@/lib/api';
import { timeCheckService, type Kind } from '@/services/timeCheckService';
import {
  capital, clockOf, dateOf, departBefore, draftFor, kindOfStop, kindWord, leftOnClock, logSuggestions, longStayMin,
  newStopName, sameRead, stayText, stopName, wallToIso, type CheckStop, type Row,
} from './timeCheckModel';

const KIND_STYLE: Record<Kind, { on: string; tag: string }> = {
  Pickup: { on: 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-200', tag: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  Dropoff: { on: 'border-orange-700 bg-orange-50 text-orange-900 dark:border-orange-400 dark:bg-orange-950/50 dark:text-orange-200', tag: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
};

export interface SavedInfo {
  fromId: string;
  /** "Load 14:20–15:05 · Al Bahah" — said in the page after the next one opens. */
  what: string;
  removed?: boolean;
  /** Save & send: open the WhatsApp share for this send before moving on. */
  send?: boolean;
}

interface Props {
  tripId: string;
  row: Row;
  rows: Row[];
  stops: CheckStop[];
  duty: boolean;
  tz: string;
  noun: string;
  /** "the customer's name", for Save & send. */
  customer: string;
  /** This send can be sent to the customer (it has a photo set). */
  canSend: boolean;
  alreadySent: boolean;
  onSaved: (info: SavedInfo) => Promise<void> | void;
  /** The AI read changed the trip's documents: reload them. */
  onReloaded: () => void;
}

/**
 * One send's check: which stop (or Load / Offload on a duty), the times, Save. Pre-filled from
 * the screenshot read when sure, else the driver's tapped time, else when it was sent — and it
 * says where the times came from. Same save rules as the operator app (DutyReview).
 */
export default function CheckForm({ tripId, row, rows, stops, duty, tz, noun, customer, canSend, alreadySent, onSaved, onReloaded }: Props) {
  const shots = noun === 'screenshot';
  const sg = useMemo(() => logSuggestions(rows.map((r) => r.e), stops).get(row.e.id), [row, rows, stops]);
  const initial = useMemo(() => draftFor(row, rows, stops, duty, sg), [row.e.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [target, setTarget] = useState(initial.target);
  const [arrive, setArriveAt] = useState<string | null>(initial.arrive);
  /** The Arrived a typed clock counts from, and whether its day was picked (shared-types arriveOnClock). */
  const [arriveFrom, setArriveFrom] = useState({ iso: initial.arrive, dayChosen: false });
  const setArrive = (iso: string | null, dayChosen = false) => { setArriveAt(iso); setArriveFrom({ iso, dayChosen }); };
  const [depart, setDepart] = useState<string | null>(initial.depart);
  const [saving, setSaving] = useState<null | 'save' | 'send' | 'remove' | 'same'>(null);
  const [removing, setRemoving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const chosen = !duty && target !== 'new' ? stops.find((st) => st.id === target) ?? null : null;
  const chosenKind: Kind | null = chosen ? kindOfStop(chosen) : null;
  const kindSwapped = !!chosen && chosenKind !== kind;
  const loading = kind === 'Pickup';
  const swapMakesNew = !!chosen && rows.some((r) => r.e.id !== row.e.id && r.stop?.id === chosen.id);
  const usedStops = new Set(rows.filter((r) => r.checked && r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
  const effDepart = loading ? depart : null;
  const departBad = loading && departBefore(arrive, depart);
  const futureTime = isFuture(arrive) ? 'Arrived' : isFuture(effDepart) ? 'Left' : null;
  // This stop against the ones beside it: reached before the truck left the one before (TRP-0707, 27 Dec).
  const orderClash = !duty && chosen && arrive && !(kindSwapped && swapMakesNew)
    ? stopOrderClash(stops.map((st, i) => ({
      ...st, location_name: stopName(st, i),
      ...(st.id === chosen.id ? { stop_type: kind, actual_arrival: arrive, actual_departure: loading ? depart ?? st.actual_departure : arrive } : {}),
    })), [chosen.id])
    : null;
  const orderBad = orderClash && !departBad ? stopOrderText(orderClash, (iso) => `${dateOf(iso, tz)} ${clockOf(iso, tz)}`) : null;
  const longStay = loading ? longStayMin(arrive, depart) : null;

  // What the screenshot says for the chosen stop (normal trip), else the send's own read.
  const stopRead = chosen ? readForStop(row.e.docs, chosen) : null;
  const rd = stopRead ?? (sg ? { arrive_at: sg.arrive_at, depart_at: sg.depart_at } : null);
  const readArrive = rd?.arrive_at && clockOf(rd.arrive_at, tz) !== clockOf(arrive, tz) ? rd.arrive_at : null;
  const readDepart = loading && rd?.depart_at && clockOf(rd.depart_at, tz) !== clockOf(depart, tz) ? rd.depart_at : null;
  const source = aiNote ?? (row.checked && !touched ? 'Checked earlier'
    : rd?.arrive_at && clockOf(rd.arrive_at, tz) === clockOf(arrive, tz) ? 'Read off the screenshot'
      : row.arrive && clockOf(row.arrive, tz) === clockOf(arrive, tz) ? 'As the driver tapped'
        : clockOf(row.e.at, tz) === clockOf(arrive, tz) ? 'When it was sent' : 'Set by you');

  const repeats = rows.slice(0, rows.indexOf(row)).reverse().find((r) => r.checked && r.stop && !r.sameAs) ?? null;
  const looksSame = !!repeats && sameRead(repeats.e, row.e);

  const what = () => `${kindWord(kind)} ${clockOf(arrive, tz)}${effDepart ? `–${clockOf(effDepart, tz)}` : ''}${chosen ? ` · ${stopName(chosen, stops.indexOf(chosen))}` : ''}`;

  const save = async (send = false) => {
    if (!arrive || departBad || futureTime || orderBad || saving) return;
    setSaving(send ? 'send' : 'save');
    try {
      const times = { arrive_at: arrive, ...(effDepart ? { depart_at: effDepart } : {}), needs_check: false };
      const confirmDocs = async (stopId: string) => {
        const docs = row.checked ? row.e.docs.slice(0, 1) : row.e.docs.filter((d) => d.status !== 'Verified');
        for (const [k, d] of docs.entries()) {
          await timeCheckService.confirmStopTime(tripId, stopId, d.id, k === 0 ? { actual_arrival: arrive, ...(effDepart ? { actual_departure: effDepart } : {}) } : {});
        }
      };
      if (!duty) {
        if (chosen && kindSwapped && !swapMakesNew) {
          // Nothing else is on the planned stop: it becomes the kind the screenshot shows.
          if (row.stop) await timeCheckService.logEntryOffStop(tripId, row.e.id);
          await timeCheckService.logEntryToStop(tripId, row.e.id, { action: 'attach', stop_id: chosen.id, stop_type: kind, ...times });
        } else if (chosen && kindSwapped) {
          // Its own stop right after the planned one (not placed by time).
          if (row.stop) await timeCheckService.logEntryOffStop(tripId, row.e.id);
          await timeCheckService.logEntryToStop(tripId, row.e.id, { action: 'new', name: stopName(chosen, stops.indexOf(chosen)), stop_type: kind, after_stop_id: chosen.id, ...times });
        } else if (chosen && row.stop?.id === chosen.id) {
          await confirmDocs(chosen.id);
        } else {
          if (row.stop) await timeCheckService.logEntryOffStop(tripId, row.e.id);
          await timeCheckService.logEntryToStop(tripId, row.e.id, chosen
            ? { action: 'attach', stop_id: chosen.id, ...times }
            : { action: 'new', name: newStopName(row, stops, kind, duty), stop_type: kind, ...times });
        }
      } else {
        const changed = !row.stop || row.kind !== kind || clockOf(row.arrive, tz) !== clockOf(arrive, tz) || clockOf(row.depart, tz) !== clockOf(effDepart, tz);
        if (!row.stop) {
          await timeCheckService.logEntryToStop(tripId, row.e.id, { action: 'new', name: newStopName(row, stops, kind, duty), stop_type: kind, ...times });
        } else if (row.kind !== kind || (row.checked && changed)) {
          await timeCheckService.logEntryOffStop(tripId, row.e.id);
          await timeCheckService.logEntryToStop(tripId, row.e.id, { action: 'new', name: newStopName(row, stops, kind, duty), stop_type: kind, ...times });
        } else if (!row.checked) {
          await confirmDocs(row.stop.id);
        }
      }
      await onSaved({ fromId: row.e.id, what: what(), send });
    } catch (err) {
      toast.error('Could not save', { description: extractApiErrorMessage(err) });
    } finally {
      setSaving(null);
    }
  };

  const markSame = async () => {
    if (!repeats?.stop || saving) return;
    setSaving('same');
    try {
      if (row.stop) await timeCheckService.logEntryOffStop(tripId, row.e.id);
      await timeCheckService.logEntryToStop(tripId, row.e.id, {
        action: 'attach', stop_id: repeats.stop.id,
        ...(repeats.arrive ? { arrive_at: repeats.arrive } : {}), ...(repeats.depart ? { depart_at: repeats.depart } : {}), needs_check: false,
      });
      await onSaved({ fromId: row.e.id, what: `Marked as a repeat of #${repeats.n}` });
    } catch (err) {
      toast.error('Could not save', { description: extractApiErrorMessage(err) });
    } finally {
      setSaving(null);
    }
  };

  /** To Recently deleted. On a normal trip the stop stays; a duty's load / offload stop goes with it. */
  const remove = async () => {
    if (!removing) { setRemoving(true); return; }
    setSaving('remove');
    try {
      if (row.stop) await timeCheckService.logEntryOffStop(tripId, row.e.id, { keepStop: !duty });
      for (const d of row.e.docs) await timeCheckService.deleteTripPhoto(tripId, d.id);
      await onSaved({ fromId: row.e.id, what: `${capital(noun)} #${row.n} removed — it is in Recently deleted`, removed: true });
    } catch (err) {
      toast.error('Could not remove', { description: extractApiErrorMessage(err) });
    } finally {
      setSaving(null);
      setRemoving(false);
    }
  };

  const aiRead = async () => {
    setAiBusy(true);
    setAiNote(null);
    try {
      const r = await timeCheckService.readEntry(tripId, row.e.id);
      const docs = row.e.docs.map((d) => ({ ...d, ai_extracted_json: { ...((d.ai_extracted_json as object) ?? {}), read: r.docs.find((x) => x.id === d.id)?.read ?? null } }));
      let stop = chosen;
      if (!duty && !row.stop) {
        const onOther = new Set(rows.filter((x) => x.stop && x.e.id !== row.e.id).map((x) => x.stop!.id));
        const sgNow = suggestForEntry({ docs, place: row.e.place, stop_id: null }, stops, { taken: onOther });
        if (sgNow?.stop_id) {
          stop = stops.find((x) => x.id === sgNow.stop_id) ?? stop;
          setTarget(sgNow.stop_id);
          if (stop) setKind(kindOfStop(stop));
        }
      }
      const whole = entryRead(docs);
      const line = whole?.stops.find((x) => x.arrive_at || x.depart_at);
      const t = stop ? readForStop(docs, stop) : line ? { arrive_at: line.arrive_at ?? null, depart_at: line.depart_at ?? null, confidence: whole!.confidence } : null;
      if (t?.arrive_at || t?.depart_at) {
        setArrive((t.arrive_at ?? t.depart_at)!);
        setDepart(t.depart_at ?? null);
        setTouched(true);
        setAiNote(t.confidence >= TRIP_LOG_READ_SURE ? 'Read by AI — check and save' : 'Read by AI, not sure — check the times');
      } else {
        setAiNote('AI found no times on this screenshot');
      }
      onReloaded();
    } catch (err) {
      setAiNote(extractApiErrorMessage(err));
    } finally {
      setAiBusy(false);
    }
  };

  // ⌘/Ctrl + Enter saves; L / O switch Load / Offload when not typing.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((ev.target as HTMLElement)?.tagName ?? '');
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { ev.preventDefault(); void save(); return; }
      if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === 'l' || ev.key === 'L') setKind('Pickup');
      if (ev.key === 'o' || ev.key === 'O') setKind('Dropoff');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const setTime = (which: 'arrive' | 'depart', part: 'date' | 'clock', value: string) => {
    if (!value) return;
    setTouched(true);
    setAiNote(null);
    if (which === 'arrive') {
      const base = arrive ?? row.e.at;
      if (part === 'date') setArrive(wallToIso(value, clockOf(base, tz), tz), true);
      // Never on a day after the send: sent 01:08, 22:36 is the night before (TRP-0586).
      else setArriveAt(arriveOnClock(arriveFrom.iso ?? row.e.at, value, row.e.at, tz, arriveFrom.dayChosen));
    } else {
      const base = depart ?? arrive ?? row.e.at;
      if (part === 'date') setDepart(wallToIso(value, clockOf(base, tz), tz));
      // Earlier than Arrived means past midnight: the next day.
      else setDepart(leftOnClock(arrive ?? row.e.at, value, tz, depart));
    }
  };

  const busy = !!saving;
  const plannedStops = !duty;

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {looksSame && repeats && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <Copy className="size-4 shrink-0" />
            <span className="flex-1">Looks like a repeat of #{repeats.n} ({repeats.kind ? kindWord(repeats.kind) : 'stop'} {clockOf(repeats.arrive, tz)}).</span>
            <Button size="sm" variant="outline" className="h-7 rounded-lg text-xs" disabled={busy} onClick={() => void markSame()}>
              {saving === 'same' ? <Loader2 className="size-3.5 animate-spin" /> : null} Mark as repeat
            </Button>
          </div>
        )}

        {/* Which stop (normal trip) */}
        {plannedStops && (
          <section>
            <SectionLabel>Which stop is this?</SectionLabel>
            <div role="radiogroup" className="grid gap-1.5">
              {stops.map((st, i) => {
                const k = kindOfStop(st);
                const on = target === st.id;
                return (
                  <button key={st.id} type="button" role="radio" aria-checked={on}
                    onClick={() => { setTarget(st.id); setKind(k); }}
                    className={cn('flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition',
                      on ? KIND_STYLE[k].on : 'border-black/[0.08] hover:border-black/20 hover:bg-muted/50 dark:border-white/10')}>
                    <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', on ? 'bg-white/70 dark:bg-black/30' : 'bg-muted')}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{stopName(st, i)}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {kindWord(k)}{(st.leg_index ?? 0) === 1 ? ' · return' : ''}
                        {st.actual_arrival ? ` · ${clockOf(st.actual_arrival, tz)}` : ''}
                      </span>
                    </span>
                    {usedStops.has(st.id) && <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"><Check className="size-3" /> used</span>}
                    {on && <Check className="size-4 shrink-0" />}
                  </button>
                );
              })}
              <button type="button" role="radio" aria-checked={target === 'new'} onClick={() => setTarget('new')}
                className={cn('flex items-center gap-2.5 rounded-xl border border-dashed px-3 py-2 text-left text-sm font-semibold transition',
                  target === 'new' ? 'border-foreground bg-muted' : 'border-black/15 text-muted-foreground hover:bg-muted/50 dark:border-white/15')}>
                <Plus className="size-4" /> New stop {row.e.place ? <span className="font-normal">· near {row.e.place}</span> : null}
              </button>
            </div>
          </section>
        )}

        {/* Load / Offload */}
        <section>
          <SectionLabel hint="L / O">{duty ? 'Loading or offloading?' : 'What happened there'}</SectionLabel>
          <div role="radiogroup" className="grid grid-cols-2 gap-2">
            {(['Pickup', 'Dropoff'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={cn('h-10 rounded-xl border text-sm font-bold transition', kind === k ? KIND_STYLE[k].on : 'border-black/[0.08] text-muted-foreground hover:bg-muted/50 dark:border-white/10')}>
                {kindWord(k)}
              </button>
            ))}
          </div>
          {kindSwapped && chosen && (
            <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              {swapMakesNew
                ? `Planned as ${kindWord(chosenKind!)} and already used — saved as a new ${kindWord(kind)} stop right after it.`
                : `Planned as ${kindWord(chosenKind!)} — this stop becomes ${kindWord(kind)}.`}
            </p>
          )}
        </section>

        {/* Times */}
        <section>
          <SectionLabel>Times</SectionLabel>
          <div className="grid gap-2">
            <TimeField label="Arrived" iso={arrive} tz={tz} onDate={(v) => setTime('arrive', 'date', v)} onClock={(v) => setTime('arrive', 'clock', v)}
              read={readArrive} onUseRead={() => { setArrive(readArrive); setTouched(true); }} />
            {loading && (
              <TimeField label="Left" iso={depart} tz={tz} invalid={departBad}
                onDate={(v) => setTime('depart', 'date', v)} onClock={(v) => setTime('depart', 'clock', v)}
                onAdd={() => setDepart(arrive)}
                read={readDepart} onUseRead={() => { setDepart(readDepart); setTouched(true); }} />
            )}
          </div>
          <p className={cn('mt-1.5 flex items-center gap-1 text-[11px]', aiNote ? 'text-indigo-700 dark:text-indigo-300' : 'text-muted-foreground')}>
            {aiNote ? <Sparkles className="size-3" /> : source === 'Read off the screenshot' ? <ScanText className="size-3" /> : null}
            {source}
          </p>
          {futureTime && <Warn tone="red">{futureTime} is in the future. Check the day.</Warn>}
          {orderBad && <Warn tone="red">{orderBad}</Warn>}
          {departBad && <Warn tone="red">Left is before Arrived — fix one of the two.</Warn>}
          {!departBad && longStay != null && <Warn tone="amber">Left is {stayText(longStay)} after Arrived — check the day.</Warn>}
        </section>

        {/* Tools */}
        <section className="flex flex-wrap gap-2">
          {shots && (
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg border-indigo-200 text-xs text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300" disabled={aiBusy} onClick={() => void aiRead()}>
              {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {aiBusy ? 'Reading…' : 'Read times (AI)'}
            </Button>
          )}
          <Button type="button" variant={removing ? 'destructive' : 'outline'} size="sm" className={cn('h-8 rounded-lg text-xs', !removing && 'text-rose-700 hover:bg-rose-50 dark:text-rose-300')}
            disabled={busy && saving !== 'remove'} onClick={() => void remove()} onBlur={() => setRemoving(false)}>
            {saving === 'remove' ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            {removing ? `Click again to remove this ${noun}` : 'Remove'}
          </Button>
        </section>
      </div>

      {/* Save */}
      <div className="space-y-2 border-t border-black/[0.06] p-3 dark:border-white/10">
        <Button type="button" className="h-11 w-full rounded-xl bg-[#1c1b1c] text-sm font-bold text-white hover:bg-black dark:bg-white dark:text-black dark:hover:bg-white/90"
          disabled={busy || !arrive || departBad || !!futureTime || !!orderBad} onClick={() => void save()}>
          {saving === 'save' ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" strokeWidth={3} />}
          {saving === 'save' ? 'Saving…' : row.checked ? 'Save changes' : 'Times are right · Save'}
          <kbd className="ml-1 hidden rounded border border-white/25 px-1.5 text-[10px] font-medium text-white/70 sm:inline dark:border-black/20 dark:text-black/60">Ctrl ↵</kbd>
        </Button>
        {canSend && (
          <Button type="button" className={cn('h-10 w-full rounded-xl text-sm font-semibold', alreadySent ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[#25D366] text-white hover:bg-[#1ebe5b]')}
            disabled={busy || !arrive || departBad || !!futureTime || !!orderBad} onClick={() => void save(true)}>
            {saving === 'send' ? <Loader2 className="size-4 animate-spin" /> : <WhatsAppIcon className="size-4" />}
            {alreadySent ? `Save & send again to ${customer}` : `Save & send to ${customer}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function SectionLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <p className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
      {hint && <kbd className="rounded border px-1.5 text-[10px] font-medium normal-case tracking-normal">{hint}</kbd>}
    </p>
  );
}

function Warn({ tone, children }: { tone: 'red' | 'amber'; children: React.ReactNode }) {
  return (
    <p className={cn('mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium',
      tone === 'red' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300')}>
      <TriangleAlert className="size-3.5 shrink-0" /> {children}
    </p>
  );
}

function TimeField({ label, iso, tz, invalid, read, onDate, onClock, onAdd, onUseRead }: {
  label: string; iso: string | null; tz: string; invalid?: boolean; read: string | null;
  onDate: (v: string) => void; onClock: (v: string) => void; onAdd?: () => void; onUseRead: () => void;
}) {
  const field = 'h-10 rounded-lg border border-input bg-background px-2.5 text-sm font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[#FA634E]/40';
  return (
    <div className={cn('rounded-xl border p-2.5', invalid ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20' : 'border-black/[0.08] dark:border-white/10')}>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      {iso ? (
        <div className="flex gap-1.5">
          <input type="time" aria-label={`${label} time`} value={clockOf(iso, tz)} onChange={(e) => onClock(e.target.value)} className={cn(field, 'w-[138px] shrink-0 text-base')} />
          <input type="date" aria-label={`${label} day`} value={dateOf(iso, tz)} onChange={(e) => onDate(e.target.value)} className={cn(field, 'min-w-0 flex-1 font-medium text-muted-foreground')} />
        </div>
      ) : (
        <button type="button" onClick={onAdd} className="flex h-10 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-muted/50">
          <Plus className="size-4" /> Add {label.toLowerCase()} time
        </button>
      )}
      {read && (
        <button type="button" onClick={onUseRead} className="mt-1.5 flex w-full items-center gap-1.5 rounded-lg bg-blue-50 px-2 py-1 text-left text-[11px] text-blue-800 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-200">
          <ScanText className="size-3.5" /> Screenshot says <strong>{clockOf(read, tz)}</strong>
          <span className="ml-auto font-bold">Use</span>
        </button>
      )}
    </div>
  );
}
