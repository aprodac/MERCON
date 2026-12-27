/**
 * Copy a customer-app trip's real stop times off the driver's screenshots, all
 * stops in one pass. The customer's app lists every stop's arrive / departure
 * time on one screen, so the rows follow the same order: the operator taps a
 * time, rolls the hour / minute / second wheels to the screenshot's value and
 * hits "Next" to move on. An untouched time keeps the driver's tapped time.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, ScrollView, FlatList, useWindowDimensions } from 'react-native';
import { isoToWall, placeSimilarity, resolveStopTimes, stopOrderClash, type StopTimeRow, type TripLogRead } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { operatorService, type OperatorTripDetail, type OperatorTripDocument } from '../../../../lib/operator';
import { sortedStops, stopName, type Stop } from '../tripDetailsModel';
import { askRemoveStop, stopRemovable } from '../removeStop';
import { ACTION, INK, MUTED } from './parts';
import { TimeWheel } from './TimeWheel';
import { ZoomableImage } from '../../../../components/ZoomableImage';
import { Check, ChevronLeft, ChevronRight, Maximize2, Minimize2, ScanText } from 'lucide-react-native';

/** Drop-offs show planned and arrived only — when the truck left doesn't matter there. */
export const isDropoff = (st: { stop_type?: string | null }) => /drop|deliver/i.test(st.stop_type ?? '');

/** A screenshot from the customer's app (EXTERNAL_APP trips). */
export const isAppScreenshot = (d: OperatorTripDocument) => d.ai_extracted_json?.source === 'external_app_screenshot';
/** …whose times the operator still has to check. */
export const pendingTimeCheck = (d: OperatorTripDocument) => isAppScreenshot(d) && d.status === 'PendingReview';

interface Props {
  visible: boolean;
  trip: OperatorTripDetail;
  tz: string;
  /** Opened from one stop's "check" link: show only that stop's screenshots at first. */
  stopId?: string | null;
  onClose: () => void;
  onDone: () => void;
  /** "Remove stop" (TestFlight 23 Dec: "In edit times, remove stop option"); called once the stop is off the trip. */
  onStopRemoved?: () => void;
  /** Shown on top — the trip, when the check is opened away from the trip page. */
  header?: React.ReactNode;
}

type Field = 'arrival' | 'departure';
const FIELDS: Field[] = ['arrival', 'departure'];
const FIELD_LABEL: Record<Field, string> = { arrival: 'Arrived', departure: 'Left' };

