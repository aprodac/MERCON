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
import { stopRemovable } from '../removeStop';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert } from 'react-native';
import { Check, ChevronRight, CircleCheck, Clock3, Copy, MessageCircle, ScanText, Sparkles, Trash2 } from 'lucide-react-native';
import { offloadAfter, readOffload } from './offloadOfShot';
import { leftNextDay, leftOnClock, longStayMin, stayText } from './leftTime';
import { TRIP_LOG_READ_SURE, arriveOnClock, entryRead, isFuture, isoToWall, readForStop, stopOrderClash, stopOrderText, suggestForEntry, type TripLogSuggestion } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { operatorService, type DriverUpdate, type OperatorTripDetail, type TripPhase } from '../../../../lib/operator';
import { MediaThumb, ZoomableImage } from '../../../../components/ZoomableImage';
import { dutyOf, sendStatus, sortedStops, stopName, updateForLogEntry, type Formatters, type Stop } from '../tripDetailsModel';
import { driverLogOf, logSuggestions, type LogEntry } from './DriverLog';
import { Card, INK, MUTED, WA, WA_INK, WA_LIGHT, tap } from './parts';
import { TimeWheel } from './TimeWheel';

const GREEN = '#15803D';
const TODO = '#B54708';
const RED = '#B42318';
const AI = '#4338CA';
const LOAD_C = { fg: '#1D4ED8', bg: '#EFF4FF' };
const OFF_C = { fg: '#7A2E0E', bg: '#FEF0E7' };

type Kind = 'Pickup' | 'Dropoff';

export { dutyOf } from '../tripDetailsModel';

/** Customer-app trips send screenshots; our own customers' trips send photos (Lazin #9848: one check flow for both). */
export const nounOf = (t: { driver_workflow?: string | null }) => (t.driver_workflow === 'EXTERNAL_APP' ? 'screenshot' : 'photo');
const capital = (w: string) => w[0].toUpperCase() + w.slice(1);

const isChecked = (e: LogEntry) => !!e.stop_id && e.docs.every((d) => d.status === 'Verified');
const kindWord = (k: Kind) => (k === 'Pickup' ? 'Load' : 'Offload');
const kindOfStop = (st: { stop_type?: string | null }): Kind => (/pick|load/i.test(st.stop_type ?? '') ? 'Pickup' : 'Dropoff');
const span = (min: number) => {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
};

/** Each send with what it stands for: Load / Offload and its times (its stop's once on one). */
export interface Row {
  e: LogEntry; n: number; stop: Stop | null; checked: boolean; kind: Kind | null; arrive: string | null; depart: string | null;
  /** The stop's name (a normal trip's rows say where: "Al Bahah"). */
  place: string | null;
  /** The driver sent the same thing again: the number of the earlier send on the same stop. */
  sameAs: number | null;
}

