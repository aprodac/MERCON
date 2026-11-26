/**
 * Route: /advance-new?party=Employee&id=… — a new advance (owner, 25 Nov). Who it is with (driver,
 * supplier or customer — big tiles), who, how much and when, and the bank / cash account the money
 * left or came into. Given to a driver or supplier, received from a customer — the usual way round,
 * one tap to flip. A driver's advance comes off their next trip pay (Driver pay).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Banknote, Calendar, HandCoins, Landmark, StickyNote, UserRound } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '@/lib/operator';
import { DriverAvatar } from '../drivers/components/DriverAvatar';
import { initialsOf, niceName, tap } from '../trips/create/components/ui';
import { DateField, MONO, money, shadow, todayYmd } from '../finance/financeUi';
import { C, FormHeader, Label, NumField, PickField, SaveBar, Section, TextField, TileChoice } from '../costs/formUi';
import { customersApi } from '../customers/api/customersApi';
import { payablesApi } from '../payables/payablesApi';
import { driverPayApi, type Direction, type PartyType } from './driverPayApi';
import { PARTY } from './AdvancesScreen';

const USUAL: Record<PartyType, Direction> = { Employee: 'Paid', Provider: 'Paid', Customer: 'Received' };

export default function AdvanceFormScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ party?: string; id?: string }>();
  const [type, setType] = useState<PartyType>((['Employee', 'Provider', 'Customer'] as const).find((x) => x === p.party) ?? 'Employee');
  const [who, setWho] = useState(p.id ?? '');
  const [dir, setDir] = useState<Direction>(USUAL[type]);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [accountState, setAccount] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const drivers = useQuery({ queryKey: ['drivers', 'lookup'], queryFn: () => operatorService.driversLookup(), enabled: type === 'Employee', staleTime: 60_000 });
  const suppliers = useQuery({ queryKey: ['suppliers', 'list'], queryFn: payablesApi.suppliers, enabled: type === 'Provider', staleTime: 60_000 });
  const customers = useQuery({ queryKey: ['customers', 'pick'], queryFn: () => customersApi.getCustomers({ per_page: 500 }), enabled: type === 'Customer', staleTime: 60_000 });
  const banks = useQuery({ queryKey: ['bank-accounts', 'list'], queryFn: payablesApi.banks });
  const accounts = useMemo(() => [...(banks.data ?? [])].sort((a, b) => Number(b.is_cash) - Number(a.is_cash)), [banks.data]);
  const account = accountState || accounts[0]?.accountId || '';

  const pickType = (t: PartyType) => { setType(t); setWho(''); setDir(USUAL[t]); };
  const options = type === 'Employee'
    ? (drivers.data ?? []).map((d) => { const n = niceName(`${d.first_name ?? ''} ${d.last_name ?? ''}`); return { value: d.id, label: n, sub: d.phone_primary ?? undefined, leading: <DriverAvatar initials={initialsOf(n)} avatarUrl={d.avatar_url ?? d.photo_url ?? null} size={30} /> }; })
    : type === 'Provider'
      ? (suppliers.data ?? []).map((x) => ({ value: x.id, label: x.name }))
      : (customers.data?.data ?? []).map((x: any) => ({ value: x.id, label: niceName(x.name) }));
  const whoName = options.find((o) => o.value === who)?.label ?? null;

  const A = Number(amount) || 0;
  const problem = !who ? `Choose the ${PARTY[type].label.toLowerCase()}` : !(A > 0) ? 'Enter the amount' : !account ? (accounts.length ? 'Choose the account' : 'Add a bank or cash account on the web first') : null;

  const save = async () => {
    setTried(true);
    if (problem || busy) return;
    setBusy(true);
    try {
      const a = await driverPayApi.createAdvance({ party_type: type, party_id: who, direction: dir, amount: A, advance_date: day, accountId: account, memo: memo.trim() || null });
      ['advances', 'driver-pay', 'bank-accounts'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      router.replace({ pathname: '/advances', params: { saved: a.ref_id ?? '1' } });
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const given = dir === 'Paid';
  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <FormHeader title="New advance" sub={whoName ? `${given ? 'To' : 'From'} ${whoName}` : null} onBack={() => (router.canGoBack() ? router.back() : router.replace('/advances'))} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Section icon={UserRound} tone="green" title="Who">
            <TileChoice<PartyType>
              value={type}
              onChange={pickType}
              options={(['Employee', 'Provider', 'Customer'] as PartyType[]).map((t) => ({ value: t, label: PARTY[t].label, icon: PARTY[t].icon, tone: PARTY[t].tone }))}
            />
            <PickField label={PARTY[type].label} value={who} onChange={setWho} options={options} placeholder={`Choose a ${PARTY[type].label.toLowerCase()}`} title={`Advance ${given ? 'to' : 'from'}…`} />
            {tried && !who ? <Text style={s.warn}>{`Choose the ${PARTY[type].label.toLowerCase()}`}</Text> : null}
          </Section>

          <Section icon={HandCoins} tone="amber" title="Amount">
            <View style={s.dirRow}>
              {(['Paid', 'Received'] as Direction[]).map((d) => {
                const on = dir === d;
                const Icon = d === 'Paid' ? ArrowUpRight : ArrowDownLeft;
                return (
                  <TouchableOpacity key={d} style={[s.dir, on && (d === 'Paid' ? s.dirGiven : s.dirGot)]} onPress={() => { tap(); setDir(d); }} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Icon size={16} color={on ? '#fff' : C.sub} strokeWidth={2.6} />
                    <Text style={[s.dirText, on && { color: '#fff' }]}>{d === 'Paid' ? 'We gave' : 'We received'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <NumField label="Amount" value={amount} onChange={setAmount} prefix="SAR" big warn={tried && !(A > 0) ? 'Enter the amount' : null} />
            <DateField label="Date" value={day} onChange={setDay} />
          </Section>

          <Section icon={Landmark} tone="blue" title={given ? 'Paid from' : 'Paid into'}>
            {accounts.length ? (
              <View style={{ gap: 8 }}>
                {accounts.map((b) => {
                  const on = b.accountId === account;
                  const Icon = b.is_cash ? Banknote : Landmark;
                  return (
                    <TouchableOpacity key={b.id} style={[s.acc, on && s.accOn]} onPress={() => { tap(); setAccount(b.accountId); }} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                      <Icon size={17} color={on ? '#fff' : C.sub} />
                      <Text style={[s.accName, on && { color: '#fff' }]} numberOfLines={1}>{b.name}</Text>
                      <Text style={[s.accBal, MONO, on && { color: 'rgba(255,255,255,0.75)' }]}>{money(b.book_balance)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : <Label>No bank or cash account yet — add one on the web.</Label>}
          </Section>

          <Section icon={StickyNote} tone="gray" title="Note">
            <TextField label="" value={memo} onChange={setMemo} placeholder="e.g. Diesel for Jeddah run" />
          </Section>
          {type === 'Employee' && given ? (
            <View style={s.hintRow}><Calendar size={14} color={C.sub} /><Text style={s.hint}>Comes off this driver’s next trip pay.</Text></View>
          ) : null}
        </ScrollView>
        <SaveBar
          primary={busy ? 'Saving…' : `${given ? 'Give' : 'Record'} ${A > 0 ? money(A) : 'advance'}`}
          onPrimary={save}
          busy={busy}
          disabled={busy}
          note={tried ? problem : null}
          figures={whoName ? [{ label: given ? 'To' : 'From', value: whoName }, { label: 'Amount', value: A > 0 ? money(A) : '—' }] : undefined}
        />
      </KeyboardAvoidingView>
      <Toast visible={Boolean(toast)} message={toast ?? ''} type="error" onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 14, gap: 14, paddingBottom: 40 },
  warn: { fontSize: 12.5, fontWeight: '700', color: C.bad },
  dirRow: { flexDirection: 'row', gap: 8 },
  dir: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 14, backgroundColor: C.field },
  dirGiven: { backgroundColor: '#B4690E' },
  dirGot: { backgroundColor: '#3B6D11' },
  dirText: { fontSize: 14, fontWeight: '800', color: C.sub },
  acc: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 12, borderWidth: 1.5, borderColor: C.line, ...shadow },
  accOn: { backgroundColor: C.ink, borderColor: C.ink },
  accName: { flex: 1, fontSize: 14.5, fontWeight: '700', color: C.ink },
  accBal: { fontSize: 13, fontWeight: '700', color: C.sub },
  hintRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  hint: { fontSize: 12.5, fontWeight: '600', color: C.sub },
});
