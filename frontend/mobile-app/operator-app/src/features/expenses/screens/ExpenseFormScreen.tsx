/**
 * Route: /expense-add (new) and /expense-add?id=… (edit) — any company expense, laid out like
 * Add cost / Create trip: what it was and how much (with a one-tap 15% VAT), paid now or a bill
 * still to pay, what it is charged to (a trip, a truck, a driver or the company — only the
 * links the category allows, the same rules the API checks), who was paid, how and from which
 * account, and a receipt photo. The bottom bar shows amount, VAT and what it is charged to.
 * Fuel and maintenance keep their own forms (litres, odometer, workshop) and are linked at the top.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2, CheckCircle2, ChevronRight, Clock, FileBadge, Fuel, Receipt, Route as RouteIcon, StickyNote, Truck, UserRound, Wallet, Wrench,
} from 'lucide-react-native';
import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS, LEGACY_EXPENSE_CATEGORIES, expenseCategoryRule, expenseLinkProblem, type ExpenseLinkKind } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { niceName, tap, type PickerOption } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { costsApi } from '../../costs/costsApi';
import { C, FormHeader, NumField, PickField, ReceiptField, Row, SaveBar, Section, TextField, WhenField, f, iconOptions, sar } from '../../costs/formUi';
import { TruckField, useTrucks } from '../../costs/TruckField';
import { financeApi, type Expense, type ExpenseInput } from '../../finance/financeApi';
import { DateField, PAYMENT_METHOD_ICON, Segments, categoryMeta, riyadhYmd } from '../../finance/financeUi';

/** Fuel and truck maintenance have their own forms (litres / odometer, workshop / job). */
const OWN_FORM: Record<string, { route: '/fuel-add' | '/maintenance-add'; label: string; sub: string }> = {
  Fuel: { route: '/fuel-add', label: 'Fuel fill', sub: 'Litres, price, odometer — the fuel log' },
  'Vehicle Maintenance': { route: '/maintenance-add', label: 'Truck service', sub: 'Workshop, job, parts — maintenance' },
};

const LINK_LABEL: Record<ExpenseLinkKind, { label: string; icon: typeof Truck }> = {
  company: { label: 'Company', icon: Building2 },
  trip: { label: 'Trip', icon: RouteIcon },
  vehicle: { label: 'Truck', icon: Truck },
  driver: { label: 'Driver', icon: UserRound },
};
const LINK_ORDER: ExpenseLinkKind[] = ['company', 'trip', 'vehicle', 'driver'];

const vatOf = (gross: number, rate = 15) => Math.round((gross * rate / (100 + rate)) * 100) / 100;

export default function ExpenseFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; category?: string }>();
  const editId = typeof params.id === 'string' && params.id ? params.id : null;
  const existing = useQuery({ queryKey: ['expenses', 'one', editId], queryFn: () => financeApi.expense(editId!), enabled: !!editId });

  if (editId && !existing.data) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Edit expense" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>
          {existing.isError ? <Text style={f.hint}>Couldn’t load this expense.</Text> : <ActivityIndicator color={C.brand} />}
        </View>
      </SafeAreaView>
    );
  }
  return <ExpenseForm key={editId ?? 'new'} editId={editId} initial={existing.data ?? null} startCategory={typeof params.category === 'string' && params.category ? params.category : 'Toll & Parking'} />;
}