export function rowsOf(trip: OperatorTripDetail, stops: Stop[]): Row[] {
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

export function DutyTimeline({ trip, phase, f, tz, onDone, openReview = false, onEditEnd, reviewAsk, onStopTimes, updates = [], onSendEntry, children, onTimelineLayout, onSaved }: {
  trip: OperatorTripDetail;
  /** One was saved in the check (the page's bottom bar says so too). */
  onSaved?: (info: { n: number; what: string; removed?: boolean }) => void;
  /** The stop list (StopsTab, embedded): shown in the same card, under the screenshots to check. */
  children?: React.ReactNode;
  /** Where the stop list sits inside this card (for scrolling to a stop). */
  onTimelineLayout?: (y: number) => void;
  /** The trip's photo sets: which screenshots already reached the customer. */
  updates?: DriverUpdate[];
  /**
   * Send a checked screenshot to the customer, right where it was checked (Lazin, 11 Nov #9164:
   * "check the time, then go to Notifications to send it — two jobs; send it from here").
   */
  onSendEntry?: (entry: LogEntry) => void;
  phase: TripPhase;
  f: Formatters;
  tz: string;
  onDone: () => void;
  /** Opened from a "screenshots to check" notification: start checking straight away. */
  openReview?: boolean;
  /** Change when a finished duty ended. */
  onEditEnd?: () => void;
  /** "Check times" asked from elsewhere (a stop, a photo): open on that stop's first send. */
  reviewAsk?: { stop: string | null; doc?: string | null; at: number } | null;
  /** The times of the reached stops with no screenshot (nothing to check them on here). */
  onStopTimes?: () => void;
}) {
  const noun = nounOf(trip);
  const shots = noun === 'screenshot';
  const duty = dutyOf(trip);
  const hours = duty ?? 12;
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const rows = useMemo(() => rowsOf(trip, stops), [trip, stops]);
  const clock = dutyClock(trip, stops, rows, phase);
  const todo = rows.filter((r) => !r.checked);
  const cardY = useRef(0);
  const sentCount = rows.filter((r) => { const u = updateForLogEntry(updates, r.e); return !!u && sendStatus(u).state !== 'unsent'; }).length;
  // The review queue: the tapped one first, then every unchecked one after it in time.
  const [queue, setQueue] = useState<string[] | null>(() => {
    const ids = todo.map((r) => r.e.id);
    return openReview && ids.length ? ids : null;
  });
  /** The last one saved, said in the list for a few seconds ("✓ #3 saved · Load 19:54"). */
  const [justSaved, setJustSaved] = useState<{ n: number; what: string; removed?: boolean; at: number } | null>(null);
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(null), 6000);
    return () => clearTimeout(t);
  }, [justSaved]);
  const checkedCount = rows.length - todo.length;
  const startReview = (firstId?: string) => {
    tap();
    const rest = todo.map((r) => r.e.id).filter((id) => id !== firstId);
    setQueue(firstId ? [firstId, ...rest] : rest);
  };
  const [askSeen, setAskSeen] = useState<number | null>(null);
  if (reviewAsk && reviewAsk.at !== askSeen) {
    setAskSeen(reviewAsk.at);
    const first = (reviewAsk.doc ? rows.find((r) => r.e.docs.some((d) => d.id === reviewAsk.doc)) : undefined)
      ?? rows.find((r) => r.stop?.id === reviewAsk.stop && !r.checked) ?? rows.find((r) => r.stop?.id === reviewAsk.stop) ?? todo[0] ?? rows[0];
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
      // Say exactly what happened (owner 4 Nov: "couldn't read sure times" didn't say whether the AI ran at all).
      const parts: string[] = [];
      if (r.checked) parts.push(`${r.checked} filled`);
      if (r.unsure) parts.push(`${r.unsure} read but not sure — times filled in, check them`);
      if (r.no_times) parts.push(`${r.no_times} show no time`);
      if (r.failed) parts.push(`AI couldn’t read ${r.failed}${r.error ? `: ${r.error}` : ''}`);
      setFilled(
        !r.reader ? 'Screenshot reading isn’t set up on this server.'
          : parts.length ? `${parts.join(' · ')}${r.checked && !r.left ? ' · all done' : ''}`
            : 'Nothing to read: every screenshot is already checked.',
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

      {/* ONE section for the whole trip (owner, 11 Nov: "why two separate sections?"): the
          screenshots still to check on top, then every stop in order with its screenshots,
          times, Send and Recheck — the stop list is passed in as `children`. */}
      <View onLayout={(ev) => { cardY.current = ev.nativeEvent.layout.y; }}>
      <Card style={{ paddingVertical: 12, marginBottom: 12 }}>
        <View style={s.listHead}>
          <Text style={s.listTitle}>{duty ? 'Loading & offloading' : 'Stops'}</Text>
          {rows.length ? (
            <View style={[s.countPill, { backgroundColor: todo.length ? '#FEF0E7' : '#E8F5EC' }]}>
              {todo.length ? <Clock3 size={13} color={TODO} /> : <CircleCheck size={13} color={GREEN} />}
              <Text style={[s.count, { color: todo.length ? TODO : GREEN }]}>{todo.length ? `${todo.length} to check` : 'All checked'}</Text>
            </View>
          ) : null}
        </View>
        {rows.length ? (
          <Text style={s.listSub}>
            {rows.length} {noun}{rows.length === 1 ? '' : 's'} from the driver{sentCount ? ` · ${sentCount} sent to the customer` : ''}
          </Text>
        ) : <Text style={s.listSub}>{`No ${noun}s from the driver yet.`}</Text>}

        {rows.length ? (
          // Done / left at a glance (Lazin, 18 Nov #9934: "lose track of which ones are done").
          <View style={s.progress} accessibilityLabel={`${checkedCount} of ${rows.length} checked`}>
            {rows.map((r) => <View key={r.e.id} style={[s.progressSeg, { backgroundColor: r.checked ? GREEN : '#F3D9C6' }]} />)}
          </View>
        ) : null}
        {justSaved ? (
          <View style={s.savedNote} accessibilityLiveRegion="polite">
            <CircleCheck size={16} color={GREEN} />
            <Text style={s.savedText} numberOfLines={2}>{justSaved.removed ? justSaved.what : `#${justSaved.n} saved · ${justSaved.what}`}{todo.length ? `  ·  ${todo.length} left` : '  ·  all checked'}</Text>
          </View>
        ) : null}
        {todo.length ? (
          <View style={s.todoBox}>
            <Text style={s.todoBoxTitle}>{`To check · ${todo.length} left`}</Text>
            <Text style={s.todoBoxHint}>Tap one to check it. After each save the next one opens.</Text>
            {todo.map((r, i) => (
              <TouchableOpacity key={r.e.id} style={[s.todoRow, i === 0 && s.todoRowNext]} onPress={() => startReview(r.e.id)} activeOpacity={0.8}
                accessibilityRole="button" accessibilityLabel={`${capital(noun)} ${r.n}, sent ${f.time(r.e.at)}, not checked. Check it`}>
                <View>
                  <MediaThumb uri={resolveMediaUrl(r.e.docs[0]?.file_url)} style={s.thumb} />
                  <View style={s.numTag}><Text style={s.moreText}>{r.n}</Text></View>
                  {r.e.docs.length > 1 ? <View style={s.more}><Text style={s.moreText}>+{r.e.docs.length - 1}</Text></View> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={s.times}>Sent {f.time(r.e.at)}</Text>
                    {i === 0 ? <View style={s.nextTag}><Text style={s.nextTagText}>NEXT</Text></View> : null}
                  </View>
                  <Text style={s.place} numberOfLines={1}>{[!duty && r.place ? r.place : null, r.e.place ? `near ${r.e.place}` : null].filter(Boolean).join(' · ') || 'Not checked yet'}</Text>
                </View>
                <View style={s.checkBtn}><Text style={s.checkBtnText}>Check</Text></View>
              </TouchableOpacity>
            ))}
            <View style={s.actions}>
              <TouchableOpacity style={s.checkAll} onPress={() => startReview(todo[0].e.id)} activeOpacity={0.85} accessibilityRole="button"
                accessibilityLabel={`Check ${noun} ${todo[0].n}, the next one not checked`}>
                <Clock3 size={17} color="#fff" />
                <Text style={s.checkAllText}>{`Check #${todo[0].n}${todo.length > 1 ? ` · next of ${todo.length}` : ''}`}</Text>
                <ChevronRight size={17} color="#fff" />
              </TouchableOpacity>
              {/* AI: every sure time in one tap (POST /trips/:id/log/auto-check) — screenshots only. */}
              {shots ? <TouchableOpacity style={[s.fillBtn, filling && { opacity: 0.6 }]} disabled={filling} onPress={() => { void fill(); }} activeOpacity={0.85} accessibilityRole="button"
                accessibilityLabel="Fill every time from the screenshots with AI">
                <Sparkles size={16} color={AI} />
                <Text style={s.fillText}>{filling ? 'Reading…' : 'Fill with AI'}</Text>
              </TouchableOpacity> : null}
            </View>
            {filled ? <Text style={s.filled}>{filled}</Text> : null}
          </View>
        ) : filled ? <Text style={s.filled}>{filled}</Text> : null}

        {children ? <View style={s.timeline} onLayout={(ev) => onTimelineLayout?.(cardY.current + ev.nativeEvent.layout.y)}>{children}</View> : null}
      </Card>
      </View>

      <DutyReview trip={trip} rows={rows} stops={stops} queue={queue} f={f} tz={tz} duty={!!duty} updates={updates}
        onSend={onSendEntry ? (e) => { setQueue(null); onSendEntry(e); } : undefined}
        onStopTimes={onStopTimes ? () => { setQueue(null); setTimeout(onStopTimes, 300); } : undefined}
        onClose={() => setQueue(null)} onDone={onDone}
        onSaved={(info) => { setJustSaved({ ...info, at: Date.now() }); onSaved?.(info); }}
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


/**
 * One screenshot at a time, big: Load or Offload, the times, Save → the next one.
 * Pre-filled from the screenshot read when there is one, else from the order
 * (a load is followed by an offload) and the time it was sent.
 */
export function DutyReview({ trip, rows, stops, queue, f, tz, duty, updates, onSend, onStopTimes, onClose, onDone, onJump, onSaved, header }: {
  trip: OperatorTripDetail; rows: Row[]; stops: Stop[]; queue: string[] | null; f: Formatters; tz: string;
  /** Shown above the screenshot — the trip, when the check is opened away from the trip page. */
  header?: React.ReactNode;
  updates: DriverUpdate[];
  /** Saved (or marked / removed): which one and what it now says, for the list's "just saved" line. */
  onSaved?: (info: { n: number; what: string; removed?: boolean }) => void;
  /** Save, then send this screenshot to the customer (closes the check). */
  onSend?: (entry: LogEntry) => void;
  /** Closes the check and opens the times of the stops that have no screenshot. */
  onStopTimes?: () => void;
  /** A 10 / 12 hours duty: Load / Offload. Otherwise: which of the trip's stops. */
  duty: boolean;
  onClose: () => void; onDone: () => void;
  /** Swiped / arrowed to another screenshot (TestFlight 3 Nov: "swipe to next screenshot"). */
  onJump: (id: string) => void;
}) {
  const noun = nounOf(trip);
  const shots = noun === 'screenshot';
  const id = queue?.[0] ?? null;
  const row = rows.find((r) => r.e.id === id) ?? null;
  const sg: TripLogSuggestion | undefined = useMemo(() => (row ? logSuggestions(rows.map((r) => r.e), stops).get(row.e.id) : undefined), [row, rows, stops]);
  const [kind, setKind] = useState<Kind>('Pickup');
  /** Normal trip: the stop this screenshot is for, or 'new' (a stop the plan didn't have). */
  const [target, setTarget] = useState<string>('new');
  const [arrive, setArriveAt] = useState<string | null>(null);
  /** The Arrived the wheel turns from, and whether its day was picked with ‹ › (shared-types arriveOnClock). */
  const [arriveFrom, setArriveFrom] = useState<{ iso: string | null; dayChosen: boolean }>({ iso: null, dayChosen: false });
  /** Arrived set by anything but the wheel: the screenshot, the AI read, ‹ ›. */
  const setArrive = (iso: string | null, dayChosen = false) => { setArriveAt(iso); setArriveFrom({ iso, dayChosen }); };
  const [depart, setDepart] = useState<string | null>(null);
  // The wheel shows only after a time is tapped: most screenshots just need a look and Save.
  const [editing, setEditing] = useState<'arrive' | 'depart' | 'off' | null>(null);
  /**
   * A duty's Load whose screenshot also shows the offload (one screenshot, two times — TRP-0593,
   * voice note 21 Dec): the offload time. Saving makes an Offload stop right after the Load.
   */
  const [offAlso, setOffAlso] = useState<string | null>(null);
  /** ✕ on an offload time already on its stop: Save takes it off that stop (TestFlight 28 Dec). */
  const [offGone, setOffGone] = useState(false);
  /** Normal trip: which load / offload pair the offload time above was opened for. */
  const [offFor, setOffFor] = useState('');
  const [pickStop, setPickStop] = useState(false);
  // ✨ Read: Gemini on this one screenshot, now (owner 4 Nov). Fills the fields; Correct saves.
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shotW, setShotW] = useState(0);
  const [shownFor, setShownFor] = useState<string | null>(null);
  // Remove asks twice in the sheet itself (no pop-up over the screenshot).
  const [removing, setRemoving] = useState(false);
  /** What the last save did, shown under the boxes once the next one has opened ("#2 saved · Load 20:08"). */
  const [savedNote, setSavedNote] = useState<string | null>(null);
  useEffect(() => {
    if (!savedNote) return;
    const t = setTimeout(() => setSavedNote(null), 6000);
    return () => clearTimeout(t);
  }, [savedNote]);
  /** Saved, waiting for the trip to reload before the next one opens. */
  const [pending, setPending] = useState<{ from: string; index: number; note: string; tries: number } | null>(null);
  useEffect(() => {
    if (!pending) return;
    // Checked again every 350 ms until the reload shows the saved one checked (or gone, when it was
    // removed); after ~8 s it moves on anyway.
    const t = setTimeout(() => {
      const from = rows.find((r) => r.e.id === pending.from);
      if (from && !from.checked && pending.tries < 23) {
        setPending({ ...pending, tries: pending.tries + 1 });
        return;
      }
      const at = from ? rows.indexOf(from) : pending.index - 1;
      const open = (r: Row) => !r.checked && r.e.id !== pending.from;
      const next = rows.slice(at + 1).find(open) ?? rows.slice(0, Math.max(0, at + 1)).find(open) ?? null;
      setPending(null);
      if (next) {
        setSavedNote(pending.note);
        onJump(next.e.id);
      } else {
        onClose();
      }
    }, pending.tries ? 350 : 0);
    return () => clearTimeout(t);
  }, [pending, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Which of this send's screenshots is big (a send can carry several: "+1"). */
  const [docIdx, setDocIdx] = useState(0);
  const pager = useRef<ScrollView>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idx = rows.findIndex((r) => r.e.id === id);
  // One page per photo, not per send: a send with 2 photos swipes to its 2nd, then on to the next send
  // (TestFlight 11 Nov: "there are 2 photos, not able to swipe to the next").
  const pages = useMemo(() => rows.flatMap((r) => (r.e.docs.length ? r.e.docs : [null]).map((_, k) => ({ r, k }))), [rows]);
  const firstPage = useMemo(() => {
    const m = new Map<string, number>();
    pages.forEach((p, i) => { if (!m.has(p.r.e.id)) m.set(p.r.e.id, i); });
    return m;
  }, [pages]);
  // Keep the pager on the screenshot being checked (after Save & next, the arrows, a thumbnail, or opening one).
  useEffect(() => {
    const at = id ? firstPage.get(id) : undefined;
    if (shotW > 0 && at != null) pager.current?.scrollTo({ x: (at + docIdx) * shotW, animated: false });
  }, [id, docIdx, firstPage, shotW]);
  if (id !== shownFor) {
    setShownFor(id);
    setRemoving(false);
    setDocIdx(0);
    setEditing(null);
    setOffAlso(null);
    setOffFor('');
    setAiNote(null);
    if (row) {
      // Load / offload: its stop's, else the read's, else the opposite of the one before it.
      const before = rows.slice(0, rows.indexOf(row)).reverse().find((r) => r.kind);
      const k: Kind = row.kind ?? sg?.stop_type ?? (before?.kind === 'Pickup' ? 'Dropoff' : 'Pickup');
      setKind(k);
      // Normal trip: its stop, else the read's match, else the first stop no other screenshot is on yet.
      const onOther = new Set(rows.filter((r) => r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
      const t = duty ? 'new' : row.stop?.id ?? sg?.stop_id ?? stops.find((st) => !onOther.has(st.id))?.id ?? 'new';
      setTarget(t);
      setPickStop(t === 'new');
      // A normal trip starts on its stop's kind; the operator can still say Load / Offload.
      const tStop = !duty && t !== 'new' ? stops.find((st) => st.id === t) : undefined;
      if (tStop) setKind(kindOfStop(tStop));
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
  // The send this one probably repeats: the nearest earlier one already checked (and not itself a repeat).
  const repeats = rows.slice(0, idx).reverse().find((r) => r.checked && r.stop && !r.sameAs) ?? null;
  const looksSame = !!repeats && sameRead(repeats.e, row.e);
  const onPagerScroll = (x: number) => {
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const page = pages[Math.round(x / Math.max(1, shotW))];
      if (!page) return;
      if (page.r.e.id !== id) { tap(); onJump(page.r.e.id); }
      else if (page.k !== docIdx) setDocIdx(page.k);
    }, 140);
  };
  const clock = (iso: string | null) => (iso ? isoToWall(iso, tz).clock.slice(0, 5) : '—');
  /** Arrived from the wheel: never on a day after the screenshot was sent (sent 01:08, 22:36 is the night before — TRP-0586). */
  const arriveFromWheel = (c: string) => arriveOnClock(arriveFrom.iso ?? row.e.at, c, row.e.at, tz, arriveFrom.dayChosen);
  /**
   * Left set on the wheel earlier than Arrived means it is past midnight: it moves to the next day
   * (TestFlight 11 Nov). Worked out from Arrived on every wheel tick, so it no longer sticks on the
   * next day after the wheel spun past Arrived (TestFlight 16 Nov, leftTime.ts). ‹ › still moves it.
   */
  const leftFromWheel = (c: string) => leftOnClock(arrive ?? row.e.at, c, tz, depart);
  const chosen = !duty && target !== 'new' ? stops.find((st) => st.id === target) ?? null : null;
  // Load / Offload is the operator's to say on every trip (TestFlight 7 Nov: "in other trips there
  // should be an option to select offload or load by operator"). Saying the other one than the
  // planned stop's kind saves it as a new stop of that kind at that place.
  const chosenKind: Kind | null = chosen ? kindOfStop(chosen) : null;
  const effKind: Kind = kind;
  const kindSwapped = !!chosen && chosenKind !== kind;
  const loading = effKind === 'Pickup';
  // What the screenshot says for the chosen stop (normal trip), else the send's own read.
  const stopRead = chosen ? readForStop(row.e.docs, chosen) : null;
  const rd = stopRead ?? (sg ? { arrive_at: sg.arrive_at, depart_at: sg.depart_at } : null);
  const usedStops = new Set(rows.filter((r) => r.checked && r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
  /** Another send already sits on the planned stop: a swapped Load / Offload has to be a stop of its own. */
  const swapMakesNew = !!chosen && rows.some((r) => r.e.id !== row.e.id && r.stop?.id === chosen.id);
  // Minutes only: the wheel has no seconds, so 14:39:00 vs 14:39:25 is not "before" (TestFlight 12 Nov).
  const departBad = !!(loading && arrive && depart && Math.floor(Date.parse(depart) / 60_000) < Math.floor(Date.parse(arrive) / 60_000));
  const offFrom = depart ?? arrive;
  /** Normal trip: the offload this load goes with, when no screenshot of its own shows it. */
  const offFrom0 = !duty && loading && !kindSwapped ? chosen : null;
  const offStop = offloadAfter(offFrom0, stops, new Set(rows.flatMap((r) => (r.stop && r.e.id !== row.e.id ? [r.stop.id] : []))));
  const offKey = offStop ? `${row.e.id}|${offStop.id}` : '';
  if (!duty && offFor !== offKey) {
    // Not checked yet: a sure read of the offload's own line; else the time on the stop.
    const r = offStop && chosen && !row.checked ? readOffload(row.e.docs, chosen, offStop) : null;
    setOffFor(offKey);
    setOffGone(false);
    setOffAlso(offStop ? (r && r.confidence >= TRIP_LOG_READ_SURE ? r.at : null) ?? offStop.actual_arrival ?? null : null);
    if (editing === 'off') setEditing(null);
  }
  const offRemoved = !duty && loading && offGone && !offAlso && !!offStop?.actual_arrival;
  const withOff = loading && !!offAlso && (duty || !!offStop);
  const offBad = !!(withOff && offFrom && Math.floor(Date.parse(offAlso!) / 60_000) < Math.floor(Date.parse(offFrom) / 60_000));
  /** A time that hasn't happened yet is on the wrong day: it would push the stop out of order. */
  const futureTime = isFuture(arrive) ? 'Arrived' : loading && isFuture(depart) ? 'Left' : withOff && isFuture(offAlso) ? 'The offload' : null;
  /** Reached stops no screenshot is on: they are not in this check, so their times open from its foot. */
  const bareStops = stops.filter((st) => st.actual_arrival && st.id !== offStop?.id && !rows.some((r) => r.stop?.id === st.id)).length;
  /** A duty's booked stop never reached is hidden from the Stops list: its times, or taking it off, open from here (TestFlight 23 Dec). */
  const leftOver = duty ? stops.filter((st) => !st.actual_arrival && stopRemovable(trip, st.id)).length : 0;
  /** This stop against the ones beside it: reached before the truck left the one before (TRP-0707, 27 Dec). */
  const orderClash = !duty && chosen && arrive && !(kindSwapped && swapMakesNew)
    ? stopOrderClash(stops.map((st, i) => {
      const base = { id: st.id, stop_type: st.stop_type, location_name: stopName(st, i), locationId: st.location?.id ?? null, actual_arrival: st.actual_arrival, actual_departure: st.actual_departure };
      if (st.id === chosen.id) return { ...base, stop_type: kind, actual_arrival: arrive, actual_departure: loading ? depart ?? st.actual_departure : arrive };
      if (offRemoved && st.id === offStop?.id) return { ...base, actual_arrival: null, actual_departure: null };
      return withOff && st.id === offStop?.id ? { ...base, actual_arrival: offAlso } : base;
    }), [chosen.id])
    : null;
  const orderBad = orderClash && !departBad && !offBad ? stopOrderText(orderClash, (iso) => `${f.dayMonth(iso)} ${clock(iso)}`) : null;
  const cantSave = departBad || offBad || !!futureTime || !!orderBad;
  const readArrive = rd?.arrive_at && clock(rd.arrive_at) !== clock(arrive) ? rd.arrive_at : null;
  const readDepart = loading && rd?.depart_at && clock(rd.depart_at) !== clock(depart) ? rd.depart_at : null;
  /** Where the times shown came from, so the office knows what it's confirming. */
  const source = row.checked ? 'Checked earlier'
    : rd?.arrive_at && clock(rd.arrive_at) === clock(arrive) ? 'Read off the screenshot'
      : row.arrive && clock(row.arrive) === clock(arrive) ? 'As the driver tapped' : clock(row.e.at) === clock(arrive) ? 'When it was sent' : 'Set by you';
  const read = editing === 'depart' ? readDepart : editing === 'arrive' ? readArrive : null;
  /**
   * After a save the next screenshot still to check on this trip opens right here (Lazin, 21 Nov
   * 17:52 #10092: "once I set the time it goes back — it should go on to the next one by itself").
   * The boxes on top show ✓ on the one just saved and which one is open now, so it is clear where he
   * is (what confused him on 20 Nov #10055 was the old check jumping trip after trip). After the
   * trip's last one the sheet closes; the next trip is still his tap (trip page's bottom bar).
   * It moves on once the trip has reloaded, so the next one's stop is picked knowing the stop just
   * used (else it offered the same stop again). `advance: false` — Save & send: the share sheet
   * comes first, the check carries on after it.
   */
  const finish = (what: string, { advance = true, removed = false }: { advance?: boolean; removed?: boolean } = {}) => {
    onSaved?.({ n: pos, what, removed });
    if (advance) setPending({ from: row.e.id, index: rows.indexOf(row), note: removed ? what : `#${pos} saved · ${what}`, tries: 0 });
  };

  /** "Riyadh load 3": the place, the kind, and how many of that kind came before. */
  const newName = () => {
    const city = row.e.place ?? (stops[0] ? stopName(stops[0], 0).replace(/\s+(load|offload)\s+\d+$/i, '') : 'Stop');
    if (!duty) return city;
    const word = loading ? 'load' : 'offload';
    const same = stops.filter((st) => st.id !== row.stop?.id && st.stop_type === kind && new RegExp(`\\b${word}\\b`, 'i').test(st.location_name ?? '')).length;
    return `${city} ${word} ${same + 1}`;
  };

  const aiRead = async () => {
    setAiBusy(true);
    setAiNote(null);
    try {
      const r = await operatorService.readTripLogEntry(trip.id, row.e.id);
      const docs = row.e.docs.map((d) => ({ ...d, ai_extracted_json: { ...(d.ai_extracted_json ?? {}), read: r.docs.find((x) => x.id === d.id)?.read ?? null } }));
      // Which stop it says (normal trip, not placed yet), then its times for that stop.
      let stop = chosen;
      if (!duty && !row.stop) {
        const onOther = new Set(rows.filter((r) => r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
        const sgNow = suggestForEntry({ docs, place: row.e.place, stop_id: null }, stops, { taken: onOther });
        if (sgNow?.stop_id) { stop = stops.find((x) => x.id === sgNow.stop_id) ?? stop; setTarget(sgNow.stop_id); if (stop) setKind(kindOfStop(stop)); setPickStop(false); }
      }
      const t = stop ? readForStop(docs, stop) : (() => { const line = entryRead(docs)?.stops.find((x) => x.arrive_at || x.depart_at); return line ? { arrive_at: line.arrive_at ?? null, depart_at: line.depart_at ?? null, confidence: entryRead(docs)!.confidence } : null; })();
      if (t?.arrive_at || t?.depart_at) {
        setArrive((t.arrive_at ?? t.depart_at)!);
        setDepart(t.depart_at ?? null);
        // The offload on the same screenshot too.
        const off = !duty && stop ? offloadAfter(stop, stops, new Set(rows.flatMap((x) => (x.stop && x.e.id !== row.e.id ? [x.stop.id] : [])))) : null;
        const offRead = off && stop ? readOffload(docs, stop, off) : null;
        if (off && offRead) { setOffFor(`${row.e.id}|${off.id}`); setOffAlso(offRead.at); }
        setAiNote(t.confidence >= TRIP_LOG_READ_SURE ? '✨ Read by AI — check and tap Correct' : '✨ Read by AI, not sure — check the times');
      } else {
        setAiNote('✨ AI found no times on this screenshot');
      }
      onDone();
    } catch (err) {
      setAiNote(getApiErrorMessage(err));
    } finally {
      setAiBusy(false);
    }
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
      finish(`Marked as a repeat of #${repeats.n}`);
    } catch (err) {
      Alert.alert('Could not save', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /**
   * Remove: the send's screenshots go to Recently deleted (restorable there). On a normal trip the
   * stop stays — only the wrong screenshot goes (Lazin, 14 Nov #9579: removing it took the Muhayil
   * stop away). A duty's load / offload stop exists only for its screenshot, so it goes with it.
   */
  const remove = async () => {
    if (!removing) { setRemoving(true); return; }
    setSaving(true);
    try {
      if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id, { keepStop: !duty });
      for (const d of row.e.docs) await operatorService.deleteTripPhoto(trip.id, d.id);
      onDone();
      finish(`${capital(noun)} removed`, { removed: true });
    } catch (err) {
      Alert.alert('Could not remove', getApiErrorMessage(err));
    } finally {
      setSaving(false);
      setRemoving(false);
    }
  };

  const save = async (advance = true): Promise<boolean> => {
    if (!arrive || cantSave) return false;
    setSaving(true);
    try {
      const times = { arrive_at: arrive, ...(loading && depart ? { depart_at: depart } : {}), needs_check: false };
      if (!duty) {
        // The offload on the same screenshot, first: saving it twice is harmless, so a retry is safe.
        // Every stop is "kept pending": only this screenshot gets checked, further down.
        if (withOff && offStop && Math.floor(Date.parse(offAlso!) / 60_000) !== Math.floor(Date.parse(offStop.actual_arrival ?? '') / 60_000)) {
          const leftEarlier = !!offStop.actual_departure && Date.parse(offStop.actual_departure) < Date.parse(offAlso!);
          await operatorService.confirmTripTimes(trip.id, [{ stop_id: offStop.id, actual_arrival: offAlso!, ...(leftEarlier ? { actual_departure: offAlso! } : {}) }], stops.map((x) => x.id));
        }
        if (offRemoved && offStop) await operatorService.confirmTripTimes(trip.id, [{ stop_id: offStop.id, actual_arrival: null }], stops.map((x) => x.id));
        if (chosen && kindSwapped && !swapMakesNew) {
          // Nothing else is on the planned stop: it becomes the kind the screenshot shows, instead of a
          // second stop at the same place beside an empty planned one (Lazin, 21 Nov #10059: "double stop").
          if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
          await operatorService.logEntryToStop(trip.id, row.e.id, { action: 'attach', stop_id: chosen.id, stop_type: kind, ...times });
        } else if (chosen && kindSwapped) {
          if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
          // Right after the planned stop, not by time — by time it landed last (Lazin, 14 Nov #9579: "6th stop").
          await operatorService.logEntryToStop(trip.id, row.e.id, { action: 'new', name: stopName(chosen, stops.indexOf(chosen)), stop_type: kind, after_stop_id: chosen.id, ...times });
        } else if (chosen && row.stop?.id === chosen.id) {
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
        finish(`${kindWord(kind)} ${clock(arrive)}${loading && depart ? `–${clock(depart)}` : ''}${chosen ? ` · ${stopName(chosen, stops.indexOf(chosen))}` : ''}${withOff ? ` · Offload ${clock(offAlso)}` : offRemoved ? ' · Offload time removed' : ''}`, { advance });
        return true;
      }
      const changed = !row.stop || row.kind !== kind || clock(row.arrive) !== clock(arrive) || clock(row.depart) !== clock(loading ? depart : null);
      if (withOff) {
        // One screenshot, the load and the offload: the Load stop, and an Offload stop right after it.
        if (row.stop) await operatorService.logEntryOffStop(trip.id, row.e.id);
        await operatorService.logEntryToStop(trip.id, row.e.id, { action: 'new', name: newName(), stop_type: 'Pickup', ...times, offload_at: offAlso! });
      } else if (!row.stop) {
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
      finish(`${kindWord(kind)} ${clock(arrive)}${loading && depart ? `–${clock(depart)}` : ''}${withOff ? ` · Offload ${clock(offAlso)}` : ''}`, { advance });
      return true;
    } catch (err) {
      Alert.alert('Could not save', getApiErrorMessage(err));
      return false;
    } finally {
      setSaving(false);
    }
  };
  /** Save & send: the times, then this screenshot to the customer — one step (Lazin, 11 Nov). */
  const saveAndSend = async () => {
    const entry = row.e;
    if (await save(false)) onSend?.(entry);
  };
  const upd = updateForLogEntry(updates, row.e);
  const alreadySent = !!upd && (sendStatus(upd).state === 'sent' || !!upd.marked_read);
  const customer = trip.customer?.name?.trim() || 'the customer';

  const stopIdx = chosen ? stops.indexOf(chosen) : -1;
  const kc = effKind === 'Pickup' ? LOAD_C : OFF_C;
  /** "Sun 9 Nov": every time says its day (TestFlight 9 Nov: "arrived 9 Nov 23:00, left 10 Nov 01:00"). */
  const dayOf = (iso: string | null) => (iso ? f.dayMonth(iso) : '');
  const timeBox = (which: 'arrive' | 'depart' | 'off', label: string, value: string | null) => (
    <TouchableOpacity style={[s.timeTab, editing === which && s.timeTabOn]} onPress={() => { tap(); if (which === 'depart' && !depart && arrive) setDepart(arrive); setEditing(editing === which ? null : which); }} accessibilityRole="button" accessibilityLabel={`${label} ${value ? `${dayOf(value)} ${clock(value)}` : 'not set'}, tap to change`}>
      <Text style={s.timeTabLabel}>{label}</Text>
      <Text style={[s.timeTabValue, !value && { color: MUTED }]}>{value ? clock(value) : 'Add'}</Text>
      {value ? <Text style={s.timeTabDay}>{dayOf(value)}</Text> : null}
    </TouchableOpacity>
  );
  /** Move the time being edited a day back or forward (a time past midnight). */
  const shiftDay = (days: number) => {
    const move = (iso: string | null) => (iso ? new Date(Date.parse(iso) + days * 86_400_000).toISOString() : iso);
    if (editing === 'arrive') setArrive(move(arrive), true);
    else if (editing === 'depart') setDepart(move(depart));
    else if (editing === 'off') setOffAlso(move(offAlso));
  };
  const longStay = loading ? longStayMin(arrive, depart) : null;
  const editingValue = editing === 'arrive' ? arrive : editing === 'depart' ? depart : editing === 'off' ? offAlso : null;

  return (
    <AppModal visible onClose={onClose} type="bottom-sheet" title={`${capital(noun)} ${pos} of ${rows.length}`} maxHeight="96%">
      <ScrollView keyboardShouldPersistTaps="handled">
        {header}
        {/* Every send of the trip as a small box: ✓ checked, filled = this one, outlined = to check.
            Tap one to check that one instead — he picks, nothing jumps by itself (Lazin #9934, #10055). */}
        {rows.length > 1 ? (
          <View style={s.boxes}>
            {rows.map((r) => {
              const on = r.e.id === row.e.id;
              return (
                <TouchableOpacity key={r.e.id} onPress={() => { if (!on) { tap(); onJump(r.e.id); } }} hitSlop={4}
                  style={[s.box, r.checked && s.boxDone, on && s.boxOn]}
                  accessibilityRole="button" accessibilityState={{ selected: on }}
                  accessibilityLabel={`${capital(noun)} ${r.n}${r.checked ? ', checked' : ', not checked'}`}>
                  {r.checked && !on ? <Check size={12} color={GREEN} strokeWidth={3.2} /> : null}
                  <Text style={[s.boxText, r.checked && { color: GREEN }, on && { color: '#fff' }]}>{r.n}</Text>
                </TouchableOpacity>
              );
            })}
            <Text style={s.boxLeft}>{(() => { const left = rows.filter((r) => !r.checked).length; return left ? `${left} left` : 'all checked'; })()}</Text>
          </View>
        ) : null}
        {savedNote ? (
          <View style={s.savedNote} accessibilityLiveRegion="polite">
            <CircleCheck size={16} color={GREEN} />
            <Text style={s.savedText} numberOfLines={1}>{savedNote}</Text>
          </View>
        ) : null}
        {/* The screenshot. Swipe for the next one. */}
        <View onLayout={(ev) => setShotW(ev.nativeEvent.layout.width)}>
          {shotW > 0 ? (
            <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32}
              onScroll={(ev) => onPagerScroll(ev.nativeEvent.contentOffset.x)}>
              {pages.map(({ r, k }) => (
                <View key={`${r.e.id}-${k}`} style={{ width: shotW }}>
                  {/* Changing a time: the screenshot gets smaller so the wheel has room (owner 4 Nov: "too cramped"). */}
                  <ZoomableImage uri={resolveMediaUrl(r.e.docs[k]?.file_url)} style={[s.shot, { width: shotW, height: editing ? 150 : 250 }]} />
                  {r.e.docs.length > 1 ? (
                    <View style={s.shotMore}><Text style={s.moreText}>{`${k + 1} of ${r.e.docs.length}`}</Text></View>
                  ) : null}
                </View>
              ))}
            </ScrollView>
          ) : null}
          {/* A send with several screenshots: every one of them, tap to see it big
              (TestFlight 8 Nov: "it shows +1, but not able to see that photo"). */}
          {row.e.docs.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.docStrip}>
              {row.e.docs.map((d, k) => (
                <TouchableOpacity key={d.id} onPress={() => { tap(); setDocIdx(k); }} activeOpacity={0.8}
                  accessibilityRole="button" accessibilityLabel={`${capital(noun)} ${k + 1} of ${row.e.docs.length} in this send`} accessibilityState={{ selected: k === docIdx }}>
                  <MediaThumb uri={resolveMediaUrl(d.file_url)} style={[s.docThumb, k === docIdx && s.docThumbOn]} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
          <Text style={s.shotHint} numberOfLines={1}>Sent {f.smart(row.e.at)}{row.e.place ? ` · near ${row.e.place}` : ''}</Text>
          {/* The driver sent the same screen again: say so plainly, with what to do (owner, 11 Nov:
              "Same as #1" as a bare link was confusing). Only when the screenshots read the same. */}
          {!editing && looksSame && repeats ? (
            <View style={s.repeatNote}>
              <Copy size={15} color="#B54708" />
              <Text style={s.repeatText}>Looks like a repeat of #{repeats.n} ({kindWord(repeats.kind!)} {f.time(repeats.arrive)}).</Text>
              <TouchableOpacity style={s.repeatBtn} onPress={() => { tap(); void markSame(); }} accessibilityRole="button" accessibilityLabel={`Mark as a repeat of ${noun} ${repeats.n}`}>
                <Text style={s.repeatBtnText}>Mark as repeat</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {/* Tools as real buttons, each saying what it does. */}
          {!editing ? (
            <View style={s.toolRow}>
{shots ? (
              <TouchableOpacity style={[s.toolBtn, s.toolAi, aiBusy && { opacity: 0.5 }]} disabled={aiBusy} onPress={() => { tap(); void aiRead(); }}
                accessibilityRole="button" accessibilityLabel="Read the times off this screenshot with AI">
                <Sparkles size={14} color={AI} />
                <Text style={[s.toolBtnText, { color: AI }]}>{aiBusy ? 'Reading…' : 'Read times (AI)'}</Text>
              </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={[s.toolBtn, removing && s.toolDanger]} onPress={() => { tap(); void remove(); }} accessibilityRole="button"
                accessibilityLabel={removing ? `Tap again to remove this ${noun}` : `Remove this ${noun}`}>
                <Trash2 size={14} color={removing ? '#fff' : RED} />
                <Text style={[s.toolBtnText, { color: removing ? '#fff' : RED }]}>{removing ? 'Tap again to remove' : 'Remove'}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={[s.toolBtn, { alignSelf: 'flex-end', marginTop: 8, marginBottom: 10 }]} onPress={() => { tap(); setEditing(null); }} accessibilityRole="button">
              <Check size={14} color={INK} />
              <Text style={s.toolBtnText}>Done changing time</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* What it is: the stop (normal trip) or Load / Offload (duty). */}
        {!duty && !pickStop && chosen ? (
          <TouchableOpacity style={s.stopLine} onPress={() => { tap(); setPickStop(true); }} accessibilityRole="button" accessibilityLabel="Change the stop">
            <View style={[s.kind, { backgroundColor: kc.bg }]}><Text style={[s.kindText, { color: kc.fg }]}>{kindWord(effKind)}</Text></View>
            <Text style={s.stopLineName} numberOfLines={1}>{stopIdx + 1} · {stopName(chosen, stopIdx)}{(chosen.leg_index ?? 0) === 1 ? ' (return)' : ''}</Text>
            <Text style={s.link}>Change</Text>
          </TouchableOpacity>
        ) : !duty ? (
          <View style={s.stopChips}>
            {stops.map((st, i) => {
              const on = target === st.id;
              const k: Kind = /pick|load/i.test(st.stop_type ?? '') ? 'Pickup' : 'Dropoff';
              const c = k === 'Pickup' ? LOAD_C : OFF_C;
              return (
                <TouchableOpacity key={st.id} style={[s.stopChip, on && { borderColor: c.fg, backgroundColor: c.bg }]} onPress={() => { tap(); setTarget(st.id); setKind(k); setPickStop(false); }}
                  accessibilityRole="radio" accessibilityState={{ selected: on }}>
                  <Text style={[s.stopName, on && { color: c.fg }]} numberOfLines={1}>{i + 1} · {stopName(st, i)}</Text>
                  <Text style={s.stopKind} numberOfLines={1}>{kindWord(k)}{(st.leg_index ?? 0) === 1 ? ' · return' : ''}{usedStops.has(st.id) ? ' · ✓' : ''}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity style={[s.stopChip, target === 'new' && { borderColor: INK, backgroundColor: '#F4F4F5' }]} onPress={() => { tap(); setTarget('new'); }} accessibilityRole="radio" accessibilityState={{ selected: target === 'new' }}>
              <Text style={s.stopName}>+ New stop</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {kindSwapped && chosen ? (
          <Text style={s.swapNote}>{swapMakesNew
            ? `Planned as ${kindWord(chosenKind!)} and already used — saved as a new ${kindWord(kind)} stop right after it`
            : `Planned as ${kindWord(chosenKind!)} — this stop becomes ${kindWord(kind)}`}</Text>
        ) : null}
        <View style={s.seg}>
            {(['Pickup', 'Dropoff'] as const).map((k) => {
              const on = kind === k;
              const c = k === 'Pickup' ? LOAD_C : OFF_C;
              return (
                <TouchableOpacity key={k} style={[s.segBtn, on && { backgroundColor: c.bg, borderColor: c.fg }]} onPress={() => { tap(); setKind(k); if (k === 'Dropoff') { setOffAlso(null); if (editing === 'depart' || editing === 'off') setEditing(null); } }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                  <Text style={[s.segText, on && { color: c.fg }]}>{kindWord(k)}</Text>
                </TouchableOpacity>
              );
            })}
        </View>

        {/* The times — tap one to change it. */}
        <View style={s.timeTabs}>
          {timeBox('arrive', 'ARRIVED', arrive)}
          {loading ? timeBox('depart', 'LEFT', depart) : null}
        </View>
        {/* One screenshot with the load and the offload (TRP-0593): both stops from it. */}
        {(duty || offStop) && loading && arrive ? (
          offAlso ? (
            <View style={s.offRow}>
              <View style={[s.kind, { backgroundColor: OFF_C.bg }]}><Text style={[s.kindText, { color: OFF_C.fg }]}>Offload</Text></View>
              <View style={{ flex: 1 }}>{timeBox('off', offStop ? `ARRIVED · ${stopName(offStop, stops.indexOf(offStop)).toUpperCase()}` : 'OFFLOAD · SAME SCREENSHOT', offAlso)}</View>
              <TouchableOpacity style={s.offX} onPress={() => { tap(); setOffAlso(null); setOffGone(true); if (editing === 'off') setEditing(null); }} accessibilityRole="button" accessibilityLabel={offStop?.actual_arrival ? 'Remove the offload time' : `No offload on this ${noun}`}>
                <Text style={s.offXText}>✕</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={s.offAdd} onPress={() => { tap(); setOffAlso(offFrom); setEditing('off'); }} accessibilityRole="button">
              <Text style={s.offAddText}>{`+ Offload on this ${noun} too${offStop ? ` · ${stopName(offStop, stops.indexOf(offStop))}` : ''}`}</Text>
            </TouchableOpacity>
          )
        ) : null}
        {offRemoved && offStop ? <Text style={s.swapNote}>{`Saving takes ${clock(offStop.actual_arrival)} off ${stopName(offStop, stops.indexOf(offStop))}`}</Text> : null}
        {!editing ? <Text style={[s.source, aiNote ? { color: AI } : null]}>{aiNote ?? `${source === 'Read off the screenshot' ? '✓ Read off the screenshot' : source} · tap a time to change it`}</Text> : null}
        {read ? (
          <TouchableOpacity style={s.readChip} activeOpacity={0.75} onPress={() => (editing === 'arrive' ? setArrive(read) : setDepart(read))} accessibilityRole="button">
            <ScanText size={14} color="#1D4ED8" />
            <Text style={s.readText}>Screenshot says <Text style={{ fontWeight: '800' }}>{clock(read)}</Text></Text>
            <Text style={s.readUse}>Use</Text>
          </TouchableOpacity>
        ) : null}
        {editing && editingValue ? (
          <View style={s.dayRow}>
            <TouchableOpacity style={s.dayBtn} onPress={() => { tap(); shiftDay(-1); }} accessibilityRole="button" accessibilityLabel="One day earlier"><Text style={s.dayBtnText}>‹</Text></TouchableOpacity>
            <Text style={s.dayText}>{dayOf(editingValue)}</Text>
            <TouchableOpacity style={s.dayBtn} onPress={() => { tap(); shiftDay(1); }} accessibilityRole="button" accessibilityLabel="One day later"><Text style={s.dayBtnText}>›</Text></TouchableOpacity>
          </View>
        ) : null}
        {/* The wheel put Arrived on the day before the send: say so, ‹ › changes it. */}
        {editing === 'arrive' && arrive && !arriveFrom.dayChosen && dayOf(arrive) !== dayOf(row.e.at) ? (
          <Text style={s.shotHint}>{`${dayOf(arrive)}, because the ${noun} was sent ${dayOf(row.e.at)} at ${clock(row.e.at)}. Use ‹ › for another day.`}</Text>
        ) : null}
        {editing ? (
          <TimeWheel key={`${row.e.id}-${editing}`} value={clock(editingValue) === '—' ? clock(row.e.at) : clock(editingValue)}
            onChange={(c) => (editing === 'arrive' ? setArriveAt(arriveFromWheel(c)) : editing === 'off' ? setOffAlso(leftOnClock(offFrom ?? row.e.at, c, tz, offAlso)) : setDepart(leftFromWheel(c)))} />
        ) : null}
        {futureTime ? <Text style={s.error}>{futureTime} is in the future. Check the day.</Text> : null}
        {departBad ? (
          <View style={s.beforeBox}>
            <Text style={s.error}>Left is before arrived — fix one of the two.</Text>
            {/* Past midnight? The office moves it, the app never does by itself (voice note 19 Dec). */}
            {leftNextDay(arrive, depart) ? (
              <TouchableOpacity style={s.nextDayBtn} onPress={() => { tap(); setDepart(leftNextDay(arrive, depart)); }} accessibilityRole="button">
                <Text style={s.nextDayText}>{`Left after midnight? Move it to ${dayOf(leftNextDay(arrive, depart)!)}`}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {offBad ? (
          <View style={s.beforeBox}>
            <Text style={s.error}>The offload is before the load — fix the offload time.</Text>
            {leftNextDay(offFrom, offAlso) ? (
              <TouchableOpacity style={s.nextDayBtn} onPress={() => { tap(); setOffAlso(leftNextDay(offFrom, offAlso)); }} accessibilityRole="button">
                <Text style={s.nextDayText}>{`Offload after midnight? Move it to ${dayOf(leftNextDay(offFrom, offAlso)!)}`}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {orderBad ? (
          <View style={s.beforeBox}>
            <Text style={s.error}>{orderBad}</Text>
            {onStopTimes ? (
              <TouchableOpacity style={s.nextDayBtn} onPress={() => { tap(); onStopTimes(); }} accessibilityRole="button">
                <Text style={s.nextDayText}>Open all stop times</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {!departBad && longStay != null ? <Text style={s.warn}>Left is {stayText(longStay)} after arrived — check the day.</Text> : null}
        {onStopTimes && bareStops ? (
          <TouchableOpacity style={s.bareStops} onPress={() => { tap(); onStopTimes(); }} accessibilityRole="button">
            <Text style={s.bareStopsText}>{`${bareStops} stop${bareStops === 1 ? '' : 's'} without a ${noun} · Edit ${bareStops === 1 ? 'its' : 'their'} times`}</Text>
            <ChevronRight size={15} color="#2563EB" />
          </TouchableOpacity>
        ) : onStopTimes && leftOver ? (
          <TouchableOpacity style={s.bareStops} onPress={() => { tap(); onStopTimes(); }} accessibilityRole="button">
            <Text style={s.bareStopsText}>{`${leftOver} stop${leftOver === 1 ? '' : 's'} not reached · Set the time or remove ${leftOver === 1 ? 'it' : 'them'}`}</Text>
            <ChevronRight size={15} color="#2563EB" />
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      <View style={s.footer}>
        <TouchableOpacity style={[s.save, (saving || cantSave || !!pending) && { opacity: 0.5 }]} disabled={saving || cantSave || !!pending} onPress={() => { tap(); void save(); }} accessibilityRole="button"
          accessibilityLabel={row.checked ? 'Save the corrected times' : 'The times are right: save them'}>
          <Check size={17} color="#fff" strokeWidth={3} />
          <Text style={s.saveText} numberOfLines={1}>{saving ? 'Saving…' : pending ? 'Opening the next one…' : row.checked ? 'Save changes' : 'Times are right · Save'}</Text>
        </TouchableOpacity>
      </View>
      {/* Check and send in one go, so the office doesn't go to Notifications for it (Lazin, 11 Nov #9164). */}
      {onSend && upd ? (
        <TouchableOpacity style={[s.saveSend, alreadySent && s.saveSendDone, (saving || cantSave) && { opacity: 0.5 }]} disabled={saving || cantSave}
          onPress={() => { tap(); void saveAndSend(); }} accessibilityRole="button"
          accessibilityLabel={`Save the times and send this ${noun} to ${customer} on WhatsApp`}>
          <MessageCircle size={17} color={alreadySent ? WA_INK : '#fff'} strokeWidth={2.4} />
          <Text style={[s.saveSendText, alreadySent && { color: WA_INK }]} numberOfLines={1}>
            {alreadySent ? `Save & send again to ${customer}` : `Save & send to ${customer}`}
          </Text>
        </TouchableOpacity>
      ) : null}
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
  listSub: { fontSize: 12.5, color: MUTED, marginTop: 2 },
  countPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  todoBox: { marginTop: 12, borderRadius: 14, backgroundColor: '#FFF8F3', borderWidth: 1, borderColor: '#FAD9C2', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
  todoBoxTitle: { fontSize: 13, fontWeight: '800', color: TODO, letterSpacing: 0.2 },
  todoBoxHint: { fontSize: 12, color: MUTED, marginTop: 2, marginBottom: 4 },
  todoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#F3D9C6' },
  progress: { flexDirection: 'row', gap: 3, marginTop: 10 },
  progressSeg: { flex: 1, height: 6, borderRadius: 3 },
  savedNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: '#E8F5EC' },
  savedText: { flex: 1, fontSize: 13, fontWeight: '700', color: GREEN },
  todoRowNext: { backgroundColor: '#FFF1E6', marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 10 },
  nextTag: { backgroundColor: TODO, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  nextTagText: { fontSize: 9.5, fontWeight: '900', color: '#fff', letterSpacing: 0.6 },
  timeline: { marginTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7', paddingTop: 4 },
  count: { fontSize: 12.5, fontWeight: '800' },
  checkAll: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 12, paddingVertical: 13 },
  checkAllText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  thumb: { width: 46, height: 68, borderRadius: 8, backgroundColor: '#F1F3F7', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E4E4E7' },
  more: { position: 'absolute', right: 3, bottom: 3, backgroundColor: 'rgba(62,60,61,0.75)', borderRadius: 6, paddingHorizontal: 4 },
  moreText: { fontSize: 10.5, fontWeight: '800', color: '#fff' },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  offRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, marginBottom: 8 },
  offX: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F2F4F7' },
  offXText: { fontSize: 15, fontWeight: '800', color: MUTED },
  offAdd: { marginTop: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: OFF_C.fg, borderRadius: 10, paddingVertical: 10, alignItems: 'center', backgroundColor: OFF_C.bg },
  offAddText: { fontSize: 14, fontWeight: '800', color: OFF_C.fg },
  kindText: { fontSize: 12.5, fontWeight: '800' },
  times: { fontSize: 16, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  dwell: { fontSize: 12.5, fontWeight: '600', color: MUTED },
  todo: { fontSize: 13, fontWeight: '800', color: TODO },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  place: { fontSize: 12, color: MUTED, fontWeight: '600', flexShrink: 1 },
  recheck: { fontSize: 12.5, fontWeight: '700', color: '#2563EB' },
  checkBtn: { borderWidth: 1.5, borderColor: INK, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#fff' },
  checkBtnText: { fontSize: 13.5, fontWeight: '800', color: INK },
  // Fill from screenshots (AI)
  actions: { flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 4 },
  numTag: { position: 'absolute', left: 3, top: 3, backgroundColor: 'rgba(62,60,61,0.75)', borderRadius: 6, paddingHorizontal: 5 },
  fillBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: '#C7D2FE', backgroundColor: '#EEF2FF', borderRadius: 12, paddingHorizontal: 14 },
  fillText: { fontSize: 14.5, fontWeight: '800', color: AI },
  filled: { fontSize: 12.5, fontWeight: '700', color: AI, textAlign: 'center', marginTop: 4, marginBottom: 4 },
  rowPlace: { fontSize: 13, fontWeight: '700', color: INK, flexShrink: 1 },
  stopChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  stopChip: { gap: 1, borderWidth: 1.5, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, width: '48.5%', justifyContent: 'center' },
  stopName: { fontSize: 14, fontWeight: '800', color: INK },
  stopKind: { fontSize: 11.5, fontWeight: '600', color: MUTED },
  source: { fontSize: 12, fontWeight: '600', color: MUTED, marginBottom: 6, marginTop: -2 },
  underShot: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6, marginBottom: 12 },
  link: { fontSize: 13, fontWeight: '800', color: '#2563EB' },
  stopLine: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 10 },
  stopLineName: { flex: 1, fontSize: 16, fontWeight: '800', color: INK },
  // Review
  boxes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 10 },
  box: { minWidth: 34, height: 30, borderRadius: 9, borderWidth: 1.5, borderColor: '#F3B48A', backgroundColor: '#FFF8F3', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6 },
  boxDone: { borderColor: '#BBE5C8', backgroundColor: '#E8F5EC' },
  boxOn: { borderColor: INK, backgroundColor: INK },
  boxText: { fontSize: 13, fontWeight: '800', color: TODO, fontVariant: ['tabular-nums'] },
  boxLeft: { fontSize: 12.5, fontWeight: '700', color: MUTED, marginLeft: 4 },
  shotMore: { position: 'absolute', left: 10, bottom: 10, backgroundColor: 'rgba(62,60,61,0.8)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  docStrip: { gap: 8, paddingTop: 8 },
  docThumb: { width: 44, height: 60, borderRadius: 8, backgroundColor: '#F1F3F7', borderWidth: 2, borderColor: 'transparent' },
  docThumbOn: { borderColor: INK },
  shot: { height: 250, borderRadius: 12, backgroundColor: '#F1F3F7' },
  shotHint: { fontSize: 12.5, color: MUTED, marginTop: 8 },
  repeatNote: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: '#FFFAEB', borderWidth: 1, borderColor: '#FEDF89' },
  repeatText: { flex: 1, minWidth: 160, fontSize: 13, fontWeight: '600', color: '#7A2E0E' },
  repeatBtn: { borderRadius: 10, backgroundColor: '#B54708', paddingHorizontal: 12, paddingVertical: 7 },
  repeatBtnText: { fontSize: 13, fontWeight: '800', color: '#fff' },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 12 },
  toolBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1.5, borderColor: '#E4E4E7', backgroundColor: '#fff' },
  toolBtnText: { fontSize: 13, fontWeight: '800', color: INK },
  toolAi: { borderColor: '#C7D2FE', backgroundColor: '#EEF2FF' },
  toolDanger: { backgroundColor: RED, borderColor: RED },
  seg: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  bareStops: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, marginTop: 8 },
  bareStopsText: { fontSize: 13.5, fontWeight: '700', color: '#2563EB' },
  swapNote: { fontSize: 12, fontWeight: '700', color: '#B54708', marginBottom: 6, marginTop: -4 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: '#E4E4E7' },
  segText: { fontSize: 16, fontWeight: '800', color: MUTED },
  timeTabs: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  timeTab: { flex: 1, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  timeTabOn: { borderColor: INK, borderWidth: 1.5 },
  timeTabLabel: { fontSize: 10.5, fontWeight: '800', color: '#8A8A96', letterSpacing: 0.5 },
  timeTabValue: { fontSize: 18, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'], marginTop: 1 },
  timeTabDay: { fontSize: 11.5, fontWeight: '700', color: MUTED, marginTop: 1 },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginBottom: 4 },
  dayBtn: { width: 36, height: 32, borderRadius: 10, borderWidth: 1.5, borderColor: '#E4E4E7', alignItems: 'center', justifyContent: 'center' },
  dayBtnText: { fontSize: 18, fontWeight: '800', color: INK, marginTop: -2 },
  dayText: { fontSize: 14, fontWeight: '800', color: INK, minWidth: 90, textAlign: 'center' },
  readChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EFF4FF', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 },
  readText: { flex: 1, fontSize: 13, color: '#1D4ED8', fontWeight: '600' },
  readUse: { fontSize: 13, fontWeight: '800', color: '#1D4ED8' },
  error: { fontSize: 12.5, fontWeight: '700', color: RED, textAlign: 'center', marginTop: 6 },
  beforeBox: { alignItems: 'center', gap: 6 },
  nextDayBtn: { borderRadius: 10, borderWidth: 1, borderColor: '#F5C2BE', backgroundColor: '#FEF3F2', paddingHorizontal: 12, paddingVertical: 7 },
  nextDayText: { fontSize: 12.5, fontWeight: '700', color: '#B42318' },
  warn: { fontSize: 12.5, fontWeight: '700', color: '#B54708', textAlign: 'center', marginTop: 6 },
  rowSide: { alignItems: 'flex-end', gap: 8 },
  sendPill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 10, backgroundColor: WA },
  sendPillDone: { backgroundColor: WA_LIGHT },
  sendPillText: { fontSize: 13.5, fontWeight: '800', color: '#fff' },
  saveSend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: WA, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12, marginBottom: 10 },
  saveSendDone: { backgroundColor: WA_LIGHT },
  saveSendText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  footer: { flexDirection: 'row', gap: 10, paddingTop: 10, marginBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  skip: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: '#D4D4D8' },
  skipText: { fontSize: 15, fontWeight: '800', color: INK },
  save: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12 },
  saveText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
});
