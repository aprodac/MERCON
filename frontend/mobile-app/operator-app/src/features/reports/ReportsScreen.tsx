/**
 * Route: /reports — the report library. Yesterday at a glance on top (trips, late, on-time
 * bar), then each report as a document: its XLSX mark, what it answers, its sheets, and a live
 * cue (late yesterday, on time this week, need a reason). View and download only (#9849, #9857).
 */
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight } from 'lucide-react-native';
import { costsApi } from '../costs/costsApi';
import { profitApi } from './profitApi';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { reportsApi } from './reportsApi';
import { periodRange, rangeText } from './reportModel';

const short = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
import { Face, MONO, OnTimeBar, R, XlsxMark } from './reportUi';

interface Doc {
  face?: { kind: 'driver' | 'customer'; name: string; image?: string | null } | null;
  title: string;
  text: string;
  sheets: string[];
  cue?: { text: string; color: string; bg: string } | null;
  go: () => void;
}

export default function ReportsScreen() {
  const router = useRouter();
  const y = periodRange('yesterday');
  const w = periodRange('week');
  const qy = useQuery({ queryKey: ['reports', 'transit', y], queryFn: () => reportsApi.transitDelays({ startDate: y.start, endDate: y.end }), staleTime: 5 * 60_000 });
  const qw = useQuery({ queryKey: ['reports', 'transit', w], queryFn: () => reportsApi.transitDelays({ startDate: w.start, endDate: w.end }), staleTime: 5 * 60_000 });

  const ys = qy.data?.summary;
  const road = qy.data?.rows.filter((r) => r.status === 'no_times' && r.departed_at).length ?? 0;
  const pct = qw.data?.summary.pct_late;
  const needReason = qw.data?.rows.filter((r) => r.status === 'late' && !r.reason).length ?? 0;
  const worstDriver = qw.data?.groups.driver.find((g) => g.late > 0);

  const delays: Doc[] = [
    {
      title: 'Daily delay report',
      text: 'Which truck was late, by how much, and for which customer. Like the JDL report.',
      sheets: ['Trips', 'By driver', 'By truck', 'By route'],
      cue: ys == null ? null : ys.late ? { text: `${ys.late} late yesterday`, color: R.late, bg: R.lateSoft } : { text: 'None late yesterday', color: R.ok, bg: R.okSoft },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'yesterday' } }),
    },
    {
      face: worstDriver ? { kind: 'driver', name: worstDriver.label, image: worstDriver.image } : null,
      title: 'Drivers who are often late',
      text: worstDriver ? `This week: ${worstDriver.label}, ${worstDriver.late} late of ${worstDriver.legs}.` : 'This month per driver, the most late first.',
      sheets: ['By driver'],
      cue: pct == null ? null : { text: `${Math.round(100 - pct)}% on time · 7 days`, color: pct <= 10 ? R.ok : pct <= 30 ? R.warn : R.late, bg: pct <= 10 ? R.okSoft : pct <= 30 ? R.warnSoft : R.lateSoft },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'month', view: 'driver' } }),
    },
    {
      title: 'Late trips, no reason yet',
      text: 'Last 7 days, only the late trips — add why on the trip.',
      sheets: ['Trips'],
      cue: needReason ? { text: `${needReason} need a reason`, color: R.warn, bg: R.warnSoft } : null,
      go: () => router.push({ pathname: '/report-delays', params: { period: 'week', late: '1' } }),
    },
  ];
  const pm = periodRange('month');
  const pq = useQuery({ queryKey: ['profit', 'customers', pm.start, pm.end], queryFn: () => profitApi.customers({ startDate: pm.start, endDate: pm.end }), staleTime: 5 * 60_000, retry: false });
  const pmc = pq.data?.summary;
  const topCustomer = pq.data?.customers[0];
  const profit: Doc[] = [
    {
      title: 'Profit by customer', text: topCustomer ? `This month: ${topCustomer.name} brings the most, SAR ${Math.round(topCustomer.margin).toLocaleString()}.` : 'What each customer earns us after driver pay, fuel and costs.',
      sheets: ['By customer'], face: topCustomer ? { kind: 'customer', name: topCustomer.name, image: topCustomer.logo } : null,
      cue: pmc ? { text: `${pmc.margin_pct ?? 0}% margin this month`, color: (pmc.margin_pct ?? 0) >= 15 ? R.ok : R.warn, bg: (pmc.margin_pct ?? 0) >= 15 ? R.okSoft : R.warnSoft } : null,
      go: () => router.push({ pathname: '/profit', params: { kind: 'customers' } }),
    },
    { title: 'Profit by truck', text: 'Which truck earns and which loses, after fuel, maintenance and fixed costs.', sheets: ['By truck'], go: () => router.push({ pathname: '/profit', params: { kind: 'trucks' } }) },
    { title: 'Route profit and on-time', text: 'Routes that earn and run on time — and the ones to re-price or re-plan.', sheets: ['By route'], go: () => router.push({ pathname: '/profit', params: { kind: 'routes' } }) },
  ];
  const sheets: Doc[] = [
    { title: 'Daily trip sheet', text: "One customer's trips for one day, in their own Excel layout.", sheets: ['Trips'], go: () => router.push({ pathname: '/report-sheets', params: { period: 'day' } }) },
    { title: 'Monthly trip sheet', text: 'The month you send the customer, the same layout.', sheets: ['Trips'], go: () => router.push({ pathname: '/report-sheets', params: { period: 'last_month' } }) },
    { title: 'Statement of account', text: 'Invoices, payments and the running balance.', sheets: ['Statement'], go: () => router.push({ pathname: '/report-sheets', params: { period: 'month', kind: 'statement' } }) },
  ];

  // Data the profit reports need that is missing — each opens the place to fix it.
  const m = periodRange('month');
  const unpriced = useQuery({ queryKey: ['unpriced', m.start, m.end], queryFn: () => costsApi.unpriced({ startDate: m.start, endDate: m.end }), staleTime: 5 * 60_000 });
  const fuel = useQuery({ queryKey: ['fuel', 'overview', m.start, m.end], queryFn: () => costsApi.overview({ startDate: m.start, endDate: m.end }), staleTime: 5 * 60_000 });
  const fixes: Fix[] = [
    ...(unpriced.data?.total ? [{ text: `${unpriced.data.total} finished trip${unpriced.data.total === 1 ? '' : 's'} with no price`, sub: 'They count as zero revenue in profit', go: () => router.push('/unpriced-trips') }] : []),
    ...(fuel.data && fuel.data.price.price == null ? [{ text: 'No company diesel price set', sub: 'Set it in the fuel log', go: () => router.push('/fuel') }] : []),
    ...(fuel.data && fuel.data.totals.fills === 0 ? [{ text: 'No fuel entered this month', sub: 'Copy the Petro app fills in', go: () => router.push('/fuel-add') }] : []),
    ...(fuel.data?.totals.missing_odometer ? [{ text: `${fuel.data.totals.missing_odometer} fuel fill${fuel.data.totals.missing_odometer === 1 ? '' : 's'} with no odometer`, sub: 'Km per litre needs them', go: () => router.push('/fuel') }] : []),
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Reports" />
      <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={qy.isRefetching} onRefresh={() => { qy.refetch(); qw.refetch(); }} />}>
        <TouchableOpacity activeOpacity={0.9} onPress={() => { tap(); delays[0].go(); }} style={s.glance} accessibilityRole="button" accessibilityLabel="Open yesterday's delay report">
          <View style={s.glanceHead}>
            <Text style={s.glanceKicker}>YESTERDAY · {rangeText(y.start, y.end).toUpperCase()}</Text>
            <View style={s.okPill}>
              <Text style={[s.okText, { color: ys?.pct_on_time == null ? R.faint : ys.pct_on_time >= 90 ? R.ok : ys.pct_on_time >= 70 ? R.warn : R.late }]}>{ys?.pct_on_time == null ? '—' : `${Math.round(ys.pct_on_time)}% on time`}</Text>
              <ChevronRight size={16} color={R.faint} />
            </View>
          </View>
          <View style={s.glanceRow}>
            <Big label="Trips" value={ys ? String(ys.legs) : '—'} />
            <Big label="Late" value={ys ? String(ys.late) : '—'} color={ys?.late ? R.late : R.ok} />
            <Big label="Avg late" value={ys ? short(ys.avg_late_min) : '—'} />
            <Big label="Worst" value={ys?.worst ? short(ys.worst.delay_min) : '—'} color={ys?.worst ? R.late : undefined} last />
          </View>
          {ys ? <OnTimeBar onTime={ys.on_time} late={ys.late} road={road} none={ys.legs - ys.measured - road} /> : <View style={s.barGhost} />}
        </TouchableOpacity>

        {fixes.length ? <FixShelf items={fixes} /> : null}
        <Shelf title="Profit" docs={profit} />
        <Shelf title="Delay reports" docs={delays} />
        <Shelf title="Customer sheets" docs={sheets} />
        <Text style={s.foot}>Every report downloads as an .xlsx you can send on WhatsApp. Customer layouts are uploaded on the web, under Customer › Excel exports.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Big({ label, value, color, last }: { label: string; value: string; color?: string; last?: boolean }) {
  return (
    <View style={[s.big, last && { borderRightWidth: 0 }]}>
      <Text style={s.bigLabel}>{label}</Text>
      <Text style={[s.bigValue, color ? { color } : null]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

interface Fix { text: string; sub: string; go: () => void }

function FixShelf({ items }: { items: Fix[] }) {
  return (
    <View>
      <View style={s.shelfHead}><Text style={[s.shelfTitle, { color: R.warn }]}>To fix</Text><View style={[s.shelfRule, { backgroundColor: '#E9CF9E' }]} /></View>
      <View style={[s.shelf, { borderColor: '#E9CF9E' }]}>
        {items.map((f, i) => (
          <TouchableOpacity key={f.text} activeOpacity={0.85} onPress={() => { tap(); f.go(); }} style={[s.fix, i === items.length - 1 && { borderBottomWidth: 0 }]} accessibilityRole="button" accessibilityLabel={f.text}>
            <View style={s.fixMark}><AlertTriangle size={16} color={R.warn} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.fixText}>{f.text}</Text>
              <Text style={s.docText}>{f.sub}</Text>
            </View>
            <ChevronRight size={18} color={R.faint} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function Shelf({ title, docs }: { title: string; docs: Doc[] }) {
  return (
    <View style={{ gap: 0 }}>
      <View style={s.shelfHead}><Text style={s.shelfTitle}>{title}</Text><View style={s.shelfRule} /></View>
      <View style={s.shelf}>
        {docs.map((d, i) => (
          <TouchableOpacity key={d.title} activeOpacity={0.85} onPress={() => { tap(); d.go(); }} style={[s.doc, i === docs.length - 1 && { borderBottomWidth: 0 }]} accessibilityRole="button" accessibilityLabel={d.title}>
            <XlsxMark size={34} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.docTitle}>{d.title}</Text>
              {d.face ? (
                <View style={s.faceRow}><Face kind={d.face.kind} name={d.face.name} image={d.face.image} size={20} /><Text style={s.docText} numberOfLines={2}>{d.text}</Text></View>
              ) : <Text style={s.docText} numberOfLines={2}>{d.text}</Text>}
              <View style={s.docMeta}>
                {d.sheets.map((t) => <View key={t} style={s.sheetTag}><Text style={s.sheetTagText}>{t}</Text></View>)}
                {d.cue ? <View style={[s.cue, { backgroundColor: d.cue.bg }]}><View style={[s.cueDot, { backgroundColor: d.cue.color }]} /><Text style={[s.cueText, { color: d.cue.color }]}>{d.cue.text}</Text></View> : null}
              </View>
            </View>
            <ChevronRight size={18} color={R.faint} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 40, gap: 18 },
  glance: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, borderTopWidth: 4, borderTopColor: R.coral, padding: 14, gap: 12 },
  glanceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  okPill: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  okText: { fontSize: 13, fontWeight: '900', ...MONO },
  glanceKicker: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.1, color: R.sub },
  glanceRow: { flexDirection: 'row' },
  big: { flex: 1, paddingRight: 8, marginRight: 8, borderRightWidth: 1, borderRightColor: R.grid },
  bigLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 0.9, textTransform: 'uppercase' },
  bigValue: { fontSize: 16, fontWeight: '900', color: R.ink, ...MONO },
  barGhost: { height: 12, borderRadius: 3, backgroundColor: R.none },
  shelfHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  shelfTitle: { fontSize: 11, fontWeight: '900', color: R.ink, letterSpacing: 1.1, textTransform: 'uppercase' },
  shelfRule: { flex: 1, height: 1, backgroundColor: R.gridStrong },
  shelf: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: R.grid },
  docTitle: { fontSize: 15.5, fontWeight: '900', color: R.ink },
  faceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  docText: { fontSize: 12.5, color: R.sub, fontWeight: '600', lineHeight: 17 },
  docMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 2 },
  sheetTag: { paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: R.grid, backgroundColor: R.head, borderRadius: 3 },
  sheetTagText: { fontSize: 10.5, fontWeight: '700', color: R.sub },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 3 },
  cueDot: { width: 6, height: 6, borderRadius: 3 },
  cueText: { fontSize: 11.5, fontWeight: '800' },
  fix: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: R.grid },
  fixMark: { width: 34, height: 34, borderRadius: 6, backgroundColor: R.warnSoft, alignItems: 'center', justifyContent: 'center' },
  fixText: { fontSize: 14.5, fontWeight: '900', color: R.ink },
  foot: { fontSize: 12, color: R.sub, lineHeight: 17 },
});
