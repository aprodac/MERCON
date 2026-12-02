/**
 * Route: /bills — supplier bills to pay (accounts payable), in the look of Invoices / Expenses.
 * On top: what we owe suppliers, how much is late, what falls due this week, and drafts waiting
 * for approval. Tabs To pay / Late / Drafts / Paid / All, search, then the bills — on "To pay"
 * grouped Late · Due in the next 7 days · Due later · No due date, each group with its total.
 * Tap a bill to approve, pay or void it; "+ Bill" records a new one.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FileClock, Plus } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { niceName, tap } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C } from '../costs/formUi';
import { Hero, HeroStat, MONO, Tag, money, shadow, u, ymdText } from '../finance/financeUi';
import { payablesApi, type Bill } from './payablesApi';
import { DUE_GROUPS, billTag, dueGroup, dueIn, dueLine, isOpen, isOverdue } from './billModel';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Tab = 'open' | 'late' | 'Draft' | 'Paid' | 'all';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'open', label: 'To pay', dot: Colors.warning },
  { key: 'late', label: 'Late', dot: Colors.error },
  { key: 'Draft', label: 'Drafts', dot: '#9898A4' },
  { key: 'Paid', label: 'Paid', dot: Colors.success },
  { key: 'all', label: 'All' },
];

export default function BillsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('open');
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['bills', 'list'], queryFn: () => payablesApi.bills() });
  const all = useMemo(() => q.data?.rows ?? [], [q.data]);

  const open = useMemo(() => all.filter(isOpen), [all]);
  const owed = open.reduce((a, b) => a + b.balance_due, 0);
  const late = useMemo(() => open.filter(isOverdue), [open]);
  const lateSum = late.reduce((a, b) => a + b.balance_due, 0);
  const week = open.filter((b) => { const d = dueIn(b); return d !== null && d >= 0 && d <= 7; });
  const weekSum = week.reduce((a, b) => a + b.balance_due, 0);
  const drafts = all.filter((b) => b.status === 'Draft');

  const counts: Record<Tab, number> = { open: open.length, late: late.length, Draft: drafts.length, Paid: all.filter((b) => b.status === 'Paid').length, all: all.length };
  const shown = useMemo(() => {
    const base = tab === 'open' ? open : tab === 'late' ? late : tab === 'all' ? all : all.filter((b) => b.status === tab);
    return base
      .filter((b) => matchesSearch(search, [b.ref_id, b.supplier]))
      .sort((a, b) => (tab === 'open' || tab === 'late'
        ? (dueIn(a) ?? 9999) - (dueIn(b) ?? 9999)
        : b.bill_date.localeCompare(a.bill_date)));
  }, [tab, all, open, late, search]);

  const grouped = tab === 'open'
    ? DUE_GROUPS.map((g) => ({ ...g, rows: shown.filter((b) => dueGroup(b) === g.key) })).filter((g) => g.rows.length)
    : [{ key: 'all', label: '', rows: shown }];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Bills to pay" actions={[{ icon: Plus, label: 'New bill', onPress: () => router.push('/bill-create') }]} />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 170 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}
      >
        <Hero>
          <Text style={u.heroLabel}>We owe suppliers</Text>
          <Text style={[u.heroAmount, MONO]}>{q.data ? money(owed) : '…'}</Text>
          <Text style={u.heroFoot}>{q.data ? `${open.length} bill${open.length === 1 ? '' : 's'} to pay` : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label={`Late · ${late.length}`} value={money(lateSum)} tone={lateSum > 0 ? 'bad' : undefined} />
            <HeroStat label={`Next 7 days · ${week.length}`} value={money(weekSum)} tone={weekSum > 0 ? 'warn' : undefined} />
            <HeroStat label="To approve" value={String(drafts.length)} />
          </View>
        </Hero>

        <FilterChips<Tab> value={tab} onChange={setTab} items={TABS.map((t) => ({ key: t.key, label: t.label, dot: t.dot, count: q.data ? counts[t.key] : '–' }))} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search bill no. or supplier" />

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={100} radius={18} /><SkeletonBlock height={100} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load bills" subtitle={(q.error as Error)?.message ?? 'Pull to try again.'} />
        ) : !shown.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><FileClock size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{all.length ? (search ? 'Nothing matches' : tab === 'open' ? 'Nothing to pay' : 'No bills here') : 'No bills yet'}</Text>
            <Text style={u.emptyText}>{tab === 'open' && all.length ? 'Every approved bill is paid.' : 'Record a supplier’s bill to pay it later.'}</Text>
            <TouchableOpacity style={u.emptyBtn} onPress={() => { tap(); router.push('/bill-create'); }}><Plus size={16} color="#fff" /><Text style={u.emptyBtnText}>New bill</Text></TouchableOpacity>
          </View>
        ) : (
          grouped.map((g) => (
            <View key={g.key} style={{ gap: 10 }}>
              {g.label ? (
                <View style={s.groupHead}>
                  <Text style={[s.groupTitle, g.key === 'late' && { color: C.bad }]}>{g.label}</Text>
                  <Text style={[s.groupSum, MONO]}>{money(g.rows.reduce((a, b) => a + b.balance_due, 0))}</Text>
                </View>
              ) : null}
              {g.rows.map((b) => <BillCard key={b.id} b={b} onPress={() => router.push({ pathname: '/bill-details', params: { id: b.id } })} />)}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function BillCard({ b, onPress }: { b: Bill; onPress: () => void }) {
  const tag = billTag(b);
  const due = dueLine(b);
  const paidPct = b.total_amount > 0 ? Math.min(1, Math.max(0, b.paid_amount / b.total_amount)) : 0;
  return (
    <TouchableOpacity style={[s.card, b.status === 'Void' && { opacity: 0.6 }]} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`Bill ${b.ref_id ?? ''} ${b.supplier}`}>
      <View style={s.cardTop}>
        <Face kind="customer" name={b.supplier} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{niceName(b.supplier)}</Text>
          <Text style={s.rowSub}>{`${b.ref_id ?? 'Draft'} · ${ymdText(b.bill_date)}`}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text style={[s.total, MONO]}>{money(isOpen(b) ? b.balance_due : b.total_amount)}</Text>
          <Tag text={tag.text} tone={tag.tone} />
        </View>
      </View>
      {b.status === 'PartiallyPaid' ? (
        <View style={s.bar}><View style={[s.barFill, { flex: paidPct }]} /><View style={{ flex: 1 - paidPct }} /></View>
      ) : null}
      {due || b.status === 'PartiallyPaid' ? (
        <View style={s.cardFoot}>
          <Text style={s.footText}>{b.status === 'PartiallyPaid' ? `Paid ${money(b.paid_amount)} of ${money(b.total_amount)}` : b.status === 'Draft' ? 'Approve to post it and pay it' : `Total ${money(b.total_amount)}`}</Text>
          {due ? <Text style={[s.footDue, due.bad && { color: C.bad, fontWeight: '800' }]}>{due.text}</Text> : null}
          <ChevronRight size={15} color={C.faint} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: -4 },
  groupTitle: { fontSize: 13, fontWeight: '800', color: C.sub, letterSpacing: 0.2, textTransform: 'uppercase' },
  groupSum: { fontSize: 13.5, fontWeight: '800', color: C.ink },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  rowSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  total: { fontSize: 16, fontWeight: '800', color: C.ink },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: C.field, overflow: 'hidden' },
  barFill: { backgroundColor: C.ok, borderRadius: 3 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: C.sub },
  footDue: { fontSize: 12.5, fontWeight: '700', color: C.sub },
});
