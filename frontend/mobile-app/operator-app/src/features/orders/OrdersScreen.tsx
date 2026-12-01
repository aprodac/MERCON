/**
 * Route: /orders — job orders (module `job-orders`): one customer order with several services —
 * trucks (run as normal trips), equipment and manpower. On top: open orders, their value and
 * margin. Tabs Open / Needs attention / Drafts / Done / All, search, then one card per order with
 * its services, progress and what needs doing. New order: /order-new (create/CreateOrderScreen.tsx).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, ClipboardList, Plus } from 'lucide-react-native';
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
import { isOpenOrder, lineWhat, ordersApi, ORDERS_LIST_KEY, STATUS_TEXT, STATUS_TONE, summarize, type Order } from './ordersApi';
import { ServiceDot } from './orderBits';

type Tab = 'open' | 'attention' | 'Draft' | 'done' | 'all';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'open', label: 'Open', dot: Colors.warning },
  { key: 'attention', label: 'Needs attention', dot: Colors.error },
  { key: 'Draft', label: 'Drafts', dot: '#9898A4' },
  { key: 'done', label: 'Done', dot: Colors.success },
  { key: 'all', label: 'All' },
];
const isOpen = isOpenOrder;
const inTab = (o: Order, t: Tab) => (t === 'all' ? true : t === 'open' ? isOpen(o) : t === 'attention' ? isOpen(o) && o.needs_attention : t === 'done' ? o.status === 'Completed' : o.status === t);

export default function OrdersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // ?tab=attention / Draft (from the Home orders strip) opens on that tab.
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.key === params.tab)?.key ?? 'open');
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ORDERS_LIST_KEY, queryFn: () => ordersApi.list() });
  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const sum = useMemo(() => summarize(all), [all]);
  const { openValue, openMargin, tripsLeft, attention } = sum;
  const open = all.filter(isOpen);

  const shown = useMemo(() => all
    .filter((o) => inTab(o, tab))
    .filter((o) => matchesSearch(search, [o.ref_id, o.customer.name, o.customer_reference ?? '', o.division ?? '', ...o.lines.map((l) => `${l.route ?? ''} ${l.resource_type ?? ''} ${l.vehicle_type ?? ''}`)])),
  [all, tab, search]);
  const counts: Record<Tab, number> = { open: sum.open, attention, Draft: sum.drafts, done: sum.done, all: all.length };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Orders" actions={[{ icon: Plus, label: 'New order', onPress: () => router.push('/order-new' as any) }]} />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        <Hero>
          <Text style={u.heroLabel}>Open orders</Text>
          <Text style={[u.heroAmount, MONO]}>{q.data ? money(openValue) : '…'}</Text>
          <Text style={u.heroFoot}>{q.data ? `${open.length} order${open.length === 1 ? '' : 's'} · ${tripsLeft} still to do` : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label="Margin" value={money(openMargin)} tone={openMargin < 0 ? 'bad' : 'good'} />
            <HeroStat label="Need attention" value={String(attention)} tone={attention ? 'warn' : undefined} />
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
            <Text style={u.emptyTitle}>{all.length ? (search ? 'Nothing matches' : tab === 'attention' ? 'Nothing needs attention' : 'No orders here') : 'No orders yet'}</Text>
            <Text style={u.emptyText}>Tap + New order at the top to add one.</Text>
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
            <ServiceDot service={l.service} />
            <Text style={s.chipText} numberOfLines={1}>{`${lineWhat(l)}${l.route ? ` · ${l.route}` : ''}`}</Text>
          </View>
        ))}
      </View>
      {running && o.needs_attention ? (
        <View style={s.warnRow}>
          <AlertTriangle size={13} color="#854F0B" />
          <Text style={s.warnText} numberOfLines={1}>
            {[o.attention.needs_driver ? `${o.attention.needs_driver} need${o.attention.needs_driver === 1 ? 's' : ''} a driver` : '', o.attention.missing ? `${o.attention.missing} not created` : '', o.attention.overdue ? 'past needed-by' : '', o.attention.crew_clashes ? `${o.attention.crew_clashes} double-booked` : '', o.attention.unsigned_days ? `${o.attention.unsigned_days} day${o.attention.unsigned_days === 1 ? '' : 's'} to sign` : ''].filter(Boolean).join(' · ')}
          </Text>
        </View>
      ) : null}
      {running ? (
        <View style={s.bar}>
          <View style={{ flex: p.done / w, backgroundColor: C.ok }} />
          <View style={{ flex: Math.max(0, p.started - p.done) / w, backgroundColor: '#378ADD' }} />
          <View style={{ flex: Math.max(0, 1 - p.started / w) }} />
        </View>
      ) : null}
      <View style={s.cardFoot}>
        <Text style={s.footText}>{o.status === 'Draft' ? `${p.wanted} to send out when confirmed` : o.status === 'Cancelled' ? (o.cancel_reason || 'Cancelled') : `${p.done} of ${p.wanted} done${p.missing ? ` · ${p.missing} not created` : ''}`}</Text>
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
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.field, borderRadius: 999, paddingLeft: 4, paddingRight: 10, paddingVertical: 3, maxWidth: '100%' },
  chipText: { flexShrink: 1, fontSize: 12, fontWeight: '700', color: C.ink },
  warnRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FAEEDA', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  warnText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#854F0B' },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: C.field, overflow: 'hidden' },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: C.sub },
  margin: { fontSize: 14, fontWeight: '800', color: C.ok },
});
