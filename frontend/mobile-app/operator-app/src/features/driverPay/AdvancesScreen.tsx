/**
 * Route: /advances — money handed over before the work is billed or paid (owner, 25 Nov: the web's
 * Finance → Advances on the phone). Cash given to a driver (taken back from their next trip pay) or to
 * a supplier, and money received from a customer ahead of the invoice. A dark card with what is still
 * out and what is held; Open / All; who it is with (Drivers, Suppliers, Customers) as chips; one row per
 * advance with a bar for how much is used. Tap one for its details and Void; "+" gives a new one.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Modal, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Building2, HandCoins, Plus, UserRound, Users, X, type LucideIcon } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { DriverAvatar } from '../drivers/components/DriverAvatar';
import { initialsOf, niceName, tap } from '../trips/create/components/ui';
import { Hero, HeroStat, MONO, Segments, Tag, money, shadow, u, ymdText } from '../finance/financeUi';
import { C, ConfirmSheet, Pill, TONES, f } from '../costs/formUi';
import { driverPayApi, type Advance, type PartyType } from './driverPayApi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Show = 'open' | 'all';
export const PARTY: Record<PartyType, { label: string; plural: string; icon: LucideIcon; tone: keyof typeof TONES }> = {
  Employee: { label: 'Driver', plural: 'Drivers', icon: UserRound, tone: 'green' },
  Provider: { label: 'Supplier', plural: 'Suppliers', icon: Building2, tone: 'violet' },
  Customer: { label: 'Customer', plural: 'Customers', icon: Users, tone: 'blue' },
};
const isOpen = (a: Advance) => a.status === 'Open' || a.status === 'PartiallyApplied';
const amt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function AdvancesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState<Show>('open');
  const [party, setParty] = useState<PartyType | 'all'>('all');
  const [viewing, setViewing] = useState<Advance | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const q = useQuery({ queryKey: ['advances', 'list'], queryFn: () => driverPayApi.advances() });
  const all = useMemo(() => q.data ?? [], [q.data]);

  const out = all.filter((a) => isOpen(a) && a.direction === 'Paid').reduce((t, a) => t + a.remaining, 0);
  const held = all.filter((a) => isOpen(a) && a.direction === 'Received').reduce((t, a) => t + a.remaining, 0);
  const drivers = all.filter((a) => isOpen(a) && a.party_type === 'Employee').reduce((t, a) => t + a.remaining, 0);
  const openCount = all.filter(isOpen).length;
  const parties = (['Employee', 'Provider', 'Customer'] as PartyType[]).filter((p) => all.some((a) => a.party_type === p));
  const shown = all
    .filter((a) => (show === 'all' || isOpen(a)) && (party === 'all' || a.party_type === party))
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.date.localeCompare(a.date));

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Advances" actions={[{ icon: Plus, label: 'New advance', onPress: () => router.push('/advance-new') }]} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} tintColor={C.brand} />}>
        <Hero>
          <Text style={u.heroLabel}>Given out, not yet back</Text>
          <Text style={[u.heroAmount, MONO]}>{q.isLoading ? '…' : money(out)}</Text>
          <Text style={u.heroFoot}>{`${openCount} open advance${openCount === 1 ? '' : 's'}`}</Text>
          <View style={u.heroStats}>
            <HeroStat label="With drivers" value={money(drivers)} tone={drivers > 0 ? 'warn' : undefined} />
            <HeroStat label="From customers" value={money(held)} tone={held > 0 ? 'good' : undefined} />
          </View>
        </Hero>

        <Segments<Show> value={show} onChange={setShow} options={[{ value: 'open', label: `Open · ${q.isLoading ? '–' : openCount}` }, { value: 'all', label: `All · ${q.isLoading ? '–' : all.length}` }]} />

        {parties.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={f.pills}>
            <Pill text="Everyone" on={party === 'all'} onPress={() => setParty('all')} />
            {parties.map((p) => <Pill key={p} text={PARTY[p].plural} icon={PARTY[p].icon} on={party === p} onPress={() => setParty(party === p ? 'all' : p)} />)}
          </ScrollView>
        ) : null}

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={72} radius={18} /><SkeletonBlock height={72} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load advances" subtitle="Check the connection and pull to try again." Icon={HandCoins} />
        ) : shown.length ? (
          <View style={s.group}>
            {shown.map((a, i) => <AdvanceLine key={a.id} a={a} last={i === shown.length - 1} onPress={() => { tap(); setViewing(a); }} />)}
          </View>
        ) : (
          <View style={u.empty}>
            <View style={u.emptyIcon}><HandCoins size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{all.length ? 'Nothing open' : 'No advances yet'}</Text>
            <Text style={u.emptyText}>Cash given to a driver comes off their next pay.</Text>
            <TouchableOpacity style={u.emptyBtn} onPress={() => { tap(); router.push('/advance-new'); }}><Plus size={16} color="#fff" /><Text style={u.emptyBtnText}>New advance</Text></TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {viewing ? (
        <AdvanceSheet
          a={viewing}
          onClose={() => setViewing(null)}
          onVoided={(t) => { setViewing(null); setToast({ text: t }); q.refetch(); }}
          onError={(t) => setToast({ text: t, error: true })}
        />
      ) : null}
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function PartyFace({ a, size = 42 }: { a: Advance; size?: number }) {
  if (a.party_type === 'Employee') return <DriverAvatar initials={initialsOf(niceName(a.party_name))} avatarUrl={null} size={size} />;
  const p = PARTY[a.party_type];
  return <View style={[s.face, { width: size, height: size, borderRadius: size / 3, backgroundColor: TONES[p.tone].bg }]}><p.icon size={size * 0.45} color={TONES[p.tone].fg} /></View>;
}

function AdvanceLine({ a, last, onPress }: { a: Advance; last: boolean; onPress: () => void }) {
  const given = a.direction === 'Paid';
  const used = a.amount > 0 ? Math.min(1, a.applied / a.amount) : 0;
  const voided = a.status === 'Void';
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.75} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${niceName(a.party_name)}, ${given ? 'given' : 'received'} ${money(a.amount)}, ${money(a.remaining)} left`}>
      <PartyFace a={a} />
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text style={[s.rowTitle, voided && s.struck]} numberOfLines={1}>{niceName(a.party_name)}</Text>
        <View style={s.chips}>
          <View style={[s.dir, { backgroundColor: given ? '#FAEEDA' : '#EAF3DE' }]}>
            {given ? <ArrowUpRight size={11} color="#854F0B" strokeWidth={2.6} /> : <ArrowDownLeft size={11} color="#3B6D11" strokeWidth={2.6} />}
            <Text style={[s.dirText, { color: given ? '#854F0B' : '#3B6D11' }]}>{given ? 'Given' : 'Received'}</Text>
          </View>
          <Text style={s.meta}>{ymdText(a.date.slice(0, 10), false)}</Text>
          {voided ? <Tag text="Void" tone="muted" /> : a.status === 'FullyApplied' ? <Tag text="Used" tone="good" /> : null}
        </View>
        {!voided ? <View style={s.track}><View style={[s.trackFill, { flex: Math.max(0.001, used) }]} /><View style={{ flex: Math.max(0, 1 - used) }} /></View> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[s.amount, MONO, voided && s.struck]}>{amt(voided ? a.amount : a.remaining)}</Text>
        <Text style={s.ref}>{voided ? 'void' : a.remaining < a.amount ? `of ${amt(a.amount)}` : 'left'}</Text>
      </View>
    </TouchableOpacity>
  );
}

function AdvanceSheet({ a, onClose, onVoided, onError }: { a: Advance; onClose: () => void; onVoided: (t: string) => void; onError: (t: string) => void }) {
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['advances', 'one', a.id], queryFn: () => driverPayApi.advance(a.id), initialData: a });
  const d = q.data ?? a;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canVoid = d.status !== 'Void' && d.applied <= 0.005;
  const doVoid = async () => {
    setConfirm(false);
    setBusy(true);
    setErr(null);
    try { await driverPayApi.voidAdvance(d.id); onVoided(`${d.ref_id ?? 'Advance'} voided`); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.sheetBack}>
        <View style={[s.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={s.sheetHead}>
            <PartyFace a={d} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.sheetTitle} numberOfLines={1}>{niceName(d.party_name)}</Text>
              <Text style={s.meta}>{[PARTY[d.party_type].label, d.ref_id, ymdText(d.date.slice(0, 10))].filter(Boolean).join('  ·  ')}</Text>
            </View>
            <TouchableOpacity style={s.close} onPress={onClose} accessibilityLabel="Close"><X size={18} color={C.ink} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            <View style={s.figs}>
              <Fig label={d.direction === 'Paid' ? 'Given' : 'Received'} value={amt(d.amount)} />
              <Fig label="Used" value={amt(d.applied)} />
              <Fig label="Left" value={amt(d.remaining)} strong />
            </View>
            {d.account_name || d.memo ? (
              <View style={[s.group, { padding: 14, gap: 6 }]}>
                {d.account_name ? <Text style={s.meta}>{`${d.direction === 'Paid' ? 'Paid from' : 'Paid into'} ${d.account_name}`}</Text> : null}
                {d.memo ? <Text style={s.memo}>{d.memo}</Text> : null}
              </View>
            ) : null}
            {d.applications.length ? (
              <View style={s.group}>
                {d.applications.map((x, i) => (
                  <View key={x.id} style={[s.appRow, i < d.applications.length - 1 && s.rowLine]}>
                    <Text style={[s.rowTitle, { flex: 1, fontSize: 14 }]} numberOfLines={1}>{x.target ?? 'Applied'}</Text>
                    {x.date ? <Text style={s.meta}>{ymdText(x.date.slice(0, 10), false)}</Text> : null}
                    <Text style={[s.amount, MONO, { fontSize: 14.5 }]}>{amt(x.amount)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {d.party_type === 'Employee' && d.status !== 'Void' && d.remaining > 0 ? (
              <Text style={s.hint}>Comes off this driver’s next pay.</Text>
            ) : null}
            {err ? <Text style={s.err}>{err}</Text> : null}
            {canVoid ? (
              <TouchableOpacity style={s.voidBtn} onPress={() => { tap(); setConfirm(true); }} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color={C.bad} /> : <Text style={s.voidText}>Void this advance</Text>}
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        </View>
      </View>
      <ConfirmSheet visible={confirm} title="Void this advance?" text="It is taken off the books and the ledger entry is reversed." yes="Void" onYes={doVoid} onNo={() => setConfirm(false)} />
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
  face: { alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  dir: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 21, borderRadius: 11, paddingHorizontal: 7 },
  dirText: { fontSize: 11.5, fontWeight: '800' },
  meta: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  track: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: C.field, marginTop: 1 },
  trackFill: { backgroundColor: C.ok, borderRadius: 2 },
  amount: { fontSize: 16, fontWeight: '800', color: C.ink },
  ref: { fontSize: 11, fontWeight: '600', color: C.faint },
  struck: { textDecorationLine: 'line-through', color: C.faint },
  sheetBack: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.page, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', overflow: 'hidden' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  close: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  figs: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, ...shadow },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  figValue: { fontSize: 16, fontWeight: '800', color: C.text, marginTop: 2 },
  memo: { fontSize: 14, color: C.ink },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  hint: { fontSize: 12.5, fontWeight: '600', color: C.sub, textAlign: 'center' },
  voidBtn: { height: 46, borderRadius: 14, borderWidth: 1.5, borderColor: C.badSoft, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  voidText: { fontSize: 14.5, fontWeight: '800', color: C.bad },
  err: { fontSize: 13, fontWeight: '700', color: C.bad, textAlign: 'center' },
});
