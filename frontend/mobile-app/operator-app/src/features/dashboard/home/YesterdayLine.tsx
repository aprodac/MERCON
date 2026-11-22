/**
 * Home: one slim "how did yesterday go" line under Needs you (Reports plan §5).
 *   Yesterday   94 trips · 85% on time · 14 late   ›
 *   [green | red | blue | grey bar]
 * Tap → Delay report for yesterday. Shares its cache with the Reports hub hero.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Timer } from 'lucide-react-native';
import { color, tone } from '@/ui/tokens';
import { reportsApi } from '@/features/reports/reportsApi';
import { periodRange } from '@/features/reports/reportModel';

export function YesterdayLine({ onOpen }: { onOpen: () => void }) {
  const y = periodRange('yesterday');
  const q = useQuery({ queryKey: ['reports', 'transit', y], queryFn: () => reportsApi.transitDelays({ startDate: y.start, endDate: y.end }), staleTime: 5 * 60_000 });
  const ys = q.data?.summary;
  if (!ys || !ys.legs) return null;
  const road = q.data?.rows.filter((r) => r.status === 'no_times' && r.departed_at).length ?? 0;
  const parts = [
    { n: ys.on_time, c: tone.green.dot },
    { n: ys.late, c: tone.red.dot },
    { n: road, c: tone.blue.dot },
    { n: Math.max(0, ys.legs - ys.measured - road), c: color.line },
  ].filter((p) => p.n > 0);
  const total = parts.reduce((a, p) => a + p.n, 0) || 1;
  const pct = ys.pct_on_time;
  const pctTone = pct == null ? null : pct >= 90 ? tone.green : pct >= 70 ? tone.amber : tone.red;

  return (
    <TouchableOpacity style={s.card} activeOpacity={0.8} onPress={onOpen} accessibilityRole="button" accessibilityLabel="Yesterday's delay report">
      <View style={s.row}>
        <Timer size={15} color={color.muted} />
        <Text style={s.label}>Yesterday</Text>
        <Text style={s.figs} numberOfLines={1}>
          <Text style={s.strong}>{ys.legs}</Text>{` trip${ys.legs === 1 ? '' : 's'}`}
          {pct != null ? <Text>{'  ·  '}<Text style={[s.strong, { color: pctTone!.fg }]}>{`${Math.round(pct)}%`}</Text>{' on time'}</Text> : null}
          {'  ·  '}<Text style={[s.strong, ys.late ? { color: tone.red.fg } : null]}>{ys.late}</Text>{' late'}
        </Text>
        <ChevronRight size={16} color={color.faint} />
      </View>
      <View style={s.bar}>{parts.map((p, i) => <View key={i} style={{ flex: p.n / total, backgroundColor: p.c }} />)}</View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: color.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, gap: 8, borderWidth: 1, borderColor: color.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  label: { fontSize: 13, fontWeight: '700', color: color.ink },
  figs: { flex: 1, fontSize: 13, color: color.muted, textAlign: 'right' },
  strong: { fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  bar: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', gap: 2, backgroundColor: color.fill },
});