export function TripTimesSheet({ visible, trip, tz, stopId, onClose, onDone, onStopRemoved, header }: Props) {
  const stops = useMemo(() => sortedStops(trip), [trip]);
  // In the order the driver sent them, first one first (TestFlight 23 Oct: "the 4th one is actually the first").
  const allShots = useMemo(
    () => (trip.documents ?? []).filter(isAppScreenshot).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    [trip.documents],
  );
  /** Each screenshot's place in the order sent, across the whole trip — the same number when one stop's are shown alone. */
  const sentNo = useMemo(() => new Map(allShots.map((d, i) => [d.id, i + 1])), [allShots]);
  const sentAt = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
    } catch {
      return '';
    }
  };
  const pending = allShots.filter(pendingTimeCheck).length;
  const shotsOf = (id: string) => allShots.filter((d) => d.ai_extracted_json?.stop_id === id);
  /**
   * A stop whose times were checked and saved: its screenshots are all verified, or every
   * screenshot of the trip is and the stop has a time — shown green (TestFlight 26 Oct:
   * "Show green colour if checked and saved").
   */
  const checked = (st: { id: string; actual_arrival?: string | null }) => {
    const own = shotsOf(st.id);
    if (own.length) return !own.some(pendingTimeCheck);
    return allShots.length > 0 && pending === 0 && !!st.actual_arrival;
  };
  /**
   * The time the server read off this stop's own screenshots (`ai_extracted_json.read`, filled in
   * the background for customer-app sends), as an instant — offered as "Use" while editing.
   * Picks the read line whose name matches the stop best, else the one line that has times.
   */
  const readTime = (st: { id: string; location_name?: string | null }, field: Field): string | null => {
    const key = field === 'arrival' ? 'arrive_at' : 'depart_at';
    let best: { iso: string; score: number } | null = null;
    for (const d of shotsOf(st.id)) {
      const read = (d.ai_extracted_json ?? {}).read as TripLogRead | undefined;
      const lines = (read?.stops ?? []).filter((l) => l[key]);
      for (const l of lines) {
        const score = (st.location_name ? placeSimilarity(l.name ?? '', st.location_name) : 0) + (lines.length === 1 ? 0.5 : 0) + (read?.confidence ?? 0) / 10;
        if (!best || score > best.score) best = { iso: l[key] as string, score };
      }
    }
    return best && best.score >= 0.5 ? best.iso : null;
  };
  /** Editing one stop shows only its screenshots; "See all" shows every one. */
  const [onlyStop, setOnlyStop] = useState<string | null>(null);
  const focused = onlyStop ? shotsOf(onlyStop) : [];
  const shots = focused.length ? focused : allShots;

  const [typed, setTyped] = useState<Record<string, Record<Field, string>>>({});
  /** A day the operator set for a time (YYYY-MM-DD), when the inferred one is wrong. */
  const [typedDate, setTypedDate] = useState<Record<string, Partial<Record<Field, string>>>>({});
  const [shotIdx, setShotIdx] = useState(0);
  const [tall, setTall] = useState(false);
  /** Width of the screenshot strip — one screenshot per page, swiped sideways. */
  const [shotW, setShotW] = useState(0);
  const shotList = useRef<FlatList<OperatorTripDocument>>(null);
  /** The time rows' list, and where each stop's row sits in it — Next scrolls the new time into view. */
  const rowsScroll = useRef<ScrollView>(null);
  const rowY = useRef<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  /**
   * While editing, the screenshot takes what the sheet has left after the editor and Save
   * (about 600 pt), so Save never drops off a shorter phone.
   */
  const { height: winH } = useWindowDimensions();
  const editShotH = Math.max(120, Math.min(300, Math.round(winH * 0.94 - 600)));
  /**
   * Times the operator removed (a wrong tap — TestFlight 16 Dec: "How to remove this time").
   * Removing "Arrived" removes "Left" too: a stop the truck didn't reach, it didn't leave.
   */
  const [removed, setRemoved] = useState<Record<string, true>>({});
  /** Which time the wheels are editing: index into stops × FIELDS. */
  const [active, setActive] = useState<number | null>(null);

  // Start clean each time the sheet opens.
  const [shownFor, setShownFor] = useState(false);
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) { setTyped({}); setTypedDate({}); setRemoved({}); setShotIdx(0); setTall(false); setActive(null); setOnlyStop(stopId ?? null); }
  }

  const rows: StopTimeRow[] = stops.map((s) => ({
    stopId: s.id,
    recordedArrival: removed[s.id] ? null : s.actual_arrival,
    recordedDeparture: removed[s.id] ? null : s.actual_departure,
    arrival: typed[s.id]?.arrival ?? '',
    departure: typed[s.id]?.departure ?? '',
    leftFollowsArrival: isDropoff(s),
    arrivalDate: typedDate[s.id]?.arrival,
    departureDate: typedDate[s.id]?.departure,
    place: s.location?.id || s.location_name?.trim().toLowerCase() || null,
  }));
  const fallback = trip.actual_start || trip.planned_start || stops[0]?.planned_arrival || new Date().toISOString();
  const resolved = resolveStopTimes(rows, tz, fallback);
  // A drop-off's "Left" isn't shown: it follows "Arrived" (leftFollowsArrival),
  // so it never blocks saving the stops after it (TestFlight: "all times are in order, then why").
  const bad = (r: (typeof resolved)[number]) => !!(r.arrival.error || r.departure.error);
  // A stop with a problem is left out of the save; the others save (TestFlight 24 Oct: "the issue
  // is in the last stop … make it possible to save each"). Its screenshots stay to check.
  const badStops = resolved.filter(bad).map((r) => r.stopId);
  const changes = resolved.filter((r) => !bad(r) && (r.arrival.changed || r.departure.changed));
  // What the operator actually changed: a drop-off's hidden "Left" pulled back on its own rides
  // along when saving, but doesn't make an untouched sheet say "Save 1 stop".
  const edited = resolved.filter((r, i) => !bad(r) && (r.arrival.changed || (r.departure.changed && !isDropoff(stops[i]))));
  /** Stops whose wrong time is removed and nothing typed in its place. */
  const removals = stops.filter((st) => removed[st.id] && (st.actual_arrival || st.actual_departure) && !typed[st.id]?.arrival && !typed[st.id]?.departure);
  const changedCount = edited.filter((r) => !removed[r.stopId] || !removals.some((x) => x.id === r.stopId)).length + removals.length;
  /**
   * The stops being saved against the times the left-out ones keep: a stop reached before the truck
   * left the one before is never saved (TestFlight 27 Dec, TRP-0707: "It shouldn't be saved").
   */
  const clash = stopOrderClash(stops.map((st, i) => {
    const r = resolved[i];
    const sent = changes.some((c) => c.stopId === st.id) && !removals.some((x) => x.id === st.id);
    return {
      id: st.id, stop_type: st.stop_type, location_name: stopName(st, i), locationId: st.location?.id ?? null,
      actual_arrival: sent ? r.arrival.iso : removed[st.id] ? null : st.actual_arrival, actual_departure: sent ? r.departure.iso : removed[st.id] ? null : st.actual_departure,
    };
  }), changes.map((c) => c.stopId));
  const hasError = !!clash || (badStops.length > 0 && changedCount === 0);

  const clock = (iso: string | null) => (iso ? isoToWall(iso, tz).clock : null);
  /** "17 Oct" — said instead of "+1d" when a time falls on another day than the trip's first stop (TestFlight: "why +1 day"). */
  const dayOf = (iso: string) => new Date(`${isoToWall(iso, tz).date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const set = (stopId: string, field: Field, value: string) =>
    setTyped((t) => ({ ...t, [stopId]: { ...(t[stopId] ?? { arrival: '', departure: '' }), [field]: value } }));
  /** Remove a stop's recorded times, or bring them back. */
  const canRemove = (st: Stop) => !!onStopRemoved && stopRemovable(trip, st.id);
  const removeStop = (st: Stop) => askRemoveStop(trip, st, () => { setActive(null); setOnlyStop(null); setShotIdx(0); onStopRemoved?.(); });
  const removeTimes = (stopId: string, on: boolean) => {
    setRemoved((r) => { const n = { ...r }; if (on) n[stopId] = true; else delete n[stopId]; return n; });
    if (on) {
      setTyped((t) => ({ ...t, [stopId]: { arrival: '', departure: '' } }));
      setTypedDate((t) => ({ ...t, [stopId]: {} }));
    }
  };

  /** What a time box shows: the picked time, else the time on record. */
  const shown = (idx: number) => {
    const st = stops[Math.floor(idx / 2)];
    const field = FIELDS[idx % 2];
    return typed[st.id]?.[field] || clock(resolved[Math.floor(idx / 2)][field].iso);
  };
  /** Where the wheels start: this time, else the nearest earlier one (times only move forward). */
  const wheelStart = (idx: number) => {
    for (let i = idx; i >= 0; i--) {
      const v = shown(i);
      if (v) return v;
    }
    return clock(fallback) ?? '00:00:00';
  };
  /** A drop-off's "Left" box isn't shown, so "Next" skips it. */
  const hidden = (idx: number) => FIELDS[idx % 2] === 'departure' && isDropoff(stops[Math.floor(idx / 2)]);
  const nextAfter = (idx: number) => {
    for (let i = idx + 1; i < stops.length * 2; i++) if (!hidden(i)) return i;
    return null;
  };
  /** "Back" beside "Next" (TestFlight 24 Oct). */
  const prevBefore = (idx: number) => {
    for (let i = idx - 1; i >= 0; i--) if (!hidden(i)) return i;
    return null;
  };
  /** The day a time box's time falls on: the one set, else the resolved one, else the day of the time before it. */
  const dayFor = (idx: number): string | null => {
    for (let i = idx; i >= 0; i--) {
      const st = stops[Math.floor(i / 2)];
      const field = FIELDS[i % 2];
      const iso = resolved[Math.floor(i / 2)]?.[field].iso;
      const day = typedDate[st.id]?.[field] ?? (iso ? isoToWall(iso, tz).date : null);
      if (day) return day;
    }
    return null;
  };
  /** Move a time a day back or forward; an untyped one takes the time it shows. */
  const shiftDay = (idx: number, days: number) => {
    const st = stops[Math.floor(idx / 2)];
    const field = FIELDS[idx % 2];
    const from = dayFor(idx) ?? isoToWall(fallback, tz).date;
    const [y, m, d] = from.split('-').map(Number);
    const to = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    if (!typed[st.id]?.[field]) set(st.id, field, wheelStart(idx));
    setTypedDate((t) => ({ ...t, [st.id]: { ...(t[st.id] ?? {}), [field]: to } }));
  };
  const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

  /**
   * Swiping to another screenshot while editing moves the time being edited to
   * that screenshot's stop (TestFlight: "when I swipe to page 2 it should show
   * page 2's time to adjust").
   */
  const onSwiped = (i: number) => {
    setShotIdx(i);
    if (active === null) return;
    const stopIdx = stops.findIndex((st) => st.id === shots[i]?.ai_extracted_json?.stop_id);
    if (stopIdx >= 0 && Math.floor(active / 2) !== stopIdx) setActive(stopIdx * 2);
  };

  /** Start editing a time; the strip switches to that stop's own screenshots when it has any. */
  const edit = (idx: number | null, keepShot = false) => {
    setActive(idx);
    // Next / Back only move the time being edited; the screenshot stays where the operator swiped to.
    if (idx === null || keepShot) return;
    const id = stops[Math.floor(idx / 2)]?.id;
    if (id && id !== onlyStop && shotsOf(id).length) { setOnlyStop(id); setShotIdx(0); }
  };

  // Bring the time being edited to the top of the rows (the wheels take room below, so it would sit out of view).
  useEffect(() => {
    if (active === null) return;
    const y = rowY.current[stops[Math.floor(active / 2)]?.id ?? ''];
    if (y !== undefined) rowsScroll.current?.scrollTo({ y: Math.max(0, y - 4), animated: true });
  }, [active, stops]);

  /**
   * A problem with stop i's times, said in full on its own line under the row
   * (TestFlight: "Earlier than … not showing full text").
   */
  const problemOf = (i: number): string | null => {
    const r = resolved[i];
    const name = stopName(stops[i], i);
    /** Two times on different days say their day too ("06:33 on 22 Oct" vs "06:33 on 24 Oct"). */
    const pair = (a: string | null, b: string | null) => {
      const apart = !!a && !!b && isoToWall(a, tz).date !== isoToWall(b, tz).date;
      const one = (x: string | null) => (x ? `${clock(x)}${apart ? ` on ${dayOf(x)}` : ''}` : '');
      return [one(a), one(b)] as const;
    };
    if (r.arrival.error === 'Earlier than the stop before') {
      let j = i - 1;
      while (j >= 0 && !(resolved[j].departure.iso || resolved[j].arrival.iso)) j--;
      const prev = j >= 0 ? resolved[j].departure.iso ?? resolved[j].arrival.iso : null;
      const prevWhat = j >= 0 ? (resolved[j].departure.iso && !isDropoff(stops[j]) ? 'left' : 'reached') : '';
      const [here, there] = pair(r.arrival.iso, prev);
      return `Arrived ${here} at ${name} is before ${j >= 0 ? `the truck ${prevWhat} ${stopName(stops[j], j)} (${there})` : 'the stop before'}. Fix one of the two.`;
    }
    if (r.departure.error === 'Left before arrived') {
      const [left, arrived] = pair(r.departure.iso, r.arrival.iso);
      return `Left ${name} at ${left}, before it arrived (${arrived}).`;
    }
    const other = r.arrival.error ?? r.departure.error;
    return other ? `${name}: ${other}` : null;
  };

  /** Closing with times changed and not saved asks first, so a stray tap doesn't lose the work. */
  const close = () => {
    if (!changedCount || saving) { onClose(); return; }
    Alert.alert('Discard your changes?', `${changedCount} stop${changedCount === 1 ? '' : 's'} changed and not saved.`, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };

  /** "N to check" jumps to the first screenshot whose times aren't checked yet. */
  const jumpToPending = () => {
    const i = allShots.findIndex(pendingTimeCheck);
    if (i < 0) return;
    setOnlyStop(null);
    setShotIdx(i);
    setTimeout(() => shotList.current?.scrollToIndex({ index: i, animated: true }), 60);
  };

  const confirm = async () => {
    if (hasError) return;
    setSaving(true);
    try {
      // A changed stop sends BOTH its times, as the sheet shows and checked them. Sending only the
      // changed one let the server pair it with its own copy of the other — and when that copy
      // differed, a correct 22:46 (7 Nov) → 05:00 (8 Nov) came back "left is before arrived"
      // (owner 15 Nov, TRP-0182).
      const rowsOut: { stop_id: string; actual_arrival?: string | null; actual_departure?: string | null }[] = (changedCount ? changes : [])
        .filter((c) => !removals.some((x) => x.id === c.stopId))
        .map((c) => ({
          stop_id: c.stopId,
          // A removed stop given a new time: its other time stays removed.
          ...(c.arrival.iso ? { actual_arrival: c.arrival.iso } : removed[c.stopId] ? { actual_arrival: null } : {}),
          ...(c.departure.iso ? { actual_departure: c.departure.iso } : removed[c.stopId] ? { actual_departure: null } : {}),
        }));
      for (const st of removals) rowsOut.push({ stop_id: st.id, actual_arrival: null });
      await operatorService.confirmTripTimes(trip.id, rowsOut, badStops);
      onDone();
      onClose();
    } catch (e) {
      Alert.alert('Could not save the times', getApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const shot = shots[Math.min(shotIdx, shots.length - 1)];
  const shotUrl = resolveMediaUrl(shot?.file_url);
  const shotStop = stops.findIndex((s) => s.id === shot?.ai_extracted_json?.stop_id);

  return (
    <AppModal visible={visible} onClose={close} type="bottom-sheet" title={`Check times · ${trip.ref_id}`} maxHeight="94%">
      {header}
      {shotUrl ? (
        <View style={{ gap: 6 }}>
          {/* Swipe sideways between the screenshots; tap one to enlarge it, then pinch to zoom. */}
          <View onLayout={(e) => setShotW(e.nativeEvent.layout.width)}>
            {shotW > 0 ? (
              <FlatList
                ref={shotList}
                key={focused.length ? onlyStop ?? 'all' : 'all'}
                data={shots}
                keyExtractor={(d) => d.id}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                initialScrollIndex={Math.min(shotIdx, shots.length - 1)}
                getItemLayout={(_, i) => ({ length: shotW, offset: shotW * i, index: i })}
                onMomentumScrollEnd={(e) => onSwiped(Math.round(e.nativeEvent.contentOffset.x / shotW))}
                renderItem={({ item, index }) => (
                  <TouchableOpacity style={{ width: shotW }} activeOpacity={0.95} onPress={() => setTall((t) => !t)} accessibilityLabel={tall ? 'Shrink the screenshot' : 'Enlarge the screenshot'}>
                    {/* Which picture this is (TestFlight: "show its serial number, 1st picture, 2nd picture"). */}
                    {/* Its number in the order sent and when (owner, 23 Oct): "#2 · sent 09:48 · 4 in all". */}
                    <View style={s.shotNo} pointerEvents="none">
                      <Text style={s.shotNoText}>
                        #{sentNo.get(item.id) ?? index + 1}{sentAt(item.createdAt) ? ` · sent ${sentAt(item.createdAt)}` : ''}{allShots.length > 1 ? ` · ${allShots.length} in all` : ''}
                      </Text>
                    </View>
                    {/* Pinch to zoom at either size, also while a time is being edited (TestFlight: "not able to zoom"). */}
                    <ZoomableImage uri={resolveMediaUrl(item.file_url)} style={[s.shot, tall && s.shotTall, active !== null && { height: tall ? Math.min(editShotH + 80, 380) : editShotH }]} />
                    <View style={s.sizeBtn} pointerEvents="none">
                      {tall ? <Minimize2 size={14} color="#fff" strokeWidth={2.4} /> : <Maximize2 size={14} color="#fff" strokeWidth={2.4} />}
                    </View>
                  </TouchableOpacity>
                )}
              />
            ) : null}
          </View>
          <View style={s.shotBar}>
            <Text style={[s.hint, { flex: 1 }]} numberOfLines={1}>
              <Text style={s.hintStrong}>{shotStop >= 0 ? stopName(stops[shotStop], shotStop) : 'Whole trip'}{focused.length ? ' only' : ''}</Text>
              {shots.length > 1 ? ' · swipe' : ''} · pinch to zoom
            </Text>
            {shots.length > 1 ? (
              <View style={s.pager}>
                {shots.map((d, i) => (
                  <TouchableOpacity key={d.id} onPress={() => { setShotIdx(i); shotList.current?.scrollToIndex({ index: i, animated: true }); }} hitSlop={6}>
                    <View style={[s.dot, i === shotIdx && s.dotOn, pendingTimeCheck(d) && i !== shotIdx && s.dotPending]} />
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            {focused.length && focused.length < allShots.length ? (
              <TouchableOpacity onPress={() => { setOnlyStop(null); setShotIdx(0); }} hitSlop={8} accessibilityRole="button">
                <Text style={s.link}>See all {allShots.length}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* While a time is being edited the list steps aside: it was squeezed to a cut-off sliver
          between the screenshot and the wheels (owner 15 Nov: "confusing and difficult in the
          middle area"). The editor shows the stop's own Arrived / Left with their days instead. */}
      {active === null ? (<>
      {/* Pinned above the list, so the columns stay named while scrolling. */}
      <View style={s.headRow}>
        <Text style={[s.cap, { flex: 1 }]}>STOP</Text>
        <Text style={[s.cap, s.col, s.capCol]}>ARRIVED</Text>
        <Text style={[s.cap, s.col, s.capCol]}>LEFT</Text>
      </View>
      <ScrollView ref={rowsScroll} keyboardShouldPersistTaps="handled">
        {stops.map((st, i) => {
          const r = resolved[i];
          const problem = problemOf(i);
          return (
            <View key={st.id} style={s.rowWrap} onLayout={(e) => { rowY.current[st.id] = e.nativeEvent.layout.y; }}>
              <View style={s.row}>
                <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', minHeight: 40 }}>
                  <View style={s.nameRow}>
                    {checked(st) ? (
                      <View style={s.tick} accessibilityLabel="Checked">
                        <Check size={10} color="#fff" strokeWidth={3.4} />
                      </View>
                    ) : null}
                    <Text style={[s.name, { flexShrink: 1 }]} numberOfLines={1}>{stopName(st, i)}</Text>
                  </View>
                  <Text style={s.hint} numberOfLines={1}>
                    {st.actual_arrival ? `tapped ${clock(st.actual_arrival)?.slice(0, 5)}${st.actual_departure ? `–${clock(st.actual_departure)?.slice(0, 5)}` : ''}` : 'not reached'}
                  </Text>
                  {/* A planned stop the truck never went to: off the trip from here (TestFlight 23 Dec). */}
                  {!st.actual_arrival && canRemove(st) ? (
                    <TouchableOpacity onPress={() => removeStop(st)} hitSlop={{ top: 4, bottom: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={`Remove the stop ${stopName(st, i)}`} style={{ alignSelf: 'flex-start' }}>
                      <Text style={[s.link, { color: '#B42318' }]}>Remove stop</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {FIELDS.map((field, f) => {
                  if (hidden(i * 2 + f)) return <View key={field} style={s.col} />;
                  const t = r[field];
                  const recorded = field === 'arrival' ? st.actual_arrival : st.actual_departure;
                  const idx = i * 2 + f;
                  const value = typed[st.id]?.[field] || (removed[st.id] ? null : clock(recorded));
                  return (
                    <View key={field} style={s.col}>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => edit(active === idx ? null : idx)}
                        accessibilityLabel={`${stopName(st, i)} ${FIELD_LABEL[field]}`}
                        style={[s.input, !t.changed && !t.error && !!recorded && checked(st) && s.inputChecked, t.changed && s.inputChanged, !!t.error && s.inputError, active === idx && s.inputActive]}
                      >
                        <Text style={[s.inputText, !value && s.inputEmpty, !typed[st.id]?.[field] && !!value && s.inputTapped]}>{value ? value.slice(0, 5) : 'set'}</Text>
                      </TouchableOpacity>
                      {removed[st.id] && recorded && !typed[st.id]?.[field] ? (
                        <Text style={[s.note, { color: '#B42318' }]} numberOfLines={1}>removed</Text>
                      ) : !t.error && t.changed ? (
                        <Text style={s.note} numberOfLines={1}>
                          {[t.dayOffset && t.iso ? dayOf(t.iso) : '', recorded ? `was ${clock(recorded)?.slice(0, 5)}` : 'new'].filter(Boolean).join(' · ')}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
              {problem ? <Text style={s.problem}>{problem}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
      </>) : null}

      {active !== null && stops[Math.floor(active / 2)] ? (() => {
        const i = Math.floor(active / 2);
        const st = stops[i];
        const field = FIELDS[active % 2];
        const recorded = field === 'arrival' ? st.actual_arrival : st.actual_departure;
        const picked = !!typed[st.id]?.[field];
        const next = nextAfter(active);
        const prev = prevBefore(active);
        return (
          <View style={s.panel}>
            <View style={s.panelHead}>
              <View style={s.panelTitle}>
                {checked(st) ? (
                  <View style={s.tick} accessibilityLabel="Checked">
                    <Check size={10} color="#fff" strokeWidth={3.4} />
                  </View>
                ) : null}
                <Text style={[s.name, { flexShrink: 1 }]} numberOfLines={1}>{stopName(st, i)}</Text>
                <Text style={s.hint}>· stop {i + 1} of {stops.length}</Text>
              </View>
              {removed[st.id] ? (
                <TouchableOpacity onPress={() => removeTimes(st.id, false)} hitSlop={8} accessibilityRole="button">
                  <Text style={s.link}>Undo remove</Text>
                </TouchableOpacity>
              ) : picked ? (
                <TouchableOpacity onPress={() => { set(st.id, field, ''); setTypedDate((t) => ({ ...t, [st.id]: { ...(t[st.id] ?? {}), [field]: undefined } })); }} hitSlop={8}>
                  <Text style={s.link}>{recorded ? `Undo · tapped ${clock(recorded)}` : 'Clear'}</Text>
                </TouchableOpacity>
              ) : st.actual_arrival || st.actual_departure ? (
                <TouchableOpacity
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove the times at ${stopName(st, i)}`}
                  // No extra "are you sure": nothing changes until Save, and "Undo remove" brings it back.
                  onPress={() => { removeTimes(st.id, true); setActive(null); }}
                >
                  <Text style={[s.link, { color: '#B42318' }]}>Remove time</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {canRemove(st) && !removed[st.id] ? (
              <TouchableOpacity onPress={() => removeStop(st)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove the stop ${stopName(st, i)}`} style={{ alignSelf: 'flex-start', marginBottom: 6 }}>
                <Text style={[s.link, { color: '#B42318' }]}>Remove stop</Text>
              </TouchableOpacity>
            ) : null}
            {/* This stop's two times side by side, each with its day, so "22:46 on 7 Nov → 05:00 on
                8 Nov" reads at a glance. Tap one to edit it. */}
            <View style={s.tabs}>
              {FIELDS.map((f, k) => {
                const idx = i * 2 + k;
                if (hidden(idx)) return null;
                const iso = resolved[i][f].iso;
                const v = shown(idx);
                const on = idx === active;
                const err = !!resolved[i][f].error;
                return (
                  <TouchableOpacity key={f} style={[s.tab, on && s.tabOn, err && !on && s.tabErr]} onPress={() => edit(idx, true)} accessibilityRole="button" accessibilityState={{ selected: on }}>
                    <Text style={[s.tabLabel, on && s.tabLabelOn]}>{FIELD_LABEL[f]}</Text>
                    <Text style={[s.tabTime, on && s.tabTimeOn, !v && s.inputEmpty]}>{v ? v.slice(0, 5) : 'not set'}</Text>
                    {iso ? <Text style={[s.tabDay, on && s.tabDayOn]}>{longDay(isoToWall(iso, tz).date)}</Text> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
            {problemOf(i) ? <Text style={s.problem}>{problemOf(i)}</Text> : null}
            {/* The day, with ‹ › to move it (TestFlight 24 Oct: "a date column … for any confusion"). */}
            <View style={s.dayRow}>
              <TouchableOpacity style={s.dayBtn} onPress={() => shiftDay(active, -1)} hitSlop={6} accessibilityLabel="Day before">
                <ChevronLeft size={16} color={INK} strokeWidth={2.6} />
              </TouchableOpacity>
              <Text style={s.dayText}>
                {dayFor(active) ? longDay(dayFor(active) as string) : '—'}
                {typedDate[st.id]?.[field] ? <Text style={s.daySet}>  · set by you</Text> : null}
              </Text>
              <TouchableOpacity style={s.dayBtn} onPress={() => shiftDay(active, 1)} hitSlop={6} accessibilityLabel="Day after">
                <ChevronRight size={16} color={INK} strokeWidth={2.6} />
              </TouchableOpacity>
            </View>
            {(() => {
              const iso = readTime(st, field);
              if (!iso) return null;
              const wall = isoToWall(iso, tz);
              const same = shown(active)?.slice(0, 5) === wall.clock.slice(0, 5) && (dayFor(active) ?? wall.date) === wall.date;
              return same ? (
                <View style={[s.readChip, s.readSame]}>
                  <Check size={13} color="#067647" strokeWidth={3} />
                  <Text style={[s.readText, { color: '#067647' }]}>Matches the screenshot</Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={s.readChip}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${wall.clock.slice(0, 5)} read from the screenshot`}
                  onPress={() => {
                    set(st.id, field, wall.clock);
                    // Only pin the day when the screenshot's differs from the one shown.
                    if (dayFor(active) !== wall.date) setTypedDate((t) => ({ ...t, [st.id]: { ...(t[st.id] ?? {}), [field]: wall.date } }));
                  }}
                >
                  <ScanText size={14} color="#1D4ED8" strokeWidth={2.4} />
                  <Text style={s.readText} numberOfLines={1}>
                    Screenshot reads <Text style={s.readTime}>{wall.clock.slice(0, 5)}</Text>{dayFor(active) && dayFor(active) !== wall.date ? ` on ${dayOf(iso)}` : ''}
                  </Text>
                  <Text style={s.readUse}>Use</Text>
                </TouchableOpacity>
              );
            })()}
            <TimeWheel compact key={active} value={wheelStart(active)} onChange={(v) => set(st.id, field, v)} />
            <View style={s.panelBtns}>
              {prev !== null ? (
                <TouchableOpacity style={s.iconBtn} onPress={() => edit(prev, true)} accessibilityLabel="Back to the time before">
                  <ChevronLeft size={20} color={INK} strokeWidth={2.4} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={[s.ghostBtn, next === null && { flex: 1 }]} onPress={() => setActive(null)}>
                <Text style={s.ghostText}>Done</Text>
              </TouchableOpacity>
              {next !== null ? (
                <TouchableOpacity style={s.nextBtn} onPress={() => edit(next, true)} accessibilityLabel={`Next: ${stopName(stops[Math.floor(next / 2)], Math.floor(next / 2))} ${FIELD_LABEL[FIELDS[next % 2]]}`}>
                  <Text style={s.nextText} numberOfLines={1}>
                    Next · {stopName(stops[Math.floor(next / 2)], Math.floor(next / 2))} {FIELD_LABEL[FIELDS[next % 2]].toLowerCase()}
                  </Text>
                  <ChevronRight size={16} color="#fff" strokeWidth={2.6} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        );
      })() : (
        <View style={s.footHint}>
          {shots.length > 0 ? (
            <TouchableOpacity
              disabled={pending === 0}
              onPress={jumpToPending}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={pending > 0 ? 'Show the first screenshot to check' : 'All screenshots checked'}
              style={[s.pill, pending > 0 ? s.pillWarn : s.pillOk]}
            >
              <Text style={[s.pillText, { color: pending > 0 ? '#8A5200' : '#067647' }]}>
                {pending > 0 ? `${pending} screenshot${pending === 1 ? '' : 's'} to check ›` : 'All checked'}
              </Text>
            </TouchableOpacity>
          ) : null}
          <Text style={[s.hint, { flex: 1 }]} numberOfLines={2}>
            Tap a time to change or remove it. Untouched times stay as the driver tapped them.
          </Text>
        </View>
      )}
      <TouchableOpacity style={[s.btn, (saving || hasError) && { opacity: 0.5 }]} onPress={confirm} disabled={saving || hasError}>
        <Text style={s.btnText}>
          {saving ? 'Saving…' : clash ? 'Fix the times in red' : changedCount ? `Save ${changedCount} stop${changedCount === 1 ? '' : 's'}${badStops.length ? ` · ${badStops.length} to fix later` : ''}` : badStops.length ? 'Fix the times in red' : 'Times are right'}
        </Text>
      </TouchableOpacity>
    </AppModal>
  );
}

