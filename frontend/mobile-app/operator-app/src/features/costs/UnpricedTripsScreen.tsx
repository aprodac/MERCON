/**
 * Route: /unpriced-trips — finished trips with no price. Each shows as zero revenue (and a loss)
 * in every profit report until someone sets the price; tap one to open it and set it.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { niceName } from '../trips/create/components/ui';
import { PERIODS, periodRange, rangeText, type PeriodId } from '../reports/reportModel';
import { Dropdown, FilterGrid, R, ReportHeader, Sheet, T, Who, type Col } from '../reports/reportUi';
import { costsApi, type UnpricedTrip } from './costsApi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

const PERIOD_OPTS = PERIODS.filter(([k]) => k !== 'today' && k !== 'yesterday');

export default function UnpricedTripsScreen() {
  const router = useRouter();
  const [period, setPeriod] = useState<PeriodId>('month');
  const { start, end } = periodRange(period);
  const q = useQuery({ queryKey: ['unpriced', start, end], queryFn: () => costsApi.unpriced({ startDate: start, endDate: end }) });
  const rows = q.data?.rows ?? [];

  const cols: Col<UnpricedTrip>[] = [
    { key: 'trip', title: 'Trip', width: 120, render: (t) => <View><T strong>{t.refId ?? '—'}</T><T dim small>{new Date(`${t.day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</T></View> },
    { key: 'cust', title: 'Customer', width: 120, render: (t) => <Who kind="customer" name={niceName(t.customer)} /> },
    { key: 'lane', title: 'Route', width: 200, render: (t) => <T>{t.lane}</T> },
    { key: 'truck', title: 'Truck', width: 110, render: (t) => <T dim={!t.vehicle}>{t.vehicle ?? 'Hired'}</T> },
    { key: 'driver', title: 'Driver', width: 130, render: (t) => <T dim={!t.driver}>{t.driver ?? '—'}</T> },
    { key: 'status', title: 'Status', width: 90, render: (t) => <T>{t.status}</T> },
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Trips with no price" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        <ReportHeader kicker="To fix" title="Trips with no price" period={rangeText(start, end)} note="Finished trips with no price count as zero revenue in every profit report. Tap one to open it and set the price." />
        <FilterGrid>
          <Dropdown wide label="Period" value={period} onChange={(v) => setPeriod(v as PeriodId)} options={PERIOD_OPTS.map(([k, l]) => ({ value: k, label: l }))} />
        </FilterGrid>
        {q.isLoading ? <SkeletonBlock height={200} radius={4} /> : q.isError ? (
          <EmptyState title="Couldn’t load the trips" subtitle="Check the connection and try again." />
        ) : (
          <>
            <View style={[s.banner, { backgroundColor: rows.length ? R.warnSoft : R.okSoft }]}>
              <Text style={[s.bannerNum, { color: rows.length ? R.warn : R.ok }]}>{q.data?.total ?? 0}</Text>
              <Text style={s.bannerText}>{rows.length ? 'finished trips have no price yet' : 'Every finished trip has a price'}</Text>
            </View>
            <Sheet cols={cols} rows={rows} keyOf={(t) => t.id} onRow={(t) => router.push({ pathname: '/trip-details', params: { id: t.id } })} empty="Nothing to fix in this period." />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 40, gap: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 4, padding: 12 },
  bannerNum: { fontSize: 26, fontWeight: '900' },
  bannerText: { flex: 1, fontSize: 14, fontWeight: '700', color: R.ink },
});
