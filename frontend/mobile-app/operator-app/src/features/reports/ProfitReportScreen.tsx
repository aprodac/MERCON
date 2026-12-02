/**
 * Route: /profit?kind=customers|trucks|routes — the profit reports (owner, 17 Nov): which customer
 * earns us the most, which truck makes or loses money, and which routes earn and run on time.
 * Same report look as the delay report: letterhead, period dropdown, a summary with a margin ring
 * and where the money went, the sheet with logos / pictures and profit bars, workbook tabs to
 * switch report, Download Excel. Figures are the web's (Trip profitability, Truck P&L).
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Download } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { shareReportGet } from './reportFiles';
import { ReportPreview } from './ReportPreview';
import { reportsApi } from './reportsApi';
import { PERIODS, periodRange, rangeText, type PeriodId } from './reportModel';
import { DataBar, Dropdown, Face, FilterGrid, MONO, R, ReportHeader, Ring, Sheet, SheetTabs, T, Who, XlsxMark, type Col } from './reportUi';
import { profitApi, type CustomerProfit, type RouteProfit, type TruckProfit } from './profitApi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Kind = 'customers' | 'trucks' | 'routes';
const TITLES: Record<Kind, string> = { customers: 'Profit by customer', trucks: 'Profit by truck', routes: 'Route profit and on-time' };
const PERIOD_OPTS = PERIODS.filter(([k]) => k !== 'today' && k !== 'yesterday');

const k = (n: number | null | undefined) => (n == null ? '—' : Math.abs(n) >= 100_000 ? `${(n / 1000).toFixed(0)}k` : Math.abs(n) >= 10_000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toLocaleString());
const sar = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString());
const marginColor = (p: number | null | undefined) => (p == null ? R.faint : p < 0 ? R.late : p < 15 ? R.warn : R.ok);
const VERDICT: Record<RouteProfit['verdict'], { label: string; fg: string; bg: string }> = {
  star: { label: 'Earns · on time', fg: R.ok, bg: R.okSoft },
  late: { label: 'Earns · late', fg: R.warn, bg: R.warnSoft },
  thin: { label: 'On time · thin', fg: R.road, bg: R.roadSoft },
  fix: { label: 'Thin · late', fg: R.late, bg: R.lateSoft },
  unknown: { label: 'No data', fg: R.faint, bg: R.none },
};

export default function ProfitReportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ kind?: string; period?: string }>();
  const [kind, setKind] = useState<Kind>((['customers', 'trucks', 'routes'].includes(p.kind ?? '') ? p.kind : 'customers') as Kind);
  const [period, setPeriod] = useState<PeriodId>((PERIOD_OPTS.find(([x]) => x === p.period)?.[0] ?? 'month') as PeriodId);
  const [preview, setPreview] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const { start, end } = periodRange(period);
  const range = { startDate: start, endDate: end };

  const cust = useQuery({ queryKey: ['profit', 'customers', start, end], queryFn: () => profitApi.customers(range), enabled: kind === 'customers' });
  const trucks = useQuery({ queryKey: ['profit', 'trucks', start, end], queryFn: () => profitApi.trucks(range), enabled: kind === 'trucks' });
  const routes = useQuery({ queryKey: ['profit', 'routes', start, end], queryFn: () => profitApi.routes(range), enabled: kind === 'routes' });
  const q = kind === 'customers' ? cust : kind === 'trucks' ? trucks : routes;

  // Download opens the preview first; the file is made from there.
  const download = () => { tap(); setPreview(true); };
  const makeFile = () => shareReportGet(`/reports/profit/${kind}/export`, range, `profit-by-${kind}-${start}-${end}`);

  /* ── Sheets ── */
  const maxCust = Math.max(1, ...(cust.data?.customers ?? []).map((c) => Math.abs(c.margin)));
  const custCols: Col<CustomerProfit>[] = [
    { key: 'c', title: 'Customer', width: 140, render: (c) => <Who kind="customer" name={niceName(c.name)} image={c.logo} strong size={26} /> },
    { key: 'p', title: 'Profit', width: 104, render: (c) => <DataBar share={Math.abs(c.margin) / maxCust} color={c.margin < 0 ? R.late : R.ok}><T strong color={c.margin < 0 ? R.late : R.ink}>{sar(c.margin)}</T></DataBar> },
    { key: 'm', title: 'Margin', width: 66, align: 'right', fill: (c) => (c.margin_pct != null && c.margin_pct < 0 ? R.lateSoft : undefined), render: (c) => <T strong color={marginColor(c.cost > 0 ? c.margin_pct : null)}>{c.margin_pct == null || c.cost <= 0 ? '—' : `${c.margin_pct}%`}</T> },
    { key: 's', title: 'Share', width: 60, align: 'right', render: (c) => <T>{c.share_pct == null ? '—' : `${Math.round(c.share_pct)}%`}</T> },
    { key: 'r', title: 'Revenue', width: 84, align: 'right', render: (c) => <T>{sar(c.revenue)}</T> },
    { key: 'dp', title: 'Driver pay', width: 84, align: 'right', render: (c) => <T>{sar(c.driver_pay)}</T> },
    { key: 'h', title: 'Hired', width: 70, align: 'right', render: (c) => <T dim={!c.subcontract}>{sar(c.subcontract)}</T> },
    { key: 'e', title: 'Fuel & costs', width: 90, align: 'right', render: (c) => <T>{sar(c.expenses)}</T> },
    { key: 't', title: 'Trips', width: 54, align: 'right', render: (c) => <T>{c.trips}</T> },
    { key: 'l', title: 'Loss', width: 52, align: 'right', fill: (c) => (c.loss_trips ? R.lateSoft : undefined), render: (c) => <T dim={!c.loss_trips} color={c.loss_trips ? R.late : undefined}>{c.loss_trips}</T> },
    { key: 'u', title: 'No price', width: 66, align: 'right', fill: (c) => (c.unpriced_trips ? R.warnSoft : undefined), render: (c) => <T dim={!c.unpriced_trips} color={c.unpriced_trips ? R.warn : undefined}>{c.unpriced_trips}</T> },
  ];
  const maxTruck = Math.max(1, ...(trucks.data?.trucks ?? []).map((t) => Math.abs(t.net_profit)));
  const truckCols: Col<TruckProfit>[] = [
    { key: 't', title: 'Truck', width: 132, render: (t) => <Who kind="truck" name={t.plate} image={t.image} strong size={26} /> },
    { key: 'p', title: 'Net profit', width: 104, render: (t) => <DataBar share={Math.abs(t.net_profit) / maxTruck} color={t.net_profit < 0 ? R.late : R.ok}><T strong color={t.net_profit < 0 ? R.late : R.ink}>{sar(t.net_profit)}</T></DataBar> },
    { key: 'm', title: 'Margin', width: 66, align: 'right', fill: (t) => (t.margin_pct != null && t.margin_pct < 0 ? R.lateSoft : undefined), render: (t) => <T strong color={marginColor(t.total_costs > 0 ? t.margin_pct : null)}>{t.margin_pct == null || t.total_costs <= 0 ? '—' : `${t.margin_pct}%`}</T> },
    { key: 'r', title: 'Revenue', width: 84, align: 'right', render: (t) => <T>{sar(t.revenue)}</T> },
    { key: 'f', title: 'Fuel', width: 74, align: 'right', fill: (t) => (t.flags.no_fuel ? R.warnSoft : undefined), render: (t) => <T color={t.flags.no_fuel ? R.warn : undefined}>{t.flags.no_fuel ? 'None' : sar(t.fuel)}</T> },
    { key: 'mt', title: 'Maint.', width: 70, align: 'right', render: (t) => <T dim={!t.maintenance}>{sar(t.maintenance)}</T> },
    { key: 'dp', title: 'Driver pay', width: 82, align: 'right', render: (t) => <T>{sar(t.driver_pay)}</T> },
    { key: 'o', title: 'Fixed + salary', width: 100, align: 'right', fill: (t) => (t.flags.no_cost_profile ? R.warnSoft : undefined), render: (t) => <T color={t.flags.no_cost_profile ? R.warn : undefined}>{t.flags.no_cost_profile && !(t.salary + t.depreciation + t.fixed_costs) ? 'Not set up' : sar(t.salary + t.depreciation + t.fixed_costs)}</T> },
    { key: 'km', title: 'Km', width: 66, align: 'right', render: (t) => <T dim={!t.km}>{t.km ? t.km.toLocaleString() : '—'}</T> },
    { key: 'pk', title: 'Profit / km', width: 82, align: 'right', render: (t) => <T dim={t.profit_per_km == null}>{t.profit_per_km == null ? '—' : t.profit_per_km.toFixed(2)}</T> },
    { key: 'tr', title: 'Trips', width: 52, align: 'right', render: (t) => <T>{t.trips}</T> },
  ];
  const maxRoute = Math.max(1, ...(routes.data?.routes ?? []).map((r) => Math.abs(r.margin)));
  const routeCols: Col<RouteProfit>[] = [
    {
      key: 'r', title: 'Route', width: 156,
      render: (r) => { const [a, b] = r.route.split(' → '); return <View><T strong>{a}</T><T small color={R.sub}>{b ? `→ ${b}` : ''}</T></View>; },
    },
    { key: 'v', title: 'Verdict', width: 112, render: (r) => <View style={[s.verdict, { backgroundColor: VERDICT[r.verdict].bg }]}><Text style={[s.verdictText, { color: VERDICT[r.verdict].fg }]}>{VERDICT[r.verdict].label}</Text></View> },
    { key: 'p', title: 'Profit', width: 100, render: (r) => <DataBar share={Math.abs(r.margin) / maxRoute} color={r.margin < 0 ? R.late : R.ok}><T strong>{sar(r.margin)}</T></DataBar> },
    { key: 'm', title: 'Margin', width: 64, align: 'right', render: (r) => <T strong color={marginColor(r.cost > 0 ? r.margin_pct : null)}>{r.margin_pct == null || r.cost <= 0 ? '—' : `${r.margin_pct}%`}</T> },
    { key: 'o', title: 'On time', width: 92, render: (r) => <DataBar share={(r.on_time_pct ?? 0) / 100} color={r.on_time_pct == null ? R.faint : r.on_time_pct >= 85 ? R.ok : r.on_time_pct >= 70 ? R.warn : R.late}><T strong color={r.on_time_pct == null ? R.faint : r.on_time_pct >= 85 ? R.ok : r.on_time_pct >= 70 ? R.warn : R.late}>{r.on_time_pct == null ? 'No times' : `${Math.round(r.on_time_pct)}%`}</T></DataBar> },
    { key: 'l', title: 'Avg late', width: 70, align: 'right', render: (r) => <T dim={r.avg_late_min == null}>{r.avg_late_min == null ? '—' : `${r.avg_late_min} m`}</T> },
    { key: 'pt', title: 'Profit / trip', width: 88, align: 'right', render: (r) => <T>{sar(r.avg_margin)}</T> },
    { key: 't', title: 'Trips', width: 52, align: 'right', render: (r) => <T>{r.trips}</T> },
    { key: 'c', title: 'Customers', width: 120, render: (r) => <View style={{ flexDirection: 'row', gap: 4 }}>{r.customers.map((c) => <Face key={c.name} kind="customer" name={c.name} image={c.logo} size={22} />)}</View> },
  ];

  /* ── Summary per report ── */
  let summary: React.ReactNode = null;
  let fixes: { text: string; go?: () => void }[] = [];
  if (kind === 'customers' && cust.data) {
    const d = cust.data.summary;
    summary = <MoneySummary profit={d.margin} pct={d.margin_pct} revenue={d.revenue} cost={d.cost} trips={d.trips}
      parts={[{ label: 'Driver pay', v: d.driver_pay, c: '#7C8BA1' }, { label: 'Hired trucks', v: d.subcontract, c: '#B9A1D8' }, { label: 'Fuel & costs', v: d.expenses, c: R.coral }, { label: 'Profit', v: Math.max(0, d.margin), c: R.ok }]} />;
    if (d.unpriced_trips) fixes.push({ text: `${d.unpriced_trips} trips have no price — they count as zero revenue`, go: () => router.push('/unpriced-trips') });
    if (d.loss_trips) fixes.push({ text: `${d.loss_trips} trips cost more than they earned` });
    if (d.revenue > 0 && d.cost <= 0) fixes.unshift({ text: 'No driver pay, fuel or costs entered — profit shows as revenue', go: () => router.push('/expenses') });
  } else if (kind === 'trucks' && trucks.data) {
    const d = trucks.data.summary;
    summary = <MoneySummary profit={d.net_profit} pct={d.margin_pct} revenue={d.revenue} cost={d.total_costs} trips={null} extra={`${d.profitable} earning · ${d.losing} losing`}
      parts={[{ label: 'Driver pay', v: d.driver_pay, c: '#7C8BA1' }, { label: 'Fuel', v: d.fuel, c: R.coral }, { label: 'Maintenance', v: d.maintenance, c: '#E0A84A' }, { label: 'Fixed + salary', v: d.overhead, c: '#B9A1D8' }, { label: 'Profit', v: Math.max(0, d.net_profit), c: R.ok }]} />;
    if (d.flags.trucks_without_cost_profile) fixes.push({ text: `${d.flags.trucks_without_cost_profile} trucks have no insurance / depreciation set up (web: Truck cost setup)` });
    if (d.flags.drivers_without_salary) fixes.push({ text: `${d.flags.drivers_without_salary} drivers have no salary set (web: Truck cost setup)` });
    if (d.flags.trucks_without_fuel) fixes.push({ text: `${d.flags.trucks_without_fuel} trucks have trips but no fuel entered`, go: () => router.push('/fuel-add') });
    if (d.flags.missing_billing_trips) fixes.push({ text: `${d.flags.missing_billing_trips} trips have no price`, go: () => router.push('/unpriced-trips') });
  } else if (kind === 'routes' && routes.data) {
    const d = routes.data.summary;
    summary = (
      <View style={s.summary}>
        <View style={s.heroRow}>
          <Ring pct={d.margin_pct} color={marginColor(d.margin_pct)} />
          <View style={{ flex: 1 }}>
            <Text style={s.label}>PROFIT ON {d.routes} ROUTES</Text>
            <Text style={[s.big, MONO]}>{`SAR ${sar(d.margin)}`}</Text>
            <Text style={s.sub}>{`${d.on_time_pct == null ? '—' : `${Math.round(d.on_time_pct)}%`} on time · ${d.trips} trips`}</Text>
          </View>
        </View>
        <View style={s.quad}>
          {(['star', 'late', 'thin', 'fix'] as const).map((v) => (
            <View key={v} style={[s.quadCell, { backgroundColor: VERDICT[v].bg }]}>
              <Text style={[s.quadNum, { color: VERDICT[v].fg }]}>{d.verdicts[v]}</Text>
              <Text style={[s.quadText, { color: VERDICT[v].fg }]}>{VERDICT[v].label}</Text>
            </View>
          ))}
        </View>
        <Text style={s.note}>Earns = margin at or above the fleet’s. On time = 85% or more of trips within the TT.</Text>
      </View>
    );
    if (d.unpriced_trips) fixes.push({ text: `${d.unpriced_trips} trips have no price`, go: () => router.push('/unpriced-trips') });
  }

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Profit" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 110 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        <ReportHeader kicker="Profit" title={TITLES[kind]} period={rangeText(start, end)} note="Finished trips: what they billed minus driver pay, hired trucks, fuel and other costs." />
        <FilterGrid>
          <Dropdown label="Period" value={period} onChange={(v) => setPeriod(v as PeriodId)} options={PERIOD_OPTS.map(([x, l]) => ({ value: x, label: l }))} />
          <Dropdown label="Report" value={kind} onChange={(v) => setKind(v as Kind)} options={[{ value: 'customers', label: 'By customer' }, { value: 'trucks', label: 'By truck' }, { value: 'routes', label: 'Route + on-time' }]} />
        </FilterGrid>

        {q.isLoading ? <View style={{ gap: 10 }}><SkeletonBlock height={150} radius={4} /><SkeletonBlock height={240} radius={4} /></View>
          : q.isError ? <EmptyState title="Couldn’t load the report" subtitle="Check the connection, or that Finance is switched on." />
          : (
            <>
              {summary}
              {fixes.length ? (
                <View style={s.fixes}>
                  {fixes.map((f) => (
                    <TouchableOpacity key={f.text} disabled={!f.go} onPress={() => { tap(); f.go?.(); }} style={s.fix} accessibilityRole={f.go ? 'button' : undefined}>
                      <AlertTriangle size={14} color={R.warn} />
                      <Text style={s.fixText}>{f.text}</Text>
                      {f.go ? <ChevronRight size={15} color={R.warn} /> : null}
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <View>
                {kind === 'customers' ? <Sheet cols={custCols} rows={cust.data?.customers ?? []} keyOf={(c) => c.id} empty="No finished trips in this period." />
                  : kind === 'trucks' ? <Sheet cols={truckCols} rows={trucks.data?.trucks ?? []} keyOf={(t) => t.id} empty="No truck worked in this period." />
                  : <Sheet cols={routeCols} rows={routes.data?.routes ?? []} keyOf={(r) => r.route} empty="No finished trips in this period." />}
                <SheetTabs<Kind> value={kind} onChange={setKind} tabs={[['customers', 'By customer'], ['trucks', 'By truck'], ['routes', 'By route']]} />
              </View>
              <Text style={s.note}>Swipe the sheet sideways for every cost. Truck profit also takes off maintenance, salary share, depreciation and fixed costs.</Text>
            </>
          )}
      </ScrollView>
      <View style={[s.bar, { paddingBottom: 10 + insets.bottom }]}>
        <XlsxMark size={30} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.file} numberOfLines={1}>{`profit-by-${kind}_${start}_${end}.xlsx`}</Text>
          <Text style={s.fileSub} numberOfLines={1}>Every cost column · losses tinted · filters on</Text>
        </View>
        <TouchableOpacity style={s.dl} onPress={download} accessibilityRole="button" accessibilityLabel="Preview and download Excel">
          <Download size={16} color="#fff" strokeWidth={2.6} />
          <Text style={s.dlText}>Download</Text>
        </TouchableOpacity>
      </View>
      <ReportPreview visible={preview} title={`Profit by ${kind === 'customers' ? 'customer' : kind === 'trucks' ? 'truck' : 'route'}`} sub={rangeText(start, end)} queryKey={['export', `/reports/profit/${kind}/export`, range]}
        load={() => reportsApi.exportPreview(`/reports/profit/${kind}/export`, range as Record<string, string | undefined>)} onDownload={makeFile} onClose={() => setPreview(false)} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

/** Profit with its margin ring, revenue and cost, and one bar of where each riyal went. */
function MoneySummary({ profit, pct, revenue, cost, trips, parts, extra }: {
  profit: number; pct: number | null; revenue: number; cost: number; trips: number | null; extra?: string; parts: { label: string; v: number; c: string }[];
}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.v), 0) || 1;
  // No costs entered: the "profit" is just revenue — a green 100% ring would lie (Reports plan §4).
  const noCosts = cost <= 0 && revenue > 0;
  return (
    <View style={s.summary}>
      <View style={s.heroRow}>
        <Ring pct={noCosts ? null : pct} color={marginColor(noCosts ? null : pct)} />
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{noCosts ? 'Revenue' : 'Profit'}</Text>
          <Text style={[s.big, MONO, profit < 0 && { color: R.late }]}>{`SAR ${sar(noCosts ? revenue : profit)}`}</Text>
          {noCosts ? <Text style={[s.sub, { color: R.warn, fontWeight: '700' }]}>No costs entered yet</Text> : null}
          <Text style={s.sub}>{extra ?? (trips != null ? `${trips} finished trips` : '')}</Text>
        </View>
      </View>
      <View style={s.figs}>
        <View style={s.fig}><Text style={s.label}>Revenue</Text><Text style={[s.figValue, MONO]}>{k(revenue)}</Text></View>
        <View style={[s.fig, { borderRightWidth: 0 }]}><Text style={s.label}>Costs</Text><Text style={[s.figValue, MONO]}>{k(cost)}</Text></View>
      </View>
      {noCosts ? null : <View>
        <Text style={[s.label, { marginBottom: 6 }]}>Where the revenue went</Text>
        <View style={s.stack}>{parts.filter((p) => p.v > 0).map((p) => <View key={p.label} style={{ flex: p.v / total, backgroundColor: p.c }} />)}</View>
        <View style={s.legend}>
          {parts.filter((p) => p.v > 0).map((p) => (
            <View key={p.label} style={s.legendItem}>
              <View style={[s.dot, { backgroundColor: p.c }]} />
              <Text style={s.legendText}><Text style={{ fontWeight: '800', color: R.ink }}>{`${Math.round((p.v / total) * 100)}%`}</Text>{` ${p.label}`}</Text>
            </View>
          ))}
        </View>
      </View>}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  summary: { backgroundColor: R.paper, borderWidth: 0, borderRadius: 16, padding: 12, gap: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  label: { fontSize: 9.5, fontWeight: '800', color: R.faint },
  big: { fontSize: 24, fontWeight: '900', color: R.ink },
  sub: { fontSize: 12.5, fontWeight: '700', color: R.sub },
  figs: { flexDirection: 'row', paddingTop: 10, borderTopWidth: 1, borderTopColor: R.grid },
  fig: { flex: 1, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: R.grid },
  figValue: { fontSize: 17, fontWeight: '900', color: R.ink },
  stack: { flexDirection: 'row', height: 14, borderRadius: 3, overflow: 'hidden', gap: 2, backgroundColor: R.none },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 7 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 9, height: 9, borderRadius: 2 },
  legendText: { fontSize: 12, color: R.sub },
  quad: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quadCell: { flexBasis: '48%', flexGrow: 1, borderRadius: 16, padding: 10 },
  quadNum: { fontSize: 22, fontWeight: '900' },
  quadText: { fontSize: 12, fontWeight: '800' },
  verdict: { alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 3 },
  verdictText: { fontSize: 11.5, fontWeight: '800' },
  fixes: { backgroundColor: R.warnSoft, borderRadius: 16, borderWidth: 1, borderColor: '#E9CF9E', paddingVertical: 4 },
  fix: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7 },
  fixText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: R.warn },
  note: { fontSize: 11.5, color: R.sub },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10, backgroundColor: R.paper, borderTopWidth: 1, borderTopColor: R.gridStrong },
  file: { fontSize: 13, fontWeight: '800', color: R.ink, ...MONO },
  fileSub: { fontSize: 11, color: R.sub, fontWeight: '600' },
  dl: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: R.xl, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 11 },
  dlText: { color: '#fff', fontSize: 14, fontWeight: '900' },
});
