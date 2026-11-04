/**
 * Checking a customer-app trip's screenshots — one flow for every trip (owner, 4 Nov:
 * "don't make it different for 10 / 12 hours and the others, everything one way").
 * A normal trip picks which of its stops each screenshot is for; a duty has no stop
 * list, so it picks Load or Offload. "Fill from screenshots" does all of it in one
 * tap from the Gemini reads (POST /trips/:id/log/auto-check). It replaces the old
 * all-stops "Check times" table on customer-app trips.
 *
 * A 10 / 12 hours duty ("local", RUH>>>RUH) on the Stops tab. The truck loads and
 * offloads as often as the customer needs, so there is no stop list to build: the
 * driver sends a screenshot each time (driver app ExternalTripScreen › DutyView).
 *
 * The office sees the hours used against 10 / 12, and the driver's screenshots as a
 * timeline. Checking one is: look at the screenshot, Load or Offload, the time,
 * Save — and the next one opens (DutyReview). No "Make stop", no "which stop".
 *
 * Client voice notes 1–2 Nov (6939, 6957, 7086): on local trips "Make stop" /
 * "Edit time" then "Time to confirm" elsewhere was confusing, "no rhythm".
 *
 * Under the hood each checked screenshot is still a stop ("Riyadh load 2"), made
 * with the existing log-entry endpoints, so invoices, the customer status message
 * and every report keep reading stops as before.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, ScrollView, Alert } from 'react-native';
import { Check, ChevronLeft, ChevronRight, CircleCheck, Clock3, Copy, MapPin, Plus, ScanText, Sparkles, Trash2 } from 'lucide-react-native';
import { TRIP_LOG_READ_SURE, isoToWall, readForStop, type TripLogSuggestion } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { operatorService, type OperatorTripDetail, type TripPhase } from '../../../../lib/operator';
import { ZoomableImage } from '../../../../components/ZoomableImage';
import { dutyOf, sortedStops, stopName, type Formatters, type Stop } from '../tripDetailsModel';
import { driverLogOf, logSuggestions, type LogEntry } from './DriverLog';
import { Card, INK, MUTED, tap } from './parts';
import { TimeWheel } from './TimeWheel';

const GREEN = '#15803D';
const TODO = '#B54708';
const RED = '#B42318';
const AI = '#4338CA';
const LOAD_C = { fg: '#1D4ED8', bg: '#EFF4FF' };
const OFF_C = { fg: '#7A2E0E', bg: '#FEF0E7' };

type Kind = 'Pickup' | 'Dropoff';

export { dutyOf } from '../tripDetailsModel';

const isChecked = (e: LogEntry) => !!e.stop_id && e.docs.every((d) => d.status === 'Verified');
const kindWord = (k: Kind) => (k === 'Pickup' ? 'Load' : 'Offload');
const span = (min: number) => {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
};

/** Each send with what it stands for: Load / Offload and its times (its stop's once on one). */
interface Row {
  e: LogEntry; n: number; stop: Stop | null; checked: boolean; kind: Kind | null; arrive: string | null; depart: string | null;
  /** The stop's name (a normal trip's rows say where: "Al Bahah"). */
  place: string | null;
  /** The driver sent the same thing again: the number of the earlier send on the same stop. */
  sameAs: number | null;
}

function rowsOf(trip: OperatorTripDetail, stops: Stop[]): Row[] {
  const firstOnStop = new Map<string, number>();
  return driverLogOf(trip).map((e, i) => {
    const stop = e.stop_id ? stops.find((s) => s.id === e.stop_id) ?? null : null;
    const earlier = stop ? firstOnStop.get(stop.id) ?? null : null;
    if (stop && earlier == null) firstOnStop.set(stop.id, i + 1);
    return {
      e, n: i + 1, stop, checked: isChecked(e),
      kind: stop ? (stop.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff') : null,
      arrive: stop?.actual_arrival ?? null,
      depart: stop?.stop_type === 'Pickup' ? stop?.actual_departure ?? null : null,
      sameAs: earlier,
      place: stop ? stopName(stop, stops.indexOf(stop)) : null,
    };
  });
}

/** Duty start: the first arrival or send. End: the trip's end, else the last time seen, else now. */
function dutyClock(trip: OperatorTripDetail, stops: Stop[], rows: Row[], phase: TripPhase) {
  const times = (xs: (string | null | undefined)[]) => xs.map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite);
  const starts = times([trip.actual_start, ...stops.map((s) => s.actual_arrival), ...rows.map((r) => r.e.at)]);
  if (!starts.length) return null;
  const start = Math.min(...starts);
  const ended = phase === 'done' || phase === 'cancelled';
  const ends = times([trip.actual_end, ...stops.flatMap((s) => [s.actual_arrival, s.actual_departure]), ...rows.map((r) => r.e.at)]);
  const end = trip.actual_end ? Date.parse(trip.actual_end) : ended ? Math.max(...ends) : Date.now();
  return { start, end, ended, minutes: (end - start) / 60_000 };
}

