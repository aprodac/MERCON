/**
 * Route: /report-customer?customer_id=…&period=… — one customer's report (Reports plan §2;
 * Lazin #10093: "start with the iMile report", JD #9514–20).
 *
 *   [period chips]                         [customer ▾]
 *   ┌ logo  iMile Delivery            ─────────────────┐
 *   │ (85%)  12 of 14 reached on time · 2 on the road │
 *   │ Trips 16 · Late 2 · Avg late 40m · Worst 1h 10m │
 *   │ [green|red|blue|grey bar]                        │
 *   └──────────────────────────────────────────────────┘
 *   Late trips   (date · trip · route · +delay · reason) → trip
 *   [Delay report .xlsx]  [Trip sheet .xlsx]   ← preview first, then download / WhatsApp
 *
 * Data: GET /reports/delays/transit?customer_id= and the customer's trip-sheet layout.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FileSpreadsheet, Timer } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { reportsApi } from './reportsApi';
import { shareReportGet } from './reportFiles';
import { ReportPreview } from './ReportPreview';
import { PERIODS, dayText, mins, periodRange, rangeText, type PeriodId } from './reportModel';
import { Dropdown, Face, FilterGrid, MONO, OnTimeBar, R, Ring } from './reportUi';
import { useSheetChoices } from './tripSheets';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

const REASON: Record<string, string> = {
  Traffic: 'Traffic', VehicleBreakdown: 'Breakdown', CustomerNotReady: 'Customer not ready', SlowLoadingUnloading: 'Slow loading',
  Weather: 'Weather', Documentation: 'Documents', RouteBlocked: 'Road blocked', Other: 'Other',
};
const okColor = (p: number | null) => (p == null ? R.faint : p >= 90 ? R.ok : p >= 70 ? R.warn : R.late);

export default function CustomerReportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ customer_id?: string; period?: string }>();
  const [period, setPeriod] = useState<PeriodId>((PERIODS.find(([k]) => k === p.period)?.[0] ?? 'month') as PeriodId);
  const [picked, setPicked] = useState(p.customer_id ?? '');
  const [file, setFile] = useState<'delays' | 'sheet' | null>(null);
  const { start, end } = periodRange(period);

  // Every customer with trips in the period (for the picker), then the one picked.
  const all = useQuery({ queryKey: ['reports', 'transit', { startDate: start, endDate: end }], queryFn: () => reportsApi.transitDelays({ startDate: start, endDate: end }), placeholderData: (prev) => prev });
  const customers = useMemo(() => all.data?.options.customers ?? [], [all.data]);
  const customer = picked || customers[0]?.id || '';
  const query = useMemo(() => ({ startDate: start, endDate: end, customer_id: customer }), [start, end, customer]);
  const q = useQuery({ queryKey: ['reports', 'transit', query], queryFn: () => reportsApi.transitDelays(query), enabled: Boolean(customer), placeholderData: (prev) => prev });

  const who = customers.find((c) => c.id === customer);
  const name = niceName(who?.label) || 'Customer';
  const sum = q.data?.summary;
  const rows = q.data?.rows ?? [];
  const road = rows.filter((r) => r.status === 'no_times' && r.departed_at).length;
  const late = rows.filter((r) => r.status === 'late').sort((a, b) => (b.delay_min ?? 0) - (a.delay_min ?? 0));
  const sheet = useSheetChoices({ customerId: customer, customerName: name, kind: 'trips', start, end });
  const sheetChoice = sheet.choices[0];
  const stamp = `${start}${start === end ? '' : `-${end}`}`;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <AppTopBar title="Customer report" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 110 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => { all.refetch(); q.refetch(); })} />}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.periods}>
          {PERIODS.map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => { tap(); setPeriod(k); }} style={[s.period, period === k && s.periodOn]} accessibilityRole="radio" accessibilityState={{ selected: period === k }}>
              <Text style={[s.periodText, period === k && s.periodTextOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <FilterGrid>
          <Dropdown face="customer" form label="Customer" value={customer} onChange={setPicked} wide
            options={customers.map((c) => ({ value: c.id, label: niceName(c.label), hint: `${c.count} trip${c.count === 1 ? '' : 's'}`, image: c.image }))} placeholder="Pick a customer" />
        </FilterGrid>

        {all.isLoading || (customer && q.isLoading) ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={170} radius={16} /><SkeletonBlock height={200} radius={16} /></View>
        ) : !customer ? (
          <EmptyState title="No trips in this period" subtitle="Pick a longer period." />
        ) : sum ? (
          <>
            <View style={s.card}>
              <View style={s.head}>
                <Face kind="customer" name={name} image={who?.image} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={1}>{name}</Text>
                  <Text style={s.range}>{rangeText(start, end)}</Text>
                </View>
              </View>
              <View style={s.hero}>
                <Ring pct={sum.pct_on_time} color={okColor(sum.pct_on_time)} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.heroLabel}>On time</Text>
                  <Text style={s.heroText}>{sum.measured ? `${sum.on_time} of ${sum.measured} reached on time` : 'No finished trips yet'}</Text>
                  {road ? <Text style={s.heroSub}>{`${road} on the road`}</Text> : null}
                </View>
              </View>
              <View style={s.stats}>
                <Stat label="Trips" value={String(sum.legs)} />
                <Stat label="Late" value={String(sum.late)} color={sum.late ? R.late : undefined} />
                <Stat label="Avg late" value={mins(sum.avg_late_min)} />
                <Stat label="Worst" value={sum.worst ? mins(sum.worst.delay_min) : '—'} last />
              </View>
              <OnTimeBar onTime={sum.on_time} late={sum.late} road={road} none={Math.max(0, sum.legs - sum.measured - road)} />
            </View>

            <View style={s.card}>
              <View style={s.sectionHead}>
                <Timer size={15} color={R.late} />
                <Text style={s.section}>Late trips</Text>
                <Text style={s.count}>{late.length}</Text>
              </View>
              {late.length ? late.slice(0, 30).map((r, i) => (
                <TouchableOpacity key={`${r.trip_id}-${r.leg}`} style={[s.row, i > 0 && s.rowLine]} onPress={() => { tap(); router.push({ pathname: '/trip-details', params: { id: r.trip_id } }); }} accessibilityRole="button" accessibilityLabel={`Open ${r.trip_ref ?? 'trip'}`}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{r.route}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{[dayText(r.date), r.trip_ref, r.reason ? REASON[r.reason] ?? r.reason : 'No reason yet'].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <View style={s.delay}><Text style={[s.delayText, MONO]}>{`+${mins(r.delay_min)}`}</Text></View>
                  <ChevronRight size={16} color={R.faint} />
                </TouchableOpacity>
              )) : <Text style={s.none}>No late trips — all on time.</Text>}
            </View>
          </>
        ) : null}
      </ScrollView>

      {customer ? (
        <View style={[s.bar, { paddingBottom: 10 + insets.bottom }]}>
          <FileButton icon={Timer} title="Delay report" sub="Excel" disabled={!rows.length} onPress={() => setFile('delays')} />
          <FileButton icon={FileSpreadsheet} title="Trip sheet" sub={sheetChoice?.layout ?? 'Excel'} disabled={!sheetChoice} onPress={() => setFile('sheet')} />
        </View>
      ) : null}

      <ReportPreview visible={file === 'delays'} title={`Delay report · ${name}`} sub={rangeText(start, end)}
        queryKey={['export', '/reports/delays/transit/export', query]}
        load={() => reportsApi.exportPreview('/reports/delays/transit/export', query)}
        onDownload={() => shareReportGet('/reports/delays/transit/export', query, `${niceName(name)}-delay-report-${stamp}`)}
        onClose={() => setFile(null)} />
      {sheetChoice ? (
        <ReportPreview visible={file === 'sheet'} title={`Trip sheet · ${name}`} sub={rangeText(start, end)}
          queryKey={['sheet', sheetChoice.cache, customer, 'trips', start, end]} load={sheetChoice.preview} onDownload={sheetChoice.download} onClose={() => setFile(null)} />
      ) : null}
    </SafeAreaView>
  );
}

function Stat({ label, value, color, last }: { label: string; value: string; color?: string; last?: boolean }) {
  return (
    <View style={[s.stat, last && { borderRightWidth: 0 }]}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, MONO, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

function FileButton({ icon: Icon, title, sub, onPress, disabled }: { icon: typeof Timer; title: string; sub: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity style={[s.file, disabled && { opacity: 0.45 }]} disabled={disabled} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${title}: preview and download`}>
      <View style={s.fileIcon}><Icon size={16} color="#fff" /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.fileTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.fileSub} numberOfLines={1}>{sub}</Text>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 10 },
  periods: { gap: 6, paddingVertical: 2 },
  period: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E9E9EC', justifyContent: 'center' },
  periodOn: { backgroundColor: R.ink, borderColor: R.ink },
  periodText: { fontSize: 13.5, fontWeight: '700', color: R.ink },
  periodTextOn: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontSize: 17, fontWeight: '800', color: R.ink },
  range: { fontSize: 12, color: R.sub, marginTop: 1 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroLabel: { fontSize: 11, fontWeight: '700', color: R.sub, textTransform: 'uppercase' },
  heroText: { fontSize: 15, fontWeight: '700', color: R.ink, marginTop: 2 },
  heroSub: { fontSize: 12.5, fontWeight: '600', color: '#2F5BD3', marginTop: 2 },
  stats: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7', paddingTop: 10 },
  stat: { flex: 1, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: '#E4E4E7', paddingHorizontal: 6 },
  statLabel: { fontSize: 11, color: R.sub, fontWeight: '600' },
  statValue: { fontSize: 16, fontWeight: '800', color: R.ink, marginTop: 2 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  section: { fontSize: 15, fontWeight: '800', color: R.ink },
  count: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: R.sub },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  rowTitle: { fontSize: 14, fontWeight: '700', color: R.ink },
  rowSub: { fontSize: 12, color: R.sub, marginTop: 1 },
  delay: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: R.lateSoft },
  delayText: { fontSize: 12.5, fontWeight: '800', color: R.late },
  none: { fontSize: 13.5, color: R.ok, fontWeight: '600' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10, backgroundColor: '#fff', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  file: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: 14, backgroundColor: R.ink },
  fileIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#1A9E55', alignItems: 'center', justifyContent: 'center' },
  fileTitle: { fontSize: 14, fontWeight: '700', color: '#fff' },
  fileSub: { fontSize: 11.5, color: 'rgba(255,255,255,0.65)', marginTop: 1 },
});
