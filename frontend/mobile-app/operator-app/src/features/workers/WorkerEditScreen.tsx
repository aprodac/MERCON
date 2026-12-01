/**
 * Route: /worker-edit (?id= to edit) — add or edit a worker (module job-orders). Same borderless
 * controls and state cues as New job order (orders/create/orderFormUi): empty grey, filled tinted ✓,
 * open lifted, missing red. Our own or a partner's worker; Iqama number and expiry (the expiry drives
 * the Needs you warning); cost per hour / day; active. Delete moves the worker to the recycle bin.
 * An existing worker also lists their jobs (job order crews they're named on); a job opens its order.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, CalendarDays, Check, ChevronRight, Crown, Handshake, HardHat, Trash2, Wrench } from 'lucide-react-native';
import { WORKER_TRADES, iqamaLook, iqamaStatus, supplierLook, workLook, type WorkerJob, type WorkerRecord } from '@mercon/shared-types';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { Colors, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { operatorService } from '@/lib/operator';
import { PickerSheet, SkeletonRows } from '../trips/create/components/ui';
import { Choice, Field, Note, Pick, type Accent } from '../orders/create/orderFormUi';
import { WORKERS_KEY, workersApi, type WorkerPayload } from './workersApi';
import { SectionLabel, tone } from '@/ui';
import { CuePill, WorkerAvatar } from './workerBits';

const ACCENT: Accent = { bg: '#EFEAFD', fg: '#6D28D9' };

interface Draft {
  name: string; trade: string; phone: string; nationality: string; iqama_number: string; iqama_expiry: string;
  cost_per_hour: string; cost_per_day: string; supplier: 'own' | 'partner'; provider_id: string | null; notes: string; is_active: boolean;
}
const EMPTY: Draft = { name: '', trade: '', phone: '', nationality: '', iqama_number: '', iqama_expiry: '', cost_per_hour: '', cost_per_day: '', supplier: 'own', provider_id: null, notes: '', is_active: true };

const dayText = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const pad = (n: number) => String(n).padStart(2, '0');

const draftOf = (w: WorkerRecord): Draft => ({
  name: w.name, trade: w.trade ?? '', phone: w.phone ?? '', nationality: w.nationality ?? '', iqama_number: w.iqama_number ?? '',
  iqama_expiry: w.iqama_expiry ? w.iqama_expiry.slice(0, 10) : '', cost_per_hour: w.cost_per_hour?.toString() ?? '', cost_per_day: w.cost_per_day?.toString() ?? '',
  supplier: w.provider ? 'partner' : 'own', provider_id: w.provider?.id ?? null, notes: w.notes ?? '', is_active: w.is_active,
});

/** Loads the worker when editing, then opens the form with it (a new worker opens empty). */
export default function WorkerEditScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const one = useQuery({ queryKey: [...WORKERS_KEY, 'one', id], queryFn: () => workersApi.get(String(id)), enabled: !!id });
  if (!id) return <WorkerForm id={null} initial={EMPTY} refId={null} />;
  if (one.data) return <WorkerForm key={one.data.id} id={one.data.id} initial={draftOf(one.data)} refId={one.data.ref_id} jobs={one.data.jobs ?? []} />;
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/workers' as any))} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Back"><ArrowLeft size={20} color={Colors.charcoal} /></Pressable>
        <Text style={s.title}>Worker</Text>
      </View>
      <View style={[s.body, s.scroll]}>{one.isError ? <Note tone="bad" text="This worker is no longer in the register" /> : <SkeletonRows rows={4} height={64} />}</View>
    </SafeAreaView>
  );
}

