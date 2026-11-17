/**
 * Route: /report-delays?period=…&view=…&late=1 — the daily delay report on the phone: the
 * summary, the trips (or per driver / truck / route), and Download Excel for the full file.
 * Same numbers as the web page (one API, GET /reports/delays/transit).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Download, X } from 'lucide-react-native';
import type { TransitGroup, TransitGroupBy, TransitRow } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { Card, INK, MUTED, PAGE, tap } from '../trips/details/components/parts';
import { reportsApi } from './reportsApi';
import { shareReportGet } from './reportFiles';
import { PERIODS, dayText, mins, periodRange, rangeText, type PeriodId } from './reportModel';

type View_ = 'trips' | TransitGroupBy;
const VIEWS: [View_, string][] = [['trips', 'Trips'], ['driver', 'By driver'], ['vehicle', 'By truck'], ['route', 'By route']];

const RED = { fg: '#C2372B', bg: '#FDECEA' };
const AMBER = { fg: '#B26A00', bg: '#FFF4E0' };
const GREEN = { fg: '#13804B', bg: '#E7F6EE' };
const GREY = { fg: MUTED, bg: '#F1F1F3' };
const BLUE = { fg: '#1F4FD1', bg: '#EEF1FB' };
const delayTone = (m: number) => (m >= 30 ? RED : AMBER);

export default function DelayReportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ period?: string; view?: string; late?: string }>();
  const [period, setPeriod] = useState<PeriodId>((PERIODS.find(([k]) => k === p.period)?.[0] ?? 'yesterday') as PeriodId);
  const [view, setView] = useState<View_>((VIEWS.find(([k]) => k === p.view)?.[0] ?? 'trips') as View_);
  const [onlyLate, setOnlyLate] = useState(p.late === '1');
  const [driver, setDriver] = useState<{ id: string; label: string } | null>(null);
  const [truck, setTruck] = useState<{ id: string; label: string } | null>(null);
  const [route, setRoute] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const { start, end } = periodRange(period);
  const query = useMemo(() => ({
    startDate: start, endDate: end,
    ...(driver ? { driver_id: driver.id } : {}),
    ...(truck ? { vehicle_id: truck.id } : {}),
    ...(route ? { route } : {}),
    ...(onlyLate ? { only_late: 'true' } : {}),
  }), [start, end, driver, truck, route, onlyLate]);

  const q = useQuery({ queryKey: ['reports', 'transit', query], queryFn: () => reportsApi.transitDelays(query), placeholderData: (prev) => prev });
  const sum = q.data?.summary;

  const download = async () => {
    if (busy) return;
    tap();
    setBusy(true);
    try {
      await shareReportGet('/reports/delays/transit/export', query as Record<string, string>, `delay-report-${start}${start === end ? '' : `-${end}`}`);
    } catch (e: any) {
      setToast({ text: e?.message || 'Couldn’t make the Excel file', error: true });
    } finally {
      setBusy(false);
    }
  };

  const drill = (g: TransitGroup) => {
    tap();
    if (/^(name|plate):/.test(g.key)) return;
    if (view === 'driver') setDriver({ id: g.key, label: g.label });
    else if (view === 'vehicle') setTruck({ id: g.key, label: g.label });
    else if (view === 'route') setRoute(g.label);
    setView('trips');
  };

  const filters = [
    driver && { label: driver.label, clear: () => setDriver(null) },
    truck && { label: truck.label, clear: () => setTruck(null) },
    route && { label: route, clear: () => setRoute(null) },
  ].filter(Boolean) as { label: string; clear: () => void }[];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Daily delay report" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 110 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {PERIODS.map(([k, label]) => <Pill key={k} label={label} on={period === k} onPress={() => setPeriod(k)} />)}
        </ScrollView>
        <Text style={s.range}>{rangeText(start, end)}</Text>

        {filters.length || onlyLate ? (
          <View style={s.wrap}>
            {filters.map((f) => (
              <TouchableOpacity key={f.label} onPress={() => { tap(); f.clear(); }} style={s.filter} accessibilityRole="button" accessibilityLabel={`Remove ${f.label}`}>
                <Text style={s.filterText} numberOfLines={1}>{f.label}</Text><X size={13} color="#1F4FD1" />
              </TouchableOpacity>
            ))}
            {onlyLate ? <TouchableOpacity onPress={() => { tap(); setOnlyLate(false); }} style={s.filter}><Text style={s.filterText}>Only late</Text><X size={13} color="#1F4FD1" /></TouchableOpacity> : null}
          </View>
        ) : null}

        <View style={s.tiles}>
          <Tile label="Trips" value={sum ? String(sum.legs) : '—'} />
          <Tile label="Late" value={sum ? `${sum.late}${sum.pct_late != null ? ` · ${Math.round(sum.pct_late)}%` : ''}` : '—'} tone={sum?.late ? RED.fg : undefined} />
          <Tile label="Avg delay" value={sum ? mins(sum.avg_late_min) : '—'} sub="when late" />
          <Tile label="Worst" value={sum?.worst ? mins(sum.worst.delay_min) : '—'} sub={sum?.worst ? `${sum.worst.trip_ref ?? ''} · ${dayText(sum.worst.date)}` : undefined} />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {VIEWS.map(([k, label]) => <Pill key={k} label={label} on={view === k} onPress={() => setView(k)} soft />)}
          {!onlyLate ? <Pill label="Only late" on={false} onPress={() => setOnlyLate(true)} soft /> : null}
        </ScrollView>

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={74} radius={14} /><SkeletonBlock height={74} radius={14} /><SkeletonBlock height={74} radius={14} /></View>
        ) : q.isError ? (
          <View style={{ alignItems: 'center' }}>
            <EmptyState title="Couldn’t load the report" subtitle="Check the connection and try again." />
            <TouchableOpacity style={s.retry} onPress={() => { tap(); q.refetch(); }}><Text style={s.retryText}>Try again</Text></TouchableOpacity>
          </View>
        ) : view === 'trips' ? (
          q.data?.rows.length ? q.data.rows.map((r) => <TripRow key={`${r.trip_id}-${r.leg}`} r={r} onPress={() => { tap(); router.push({ pathname: '/trip-details', params: { id: r.trip_id } }); }} />)
            : <EmptyState title="No trips in this period" subtitle="Pick another period or remove a filter." />
        ) : (
          q.data?.groups[view].length ? q.data.groups[view].map((g) => <GroupRow key={g.key} g={g} onPress={() => drill(g)} />)
            : <EmptyState title="Nothing to group" subtitle="No trips in this period." />
        )}
        <Text style={s.note}>Transit time runs from leaving the loading to reaching the last stop. Late means more than {sum?.grace_min ?? 15} min over the TT set on the trip.</Text>
      </ScrollView>

      <View style={[s.bar, { paddingBottom: 12 + insets.bottom }]}>
        <TouchableOpacity style={[s.download, (busy || !q.data?.rows.length) && { opacity: 0.5 }]} disabled={busy || !q.data?.rows.length} onPress={download} accessibilityRole="button" accessibilityLabel="Download Excel">
          {busy ? <ActivityIndicator color={Colors.white} /> : <Download size={17} color={Colors.white} strokeWidth={2.5} />}
          <Text style={s.downloadText}>{busy ? 'Making the file…' : 'Download Excel'}</Text>
        </TouchableOpacity>
        <Text style={s.barHint}>Opens the share sheet: WhatsApp, Files, email</Text>
      </View>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function TripRow({ r, onPress }: { r: TransitRow; onPress: () => void }) {
  const driving = r.status === 'no_times' && !!r.departed_at;
  const tone = r.status === 'late' ? delayTone(r.delay_min!) : r.status === 'on_time' ? GREEN : driving ? BLUE : GREY;
  const badge = r.status === 'late' ? `+${mins(r.delay_min)}` : r.status === 'on_time' ? 'On time' : r.status === 'no_plan' ? 'No TT' : driving ? 'On the road' : 'No times';
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} accessibilityRole="button">
      <Card style={[s.card, r.status === 'late' && { borderLeftWidth: 4, borderLeftColor: tone.fg }]}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={s.cardTitle} numberOfLines={1}>{`${dayText(r.date)} · ${r.route}`}</Text>
          <Text style={s.cardSub} numberOfLines={1}>{`${r.vehicle} · ${r.driver} · ${r.customer}`}</Text>
          <Text style={s.cardMeta} numberOfLines={1}>{`Plan ${mins(r.plan_min)} · actual ${mins(r.actual_min)}${r.trip_ref ? ` · ${r.trip_ref}` : ''}`}</Text>
        </View>
        <View style={[s.badge, { backgroundColor: tone.bg }]}><Text style={[s.badgeText, { color: tone.fg }]}>{badge}</Text></View>
      </Card>
    </TouchableOpacity>
  );
}

function GroupRow({ g, onPress }: { g: TransitGroup; onPress: () => void }) {
  const tone = g.pct_late == null ? GREY : g.pct_late <= 10 ? GREEN : g.pct_late <= 30 ? AMBER : RED;
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} accessibilityRole="button">
      <Card style={s.card}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={s.cardTitle} numberOfLines={1}>{g.label}</Text>
          <Text style={s.cardSub}>{`${g.late} late of ${g.legs} trip${g.legs === 1 ? '' : 's'}`}</Text>
          <Text style={s.cardMeta}>{`Avg when late ${mins(g.avg_late_min)} · worst ${mins(g.worst_min)}`}</Text>
        </View>
        <View style={[s.badge, { backgroundColor: tone.bg }]}><Text style={[s.badgeText, { color: tone.fg }]}>{g.pct_late == null ? 'No times' : `${Math.round(g.pct_late)}% late`}</Text></View>
      </Card>
    </TouchableOpacity>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <View style={s.tile}>
      <Text style={s.tileLabel}>{label}</Text>
      <Text style={[s.tileValue, tone ? { color: tone } : null]} numberOfLines={1}>{value}</Text>
      {sub ? <Text style={s.tileSub} numberOfLines={1}>{sub}</Text> : null}
    </View>
  );
}

function Pill({ label, on, onPress, soft }: { label: string; on: boolean; onPress: () => void; soft?: boolean }) {
  return (
    <TouchableOpacity onPress={() => { tap(); onPress(); }} style={[s.chip, on && (soft ? s.chipSoftOn : s.chipOn)]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && (soft ? s.chipSoftTextOn : s.chipTextOn)]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: PAGE },
  body: { paddingHorizontal: 16, gap: 12 },
  chips: { flexDirection: 'row', gap: 8 },
  range: { fontSize: 12.5, fontWeight: '700', color: MUTED, marginTop: -4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#EEF1FB', borderWidth: 1, borderColor: '#C9D4F5', maxWidth: 240 },
  filterText: { fontSize: 12.5, fontWeight: '800', color: '#1F4FD1' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexBasis: '48%', flexGrow: 1, backgroundColor: Colors.white, borderRadius: 14, padding: 10, borderWidth: 1, borderColor: '#ECECEF' },
  tileLabel: { fontSize: 10.5, fontWeight: '800', color: MUTED, textTransform: 'uppercase', letterSpacing: 0.4 },
  tileValue: { fontSize: 19, fontWeight: '800', color: INK, marginTop: 2 },
  tileSub: { fontSize: 11, fontWeight: '600', color: MUTED },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#E4E4E8' },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipSoftOn: { backgroundColor: '#EEF1FB', borderColor: '#C9D4F5' },
  chipText: { fontSize: 13, fontWeight: '700', color: INK },
  chipTextOn: { color: Colors.white },
  chipSoftTextOn: { color: '#1F4FD1', fontWeight: '800' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: INK },
  cardSub: { fontSize: 12.5, fontWeight: '600', color: MUTED },
  cardMeta: { fontSize: 11.5, fontWeight: '600', color: '#8A8A94' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  retry: { backgroundColor: INK, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: Colors.white, fontWeight: '800' },
  note: { fontSize: 12, color: MUTED },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 10, backgroundColor: Colors.white, borderTopWidth: 1, borderTopColor: '#ECECEF', gap: 4 },
  download: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FA634E', borderRadius: 14, paddingVertical: 13 },
  downloadText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  barHint: { textAlign: 'center', fontSize: 11.5, color: MUTED },
});
