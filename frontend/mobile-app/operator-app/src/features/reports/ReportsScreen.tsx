/**
 * Route: /reports — every report, in the app's own look (owner, 18 Nov: "a full redesign is
 * pending, even the reports hub" — like Costs and Create trip, not a spreadsheet). On top,
 * yesterday at a glance with the two files sent every morning — the trip sheet for all customers
 * and the delay report — each opening its preview, then Download, and the last 7 days' on time. Then
 * the reports grouped by the question they answer (Reports plan §1, 22 Nov): Send to a
 * customer · Find problems · Money (the fuel / price warnings live in Money). View and download only.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Building2, Fuel, Tag, ChevronRight, Clock3, FileSpreadsheet, Layers, Timer, TrendingUp, Truck, Users, Route as RouteIcon, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { costsApi } from '../costs/costsApi';
import { Section, TONES, type Tone } from '../costs/formUi';
import { niceName, tap } from '../trips/create/components/ui';
import { profitApi } from './profitApi';
import { reportsApi } from './reportsApi';
import { shareReportGet } from './reportFiles';
import { addDays, periodRange, rangeText, TZ } from './reportModel';
import type { TransitRow } from '@mercon/shared-types';
import { ReportPreview } from './ReportPreview';
import { useSheetChoices } from './tripSheets';

const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
const short = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);

type CueTone = 'good' | 'warn' | 'bad';
interface Item { icon: LucideIcon; tone: Tone; title: string; sub: string; cue?: { text: string; tone: CueTone } | null; go: () => void }
type Quick = 'sheet' | 'delays' | null;

export default function ReportsScreen() {
  const router = useRouter();
  const y = periodRange('yesterday');
  const w = periodRange('week');
  const m = periodRange('month');
  const [quick, setQuick] = useState<Quick>(null);

  const qy = useQuery({ queryKey: ['reports', 'transit', y], queryFn: () => reportsApi.transitDelays({ startDate: y.start, endDate: y.end }), staleTime: 5 * 60_000 });
  const qw = useQuery({ queryKey: ['reports', 'transit', w], queryFn: () => reportsApi.transitDelays({ startDate: w.start, endDate: w.end }), staleTime: 5 * 60_000 });
  const pq = useQuery({ queryKey: ['profit', 'customers', m.start, m.end], queryFn: () => profitApi.customers({ startDate: m.start, endDate: m.end }), staleTime: 5 * 60_000, retry: false });
  const unpriced = useQuery({ queryKey: ['unpriced', m.start, m.end], queryFn: () => costsApi.unpriced({ startDate: m.start, endDate: m.end }), staleTime: 5 * 60_000 });
  const fuel = useQuery({ queryKey: ['fuel', 'overview', m.start, m.end], queryFn: () => costsApi.overview({ startDate: m.start, endDate: m.end }), staleTime: 5 * 60_000 });

  // Yesterday's trip sheet for every customer — the Mercon sheet with the columns picked.
  const sheet = useSheetChoices({ customerId: '', kind: 'trips', start: y.start, end: y.end });
  const sheetChoice = sheet.choices[0];

  const ys = qy.data?.summary;
  const road = qy.data?.rows.filter((r) => r.status === 'no_times' && r.departed_at).length ?? 0;
  const pct = qw.data?.summary.pct_late;
  const needReason = qw.data?.rows.filter((r) => r.status === 'late' && !r.reason).length ?? 0;
  const worstDriver = qw.data?.groups.driver.find((g) => g.late > 0);
  const pmc = pq.data?.summary;
  const topLate = qw.data?.groups.customer.filter((g) => g.late > 0).sort((a, b) => b.late - a.late)[0];
  const topCustomer = pq.data?.customers[0];

  const sheets: Item[] = [
    { icon: Building2, tone: 'coral', title: 'Customer report', sub: topLate ? `Most late this week: ${niceName(topLate.label)}` : 'One customer: on time, late trips, their Excel',
      cue: topLate ? { text: `${topLate.late} late`, tone: 'bad' } : null,
      go: () => router.push({ pathname: '/report-customer', params: topLate ? { customer_id: topLate.key, period: 'week' } : { period: 'month' } }) },
    { icon: FileSpreadsheet, tone: 'green', title: 'Daily trip sheet', sub: 'One day — all customers, or just one', go: () => router.push({ pathname: '/report-sheets', params: { period: 'yesterday' } }) },
    { icon: FileSpreadsheet, tone: 'green', title: 'Monthly trip sheet', sub: 'The whole month, same layout', go: () => router.push({ pathname: '/report-sheets', params: { period: 'last_month' } }) },
    { icon: Layers, tone: 'violet', title: 'Statement of account', sub: "A customer's invoices, payments and balance", go: () => router.push({ pathname: '/report-sheets', params: { period: 'month', kind: 'statement' } }) },
  ];
  const delays: Item[] = [
    { icon: Timer, tone: 'coral', title: 'Daily delay report', sub: 'Which truck was late, by how much, for whom',
      cue: ys == null ? null : ys.late ? { text: `${ys.late} late`, tone: 'bad' } : { text: 'None late', tone: 'good' },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'yesterday' } }) },
    { icon: Users, tone: 'amber', title: 'Drivers often late', sub: worstDriver ? `This week: ${worstDriver.label} · ${worstDriver.late}/${worstDriver.legs}` : 'This month per driver, most late first',
      cue: pct == null ? null : { text: `${Math.round(100 - pct)}% on time`, tone: pct <= 10 ? 'good' : pct <= 30 ? 'warn' : 'bad' },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'month', view: 'driver' } }) },
    { icon: Clock3, tone: 'gray', title: 'Late, no reason yet', sub: 'Last 7 days — add why on the trip',
      cue: needReason ? { text: `${needReason} to explain`, tone: 'warn' } : null,
      go: () => router.push({ pathname: '/report-delays', params: { period: 'week', late: '1' } }) },
    { icon: Tag, tone: 'gray', title: 'Trips with no price', sub: 'Finished this month — they count as zero revenue',
      cue: unpriced.data ? (unpriced.data.total ? { text: `${unpriced.data.total} to fix`, tone: 'warn' } : { text: 'All priced', tone: 'good' }) : null,
      go: () => router.push('/unpriced-trips') },
  ];
  const profit: Item[] = [
    { icon: TrendingUp, tone: 'blue', title: 'Profit by customer', sub: topCustomer ? `Top this month: ${topCustomer.name}` : 'What each customer earns after costs',
      cue: !pmc ? null : pmc.revenue > 0 && pmc.cost <= 0 ? { text: 'No costs yet', tone: 'warn' } : { text: `${pmc.margin_pct ?? 0}% margin`, tone: (pmc.margin_pct ?? 0) >= 15 ? 'good' : 'warn' },
      go: () => router.push({ pathname: '/profit', params: { kind: 'customers' } }) },
    { icon: Truck, tone: 'blue', title: 'Profit by truck', sub: 'Which truck earns, which loses', go: () => router.push({ pathname: '/profit', params: { kind: 'trucks' } }) },
    { icon: RouteIcon, tone: 'blue', title: 'Route profit and on-time', sub: 'Lanes to re-price or re-plan', go: () => router.push({ pathname: '/profit', params: { kind: 'routes' } }) },
  ];

  const fuelItems: Item[] = [
    ...(fuel.data && fuel.data.price.price == null ? [{ icon: Fuel, tone: 'amber' as Tone, title: 'Company diesel price', sub: 'Not set — fills and trips with no receipt need it', cue: { text: 'Set it', tone: 'warn' as CueTone }, go: () => router.push('/fuel') }] : []),
    ...(fuel.data && fuel.data.totals.fills === 0 ? [{ icon: Fuel, tone: 'amber' as Tone, title: 'Fuel this month', sub: 'No fills entered — truck profit leaves fuel out', cue: { text: 'Add fill', tone: 'warn' as CueTone }, go: () => router.push('/fuel-add') }] : []),
    ...(fuel.data?.totals.missing_odometer ? [{ icon: Fuel, tone: 'amber' as Tone, title: 'Fills with no odometer', sub: 'Km per litre can\u2019t be worked out', cue: { text: String(fuel.data.totals.missing_odometer), tone: 'warn' as CueTone }, go: () => router.push('/fuel') }] : []),
  ];

  const parts = ys ? [
    { n: ys.on_time, c: '#4CC38A' },
    { n: ys.late, c: '#F2765F' },
    { n: road, c: '#7EA2FF' },
    { n: Math.max(0, ys.legs - ys.measured - road), c: 'rgba(255,255,255,0.22)' },
  ].filter((p) => p.n > 0) : [];
  const total = parts.reduce((a, p) => a + p.n, 0) || 1;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <AppTopBar title="Reports" />
      <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={qy.isRefetching} onRefresh={() => { qy.refetch(); qw.refetch(); pq.refetch(); }} />}>
        <View style={s.hero}>
          <TouchableOpacity activeOpacity={0.85} onPress={() => { tap(); router.push({ pathname: '/report-delays', params: { period: 'yesterday' } }); }} accessibilityRole="button" accessibilityLabel="Open yesterday's delay report">
            <View style={s.heroHead}>
              <Text style={s.heroKicker}>{`Yesterday · ${rangeText(y.start, y.end)}`}</Text>
              <ChevronRight size={16} color="rgba(255,255,255,0.55)" />
            </View>
            <View style={s.heroMain}>
              <Text style={[s.heroBig, MONO]}>{ys ? ys.legs : '—'}</Text>
              <Text style={s.heroBigLabel}>{`trip${ys?.legs === 1 ? '' : 's'}`}</Text>
              <Text style={[s.heroPct, MONO, { color: ys?.pct_on_time == null ? 'rgba(255,255,255,0.5)' : ys.pct_on_time >= 90 ? '#4CC38A' : ys.pct_on_time >= 70 ? '#F5B85A' : '#F2765F' }]}>
                {ys?.pct_on_time == null ? '' : `${Math.round(ys.pct_on_time)}% on time`}
              </Text>
            </View>
            <View style={s.bar}>{parts.map((p, i) => <View key={i} style={{ flex: p.n / total, backgroundColor: p.c }} />)}</View>
            <View style={s.heroStats}>
              <Stat label="Late" value={ys ? String(ys.late) : '—'} />
              <Stat label="Avg late" value={ys ? short(ys.avg_late_min) : '—'} />
              <Stat label="Worst" value={ys?.worst ? short(ys.worst.delay_min) : '—'} />
            </View>
          </TouchableOpacity>
          <View style={s.quickRow}>
            <QuickButton icon={FileSpreadsheet} title="Trip sheet" sub="All customers" disabled={!sheetChoice} onPress={() => setQuick('sheet')} />
            <QuickButton icon={BarChart3} title="Delay report" sub="Yesterday" onPress={() => setQuick('delays')} />
          </View>
        </View>

        <Trend rows={qw.data?.rows} week={w} onOpen={() => router.push({ pathname: '/report-delays', params: { period: 'week' } })} />

        <Group icon={FileSpreadsheet} tone="green" title="Send to a customer" items={sheets} />
        <Group icon={Timer} tone="coral" title="Find problems" items={delays} />
        <Group icon={TrendingUp} tone="blue" title="Money" items={[...profit, ...fuelItems]} />
        <Text style={s.foot}>Every report opens a preview first, then downloads as Excel you can send on WhatsApp.</Text>
      </ScrollView>

      {sheetChoice ? (
        <ReportPreview visible={quick === 'sheet'} title="Trip sheet · All customers" sub={rangeText(y.start, y.end)}
          queryKey={['sheet', sheetChoice.cache, '', 'trips', y.start, y.end]} load={sheetChoice.preview} onDownload={sheetChoice.download} onClose={() => setQuick(null)} />
      ) : null}
      <ReportPreview visible={quick === 'delays'} title="Delay report" sub={rangeText(y.start, y.end)}
        queryKey={['export', '/reports/delays/transit/export', { startDate: y.start, endDate: y.end }]}
        load={() => reportsApi.exportPreview('/reports/delays/transit/export', { startDate: y.start, endDate: y.end })}
        onDownload={() => shareReportGet('/reports/delays/transit/export', { startDate: y.start, endDate: y.end }, `delay-report-${y.start}`)}
        onClose={() => setQuick(null)} />
    </SafeAreaView>
  );
}

/** The last 7 days' on time, one bar per day (green = on time, red = late). Tap → the week's delay report. */
function Trend({ rows, week, onOpen }: { rows?: TransitRow[]; week: { start: string; end: string }; onOpen: () => void }) {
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, MONO]}>{value}</Text>
    </View>
  );
}

