/**
 * Route: /agreed-rates (module job-orders) — customers' agreed prices for equipment and manpower
 * types (Multi-service round 2, phase 2), the same as the web's Agreed rates. Grouped by customer;
 * each row the type, the price per hour / day / job, its dates and state. + adds one; a row opens
 * the same form to change, switch off or delete it. New job order fills a line's price from the
 * rate in force. ?customer=<id> shows one customer.
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CalendarDays, Check, Plus, Trash2, Users, X } from 'lucide-react-native';
import { agreedRateText, type AgreedRate, type AgreedRateState, type AgreedRateUnit, type Look } from '@mercon/shared-types';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { AppTopBar } from '@/components/AppTopBar';
import { ListSearch } from '@/components/ListSearch';
import { Card, EmptyState, SectionLabel, Stat, color } from '@/ui';
import { operatorService } from '@/lib/operator';
import { PickerSheet, SkeletonRows, tap } from '../../trips/create/components/ui';
import { CuePill } from '../../workers/workerBits';
import { ServiceDot } from '../orderBits';
import { Choice, Field, Note, Pick, type Accent } from '../create/orderFormUi';
import { ordersApi } from '../ordersApi';

const RATES_KEY = ['job-orders', 'rates'] as const;
const A: Accent = { bg: '#E8F5EE', fg: '#146C3C' };
const STATE_LOOK: Record<AgreedRateState, Look> = {
  in_force: { cue: 'good', label: 'In force', short: 'In force' },
  upcoming: { cue: 'info', label: 'Starts later', short: 'Later' },
  expired: { cue: 'quiet', label: 'Ended', short: 'Ended' },
  off: { cue: 'quiet', label: 'Off', short: 'Off' },
};
const UNIT: Record<AgreedRateUnit, string> = { Hour: 'Per hour', Day: 'Per day', Job: 'Per job' };
const dayText = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

interface Draft { id: string | null; customer_id: string | null; type_id: string | null; rate_unit: AgreedRateUnit; price: string; cost: string; from: string; to: string; notes: string; active: boolean }
const EMPTY: Draft = { id: null, customer_id: null, type_id: null, rate_unit: 'Hour', price: '', cost: '', from: '', to: '', notes: '', active: true };

export default function AgreedRatesScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ customer?: string }>();
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const q = useQuery({ queryKey: [...RATES_KEY, all, params.customer ?? null], queryFn: () => ordersApi.rates({ all, ...(params.customer ? { customer_id: params.customer } : {}) }) });
  const rows = useMemo(() => (q.data?.data ?? []).filter((r) => matchesSearch(search, [r.customer.name, r.type.name, r.service.name, r.notes ?? ''])), [q.data, search]);
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: AgreedRate[] }>();
    for (const r of rows) { const g = m.get(r.customer.id) ?? { name: r.customer.name, rows: [] }; g.rows.push(r); m.set(r.customer.id, g); }
    return [...m.entries()];
  }, [rows]);
  const sum = q.data?.summary;
  const add = (customerId?: string) => { tap(); setDraft({ ...EMPTY, customer_id: customerId ?? params.customer ?? null }); };
  const edit = (r: AgreedRate) => setDraft({ id: r.id, customer_id: r.customer.id, type_id: r.type.id, rate_unit: r.rate_unit, price: String(r.unit_price), cost: r.unit_cost?.toString() ?? '', from: r.valid_from ?? '', to: r.valid_to ?? '', notes: r.notes ?? '', active: r.is_active });

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Agreed rates" actions={[{ icon: Plus, label: 'Add rate', onPress: () => add() }]} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Card style={s.stats}>
          <Stat value={sum?.in_force ?? '–'} label="In force" tone="green" />
          <Stat value={sum?.customers ?? '–'} label="Customers" tone="violet" />
          <Stat value={sum?.ending_soon ?? '–'} label="End in 30 days" tone={sum?.ending_soon ? 'amber' : undefined} />
        </Card>
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search customer or type" />
        <Pressable onPress={() => { tap(); setAll((v) => !v); }} style={s.toggle} accessibilityRole="switch" accessibilityState={{ checked: all }}>
          <View style={[s.box, all && s.boxOn]}>{all ? <Check size={12} color="#fff" strokeWidth={3} /> : null}</View>
          <Text style={s.toggleText}>Show ended and switched off</Text>
        </Pressable>

        {q.isLoading ? <SkeletonRows rows={4} height={64} />
          : q.isError ? <EmptyState icon={BadgeCheck} tone="red" title="Couldn’t load the rates" text={(q.error as Error).message} action="Try again" onAction={() => q.refetch()} />
            : !groups.length ? (
              <EmptyState icon={BadgeCheck} tone="green" title={search ? 'No rate matches' : 'No agreed rates yet'}
                text={search ? undefined : 'Add what each customer pays for a crane, a forklift or a rigger; new job orders then price themselves.'}
                action={search ? undefined : 'Add rate'} onAction={() => add()} />
            ) : groups.map(([cid, g]) => (
              <View key={cid} style={{ gap: 8 }}>
                <SectionLabel title={g.name} count={g.rows.length} action="Add" onAction={() => add(cid)} />
                <Card padded={false}>
                  {g.rows.map((r, i) => (
                    <Pressable key={r.id} onPress={() => { tap(); edit(r); }} accessibilityRole="button" accessibilityLabel={`${r.type.name}, ${agreedRateText(r)}`}
                      style={({ pressed }) => [s.row, i > 0 && s.sep, r.state !== 'in_force' && { opacity: 0.65 }, pressed && { opacity: 0.7 }]}>
                      <ServiceDot service={r.service.kind === 'Manpower' ? 'Manpower' : 'Equipment'} size={30} />
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={s.name} numberOfLines={1}>{r.type.name}</Text>
                        <Text style={s.price}>{agreedRateText(r)}{r.unit_cost != null ? <Text style={s.meta}>{`  · cost ${r.unit_cost}`}</Text> : null}</Text>
                        <Text style={s.meta} numberOfLines={1}>{r.valid_from || r.valid_to ? `${dayText(r.valid_from) ?? 'Any time'} – ${dayText(r.valid_to) ?? 'no end'}` : 'No end date'}{r.used_on ? ` · on ${r.used_on} order line${r.used_on === 1 ? '' : 's'}` : ''}</Text>
                      </View>
                      <CuePill look={STATE_LOOK[r.state]} />
                    </Pressable>
                  ))}
                </Card>
              </View>
            ))}
      </ScrollView>
      {draft ? <RateSheet draft={draft} onClose={() => setDraft(null)} onSaved={() => { qc.invalidateQueries({ queryKey: RATES_KEY }); qc.invalidateQueries({ queryKey: ['job-orders', 'catalogue'] }); setDraft(null); }} /> : null}
    </SafeAreaView>
  );
}

/** Add or change one rate. */
function RateSheet({ draft: initial, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [sheet, setSheet] = useState<'customer' | 'type' | 'from' | 'to' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<Draft>) => { setError(null); setD((x) => ({ ...x, ...p })); };
  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 5 * 60_000 });
  const catalogue = useQuery({ queryKey: ['job-orders', 'catalogue', null], queryFn: () => ordersApi.catalogue(), staleTime: 5 * 60_000 });
  const types = useMemo(() => (catalogue.data ?? []).filter((sv) => sv.kind !== 'Transport').flatMap((sv) => sv.types.map((t) => ({ t, sv }))), [catalogue.data]);
  const type = types.find((x) => x.t.id === d.type_id);
  const customerName = (customers.data ?? []).find((c) => c.id === d.customer_id)?.name ?? null;
  const isNew = !d.id;
  const problem = !d.customer_id ? 'Pick the customer' : !d.type_id ? 'Pick the type' : !(Number(d.price) > 0) ? 'The agreed price'
    : d.cost.trim() && !(Number(d.cost) >= 0) ? 'The cost must be a number' : d.from && d.to && d.from > d.to ? 'The end is before the start' : null;

  const save = async () => {
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      await ordersApi.saveRate(d.id, {
        customer_id: d.customer_id!, type_id: d.type_id!, rate_unit: d.rate_unit, unit_price: Number(d.price), unit_cost: d.cost.trim() ? Number(d.cost) : null,
        valid_from: d.from || null, valid_to: d.to || null, notes: d.notes.trim() || null, is_active: d.active,
      });
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const remove = () => Alert.alert('Delete this rate?', 'Orders already priced from it keep their prices.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await ordersApi.deleteRate(d.id!); onSaved(); } catch (e) { setError((e as Error).message); } } },
  ]);
  const toPicker = (ymd: string) => { const [y, m, dd] = (ymd || new Date().toISOString().slice(0, 10)).split('-'); return `${dd}/${m}/${y}`; };
  const fromPicker = (v: string) => { const [dd, m, y] = v.split('/'); return `${y}-${m}-${dd}`; };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={s.sheet} edges={['top', 'bottom']}>
        <View style={s.sheetHead}>
          <Pressable onPress={onClose} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Close"><X size={20} color={color.ink} /></Pressable>
          <Text style={s.sheetTitle}>{isNew ? 'Add agreed rate' : 'Agreed rate'}</Text>
          {!isNew ? <Pressable onPress={remove} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Delete rate"><Trash2 size={18} color={color.muted} /></Pressable> : null}
        </View>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.form} keyboardShouldPersistTaps="handled">
            <Card style={{ gap: 8 }}>
              <Pick accent={A} icon={Users} caption="Customer" value={customerName} placeholder="Pick the customer" open={sheet === 'customer'} onPress={() => isNew && setSheet('customer')} />
              <Pick accent={A} icon={BadgeCheck} caption="Equipment or manpower" value={type?.t.name ?? null} placeholder="Crane 50 TON, Rigger…" open={sheet === 'type'} onPress={() => isNew && setSheet('type')} />
              {!types.length && !catalogue.isLoading ? <Note text="Add equipment and manpower types in the Service catalogue (web) first." /> : null}
            </Card>
            <Card style={{ gap: 8 }}>
              <Choice accent={A} value={d.rate_unit} onChange={(v) => set({ rate_unit: v })} options={(['Hour', 'Day', 'Job'] as const).map((u) => ({ value: u, label: UNIT[u] }))} />
              <View style={s.half2}>
                <Field style={{ flex: 1 }} accent={A} caption="Price" prefix="SAR" value={d.price} onChangeText={(v) => set({ price: v })} keyboardType="decimal-pad" />
                <Field style={{ flex: 1 }} accent={A} caption="Cost (optional)" prefix="SAR" value={d.cost} onChangeText={(v) => set({ cost: v })} keyboardType="decimal-pad" />
              </View>
              <View style={s.half2}>
                <Pick style={{ flex: 1 }} accent={A} icon={CalendarDays} caption="From" value={dayText(d.from || null)} placeholder="Any time" open={sheet === 'from'} onPress={() => setSheet('from')} />
                <Pick style={{ flex: 1 }} accent={A} icon={CalendarDays} caption="To" value={dayText(d.to || null)} placeholder="No end" open={sheet === 'to'} onPress={() => setSheet('to')} />
              </View>
              {d.from || d.to ? <Pressable onPress={() => set({ from: '', to: '' })}><Text style={s.link}>Clear the dates</Text></Pressable> : null}
              <Field accent={A} caption="Note" value={d.notes} onChangeText={(v) => set({ notes: v })} placeholder="Contract no., minimum hours…" />
              <Choice accent={A} value={d.active ? 'on' : 'off'} onChange={(v) => set({ active: v === 'on' })} options={[{ value: 'on', label: 'In use', icon: Check }, { value: 'off', label: 'Switched off' }]} />
            </Card>
          </ScrollView>
          <View style={s.bar}>
            {error ? <Note tone="bad" text={error} /> : null}
            <Pressable onPress={() => { tap(); void save(); }} disabled={busy} accessibilityRole="button" style={({ pressed }) => [s.save, problem ? { opacity: 0.5 } : null, pressed && { opacity: 0.85 }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <><Check size={18} color="#fff" strokeWidth={3} /><Text style={s.saveText}>{isNew ? 'Add rate' : 'Save'}</Text></>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
        {sheet === 'customer' ? (
          <PickerSheet visible title="Customer" value={d.customer_id} options={(customers.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            onSelect={(v) => { set({ customer_id: v }); setSheet(null); }} onClose={() => setSheet(null)} />
        ) : null}
        {sheet === 'type' ? (
          <PickerSheet visible title="Equipment or manpower" value={d.type_id} emptyText={catalogue.isLoading ? 'Loading…' : 'No equipment or manpower types yet'}
            options={types.map(({ t, sv }) => ({ value: t.id, label: t.name, sub: sv.name }))}
            onSelect={(v) => { const t = types.find((x) => x.t.id === v)?.t; set({ type_id: v, ...(t?.rate_unit && t.rate_unit !== 'Trip' ? { rate_unit: t.rate_unit } : {}), ...(t?.unit_cost != null && !d.cost ? { cost: String(t.unit_cost) } : {}) }); setSheet(null); }}
            onClose={() => setSheet(null)} />
        ) : null}
        <DatePickerModal visible={sheet === 'from' || sheet === 'to'} title={sheet === 'to' ? 'Rate ends' : 'Rate starts'}
          selectedDate={toPicker(sheet === 'to' ? d.to : d.from)}
          onSelectDate={(v) => { set(sheet === 'to' ? { to: fromPicker(v) } : { from: fromPicker(v) }); setSheet(null); }} onClose={() => setSheet(null)} />
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.page },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  stats: { flexDirection: 'row', gap: 8, paddingVertical: 12 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingVertical: 2 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: color.faint, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.ink, borderColor: color.ink },
  toggleText: { fontSize: 13, fontWeight: '600', color: color.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  name: { fontSize: 15, fontWeight: '800', color: color.ink },
  price: { fontSize: 14, fontWeight: '800', color: '#146C3C', fontVariant: ['tabular-nums'] },
  meta: { fontSize: 12.5, fontWeight: '500', color: color.muted },
  sheet: { flex: 1, backgroundColor: color.page },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff' },
  sheetTitle: { flex: 1, fontSize: 19, fontWeight: '800', color: color.ink },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  form: { padding: 16, gap: 12 },
  half2: { flexDirection: 'row', gap: 8 },
  link: { fontSize: 13, fontWeight: '700', color: color.muted },
  bar: { backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, gap: 8, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  save: { flexDirection: 'row', gap: 8, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: '#146C3C' },
  saveText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
});
