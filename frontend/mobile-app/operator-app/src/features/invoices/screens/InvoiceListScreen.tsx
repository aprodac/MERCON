/**
 * Route: /invoices — what customers owe and what to bill next. A dark card with the money still
 * owed, overdue, collected this month and drafts; a "Ready to bill" card of completed trips not
 * on any invoice yet, by customer, each with a one-tap "Bill" that opens a new invoice with those
 * trips; status pills (Unpaid, Overdue, Draft, Paid, Void) with the API's counts; search; and
 * every invoice as a card with how much is paid and when it is due. "+" makes a new invoice.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, FileText, Plus, Sparkles } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { tap } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { C } from '../../costs/formUi';
import { financeApi, isOverdue, type InvoiceRow } from '../../finance/financeApi';
import { Hero, HeroStat, MONO, Tag, daysBetween, invoiceTag, money, shadow, todayYmd, u, ymdText } from '../../finance/financeUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Tab = 'all' | 'unpaid' | 'overdue' | 'Draft' | 'Paid' | 'Void';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unpaid', label: 'Unpaid', dot: Colors.warning },
  { key: 'overdue', label: 'Overdue', dot: Colors.error },
  { key: 'Draft', label: 'Draft', dot: '#9898A4' },
  { key: 'Paid', label: 'Paid', dot: Colors.success },
  { key: 'Void', label: 'Void', dot: '#9898A4' },
];

export function dueText(i: InvoiceRow): { text: string; bad?: boolean } | null {
  if (!i.due_date || i.status === 'Paid' || i.status === 'Void') return null;
  const d = daysBetween(todayYmd(), i.due_date.slice(0, 10));
  if (i.status === 'Draft') return { text: `Due ${ymdText(i.due_date, false)}` };
  if (d < 0) return { text: `${-d} day${d === -1 ? '' : 's'} overdue`, bad: true };
  if (d === 0) return { text: 'Due today' };
  return { text: `Due in ${d} day${d === 1 ? '' : 's'}` };
}

export default function InvoiceListScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');

  const list = useQuery({ queryKey: ['invoices', 'list', tab], queryFn: () => financeApi.invoices({ status: tab }) });
  const summary = useQuery({ queryKey: ['invoices', 'summary'], queryFn: () => financeApi.invoiceSummary() });
  const unbilled = useQuery({ queryKey: ['invoices', 'unbilled'], queryFn: () => financeApi.unbilled() });

  const rows = useMemo(() => list.data ?? [], [list.data]);
  const shown = useMemo(() => rows.filter((i) => matchesSearch(search, [i.ref_id, i.customer?.name])), [rows, search]);
  const sm = summary.data;
  const ub = unbilled.data;
  const refresh = () => { list.refetch(); summary.refetch(); unbilled.refetch(); };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Invoices" actions={[{ icon: Plus, label: 'New invoice', onPress: () => router.push('/invoice-create') }]} />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 170 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={withRefreshHaptic(refresh)} />}
      >
        <Hero>
          <Text style={u.heroLabel}>Customers owe</Text>
          <Text style={[u.heroAmount, MONO]}>{sm ? money(sm.unpaid_balance) : '…'}</Text>
          <Text style={u.heroFoot}>{sm ? `${sm.counts.unpaid} unpaid invoice${sm.counts.unpaid === 1 ? '' : 's'}` : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label={`Overdue · ${sm?.counts.overdue ?? 0}`} value={money(sm?.overdue_balance ?? 0)} tone={(sm?.overdue_balance ?? 0) > 0 ? 'bad' : undefined} />
            <HeroStat label="Paid this month" value={money(sm?.paid_this_month ?? 0)} tone="good" />
            <HeroStat label="Drafts" value={String(sm?.counts.Draft ?? 0)} />
          </View>
        </Hero>

        {ub && ub.trip_count > 0 ? (
          <View style={s.ready}>
            <View style={s.readyHead}>
              <View style={s.readyIcon}><Sparkles size={17} color={C.brand} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.readyTitle}>Ready to bill</Text>
                <Text style={s.readySub}>{`${ub.trip_count} completed trip${ub.trip_count === 1 ? '' : 's'} · ${money(ub.amount)}`}</Text>
              </View>
            </View>
            {ub.customers.filter((c) => c.trip_ids.length).slice(0, 4).map((c) => (
              <TouchableOpacity
                key={c.customer_id}
                style={s.readyRow}
                onPress={() => { tap(); router.push({ pathname: '/invoice-create', params: { customer: c.customer_id, trips: c.trip_ids.join(',') } }); }}
                accessibilityRole="button"
                accessibilityLabel={`Bill ${c.customer_name}`}
              >
                <Face kind="customer" name={c.customer_name} size={30} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>{c.customer_name}</Text>
                  <Text style={s.rowSub}>{`${c.trip_ids.length} trip${c.trip_ids.length === 1 ? '' : 's'}${c.missing_amount ? ` · ${c.missing_amount} without a price` : ''}`}</Text>
                </View>
                <Text style={[s.readyAmount, MONO]}>{money(c.amount)}</Text>
                <View style={s.billBtn}><Text style={s.billText}>Bill</Text></View>
              </TouchableOpacity>
            ))}
            {ub.missing_amount_count > 0 ? (
              <View style={s.missing}>
                <AlertTriangle size={13} color={C.warn} />
                <Text style={s.missingText}>{`${ub.missing_amount_count} completed trip${ub.missing_amount_count === 1 ? ' has' : 's have'} no price, so can’t be billed yet.`}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <FilterChips<Tab>
          value={tab}
          onChange={setTab}
          items={TABS.map((t) => ({ key: t.key, label: t.label, dot: t.dot, count: sm ? (t.key === 'all' ? sm.counts.all : sm.counts[t.key]) : '–' }))}
        />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search invoice no. or customer" />

        {list.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={110} radius={18} /><SkeletonBlock height={110} radius={18} /><SkeletonBlock height={110} radius={18} /></View>
        ) : list.isError ? (
          <EmptyState title="Couldn’t load invoices" subtitle="Check the connection and pull to try again." />
        ) : !shown.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><FileText size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{rows.length ? 'Nothing matches' : 'No invoices here'}</Text>
            <Text style={u.emptyText}>{rows.length ? 'Try another search.' : 'Bill completed trips, or add your own lines.'}</Text>
            <TouchableOpacity style={u.emptyBtn} onPress={() => { tap(); router.push('/invoice-create'); }}><Plus size={16} color="#fff" /><Text style={u.emptyBtnText}>New invoice</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <Text style={s.count}>{`${shown.length} ${shown.length === 1 ? 'invoice' : 'invoices'}  ·  ${money(shown.reduce((a, i) => a + i.total_amount, 0))}`}</Text>
            {shown.map((i) => <InvoiceCard key={i.id} i={i} onPress={() => router.push({ pathname: '/invoice-details', params: { id: i.id } })} />)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function InvoiceCard({ i, onPress }: { i: InvoiceRow; onPress: () => void }) {
  const overdue = isOverdue(i);
  const tag = invoiceTag(i.status, overdue);
  const due = dueText(i);
  const paidPct = i.total_amount > 0 ? Math.min(1, Math.max(0, (i.total_amount - i.balance_due) / i.total_amount)) : 0;
  const open = i.status === 'Issued' || i.status === 'PartiallyPaid';
  return (
    <TouchableOpacity style={[s.card, i.status === 'Void' && { opacity: 0.6 }]} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`Invoice ${i.ref_id ?? ''} ${i.customer?.name ?? ''}`}>
      <View style={s.cardTop}>
        <Face kind="customer" name={i.customer?.name ?? 'Customer'} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{i.customer?.name ?? 'Customer'}</Text>
          <Text style={s.rowSub}>{`${i.ref_id ?? 'Draft'} · ${ymdText(i.invoice_date)}`}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text style={[s.total, MONO]}>{money(i.total_amount, i.currency)}</Text>
          <Tag text={tag.text} tone={tag.tone} />
        </View>
      </View>
      {open ? (
        <View style={{ gap: 6 }}>
          <View style={s.bar}><View style={[s.barFill, { flex: paidPct }]} /><View style={{ flex: 1 - paidPct }} /></View>
          <View style={s.cardFoot}>
            <Text style={s.footText}>{`Balance ${money(i.balance_due, i.currency)}`}</Text>
            {due ? <Text style={[s.footText, due.bad && { color: C.bad, fontWeight: '800' }]}>{due.text}</Text> : null}
            <ChevronRight size={15} color={C.faint} />
          </View>
        </View>
      ) : due ? (
        <View style={s.cardFoot}><Text style={s.footText}>{due.text}</Text><ChevronRight size={15} color={C.faint} /></View>
      ) : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  ready: { backgroundColor: '#fff', borderRadius: 20, padding: 14, gap: 10, ...shadow },
  readyHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  readyIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  readyTitle: { fontSize: 15.5, fontWeight: '800', color: C.ink },
  readySub: { fontSize: 12.5, color: C.sub, fontWeight: '600' },
  readyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  readyAmount: { fontSize: 13.5, fontWeight: '800', color: C.ink },
  billBtn: { backgroundColor: C.brand, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  billText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  missing: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.warnSoft, borderRadius: 10, padding: 8 },
  missingText: { flex: 1, fontSize: 12, fontWeight: '700', color: C.warn },
  count: { fontSize: 12.5, fontWeight: '700', color: C.sub, paddingHorizontal: 4, marginBottom: -6 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  rowSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  total: { fontSize: 16, fontWeight: '800', color: C.ink },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: C.field, overflow: 'hidden' },
  barFill: { backgroundColor: C.ok, borderRadius: 3 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: C.sub },
});