export function DutyTimeline({ trip, phase, f, tz, onDone, openReview = false, onEditEnd, reviewAsk }: {
  trip: OperatorTripDetail;
  phase: TripPhase;
  f: Formatters;
  tz: string;
  onDone: () => void;
  /** Opened from a "screenshots to check" notification: start checking straight away. */
  openReview?: boolean;
  /** Change when a finished duty ended. */
  onEditEnd?: () => void;
  /** "Check times" asked from elsewhere (a stop, a photo): open on that stop's first send. */
  reviewAsk?: { stop: string | null; at: number } | null;
}) {
  const duty = dutyOf(trip);
  const hours = duty ?? 12;
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const rows = useMemo(() => rowsOf(trip, stops), [trip, stops]);
  const clock = dutyClock(trip, stops, rows, phase);
  const todo = rows.filter((r) => !r.checked);
  // The review queue: the tapped one first, then every unchecked one after it in time.
  const [queue, setQueue] = useState<string[] | null>(() => {
    const ids = todo.map((r) => r.e.id);
    return openReview && ids.length ? ids : null;
  });
  const startReview = (firstId?: string) => {
    tap();
    const rest = todo.map((r) => r.e.id).filter((id) => id !== firstId);
    setQueue(firstId ? [firstId, ...rest] : rest);
  };
  const [askSeen, setAskSeen] = useState<number | null>(null);
  if (reviewAsk && reviewAsk.at !== askSeen) {
    setAskSeen(reviewAsk.at);
    const first = rows.find((r) => r.stop?.id === reviewAsk.stop && !r.checked) ?? rows.find((r) => r.stop?.id === reviewAsk.stop) ?? todo[0] ?? rows[0];
    if (first) setQueue([first.e.id, ...todo.map((r) => r.e.id).filter((x) => x !== first.e.id)]);
  }

  // "Fill from screenshots": Gemini reads → every sure stop time saved as checked, in one tap.
  const [filling, setFilling] = useState(false);
  const [filled, setFilled] = useState<string | null>(null);
  const fill = async () => {
    tap();
    setFilling(true);
    setFilled(null);
    try {
      const r = await operatorService.autoCheckTripLog(trip.id);
      setFilled(
        r.checked
          ? `${r.checked} filled from the screenshots${r.left ? ` · ${r.left} left for you to check` : ' · all done'}`
          : r.reader ? 'Couldn’t read sure times off these screenshots — check them one by one.' : 'Screenshot reading isn’t set up on this server.',
      );
      onDone();
    } catch (err) {
      setFilled(getApiErrorMessage(err));
    } finally {
      setFilling(false);
    }
  };

  const used = clock?.minutes ?? 0;
  const over = used - hours * 60;
  const pct = Math.min(1, used / (hours * 60));

  return (
    <>
      {/* Hours used against the duty — what the customer is billed on. */}
      {duty ? (
      <Card style={{ paddingVertical: 14, marginBottom: 12 }}>
        <View style={s.meterHead}>
          <Text style={s.dutyLabel}>{hours} HOURS DUTY</Text>
          {clock ? <Text style={[s.meterState, { color: over > 0 ? RED : clock.ended ? GREEN : '#1D4ED8' }]}>{over > 0 ? `${span(over)} over` : clock.ended ? 'Finished' : 'Running'}</Text> : null}
        </View>
        {clock ? (
          <>
            <Text style={s.used}>
              <Text style={[s.usedBig, over > 0 && { color: RED }]}>{span(used)}</Text>
              <Text style={s.usedOf}>  of {hours} h</Text>
            </Text>
            <View style={s.track}>
              <View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: over > 0 ? RED : GREEN }]} />
            </View>
            <Text style={s.meterSub}>
              Started {f.smart(new Date(clock.start).toISOString())}
              {clock.ended ? ` · ended ${f.smart(new Date(clock.end).toISOString())}` : ' · still on duty'}
              {!clock.ended && over < 0 ? ` · ${span(-over)} left` : ''}
              {clock.ended && onEditEnd && trip.status === 'Completed' ? <Text style={s.change} onPress={onEditEnd} accessibilityRole="button">{'  ·  Change'}</Text> : null}
            </Text>
          </>
        ) : <Text style={s.meterSub}>Not started yet.</Text>}
      </Card>
      ) : null}

      {rows.length ? (
        <Card style={{ paddingVertical: 12, marginBottom: 12 }}>
          <View style={s.listHead}>
            <Text style={s.listTitle}>{duty ? 'Loading & offloading' : 'Driver’s screenshots'}</Text>
            <Text style={[s.count, { color: todo.length ? TODO : GREEN }]}>{todo.length ? `${todo.length} to check` : 'All checked'}</Text>
          </View>
          {todo.length ? (
            <TouchableOpacity style={s.checkAll} onPress={() => startReview()} activeOpacity={0.85} accessibilityRole="button">
              <Clock3 size={17} color="#fff" />
              <Text style={s.checkAllText}>Check {todo.length} screenshot{todo.length === 1 ? '' : 's'}</Text>
              <ChevronRight size={17} color="#fff" />
            </TouchableOpacity>
          ) : null}
          {todo.length ? (
            <TouchableOpacity style={[s.fillBtn, filling && { opacity: 0.6 }]} disabled={filling} onPress={() => { void fill(); }} activeOpacity={0.85} accessibilityRole="button"
              accessibilityLabel="Fill every time from the screenshots">
              <Sparkles size={16} color={AI} />
              <Text style={s.fillText}>{filling ? 'Reading the screenshots…' : 'Fill from screenshots'}</Text>
              <Text style={s.fillSub}>AI</Text>
            </TouchableOpacity>
          ) : null}
          {filled ? <Text style={s.filled}>{filled}</Text> : null}

          {rows.map((r, i) => {
            const c = r.kind === 'Pickup' ? LOAD_C : OFF_C;
            return (
              <TouchableOpacity key={r.e.id} style={[s.row, i > 0 && s.rowLine]} onPress={() => startReview(r.e.id)} activeOpacity={0.8}
                accessibilityRole="button" accessibilityLabel={r.checked ? `${kindWord(r.kind!)} at ${f.time(r.arrive)}, checked. Open to recheck` : `Screenshot ${r.n}, not checked. Check it`}>
                <View>
                  <Image source={{ uri: resolveMediaUrl(r.e.docs[0]?.file_url) ?? undefined }} style={s.thumb} />
                  {r.e.docs.length > 1 ? <View style={s.more}><Text style={s.moreText}>+{r.e.docs.length - 1}</Text></View> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={s.num}>#{r.n}</Text>
                  {r.checked && r.kind ? (
                    <>
                      <View style={s.kindRow}>
                        {r.sameAs ? (
                          <View style={[s.kind, { backgroundColor: '#F1F1F3' }]}><Text style={[s.kindText, { color: MUTED }]}>{`Same as #${r.sameAs}`}</Text></View>
                        ) : (
                          <View style={[s.kind, { backgroundColor: c.bg }]}><Text style={[s.kindText, { color: c.fg }]}>{kindWord(r.kind)}</Text></View>
                        )}
                        {!duty && r.place ? <Text style={s.rowPlace} numberOfLines={1}>{r.place}</Text> : null}
                        <CircleCheck size={15} color={GREEN} />
                      </View>
                      <Text style={[s.times, r.sameAs ? { color: MUTED, fontSize: 14 } : null]}>
                        {r.sameAs ? `${kindWord(r.kind)} ` : ''}{f.time(r.arrive)}{r.depart ? ` → ${f.time(r.depart)}` : ''}
                        {r.depart && r.arrive ? <Text style={s.dwell}>  · {span((Date.parse(r.depart) - Date.parse(r.arrive)) / 60_000)}</Text> : null}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={[s.todo]}>{!duty && r.place ? `${r.place} · not checked` : 'Not checked yet'}</Text>
                      <Text style={s.times}>Sent {f.time(r.e.at)}</Text>
                    </>
                  )}
                  {r.e.place ? (
                    <View style={s.placeRow}><MapPin size={11} color={MUTED} /><Text style={s.place} numberOfLines={1}>near {r.e.place}</Text></View>
                  ) : null}
                </View>
                {r.checked ? <Text style={s.recheck}>Recheck</Text> : <View style={s.checkBtn}><Text style={s.checkBtnText}>Check</Text></View>}
              </TouchableOpacity>
            );
          })}
        </Card>
      ) : (
        <Card style={{ marginBottom: 12 }}><Text style={s.meterSub}>No screenshots from the driver yet.</Text></Card>
      )}

      <DutyReview trip={trip} rows={rows} stops={stops} queue={queue} f={f} tz={tz} duty={!!duty}
        onClose={() => setQueue(null)} onNext={(rest) => setQueue(rest.length ? rest : null)} onDone={onDone}
        onJump={(jid) => {
          // The one swiped to, then every unchecked one after it, then the ones before it.
          const at = rows.findIndex((r) => r.e.id === jid);
          const open = (r: Row) => !r.checked && r.e.id !== jid;
          setQueue([jid, ...rows.slice(at + 1).filter(open).map((r) => r.e.id), ...rows.slice(0, at).filter(open).map((r) => r.e.id)]);
        }} />
    </>
  );
}

