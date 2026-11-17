/**
 * Route: /costs — everything a truck or trip costs besides fuel and driver pay, so the profit
 * reports have it (owner, 17 Nov): tolls and parking, tyres, government fees, other — and
 * maintenance. Was a list with no way to add (hidden from the menu); now each has its own add form.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, Receipt, Wrench } from 'lucide-react-native';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { PERIODS, periodRange, rangeText, type PeriodId } from '../reports/reportModel';
import { DataBar, Dropdown, FilterGrid, MONO, R, ReportHeader, Sheet, SheetTabs, T, Who, type Col } from '../reports/reportUi';
import { costsApi, type CostRow } from './costsApi';
import { sar } from './formUi';

type Tab = 'costs' | 'maintenance';
const MIRROR = 'EXP-MNT-';
const PERIOD_OPTS = PERIODS.filter(([k]) => k !== 'today');

export default function CostsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<PeriodId>('month');
  const [tab, setTab] = useState<Tab>('costs');
  const { start, end } = periodRange(period);

  const costs = useQuery({ queryKey: ['costs', start, end], queryFn: () => costsApi.costs({ startDate: start, endDate: end }) });
  const mnt = useQuery({ queryKey: ['maintenance', 'list'], queryFn: () => costsApi.maintenance({}) });

  // Fuel has its own log; maintenance shows in its own tab (its mirror expense is skipped here).
  const rows = useMemo(() => (costs.data ?? []).filter((c) => c.category !== 'Fuel' && !c.ref_id?.startsWith(MIRROR)), [costs.data]);
  const maint = useMemo(() => (mnt.data ?? []).filter((m: any) => {
    const day = String(m.start_date ?? m.service_date ?? '').slice(0, 10);
    return day >= start && day <= end;
  }), [mnt.data, start, end]);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of rows) m.set(c.category, (m.get(c.category) ?? 0) + c.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const total = rows.reduce((s, c) => s + c.amount, 0);
  const mTotal = maint.reduce((s: number, m: any) => s + Number(m.cost ?? 0), 0);
  const maxCat = Math.max(1, ...byCat.map(([, v]) => v));

  const costCols: Col<CostRow>[] = [
    { key: 'cat', title: 'Cost', width: 140, render: (c) => <View><T strong>{c.category}</T><T dim small>{new Date(c.expense_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' })}{c.ref_id ? ` · ${c.ref_id}` : ''}</T></View> },
    { key: 'amt', title: 'SAR', width: 90, align: 'right', render: (c) => <T strong>{sar(c.amount)}</T> },
    { key: 'on', title: 'Charged to', width: 130, render: (c) => (c.vehicle ? <Who kind="truck" name={c.vehicle.plate_number} /> : c.trip ? <T>{c.trip.ref_id ?? 'Trip'}</T> : <T dim>Company</T>) },
    { key: 'payee', title: 'Paid to', width: 130, render: (c) => <T dim={!c.payee}>{c.payee ?? '—'}</T> },
    { key: 'note', title: 'Note', width: 160, render: (c) => <T dim={!c.description}>{c.description ?? '—'}</T> },
    { key: 'rcpt', title: 'Receipt', width: 72, align: 'center', fill: (c) => (c.receipt_url ? undefined : R.warnSoft), render: (c) => <T color={c.receipt_url ? R.ok : R.warn} strong>{c.receipt_url ? 'Yes' : 'No'}</T> },
  ];
  const mCols: Col<any>[] = [
    { key: 'truck', title: 'Truck', width: 132, render: (m) => <View><Who kind="truck" name={m.vehicle?.plate_number ?? '—'} strong /></View> },
    { key: 'type', title: 'Type', width: 96, render: (m) => <T>{m.maintenance_type}</T> },
    { key: 'cost', title: 'SAR', width: 90, align: 'right', render: (m) => <T strong>{sar(Number(m.cost ?? 0))}</T> },
    { key: 'shop', title: 'Workshop', width: 140, render: (m) => <T>{m.workshop_name}</T> },
    { key: 'day', title: 'Date', width: 70, render: (m) => <T>{new Date(m.start_date ?? m.service_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' })}</T> },
    { key: 'status', title: 'Status', width: 96, fill: (m) => (m.status === 'In_Progress' ? R.warnSoft : undefined), render: (m) => <T color={m.status === 'Completed' ? R.ok : m.status === 'In_Progress' ? R.warn : R.sub} strong>{String(m.status).replace('_', ' ')}</T> },
    { key: 'work', title: 'Work done', width: 180, render: (m) => <T dim={!m.work_done}>{m.work_done ?? '—'}</T> },
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Costs" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 110 + insets.bottom }]} refreshControl={<RefreshControl refreshing={costs.isRefetching} onRefresh={() => { costs.refetch(); mnt.refetch(); }} />}>
        <ReportHeader kicker="Costs" title="Truck and trip costs" period={rangeText(start, end)} note="Tolls, parking, tyres, fees and maintenance. Fuel has its own log." />
        <FilterGrid>
          <Dropdown wide label="Period" value={period} onChange={(v) => setPeriod(v as PeriodId)} options={PERIOD_OPTS.map(([k, l]) => ({ value: k, label: l }))} />
        </FilterGrid>

        {costs.isLoading ? <SkeletonBlock height={120} radius={4} /> : (
          <View style={s.summary}>
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1 }}><Text style={s.figLabel}>Costs</Text><Text style={[s.figBig, MONO]}>{`SAR ${sar(total, 0)}`}</Text></View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}><Text style={s.figLabel}>Maintenance</Text><Text style={[s.figBig, MONO]}>{`SAR ${sar(mTotal, 0)}`}</Text></View>
            </View>
            {byCat.length ? (
              <View style={{ gap: 6 }}>
                {byCat.map(([cat, v]) => (
                  <View key={cat} style={s.catRow}>
                    <Text style={s.catName} numberOfLines={1}>{cat}</Text>
                    <View style={{ flex: 1 }}><DataBar share={v / maxCat} color={R.coral}><T strong>{sar(v, 0)}</T></DataBar></View>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}

        <View>
          {tab === 'costs'
            ? <Sheet cols={costCols} rows={rows} keyOf={(c) => c.id} empty="No costs in this period. Tap Add cost to enter a toll, parking or other cost." />
            : <Sheet cols={mCols} rows={maint} keyOf={(m) => m.id} empty="No maintenance in this period." />}
          <SheetTabs<Tab> value={tab} onChange={setTab} tabs={[['costs', 'Costs', rows.length], ['maintenance', 'Maintenance', maint.length]]} />
        </View>
      </ScrollView>

      <View style={[s.actions, { bottom: 18 + insets.bottom }]}>
        <TouchableOpacity style={[s.fab, s.fabGhost]} onPress={() => { tap(); router.push('/maintenance-add'); }} accessibilityRole="button" accessibilityLabel="Add maintenance">
          <Wrench size={18} color={R.xl} strokeWidth={2.5} />
          <Text style={[s.fabText, { color: R.xl }]}>Maintenance</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.fab} onPress={() => { tap(); router.push('/cost-add'); }} accessibilityRole="button" accessibilityLabel="Add cost">
          <Plus size={18} color="#fff" strokeWidth={2.6} />
          <Receipt size={16} color="#fff" />
          <Text style={s.fabText}>Add cost</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  summary: { backgroundColor: R.paper, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 4, padding: 12, gap: 12 },
  figLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 0.9, textTransform: 'uppercase' },
  figBig: { fontSize: 22, fontWeight: '900', color: R.ink },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  catName: { width: 120, fontSize: 12.5, fontWeight: '700', color: R.ink },
  actions: { position: 'absolute', right: 16, flexDirection: 'row', gap: 10 },
  fab: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: R.xl, borderRadius: 28, paddingHorizontal: 18, paddingVertical: 13, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  fabGhost: { backgroundColor: R.paper, borderWidth: 1.5, borderColor: R.xl },
  fabText: { color: '#fff', fontSize: 14.5, fontWeight: '900' },
});
