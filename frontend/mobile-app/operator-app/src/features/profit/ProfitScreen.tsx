/**
 * Route: /profit?tab=overview|customers|trucks|trips|routes|drivers&range=month&only=loss — the one
 * place for profit (owner, 29 Dec: "super visual cues … so that they can easily understand"). Tabs
 * across the top, one period for all of them, a tap on anything says why (/profit-detail).
 * The old links (?kind=…) still work. Excel for every list is the download button in the top bar.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Building2, Download, LayoutGrid, Package, Route as RouteIcon, Truck, UserRound, type LucideIcon } from 'lucide-react-native';
import { C } from '../costs/formUi';
import { Chips, RANGES, ReportShell, rangeOf, type RangeId } from '../finance/reports/finReportUi';
import { finReportsApi } from '../finance/reports/finReportsApi';
import { ReportPreview } from '../reports/ReportPreview';
import { shareReportGet } from '../reports/reportFiles';
import { rangeText } from '../reports/reportModel';
import { reportsApi } from '../reports/reportsApi';
import { tap } from '../trips/create/components/ui';
import { ProfitOverviewTab, type Tab } from './ProfitOverviewTab';
import { ProfitRankingTab } from './ProfitRankingTab';
import { ProfitTripsTab, type Only } from './ProfitTripsTab';
import { profitApi, type ProfitBy } from './profitApi';
import { ONE } from './profitUi';

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid }, { id: 'customers', label: 'Customers', icon: Building2 }, { id: 'trucks', label: 'Trucks', icon: Truck },
  { id: 'trips', label: 'Trips', icon: Package }, { id: 'routes', label: 'Routes', icon: RouteIcon }, { id: 'drivers', label: 'Drivers', icon: UserRound },
];

export default function ProfitScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ tab?: string; kind?: string; range?: string; only?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.find((t) => t.id === (p.tab ?? p.kind))?.id ?? 'overview');
  const [range, setRange] = useState<RangeId>(RANGES.find(([r]) => r === p.range)?.[0] ?? 'month');
  const [only, setOnly] = useState<Only>(p.only === 'loss' || p.only === 'unpriced' ? p.only : 'all');
  const [preview, setPreview] = useState(false);
  const r = rangeOf(range);
  const by = tab === 'overview' || tab === 'trips' ? null : (tab as ProfitBy);

  const overview = useQuery({ queryKey: ['profit', 'overview', r.from, r.to], queryFn: () => profitApi.overview(r), enabled: tab === 'overview' });
  const rank = useQuery({ queryKey: ['profit', 'rank', by, r.from, r.to], queryFn: () => profitApi.rank(by!, r), enabled: Boolean(by) });
  const trips = useQuery({
    queryKey: ['fin', 'trip-profit', r.from, r.to, only],
    queryFn: () => finReportsApi.tripProfit({ from: r.from, to: r.to, only: only === 'all' ? undefined : only, sort: only === 'loss' ? 'margin' : 'date', dir: only === 'loss' ? 'asc' : 'desc' }),
    enabled: tab === 'trips',
  });
  const q = tab === 'overview' ? overview : tab === 'trips' ? trips : rank;

  const go = (t: Tab, o: Only = 'all') => { setOnly(o); setTab(t); };
  const open = (kind: ProfitBy, id: string) => router.push({ pathname: '/profit-detail', params: { by: kind, id, range } });
  const file = tab === 'overview' ? 'trips' : tab;
  const params = { startDate: r.from, endDate: r.to };

  return (
    <>
      <ReportShell title="Profit" subtitle={rangeText(r.from, r.to)} query={q} scrollKey={tab}
        actions={[{ icon: Download, label: 'Excel file', onPress: () => { tap(); setPreview(true); } }]}
        top={(
          <>
            <View style={st.tabs}>
              {TABS.map((t) => {
                const on = t.id === tab;
                return (
                  <TouchableOpacity key={t.id} style={[st.tab, on && st.tabOn]} onPress={() => { tap(); go(t.id); }} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                    <t.icon size={19} color={on ? '#FFFFFF' : C.ink} strokeWidth={2.2} />
                    <Text numberOfLines={1} adjustsFontSizeToFit style={[st.tabText, on && { color: '#FFFFFF' }]}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Chips value={range} onChange={setRange} options={RANGES} />
          </>
        )}>
        {tab === 'overview' && overview.data ? <ProfitOverviewTab d={overview.data} label={r.label.toLowerCase()} onTab={go} onOpen={open} />
          : tab === 'trips' && trips.data ? <ProfitTripsTab d={trips.data} only={only} onOnly={setOnly} />
          : by && rank.data ? <ProfitRankingTab key={by} d={rank.data} onOpen={(id) => open(by, id)} /> : null}
      </ReportShell>
      <ReportPreview visible={preview} title={`Profit by ${by ? ONE[by] : 'trip'}`} sub={rangeText(r.from, r.to)} queryKey={['export', 'profit', file, params]}
        load={() => reportsApi.exportPreview(`/reports/profit/${file}/export`, params)}
        onDownload={() => shareReportGet(`/reports/profit/${file}/export`, params, `profit-by-${file}-${r.from}-${r.to}`)} onClose={() => setPreview(false)} />
    </>
  );
}

const st = StyleSheet.create({
  // All six in view: a tab off the edge is a report nobody finds.
  tabs: { flexDirection: 'row', gap: 4 },
  tab: { flex: 1, minWidth: 0, height: 58, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', gap: 4 },
  tabOn: { backgroundColor: C.ink },
  tabText: { fontSize: 10.5, fontWeight: '700', letterSpacing: -0.2, color: C.ink },
});