function ExpenseForm({ editId, initial: e, startCategory }: { editId: string | null; initial: Expense | null; startCategory: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  // Edit: the form starts from the saved expense.
  const [category, setCategory] = useState(e?.category ?? startCategory);
  const [status, setStatus] = useState<'Paid' | 'Pending'>(e?.status === 'Pending' ? 'Pending' : 'Paid');
  const [at, setAt] = useState(() => (e ? new Date(e.expense_date) : new Date()));
  const [amount, setAmount] = useState(e ? String(e.amount) : '');
  const [vat, setVat] = useState(e?.vat_amount ? String(e.vat_amount) : '');
  const [linkPick, setLink] = useState<ExpenseLinkKind>(e?.trip ? 'trip' : e?.vehicle ? 'vehicle' : e?.driver ? 'driver' : 'company');
  const [vehicleId, setVehicleId] = useState(e?.vehicle?.id ?? '');
  const [driverId, setDriverId] = useState(e?.driver?.id ?? '');
  const [tripId, setTripId] = useState(e?.trip?.id ?? '');
  const [payee, setPayee] = useState(e?.payee ?? '');
  const [method, setMethod] = useState<string>(e?.payment_method ?? 'Cash');
  const [accountId, setAccountId] = useState(e?.paymentAccountId ?? '');
  const [billIssued, setBillIssued] = useState(e?.bill_issued_date ? riyadhYmd(e.bill_issued_date) : '');
  const [note, setNote] = useState(e?.description ?? '');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(e?.receipt_url ? { uri: e.receipt_url, uploaded: true } : null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const rule = expenseCategoryRule(category);
  const links = LINK_ORDER.filter((k) => rule.allowed.includes(k) || (k === 'company' && rule.needsTruckWhenPaid && status === 'Pending'));
  // A link the category (or Paid / Pending) no longer allows falls back to the first allowed one.
  const link = links.includes(linkPick) ? linkPick : links[0];

  const accounts = useQuery({ queryKey: ['finance', 'payment-accounts'], queryFn: () => operatorService.paymentAccounts(), staleTime: 10 * 60_000 });
  const drivers = useQuery({ queryKey: ['drivers', 'lookup'], queryFn: () => operatorService.driversLookup(), staleTime: 10 * 60_000, enabled: link === 'driver' });
  const trips = useQuery({ queryKey: ['finance', 'recent-trips'], queryFn: () => financeApi.recentTrips(), staleTime: 2 * 60_000, enabled: link === 'trip' });
  const trucks = useTrucks();
  const payees = useQuery({ queryKey: ['expenses', 'payees'], queryFn: () => financeApi.expenseSummary({}), staleTime: 10 * 60_000 });


  const categoryOptions = useMemo(() => {
    const list = [...EXPENSE_CATEGORIES].filter((c) => !OWN_FORM[c] || (editId && c === category));
    if (editId && !list.includes(category as any)) list.push(category as any);
    return iconOptions(list.map((c) => ({ value: c, label: c, icon: categoryMeta(c).icon, tone: categoryMeta(c).tone, sub: LEGACY_EXPENSE_CATEGORIES.includes(c) ? 'Old category' : undefined })));
  }, [editId, category]);
  const methodOptions = iconOptions(EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m, icon: PAYMENT_METHOD_ICON[m] })));
  const accountOptions: PickerOption[] = useMemo(() => [
    { value: '', label: 'Not set', sub: 'Choose later on the web' },
    ...(accounts.data ?? []).map((a) => ({ value: a.accountId, label: a.name, sub: a.is_cash ? 'Cash' : 'Bank' })),
  ], [accounts.data]);
  const driverOptions: PickerOption[] = useMemo(() => (drivers.data ?? []).map((d: any) => {
    const name = niceName(`${d.first_name ?? ''} ${d.last_name ?? ''}`.trim()) || 'Driver';
    return { value: d.id, label: name, sub: [d.ref_id, d.assignedVehicle?.plate_number].filter(Boolean).join(' · '), leading: <Face kind="driver" name={name} image={d.avatar_url ?? null} size={30} /> };
  }), [drivers.data]);
  const tripOptions: PickerOption[] = useMemo(() => {
    const rows: PickerOption[] = (trips.data ?? []).map((t) => ({
      value: t.id,
      label: t.ref_id ?? 'Trip',
      sub: [t.plate, [t.origin, t.destination].filter(Boolean).join(' → ')].filter(Boolean).join(' · '),
    }));
    // An older trip an expense is already on may not be in the recent list.
    const cur = e?.trip;
    if (cur && !rows.some((r) => r.value === cur.id)) rows.unshift({ value: cur.id, label: cur.ref_id ?? 'Trip', sub: 'This expense’s trip' });
    return rows;
  }, [trips.data, e]);

  const A = Number(amount);
  const V = Number(vat || 0);
  const cat = categoryMeta(category);
  const linkProblem = expenseLinkProblem({
    category,
    status,
    tripId: link === 'trip' ? tripId || null : null,
    vehicleId: link === 'vehicle' ? vehicleId || null : null,
    driverId: link === 'driver' ? driverId || null : null,
  });
  const problems = [
    !(A > 0) && 'Enter the amount',
    V > 0 && V >= A && 'VAT must be less than the amount',
    link === 'trip' && !tripId && 'Choose the trip',
    link === 'vehicle' && !vehicleId && 'Choose the truck',
    link === 'driver' && !driverId && 'Choose the driver',
    linkProblem,
  ].filter(Boolean) as string[];

  const reset = () => { setAmount(''); setVat(''); setNote(''); setPhoto(null); setBillIssued(''); };

  const save = async (another: boolean) => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const receipt = photo ? (photo.uploaded ? photo.uri : await costsApi.uploadReceipt(photo)) : null;
      const body: ExpenseInput = {
        category,
        status,
        amount: A,
        vat_amount: V || 0,
        expense_date: at.toISOString(),
        trip_id: link === 'trip' ? tripId : null,
        vehicle_id: link === 'vehicle' ? vehicleId : null,
        driver_id: link === 'driver' ? driverId : null,
        payee: payee.trim() || null,
        description: note.trim() || null,
        payment_method: status === 'Paid' ? method : null,
        payment_account_id: status === 'Paid' ? accountId || null : null,
        bill_issued_date: billIssued ? `${billIssued}T12:00:00+03:00` : null,
        bill_paid_date: status === 'Paid' ? at.toISOString() : null,
        receipt_url: receipt,
      };
      let saved: Expense;
      if (editId) saved = await financeApi.updateExpense(editId, body);
      else saved = await financeApi.createExpense(body);
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['costs'] });
      setToast({ text: `${editId ? 'Updated' : 'Saved'} ${saved.ref_id ?? cat.short} · SAR ${sar(A)}` });
      if (another) reset();
      else setTimeout(() => router.back(), 450);
    } catch (err) {
      setToast({ text: (err as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const chargedTo = link === 'company' ? 'Company'
    : link === 'trip' ? tripOptions.find((t) => t.value === tripId)?.label ?? '—'
      : link === 'vehicle' ? trucks.data?.find((t) => t.id === vehicleId)?.plate_number ?? '—'
        : driverOptions.find((d) => d.value === driverId)?.label.split(' ')[0] ?? '—';

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={editId ? `Edit ${e?.ref_id ?? 'expense'}` : 'New expense'} sub={editId ? cat.short : 'Any company cost: salary, rent, fees, tolls…'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 200 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {!editId ? (
            <View style={s.shortcuts}>
              {Object.values(OWN_FORM).map((o) => (
                <TouchableOpacity key={o.route} style={s.shortcut} onPress={() => { tap(); router.replace(o.route); }} accessibilityRole="button" accessibilityLabel={o.label}>
                  {o.route === '/fuel-add' ? <Fuel size={16} color={C.brand} /> : <Wrench size={16} color={C.brand} />}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.shortcutTitle}>{o.label}</Text>
                    <Text style={s.shortcutSub} numberOfLines={1}>{o.sub}</Text>
                  </View>
                  <ChevronRight size={15} color={C.faint} />
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          <Section icon={Receipt} tone="coral" title="What was it">
            <PickField label="Type" title="Type of expense" value={category} onChange={setCategory} options={categoryOptions} />
            <Row>
              <NumField label="Amount (VAT incl.)" value={amount} onChange={setAmount} prefix="SAR" big />
              <NumField
                label="VAT inside"
                value={vat}
                onChange={setVat}
                prefix="SAR"
                placeholder="0"
                big
                warn={V > 0 && A > 0 && V >= A ? 'Must be less than the amount' : null}
                hint={A > 0 ? (
                  <Text onPress={() => { tap(); setVat(String(vatOf(A))); }} style={f.link} accessibilityRole="button">{`15% → ${sar(vatOf(A))}`}</Text>
                ) : 'From the tax invoice'}
              />
            </Row>
            <Segments<'Paid' | 'Pending'>
              value={status}
              onChange={setStatus}
              options={[{ value: 'Paid', label: 'Paid', icon: CheckCircle2 }, { value: 'Pending', label: 'Bill to pay', icon: Clock }]}
            />
            <WhenField value={at} onChange={setAt} label={status === 'Paid' ? 'Paid on' : 'Recorded on'} compact />
            {status === 'Pending' ? (
              <DateField label="Bill date (on the supplier’s invoice)" value={billIssued} onChange={setBillIssued} placeholder="Optional" clearable />
            ) : null}
          </Section>

          <Section icon={Truck} tone="blue" title="Charged to">
            {links.length > 1 ? (
              <Segments<ExpenseLinkKind> value={link} onChange={setLink} options={links.map((k) => ({ value: k, label: LINK_LABEL[k].label, icon: LINK_LABEL[k].icon }))} />
            ) : (
              <Text style={f.hint}>{`A ${category.toLowerCase()} expense is always charged to the ${LINK_LABEL[links[0]].label.toLowerCase()}.`}</Text>
            )}
            {link === 'trip' ? (
              <PickField label="Trip" title="Which trip" value={tripId} onChange={setTripId} options={tripOptions} placeholder={trips.isLoading ? 'Loading trips…' : 'Choose a trip'} />
            ) : null}
            {link === 'vehicle' ? <TruckField label="Truck" value={vehicleId} onChange={setVehicleId} /> : null}
            {link === 'driver' ? (
              <PickField label="Driver" title="Which driver" value={driverId} onChange={setDriverId} options={driverOptions} placeholder={drivers.isLoading ? 'Loading drivers…' : 'Choose a driver'} />
            ) : null}
            <Text style={f.hint}>
              {link === 'trip' ? 'Comes off that trip’s profit, and counts on its truck.' : link === 'vehicle' ? 'Counts in that truck’s profit.' : link === 'driver' ? 'Recorded against the driver.' : 'Company overhead — not on any truck or trip.'}
            </Text>
            <TextField
              label="Paid to"
              value={payee}
              onChange={setPayee}
              placeholder={category === 'Salary' ? 'Employee name' : category === 'Rent' ? 'Landlord' : 'Shop, office or supplier'}
              suggestions={(payees.data?.top_payees ?? []).map((p) => p.payee)}
            />
          </Section>

          <Section icon={status === 'Paid' ? Wallet : FileBadge} tone="amber" title={status === 'Paid' ? 'Payment' : 'Bill'}>
            {status === 'Paid' ? (
              <Row>
                <PickField label="Paid with" title="Paid with" value={method} onChange={setMethod} options={methodOptions} style={{ flex: 1, minWidth: 0 }} />
                <PickField label="From account" title="Paid from" value={accountId} onChange={setAccountId} options={accountOptions} placeholder="Not set" style={{ flex: 1, minWidth: 0 }} />
              </Row>
            ) : (
              <Text style={f.hint}>Saved as a bill still to pay. Mark it paid from its page when the money goes out.</Text>
            )}
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo && !photo.uploaded} label="Receipt / invoice photo" />
            <TextField label="Note" value={note} onChange={setNote} placeholder="What it was for (optional)" multiline />
          </Section>
          {!editId ? (
            <View style={s.foot}><StickyNote size={13} color={C.faint} /><Text style={s.footText}>Posts to the ledger automatically when the accounts are set up.</Text></View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar
        primary={editId ? 'Save changes' : 'Save expense'}
        onPrimary={() => save(false)}
        secondary={editId ? undefined : 'Save & next'}
        onSecondary={editId ? undefined : () => save(true)}
        busy={busy}
        disabled={problems.length > 0}
        note={problems.join(' · ') || null}
        figures={[
          // Whole riyals print without decimals so three figures and the pill fit on a phone.
          { label: 'Amount SAR', value: A > 0 ? sar(A, Number.isInteger(A) ? 0 : 2) : '—' },
          { label: 'VAT', value: V > 0 ? sar(V, Number.isInteger(V) ? 0 : 2) : '—' },
          { label: 'Charged to', value: chargedTo },
        ]}
        pill={{ text: status === 'Paid' ? cat.short : 'Bill to pay', tone: status === 'Paid' ? 'none' : 'warn' }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
  shortcuts: { flexDirection: 'row', gap: 8 },
  shortcut: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderColor: C.line },
  shortcutTitle: { fontSize: 13, fontWeight: '800', color: C.ink },
  shortcutSub: { fontSize: 11, color: C.sub, fontWeight: '500' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  footText: { fontSize: 12, color: C.faint, fontWeight: '500', flex: 1 },
});
