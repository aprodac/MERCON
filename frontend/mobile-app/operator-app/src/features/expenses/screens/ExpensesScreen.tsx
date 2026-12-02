/**
 * Route: /expenses — every company expense (salary, rent, tolls, fees, office, trip and truck
 * costs), not just the truck costs on /costs. A dark summary card for the period (spent, paid,
 * still pending, change on the period before, what it went on), Paid / Pending tabs, search,
 * category pills, and the expenses as cards grouped by day. Tap one for its details; "+" adds one.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Clock, CreditCard, Fuel, Paperclip, Plus, Receipt, Route as RouteIcon, TrendingDown, TrendingUp, Wrench, type LucideIcon } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { AppTopBar } from '@/components/AppTopBar';
import { ListSearch } from '@/components/ListSearch';
import { tap } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { C, Pill, TONES, f } from '../../costs/formUi';
import { financeApi, type Expense } from '../../finance/financeApi';
import {
  Hero, HeroSegments, HeroStat, IconTile, MONO, Segments, Tag, addDaysYmd, categoryMeta, money, riyadhYmd, shadow, todayYmd, u,
} from '../../finance/financeUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Period = 'week' | 'month' | 'last_month' | 'year';
const PERIODS: [Period, string][] = [['week', '7 days'], ['month', 'This month'], ['last_month', 'Last month'], ['year', 'This year']];
type StatusTab = 'All' | 'Paid' | 'Pending';

function range(p: Period): { start: string; end: string } {
  const today = todayYmd();
  if (p === 'week') return { start: addDaysYmd(today, -6), end: today };
  if (p === 'month') return { start: `${today.slice(0, 8)}01`, end: today };
  if (p === 'year') return { start: `${today.slice(0, 5)}01-01`, end: today };
  const last = addDaysYmd(`${today.slice(0, 8)}01`, -1);
  return { start: `${last.slice(0, 8)}01`, end: last };
}

const dayLabel = (day: string) => {
  const today = todayYmd();
  if (day === today) return 'Today';
  if (day === addDaysYmd(today, -1)) return 'Yesterday';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

export const driverName = (d: Expense['driver']) => (d ? `${d.first_name ?? ''} ${d.last_name ?? ''}`.trim() || 'Driver' : '');

export default function ExpensesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<Period>('month');
  const [status, setStatus] = useState<StatusTab>('All');
  const [cat, setCat] = useState('All');
  const [search, setSearch] = useState('');
  const { start, end } = range(period);
  const q = { date_from: start, date_to: end };

  const list = useQuery({ queryKey: ['expenses', 'list', start, end], queryFn: () => financeApi.expenses(q) });
  const summary = useQuery({ queryKey: ['expenses', 'summary', start, end], queryFn: () => financeApi.expenseSummary(q) });

  const all = useMemo(() => list.data ?? [], [list.data]);
  const counts = { All: all.length, Paid: all.filter((e) => e.status !== 'Pending').length, Pending: all.filter((e) => e.status === 'Pending').length };
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [all]);

  const shown = useMemo(() => all.filter((e) => {
    if (status === 'Paid' && e.status === 'Pending') return false;
    if (status === 'Pending' && e.status !== 'Pending') return false;
    if (cat !== 'All' && e.category !== cat) return false;
    return matchesSearch(search, [e.ref_id, e.category, e.payee, e.description, e.vehicle?.plate_number, driverName(e.driver), e.trip?.ref_id]);
  }), [all, status, cat, search]);

  const byDay = useMemo(() => {
    const g = new Map<string, Expense[]>();
    for (const e of shown) { const d = riyadhYmd(e.expense_date); g.set(d, [...(g.get(d) ?? []), e]); }
    return [...g.entries()];
  }, [shown]);

  const s0 = summary.data;
  const total = s0?.total ?? all.reduce((a, e) => a + e.amount, 0);
  const prev = s0?.previous_total ?? null;
  const change = prev && prev > 0 ? Math.round(((total - prev) / prev) * 100) : null;
  const noReceipt = all.filter((e) => !e.receipt_url && e.status !== 'Pending').length;
  const loading = list.isLoading;
  const refresh = () => { list.refetch(); summary.refetch(); };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Expenses" />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 170 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={withRefreshHaptic(refresh)} />}
      >
        <Hero>
          <HeroSegments value={period} onChange={setPeriod} options={PERIODS} />
          <Text style={u.heroLabel}>Spent</Text>
          <View style={s.heroRow}>
            <Text style={[u.heroAmount, MONO]}>{loading ? '…' : money(total)}</Text>
            {change !== null ? (
              <View style={[s.change, { backgroundColor: change > 0 ? 'rgba(244,163,163,0.18)' : 'rgba(167,217,139,0.18)' }]}>
                {change > 0 ? <TrendingUp size={13} color="#F4A3A3" /> : <TrendingDown size={13} color="#A7D98B" />}
                <Text style={[s.changeText, { color: change > 0 ? '#F4A3A3' : '#A7D98B' }]}>{`${change > 0 ? '+' : ''}${change}%`}</Text>
              </View>
            ) : null}
          </View>
          {prev !== null ? <Text style={u.heroFoot}>{`${money(prev)} the period before`}</Text> : null}
          {cats.length ? (
            <>
              <View style={u.stack}>
                {cats.map(([c, v]) => <View key={c} style={{ flex: v / (total || 1), backgroundColor: TONES[categoryMeta(c).tone].fg }} />)}
              </View>
              <View style={u.legend}>
                {cats.slice(0, 4).map(([c, v]) => (
                  <View key={c} style={u.legendItem}>
                    <View style={[u.legendDot, { backgroundColor: TONES[categoryMeta(c).tone].fg }]} />
                    <Text style={u.legendText}>{`${categoryMeta(c).short} ${money(v, '').trim()}`}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <View style={u.heroStats}>
            <HeroStat label="Paid" value={money(s0?.paid ?? 0)} tone="good" />
            <HeroStat label={`Pending · ${s0?.pending_count ?? counts.Pending}`} value={money(s0?.pending ?? 0)} tone={(s0?.pending ?? 0) > 0 ? 'warn' : undefined} />
            <HeroStat label="On trips & trucks" value={money((s0?.linked.trip ?? 0) + (s0?.linked.vehicle ?? 0))} />
          </View>
        </Hero>

        {/* Everything spent is added from here (Costs merged in, 25 Nov): one tap per kind. */}
        <View style={s.adds}>
          <AddTile icon={CreditCard} tone="amber" label="Expense" onPress={() => router.push('/expense-add')} />
          <AddTile icon={Receipt} tone="blue" label="Truck cost" onPress={() => router.push('/cost-add')} />
          <AddTile icon={Wrench} tone="coral" label="Service" onPress={() => router.push('/maintenance-add')} />
          <AddTile icon={Fuel} tone="green" label="Fuel" onPress={() => router.push('/fuel-add')} />
        </View>

        {counts.Pending > 0 && status !== 'Pending' ? (
          <TouchableOpacity style={u.cue} onPress={() => { tap(); setStatus('Pending'); }} accessibilityRole="button">
            <Clock size={15} color={C.warn} />
            <Text style={u.cueText}>{`${counts.Pending} bill${counts.Pending === 1 ? '' : 's'} still to pay`}</Text>
            <ChevronRight size={16} color={C.warn} />
          </TouchableOpacity>
        ) : noReceipt > 0 ? (
          <View style={u.cue}><Paperclip size={15} color={C.warn} /><Text style={u.cueText}>{`${noReceipt} paid expense${noReceipt === 1 ? '' : 's'} with no receipt photo`}</Text></View>
        ) : null}

        <Segments<StatusTab>
          value={status}
          onChange={setStatus}
          options={(['All', 'Paid', 'Pending'] as StatusTab[]).map((k) => ({ value: k, label: `${k} · ${loading ? '–' : counts[k]}` }))}
        />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search payee, truck, driver, trip or EXP no." />

        {cats.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={f.pills}>
            <Pill text="All types" on={cat === 'All'} onPress={() => setCat('All')} />
            {cats.map(([c]) => <Pill key={c} text={categoryMeta(c).short} icon={categoryMeta(c).icon} on={cat === c} onPress={() => setCat(c)} />)}
          </ScrollView>
        ) : null}

        {loading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /></View>
        ) : list.isError ? (
          <EmptyState title="Couldn’t load expenses" subtitle="Check the connection and pull to try again." />
        ) : !shown.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><CreditCard size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{all.length ? 'Nothing matches' : 'No expenses in this period'}</Text>
            <Text style={u.emptyText}>{all.length ? 'Try another type, tab or search.' : 'Salaries, rent, tolls, fees and other costs you add show here, by day.'}</Text>
            {!all.length ? (
              <TouchableOpacity style={u.emptyBtn} onPress={() => { tap(); router.push('/expense-add'); }}><Plus size={16} color="#fff" /><Text style={u.emptyBtnText}>Add an expense</Text></TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <>
            <Text style={s.count}>{`${shown.length} ${shown.length === 1 ? 'expense' : 'expenses'}  ·  ${money(shown.reduce((a, e) => a + e.amount, 0))}`}</Text>
            {byDay.map(([day, rows]) => (
              <View key={day} style={{ gap: 8 }}>
                <View style={s.dayHead}>
                  <Text style={s.dayLabel}>{dayLabel(day)}</Text>
                  <Text style={[s.dayTotal, MONO]}>{money(rows.reduce((a, e) => a + e.amount, 0))}</Text>
                </View>
                <View style={s.group}>
                  {rows.map((e, i) => <ExpenseCard key={e.id} e={e} last={i === rows.length - 1} onPress={() => router.push({ pathname: '/expense-details', params: { id: e.id } })} />)}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function AddTile({ icon: Icon, tone, label, onPress }: { icon: LucideIcon; tone: keyof typeof TONES; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.add} activeOpacity={0.8} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`Add ${label.toLowerCase()}`}>
      <View style={[s.addIcon, { backgroundColor: TONES[tone].bg }]}>
        <Icon size={18} color={TONES[tone].fg} strokeWidth={2.3} />
        <View style={s.addPlus}><Plus size={9} color="#fff" strokeWidth={3.4} /></View>
      </View>
      <Text style={s.addText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

function ExpenseCard({ e, last, onPress }: { e: Expense; last: boolean; onPress: () => void }) {
  const k = categoryMeta(e.category);
  const driver = driverName(e.driver);
  return (
    <TouchableOpacity style={[s.card, !last && s.cardLine]} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${e.category} ${money(e.amount)}`}>
      <IconTile icon={k.icon} tone={k.tone} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={s.cardTitle} numberOfLines={1}>{e.payee || e.description || e.category}</Text>
        <View style={s.meta}>
          {e.trip ? (
            <View style={s.chip}><RouteIcon size={11} color={C.text} /><Text style={s.chipText}>{e.trip.ref_id ?? 'Trip'}</Text></View>
          ) : null}
          {e.vehicle ? (
            <View style={s.chip}><Face kind="truck" name={e.vehicle.plate_number} size={13} /><Text style={s.chipText}>{e.vehicle.plate_number}</Text></View>
          ) : null}
          {driver && !e.trip ? <View style={s.chip}><Text style={s.chipText}>{driver}</Text></View> : null}
          {!e.trip && !e.vehicle && !driver ? <Text style={s.metaText}>Company</Text> : null}
          <Text style={s.metaText}>{k.short}</Text>
          {e.status === 'Pending' ? <Tag text="Pending" tone="warn" /> : null}
          {!e.receipt_url && e.status !== 'Pending' ? <Paperclip size={12} color={C.faint} /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[s.amount, MONO]}>{e.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
        {e.ref_id ? <Text style={s.ref}>{e.ref_id}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  adds: { flexDirection: 'row', gap: 8 },
  add: { flex: 1, alignItems: 'center', gap: 6, backgroundColor: '#fff', borderRadius: 16, paddingVertical: 12, ...shadow },
  addIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  addPlus: { position: 'absolute', right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  addText: { fontSize: 12.5, fontWeight: '700', color: C.ink },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  changeText: { fontSize: 12, fontWeight: '800' },
  count: { fontSize: 12.5, fontWeight: '700', color: C.sub, paddingHorizontal: 4, marginBottom: -6 },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  dayLabel: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
  group: { backgroundColor: '#fff', borderRadius: 18, ...shadow },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  cardLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  cardTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaText: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  chipText: { fontSize: 12, fontWeight: '800', color: C.text },
  amount: { fontSize: 16, fontWeight: '800', color: C.ink },
  ref: { fontSize: 11, fontWeight: '600', color: C.faint },
});
