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
import { transitLegs } from '@mercon/shared-types';
import { formatDuration, sortedStops, stopName, transitTripOf, type Formatters } from '../tripDetailsModel';
import { niceName } from '../../create/components/ui';
import { Card, INK, MUTED } from './parts';

const GREEN = '#15803D';
const RED = '#B42318';
const BLUE = '#1D4ED8';

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

function legClock(trip: OperatorTripDetail, phase: TripPhase, now: number) {
  // The leg on the road and its TT, by the one rule (shared-types tripTransit): the way out until its
  // last stop is reached, then the way back. TT = the loading's planned time → the last stop's.
  const legs = transitLegs(transitTripOf(trip));
  if (!legs.length) return null;
  const L = legs.find((x) => !x.arrivedAt) ?? legs[legs.length - 1];
  if (L.ttMin == null || L.ttMin <= 0) return null;
  const finished = phase === 'done' || phase === 'cancelled';
  const start = L.startedAt?.getTime() ?? NaN;
  const arrived = L.arrivedAt?.getTime() ?? NaN;
  const ended = Number.isFinite(arrived) || finished;
  const end = Number.isFinite(arrived) ? arrived : finished ? ms(trip.actual_end) : now;
  const first = sortedStops(trip)[L.indexes[0]];
  return {
    // A finished trip whose leg can't be timed: the stop that has no time (TestFlight 22 Dec, TRP-0548).
    untimedFrom: finished && !Number.isFinite(start) && first ? niceName(stopName(first, L.indexes[0])) : null,
    label: legs.length > 1 ? (L.leg === 1 ? 'Way back' : 'Way out') : null,
    planned: L.ttMin,
    startIso: Number.isFinite(start) ? new Date(start).toISOString() : null,
    used: Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 60_000) : null,
    ended,
    dueIso: Number.isFinite(start) ? new Date(start + L.ttMin * 60_000).toISOString() : null,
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
        <Text style={s.sub}>{c.untimedFrom ? `Can’t be worked out: ${c.untimedFrom} has no time` : phase === 'done' ? 'No times saved' : 'Not started yet'} · planned {formatDuration(c.planned * 60)}</Text>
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
