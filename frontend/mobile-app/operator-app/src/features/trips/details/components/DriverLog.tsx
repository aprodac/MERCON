/**
 * Driver's log — a customer-app trip run as a trip log (shared-types tripLog):
 * the driver sends screenshots as the trip goes, with no stops. Each send shows
 * here with its time, place and screenshots; the office says which stop it is
 * and confirms its time in ONE step (LogStopSheet).
 *
 * Client 1–2 Nov (voice notes 6939 / 7086): "Make stop" and "Edit time" were two
 * buttons, then the time had to be confirmed again under Stops — "no rhythm",
 * "confusing for the operator". Now one button per send, one sheet, one save:
 * the stop and its checked time are saved together. A send already on a stop
 * keeps its screenshot visible so it can be tapped, zoomed and rechecked.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronUp, CircleCheck, Clock3, MapPin, ScanText, Sparkles } from 'lucide-react-native';
import { asCheckDocs, isoToWall, onLiveStops, tripLogEntries, suggestForEntry, type TripLogEntry, type TripLogSuggestion } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { operatorService, type OperatorTripDetail, type OperatorTripDocument } from '../../../../lib/operator';
import { ZoomableImage } from '../../../../components/ZoomableImage';
import { sortedStops, stopName } from '../tripDetailsModel';
import { leftNextDay, leftOnClock, longStayMin, stayText } from './leftTime';
import { Card, INK, MUTED, SectionHead, tap } from './parts';
import { TimeWheel } from './TimeWheel';

export type LogEntry = TripLogEntry<OperatorTripDocument>;

/** The driver's sends — and screenshots put straight on a stop, as sends of their own (shared-types asCheckDocs). */
export const driverLogOf = (trip: OperatorTripDetail): LogEntry[] =>
  onLiveStops(tripLogEntries(asCheckDocs(trip.documents ?? [])), trip.stops ?? []);

/** What the screenshots say each open send is: a stop, LOAD / UNLOAD, arrived, left. Two sends never claim one stop. */
export function logSuggestions(entries: LogEntry[], stops: ReturnType<typeof sortedStops>): Map<string, TripLogSuggestion> {
  const out = new Map<string, TripLogSuggestion>();
  const taken = new Set(entries.map((e) => e.stop_id).filter((x): x is string => !!x));
  let openIndex = 0;
  for (const e of entries) {
    if (e.stop_id) continue;
    const sg = suggestForEntry(e, stops, { taken, openIndex });
    openIndex += 1;
    if (!sg) continue;
    if (sg.stop_id) taken.add(sg.stop_id);
    out.set(e.id, sg);
  }
  return out;
}

const GREEN = '#15803D';
const TODO = '#B54708';

