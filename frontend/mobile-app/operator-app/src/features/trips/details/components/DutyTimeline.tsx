/**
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
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, ScrollView, Alert } from 'react-native';
import { Check, ChevronRight, CircleCheck, Clock3, MapPin, ScanText } from 'lucide-react-native';
import { dutyHours, isDutyCategory, isoToWall, type TripLogSuggestion } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { operatorService, type OperatorTripDetail, type TripPhase } from '../../../../lib/operator';
import { ZoomableImage } from '../../../../components/ZoomableImage';
import { sortedStops, stopName, type Formatters, type Stop } from '../tripDetailsModel';
import { driverLogOf, logSuggestions, type LogEntry } from './DriverLog';
import { Card, INK, MUTED, tap } from './parts';
import { TimeWheel } from './TimeWheel';

const GREEN = '#15803D';
const TODO = '#B54708';
const RED = '#B42318';
const LOAD_C = { fg: '#1D4ED8', bg: '#EFF4FF' };
const OFF_C = { fg: '#7A2E0E', bg: '#FEF0E7' };

type Kind = 'Pickup' | 'Dropoff';

/** 10 or 12 when the trip is a duty (any of the places its type is kept), else null. */
export function dutyOf(trip: OperatorTripDetail): 10 | 12 | null {
  const cats = [trip.rate_category, trip.quotation_line_type, trip.rateCard?.rate_category];
  const c = cats.find((x) => isDutyCategory(x));
  return c ? dutyHours(c) ?? 12 : null;
}

const isChecked = (e: LogEntry) => !!e.stop_id && e.docs.every((d) => d.status === 'Verified');
const kindWord = (k: Kind) => (k === 'Pickup' ? 'Load' : 'Offload');
const span = (min: number) => {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
};

/** Each send with what it stands for: Load / Offload and its times (its stop's once on one). */
interface Row { e: LogEntry; n: number; stop: Stop | null; checked: boolean; kind: Kind | null; arrive: string | null; depart: string | null }

