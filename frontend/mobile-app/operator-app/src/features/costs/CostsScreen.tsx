/**
 * Route: /costs — the expenses page (owner, 17 Nov: needs a good UI/UX, not the report look).
 * A modern timeline: the period's total on a dark card with what it was spent on, one-tap add for
 * a cost / maintenance / fuel, category pills to narrow it, and every cost and maintenance job
 * as a card grouped by day — what, which truck, paid to whom, receipt or not, how much.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CircleDot, Fuel, Landmark, MoreHorizontal, ParkingSquare, Paperclip, Plus, Receipt, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/create/components/ui';
import { periodRange, type PeriodId } from '../reports/reportModel';
import { Face } from '../reports/reportUi';
import { costsApi } from './costsApi';
import { MODULE_STATE_KEY, allows, fetchModuleState } from '@mercon/mobile-shared/lib/modules';
import { C, Pill, TONES, type Tone, f, sar } from './formUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

const MIRROR = 'EXP-MNT-';
const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
const PERIODS: [PeriodId, string][] = [['month', 'This month'], ['last_month', 'Last month'], ['week', '7 days']];

const KIND: Record<string, { icon: LucideIcon; tone: Tone; short: string }> = {
  'Toll & Parking': { icon: ParkingSquare, tone: 'blue', short: 'Tolls' },
  Tyres: { icon: CircleDot, tone: 'gray', short: 'Tyres' },
  'Government Fees': { icon: Landmark, tone: 'violet', short: 'Fees' },
  Insurance: { icon: ShieldCheck, tone: 'green', short: 'Insurance' },
  Maintenance: { icon: Wrench, tone: 'coral', short: 'Maintenance' },
};
const kindOf = (cat: string) => KIND[cat] ?? { icon: MoreHorizontal, tone: 'amber' as Tone, short: cat };

interface Item { id: string; day: string; at: number; category: string; title: string; amount: number; truck: string | null; receipt: boolean | null; status?: string; ref: string | null }

const dayLabel = (day: string) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
  const y = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(Date.now() - 86_400_000));
  if (day === today) return 'Today';
  if (day === y) return 'Yesterday';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const riyadhDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(iso));

export default function CostsScreen() {
  const router = useRouter();
  const modules = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 5 * 60_000 });
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<PeriodId>('month');
  const [cat, setCat] = useState('All');
  const { start, end } = periodRange(period);

  const costs = useQuery({ queryKey: ['costs', start, end], queryFn: () => costsApi.costs({ startDate: start, endDate: end }) });
  const mnt = useQuery({ queryKey: ['maintenance', 'list'], queryFn: () => costsApi.maintenance({}) });

  const items = useMemo<Item[]>(() => {
    const a: Item[] = (costs.data ?? [])
      .filter((c) => c.category !== 'Fuel' && !c.ref_id?.startsWith(MIRROR))
      .map((c) => ({ id: c.id, day: riyadhDay(c.expense_date), at: Date.parse(c.expense_date), category: c.category, title: c.payee || c.description || c.category, amount: c.amount, truck: c.vehicle?.plate_number ?? null, receipt: !!c.receipt_url, ref: c.ref_id }));
    const b: Item[] = (mnt.data ?? [])
      .map((m: any) => ({ m, day: riyadhDay(m.start_date ?? m.service_date) }))
      .filter(({ day }) => day >= start && day <= end)
      .map(({ m, day }) => ({ id: m.id, day, at: Date.parse(m.start_date ?? m.service_date), category: 'Maintenance', title: m.work_done || m.workshop_name, amount: Number(m.cost ?? 0), truck: m.vehicle?.plate_number ?? null, receipt: m.invoice_url ? true : null, status: m.status, ref: m.ref_id }));
    return [...a, ...b].sort((x, y) => y.at - x.at);
  }, [costs.data, mnt.data, start, end]);

  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) m.set(i.category, (m.get(i.category) ?? 0) + i.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const total = items.reduce((s, i) => s + i.amount, 0);
  const shown = cat === 'All' ? items : items.filter((i) => i.category === cat);
  const byDay = useMemo(() => {
    const g = new Map<string, Item[]>();
    for (const i of shown) g.set(i.day, [...(g.get(i.day) ?? []), i]);
    return [...g.entries()];
  }, [shown]);
  const noReceipt = items.filter((i) => i.receipt === false).length;
  const loading = costs.isLoading || mnt.isLoading;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Costs" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 40 + insets.bottom }]} refreshControl={<RefreshControl refreshing={costs.isRefetching} onRefresh={withRefreshHaptic(() => { costs.refetch(); mnt.refetch(); })} />}>
        <View style={s.hero}>
          <View style={s.periods}>
            {PERIODS.map(([k, l]) => (
              <TouchableOpacity key={k} onPress={() => { tap(); setPeriod(k); }} style={[s.period, period === k && s.periodOn]} accessibilityRole="button" accessibilityState={{ selected: period === k }}>
                <Text style={[s.periodText, period === k && s.periodTextOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={s.heroLabel}>Spent on trucks and trips</Text>
          <Text style={[s.heroAmount, MONO]}>{loading ? '…' : `SAR ${sar(total, 0)}`}</Text>
          {cats.length ? (
            <>
              <View style={s.stack}>
                {cats.map(([c, v]) => <View key={c} style={{ flex: v / (total || 1), backgroundColor: TONES[kindOf(c).tone].fg }} />)}
              </View>
              <View style={s.legend}>
                {cats.slice(0, 4).map(([c, v]) => (
                  <View key={c} style={s.legendItem}>
                    <View style={[s.dot, { backgroundColor: TONES[kindOf(c).tone].fg }]} />
                    <Text style={s.legendText}>{`${kindOf(c).short} ${sar(v, 0)}`}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <Text style={s.heroFoot}>Fuel is in the fuel log.</Text>
        </View>

        <View style={s.actions}>
          <Action icon={Receipt} tone="blue" label="Add cost" sub="Toll, tyres, fees" onPress={() => router.push('/cost-add')} />
          <Action icon={Wrench} tone="coral" label="Service" sub="Maintenance, repair" onPress={() => router.push('/maintenance-add')} />
          {allows(modules.data, { module: 'expenses', feature: 'expenses:fuel-log' }) ? (
            <Action icon={Fuel} tone="green" label="Fuel" sub="From Petro app" onPress={() => router.push('/fuel-add')} />
          ) : null}
        </View>

        {noReceipt ? (
          <View style={s.cue}><Paperclip size={15} color={C.warn} /><Text style={s.cueText}>{`${noReceipt} cost${noReceipt === 1 ? '' : 's'} with no receipt photo`}</Text></View>
        ) : null}

        {cats.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={f.pills}>
            <Pill text={`All · ${items.length}`} on={cat === 'All'} onPress={() => setCat('All')} />
            {cats.map(([c]) => <Pill key={c} text={kindOf(c).short} icon={kindOf(c).icon} on={cat === c} onPress={() => setCat(c)} />)}
          </ScrollView>
        ) : null}

        {loading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /></View>
        ) : costs.isError ? (
          <EmptyState title="Couldn’t load the costs" subtitle="Check the connection and try again." />
        ) : !shown.length ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><Receipt size={26} color={C.brand} /></View>
            <Text style={s.emptyTitle}>No costs yet</Text>
            <Text style={s.emptyText}>Tolls, tyres, fees and maintenance you add show here, by day.</Text>
            <TouchableOpacity style={s.emptyBtn} onPress={() => { tap(); router.push('/cost-add'); }}><Plus size={16} color="#fff" /><Text style={s.emptyBtnText}>Add a cost</Text></TouchableOpacity>
          </View>
        ) : (
          byDay.map(([day, list]) => (
            <View key={day} style={{ gap: 8 }}>
              <View style={s.dayHead}>
                <Text style={s.dayLabel}>{dayLabel(day)}</Text>
                <Text style={[s.dayTotal, MONO]}>{`SAR ${sar(list.reduce((a, i) => a + i.amount, 0), 0)}`}</Text>
              </View>
              <View style={s.group}>
                {list.map((i, n) => <CostCard key={i.id} item={i} last={n === list.length - 1} />)}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({ icon: Icon, tone, label, sub, onPress }: { icon: LucideIcon; tone: Tone; label: string; sub: string; onPress: () => void }) {
  const t = TONES[tone];
  return (
    <TouchableOpacity style={s.action} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[s.actionIcon, { backgroundColor: t.bg }]}><Icon size={20} color={t.fg} strokeWidth={2.2} /></View>
      <Text style={s.actionLabel}>{label}</Text>
      <Text style={s.actionSub}>{sub}</Text>
    </TouchableOpacity>
  );
}

function CostCard({ item, last }: { item: Item; last: boolean }) {
  const k = kindOf(item.category);
  const t = TONES[k.tone];
  const status = item.status === 'In_Progress' ? 'In workshop' : item.status === 'Scheduled' ? 'Booked' : null;
  return (
    <View style={[s.card, !last && s.cardLine]}>
      <View style={[s.cardIcon, { backgroundColor: t.bg }]}><k.icon size={18} color={t.fg} strokeWidth={2.2} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.cardTitle} numberOfLines={1}>{item.title}</Text>
        <View style={s.meta}>
          {item.truck ? (
            <View style={s.truck}><Face kind="truck" name={item.truck} size={14} /><Text style={s.truckText}>{item.truck}</Text></View>
          ) : <Text style={s.metaText}>Company</Text>}
          <Text style={s.metaText}>{k.short}</Text>
          {status ? <View style={s.status}><Text style={s.statusText}>{status}</Text></View> : null}
          {item.receipt === false ? <View style={s.noRcpt}><Paperclip size={11} color={C.warn} /><Text style={s.noRcptText}>No receipt</Text></View> : null}
        </View>
      </View>
      <Text style={[s.amount, MONO]}>{sar(item.amount)}</Text>
    </View>
  );
}

const shadow = { shadowColor: '#1F1D1E', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 1 };
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  hero: { backgroundColor: C.ink, borderRadius: 24, padding: 18, gap: 6 },
  periods: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 3, marginBottom: 8 },
  period: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 9 },
  periodOn: { backgroundColor: '#fff' },
  periodText: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.7)' },
  periodTextOn: { color: C.ink },
  heroLabel: { fontSize: 13.5, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  heroAmount: { fontSize: 34, fontWeight: '900', color: '#fff', letterSpacing: -0.5 },
  stack: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2, marginTop: 6, backgroundColor: 'rgba(255,255,255,0.1)' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.8)' },
  heroFoot: { fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, backgroundColor: '#fff', borderRadius: 18, padding: 12, gap: 6, ...shadow },
  actionIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  actionSub: { fontSize: 11.5, fontWeight: '600', color: C.sub },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.warnSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  cueText: { fontSize: 13, fontWeight: '700', color: C.warn },
  dayHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 4 },
  dayLabel: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
  group: { backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 14, ...shadow },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  cardLine: { borderBottomWidth: 1, borderBottomColor: C.field },
  cardIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaText: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  truck: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.field, borderRadius: 999, paddingLeft: 3, paddingRight: 8, paddingVertical: 2 },
  truckText: { fontSize: 12, fontWeight: '800', color: C.text },
  status: { backgroundColor: C.warnSoft, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  statusText: { fontSize: 11, fontWeight: '800', color: C.warn },
  noRcpt: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  noRcptText: { fontSize: 11.5, fontWeight: '700', color: C.warn },
  amount: { fontSize: 16, fontWeight: '800', color: C.ink },
  empty: { alignItems: 'center', backgroundColor: '#fff', borderRadius: 20, padding: 24, gap: 8, ...shadow },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  emptyText: { fontSize: 13.5, color: C.sub, textAlign: 'center' },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.brand, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 11, marginTop: 6 },
  emptyBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
});
