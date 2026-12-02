/**
 * Bank & cash, read on the phone with one action (move money):
 *   /bank          every bank and cash account: total on the books, each account's balance with
 *                  a 13-week balance line, money in / out this month, entries not reconciled yet.
 *   /bank-account  one account: balance and its line, then the entries newest first (in green,
 *                  out in ink) with the balance after each; In / Out filter and search.
 *   /bank-transfer move money between two of our accounts (e.g. bank → petty cash), with bank
 *                  charges if any; posted as a contra entry, the same as the web.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path, Circle } from 'react-native-svg';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, ChevronRight, Landmark, Wallet } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { ListSearch } from '@/components/ListSearch';
import { FilterChips } from '@/components/FilterChips';
import { tap, type PickerOption } from '../trips/create/components/ui';
import { C, FormHeader, NumField, PickField, SaveBar, Section, TextField, f, sar } from '../costs/formUi';
import { Card, DateField, Hero, HeroStat, MONO, money, shadow, todayYmd, u, ymdText } from '../finance/financeUi';
import { payablesApi, type BankAccount, type BankTxn } from './payablesApi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

/* ───────── A small balance line (13 weekly points) ───────── */

function Sparkline({ points, width, height = 36, color = '#2a78d6' }: { points: number[]; width: number; height?: number; color?: string }) {
  if (points.length < 2 || width <= 0) return <View style={{ height }} />;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const x = (i: number) => (i / (points.length - 1)) * (width - 6) + 3;
  const y = (v: number) => (hi === lo ? height / 2 : 3 + (1 - (v - lo) / (hi - lo)) * (height - 6));
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={x(points.length - 1)} cy={y(points[points.length - 1])} r={3.5} fill={color} />
    </Svg>
  );
}

function Line13({ a, color }: { a: BankAccount; color?: string }) {
  const [w, setW] = useState(0);
  return <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}><Sparkline points={a.balance_series.map((p) => p.balance)} width={w} color={color} /></View>;
}

/* ───────── /bank ───────── */