/** Two sends whose screenshots read the same stops and times (the driver sent one again). */
function sameRead(a: LogEntry, b: LogEntry): boolean {
  const key = (e: LogEntry) => {
    const r = (e.docs[0]?.ai_extracted_json as { read?: { stops?: { name?: string; arrive?: string | null; depart?: string | null }[] } } | undefined)?.read;
    return r?.stops?.length ? JSON.stringify(r.stops.map((x) => [x.name, x.arrive, x.depart])) : null;
  };
  const ka = key(a);
  return !!ka && ka === key(b);
}

const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/**
 * One screenshot at a time, big: Load or Offload, the times, Save → the next one.
 * Pre-filled from the screenshot read when there is one, else from the order
 * (a load is followed by an offload) and the time it was sent.
 */
function DutyReview({ trip, rows, stops, queue, f, tz, duty, onClose, onNext, onDone, onJump }: {
  trip: OperatorTripDetail; rows: Row[]; stops: Stop[]; queue: string[] | null; f: Formatters; tz: string;
  /** A 10 / 12 hours duty: Load / Offload. Otherwise: which of the trip's stops. */
  duty: boolean;
  onClose: () => void; onNext: (rest: string[]) => void; onDone: () => void;
  /** Swiped / arrowed to another screenshot (TestFlight 3 Nov: "swipe to next screenshot"). */
  onJump: (id: string) => void;
}) {
  const id = queue?.[0] ?? null;
  const row = rows.find((r) => r.e.id === id) ?? null;
  const sg: TripLogSuggestion | undefined = useMemo(() => (row ? logSuggestions(rows.map((r) => r.e), stops).get(row.e.id) : undefined), [row, rows, stops]);
  const [kind, setKind] = useState<Kind>('Pickup');
  /** Normal trip: the stop this screenshot is for, or 'new' (a stop the plan didn't have). */
  const [target, setTarget] = useState<string>('new');
  const [arrive, setArrive] = useState<string | null>(null);
  const [depart, setDepart] = useState<string | null>(null);
  const [editing, setEditing] = useState<'arrive' | 'depart'>('arrive');
  const [saving, setSaving] = useState(false);
  const [shotW, setShotW] = useState(0);
  const [shownFor, setShownFor] = useState<string | null>(null);
  // Remove asks twice in the sheet itself (no pop-up over the screenshot).
  const [removing, setRemoving] = useState(false);
  const pager = useRef<ScrollView>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idx = rows.findIndex((r) => r.e.id === id);
  // Keep the pager on the screenshot being checked (after Save & next, the arrows, or opening one).
  useEffect(() => {
    if (shotW > 0 && idx >= 0) pager.current?.scrollTo({ x: idx * shotW, animated: false });
  }, [idx, shotW]);
  if (id !== shownFor) {
    setShownFor(id);
    setRemoving(false);
    setEditing('arrive');
    if (row) {
      // Load / offload: its stop's, else the read's, else the opposite of the one before it.
      const before = rows.slice(0, rows.indexOf(row)).reverse().find((r) => r.kind);
      const k: Kind = row.kind ?? sg?.stop_type ?? (before?.kind === 'Pickup' ? 'Dropoff' : 'Pickup');
      setKind(k);
      // Normal trip: its stop, else the read's match, else the first stop no checked screenshot is on yet.
      const usedStops = new Set(rows.filter((r) => r.checked && r.stop).map((r) => r.stop!.id));
      const t = duty ? 'new' : row.stop?.id ?? sg?.stop_id ?? stops.find((st) => !usedStops.has(st.id))?.id ?? 'new';
      setTarget(t);
      const onStop = !duty && t !== 'new' ? stops.find((st) => st.id === t) : undefined;
      const r = onStop ? readForStop(row.e.docs, onStop) : null;
      // Not checked yet: a sure read fills the times; else the driver's tapped time, else when it was sent.
      const sure = r && r.confidence >= TRIP_LOG_READ_SURE;
      setArrive(row.checked ? row.arrive : (sure && (r!.arrive_at ?? r!.depart_at)) || (row.arrive ?? sg?.arrive_at ?? row.e.at));
      setDepart(row.checked ? row.depart : (sure && r!.depart_at) || (row.depart ?? sg?.depart_at ?? null));
    }
  }
  if (!row) return null;

  const pos = rows.indexOf(row) + 1;
  const prevRow = idx > 0 ? rows[idx - 1] : null;
  const nextRow = idx < rows.length - 1 ? rows[idx + 1] : null;
  // The send this one probably repeats: the nearest earlier one already checked (and not itself a repeat).
  const repeats = rows.slice(0, idx).reverse().find((r) => r.checked && r.stop && !r.sameAs) ?? null;
  const looksSame = !!repeats && sameRead(repeats.e, row.e);
  const onPagerScroll = (x: number) => {
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const to = rows[Math.round(x / Math.max(1, shotW))];
      if (to && to.e.id !== id) { tap(); onJump(to.e.id); }
    }, 140);
  };
  const clock = (iso: string | null) => (iso ? isoToWall(iso, tz).clock : '—');
  /** The wheel turns the clock; the day is the send's (a clock well after the send is the day before). */
  const withClock = (c: string) => {
    const sent = new Date(row.e.at).getTime();
    let ms = sent + (secsOf(c) - secsOf(isoToWall(row.e.at, tz).clock)) * 1000;
    if (ms - sent > 3 * 3600_000) ms -= 24 * 3600_000;
    return new Date(ms).toISOString();
  };
  const chosen = !duty && target !== 'new' ? stops.find((st) => st.id === target) ?? null : null;
  const effKind: Kind = chosen ? (/pick|load/i.test(chosen.stop_type ?? '') ? 'Pickup' : 'Dropoff') : kind;
  const loading = effKind === 'Pickup';
  // What the screenshot says for the chosen stop (normal trip), else the send's own read.
  const stopRead = chosen ? readForStop(row.e.docs, chosen) : null;
  const rd = stopRead ?? (sg ? { arrive_at: sg.arrive_at, depart_at: sg.depart_at } : null);
  const usedStops = new Set(rows.filter((r) => r.checked && r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
  const departBad = !!(loading && arrive && depart && Date.parse(depart) < Date.parse(arrive));
  const readArrive = rd?.arrive_at && clock(rd.arrive_at) !== clock(arrive) ? rd.arrive_at : null;
  const readDepart = loading && rd?.depart_at && clock(rd.depart_at) !== clock(depart) ? rd.depart_at : null;
  /** Where the times shown came from, so the office knows what it's confirming. */
  const source = row.checked ? 'Checked earlier'
    : rd?.arrive_at && clock(rd.arrive_at) === clock(arrive) ? 'Read off the screenshot'
      : row.arrive && clock(row.arrive) === clock(arrive) ? 'As the driver tapped' : clock(row.e.at) === clock(arrive) ? 'When it was sent' : 'Set by you';
  const read = editing === 'arrive' ? readArrive : readDepart;
  const rest = (queue ?? []).slice(1);

  /** "Riyadh load 3": the place, the kind, and how many of that kind came before. */
  const newName = () => {
    const city = row.e.place ?? (stops[0] ? stopName(stops[0], 0).replace(/\s+(load|offload)\s+\d+$/i, '') : 'Stop');
    if (!duty) return city;
    const word = loading ? 'load' : 'offload';
    const same = stops.filter((st) => st.id !== row.stop?.id && st.stop_type === kind && new RegExp(`\\b${word}\\b`, 'i').test(st.location_name ?? '')).length;
    return `${city} ${word} ${same + 1}`;
  };

  /** "Same screenshot": this send goes on the earlier one's stop, with its times, checked. */
  const markSame = async () => {
    if (!repeats?.stop) return;
    setSaving(true);
    try {
      if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
      await operatorService.logEntryToStop(trip.id, row.e.id, {
        action: 'attach', stop_id: repeats.stop.id,
        ...(repeats.arrive ? { arrive_at: repeats.arrive } : {}), ...(repeats.depart ? { depart_at: repeats.depart } : {}), needs_check: false,
      });
      onDone();
      onNext(rest);
    } catch (err) {
      Alert.alert('Could not save', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /** Remove: the send's screenshots go to Recently deleted (restorable there). */
  const remove = async () => {
    if (!removing) { setRemoving(true); return; }
    setSaving(true);
    try {
      if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
      for (const d of row.e.docs) await operatorService.deleteTripPhoto(trip.id, d.id);
      onDone();
      onNext(rest);
    } catch (err) {
      Alert.alert('Could not remove', getApiErrorMessage(err));
    } finally {
      setSaving(false);
      setRemoving(false);
    }
  };

  const save = async () => {
    if (!arrive || departBad) return;
    setSaving(true);
    try {
      const times = { arrive_at: arrive, ...(loading && depart ? { depart_at: depart } : {}), needs_check: false };
      if (!duty) {
        if (chosen && row.stop?.id === chosen.id) {
          // On the right stop: its times, and the screenshots checked.
          const docs = row.checked ? row.e.docs.slice(0, 1) : row.e.docs.filter((d) => d.status !== 'Verified');
          for (const [k, d] of docs.entries()) {
            await operatorService.confirmStopTime(trip.id, chosen.id, d.id, k === 0 ? { actual_arrival: arrive, ...(loading && depart ? { actual_departure: depart } : {}) } : {});
          }
        } else {
          if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
          await operatorService.logEntryToStop(trip.id, row.e.id, chosen
            ? { action: 'attach', stop_id: chosen.id, ...times }
            : { action: 'new', name: newName(), stop_type: kind, ...times });
        }
        onDone();
        onNext(rest);
        return;
      }
      const changed = !row.stop || row.kind !== kind || clock(row.arrive) !== clock(arrive) || clock(row.depart) !== clock(loading ? depart : null);
      if (!row.stop) {
        await operatorService.logEntryToStop(trip.id, row.e.id, { action: 'new', name: newName(), stop_type: kind, ...times });
      } else if (row.kind !== kind || (row.checked && changed)) {
        // Load ↔ offload, or a checked time corrected: the send comes off its stop and gets a new one.
        await operatorService.logEntryOffStop(trip.id, row.e.id);
        await operatorService.logEntryToStop(trip.id, row.e.id, { action: 'new', name: newName(), stop_type: kind, ...times });
      } else if (!row.checked) {
        const pending = row.e.docs.filter((d) => d.status !== 'Verified');
        for (const [k, d] of pending.entries()) {
          await operatorService.confirmStopTime(trip.id, row.stop.id, d.id, k === 0 ? { actual_arrival: arrive, ...(loading && depart ? { actual_departure: depart } : {}) } : {});
        }
      }
      onDone();
      onNext(rest);
    } catch (err) {
      Alert.alert('Could not save', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppModal visible onClose={onClose} type="bottom-sheet" title={`Screenshot ${pos} of ${rows.length}`} maxHeight="96%">
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* Swipe the screenshot, or use the arrows, to move between every send of the duty. */}
        <View style={s.nav}>
          <TouchableOpacity style={[s.navBtn, !prevRow && s.navOff]} disabled={!prevRow} onPress={() => { tap(); if (prevRow) onJump(prevRow.e.id); }} accessibilityRole="button" accessibilityLabel="Previous screenshot">
            <ChevronLeft size={20} color={prevRow ? INK : '#C4C4CC'} />
          </TouchableOpacity>
          <View style={s.dots}>
            {rows.map((r) => (
              <View key={r.e.id} style={[s.dot, r.checked && s.dotDone, r.e.id === id && s.dotOn]} />
            ))}
          </View>
          <TouchableOpacity style={[s.navBtn, !nextRow && s.navOff]} disabled={!nextRow} onPress={() => { tap(); if (nextRow) onJump(nextRow.e.id); }} accessibilityRole="button" accessibilityLabel="Next screenshot">
            <ChevronRight size={20} color={nextRow ? INK : '#C4C4CC'} />
          </TouchableOpacity>
        </View>
        <View onLayout={(ev) => setShotW(ev.nativeEvent.layout.width)}>
          {shotW > 0 ? (
            <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32}
              onScroll={(ev) => onPagerScroll(ev.nativeEvent.contentOffset.x)}>
              {rows.map((r) => (
                <View key={r.e.id} style={{ width: shotW }}>
                  <ZoomableImage uri={resolveMediaUrl(r.e.docs[0]?.file_url)} style={[s.shot, { width: shotW }]} />
                  {r.e.docs.length > 1 ? <View style={s.shotMore}><Text style={s.moreText}>+{r.e.docs.length - 1} more in this send</Text></View> : null}
                  <View style={[s.shotTag, r.checked ? s.shotTagDone : null]}>
                    <Text style={[s.shotTagText, r.checked ? { color: GREEN } : null]}>{r.checked ? (r.sameAs ? `Same as #${r.sameAs}` : 'Checked') : 'Not checked'}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : null}
          <Text style={s.shotHint}>
            #{pos} · sent {f.smart(row.e.at)}{row.e.place ? ` · near ${row.e.place}` : ''} · swipe for next · pinch to zoom
          </Text>
        </View>

        {/* The driver sent the same screenshot again, or one that shouldn't count (TestFlight 3 Nov). */}
        {looksSame ? (
          <View style={s.dupe}>
            <Copy size={15} color="#B54708" />
            <Text style={s.dupeText}>Looks the same as #{repeats!.n} ({kindWord(repeats!.kind!)} {f.time(repeats!.arrive)})</Text>
          </View>
        ) : null}
        <View style={s.extra}>
          {repeats ? (
            <TouchableOpacity style={[s.extraBtn, looksSame && s.extraBtnHint]} disabled={saving} onPress={() => { tap(); void markSame(); }} accessibilityRole="button">
              <Copy size={15} color={INK} />
              <Text style={s.extraText} numberOfLines={1}>Same as #{repeats.n}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[s.extraBtn, removing && s.removeOn]} disabled={saving} onPress={() => { tap(); void remove(); }} accessibilityRole="button">
            <Trash2 size={15} color={removing ? '#fff' : RED} />
            <Text style={[s.extraText, { color: removing ? '#fff' : RED }]} numberOfLines={1}>{removing ? 'Tap again to remove' : 'Remove'}</Text>
          </TouchableOpacity>
        </View>

        {!duty ? (
          <>
            <Text style={s.pickLabel}>Which stop is this?</Text>
            <View style={s.stopChips}>
              {stops.map((st, i) => {
                const on = target === st.id;
                const k: Kind = /pick|load/i.test(st.stop_type ?? '') ? 'Pickup' : 'Dropoff';
                const c = k === 'Pickup' ? LOAD_C : OFF_C;
                const done = usedStops.has(st.id);
                return (
                  <TouchableOpacity key={st.id} style={[s.stopChip, on && { borderColor: c.fg, backgroundColor: c.bg }]} onPress={() => { tap(); setTarget(st.id); setEditing('arrive'); }}
                    accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <Text style={[s.stopNum, on && { color: c.fg }]}>{i + 1}</Text>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={[s.stopName, on && { color: c.fg }]} numberOfLines={1}>{stopName(st, i)}</Text>
                      <Text style={s.stopKind} numberOfLines={1}>{kindWord(k)}{(st.leg_index ?? 0) === 1 ? ' · return' : ''}{done ? ' · ✓' : ''}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity style={[s.stopChip, target === 'new' && { borderColor: INK, backgroundColor: '#F4F4F5' }]} onPress={() => { tap(); setTarget('new'); }} accessibilityRole="radio" accessibilityState={{ selected: target === 'new' }}>
                <Plus size={15} color={INK} />
                <Text style={s.stopName}>New stop</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : null}
        {duty || target === 'new' ? (
        <View style={s.seg}>
          {(['Pickup', 'Dropoff'] as const).map((k) => {
            const on = kind === k;
            const c = k === 'Pickup' ? LOAD_C : OFF_C;
            return (
              <TouchableOpacity key={k} style={[s.segBtn, on && { backgroundColor: c.bg, borderColor: c.fg }]} onPress={() => { tap(); setKind(k); if (k === 'Dropoff') setEditing('arrive'); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Text style={[s.segText, on && { color: c.fg }]}>{kindWord(k)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        ) : null}

        <View style={s.timeTabs}>
          <TouchableOpacity style={[s.timeTab, editing === 'arrive' && s.timeTabOn]} onPress={() => setEditing('arrive')} accessibilityRole="tab">
            <Text style={s.timeTabLabel}>ARRIVED</Text>
            <Text style={s.timeTabValue}>{clock(arrive)}</Text>
          </TouchableOpacity>
          {loading ? (
            <TouchableOpacity style={[s.timeTab, editing === 'depart' && s.timeTabOn]} onPress={() => { setEditing('depart'); if (!depart && arrive) setDepart(arrive); }} accessibilityRole="tab">
              <Text style={s.timeTabLabel}>LEFT</Text>
              <Text style={[s.timeTabValue, !depart && { color: MUTED }]}>{depart ? clock(depart) : 'Add'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <Text style={s.source}>{source}</Text>
        {read ? (
          <TouchableOpacity style={s.readChip} activeOpacity={0.75} onPress={() => (editing === 'arrive' ? setArrive(read) : setDepart(read))} accessibilityRole="button">
            <ScanText size={14} color="#1D4ED8" />
            <Text style={s.readText}>Screenshot reads <Text style={{ fontWeight: '800' }}>{clock(read)}</Text></Text>
            <Text style={s.readUse}>Use</Text>
          </TouchableOpacity>
        ) : null}
        {editing === 'arrive' || depart ? (
          <TimeWheel compact key={`${row.e.id}-${editing}`} value={clock(editing === 'arrive' ? arrive : depart) === '—' ? clock(row.e.at) : clock(editing === 'arrive' ? arrive : depart)}
            onChange={(c) => (editing === 'arrive' ? setArrive(withClock(c)) : setDepart(withClock(c)))} />
        ) : null}
        {departBad ? <Text style={s.error}>Left is before arrived — fix one of the two.</Text> : null}

      </ScrollView>
      {/* Always in reach: Skip / Save stay under the scrolling part (stop chips pushed them off screen). */}
      <View style={s.footer}>
        {rest.length ? (
          <TouchableOpacity style={s.skip} onPress={() => onNext(rest)} accessibilityRole="button"><Text style={s.skipText}>Skip</Text></TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[s.save, (saving || departBad) && { opacity: 0.5 }]} disabled={saving || departBad} onPress={() => { tap(); void save(); }} accessibilityRole="button">
          <Check size={17} color="#fff" strokeWidth={3} />
          <Text style={s.saveText} numberOfLines={1}>
            {saving ? 'Saving…' : `${chosen ? stopName(chosen, stops.indexOf(chosen)) : kindWord(effKind)} ${clock(arrive).slice(0, 5)}${loading && depart ? `–${clock(depart).slice(0, 5)}` : ''} · ${rest.length ? 'save & next' : 'save'}`}
          </Text>
        </TouchableOpacity>
      </View>
    </AppModal>
  );
}

const s = StyleSheet.create({
  meterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dutyLabel: { fontSize: 11.5, fontWeight: '800', color: MUTED, letterSpacing: 0.6 },
  meterState: { fontSize: 12.5, fontWeight: '800' },
  used: { marginTop: 4 },
  usedBig: { fontSize: 30, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  usedOf: { fontSize: 15, fontWeight: '700', color: MUTED },
  track: { height: 10, borderRadius: 5, backgroundColor: '#EEF0F3', overflow: 'hidden', marginTop: 8 },
  fill: { height: 10, borderRadius: 5 },
  meterSub: { fontSize: 12.5, color: MUTED, marginTop: 8 },
  change: { fontWeight: '800', color: '#2563EB' },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  listTitle: { fontSize: 15, fontWeight: '800', color: INK },
  count: { fontSize: 12.5, fontWeight: '800' },
  checkAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 12, paddingVertical: 13, marginTop: 10, marginBottom: 4 },
  checkAllText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  thumb: { width: 46, height: 68, borderRadius: 8, backgroundColor: '#F1F3F7', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E4E4E7' },
  more: { position: 'absolute', right: 3, bottom: 3, backgroundColor: 'rgba(62,60,61,0.75)', borderRadius: 6, paddingHorizontal: 4 },
  moreText: { fontSize: 10.5, fontWeight: '800', color: '#fff' },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  kindText: { fontSize: 12.5, fontWeight: '800' },
  times: { fontSize: 16, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  dwell: { fontSize: 12.5, fontWeight: '600', color: MUTED },
  todo: { fontSize: 13, fontWeight: '800', color: TODO },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  place: { fontSize: 12, color: MUTED, fontWeight: '600', flexShrink: 1 },
  recheck: { fontSize: 12.5, fontWeight: '700', color: '#2563EB' },
  checkBtn: { borderWidth: 1, borderColor: INK, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  checkBtnText: { fontSize: 13.5, fontWeight: '800', color: INK },
  // Fill from screenshots (AI)
  fillBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderColor: '#C7D2FE', backgroundColor: '#EEF2FF', borderRadius: 12, paddingVertical: 11, marginTop: 8, marginBottom: 4 },
  fillText: { fontSize: 14.5, fontWeight: '800', color: AI },
  fillSub: { fontSize: 10.5, fontWeight: '800', color: '#fff', backgroundColor: AI, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
  filled: { fontSize: 12.5, fontWeight: '700', color: AI, textAlign: 'center', marginTop: 4, marginBottom: 4 },
  rowPlace: { fontSize: 13, fontWeight: '700', color: INK, flexShrink: 1 },
  pickLabel: { fontSize: 12, fontWeight: '800', color: MUTED, letterSpacing: 0.3, marginBottom: 6 },
  stopChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  stopChip: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1.5, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7, maxWidth: '48%', flexGrow: 1 },
  stopNum: { fontSize: 13, fontWeight: '800', color: MUTED, width: 14, textAlign: 'center' },
  stopName: { fontSize: 14, fontWeight: '800', color: INK },
  stopKind: { fontSize: 11.5, fontWeight: '600', color: MUTED },
  source: { fontSize: 11.5, fontWeight: '700', color: MUTED, marginBottom: 6, marginTop: -2 },
  // Review
  num: { fontSize: 11.5, fontWeight: '800', color: '#9A9AA5' },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  navBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: '#E4E4E7', alignItems: 'center', justifyContent: 'center' },
  navOff: { opacity: 0.5 },
  dots: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#F5C9A8' },
  dotDone: { backgroundColor: '#A7D7B8' },
  dotOn: { width: 20, backgroundColor: INK },
  shotMore: { position: 'absolute', left: 10, bottom: 10, backgroundColor: 'rgba(62,60,61,0.8)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  shotTag: { position: 'absolute', right: 10, top: 10, backgroundColor: '#FEF0E7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  shotTagDone: { backgroundColor: '#E8F5EE' },
  shotTagText: { fontSize: 12, fontWeight: '800', color: TODO },
  dupe: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFF6ED', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8 },
  dupeText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#B54708' },
  extra: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  extraBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingVertical: 10 },
  extraBtnHint: { borderColor: '#F79009', backgroundColor: '#FFFAF5' },
  removeOn: { backgroundColor: RED, borderColor: RED },
  extraText: { fontSize: 14, fontWeight: '800', color: INK },
  shot: { height: 250, borderRadius: 12, backgroundColor: '#F1F3F7' },
  shotHint: { fontSize: 11.5, color: MUTED, textAlign: 'center', marginTop: 5, marginBottom: 12 },
  seg: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: '#E4E4E7' },
  segText: { fontSize: 16, fontWeight: '800', color: MUTED },
  timeTabs: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  timeTab: { flex: 1, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  timeTabOn: { borderColor: INK, borderWidth: 1.5 },
  timeTabLabel: { fontSize: 10.5, fontWeight: '800', color: '#8A8A96', letterSpacing: 0.5 },
  timeTabValue: { fontSize: 18, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'], marginTop: 1 },
  readChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EFF4FF', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 },
  readText: { flex: 1, fontSize: 13, color: '#1D4ED8', fontWeight: '600' },
  readUse: { fontSize: 13, fontWeight: '800', color: '#1D4ED8' },
  error: { fontSize: 12.5, fontWeight: '700', color: RED, textAlign: 'center', marginTop: 6 },
  footer: { flexDirection: 'row', gap: 10, paddingTop: 10, marginBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  skip: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: '#D4D4D8' },
  skipText: { fontSize: 15, fontWeight: '800', color: INK },
  save: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12 },
  saveText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
});
