/**
 * Route: /orders — job orders (module `job-orders`): one customer order with several services,
 * each transport service run as normal trips. On top: open orders, their value and margin.
 * Tabs Open / Drafts / Done / All, search, then one card per order. Creating an order is on the web.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ClipboardList } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { formatDay } from '@mercon/mobile-shared/lib/dates';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { niceName, tap } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C } from '../costs/formUi';
import { Hero, HeroStat, MONO, Tag, money, shadow, u } from '../finance/financeUi';
import { ordersApi, STATUS_TEXT, STATUS_TONE, type Order } from './ordersApi';

type Tab = 'open' | 'Draft' | 'done' | 'all';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'open', label: 'Open', dot: Colors.warning },
  { key: 'Draft', label: 'Drafts', dot: '#9898A4' },
  { key: 'done', label: 'Done', dot: Colors.success },
  { key: 'all', label: 'All' },
];
const isOpen = (o: Order) => o.status === 'Confirmed' || o.status === 'InProgress';
const inTab = (o: Order, t: Tab) => (t === 'all' ? true : t === 'open' ? isOpen(o) : t === 'done' ? o.status === 'Completed' : o.status === t);

export default function OrdersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('open');
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['job-orders', 'list'], queryFn: () => ordersApi.list() });
  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const open = all.filter(isOpen);
  const openValue = open.reduce((a, o) => a + o.money.price, 0);
  const openMargin = open.reduce((a, o) => a + o.money.margin, 0);
  const tripsLeft = open.reduce((a, o) => a + (o.progress.wanted - o.progress.done), 0);

  const shown = useMemo(() => all
    .filter((o) => inTab(o, tab))
    .filter((o) => matchesSearch(search, [o.ref_id, o.customer.name, o.customer_reference ?? '', o.division ?? '', ...o.lines.map((l) => l.route ?? '')])),
  [all, tab, search]);
  const counts: Record<Tab, number> = { open: open.length, Draft: all.filter((o) => o.status === 'Draft').length, done: all.filter((o) => o.status === 'Completed').length, all: all.length };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Orders" />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        <Hero>
          <Text style={u.heroLabel}>Open orders</Text>
          <Text style={[u.heroAmount, MONO]}>{q.data ? money(openValue) : '…'}</Text>
          <Text style={u.heroFoot}>{q.data ? `${open.length} order${open.length === 1 ? '' : 's'} · ${tripsLeft} trip${tripsLeft === 1 ? '' : 's'} still to run` : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label="Margin" value={money(openMargin)} tone={openMargin < 0 ? 'bad' : 'good'} />
            <HeroStat label="Drafts" value={String(counts.Draft)} />
            <HeroStat label="Done" value={String(counts.done)} />
          </View>
        </Hero>

        <FilterChips<Tab> value={tab} onChange={setTab} items={TABS.map((t) => ({ key: t.key, label: t.label, dot: t.dot, count: q.data ? counts[t.key] : '–' }))} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search order, customer, reference" />

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={110} radius={18} /><SkeletonBlock height={110} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load orders" subtitle={(q.error as Error)?.message ?? 'Pull to try again.'} />
        ) : !shown.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><ClipboardList size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{all.length ? (search ? 'Nothing matches' : 'No orders here') : 'No orders yet'}</Text>
            <Text style={u.emptyText}>New orders are made on the web: Trips → Orders → New order.</Text>
          </View>
        ) : (
          shown.map((o) => <OrderCard key={o.id} o={o} onPress={() => router.push({ pathname: '/order-details', params: { id: o.ref_id } })} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderCard({ o, onPress }: { o: Order; onPress: () => void }) {
  const p = o.progress;
  const w = Math.max(p.wanted, 1);
  const running = o.stored_status === 'Confirmed';
  return (
    <TouchableOpacity style={[s.card, o.status === 'Cancelled' && { opacity: 0.6 }]} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`Order ${o.ref_id} ${o.customer.name}`}>
      <View style={s.cardTop}>
        <Face kind="customer" name={o.customer.name} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{niceName(o.customer.name)}</Text>
          <Text style={s.rowSub} numberOfLines={1}>{`${o.ref_id} · ${formatDay(o.order_date)}${o.customer_reference ? ` · ${o.customer_reference}` : ''}`}</Text>
        </View>
        <Tag text={STATUS_TEXT[o.status]} tone={STATUS_TONE[o.status]} />
      </View>
      <View style={s.chips}>
        {o.lines.map((l) => (
          <View key={l.id} style={s.chip}>
            <Text style={s.chipText} numberOfLines={1}>{`${l.quantity} × ${l.vehicle_type || 'truck'}${l.route ? ` · ${l.route}` : ''}`}</Text>
          </View>
        ))}
      </View>
      {running ? (
        <View style={s.bar}>
          <View style={{ flex: p.done / w, backgroundColor: C.ok }} />
          <View style={{ flex: Math.max(0, p.started - p.done) / w, backgroundColor: '#378ADD' }} />
          <View style={{ flex: Math.max(0, 1 - p.started / w) }} />
        </View>
      ) : null}
      <View style={s.cardFoot}>
        <Text style={s.footText}>{o.status === 'Draft' ? `${p.wanted} trips when confirmed` : o.status === 'Cancelled' ? (o.cancel_reason || 'Cancelled') : `${p.done} of ${p.wanted} trips done${p.missing ? ` · ${p.missing} not created` : ''}`}</Text>
        <Text style={[s.margin, MONO, o.money.margin < 0 && { color: C.bad }]}>{money(o.money.margin)}</Text>
        <ChevronRight size={15} color={C.faint} />
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  rowSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  chipText: { fontSize: 12, fontWeight: '700', color: C.ink },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: C.field, overflow: 'hidden' },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: C.sub },
  margin: { fontSize: 14, fontWeight: '800', color: C.ok },
});
