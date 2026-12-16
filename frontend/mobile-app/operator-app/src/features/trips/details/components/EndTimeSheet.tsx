/**
 * When did the trip end? Asked on Confirm delivery, and from "Edit" on a
 * finished trip's end time.
 *
 * TestFlight 4 Nov (TRP-0136): a driver never closed a 12 hours duty; the office
 * confirmed delivery the next morning and the duty read "ended 08:25 · 18 h 42"
 * because the end was the moment of the tap. Now the end starts at the driver's
 * last screenshot (or last stop time), and the office can pick Now or any time.
 *
 * TRP-0509 (JDL, 16 Dec): the driver did offload 3 on 15 Dec 17:14, went quiet,
 * and tapped the last stop + Finish the next afternoon. The sheet now suggests
 * the time before that silence, and the stops the driver tapped after the end
 * come back with it: moved to the end time, or cleared as not reached — shown
 * before saving, old time struck through, new time beside it.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { AlertTriangle, ArrowRight, Camera, Clock3, Hourglass, PenLine } from 'lucide-react-native';
import { isoToWall, stopsPastEnd, type StopsAfterEnd } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import type { OperatorTripDetail } from '../../../../lib/operator';
import { beforeSilenceOf, lastDriverTimeOf, sortedStops, stopName, type Formatters } from '../tripDetailsModel';
import { INK, MUTED, tap } from './parts';
import { TimeWheel } from './TimeWheel';

type Pick = 'gap' | 'last' | 'now' | 'other';
const GREEN = '#15803D';
const RED = '#B42318';
const AMBER = '#B54708';
const DAY = 24 * 3600_000;

const secsOf = (c: string) => { const [h = 0, m = 0, s = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + s; };
/** "20.6 h" / "45 min" — the length of a silence. */
const gapText = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min >= 120 ? `${(min / 60).toFixed(1).replace(/\.0$/, '')} h` : `${min} min`;
};
const span = (min: number) => {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};

