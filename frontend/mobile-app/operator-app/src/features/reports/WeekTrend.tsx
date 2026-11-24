/** The last 7 days' on time as seven small bars (Reports hub and Home's Yesterday card). */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { TransitRow } from '@mercon/shared-types';
import { tap } from '../trips/create/components/ui';
import { addDays, TZ } from './reportModel';

const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };

/** The last 7 days' on time, one bar per day (green = on time, red = late). Tap → the week's delay report. */
export function WeekTrend({ rows, week, onOpen }: { rows?: TransitRow[]; week: { start: string; end: string }; onOpen: () => void }) {
  if (!rows?.length) return null;
  const dayOf = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso)) : '');
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.end, i - 6));
  const per = days.map((d) => {
    const r = rows.filter((x) => dayOf(x.date) === d);
    const ok = r.filter((x) => x.status === 'on_time').length;
    const late = r.filter((x) => x.status === 'late').length;
    return { d, ok, late, pct: ok + late ? Math.round((ok / (ok + late)) * 100) : null };
  });
  const wk = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
  return (
    <TouchableOpacity style={s.trend} activeOpacity={0.85} onPress={() => { tap(); onOpen(); }} accessibilityRole="button" accessibilityLabel="Last 7 days on time">
      <View style={s.trendHead}>
        <Text style={s.trendTitle}>Last 7 days</Text>
        <Text style={s.trendSub}>% on time</Text>
        <View style={{ marginLeft: 'auto' }}><ChevronRight size={16} color={Colors.gray400} /></View>
      </View>
      <View style={s.trendRow}>
        {per.map((p) => (
          <View key={p.d} style={s.trendCol}>
            <Text style={[s.trendPct, MONO, { color: p.pct == null ? Colors.gray400 : p.pct >= 90 ? '#2E7D32' : p.pct >= 70 ? '#B26A00' : '#C0392B' }]}>{p.pct == null ? '—' : `${p.pct}`}</Text>
            <View style={s.trendBar}>
              {p.pct == null ? null : <>
                <View style={{ flex: p.late, backgroundColor: '#F2765F' }} />
                <View style={{ flex: p.ok, backgroundColor: '#4CC38A' }} />
              </>}
            </View>
            <Text style={s.trendDay}>{wk.format(new Date(`${p.d}T12:00:00Z`)).slice(0, 2)}</Text>
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );
}


const s = StyleSheet.create({
  trend: { backgroundColor: '#fff', borderRadius: 16, padding: 12, gap: 8 },
  trendHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trendTitle: { fontSize: 14, fontWeight: '800', color: Colors.charcoal },
  trendSub: { fontSize: 12, color: Colors.gray500 },
  trendRow: { flexDirection: 'row', gap: 6 },
  trendCol: { flex: 1, alignItems: 'center', gap: 4 },
  trendPct: { fontSize: 11.5, fontWeight: '800' },
  trendBar: { width: '100%', height: 34, borderRadius: 6, overflow: 'hidden', backgroundColor: Colors.gray100 },
  trendDay: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
});