const s = StyleSheet.create({
  shot: { width: '100%', height: 200, borderRadius: 14, backgroundColor: '#F1F3F7' },
  shotTall: { height: 440 },
  shotNo: { position: 'absolute', top: 8, left: 8, zIndex: 2, backgroundColor: 'rgba(17,17,17,0.66)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  shotNoText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  sizeBtn: { position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(17,17,17,0.55)', alignItems: 'center', justifyContent: 'center' },
  shotBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 20 },
  pager: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#D4D4D8' },
  dotOn: { backgroundColor: INK, width: 16 },
  dotPending: { backgroundColor: '#F59E0B' },
  hint: { fontSize: 12, color: MUTED },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tab: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: '#E4E4E7', backgroundColor: '#FAFAFB', paddingVertical: 7, paddingHorizontal: 10 },
  tabOn: { borderColor: INK, borderWidth: 2, backgroundColor: '#FFFFFF' },
  tabErr: { borderColor: '#F04438', backgroundColor: '#FEF3F2' },
  tabLabel: { fontSize: 10.5, fontWeight: '700', color: MUTED, letterSpacing: 0.4, textTransform: 'uppercase' },
  tabLabelOn: { color: INK },
  tabTime: { fontSize: 18, fontWeight: '700', color: '#52525B', fontVariant: ['tabular-nums'], marginTop: 1 },
  tabTimeOn: { color: INK },
  tabDay: { fontSize: 11.5, fontWeight: '600', color: MUTED },
  tabDayOn: { color: INK },
  hintStrong: { fontWeight: '700', color: INK },
  cap: { fontSize: 10.5, fontWeight: '700', color: MUTED, letterSpacing: 0.6 },
  capCol: { textAlign: 'center' },
  headRow: { flexDirection: 'row', gap: 8, marginTop: 12, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#D4D4D8' },
  rowWrap: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ECECEF' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  problem: { fontSize: 12.5, fontWeight: '600', color: '#B42318', backgroundColor: '#FEF3F2', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginTop: 6 },
  col: { width: 86 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tick: { width: 15, height: 15, borderRadius: 8, backgroundColor: '#12B76A', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 14, fontWeight: '700', color: INK },
  input: { height: 40, borderRadius: 10, borderWidth: 1, borderColor: '#E4E4E7', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FAFAFB' },
  inputText: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], color: INK },
  inputTapped: { color: '#52525B', fontWeight: '500' },
  inputEmpty: { color: '#A1A1AA', fontWeight: '500' },
  inputActive: { borderColor: INK, borderWidth: 2, backgroundColor: '#FFFFFF' },
  inputChanged: { borderColor: '#F59E0B', backgroundColor: '#FFFBEB' },
  inputChecked: { borderColor: '#A6E9C5', backgroundColor: '#F0FDF6' },
  inputError: { borderColor: '#F04438', backgroundColor: '#FEF3F2' },
  note: { fontSize: 10.5, fontWeight: '600', color: '#8A5200', marginTop: 3, textAlign: 'center' },
  panel: { marginTop: 10, padding: 12, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E4E7', gap: 6 },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  panelTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  link: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'center' },
  dayBtn: { width: 32, height: 28, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: '#D4D4D8', alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 13.5, fontWeight: '700', color: INK, minWidth: 110, textAlign: 'center' },
  daySet: { fontSize: 11.5, fontWeight: '600', color: '#8A5200' },
  panelBtns: { flexDirection: 'row', gap: 8, marginTop: 2 },
  iconBtn: { width: 44, height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: '#D4D4D8', alignItems: 'center', justifyContent: 'center' },
  ghostBtn: { height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: '#D4D4D8', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  ghostText: { fontSize: 13.5, fontWeight: '700', color: INK },
  nextBtn: { flex: 1, height: 42, borderRadius: 12, backgroundColor: '#2563EB', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12 },
  nextText: { flexShrink: 1, fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' },
  footHint: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  pillWarn: { backgroundColor: '#FEF3C7' },
  pillOk: { backgroundColor: '#DCFCE7' },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  readChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch', borderRadius: 10, backgroundColor: '#EFF4FF', paddingHorizontal: 10, paddingVertical: 7 },
  readSame: { backgroundColor: '#ECFDF3', alignSelf: 'center' },
  readText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#1E3A8A' },
  readTime: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  readUse: { fontSize: 12.5, fontWeight: '800', color: '#1D4ED8' },
  btn: { height: 52, borderRadius: 14, backgroundColor: ACTION, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
