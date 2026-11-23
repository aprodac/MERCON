/**
 * Route: /bill-create — record a supplier's bill to pay later; ?id=… edits a draft.
 *   Supplier — one of our 3rd-party carriers (picked) or any other supplier (typed, with names
 *     from earlier bills).
 *   Dates — bill date and when it's due (on receipt / 15 / 30 / 60 days, or a date).
 *   Lines — what it's for and the amount before VAT, each booked to an expense account (needed to
 *     approve; the last account used is remembered on this phone). One-tap common lines.
 *   VAT — none, 15% on top, or the amount typed from their tax invoice.
 * Save as a draft, or save and approve (posts it to the ledger so it can be paid).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarClock, ListPlus, Percent, Plus, Receipt, Store, Trash2 } from 'lucide-react-native';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { tap, type PickerOption } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C, FormHeader, Label, NO_OUTLINE, NumField, PickField, SaveBar, Section, TextField, f, sar } from '../costs/formUi';
import { DateField, MONO, Segments, addDaysYmd, riyadhYmd, todayYmd, ymdText } from '../finance/financeUi';
import { payablesApi, type Bill } from './payablesApi';

const DUE: { value: string; label: string; days: number | null }[] = [
  { value: '0', label: 'On receipt', days: 0 },
  { value: '15', label: '15 days', days: 15 },
  { value: '30', label: '30 days', days: 30 },
  { value: '60', label: '60 days', days: 60 },
  { value: 'date', label: 'Pick a date', days: null },
];
const QUICK = ['Hired truck', 'Truck parts', 'Workshop repair', 'Tyres', 'Office rent', 'Fuel'];
const LAST_ACCOUNT = 'bill.lastExpenseAccount';

interface Line { key: string; description: string; amount: string; accountId: string }
let k = 0;
const newLine = (l?: Partial<Line>): Line => ({ key: `b${++k}`, description: '', amount: '', accountId: '', ...l });
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

export default function BillFormScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editId = typeof id === 'string' && id ? id : null;
  const draft = useQuery({ queryKey: ['bills', 'one', editId], queryFn: () => payablesApi.bill(editId!), enabled: !!editId });
  if (editId && !draft.data) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Edit bill" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>{draft.isError ? <Text style={f.hint}>Couldn’t load this bill.</Text> : <ActivityIndicator color={C.brand} />}</View>
      </SafeAreaView>
    );
  }
  return <BillForm key={editId ?? 'new'} editId={editId} d={draft.data ?? null} />;
}

function BillForm({ editId, d }: { editId: string | null; d: Bill | null }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [kind, setKind] = useState<'carrier' | 'other'>(d?.providerId ? 'carrier' : d ? 'other' : 'other');
  const [providerId, setProviderId] = useState(d?.providerId ?? '');
  const [payee, setPayee] = useState(d?.payee_name ?? '');
  const [billDate, setBillDate] = useState(d ? riyadhYmd(d.bill_date) : todayYmd());
  const [due, setDue] = useState<string>(d?.due_date ? 'date' : '30');
  const [dueDate, setDueDate] = useState(d?.due_date ? riyadhYmd(d.due_date) : '');
  const [lines, setLines] = useState<Line[]>(() => (d?.lines.length ? d.lines.map((l) => newLine({ description: l.description, amount: String(l.amount), accountId: l.account?.id ?? '' })) : [newLine()]));
  const [vatMode, setVatMode] = useState<'none' | '15' | 'typed'>(d ? (d.tax_amount ? 'typed' : 'none') : '15');
  const [vatTyped, setVatTyped] = useState(d?.tax_amount ? String(d.tax_amount) : '');
  const [busy, setBusy] = useState<null | 'draft' | 'approve'>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [lastAccount, setLastAccount] = useState('');

  const suppliers = useQuery({ queryKey: ['bills', 'suppliers'], queryFn: () => payablesApi.suppliers(), staleTime: 10 * 60_000 });
  const accounts = useQuery({ queryKey: ['bills', 'expense-accounts'], queryFn: () => payablesApi.expenseAccounts(), staleTime: 10 * 60_000 });
  const earlier = useQuery({ queryKey: ['bills', 'list'], queryFn: () => payablesApi.bills(), staleTime: 60_000 });

  useEffect(() => { safeSecureStore.getItemAsync(LAST_ACCOUNT).then((v) => v && setLastAccount(v)).catch(() => {}); }, []);

  const dueDays = DUE.find((x) => x.value === due)?.days ?? null;
  const dueYmd = dueDays === null ? dueDate : addDaysYmd(billDate, dueDays);
  const parsed = lines.map((l) => ({ ...l, a: Number(l.amount) || 0, account: l.accountId || lastAccount }));
  const used = parsed.filter((l) => l.description.trim() && l.a > 0);
  const subtotal = r2(used.reduce((a, l) => a + l.a, 0));
  const tax = vatMode === 'none' ? 0 : vatMode === '15' ? r2(subtotal * 0.15) : Number(vatTyped) || 0;
  const total = r2(subtotal + tax);
  const supplierName = kind === 'carrier' ? suppliers.data?.find((p) => p.id === providerId)?.name ?? '' : payee.trim();
  const payeeNames = useMemo(() => [...new Set((earlier.data?.rows ?? []).filter((b) => !b.providerId && b.payee_name).map((b) => b.payee_name!.trim()))].slice(0, 30), [earlier.data]);

  const half = parsed.find((l) => (l.description.trim() || l.a) && (!l.description.trim() || !(l.a > 0)));
  const problems = [
    !supplierName && (kind === 'carrier' ? 'Choose the carrier' : 'Enter the supplier'),
    !used.length && 'Add a line with an amount',
    half && 'Each line needs a description and an amount',
    dueYmd && dueYmd < billDate && 'Due date is before the bill date',
  ].filter(Boolean) as string[];
  const noAccount = used.some((l) => !l.account);

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const save = async (approve: boolean) => {
    if (problems.length || busy || (approve && noAccount)) return;
    setBusy(approve ? 'approve' : 'draft');
    const body = {
      providerId: kind === 'carrier' ? providerId : null,
      payee_name: kind === 'other' ? payee.trim() : null,
      bill_date: `${billDate}T12:00:00+03:00`,
      due_date: dueYmd ? `${dueYmd}T12:00:00+03:00` : null,
      tax_amount: tax,
      lines: used.map((l) => ({ description: l.description.trim(), amount: l.a, accountId: l.account || null })),
    };
    let id = editId;
    try {
      if (editId) await payablesApi.updateBill(editId, body);
      else id = (await payablesApi.createBill(body)).id;
      const acct = used.find((l) => l.account)?.account;
      if (acct) safeSecureStore.setItemAsync(LAST_ACCOUNT, acct).catch(() => {});
      if (approve) await payablesApi.approveBill(id!);
      qc.invalidateQueries({ queryKey: ['bills'] });
      qc.invalidateQueries({ queryKey: ['fin'] });
      router.replace({ pathname: '/bill-details', params: { id: id! } });
    } catch (e) {
      if (approve && id && !editId) { qc.invalidateQueries({ queryKey: ['bills'] }); router.replace({ pathname: '/bill-details', params: { id } }); return; }
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const supplierOptions: PickerOption[] = (suppliers.data ?? []).map((p) => ({ value: p.id, label: p.name, leading: <Face kind="customer" name={p.name} size={30} /> }));
  const accountOptions: PickerOption[] = (accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: a.code }));

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={editId ? `Edit ${d?.ref_id ?? 'draft'}` : 'New bill'} sub="A supplier’s bill to pay later" onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 210 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={Store} tone="violet" title="Supplier">
            <Segments<'carrier' | 'other'> value={kind} onChange={setKind} options={[{ value: 'other', label: 'Any supplier', icon: Store }, { value: 'carrier', label: '3rd-party carrier', icon: Building2 }]} />
            {kind === 'carrier' ? (
              <PickField label="Carrier" title="Which carrier" value={providerId} onChange={setProviderId} options={supplierOptions} placeholder={suppliers.isLoading ? 'Loading…' : supplierOptions.length ? 'Choose a carrier' : 'No carriers yet'} />
            ) : (
              <TextField label="Supplier" value={payee} onChange={setPayee} placeholder="Workshop, tyre shop, landlord…" suggestions={payeeNames} />
            )}
          </Section>

          <Section icon={CalendarClock} tone="blue" title="Dates">
            <DateField label="Bill date (on their invoice)" value={billDate} onChange={setBillDate} />
            <View>
              <Label>Due</Label>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {DUE.map((x) => (
                  <TouchableOpacity key={x.value} style={[s.chip, due === x.value && s.chipOn]} onPress={() => { tap(); if (x.value === 'date') setDueDate(dueYmd); setDue(x.value); }}>
                    <Text style={[s.chipText, due === x.value && s.chipTextOn]}>{x.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            {due === 'date' ? <DateField label="Due date" value={dueDate} onChange={setDueDate} /> : (
              <Text style={f.hint}>{dueYmd ? `Due ${ymdText(dueYmd)}` : ''}</Text>
            )}
          </Section>

          <Section icon={ListPlus} tone="amber" title={`What it’s for${used.length ? ` · ${used.length}` : ''}`}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {QUICK.map((q) => (
                <TouchableOpacity key={q} style={s.quick} onPress={() => { tap(); setLines((ls) => { const empty = ls.find((x) => !x.description.trim() && !x.amount); return empty ? ls.map((x) => (x.key === empty.key ? { ...x, description: q } : x)) : [...ls, newLine({ description: q })]; }); }}>
                  <Plus size={13} color={C.brandDark} /><Text style={s.quickText}>{q}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {parsed.map((l) => (
              <View key={l.key} style={s.line}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput value={l.description} onChangeText={(v) => setLine(l.key, { description: v })} placeholder="What it’s for" placeholderTextColor={C.faint} style={[s.lineDesc, NO_OUTLINE]} accessibilityLabel="Line description" />
                  {lines.length > 1 ? <TouchableOpacity onPress={() => { tap(); setLines((ls) => ls.filter((x) => x.key !== l.key)); }} hitSlop={10} accessibilityLabel="Remove line"><Trash2 size={17} color={C.bad} /></TouchableOpacity> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={s.amt}>
                    <Text style={s.amtLabel}>Amount before VAT</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={s.amtPrefix}>SAR</Text>
                      <TextInput value={l.amount} onChangeText={(t) => setLine(l.key, { amount: t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') })} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={C.faint} style={[s.amtInput, MONO, NO_OUTLINE]} accessibilityLabel="Line amount" />
                    </View>
                  </View>
                  <PickField label="Expense account" title="Book it to" value={l.account} onChange={(v) => setLine(l.key, { accountId: v })} options={accountOptions} placeholder={accounts.isLoading ? 'Loading…' : 'Choose'} style={{ flex: 1.3, minWidth: 0 }} />
                </View>
              </View>
            ))}
            <TouchableOpacity style={s.addLine} onPress={() => { tap(); setLines((ls) => [...ls, newLine()]); }} accessibilityRole="button">
              <Plus size={16} color={C.brand} /><Text style={f.link}>Add a line</Text>
            </TouchableOpacity>
          </Section>

          <Section icon={Percent} tone="green" title="VAT">
            <Segments<'none' | '15' | 'typed'> value={vatMode} onChange={setVatMode} options={[{ value: 'none', label: 'No VAT' }, { value: '15', label: '15% on top' }, { value: 'typed', label: 'Type VAT' }]} />
            {vatMode === 'typed' ? <NumField label="VAT on their tax invoice" value={vatTyped} onChange={setVatTyped} prefix="SAR" /> : null}
          </Section>

          <Section icon={Receipt} tone="gray" title="Bill total">
            <View style={s.sum}>
              <View style={s.sumRow}><Text style={s.sumLabel}>Subtotal</Text><Text style={[s.sumValue, MONO]}>{sar(subtotal)}</Text></View>
              <View style={s.sumRow}><Text style={s.sumLabel}>VAT</Text><Text style={[s.sumValue, MONO]}>{sar(tax)}</Text></View>
              <View style={s.sumTotal}><Text style={s.sumTotalLabel}>To pay</Text><Text style={[s.sumTotalValue, MONO]}>{`SAR ${sar(total)}`}</Text></View>
              {supplierName && total > 0 ? <Text style={s.sumAfter}>{`${supplierName}${dueYmd ? ` · due ${ymdText(dueYmd)}` : ''}`}</Text> : null}
            </View>
            {noAccount && used.length ? <Text style={[f.hint, { color: C.warn }]}>Choose an expense account on each line to approve it now — or save a draft.</Text> : null}
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar
        primary={noAccount ? 'Save draft' : 'Save & approve'}
        onPrimary={() => save(!noAccount)}
        secondary={noAccount ? undefined : 'Save draft'}
        onSecondary={noAccount ? undefined : () => save(false)}
        busy={busy !== null}
        disabled={problems.length > 0}
        note={problems.join(' · ') || null}
        figures={[{ label: 'Subtotal', value: sar(subtotal) }, { label: 'VAT', value: sar(tax) }, { label: 'Total', value: `SAR ${sar(total)}` }]}
        pill={{ text: `${used.length} line${used.length === 1 ? '' : 's'}`, tone: 'none' }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
  chip: { paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: C.field, justifyContent: 'center' },
  chipOn: { backgroundColor: C.ink },
  chipText: { fontSize: 13, fontWeight: '700', color: C.sub },
  chipTextOn: { color: '#fff' },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, height: 32, borderRadius: 16, backgroundColor: C.brandSoft },
  quickText: { fontSize: 12.5, fontWeight: '700', color: C.brandDark },
  line: { backgroundColor: C.field, borderRadius: 14, padding: 10, gap: 8 },
  lineDesc: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: '#fff', borderRadius: 10 },
  amt: { flex: 1, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, minHeight: 52, justifyContent: 'center' },
  amtLabel: { fontSize: 10.5, fontWeight: '700', color: C.sub },
  amtPrefix: { fontSize: 13, fontWeight: '700', color: C.sub },
  amtInput: { flex: 1, fontSize: 17, fontWeight: '800', color: C.ink, paddingVertical: 2 },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  sum: { backgroundColor: C.field, borderRadius: 14, padding: 12, gap: 6 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sumLabel: { fontSize: 13.5, color: C.sub, fontWeight: '600' },
  sumValue: { fontSize: 13.5, color: C.ink, fontWeight: '600' },
  sumTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 8, marginTop: 2 },
  sumTotalLabel: { fontSize: 15, fontWeight: '800', color: C.ink },
  sumTotalValue: { fontSize: 20, fontWeight: '900', color: C.ink },
  sumAfter: { fontSize: 12.5, color: C.sub },
});