function QuickButton({ icon: Icon, title, sub, onPress, disabled }: { icon: LucideIcon; title: string; sub: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity style={[s.quick, disabled && { opacity: 0.5 }]} disabled={disabled} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${title}, ${sub}: preview and download`}>
      <View style={s.quickIcon}><Icon size={17} color="#fff" /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.quickTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.quickSub} numberOfLines={1}>{sub}</Text>
      </View>
    </TouchableOpacity>
  );
}

const CUE: Record<CueTone, { bg: string; fg: string }> = {
  good: { bg: '#EAF3DE', fg: '#27500A' },
  warn: { bg: '#FAEEDA', fg: '#854F0B' },
  bad: { bg: '#FCEBEB', fg: '#A32D2D' },
};

function Group({ icon, tone, title, items }: { icon: LucideIcon; tone: Tone; title: string; items: Item[] }) {
  return (
    <Section icon={icon} tone={tone} title={title}>
      <View>
        {items.map((it, i) => {
          const t = TONES[it.tone];
          return (
            <TouchableOpacity key={it.title} onPress={() => { tap(); it.go(); }} style={[s.item, i > 0 && s.itemLine]} accessibilityRole="button" accessibilityLabel={it.title}>
              <View style={[s.itemIcon, { backgroundColor: t.bg }]}><it.icon size={17} color={t.fg} strokeWidth={2.2} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.itemTitle} numberOfLines={1}>{it.title}</Text>
                <Text style={s.itemSub} numberOfLines={2}>{it.sub}</Text>
              </View>
              {it.cue ? <View style={[s.cue, { backgroundColor: CUE[it.cue.tone].bg }]}><Text style={[s.cueText, { color: CUE[it.cue.tone].fg }]} numberOfLines={1}>{it.cue.text}</Text></View> : null}
              <ChevronRight size={17} color={Colors.gray400} />
            </TouchableOpacity>
          );
        })}
      </View>
    </Section>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.coolGray },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 120, gap: 10 },
  hero: { backgroundColor: Colors.charcoal, borderRadius: 24, padding: 16, gap: 14 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroKicker: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  heroMain: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 },
  heroBig: { fontSize: 38, fontWeight: '900', color: '#fff', letterSpacing: -0.5 },
  heroBigLabel: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  heroPct: { marginLeft: 'auto', fontSize: 15, fontWeight: '800' },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 10, gap: 2 },
  heroStats: { flexDirection: 'row', marginTop: 12 },
  statLabel: { fontSize: 11.5, color: 'rgba(255,255,255,0.55)', fontWeight: '600' },
  statValue: { fontSize: 16, fontWeight: '800', color: '#fff', marginTop: 2 },
  quickRow: { flexDirection: 'row', gap: 8 },
  quick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  quickIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  quickTitle: { fontSize: 14, fontWeight: '700', color: '#fff' },
  quickSub: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  itemIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  itemSub: { fontSize: 12.5, color: Colors.gray500, marginTop: 1 },
  cue: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, maxWidth: 120 },
  cueText: { fontSize: 12, fontWeight: '700' },
  trend: { backgroundColor: '#fff', borderRadius: 16, padding: 12, gap: 8 },
  trendHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trendTitle: { fontSize: 14, fontWeight: '800', color: Colors.charcoal },
  trendSub: { fontSize: 12, color: Colors.gray500 },
  trendRow: { flexDirection: 'row', gap: 6 },
  trendCol: { flex: 1, alignItems: 'center', gap: 4 },
  trendPct: { fontSize: 11.5, fontWeight: '800' },
  trendBar: { width: '100%', height: 34, borderRadius: 6, overflow: 'hidden', backgroundColor: Colors.gray100 },
  trendDay: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
  foot: { fontSize: 12, color: Colors.gray500, textAlign: 'center', marginTop: 4 },
});
