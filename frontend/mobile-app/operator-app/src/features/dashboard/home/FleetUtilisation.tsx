/**
 * Home's "Fleet": every truck at a glance, with faces (owner, 22 Nov: "upgrade the fleet
 * utilisation using profile pics — right now it's not useful").
 *
 *   Fleet                                   [Today | Week | Month]
 *   ( ring: blue on trip · green free · amber workshop · grey no driver )
 *   ( 2/12 working )   17% used today · 2 of 12 trucks ran a trip
 *
 *   ● Free to book 9   (driver photo, plate)  →  — trucks on a trip are Live trips' job
 *   Workshop · 1  [plate]      No driver · 1  [plate]
 *
 * A face opens its trip (on trip) or its truck. The share for the period comes from
 * /dashboard/fleet-utilization (falls back to "on a trip right now" without Reports).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Truck, Wrench } from 'lucide-react-native';
import { isOnRoad, isLateToStart, type LiveUnit } from '../../../lib/operator';
import { color, tone, type Tone } from '@/ui/tokens';
import { CompanyAvatar, initialsOf, niceName, shortName } from '../../trips/create/components/ui';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { useFleetUtilization } from '../hooks/useFleetUtilization';
import type { FleetPeriod } from '../types';
import { tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';

const PERIODS: { value: FleetPeriod; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];
const PERIOD_SHORT: Record<FleetPeriod, string> = { today: 'today', week: 'this week', month: 'this month' };

type State = 'trip' | 'free' | 'workshop' | 'nodriver';
const STATES: { key: State; label: string; tone: Tone }[] = [
  { key: 'trip', label: 'On trip', tone: 'blue' },
  { key: 'free', label: 'Free', tone: 'green' },
  { key: 'workshop', label: 'Workshop', tone: 'amber' },
  { key: 'nodriver', label: 'No driver', tone: 'gray' },
];

const stateOf = (u: LiveUnit): State | null => {
  const st = u.vehicle?.status;
  if (st === 'Inactive') return null;
  if (u.trip && (isOnRoad(u) || isLateToStart(u))) return 'trip';
  if (st === 'Maintenance') return 'workshop';
  if (!u.driver) return 'nodriver';
  return 'free';
};

const pct = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;

/** The fleet as a ring: one arc per state, sized by its count; the working count in the middle. */
function FleetRing({ parts, total, working, size = 92, stroke = 11 }: { parts: { n: number; c: string }[]; total: number; working: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const shown = parts.filter((p) => p.n > 0);
  const gap = shown.length > 1 ? 3 : 0;
  const arcs = shown.map((p, i) => ({
    c: p.c,
    len: (p.n / (total || 1)) * c,
    start: shown.slice(0, i).reduce((a, q) => a + (q.n / (total || 1)) * c, 0),
  }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color.fill} strokeWidth={stroke} fill="none" />
        {arcs.map((p, i) => (
          <Circle key={i} cx={size / 2} cy={size / 2} r={r} stroke={p.c} strokeWidth={stroke} fill="none"
            strokeDasharray={`${Math.max(0, p.len - gap)} ${c}`} strokeDashoffset={-p.start} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ))}
      </Svg>
      <Text style={s.ringBig}>{working}<Text style={s.ringOf}>{`/${total}`}</Text></Text>
      <Text style={s.ringLabel}>working</Text>
    </View>
  );
}

/** One truck: the driver's face ringed in its state's colour, the customer's logo on its corner, the plate under. */
function Face({ u, st, onPress }: { u: LiveUnit; st: State; onPress: () => void }) {
  const t = tone[STATES.find((x) => x.key === st)!.tone];
  const name = u.driver ? niceName(u.driver.name) : '';
  // Free now but with a trip coming up: say when it's booked (the trip is in Starting soon / Schedule).
  const booked = st === 'free' && u.trip?.phase === 'upcoming' && u.trip.planned_start
    ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(u.trip.planned_start))
    : null;
  return (
    <TouchableOpacity style={s.face} onPress={() => { tap(); onPress(); }} accessibilityRole="button"
      accessibilityLabel={`${u.vehicle?.plate_number ?? 'Truck'}${name ? `, ${name}` : ''}`}>
      <View style={[s.faceRing, { borderColor: t.dot }]}>
        {u.driver ? (
          <DriverAvatar initials={initialsOf(name)} avatarUrl={u.driver.avatar_url} size={44} />
        ) : (
          <View style={[s.truckTile, { backgroundColor: t.bg }]}>
            {st === 'workshop' ? <Wrench size={19} color={t.fg} /> : <Truck size={19} color={t.fg} />}
          </View>
        )}
        {st === 'trip' && u.trip ? (
          <View style={s.badge}><CompanyAvatar name={u.trip.customer_name} url={u.trip.customer_logo_url} size={20} /></View>
        ) : null}
      </View>
      <Text style={s.plate} numberOfLines={1}>{u.vehicle?.plate_number ?? '—'}</Text>
      {booked ? (
        <Text style={[s.who, { color: tone.sky.fg, fontWeight: '700' }]} numberOfLines={1}>{`Booked ${booked}`}</Text>
      ) : (
        <Text style={s.who} numberOfLines={1}>{name ? shortName(name) : st === 'workshop' ? 'In service' : 'No driver'}</Text>
      )}
    </TouchableOpacity>
  );
}

