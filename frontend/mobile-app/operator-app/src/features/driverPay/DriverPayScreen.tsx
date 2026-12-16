/**
 * Route: /driver-pay — what drivers are owed for trips, and paying them (owner, 25 Nov: the web's
 * Finance → Driver pay on the phone, "great UI/UX"). A dark card with the total owed; Owed — one row
 * per driver: trips, how long the oldest has waited, advances to take back, the amount and Pay; Paid —
 * settlements by month, tap for the trips and Void. Pay opens a sheet: the trips (all ticked), the
 * driver's open advances taken back oldest first, the bank / cash account, and the net to hand over.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Modal, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, Banknote, Check, Clock, Landmark, Route as RouteIcon, Wallet, X } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { DriverAvatar } from '../drivers/components/DriverAvatar';
import { initialsOf, niceName, tap } from '../trips/create/components/ui';
import { Hero, HeroStat, MONO, Segments, Tag, DateField, money, shadow, todayYmd, u, ymdText, daysBetween } from '../finance/financeUi';
import { C, ConfirmSheet, Label, NumField, PickField, SaveBar, f } from '../costs/formUi';
import { payablesApi } from '../payables/payablesApi';
import { driverPayApi, settleTotals, suggestPayAccount, suggestRecovery, type OwedRow, type Settlement } from './driverPayApi';

type Tab = 'owed' | 'paid';
const amt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function DriverPayScreen() {
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ driver?: string }>();
  const [tab, setTab] = useState<Tab>('owed');
  const [paying, setPaying] = useState<OwedRow | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const owed = useQuery({ queryKey: ['driver-pay', 'owed'], queryFn: driverPayApi.owed });
  const paid = useQuery({ queryKey: ['driver-pay', 'settlements'], queryFn: () => driverPayApi.settlements() });
  const rows = useMemo(() => owed.data ?? [], [owed.data]);
  const settlements = useMemo(() => paid.data ?? [], [paid.data]);

  // Opened from a driver's page (?driver=): straight into paying them, once.
  const [autoDone, setAutoDone] = useState(false);
  const auto = !autoDone && p.driver ? rows.find((x) => x.driver_id === p.driver) ?? null : null;
  const payingRow = paying ?? auto;
  const closePay = () => { setPaying(null); setAutoDone(true); };

  const total = rows.reduce((t, r) => t + r.owed, 0);
  const advances = rows.reduce((t, r) => t + r.open_advances, 0);
  const trips = rows.reduce((t, r) => t + r.trips, 0);
  const oldest = rows.reduce<string | null>((o, r) => (!o || r.oldest < o ? r.oldest : o), null);
  const month = todayYmd().slice(0, 7);
  const paidMonth = settlements.filter((s) => s.status === 'Paid' && s.paid_date.slice(0, 7) === month).reduce((t, s) => t + s.net, 0);

  const byMonth = useMemo(() => {
    const g = new Map<string, Settlement[]>();
    for (const s of settlements) { const k = s.paid_date.slice(0, 7); g.set(k, [...(g.get(k) ?? []), s]); }
    return [...g.entries()];
  }, [settlements]);

  const refresh = () => { owed.refetch(); paid.refetch(); };
  const loading = tab === 'owed' ? owed.isLoading : paid.isLoading;
  const failed = tab === 'owed' ? owed.isError : paid.isError;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Driver pay" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} refreshControl={<RefreshControl refreshing={owed.isRefetching || paid.isRefetching} onRefresh={refresh} tintColor={C.brand} />}>
        <Hero>
          <Text style={u.heroLabel}>Owed to drivers</Text>
          <Text style={[u.heroAmount, MONO]}>{owed.isLoading ? '…' : money(total)}</Text>
          <Text style={u.heroFoot}>
            {rows.length ? `${rows.length} driver${rows.length === 1 ? '' : 's'}  ·  ${trips} trips${oldest ? `  ·  oldest ${daysBetween(oldest.slice(0, 10), todayYmd())} d` : ''}` : 'Nobody is waiting'}
          </Text>
          <View style={u.heroStats}>
            <HeroStat label="Advances out" value={money(advances)} tone={advances > 0 ? 'warn' : undefined} />
            <HeroStat label="Paid this month" value={money(paidMonth)} tone={paidMonth > 0 ? 'good' : undefined} />
          </View>
        </Hero>

        <Segments<Tab>
          value={tab}
          onChange={setTab}
          options={[{ value: 'owed', label: `Owed · ${owed.isLoading ? '–' : rows.length}` }, { value: 'paid', label: `Paid · ${paid.isLoading ? '–' : settlements.filter((x) => x.status === 'Paid').length}` }]}
        />

        {loading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={72} radius={18} /><SkeletonBlock height={72} radius={18} /><SkeletonBlock height={72} radius={18} /></View>
        ) : failed ? (
          <EmptyState title="Couldn’t load driver pay" subtitle="Check the connection and pull to try again." Icon={Wallet} />
        ) : tab === 'owed' ? (
          rows.length ? (
            <View style={s.group}>
              {rows.map((r, i) => <OwedLine key={r.driver_id} r={r} last={i === rows.length - 1} onPay={() => { tap(); setPaying(r); }} />)}
            </View>
          ) : <EmptyState title="All drivers are paid" subtitle="Trip pay shows here once a trip with driver pay is delivered." Icon={Check} />
        ) : settlements.length ? (
          byMonth.map(([m, list]) => (
            <View key={m} style={{ gap: 8 }}>
              <View style={s.dayHead}>
                <Text style={s.dayLabel}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Text>
                <Text style={[s.dayTotal, MONO]}>{money(list.filter((x) => x.status === 'Paid').reduce((t, x) => t + x.net, 0))}</Text>
              </View>
              <View style={s.group}>
                {list.map((x, i) => <PaidLine key={x.id} x={x} last={i === list.length - 1} onPress={() => { tap(); setViewId(x.id); }} />)}
              </View>
            </View>
          ))
        ) : <EmptyState title="No payments yet" subtitle="Drivers you pay from Owed show here." Icon={Wallet} />}
      </ScrollView>

      {payingRow ? (
        <PaySheet
          row={payingRow}
          onClose={closePay}
          onPaid={(text) => { closePay(); setToast({ text }); refresh(); }}
          onError={(text) => setToast({ text, error: true })}
        />
      ) : null}
      {viewId ? (
        <SettlementSheet id={viewId} onClose={() => setViewId(null)} onVoided={(text) => { setViewId(null); setToast({ text }); refresh(); }} onError={(text) => setToast({ text, error: true })} />
      ) : null}
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function OwedLine({ r, last, onPay }: { r: OwedRow; last: boolean; onPay: () => void }) {
  const name = niceName(r.driver_name);
  const wait = daysBetween(r.oldest.slice(0, 10), todayYmd());
  const waitTone = wait > 30 ? 'bad' : wait > 14 ? 'warn' : null;
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.75} onPress={onPay} accessibilityRole="button" accessibilityLabel={`${name}, owed ${money(r.owed)}. Pay`}>
      <DriverAvatar initials={initialsOf(name)} avatarUrl={null} size={42} />
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{name}</Text>
        <View style={s.chips}>
          <View style={s.chip}><RouteIcon size={11} color={C.sub} strokeWidth={2.4} /><Text style={s.chipText}>{r.trips}</Text></View>
          <View style={[s.chip, waitTone === 'bad' && { backgroundColor: C.badSoft }, waitTone === 'warn' && { backgroundColor: C.warnSoft }]}>
            <Clock size={11} color={waitTone === 'bad' ? C.bad : waitTone === 'warn' ? C.warn : C.sub} strokeWidth={2.4} />
            <Text style={[s.chipText, waitTone === 'bad' && { color: C.bad }, waitTone === 'warn' && { color: C.warn }]}>{`${wait} d`}</Text>
          </View>
          {r.open_advances > 0 ? (
            <View style={[s.chip, { backgroundColor: '#FAEEDA' }]}><ArrowDownLeft size={11} color="#854F0B" strokeWidth={2.4} /><Text style={[s.chipText, { color: '#854F0B' }]}>{money(r.open_advances, '').trim()}</Text></View>
          ) : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={[s.amount, MONO]}>{amt(r.owed)}</Text>
        <View style={s.payPill}><Text style={s.payPillText}>Pay</Text></View>
      </View>
    </TouchableOpacity>
  );
}

function PaidLine({ x, last, onPress }: { x: Settlement; last: boolean; onPress: () => void }) {
  const name = niceName(x.driver_name);
  const voided = x.status === 'Voided';
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.75} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}, ${money(x.net)}${voided ? ', voided' : ''}`}>
      <DriverAvatar initials={initialsOf(name)} avatarUrl={null} size={38} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[s.rowTitle, voided && s.struck]} numberOfLines={1}>{name}</Text>
        <View style={s.chips}>
          <Text style={s.meta}>{ymdText(x.paid_date.slice(0, 10), false)}</Text>
          <View style={s.chip}><RouteIcon size={11} color={C.sub} strokeWidth={2.4} /><Text style={s.chipText}>{x.trips}</Text></View>
          {x.deducted > 0 ? <View style={[s.chip, { backgroundColor: '#FAEEDA' }]}><ArrowDownLeft size={11} color="#854F0B" strokeWidth={2.4} /><Text style={[s.chipText, { color: '#854F0B' }]}>{money(x.deducted, '').trim()}</Text></View> : null}
          {voided ? <Tag text="Voided" tone="muted" /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[s.amount, MONO, voided && s.struck]}>{amt(x.net)}</Text>
        {x.ref_id ? <Text style={s.ref}>{x.ref_id}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

/** Pay one driver: the trips, advances to take back, the account it comes from, the net. */
function PaySheet({ row, onClose, onPaid, onError }: { row: OwedRow; onClose: () => void; onPaid: (text: string) => void; onError: (text: string) => void }) {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const payable = useQuery({ queryKey: ['driver-pay', 'payable', row.driver_id], queryFn: () => driverPayApi.payable(row.driver_id) });
  const banks = useQuery({ queryKey: ['bank-accounts', 'list'], queryFn: payablesApi.banks });
  const accounts = useQuery({ queryKey: ['accounts', 'expense'], queryFn: payablesApi.expenseAccounts });
  const key = (t: { tripId: string; role: string }) => `${t.tripId}:${t.role}`;
  // null / '' = not changed yet: every trip ticked, advances taken back oldest first, the first
  // (cash) account, the suggested expense account — derived, so no state is set from an effect.
  const [pickedState, setPicked] = useState<Set<string> | null>(null);
  const [takeState, setTake] = useState<Record<string, string> | null>(null);
  const [fromState, setFrom] = useState('');
  const [payAccState, setPayAcc] = useState('');
  const [day, setDay] = useState(todayYmd());
  // Pay for a period only (TestFlight 15 Dec: "Select date range"): trips outside it are left owed.
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [busy, setBusy] = useState(false);
  // Shown in the sheet itself: a toast would sit behind it.
  const [err, setErr] = useState<string | null>(null);
  const d = payable.data;

  const inRange = (t: { day: string }) => (!rangeFrom || t.day.slice(0, 10) >= rangeFrom) && (!rangeTo || t.day.slice(0, 10) <= rangeTo);
  const shown = (d?.trips ?? []).filter(inRange);
  const shownKeys = shown.map(key).join(',');
  const picked = pickedState ?? new Set(shownKeys ? shownKeys.split(',') : []);
  const setRange = (from: string, to: string) => {
    // A new period ticks every trip in it again.
    setRangeFrom(from);
    setRangeTo(to);
    setPicked(null);
  };
  const take = ((): Record<string, string> => {
    if (takeState) return takeState;
    if (!d) return {};
    const rec = suggestRecovery(d.trips.filter((x) => picked.has(key(x))).reduce((t, x) => t + x.amount, 0), d.advances);
    return Object.fromEntries(d.advances.map((a, i) => [a.id, rec[i] ? String(rec[i]) : '']));
  })();
  const payFrom = useMemo(() => [...(banks.data ?? [])].sort((a, b) => Number(b.is_cash) - Number(a.is_cash)), [banks.data]);
  const from = fromState || payFrom[0]?.accountId || '';
  const payAcc = payAccState || suggestPayAccount(accounts.data ?? []);

  const chosen = shown.filter((t) => picked?.has(key(t)));
  const adv = (d?.advances ?? []).map((a) => ({ ...a, take: Number(take[a.id]) || 0 }));
  const tot = settleTotals(chosen.map((t) => t.amount), adv.map((a) => a.take));
  const accountSet = Boolean(d?.driver_pay_account_id);
  const problem = rangeFrom && rangeTo && rangeFrom > rangeTo ? 'The “From” day is after the “To” day'
    : !shown.length && (rangeFrom || rangeTo) ? 'No trips owed in this period'
    : !chosen.length ? 'Tick at least one trip'
    : adv.some((a) => a.take - a.remaining > 0.005) ? 'An advance can’t be taken back for more than is left on it'
    : tot.deducted - tot.gross > 0.005 ? 'Advances taken back can’t be more than the trip pay'
    : tot.net > 0.005 && !from ? (payFrom.length ? 'Choose where the money comes from' : 'Add a bank or cash account on the web first')
    : !accountSet && !payAcc ? 'Choose the expense account for driver pay'
    : null;

  const toggle = (k: string) => { tap(); const n = new Set(picked ?? []); if (n.has(k)) n.delete(k); else n.add(k); setPicked(n); };
  const allOn = !!d && shown.length > 0 && chosen.length === shown.length;

  const pay = async () => {
    if (problem || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const days = chosen.map((t) => t.day).sort();
      const r = await driverPayApi.pay({
        driver_id: row.driver_id,
        lines: chosen.map((t) => ({ trip_id: t.tripId, role: t.role })),
        advances: adv.filter((a) => a.take > 0).map((a) => ({ advance_id: a.id, amount: a.take })),
        paid_date: day,
        payment_account_id: tot.net > 0.005 ? from : null,
        driver_pay_account_id: accountSet ? null : payAcc,
        period_from: days[0]?.slice(0, 10) ?? null,
        period_to: days[days.length - 1]?.slice(0, 10) ?? null,
      });
      ['bank-accounts', 'advances', 'finance-reports'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onPaid(`${niceName(row.driver_name)} paid ${money(r.net)}${r.ref_id ? ` · ${r.ref_id}` : ''}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.sheetBack}>
        <View style={[s.sheet, { paddingTop: 14 }]}>
          <View style={s.sheetHead}>
            <DriverAvatar initials={initialsOf(niceName(row.driver_name))} avatarUrl={null} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.sheetTitle} numberOfLines={1}>{`Pay ${niceName(row.driver_name)}`}</Text>
              <Text style={s.meta}>{`${row.trips} trips · ${money(row.owed)} owed`}</Text>
            </View>
            <TouchableOpacity style={s.close} onPress={onClose} accessibilityLabel="Close"><X size={18} color={C.ink} /></TouchableOpacity>
          </View>

          {payable.isLoading || !d ? (
            <View style={{ padding: 16, gap: 10 }}><SkeletonBlock height={56} radius={14} /><SkeletonBlock height={56} radius={14} /></View>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              <View style={{ gap: 8 }}>
                <View style={s.secHead}>
                  <Text style={s.secTitle}>Trips</Text>
                  <TouchableOpacity onPress={() => { tap(); setPicked(allOn ? new Set() : new Set(shown.map(key))); }}><Text style={f.link}>{allOn ? 'None' : 'All'}</Text></TouchableOpacity>
                </View>
                {/* Pay one period only: from / to the trip day. Empty = every owed trip. */}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <DateField label="From" value={rangeFrom} onChange={(v) => setRange(v, rangeTo)} placeholder="First trip" clearable />
                  <DateField label="To" value={rangeTo} onChange={(v) => setRange(rangeFrom, v)} placeholder="Last trip" clearable />
                </View>
                {rangeFrom || rangeTo ? (
                  <Text style={s.meta}>{`${shown.length} of ${d.trips.length} trips in this period · ${money(shown.reduce((t, x) => t + x.amount, 0))}${shown.length < d.trips.length ? ' · the rest stay owed' : ''}`}</Text>
                ) : null}
                <View style={s.group}>
                  {shown.map((t, i) => {
                    const on = !!picked?.has(key(t));
                    return (
                      <TouchableOpacity key={key(t)} style={[s.tripRow, i < shown.length - 1 && s.rowLine]} onPress={() => toggle(key(t))} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                        <View style={[s.box, on && s.boxOn]}>{on ? <Check size={13} color="#fff" strokeWidth={3} /> : null}</View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.tripTitle} numberOfLines={1}>{niceName(t.customer) || t.refId || 'Trip'}</Text>
                          <Text style={s.meta} numberOfLines={1}>{[ymdText(t.day.slice(0, 10), false), t.refId, t.role === 'co_driver' ? 'Co-driver' : null].filter(Boolean).join('  ·  ')}</Text>
                        </View>
                        <Text style={[s.tripAmt, MONO, !on && { color: C.faint }]}>{amt(t.amount)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {d.advances.length ? (
                <View style={{ gap: 8 }}>
                  <Text style={s.secTitle}>Take back advances</Text>
                  {d.advances.map((a) => (
                    <View key={a.id} style={s.advRow}>
                      <View style={[s.advIcon]}><ArrowDownLeft size={16} color="#854F0B" /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.tripTitle} numberOfLines={1}>{`${money(a.remaining)} left`}</Text>
                        <Text style={s.meta} numberOfLines={1}>{[ymdText(a.date.slice(0, 10), false), a.ref_id, a.memo].filter(Boolean).join('  ·  ')}</Text>
                      </View>
                      <View style={{ width: 118 }}>
                        <NumField label="" value={take[a.id] ?? ''} onChange={(v) => setTake({ ...take, [a.id]: v })} prefix="SAR" />
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              {tot.net > 0.005 ? (
                <View style={{ gap: 8 }}>
                  <Label>Paid from</Label>
                  {payFrom.length ? (
                    <View style={s.accounts}>
                      {payFrom.map((b) => {
                        const on = b.accountId === from;
                        const Icon = b.is_cash ? Banknote : Landmark;
                        return (
                          <TouchableOpacity key={b.id} style={[s.acc, on && s.accOn]} onPress={() => { tap(); setFrom(b.accountId); }} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                            <Icon size={16} color={on ? '#fff' : C.sub} />
                            <View style={{ minWidth: 0 }}>
                              <Text style={[s.accName, on && { color: '#fff' }]} numberOfLines={1}>{b.name}</Text>
                              <Text style={[s.accBal, MONO, on && { color: 'rgba(255,255,255,0.75)' }]} numberOfLines={1}>{money(b.book_balance)}</Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : <Text style={s.meta}>No bank or cash account yet — add one on the web.</Text>}
                </View>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <DateField label="Paid on" value={day} onChange={setDay} />
              </View>
              {!accountSet ? (
                <PickField label="Driver pay posts to" value={payAcc} onChange={setPayAcc} options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: a.code }))} placeholder="Expense account" />
              ) : null}
            </ScrollView>
          )}
          <SaveBar
            primary={busy ? 'Paying…' : `Pay ${money(tot.net)}`}
            onPrimary={pay}
            busy={busy}
            disabled={Boolean(problem) || !d}
            note={err ?? problem}
            figures={[{ label: 'Trip pay', value: amt(tot.gross) }, { label: 'Advances', value: tot.deducted ? `− ${amt(tot.deducted)}` : '0.00' }, { label: 'Hand over', value: amt(tot.net) }]}
          />
          <View style={{ height: insets.bottom ? 0 : 0 }} />
        </View>
      </View>
    </Modal>
  );
}

/** A payment already made: the trips it paid, advances taken back, Void. */
function SettlementSheet({ id, onClose, onVoided, onError }: { id: string; onClose: () => void; onVoided: (t: string) => void; onError: (t: string) => void }) {
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['driver-pay', 'settlement', id], queryFn: () => driverPayApi.settlement(id) });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const d = q.data;
  const doVoid = async () => {
    setConfirm(false);
    setBusy(true);
    setErr(null);
    try { await driverPayApi.voidSettlement(id); onVoided(`${d?.ref_id ?? 'Payment'} voided — its trips are owed again`); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.sheetBack}>
        <View style={[s.sheet, { maxHeight: '82%', paddingBottom: 14 + insets.bottom }]}>
          <View style={[s.sheetHead, { paddingTop: 14 }]}>
            <View style={[s.advIcon, { backgroundColor: '#EAF3DE' }]}><Wallet size={18} color="#3B6D11" /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.sheetTitle} numberOfLines={1}>{d ? niceName(d.driver_name) : '…'}</Text>
              <Text style={s.meta}>{d ? [d.ref_id, ymdText(d.paid_date.slice(0, 10)), d.paid_from].filter(Boolean).join('  ·  ') : ''}</Text>
            </View>
            <TouchableOpacity style={s.close} onPress={onClose} accessibilityLabel="Close"><X size={18} color={C.ink} /></TouchableOpacity>
          </View>
          {!d ? <ActivityIndicator style={{ margin: 24 }} color={C.brand} /> : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
              <View style={s.figs}>
                <Fig label="Trip pay" value={amt(d.gross)} />
                <Fig label="Advances" value={d.deducted ? `− ${amt(d.deducted)}` : '0.00'} />
                <Fig label="Paid" value={amt(d.net)} strong />
              </View>
              {d.status === 'Voided' ? <Tag text={`Voided${d.voided_at ? ` ${ymdText(d.voided_at.slice(0, 10), false)}` : ''}`} tone="muted" /> : null}
              <View style={s.group}>
                {d.lines.map((l, i) => (
                  <View key={`${l.trip_id}-${l.role}`} style={[s.tripRow, i < d.lines.length - 1 && s.rowLine]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.tripTitle} numberOfLines={1}>{niceName(l.customer) || l.trip_ref || 'Trip'}</Text>
                      <Text style={s.meta} numberOfLines={1}>{[l.day ? ymdText(l.day.slice(0, 10), false) : null, l.trip_ref, l.role === 'co_driver' ? 'Co-driver' : null].filter(Boolean).join('  ·  ')}</Text>
                    </View>
                    <Text style={[s.tripAmt, MONO]}>{amt(l.amount)}</Text>
                  </View>
                ))}
              </View>
              {err ? <Text style={s.err}>{err}</Text> : null}
              {d.status === 'Paid' ? (
                <TouchableOpacity style={s.voidBtn} onPress={() => { tap(); setConfirm(true); }} disabled={busy} accessibilityRole="button">
                  {busy ? <ActivityIndicator color={C.bad} /> : <Text style={s.voidText}>Void this payment</Text>}
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          )}
        </View>
      </View>
      <ConfirmSheet visible={confirm} title="Void this payment?" text="Its trips become owed again and any advance taken back is open again. The ledger entry is reversed." yes="Void" onYes={doVoid} onNo={() => setConfirm(false)} />
    </Modal>
  );
}

function Fig({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, MONO, strong && { color: C.ink, fontSize: 19 }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  group: { backgroundColor: '#fff', borderRadius: 18, ...shadow },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 21, borderRadius: 11, paddingHorizontal: 7, backgroundColor: C.field },
  chipText: { fontSize: 11.5, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  amount: { fontSize: 16, fontWeight: '800', color: C.ink },
  payPill: { height: 26, paddingHorizontal: 14, borderRadius: 13, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  payPillText: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  meta: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  ref: { fontSize: 11, fontWeight: '600', color: C.faint },
  struck: { textDecorationLine: 'line-through', color: C.faint },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  dayLabel: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
  sheetBack: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.page, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%', overflow: 'hidden' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  close: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  secHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  secTitle: { fontSize: 14, fontWeight: '800', color: C.ink },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  tripTitle: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  tripAmt: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: '#C9CCD6', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.brand, borderColor: C.brand },
  advRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 16, padding: 10, ...shadow },
  advIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#FAEEDA', alignItems: 'center', justifyContent: 'center' },
  accounts: { gap: 8 },
  acc: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1.5, borderColor: '#fff', ...shadow },
  accOn: { backgroundColor: C.ink, borderColor: C.ink },
  accName: { fontSize: 14, fontWeight: '700', color: C.ink },
  accBal: { fontSize: 12, fontWeight: '600', color: C.sub },
  figs: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, ...shadow },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  figValue: { fontSize: 16, fontWeight: '800', color: C.text, marginTop: 2 },
  voidBtn: { height: 46, borderRadius: 14, borderWidth: 1.5, borderColor: C.badSoft, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  voidText: { fontSize: 14.5, fontWeight: '800', color: C.bad },
  err: { fontSize: 13, fontWeight: '700', color: C.bad, textAlign: 'center' },
});