function Option({ on, onPick, icon, title, sub, badge }: { on: boolean; onPick: () => void; icon: React.ReactNode; title: string; sub: string; badge?: string }) {
  return (
    <TouchableOpacity style={[s.opt, on && s.optOn]} onPress={() => { tap(); onPick(); }} activeOpacity={0.85} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <View style={[s.radio, on && s.radioOn]}>{on ? <View style={s.radioDot} /> : null}</View>
      <View style={s.optIcon}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={s.optTitle}>{title}</Text>
          {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
        </View>
        <Text style={s.optSub} numberOfLines={1}>{sub}</Text>
      </View>
    </TouchableOpacity>
  );
}

export function EndTimeSheet({ visible, trip, tz, f, mode, dutyHours, onClose, onSubmit }: {
  visible: boolean;
  trip: OperatorTripDetail;
  tz: string;
  f: Formatters;
  /** confirm: completes the trip. edit: changes a finished trip's end time. */
  mode: 'confirm' | 'edit';
  /** 10 / 12 for a duty: the sheet shows the hours it adds up to. */
  dutyHours: number | null;
  onClose: () => void;
  /** stopsAfterEnd: what to do with the stop times after the end, when there are any. */
  onSubmit: (endedAt: string, stopsAfterEnd: StopsAfterEnd | null) => Promise<void>;
}) {
  const last = useMemo(() => lastDriverTimeOf(trip), [trip]);
  /** The driver's last time before a long silence (forgot to close the trip) — the likely real end. */
  const quiet = useMemo(() => beforeSilenceOf(trip), [trip]);
  const [pick, setPick] = useState<Pick>(() => (quiet ? 'gap' : mode === 'edit' ? 'other' : last ? 'last' : 'now'));
  const [now] = useState(() => new Date().toISOString());
  // "Another time": a day (as any instant on it) and a clock.
  const seed = mode === 'edit' && trip.actual_end ? trip.actual_end : last?.at ?? now;
  const [day, setDay] = useState(seed);
  const [clock, setClock] = useState(() => `${isoToWall(seed, tz).clock.slice(0, 5)}:00`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const other = useMemo(() => {
    const ms = Date.parse(day) + (secsOf(clock) - secsOf(isoToWall(day, tz).clock)) * 1000;
    return new Date(ms).toISOString();
  }, [day, clock, tz]);
  const chosen = pick === 'gap' && quiet ? quiet.at : pick === 'last' && last ? last.at : pick === 'now' ? now : other;

  // Stops the driver tapped after this end: they come back with it (TRP-0509).
  const [after, setAfter] = useState<StopsAfterEnd>('move');
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const past = useMemo(() => stopsPastEnd(stops, chosen, after), [stops, chosen, after]);
  const pastTimes = past.reduce((n, c) => n + (c.arrival ? 1 : 0) + (c.departure ? 1 : 0), 0);
  /** Can a stop be cleared? Only when one was reached after the end (else "clear" only moves a "left"). */
  const canClear = useMemo(() => stopsPastEnd(stops, chosen, 'clear').some((c) => c.arrival), [stops, chosen]);
  const mode2 = canClear ? after : 'move';

  // Days to choose from: the trip's start day up to today (at most four).
  const days = useMemo(() => {
    const from = Date.parse(trip.actual_start ?? trip.planned_start ?? now);
    const out: string[] = [];
    for (let t = Date.parse(now); out.length < 4 && t >= from - DAY; t -= DAY) out.unshift(new Date(t).toISOString());
    return out;
  }, [trip.actual_start, trip.planned_start, now]);

  const start = trip.actual_start ? Date.parse(trip.actual_start) : NaN;
  const minutes = Number.isFinite(start) ? (Date.parse(chosen) - start) / 60_000 : NaN;
  const tooEarly = Number.isFinite(minutes) && minutes < 0;
  // Against the time the sheet opened ("Now" is that time too).
  const future = Date.parse(chosen) > Date.parse(now) + 2 * 60_000;
  const over = dutyHours && Number.isFinite(minutes) ? minutes - dutyHours * 60 : NaN;

  const submit = async () => {
    if (tooEarly || future) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(chosen, past.length ? mode2 : null);
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal visible={visible} onClose={onClose} type="bottom-sheet" title={mode === 'confirm' ? 'Confirm delivery' : 'Change end time'} maxHeight="94%">
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>When did the trip end?</Text>

        {quiet ? (
          <Option on={pick === 'gap'} onPick={() => setPick('gap')} icon={<Hourglass size={17} color={AMBER} />}
            title={`Before the ${gapText(quiet.gapMs)} gap`}
            sub={`${f.dayTime(quiet.at)}${quiet.what ? ` · ${quiet.what}` : ''}`} badge="Suggested" />
        ) : null}
        {quiet ? <Text style={s.gapNote}>The driver sent nothing for {gapText(quiet.gapMs)}, then tapped again — they likely forgot to close the trip.</Text> : null}

        {last ? (
          <Option on={pick === 'last'} onPick={() => setPick('last')} icon={<Camera size={17} color={INK} />} title={last.kind === 'screenshot' ? 'Last screenshot' : 'Last stop time'}
            sub={`${f.dayTime(last.at)}${last.what ? ` · ${last.what}` : ''}`} badge={mode === 'confirm' && !quiet ? 'Suggested' : undefined} />
        ) : null}
        <Option on={pick === 'now'} onPick={() => setPick('now')} icon={<Clock3 size={17} color={INK} />} title="Now" sub={f.dayTime(now)} />
        <Option on={pick === 'other'} onPick={() => setPick('other')} icon={<PenLine size={17} color={INK} />} title="Another time" sub={pick === 'other' ? f.dayTime(other) : 'Pick the day and time'} />

        {pick === 'other' ? (
          <View style={s.picker}>
            <View style={s.days}>
              {days.map((d) => {
                const on = isoToWall(d, tz).date === isoToWall(day, tz).date;
                return (
                  <TouchableOpacity key={d} style={[s.dayChip, on && s.dayChipOn]} onPress={() => { tap(); setDay(d); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <Text style={[s.dayText, on && { color: '#fff' }]}>{f.dayKey(d) === f.dayKey(now) ? 'Today' : f.dayMonth(d)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TimeWheel compact value={clock} onChange={setClock} />
          </View>
        ) : null}

        {/* What the choice adds up to — the number the customer is billed on for a duty. */}
        {Number.isFinite(minutes) && !tooEarly ? (
          <View style={[s.result, over > 0 && s.resultOver]}>
            <Text style={s.resultLabel}>{dutyHours ? `${dutyHours} HOURS DUTY` : 'TRIP TIME'}</Text>
            <Text style={[s.resultValue, over > 0 && { color: RED }]}>
              {span(minutes)}{dutyHours ? <Text style={s.resultOf}>  of {dutyHours} h</Text> : null}
            </Text>
            <Text style={s.resultSub}>
              {f.smart(trip.actual_start)} → {f.smart(chosen)}
              {dutyHours ? (over > 0 ? ` · ${span(over)} over` : ` · within ${dutyHours} h`) : ''}
            </Text>
          </View>
        ) : null}
        {/* The stops the driver tapped after this end, and what happens to them — before saving. */}
        {past.length && !tooEarly && !future ? (
          <View style={s.after}>
            <View style={s.afterHead}>
              <AlertTriangle size={16} color={AMBER} strokeWidth={2.4} />
              <Text style={s.afterTitle}>
                {past.length === 1 ? '1 stop was' : `${past.length} stops were`} tapped after {f.time(chosen)}
              </Text>
            </View>
            {past.map((c) => {
              const i = stops.findIndex((st) => st.id === c.stopId);
              const st = stops[i];
              return (
                <View key={c.stopId} style={s.afterStop}>
                  <Text style={s.afterName} numberOfLines={1}>{stopName(st, i)}</Text>
                  {([['ARRIVED', c.arrival], ['LEFT', c.departure]] as const).map(([label, ch]) => ch ? (
                    <View key={label} style={s.afterRow}>
                      <Text style={s.afterLabel}>{label}</Text>
                      <Text style={s.afterFrom}>{f.dateTime(ch.from)}</Text>
                      <ArrowRight size={13} color={MUTED} />
                      <Text style={[s.afterTo, !ch.to && s.afterCleared]}>{ch.to ? f.dateTime(ch.to) : 'cleared'}</Text>
                    </View>
                  ) : null)}
                </View>
              );
            })}
            {canClear ? (
              <View style={s.seg} accessibilityRole="radiogroup">
                {(['move', 'clear'] as const).map((m) => (
                  <TouchableOpacity key={m} style={[s.segBtn, after === m && s.segOn]} onPress={() => { tap(); setAfter(m); }}
                    accessibilityRole="radio" accessibilityState={{ selected: after === m }}>
                    <Text style={[s.segText, after === m && s.segTextOn]}>{m === 'move' ? `Move to ${f.time(chosen)}` : 'Not reached · clear'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            <Text style={s.afterNote}>
              {mode2 === 'clear'
                ? 'Use when the truck never went there on this trip. Its screenshots stay on the trip.'
                : 'Use when the truck was already there — the driver only tapped it late.'}
            </Text>
          </View>
        ) : null}
        {tooEarly ? <Text style={s.error}>That is before the trip started ({f.smart(trip.actual_start)}).</Text> : null}
        {future ? <Text style={s.error}>The end time can’t be in the future.</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        <TouchableOpacity style={[s.primary, (busy || tooEarly || future) && { opacity: 0.5 }]} disabled={busy || tooEarly || future} onPress={() => { tap(); void submit(); }} accessibilityRole="button">
          <Text style={s.primaryText}>{busy ? 'Saving…' : mode === 'confirm' ? `Confirm delivery · ended ${f.time(chosen)}` : `Save · ended ${f.time(chosen)}`}</Text>
        </TouchableOpacity>
        <Text style={s.note}>
          {mode === 'confirm' ? 'Completes the trip. You can change the end time later.' : 'The end time changes.'}
          {pastTimes ? ` ${pastTimes} stop time${pastTimes === 1 ? '' : 's'} ${mode2 === 'clear' ? 'cleared' : 'moved back'} with it.` : mode === 'edit' ? ' No stop time changes.' : ''}
        </Text>
      </ScrollView>
    </AppModal>
  );
}

const s = StyleSheet.create({
  lead: { fontSize: 15, fontWeight: '700', color: INK, marginBottom: 10 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: '#E4E4E7', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 8 },
  optOn: { borderColor: INK, backgroundColor: '#FAFAFA' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#C4C4CC', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: INK },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: INK },
  optIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#F1F3F7', alignItems: 'center', justifyContent: 'center' },
  optTitle: { fontSize: 15, fontWeight: '800', color: INK },
  optSub: { fontSize: 13, color: MUTED, marginTop: 1, fontVariant: ['tabular-nums'] },
  badge: { backgroundColor: '#E8F5EE', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { fontSize: 11, fontWeight: '800', color: GREEN },
  picker: { borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 14, padding: 10, marginBottom: 8 },
  days: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  dayChip: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#E4E4E7' },
  dayChipOn: { backgroundColor: INK, borderColor: INK },
  dayText: { fontSize: 13, fontWeight: '800', color: INK },
  result: { backgroundColor: '#F0FAF4', borderRadius: 14, padding: 12, marginTop: 4 },
  resultOver: { backgroundColor: '#FDF2F2' },
  resultLabel: { fontSize: 11, fontWeight: '800', color: MUTED, letterSpacing: 0.5 },
  resultValue: { fontSize: 24, fontWeight: '800', color: GREEN, marginTop: 2, fontVariant: ['tabular-nums'] },
  resultOf: { fontSize: 14, fontWeight: '700', color: MUTED },
  resultSub: { fontSize: 12.5, color: MUTED, marginTop: 2, fontVariant: ['tabular-nums'] },
  error: { fontSize: 13, fontWeight: '700', color: RED, textAlign: 'center', marginTop: 8 },
  primary: { backgroundColor: INK, borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 14 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  note: { fontSize: 12, color: MUTED, textAlign: 'center', marginTop: 8, marginBottom: 10 },
  gapNote: { fontSize: 12, color: AMBER, marginTop: -2, marginBottom: 10, marginHorizontal: 4, lineHeight: 16 },
  after: { borderWidth: 1.5, borderColor: '#FEC84B', backgroundColor: '#FFFCF5', borderRadius: 14, padding: 12, marginTop: 10 },
  afterHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  afterTitle: { fontSize: 14, fontWeight: '800', color: AMBER, flex: 1 },
  afterStop: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#F2E6CC', paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 },
  afterName: { fontSize: 14, fontWeight: '800', color: INK, marginBottom: 4 },
  afterRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  afterLabel: { fontSize: 10.5, fontWeight: '800', color: MUTED, letterSpacing: 0.5, width: 58 },
  afterFrom: { fontSize: 13, color: MUTED, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  afterTo: { fontSize: 13.5, fontWeight: '800', color: GREEN, fontVariant: ['tabular-nums'] },
  afterCleared: { color: RED },
  seg: { flexDirection: 'row', backgroundColor: '#F1F1F3', borderRadius: 11, padding: 3, marginTop: 4 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 13, fontWeight: '700', color: MUTED },
  segTextOn: { color: INK, fontWeight: '800' },
  afterNote: { fontSize: 12, color: MUTED, marginTop: 8, lineHeight: 16 },
});
