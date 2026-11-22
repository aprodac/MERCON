/**
 * Under the greeting: right now in three coloured chips (owner, 22 Nov: "the page lacks life").
 *   [● 2 on the road]  [● 2 late]  [● 9 free]
 * Blue = moving / live, red = late, green = free — the same colours as the Fleet ring below.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AlarmClock, Navigation, Truck, type LucideIcon } from 'lucide-react-native';
import { tone, type Tone } from '@/ui/tokens';
import { tap } from '../../notifications/components/parts';

function Chip({ icon: Icon, n, label, t, onPress }: { icon: LucideIcon; n: number; label: string; t: Tone; onPress: () => void }) {
  const c = tone[t];
  const quiet = n === 0;
  return (
    <TouchableOpacity style={[s.chip, { backgroundColor: quiet ? tone.gray.bg : c.bg }]} activeOpacity={0.8} onPress={() => { tap(); onPress(); }}
      accessibilityRole="button" accessibilityLabel={`${n} ${label}`}>
      <View style={[s.icon, { backgroundColor: quiet ? tone.gray.dot : c.dot }]}><Icon size={13} color="#fff" strokeWidth={2.6} /></View>
      <Text style={[s.n, { color: quiet ? tone.gray.fg : c.fg }]}>{n}</Text>
      <Text style={[s.label, { color: quiet ? tone.gray.fg : c.fg }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

export function TodayStrip({ onRoad, late, free, onRoadPress, latePress, freePress }: {
  onRoad: number; late: number; free: number;
  onRoadPress: () => void; latePress: () => void; freePress: () => void;
}) {
  return (
    <View style={s.row}>
      <Chip icon={Navigation} n={onRoad} label="on the road" t="blue" onPress={onRoadPress} />
      <Chip icon={AlarmClock} n={late} label="late" t="red" onPress={latePress} />
      <Chip icon={Truck} n={free} label="free" t="green" onPress={freePress} />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginTop: -10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingLeft: 5, paddingRight: 11, borderRadius: 19, flexShrink: 1 },
  icon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  n: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  label: { fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
});