export function FleetUtilisation({ units, onAll, onOpenTruck, onOpenTrip }: {
  units: LiveUnit[];
  onAll: () => void;
  onOpenTruck: (vehicleId: string) => void;
  onOpenTrip: (tripId: string) => void;
}) {
  const [period, setPeriod] = useState<FleetPeriod>('today');
  const util = useFleetUtilization(period);

  const groups = useMemo(() => {
    const g: Record<State, LiveUnit[]> = { trip: [], free: [], workshop: [], nodriver: [] };
    for (const u of units) {
      if (!u.vehicle) continue;
      const st = stateOf(u);
      if (st) g[st].push(u);
    }
    // Late first on trip; drivers with photos first elsewhere, then by plate.
    const byPlate = (a: LiveUnit, b: LiveUnit) => (a.vehicle!.plate_number).localeCompare(b.vehicle!.plate_number);
    g.trip.sort((a, b) => Number(b.trip?.phase === 'delayed') - Number(a.trip?.phase === 'delayed') || byPlate(a, b));
    // Free with nothing booked first, then booked ones; photos first, then by plate.
    g.free.sort((a, b) => Number(a.trip?.phase === 'upcoming') - Number(b.trip?.phase === 'upcoming') || Number(!a.driver?.avatar_url) - Number(!b.driver?.avatar_url) || byPlate(a, b));
    return g;
  }, [units]);

  const total = STATES.reduce((a, x) => a + groups[x.key].length, 0);
  if (!total) return null;

  const t = util.data?.totals;
  const share = util.data && t ? (util.data.fromTrips ? t.periodUtilization : t.overallUtilization) : null;
  const ran = util.data && t ? (util.data.fromTrips ? t.activeInPeriod : t.inUse) : null;
  const parts = STATES.map((x) => ({ n: groups[x.key].length, c: tone[x.tone].dot }));

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title="Fleet" icon={Truck} tone="green" link="All trucks" onLink={onAll} />
      <View style={s.card}>
        <View style={s.top}>
          <FleetRing parts={parts} total={total} working={groups.trip.length} />
          <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <View style={s.periods}>
              {PERIODS.map((p) => (
                <TouchableOpacity key={p.value} style={[s.period, period === p.value && s.periodOn]} onPress={() => { tap(); setPeriod(p.value); }}
                  accessibilityRole="radio" accessibilityState={{ selected: period === p.value }}>
                  <Text style={[s.periodText, period === p.value && s.periodTextOn]}>{p.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.used} numberOfLines={1}>
              <Text style={s.usedBig}>{share == null ? '—' : pct(share)}</Text>{` used ${PERIOD_SHORT[period]}`}
            </Text>
            {ran != null ? <Text style={s.usedSub} numberOfLines={1}>{`${ran} of ${t!.totalTrucks} trucks ran a trip`}</Text> : null}
          </View>
        </View>

        {/* Faces only for the trucks free to book — the ones on a trip are in Live trips above (owner, 22 Nov: no repetition). */}
        {!groups.free.length ? <Text style={s.none}>No truck free right now.</Text> : null}
        {STATES.filter((x) => x.key === 'free' && groups[x.key].length).map((x) => (
          <View key={x.key} style={s.group}>
            <View style={s.groupHead}>
              <View style={[s.dot, { backgroundColor: tone[x.tone].dot }]} />
              <Text style={s.groupTitle}>Free to book</Text>
              <View style={[s.groupCount, { backgroundColor: tone[x.tone].bg }]}><Text style={[s.groupCountText, { color: tone[x.tone].fg }]}>{groups[x.key].length}</Text></View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.faces}>
              {groups[x.key].map((u) => (
                <Face key={u.key} u={u} st={x.key}
                  onPress={() => (x.key === 'trip' && u.trip ? onOpenTrip(u.trip.id) : onOpenTruck(u.vehicle!.id))} />
              ))}
            </ScrollView>
          </View>
        ))}

        {/* Workshop / no driver are few: one compact line of plates each (owner, 22 Nov). */}
        {STATES.filter((x) => (x.key === 'workshop' || x.key === 'nodriver') && groups[x.key].length).map((x) => (
          <View key={x.key} style={s.slim}>
            {x.key === 'workshop' ? <Wrench size={14} color={tone[x.tone].dot} /> : <Truck size={14} color={tone[x.tone].dot} />}
            <Text style={s.slimTitle}>{`${x.label} · ${groups[x.key].length}`}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.plates}>
              {groups[x.key].map((u) => (
                <TouchableOpacity key={u.key} style={[s.plateTag, { backgroundColor: tone[x.tone].bg }]} onPress={() => { tap(); onOpenTruck(u.vehicle!.id); }}
                  accessibilityRole="button" accessibilityLabel={`${u.vehicle!.plate_number}, ${x.label}`}>
                  <Text style={[s.plateTagText, { color: tone[x.tone].fg }]}>{u.vehicle!.plate_number}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: color.surface, borderRadius: 22, borderWidth: 1, borderColor: color.line, padding: 16, gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ringBig: { fontSize: 22, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  ringOf: { fontSize: 13, fontWeight: '700', color: color.faint },
  ringLabel: { fontSize: 10.5, fontWeight: '700', color: color.muted, marginTop: -2 },
  periods: { flexDirection: 'row', backgroundColor: color.fill, borderRadius: 10, padding: 3, gap: 3 },
  period: { flex: 1, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  periodOn: { backgroundColor: color.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  periodText: { fontSize: 12.5, fontWeight: '700', color: color.muted },
  periodTextOn: { color: color.ink },
  used: { fontSize: 13, fontWeight: '600', color: color.muted },
  usedBig: { fontSize: 20, fontWeight: '800', color: tone.blue.dot, fontVariant: ['tabular-nums'] },
  usedSub: { fontSize: 12, color: color.muted, marginTop: -4 },
  group: { gap: 8, borderTopWidth: 1, borderTopColor: color.hair, paddingTop: 12 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  groupTitle: { fontSize: 14, fontWeight: '700', color: color.ink },
  groupCount: { minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  groupCountText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  faces: { gap: 10, paddingRight: 4 },
  none: { fontSize: 13, fontWeight: '600', color: color.muted, borderTopWidth: 1, borderTopColor: color.hair, paddingTop: 12 },
  slim: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderTopColor: color.hair, paddingTop: 10 },
  slimTitle: { fontSize: 13, fontWeight: '700', color: color.muted },
  plates: { gap: 6, paddingRight: 4 },
  plateTag: { height: 26, paddingHorizontal: 9, borderRadius: 8, justifyContent: 'center' },
  plateTagText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  face: { width: 62, alignItems: 'center', gap: 3 },
  faceRing: { width: 54, height: 54, borderRadius: 27, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  truckTile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -5, bottom: -4, borderRadius: 12, borderWidth: 2, borderColor: color.surface, backgroundColor: color.surface },
  plate: { fontSize: 11, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  who: { fontSize: 10.5, color: color.muted, marginTop: -2 },
});
