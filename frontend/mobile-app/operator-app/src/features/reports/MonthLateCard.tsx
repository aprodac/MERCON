/**
 * A driver's or truck's own page: "This month — 3 days late" with the on-time bar (Reports plan §3).
 * Tap → the month's delay report filtered to them. Hidden while they have no trips this month.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Timer } from 'lucide-react-native';
import { Card, tap } from '../trips/details/components/parts';
import { reportsApi } from './reportsApi';
import { mins, periodRange, TZ } from './reportModel';
import { MONO, OnTimeBar, R } from './reportUi';

export function MonthLateCard({ kind, id }: { kind: 'driver' | 'truck'; id: string }) {
  const router = useRouter();
  const m = periodRange('month');
  const query = { startDate: m.start, endDate: m.end, ...(kind === 'driver' ? { driver_id: id } : { vehicle_id: id }) };
  const q = useQuery({ queryKey: ['reports', 'transit', query], queryFn: () => reportsApi.transitDelays(query), enabled: Boolean(id), staleTime: 5 * 60_000 });
  const sum = q.data?.summary;
  if (!sum || !sum.legs) return null;
  const rows = q.data!.rows;
  const road = rows.filter((r) => r.status === 'no_times' && r.departed_at).length;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  const lateDays = new Set(rows.filter((r) => r.status === 'late' && r.date).map((r) => day.format(new Date(r.date!)))).size;
  const pct = sum.pct_on_time;

  return (
    <TouchableOpacity activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="This month's delays"
      onPress={() => { tap(); router.push({ pathname: '/report-delays', params: { period: 'month', ...(kind === 'driver' ? { driver_id: id } : { vehicle_id: id }) } }); }}>
      <Card>
        <View style={s.head}>
          <Timer size={15} color={sum.late ? R.late : R.ok} />
          <Text style={s.title}>This month</Text>
          <Text style={[s.big, { color: sum.late ? R.late : R.ok }]}>{sum.late ? `${lateDays} day${lateDays === 1 ? '' : 's'} late` : 'Never late'}</Text>
          <ChevronRight size={16} color={R.faint} />
        </View>
        <Text style={s.sub}>
          <Text style={[s.strong, MONO]}>{sum.legs}</Text>{` trip${sum.legs === 1 ? '' : 's'}`}
          {pct != null ? <Text>{'  ·  '}<Text style={[s.strong, MONO]}>{`${Math.round(pct)}%`}</Text>{' on time'}</Text> : null}
          {sum.late ? <Text>{'  ·  avg '}<Text style={[s.strong, MONO]}>{mins(sum.avg_late_min)}</Text>{' late'}</Text> : null}
        </Text>
        <View style={{ marginTop: 8 }}>
          <OnTimeBar onTime={sum.on_time} late={sum.late} road={road} none={Math.max(0, sum.legs - sum.measured - road)} />
        </View>
      </Card>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { fontSize: 13, fontWeight: '700', color: R.sub },
  big: { marginLeft: 'auto', fontSize: 15, fontWeight: '800' },
  sub: { fontSize: 13, color: R.sub, marginTop: 6 },
  strong: { fontWeight: '800', color: R.ink },
});