export function BankListScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['banks', 'list'], queryFn: () => payablesApi.banks() });
  const rows = q.data ?? [];
  const total = rows.reduce((a, b) => a + b.book_balance, 0);
  const inM = rows.reduce((a, b) => a + b.month_in, 0);
  const outM = rows.reduce((a, b) => a + b.month_out, 0);
  const banks = rows.filter((a) => !a.is_cash).sort((a, b) => b.book_balance - a.book_balance);
  const cash = rows.filter((a) => a.is_cash).sort((a, b) => b.book_balance - a.book_balance);

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Bank & cash" actions={rows.length >= 2 ? [{ icon: ArrowLeftRight, label: 'Move money', onPress: () => router.push('/bank-transfer') }] : []} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 170 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        <Hero>
          <Text style={u.heroLabel}>Money on the books</Text>
          <Text style={[u.heroAmount, MONO]}>{q.data ? money(total) : '…'}</Text>
          <Text style={u.heroFoot}>{q.data ? `${banks.length} bank account${banks.length === 1 ? '' : 's'} · ${cash.length} cash` : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label="In this month" value={money(inM)} tone="good" />
            <HeroStat label="Out this month" value={money(outM)} />
            <HeroStat label="Net" value={money(inM - outM)} tone={inM - outM < 0 ? 'bad' : 'good'} />
          </View>
        </Hero>

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={120} radius={18} /><SkeletonBlock height={120} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load the accounts" subtitle={(q.error as Error)?.message ?? 'Pull to try again.'} />
        ) : !rows.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><Landmark size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>No bank or cash accounts yet</Text>
            <Text style={u.emptyText}>Add them on the web under Finance → Bank accounts; they show here with their balances.</Text>
          </View>
        ) : (
          [['Bank accounts', banks], ['Cash', cash]].filter(([, l]) => (l as BankAccount[]).length).map(([title, list]) => (
            <View key={title as string} style={{ gap: 10 }}>
              <Text style={s.groupTitle}>{title as string}</Text>
              {(list as BankAccount[]).map((a) => (
                <TouchableOpacity key={a.id} style={s.card} activeOpacity={0.8} onPress={() => { tap(); router.push({ pathname: '/bank-account', params: { id: a.id } }); }} accessibilityRole="button" accessibilityLabel={`${a.name}, balance SAR ${sar(a.book_balance, 0)}`}>
                  <View style={s.cardTop}>
                    <View style={[s.icon, { backgroundColor: a.is_cash ? '#EAF3DE' : '#E6F1FB' }]}>{a.is_cash ? <Banknote size={18} color="#3B6D11" /> : <Landmark size={18} color="#185FA5" />}</View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.name} numberOfLines={1}>{a.name}</Text>
                      <Text style={s.sub} numberOfLines={1}>{[a.bank_name && a.bank_name !== a.name ? a.bank_name : null, a.account_number ? `•••• ${a.account_number.slice(-4)}` : null, a.is_cash ? 'Cash' : null].filter(Boolean).join(' · ') || 'Bank account'}</Text>
                    </View>
                    <Text style={[s.balance, MONO, a.book_balance < 0 && { color: C.bad }]}>{money(a.book_balance)}</Text>
                  </View>
                  <Line13 a={a} color={a.book_balance < 0 ? '#e34948' : '#3E3C3D'} />
                  <View style={s.cardFoot}>
                    <View style={s.flow}><ArrowDownLeft size={13} color={C.ok} /><Text style={[s.flowText, MONO]}>{sar(a.month_in, 0)}</Text></View>
                    <View style={s.flow}><ArrowUpRight size={13} color={C.sub} /><Text style={[s.flowText, MONO]}>{sar(a.month_out, 0)}</Text></View>
                    <Text style={s.footNote} numberOfLines={1}>{a.unreconciled_count ? `${a.unreconciled_count} not reconciled` : 'All reconciled'}</Text>
                    <ChevronRight size={15} color={C.faint} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ))
        )}
        {rows.length ? <Text style={s.note}>13-week balance line · this month’s money in and out · reconcile on the web.</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/* ───────── /bank-account ───────── */

type Dir = 'all' | 'in' | 'out';

export function BankAccountScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [dir, setDir] = useState<Dir>('all');
  const [search, setSearch] = useState('');
  const acc = useQuery({ queryKey: ['banks', 'one', id], queryFn: () => payablesApi.bank(String(id)), enabled: !!id });
  const tx = useQuery({ queryKey: ['banks', 'txns', id], queryFn: () => payablesApi.transactions(String(id)), enabled: !!id });
  const a = acc.data;
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (tx.data?.rows ?? []).filter((r) => (dir === 'all' || (dir === 'in' ? r.money_in > 0 : r.money_out > 0))
      && (!t || [r.description, r.ref, r.source_type].filter(Boolean).join(' ').toLowerCase().includes(t)));
  }, [tx.data, dir, search]);
  // Newest first, grouped by day.
  const days = useMemo(() => {
    const m = new Map<string, BankTxn[]>();
    for (const r of rows) m.set(r.date, [...(m.get(r.date) ?? []), r]);
    return [...m.entries()];
  }, [rows]);

  return (
    <SafeAreaView style={[s.page, { backgroundColor: '#fff' }]} edges={['top']}>
      <FormHeader title={a?.name ?? 'Account'} sub={a ? (a.is_cash ? 'Cash' : [a.bank_name, a.iban].filter(Boolean).join(' · ') || 'Bank account') : null} onBack={() => router.back()} />
      <ScrollView style={{ backgroundColor: C.page }} contentContainerStyle={[s.body, { paddingTop: 12, paddingBottom: 60 }]} refreshControl={<RefreshControl refreshing={tx.isRefetching} onRefresh={withRefreshHaptic(() => { acc.refetch(); tx.refetch(); })} />}>
        {a ? (
          <Card style={{ gap: 8 }}>
            <Text style={s.sub}>Balance on the books</Text>
            <Text style={[s.big, MONO, a.book_balance < 0 && { color: C.bad }]}>{money(a.book_balance, 'SAR', 2)}</Text>
            <Line13 a={a} color={a.book_balance < 0 ? '#e34948' : '#3E3C3D'} />
            <View style={s.stats}>
              <Stat label="In this month" value={sar(a.month_in, 0)} good />
              <Stat label="Out this month" value={sar(a.month_out, 0)} />
              <Stat label="Not reconciled" value={String(a.unreconciled_count)} />
            </View>
          </Card>
        ) : <SkeletonBlock height={160} radius={18} />}

        <FilterChips<Dir> value={dir} onChange={setDir} items={[{ key: 'all', label: 'All' }, { key: 'in', label: 'Money in', dot: C.ok }, { key: 'out', label: 'Money out', dot: C.sub }]} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search description or entry no." />

        {tx.isLoading ? <SkeletonBlock height={200} radius={18} /> : !days.length ? (
          <Text style={s.note}>{search || dir !== 'all' ? 'Nothing matches.' : 'No entries in this account yet.'}</Text>
        ) : days.map(([day, list]) => (
          <View key={day} style={{ gap: 6 }}>
            <Text style={s.dayHead}>{ymdText(day)}</Text>
            <Card>
              {list.map((r, i) => {
                const inn = r.money_in > 0;
                return (
                  <View key={r.line_id} style={[s.txn, i > 0 && s.txnLine]}>
                    <View style={[s.txnIcon, { backgroundColor: inn ? C.okSoft : C.field }]}>{inn ? <ArrowDownLeft size={15} color={C.ok} /> : <ArrowUpRight size={15} color={C.ink} />}</View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.txnDesc} numberOfLines={2}>{r.description || r.source_type || 'Entry'}</Text>
                      <Text style={s.txnSub} numberOfLines={1}>{[r.ref, r.source_type, r.reconciled ? 'Reconciled' : null].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.txnAmt, MONO, inn && { color: C.ok }]}>{`${inn ? '+' : '−'}${sar(inn ? r.money_in : r.money_out)}`}</Text>
                      <Text style={[s.txnSub, MONO]}>{sar(r.running_balance)}</Text>
                    </View>
                  </View>
                );
              })}
            </Card>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={[s.statValue, MONO, good && { color: C.ok }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

/* ───────── /bank-transfer ───────── */

export function BankTransferScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['banks', 'list'], queryFn: () => payablesApi.banks() });
  const rows = q.data ?? [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [memo, setMemo] = useState('');
  const [ref, setRef] = useState('');
  const [charges, setCharges] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const fromA = rows.find((a) => a.accountId === from) ?? null;
  const toA = rows.find((a) => a.accountId === to) ?? null;
  const A = Number(amount);
  const ch = Number(charges) || 0;
  const options = (exclude: string): PickerOption[] => rows.filter((a) => a.accountId !== exclude).map((a) => ({ value: a.accountId, label: a.name, sub: `${a.is_cash ? 'Cash' : 'Bank'} · SAR ${sar(a.book_balance, 0)}` }));
  const problems = [
    !from && 'Choose where the money comes from',
    !to && 'Choose where it goes',
    from && to && from === to && 'Pick two different accounts',
    !(A > 0) && 'Enter the amount',
  ].filter(Boolean) as string[];
  const short = fromA && A + ch > fromA.book_balance + 0.001;

  const save = async () => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      await payablesApi.transfer({
        fromAccountId: from, toAccountId: to, amount: A, date: `${day}T12:00:00+03:00`,
        memo: memo.trim() || `Transfer ${fromA?.name ?? ''} → ${toA?.name ?? ''}`.trim(), reference: ref.trim() || null,
        charges_amount: ch > 0 ? ch : null, charges_account_id: ch > 0 ? from : null,
      });
      qc.invalidateQueries({ queryKey: ['banks'] });
      qc.invalidateQueries({ queryKey: ['fin'] });
      setToast({ text: `Moved SAR ${sar(A)} to ${toA?.name ?? ''}` });
      setTimeout(() => router.back(), 600);
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[s.page, { backgroundColor: '#fff' }]} edges={['top']}>
      <FormHeader title="Move money" sub="Between our own bank and cash accounts" onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.page }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingTop: 12, paddingBottom: 200 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <Section icon={ArrowLeftRight} tone="blue" title="From → to">
            <PickField label="From" title="Take the money from" value={from} onChange={setFrom} options={options(to)} placeholder={q.isLoading ? 'Loading…' : 'Choose an account'} />
            <TouchableOpacity style={s.swap} onPress={() => { tap(); setFrom(to); setTo(from); }} disabled={!from && !to} accessibilityRole="button" accessibilityLabel="Swap accounts">
              <ArrowLeftRight size={15} color={C.brand} /><Text style={f.link}>Swap</Text>
            </TouchableOpacity>
            <PickField label="To" title="Put it in" value={to} onChange={setTo} options={options(from)} placeholder="Choose an account" />
          </Section>
          <Section icon={Wallet} tone="green" title="How much">
            <NumField label="Amount" value={amount} onChange={setAmount} prefix="SAR" big />
            <DateField label="Date" value={day} onChange={setDay} />
            <NumField label="Bank charges (optional)" value={charges} onChange={setCharges} prefix="SAR" hint="Taken from the same account as the transfer" />
            {short ? <Text style={[f.hint, { color: C.warn }]}>{`${fromA?.name} has SAR ${sar(fromA?.book_balance ?? 0)} on the books — less than this.`}</Text> : null}
          </Section>
          <Section icon={Landmark} tone="gray" title="Note">
            <TextField label="What it's for" value={memo} onChange={setMemo} placeholder="e.g. Petty cash top-up" />
            <TextField label="Reference" value={ref} onChange={setRef} placeholder="Transfer no. (optional)" />
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar
        primary="Move money"
        onPrimary={save}
        busy={busy}
        disabled={problems.length > 0}
        note={problems.join(' · ') || null}
        figures={[{ label: 'Amount', value: A > 0 ? sar(A, 0) : '—' }, { label: 'From', value: fromA?.name ?? '—' }, { label: 'To', value: toA?.name ?? '—' }]}
        pill={{ text: ch > 0 ? `+ ${sar(ch, 0)} fees` : 'Transfer', tone: 'none' }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  groupTitle: { fontSize: 13, fontWeight: '800', color: C.sub, letterSpacing: 0.2, textTransform: 'uppercase', paddingHorizontal: 4, marginBottom: -4 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15.5, fontWeight: '800', color: C.ink },
  sub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  balance: { fontSize: 17, fontWeight: '800', color: C.ink },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flowText: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  footNote: { flex: 1, textAlign: 'right', fontSize: 12, fontWeight: '600', color: C.faint },
  note: { fontSize: 12, color: C.faint, textAlign: 'center', paddingHorizontal: 12 },
  big: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5 },
  stats: { flexDirection: 'row', gap: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  statLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  statValue: { fontSize: 15, fontWeight: '800', color: C.ink, marginTop: 2 },
  dayHead: { fontSize: 12.5, fontWeight: '800', color: C.sub, paddingHorizontal: 6 },
  txn: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  txnLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  txnIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  txnDesc: { fontSize: 14, fontWeight: '700', color: C.ink },
  txnSub: { fontSize: 12, fontWeight: '600', color: C.sub, marginTop: 1 },
  txnAmt: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  swap: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 2 },
});