function rowsOf(trip: OperatorTripDetail, stops: Stop[]): Row[] {
  return driverLogOf(trip).map((e, i) => {
    const stop = e.stop_id ? stops.find((s) => s.id === e.stop_id) ?? null : null;
    return {
      e, n: i + 1, stop, checked: isChecked(e),
      kind: stop ? (stop.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff') : null,
      arrive: stop?.actual_arrival ?? null,
      depart: stop?.stop_type === 'Pickup' ? stop?.actual_departure ?? null : null,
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

export function DutyTimeline({ trip, phase, f, tz, onDone, openReview = false }: {
  trip: OperatorTripDetail;
  phase: TripPhase;
  f: Formatters;
  tz: string;
  onDone: () => void;
  /** Opened from a "screenshots to check" notification: start checking straight away. */
  openReview?: boolean;
}) {
  const hours = dutyOf(trip) ?? 12;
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

  const used = clock?.minutes ?? 0;
  const over = used - hours * 60;
  const pct = Math.min(1, used / (hours * 60));

  return (
    <>
      {/* Hours used against the duty — what the customer is billed on. */}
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
            </Text>
          </>
        ) : <Text style={s.meterSub}>Not started yet.</Text>}
      </Card>

      {rows.length ? (
        <Card style={{ paddingVertical: 12, marginBottom: 12 }}>
          <View style={s.listHead}>
            <Text style={s.listTitle}>Loading &amp; offloading</Text>
            <Text style={[s.count, { color: todo.length ? TODO : GREEN }]}>{todo.length ? `${todo.length} to check` : 'All checked'}</Text>
          </View>
          {todo.length ? (
            <TouchableOpacity style={s.checkAll} onPress={() => startReview()} activeOpacity={0.85} accessibilityRole="button">
              <Clock3 size={17} color="#fff" />
              <Text style={s.checkAllText}>Check {todo.length} screenshot{todo.length === 1 ? '' : 's'}</Text>
              <ChevronRight size={17} color="#fff" />
            </TouchableOpacity>
          ) : null}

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
                  {r.checked && r.kind ? (
                    <>
                      <View style={s.kindRow}>
                        <View style={[s.kind, { backgroundColor: c.bg }]}><Text style={[s.kindText, { color: c.fg }]}>{kindWord(r.kind)}</Text></View>
                        <CircleCheck size={15} color={GREEN} />
                      </View>
                      <Text style={s.times}>
                        {f.time(r.arrive)}{r.depart ? ` → ${f.time(r.depart)}` : ''}
                        {r.depart && r.arrive ? <Text style={s.dwell}>  · {span((Date.parse(r.depart) - Date.parse(r.arrive)) / 60_000)}</Text> : null}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={[s.todo]}>Not checked yet</Text>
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

      <DutyReview trip={trip} rows={rows} stops={stops} queue={queue} f={f} tz={tz}
        onClose={() => setQueue(null)} onNext={(rest) => setQueue(rest.length ? rest : null)} onDone={onDone} />
    </>
  );
}

const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/**
 * One screenshot at a time, big: Load or Offload, the times, Save → the next one.
 * Pre-filled from the screenshot read when there is one, else from the order
 * (a load is followed by an offload) and the time it was sent.
 */
function DutyReview({ trip, rows, stops, queue, f, tz, onClose, onNext, onDone }: {
  trip: OperatorTripDetail; rows: Row[]; stops: Stop[]; queue: string[] | null; f: Formatters; tz: string;
  onClose: () => void; onNext: (rest: string[]) => void; onDone: () => void;
}) {
  const id = queue?.[0] ?? null;
  const row = rows.find((r) => r.e.id === id) ?? null;
  const sg: TripLogSuggestion | undefined = useMemo(() => (row ? logSuggestions(rows.map((r) => r.e), stops).get(row.e.id) : undefined), [row, rows, stops]);
  const [kind, setKind] = useState<Kind>('Pickup');
  const [arrive, setArrive] = useState<string | null>(null);
  const [depart, setDepart] = useState<string | null>(null);
  const [editing, setEditing] = useState<'arrive' | 'depart'>('arrive');
  const [saving, setSaving] = useState(false);
  const [shotW, setShotW] = useState(0);
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (id !== shownFor) {
    setShownFor(id);
    setEditing('arrive');
    if (row) {
      // Load / offload: its stop's, else the read's, else the opposite of the one before it.
      const before = rows.slice(0, rows.indexOf(row)).reverse().find((r) => r.kind);
      const k: Kind = row.kind ?? sg?.stop_type ?? (before?.kind === 'Pickup' ? 'Dropoff' : 'Pickup');
      setKind(k);
      setArrive(row.arrive ?? sg?.arrive_at ?? row.e.at);
      setDepart(row.depart ?? sg?.depart_at ?? null);
    }
  }
  if (!row) return null;

  const pos = rows.indexOf(row) + 1;
  const clock = (iso: string | null) => (iso ? isoToWall(iso, tz).clock : '—');
  /** The wheel turns the clock; the day is the send's (a clock well after the send is the day before). */
  const withClock = (c: string) => {
    const sent = new Date(row.e.at).getTime();
    let ms = sent + (secsOf(c) - secsOf(isoToWall(row.e.at, tz).clock)) * 1000;
    if (ms - sent > 3 * 3600_000) ms -= 24 * 3600_000;
    return new Date(ms).toISOString();
  };
  const loading = kind === 'Pickup';
  const departBad = !!(loading && arrive && depart && Date.parse(depart) < Date.parse(arrive));
  const readArrive = sg?.arrive_at && clock(sg.arrive_at) !== clock(arrive) ? sg.arrive_at : null;
  const readDepart = loading && sg?.depart_at && clock(sg.depart_at) !== clock(depart) ? sg.depart_at : null;
  const read = editing === 'arrive' ? readArrive : readDepart;
  const rest = (queue ?? []).slice(1);

  /** "Riyadh load 3": the place, the kind, and how many of that kind came before. */
  const newName = () => {
    const city = row.e.place ?? (stops[0] ? stopName(stops[0], 0) : 'Stop');
    const word = loading ? 'load' : 'offload';
    const same = stops.filter((st) => st.id !== row.stop?.id && st.stop_type === kind && new RegExp(`\\b${word}\\b`, 'i').test(st.location_name ?? '')).length;
    return `${city} ${word} ${same + 1}`;
  };

  const save = async () => {
    if (!arrive || departBad) return;
    setSaving(true);
    try {
      const times = { arrive_at: arrive, ...(loading && depart ? { depart_at: depart } : {}), needs_check: false };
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
    <AppModal visible onClose={onClose} type="bottom-sheet" title={`Screenshot ${pos} of ${rows.length}${rest.length ? ` · ${rest.length} more after` : ''}`} maxHeight="96%">
      <ScrollView keyboardShouldPersistTaps="handled">
        <View onLayout={(ev) => setShotW(ev.nativeEvent.layout.width)}>
          {shotW > 0 ? (
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
              {row.e.docs.map((d) => <ZoomableImage key={d.id} uri={resolveMediaUrl(d.file_url)} style={[s.shot, { width: shotW }]} />)}
            </ScrollView>
          ) : null}
          <Text style={s.shotHint}>
            Sent {f.smart(row.e.at)}{row.e.place ? ` · near ${row.e.place}` : ''} · {row.e.docs.length > 1 ? 'swipe, ' : ''}pinch to zoom
          </Text>
        </View>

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

        <View style={s.footer}>
          {rest.length ? (
            <TouchableOpacity style={s.skip} onPress={() => onNext(rest)} accessibilityRole="button"><Text style={s.skipText}>Skip</Text></TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[s.save, (saving || departBad) && { opacity: 0.5 }]} disabled={saving || departBad} onPress={() => { tap(); void save(); }} accessibilityRole="button">
            <Check size={17} color="#fff" strokeWidth={3} />
            <Text style={s.saveText} numberOfLines={1}>
              {saving ? 'Saving…' : `${kindWord(kind)} ${clock(arrive).slice(0, 5)}${loading && depart ? `–${clock(depart).slice(0, 5)}` : ''} · ${rest.length ? 'save & next' : 'save'}`}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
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
  // Review
  shot: { height: 280, borderRadius: 12, backgroundColor: '#F1F3F7' },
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
  footer: { flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 10 },
  skip: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: '#D4D4D8' },
  skipText: { fontSize: 15, fontWeight: '800', color: INK },
  save: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12 },
  saveText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
});