export function DriverLog({ trip, f, onOpen, onPick, onCheckTimes, onDone }: {
  trip: OperatorTripDetail;
  f: { time: (iso?: string | null) => string; smart: (iso?: string | null) => string };
  onOpen: (entry: LogEntry, index: number) => void;
  /** Open the one sheet that sets the stop and the time together. */
  onPick: (entry: LogEntry) => void;
  /** Recheck the times of a stop the send is already on. */
  onCheckTimes: (stopId: string) => void;
  onDone: () => void;
}) {
  const entries = useMemo(() => driverLogOf(trip), [trip]);
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const suggestions = useMemo(() => logSuggestions(entries, stops), [entries, stops]);
  if (entries.length === 0) return null;

  /** A sure read: one tap saves the stop and its times, checked. */
  const confirm = async (e: LogEntry, sg: TripLogSuggestion) => {
    setConfirming(e.id);
    try {
      const times = { arrive_at: sg.arrive_at ?? undefined, depart_at: sg.depart_at ?? undefined, needs_check: false };
      await operatorService.logEntryToStop(trip.id, e.id, sg.action === 'attach' && sg.stop_id
        ? { action: 'attach', stop_id: sg.stop_id, ...times }
        : { action: 'new', name: sg.name, stop_type: sg.stop_type, ...times });
      onDone();
    } catch (err) {
      Alert.alert('Could not save', getApiErrorMessage(err));
    } finally {
      setConfirming(null);
    }
  };
  const undoStop = (e: LogEntry, stopIdx: number) => {
    const name = stopName(stops[stopIdx], stopIdx);
    Alert.alert('Take it off the stop?', `This send comes off Stop ${stopIdx + 1} · ${name}. A stop made for it is removed; a stop it was added to gets its earlier times back.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Take off',
        style: 'destructive',
        onPress: async () => {
          setUndoing(e.id);
          try {
            await operatorService.logEntryOffStop(trip.id, e.id);
            onDone();
          } catch (err) {
            Alert.alert('Could not undo', getApiErrorMessage(err));
          } finally {
            setUndoing(null);
          }
        },
      },
    ]);
  };
  const isConfirmed = (e: LogEntry) => e.docs.every((d) => d.status === 'Verified');
  // To do: not on a stop yet, or on one with its time still unchecked.
  const todo = entries.filter((e) => !e.stop_id || !isConfirmed(e)).length;
  const doneCount = entries.length - todo;

  // Everything done: one line (tap to open and review).
  if (todo === 0 && !expanded) {
    return (
      <TouchableOpacity style={s.folded} onPress={() => { tap(); setExpanded(true); }} activeOpacity={0.8} accessibilityRole="button">
        <CircleCheck size={16} color={GREEN} />
        <Text style={s.foldedText} numberOfLines={1}>{"Driver's screenshots"} · all {entries.length} done</Text>
        <Text style={s.review}>Review</Text>
        <ChevronDown size={16} color={MUTED} />
      </TouchableOpacity>
    );
  }

  return (
    <Card style={{ paddingVertical: 12, marginBottom: 12 }}>
      <SectionHead
        title={"Driver's screenshots"}
        right={todo ? <Text style={s.count}>{doneCount}/{entries.length} done</Text> : (
          <TouchableOpacity onPress={() => setExpanded(false)} hitSlop={8} style={s.hide} accessibilityRole="button">
            <Text style={s.allDone}>All done</Text>
            <ChevronUp size={14} color={GREEN} />
          </TouchableOpacity>
        )}
      />
      {/* Progress bar: how far through the sends the office is. */}
      <View style={s.bar}><View style={[s.barFill, { width: `${(doneCount / entries.length) * 100}%` }]} /></View>
      <Text style={s.lead}>For each screenshot: pick its stop and check the time on it. One tap saves both.</Text>
      {entries.map((e, i) => {
        const stopIdx = e.stop_id ? stops.findIndex((st) => st.id === e.stop_id) : -1;
        const placed = stopIdx >= 0;
        const confirmed = placed && isConfirmed(e);
        const sg = placed ? undefined : suggestions.get(e.id);
        const sure = !!sg && !sg.needs_check && !!sg.arrive_at;
        return (
          <View key={e.id} style={[s.row, i > 0 && s.rowLine]}>
            {/* The screenshot first — it is what the office reads the time off. Always shown, also once done, so it can be rechecked. */}
            <View style={s.rowMain}>
              <TouchableOpacity onPress={() => { tap(); onOpen(e, 0); }} activeOpacity={0.85} accessibilityRole="imagebutton" accessibilityLabel={`Open screenshot of send ${i + 1}`}>
                <Image source={{ uri: resolveMediaUrl(e.docs[0]?.file_url) ?? undefined }} style={s.thumb} />
                {e.docs.length > 1 ? <View style={s.thumbMore}><Text style={s.thumbMoreText}>+{e.docs.length - 1}</Text></View> : null}
                <View style={[s.badge, confirmed ? s.badgeOk : s.badgeTodo]}>
                  {confirmed ? <Check size={11} color="#fff" strokeWidth={3.2} /> : <Text style={s.badgeText}>{i + 1}</Text>}
                </View>
              </TouchableOpacity>

              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={s.time}>Sent {f.smart(e.at)}</Text>
                {e.place ? (
                  <View style={s.placeRow}>
                    <MapPin size={12} color={MUTED} />
                    <Text style={s.place} numberOfLines={1}>near {e.place}</Text>
                  </View>
                ) : null}

                {placed ? (
                  <>
                    <Text style={s.stopLine} numberOfLines={1}>Stop {stopIdx + 1} · {stopName(stops[stopIdx], stopIdx)}</Text>
                    {confirmed ? (
                      <>
                        <View style={s.stateRow}>
                          <CircleCheck size={13} color={GREEN} />
                          <Text style={[s.state, { color: GREEN }]}>Time confirmed</Text>
                        </View>
                        <View style={s.stateRow}>
                          <TouchableOpacity onPress={() => { tap(); onCheckTimes(e.stop_id!); }} hitSlop={6} accessibilityRole="button" accessibilityLabel="Recheck the time">
                            <Text style={s.link}>Recheck</Text>
                          </TouchableOpacity>
                          <Text style={s.dot}>·</Text>
                          <TouchableOpacity onPress={() => undoStop(e, stopIdx)} disabled={undoing === e.id} hitSlop={6} accessibilityRole="button" accessibilityLabel="Wrong stop: take this send off it">
                            <Text style={s.undoSmall}>{undoing === e.id ? 'Taking off…' : 'Wrong stop?'}</Text>
                          </TouchableOpacity>
                        </View>
                      </>
                    ) : (
                      <Text style={[s.state, { color: TODO }]}>Time not confirmed yet</Text>
                    )}
                  </>
                ) : sg ? (
                  // Read off the screenshot — shown as a proposal; nothing is saved until the office says so.
                  <View style={s.suggest}>
                    <Sparkles size={12} color="#5B34B0" />
                    <Text style={s.suggestText} numberOfLines={2}>
                      {sg.stop_index != null ? `Stop ${sg.stop_index + 1} · ` : 'New stop · '}{sg.name} · {sg.stop_type === 'Pickup' ? 'Loading' : 'Offloading'}
                      {sg.arrive_at ? ` · arrived ${f.time(sg.arrive_at)}` : ''}{sg.depart_at ? ` · left ${f.time(sg.depart_at)}` : ''}
                    </Text>
                  </View>
                ) : (
                  <Text style={[s.state, { color: TODO }]}>Not on a stop yet</Text>
                )}
              </View>
            </View>

            {/* One action per send. */}
            {placed ? (
              confirmed ? null : (
                <View style={s.actions}>
                  <TouchableOpacity style={[s.btn, s.primary, { flex: 1 }]} onPress={() => { tap(); onCheckTimes(e.stop_id!); }} activeOpacity={0.85} accessibilityRole="button">
                    <Clock3 size={15} color="#fff" />
                    <Text style={[s.btnText, { color: '#fff' }]}>Confirm time</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => undoStop(e, stopIdx)} disabled={undoing === e.id} hitSlop={8} accessibilityRole="button">
                    <Text style={s.undo}>{undoing === e.id ? 'Taking off…' : 'Wrong stop?'}</Text>
                  </TouchableOpacity>
                </View>
              )
            ) : sure ? (
              <View style={s.actions}>
                <TouchableOpacity style={[s.btn, s.primary, { flex: 1 }, confirming === e.id && { opacity: 0.5 }]} disabled={confirming !== null} onPress={() => { tap(); void confirm(e, sg!); }} accessibilityRole="button" accessibilityLabel="Looks right: save this stop and time">
                  <Check size={15} color="#fff" strokeWidth={3} />
                  <Text style={[s.btnText, { color: '#fff' }]}>{confirming === e.id ? 'Saving…' : 'Looks right · save'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btn} onPress={() => { tap(); onPick(e); }} activeOpacity={0.8} accessibilityRole="button">
                  <Text style={s.btnText}>Change</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={[s.btn, s.primary, s.full]} onPress={() => { tap(); onPick(e); }} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Set the stop and time of send ${i + 1}`}>
                <Clock3 size={15} color="#fff" />
                <Text style={[s.btnText, { color: '#fff' }]}>Set stop & time</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </Card>
  );
}

