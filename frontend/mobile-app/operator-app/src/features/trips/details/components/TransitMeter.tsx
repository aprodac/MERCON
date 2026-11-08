/**
 * Transit time on a normal trip's Stops tab: started at, how much of the planned
 * transit time is used and how much is left, as a bar — the same card a 10 / 12
 * hours duty shows for its hours (TestFlight 7 Nov: "In local trip it shows how
 * many hours passed … similarly show the transit time in other trips, same UI,
 * like started time and remaining TT").
 *
 * The leg on the road: the way out until its last stop is reached, then the way
 * back (a round trip). Planned transit = the leg's first stop's planned time to
 * its last stop's. Shown only when that plan exists.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { OperatorTripDetail, TripPhase } from '../../../../lib/operator';
import { formatDuration, tripLegsOf, type Formatters, type Stop } from '../tripDetailsModel';
import { Card, INK, MUTED } from './parts';

const GREEN = '#15803D';
const RED = '#B42318';
const BLUE = '#1D4ED8';

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

function legClock(trip: OperatorTripDetail, phase: TripPhase, now: number) {
  const legs = tripLegsOf(trip);
  const out = legs.outbound as Stop[];
  const back = legs.round ? (legs.ret as Stop[]) : [];
  const outDone = !!out[out.length - 1]?.actual_arrival;
  // On the way back once the way out is done (its first stop is the way out's last).
  const onBack = back.length > 0 && outDone;
  const stops = onBack ? [out[out.length - 1], ...back] : out;
  if (stops.length < 2) return null;
  const first = stops[0];
  const last = stops[stops.length - 1];
  const planned = (ms(last.planned_arrival) - ms(onBack ? first.planned_arrival : first.planned_arrival)) / 60_000;
  if (!Number.isFinite(planned) || planned <= 0) return null;
  const startIso = onBack
    ? first.actual_departure ?? first.actual_arrival ?? null
    : first.actual_departure ?? first.actual_arrival ?? trip.actual_start ?? null;
  const start = ms(startIso);
  const arrived = ms(last.actual_arrival);
  const finished = phase === 'done' || phase === 'cancelled';
  const ended = Number.isFinite(arrived) || finished;
  const end = Number.isFinite(arrived) ? arrived : finished ? ms(trip.actual_end) : now;
  return {
    label: back.length ? (onBack ? 'Way back' : 'Way out') : null,
    planned,
    startIso: Number.isFinite(start) ? startIso : null,
    used: Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 60_000) : null,
    ended,
    dueIso: Number.isFinite(start) ? new Date(start + planned * 60_000).toISOString() : null,
  };
}

export function TransitMeter({ trip, phase, f }: { trip: OperatorTripDetail; phase: TripPhase; f: Formatters }) {
  // Ticks each minute while it runs, so "left" stays current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (phase === 'cancelled') return null;
  const c = legClock(trip, phase, now);
  if (!c) return null;
  const over = c.used != null ? c.used - c.planned : 0;
  const pct = c.used != null ? Math.min(1, c.used / c.planned) : 0;
  const state = c.used == null ? null : over > 0 ? `${formatDuration(over * 60)} over` : c.ended ? 'Arrived' : 'On the road';

  return (
    <Card style={{ paddingVertical: 14, marginBottom: 12 }}>
      <View style={s.head}>
        <Text style={s.label}>TRANSIT TIME{c.label ? ` · ${c.label.toUpperCase()}` : ''}</Text>
        {state ? <Text style={[s.state, { color: over > 0 ? RED : c.ended ? GREEN : BLUE }]}>{state}</Text> : null}
      </View>
      {c.used != null && c.startIso ? (
        <>
          <Text style={s.used}>
            <Text style={[s.big, over > 0 && { color: RED }]}>{formatDuration(c.used * 60)}</Text>
            <Text style={s.of}>  of {formatDuration(c.planned * 60)}</Text>
          </Text>
          <View style={s.track}>
            <View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: over > 0 ? RED : GREEN }]} />
          </View>
          <Text style={s.sub}>
            Started {f.smart(c.startIso)}
            {!c.ended && c.dueIso ? ` · due ${f.smart(c.dueIso)}` : ''}
            {!c.ended && over < 0 ? ` · ${formatDuration(-over * 60)} left` : ''}
          </Text>
        </>
      ) : (
        <Text style={s.sub}>Not started yet · planned {formatDuration(c.planned * 60)}</Text>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 11.5, fontWeight: '800', color: MUTED, letterSpacing: 0.6 },
  state: { fontSize: 12.5, fontWeight: '800' },
  used: { marginTop: 4 },
  big: { fontSize: 30, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  of: { fontSize: 15, fontWeight: '700', color: MUTED },
  track: { height: 10, borderRadius: 5, backgroundColor: '#EEF0F3', overflow: 'hidden', marginTop: 8 },
  fill: { height: 10, borderRadius: 5 },
  sub: { fontSize: 12.5, color: MUTED, marginTop: 8 },
});