function WorkerForm({ id, initial, refId, jobs = [] }: { id: string | null; initial: Draft; refId: string | null; jobs?: WorkerJob[] }) {
  const router = useRouter();
  const qc = useQueryClient();
  const editing = !!id;
  const [draft, setDraft] = useState<Draft>(initial);
  const [sheet, setSheet] = useState<'trade' | 'partner' | null>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const list = useQuery({ queryKey: WORKERS_KEY, queryFn: () => workersApi.list(), staleTime: 60_000 });
  const partners = useQuery({ queryKey: ['third-party', 'providers'], queryFn: () => operatorService.thirdPartyProviders(), staleTime: 5 * 60_000 });


  const trades = useMemo(() => [...new Set([...(list.data?.trades ?? []), ...WORKER_TRADES])], [list.data?.trades]);
  const partnerName = draft.provider_id ? (partners.data ?? []).find((p) => p.id === draft.provider_id)?.name ?? 'Partner' : null;
  const status = iqamaStatus(draft.iqama_expiry || null);

  const missing = {
    name: draft.name.trim().length < 2,
    partner: draft.supplier === 'partner' && !draft.provider_id,
    money: [draft.cost_per_hour, draft.cost_per_day].some((v) => v.trim() && !(Number(v) >= 0)),
  };
  const problem = missing.name ? 'Name: at least 2 letters' : missing.partner ? 'Which partner?' : missing.money ? 'Costs must be numbers' : null;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/workers' as any));
  const save = async () => {
    setTried(true);
    if (problem) return;
    const body: WorkerPayload = {
      name: draft.name.trim(), trade: draft.trade.trim() || null, phone: draft.phone.trim() || null, nationality: draft.nationality.trim() || null,
      iqama_number: draft.iqama_number.trim() || null, iqama_expiry: draft.iqama_expiry || null,
      cost_per_hour: draft.cost_per_hour.trim() ? Number(draft.cost_per_hour) : null, cost_per_day: draft.cost_per_day.trim() ? Number(draft.cost_per_day) : null,
      provider_id: draft.supplier === 'partner' ? draft.provider_id : null, notes: draft.notes.trim() || null, is_active: draft.is_active,
    };
    setSaving(true);
    try {
      if (editing) await workersApi.update(String(id), body); else await workersApi.create(body);
      qc.invalidateQueries({ queryKey: WORKERS_KEY });
      qc.invalidateQueries({ queryKey: ['dashboard', 'actions', 'expiries'] });
      back();
    } catch (e: any) {
      Alert.alert('Couldn’t save', e?.message ?? 'Try again.');
    } finally { setSaving(false); }
  };
  const remove = () => Alert.alert(`Delete ${draft.name || 'this worker'}?`, 'They move to the recycle bin and can be restored there.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await workersApi.remove(String(id)); qc.invalidateQueries({ queryKey: WORKERS_KEY }); back(); }
      catch (e: any) { Alert.alert('Couldn’t delete', e?.message ?? 'Try again.'); }
    } },
  ]);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={back} hitSlop={10} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Back"><ArrowLeft size={20} color={Colors.charcoal} /></Pressable>
        {editing && draft.name.trim() ? <WorkerAvatar name={draft.name} partner={draft.supplier === 'partner'} iqama={status} size={40} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>{editing ? draft.name || 'Worker' : 'New worker'}</Text>
          {editing ? (
            <View style={s.headPills}>
              {refId ? <Text style={s.sub}>{refId}</Text> : null}
              <CuePill look={supplierLook(draft.supplier === 'partner' ? partnerName ?? 'Partner' : null)} icon={draft.supplier === 'partner' ? Handshake : HardHat} />
              <CuePill look={iqamaLook({ iqama_status: status, iqama_expiry: draft.iqama_expiry || null })} short />
            </View>
          ) : <Text style={s.sub} numberOfLines={1}>{draft.supplier === 'partner' ? 'From a partner' : 'Our own crew'}</Text>}
        </View>
        {editing ? <Pressable onPress={remove} hitSlop={10} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Delete worker"><Trash2 size={18} color={Colors.gray600} /></Pressable> : null}
      </View>

      {(
        <KeyboardAvoidingView style={s.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <View style={s.card}>
              <Field accent={ACCENT} caption="Name" value={draft.name} onChangeText={(v) => set({ name: v })} placeholder="Full name" error={tried && missing.name} />
              <Pick accent={ACCENT} icon={Wrench} caption="Trade" value={draft.trade || null} placeholder="Labourer, rigger…" open={sheet === 'trade'} onPress={() => setSheet('trade')} />
              <Choice accent={ACCENT} value={draft.supplier} onChange={(v) => set({ supplier: v, ...(v === 'own' ? { provider_id: null } : {}) })}
                options={[{ value: 'own', label: 'Our own', icon: HardHat }, { value: 'partner', label: 'Partner', icon: Handshake }]} />
              {draft.supplier === 'partner' ? (
                <Pick accent={ACCENT} icon={Handshake} caption="Supplied by" value={partnerName} placeholder="Pick the partner" open={sheet === 'partner'} error={tried && missing.partner} onPress={() => setSheet('partner')} />
              ) : null}
            </View>

            <View style={s.card}>
              <Field accent={ACCENT} caption="Phone" value={draft.phone} onChangeText={(v) => set({ phone: v })} placeholder="+966…" keyboardType="phone-pad" />
              <View style={s.row}>
                <Field style={s.half} accent={ACCENT} caption="Iqama / ID" value={draft.iqama_number} onChangeText={(v) => set({ iqama_number: v })} keyboardType="number-pad" />
                <Field style={s.half} accent={ACCENT} caption="Nationality" value={draft.nationality} onChangeText={(v) => set({ nationality: v })} />
              </View>
              <Pick accent={status === 'expired' || status === 'due' ? { bg: tone[status === 'expired' ? 'red' : 'amber'].bg, fg: tone[status === 'expired' ? 'red' : 'amber'].fg } : ACCENT} icon={CalendarDays} caption="Iqama expiry"
                value={draft.iqama_expiry ? dayText(draft.iqama_expiry) : null} placeholder="Pick the date" open={dateOpen} onPress={() => setDateOpen(true)} />
              {status === 'expired' ? <Note tone="bad" text="Expired: cannot be put on jobs legally" /> : status === 'due' ? <Note text="Expires within 30 days" /> : null}
            </View>

            <View style={s.card}>
              <View style={s.row}>
                <Field style={s.half} accent={ACCENT} caption="Cost / hour" prefix="SAR" value={draft.cost_per_hour} onChangeText={(v) => set({ cost_per_hour: v })} keyboardType="decimal-pad" error={tried && missing.money} />
                <Field style={s.half} accent={ACCENT} caption="Cost / day" prefix="SAR" value={draft.cost_per_day} onChangeText={(v) => set({ cost_per_day: v })} keyboardType="decimal-pad" error={tried && missing.money} />
              </View>
              <Field accent={ACCENT} caption="Notes" value={draft.notes} onChangeText={(v) => set({ notes: v })} />
              <Choice accent={ACCENT} value={draft.is_active ? 'yes' : 'no'} onChange={(v) => set({ is_active: v === 'yes' })}
                options={[{ value: 'yes', label: 'Active', icon: BadgeCheck }, { value: 'no', label: 'Inactive' }]} />
            </View>
            {editing ? <Jobs jobs={jobs} onOpen={(orderId) => router.push({ pathname: '/order-details', params: { id: orderId } } as any)} /> : null}
          </ScrollView>

          <View style={s.bar}>
            {tried && problem ? <Note text={problem} /> : null}
            <Pressable onPress={save} disabled={saving} accessibilityRole="button"
              style={({ pressed }) => [s.save, problem ? { opacity: 0.5 } : null, pressed && { opacity: 0.85 }]}>
              {saving ? <ActivityIndicator color={Colors.white} /> : <><Check size={18} color={Colors.white} strokeWidth={3} /><Text style={s.saveText}>{editing ? 'Save' : 'Add worker'}</Text></>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}

      {sheet === 'trade' ? (
        <PickerSheet visible title="Trade" value={draft.trade} options={trades.map((t) => ({ value: t, label: t }))}
          onCreate={(t) => { set({ trade: t.trim() }); setSheet(null); }} createLabel="Use"
          onSelect={(v) => { set({ trade: v }); setSheet(null); }} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'partner' ? (
        <PickerSheet visible title="Partner" value={draft.provider_id} emptyText={partners.isLoading ? 'Loading…' : 'No partners yet (3rd party fleet)'}
          options={(partners.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.contact_person || undefined }))}
          onSelect={(v) => { set({ provider_id: v }); setSheet(null); }} onClose={() => setSheet(null)} />
      ) : null}
      <DatePickerModal
        visible={dateOpen}
        title="Iqama expiry"
        selectedDate={(() => { const [y, m, d] = (draft.iqama_expiry || new Date().toISOString().slice(0, 10)).split('-'); return `${d}/${m}/${y}`; })()}
        onSelectDate={(v) => { const [d, m, y] = v.split('/').map(Number); set({ iqama_expiry: `${y}-${pad(m)}-${pad(d)}` }); setDateOpen(false); }}
        onClose={() => setDateOpen(false)}
      />
    </SafeAreaView>
  );
}

const shortDay = (ymd: string | null) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null);

/** Job order work entries the worker is named on, latest first. */
function Jobs({ jobs, onOpen }: { jobs: WorkerJob[]; onOpen: (orderId: string) => void }) {
  return (
    <View style={s.card}>
      <SectionLabel title="Jobs" count={jobs.length} />
      {!jobs.length ? <Text style={s.jobsEmpty}>Not named on a job yet. Name crews from an order.</Text> : jobs.slice(0, 12).map((j, i) => {
        const a = shortDay(j.first_day); const b = shortDay(j.last_day);
        return (
          <Pressable key={j.work_id} onPress={() => onOpen(j.order_id)} accessibilityRole="button" accessibilityLabel={`${j.order_ref ?? 'Order'}, ${j.what}`}
            style={({ pressed }) => [s.job, i > 0 && s.jobSep, j.status === 'Cancelled' && { opacity: 0.55 }, pressed && { opacity: 0.7 }]}>
            {j.is_lead ? <Crown size={14} color={tone.amber.dot} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.jobRef} numberOfLines={1}>{`${j.order_ref ?? 'Order'} · ${j.what} ${j.work_no}${j.role ? ` · ${j.role}` : ''}`}</Text>
              <Text style={s.jobSub} numberOfLines={1}>{[j.customer, a ? (b && b !== a ? `${a} – ${b}` : a) : 'No date yet'].filter(Boolean).join(' · ')}</Text>
            </View>
            <CuePill look={workLook(j.status)} />
            <ChevronRight size={15} color={Colors.gray400} />
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  jobsEmpty: { fontSize: 13, color: Colors.gray500 },
  job: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  jobSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  jobRef: { fontSize: 14, fontWeight: '800', color: Colors.charcoal },
  jobSub: { fontSize: 12.5, color: Colors.gray500, marginTop: 1 },
  safe: { flex: 1, backgroundColor: Colors.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.base, paddingTop: Spacing.sm, paddingBottom: 12, backgroundColor: Colors.white },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: Colors.charcoal },
  sub: { fontSize: 12.5, fontWeight: '600', color: Colors.gray500, marginTop: 1 },
  headPills: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 3 },
  body: { flex: 1, backgroundColor: Colors.coolGray },
  scroll: { padding: Spacing.md, paddingBottom: Spacing['2xl'], gap: 12 },
  card: { backgroundColor: Colors.white, borderRadius: 18, padding: 14, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1, minWidth: 0 },
  bar: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: Spacing.base, paddingTop: 12, paddingBottom: 10, gap: 8,
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: -3 }, elevation: 8 },
  save: { flexDirection: 'row', gap: 8, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  saveText: { color: Colors.white, fontSize: 15.5, fontWeight: '800' },
});