const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/**
 * Pick the stop for a send AND check its time, saved together — so the time is
 * confirmed in the same place (client 2 Nov: "make it doable in a single place").
 * The screenshot sits on top, pinch to zoom, so the time is read right there.
 */
export function LogStopSheet({ trip, entry, f, tz, onClose, onDone }: {
  trip: OperatorTripDetail;
  entry: LogEntry | null;
  f: { smart: (iso?: string | null) => string; time?: (iso?: string | null) => string };
  tz: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const sg = useMemo(() => (entry ? logSuggestions(driverLogOf(trip), stops).get(entry.id) : undefined), [trip, stops, entry]);
  // Which stop: an existing one (its id) or 'new'.
  const [target, setTarget] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'Pickup' | 'Dropoff'>('Dropoff');
  const [arrive, setArrive] = useState<string | null>(null);
  const [depart, setDepart] = useState<string | null>(null);
  const [editing, setEditing] = useState<'arrive' | 'depart'>('arrive');
  const [saving, setSaving] = useState(false);
  const [shotW, setShotW] = useState(0);
  const [shownFor, setShownFor] = useState<LogEntry | null>(null);
  // Fresh form for each send, prefilled from what the screenshot reads.
  if (entry !== shownFor) {
    setShownFor(entry);
    setEditing('arrive');
    if (entry) {
      setTarget(sg ? (sg.action === 'attach' && sg.stop_id ? sg.stop_id : 'new') : null);
      setName(sg?.name ?? entry.place ?? '');
      setType(sg?.stop_type ?? 'Dropoff');
      setArrive(sg?.arrive_at ?? entry.at);
      setDepart(sg?.depart_at ?? null);
    }
  }

  const chosen = target && target !== 'new' ? stops.find((st) => st.id === target) : null;
  const isLoading = target === 'new' ? type === 'Pickup' : chosen?.stop_type === 'Pickup';
  const clock = (iso: string | null) => (iso ? isoToWall(iso, tz).clock.slice(0, 5) : '—');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayOf = (iso: string) => { const [, m, d] = isoToWall(iso, tz).date.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]}`; };

  /**
   * The wheel turns the clock only. The day is the send's: a stop is reached
   * before (or at) its send, so a clock well after the send means the day before
   * (sent 00:10, arrived 23:50).
   */
  const withClock = (c: string) => {
    if (!entry) return null;
    const sent = new Date(entry.at).getTime();
    let ms = sent + (secsOf(c) - secsOf(isoToWall(entry.at, tz).clock)) * 1000;
    if (ms - sent > 3 * 3600_000) ms -= 24 * 3600_000;
    return new Date(ms).toISOString();
  };
  // To the minute: the wheel sets no seconds (TestFlight 12 Nov).
  /** Left earlier than Arrived on the wheel is past midnight: the next day (TestFlight 11 Nov), worked out from Arrived on every tick (leftTime.ts). */
  const leftFromWheel = (c: string) => (arrive ? leftOnClock(arrive, c, tz, depart) : withClock(c));
  const departBad = !!(arrive && depart && Math.floor(Date.parse(depart) / 60_000) < Math.floor(Date.parse(arrive) / 60_000));
  const canSave = !!entry && !!target && !!arrive && !departBad && (target !== 'new' || !!name.trim()) && !saving;

  const save = async () => {
    if (!entry || !target || !arrive) return;
    setSaving(true);
    try {
      // The office checked the time against the screenshot here: it is saved as confirmed.
      const times = { arrive_at: arrive, ...(isLoading && depart ? { depart_at: depart } : {}), needs_check: false };
      await operatorService.logEntryToStop(trip.id, entry.id, target === 'new'
        ? { action: 'new', name: name.trim(), stop_type: type, ...times }
        : { action: 'attach', stop_id: target, ...times });
      onDone();
      onClose();
    } catch (e) {
      Alert.alert('Could not save', getApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const readArrive = sg?.arrive_at && clock(sg.arrive_at) !== clock(arrive) ? sg.arrive_at : null;
  const readDepart = sg?.depart_at && clock(sg.depart_at) !== clock(depart) ? sg.depart_at : null;
  const stopLabel = target === 'new' ? (name.trim() || 'new stop') : chosen ? `Stop ${stops.indexOf(chosen) + 1} · ${stopName(chosen, stops.indexOf(chosen))}` : '';

  return (
    <AppModal visible={!!entry} onClose={onClose} type="bottom-sheet" title={entry ? `Screenshot sent ${f.smart(entry.at)}` : ''} maxHeight="94%">
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* The screenshot, big enough to read; swipe if there are more, pinch to zoom. */}
        {entry ? (
          <View onLayout={(ev) => setShotW(ev.nativeEvent.layout.width)}>
            {shotW > 0 ? (
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
                {entry.docs.map((d) => (
                  <ZoomableImage key={d.id} uri={resolveMediaUrl(d.file_url)} style={[s.shot, { width: shotW }]} />
                ))}
              </ScrollView>
            ) : null}
            <Text style={s.shotHint}>{entry.docs.length > 1 ? `${entry.docs.length} screenshots · swipe · ` : ''}pinch to zoom</Text>
          </View>
        ) : null}

        {/* 1 · Which stop */}
        <Text style={s.cap}>1 · Which stop is this?</Text>
        <View style={s.choices}>
          {stops.map((st, i) => {
            const on = target === st.id;
            return (
              <TouchableOpacity key={st.id} style={[s.choice, on && s.choiceOn]} onPress={() => { tap(); setTarget(st.id); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <View style={[s.radio, on && s.radioOn]}>{on ? <Check size={12} color="#fff" strokeWidth={3.2} /> : null}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.choiceName} numberOfLines={1}>{i + 1} · {stopName(st, i)}</Text>
                  <Text style={s.choiceSub} numberOfLines={1}>
                    {st.stop_type === 'Pickup' ? 'Loading' : 'Offloading'}{st.actual_arrival ? ` · arrived ${f.smart(st.actual_arrival)}` : ''}
                    {sg?.stop_id === st.id ? ' · matches the screenshot' : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity style={[s.choice, target === 'new' && s.choiceOn]} onPress={() => { tap(); setTarget('new'); }} accessibilityRole="radio" accessibilityState={{ selected: target === 'new' }}>
            <View style={[s.radio, target === 'new' && s.radioOn]}>{target === 'new' ? <Check size={12} color="#fff" strokeWidth={3.2} /> : null}</View>
            <Text style={[s.choiceName, { flex: 1 }]}>A new stop</Text>
          </TouchableOpacity>
          {target === 'new' ? (
            <View style={s.newBox}>
              <TextInput value={name} onChangeText={setName} placeholder="Place name, e.g. Riyadh load 3" style={s.input} placeholderTextColor="#A1A1AA" />
              <View style={s.seg}>
                {([['Pickup', 'Loading'], ['Dropoff', 'Offloading']] as const).map(([v, label]) => (
                  <TouchableOpacity key={v} style={[s.segBtn, type === v && s.segOn]} onPress={() => setType(v)} accessibilityRole="radio" accessibilityState={{ selected: type === v }}>
                    <Text style={[s.segText, type === v && s.segTextOn]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
        </View>

        {/* 2 · The time, checked against the screenshot above */}
        <Text style={[s.cap, { marginTop: 16 }]}>2 · Check the time on the screenshot</Text>
        <View style={s.timeTabs}>
          <TouchableOpacity style={[s.timeTab, editing === 'arrive' && s.timeTabOn]} onPress={() => setEditing('arrive')} accessibilityRole="tab" accessibilityState={{ selected: editing === 'arrive' }}>
            <Text style={s.timeTabLabel}>ARRIVED</Text>
            <Text style={s.timeTabValue}>{clock(arrive)}</Text>
          </TouchableOpacity>
          {isLoading ? (
            <TouchableOpacity style={[s.timeTab, editing === 'depart' && s.timeTabOn]} onPress={() => { setEditing('depart'); if (!depart && arrive) setDepart(arrive); }} accessibilityRole="tab" accessibilityState={{ selected: editing === 'depart' }}>
              <Text style={s.timeTabLabel}>LEFT</Text>
              <Text style={[s.timeTabValue, !depart && { color: MUTED }]}>{depart ? clock(depart) : 'Add'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {(editing === 'arrive' ? readArrive : readDepart) ? (
          <TouchableOpacity style={s.readChip} activeOpacity={0.75} onPress={() => (editing === 'arrive' ? setArrive(sg!.arrive_at) : setDepart(sg!.depart_at))} accessibilityRole="button">
            <ScanText size={14} color="#1D4ED8" />
            <Text style={s.readText}>Screenshot reads <Text style={{ fontWeight: '800' }}>{clock(editing === 'arrive' ? readArrive : readDepart)}</Text></Text>
            <Text style={s.readUse}>Use</Text>
          </TouchableOpacity>
        ) : null}
        {entry && (editing === 'arrive' || depart) ? (
          <TimeWheel
            key={`${entry.id}-${editing}`}
            value={clock(editing === 'arrive' ? arrive : depart) === '—' ? clock(entry.at) : clock(editing === 'arrive' ? arrive : depart)}
            onChange={(c) => (editing === 'arrive' ? setArrive(withClock(c)) : setDepart(leftFromWheel(c)))}
          />
        ) : null}
        {editing === 'depart' && depart ? (
          <TouchableOpacity onPress={() => { setDepart(null); setEditing('arrive'); }} hitSlop={8} style={{ alignSelf: 'center', marginTop: 4 }}>
            <Text style={s.clear}>{'No "left" time'}</Text>
          </TouchableOpacity>
        ) : null}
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
        {!departBad && longStayMin(arrive, depart) != null ? <Text style={s.warn}>Left is {stayText(longStayMin(arrive, depart)!)} after arrived — check the day.</Text> : null}

        <TouchableOpacity style={[s.save, !canSave && { opacity: 0.45 }]} disabled={!canSave} onPress={() => { tap(); void save(); }} accessibilityRole="button">
          <Check size={17} color="#fff" strokeWidth={3} />
          <Text style={s.saveText} numberOfLines={1}>
            {saving ? 'Saving…' : !target ? 'Pick a stop first' : `Save · ${stopLabel} · ${clock(arrive)}`}
          </Text>
        </TouchableOpacity>
        <Text style={s.saveNote}>Saves the stop and marks its time as confirmed.</Text>
      </ScrollView>
    </AppModal>
  );
}

const s = StyleSheet.create({
  folded: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E4E4E7', paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  foldedText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: INK },
  review: { fontSize: 12.5, fontWeight: '800', color: '#2563EB' },
  hide: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  count: { fontSize: 12.5, fontWeight: '800', color: TODO },
  allDone: { fontSize: 12, fontWeight: '800', color: GREEN },
  bar: { height: 5, borderRadius: 3, backgroundColor: '#F1F1F3', overflow: 'hidden', marginTop: 8 },
  barFill: { height: 5, borderRadius: 3, backgroundColor: GREEN },
  lead: { fontSize: 12.5, color: MUTED, marginTop: 8, marginBottom: 4 },
  row: { paddingVertical: 12, gap: 10 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  rowMain: { flexDirection: 'row', gap: 12 },
  thumb: { width: 56, height: 84, borderRadius: 10, backgroundColor: '#F1F3F7', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E4E4E7' },
  thumbMore: { position: 'absolute', right: 4, bottom: 4, backgroundColor: 'rgba(62,60,61,0.75)', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  thumbMoreText: { fontSize: 11, fontWeight: '800', color: '#fff' },
  badge: { position: 'absolute', left: -6, top: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  badgeOk: { backgroundColor: GREEN },
  badgeTodo: { backgroundColor: INK },
  badgeText: { fontSize: 11, fontWeight: '800', color: '#fff' },
  time: { fontSize: 14.5, fontWeight: '800', color: INK },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  place: { fontSize: 12.5, color: MUTED, fontWeight: '600', flexShrink: 1 },
  stopLine: { fontSize: 13.5, fontWeight: '700', color: INK, marginTop: 2 },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  state: { fontSize: 12.5, fontWeight: '700' },
  link: { fontSize: 12.5, fontWeight: '700', color: '#2563EB' },
  suggest: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, backgroundColor: '#F5F2FD', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, marginTop: 2 },
  suggestText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#3B2470' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { fontSize: 12.5, color: '#A1A1AA' },
  undoSmall: { fontSize: 12, fontWeight: '600', color: '#8A8A96', textDecorationLine: 'underline' },
  undo: { fontSize: 12.5, fontWeight: '700', color: MUTED, textDecorationLine: 'underline' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#D4D4D8', borderRadius: 12, paddingVertical: 11, paddingHorizontal: 16 },
  primary: { backgroundColor: INK, borderColor: INK },
  full: { alignSelf: 'stretch' },
  btnText: { color: INK, fontSize: 14, fontWeight: '800' },
  // Sheet
  shot: { height: 240, borderRadius: 12, backgroundColor: '#F1F3F7' },
  shotHint: { fontSize: 11.5, color: MUTED, textAlign: 'center', marginTop: 4, marginBottom: 12 },
  cap: { fontSize: 12, fontWeight: '800', color: MUTED, textTransform: 'uppercase', marginBottom: 8, letterSpacing: 0.3 },
  choices: { gap: 5 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7 },
  choiceOn: { borderColor: INK, backgroundColor: '#F6F6F7' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#C4C4CC', alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: INK, borderColor: INK },
  choiceName: { fontSize: 14, fontWeight: '700', color: INK },
  choiceSub: { fontSize: 12, color: MUTED, marginTop: 1 },
  newBox: { paddingHorizontal: 4, paddingTop: 2 },
  input: { borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: INK },
  seg: { flexDirection: 'row', backgroundColor: '#F1F1F3', borderRadius: 12, padding: 3, marginTop: 8 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segOn: { backgroundColor: '#fff' },
  segText: { fontSize: 14, fontWeight: '700', color: MUTED },
  segTextOn: { color: INK },
  timeTabs: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  timeTab: { flex: 1, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  timeTabOn: { borderColor: INK, borderWidth: 1.5 },
  timeTabLabel: { fontSize: 10.5, fontWeight: '800', color: '#8A8A96', letterSpacing: 0.5 },
  timeTabValue: { fontSize: 18, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'], marginTop: 1 },
  readChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EFF4FF', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 },
  readText: { flex: 1, fontSize: 13, color: '#1D4ED8', fontWeight: '600' },
  readUse: { fontSize: 13, fontWeight: '800', color: '#1D4ED8' },
  clear: { fontSize: 12.5, fontWeight: '700', color: MUTED },
  error: { fontSize: 12.5, fontWeight: '700', color: '#B42318', textAlign: 'center', marginTop: 6 },
  beforeBox: { alignItems: 'center', gap: 6 },
  nextDayBtn: { borderRadius: 10, borderWidth: 1, borderColor: '#F5C2BE', backgroundColor: '#FEF3F2', paddingHorizontal: 12, paddingVertical: 7 },
  nextDayText: { fontSize: 12.5, fontWeight: '700', color: '#B42318' },
  warn: { fontSize: 12.5, fontWeight: '700', color: '#B54708', textAlign: 'center', marginTop: 6 },
  save: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: INK, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14, marginTop: 16 },
  saveText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  saveNote: { fontSize: 11.5, color: MUTED, textAlign: 'center', marginTop: 6, marginBottom: 8 },
});
