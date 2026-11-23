/**
 * Route: /expense-add (new) · /expense-add?id=… (edit) · /expense-add?from=… (a copy of an
 * expense, dated now) · /expense-add?trip=… (on that trip) — any company expense.
 *
 * Top to bottom:
 *   Scan receipt — a photo of the receipt is read with AI (POST /expenses/scan-receipt) and fills
 *     the amount, VAT, who was paid, the date, the type and a note; the operator checks and saves.
 *   What was it — the type as icon tiles; amount with VAT: none / 15% inside (follows the amount) /
 *     typed from the tax invoice, and the net cost; paid now or a bill to pay; when.
 *   Charged to — company / trip / truck / driver, only what the type allows (the API's rules); a
 *     trip shows the truck and driver it counts on.
 *   Paid to — suggestions from earlier expenses, with "last time" (amount, type, date) one tap away.
 *   Payment — method and the account it came from (remembered per method on this phone), receipt, note.
 * A warning shows when an expense with the same amount and payee / type was entered in the last
 * 3 days (likely a duplicate). Fuel and truck maintenance keep their own forms (linked at the top).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Building2, Camera, CheckCircle2, ChevronRight, Clock, FileBadge, Fuel, History, ImageIcon, MoreHorizontal, Receipt, Route as RouteIcon,
  ScanLine, Sparkles, StickyNote, Truck, UserRound, Wallet, Wrench,
} from 'lucide-react-native';
import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS, LEGACY_EXPENSE_CATEGORIES, expenseCategoryRule, expenseLinkProblem, type ExpenseLinkKind } from '@mercon/shared-types';
import { capturePhoto, pickFromGallery, type CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { niceName, tap, type PickerOption } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { costsApi } from '../../costs/costsApi';
import { C, FormHeader, NumField, PickField, ReceiptField, Row, SaveBar, Section, TextField, TileChoice, WhenField, f, iconOptions, sar } from '../../costs/formUi';
import { TruckField, useTrucks } from '../../costs/TruckField';
import { financeApi, type Expense, type ExpenseInput, type ReceiptRead } from '../../finance/financeApi';
import { DateField, PAYMENT_METHOD_ICON, Segments, categoryMeta, riyadhYmd, ymdText } from '../../finance/financeUi';

/** Fuel and truck maintenance have their own forms (litres / odometer, workshop / job). */
const OWN_FORM: Record<string, { route: '/fuel-add' | '/maintenance-add'; label: string; sub: string }> = {
  Fuel: { route: '/fuel-add', label: 'Fuel fill', sub: 'Litres, price, odometer' },
  'Vehicle Maintenance': { route: '/maintenance-add', label: 'Truck service', sub: 'Workshop, job, parts' },
};

const LINK_LABEL: Record<ExpenseLinkKind, { label: string; icon: typeof Truck }> = {
  company: { label: 'Company', icon: Building2 },
  trip: { label: 'Trip', icon: RouteIcon },
  vehicle: { label: 'Truck', icon: Truck },
  driver: { label: 'Driver', icon: UserRound },
};
const LINK_ORDER: ExpenseLinkKind[] = ['company', 'trip', 'vehicle', 'driver'];

type VatMode = 'none' | 'auto' | 'typed';
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const vatOf = (gross: number, rate = 15) => r2((gross * rate) / (100 + rate));
const PAY_FROM_KEY = (method: string) => `expense.payFrom.${method.replace(/\W+/g, '_')}`;

export default function ExpenseFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; from?: string; category?: string; trip?: string }>();
  const editId = typeof params.id === 'string' && params.id ? params.id : null;
  const fromId = !editId && typeof params.from === 'string' && params.from ? params.from : null;
  const sourceId = editId ?? fromId;
  const existing = useQuery({ queryKey: ['expenses', 'one', sourceId], queryFn: () => financeApi.expense(sourceId!), enabled: !!sourceId });

  if (sourceId && !existing.data) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title={editId ? 'Edit expense' : 'Copy expense'} onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>
          {existing.isError ? <Text style={f.hint}>Couldn’t load this expense.</Text> : <ActivityIndicator color={C.brand} />}
        </View>
      </SafeAreaView>
    );
  }
  return (
    <ExpenseForm
      key={sourceId ?? 'new'}
      editId={editId}
      copy={!!fromId}
      initial={existing.data ?? null}
      startCategory={typeof params.category === 'string' && params.category ? params.category : 'Toll & Parking'}
      startTrip={typeof params.trip === 'string' ? params.trip : ''}
    />
  );
}

function ExpenseForm({ editId, copy, initial: e, startCategory, startTrip }: { editId: string | null; copy: boolean; initial: Expense | null; startCategory: string; startTrip: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  // Edit: from the saved expense. Copy: the same, dated now, without its receipt.
  const [category, setCategory] = useState(e?.category ?? startCategory);
  const [status, setStatus] = useState<'Paid' | 'Pending'>(e?.status === 'Pending' ? 'Pending' : 'Paid');
  const [at, setAt] = useState(() => (e && !copy ? new Date(e.expense_date) : new Date()));
  const [amount, setAmount] = useState(e ? String(e.amount) : '');
  const [vatMode, setVatMode] = useState<VatMode>(e?.vat_amount ? 'typed' : 'none');
  const [vatTyped, setVatTyped] = useState(e?.vat_amount ? String(e.vat_amount) : '');
  const [linkPick, setLink] = useState<ExpenseLinkKind>(e?.trip || startTrip ? 'trip' : e?.vehicle ? 'vehicle' : e?.driver ? 'driver' : 'company');
  const [vehicleId, setVehicleId] = useState(e?.vehicle?.id ?? '');
  const [driverId, setDriverId] = useState(e?.driver?.id ?? '');
  const [tripId, setTripId] = useState(e?.trip?.id ?? startTrip);
  const [payee, setPayee] = useState(e?.payee ?? '');
  const [method, setMethod] = useState<string>(e?.payment_method ?? 'Cash');
  const [accountId, setAccountId] = useState(e && !copy ? e.paymentAccountId ?? '' : '');
  const [billIssued, setBillIssued] = useState(e?.bill_issued_date && !copy ? riyadhYmd(e.bill_issued_date) : '');
  const [note, setNote] = useState(e?.description ?? '');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(e?.receipt_url && !copy ? { uri: e.receipt_url, uploaded: true } : null);
  const [moreTypes, setMoreTypes] = useState(false);
  const [scan, setScan] = useState<{ state: 'idle' | 'reading' | 'done' | 'failed'; read?: ReceiptRead; error?: string }>({ state: 'idle' });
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
  // Recent expenses: payee suggestions, "last time" and the duplicate check.
  const recent = useQuery({ queryKey: ['expenses', 'recent-for-form'], queryFn: () => financeApi.expenses({}), staleTime: 2 * 60_000 });

  // Paid from: remembered per payment method on this phone (new expenses only).
  useEffect(() => {
    if (editId || status !== 'Paid') return;
    let live = true;
    safeSecureStore.getItemAsync(PAY_FROM_KEY(method)).then((v) => { if (live && v) setAccountId((cur) => cur || v); }).catch(() => {});
    return () => { live = false; };
  }, [method, status, editId]);

  /* ── Options ── */
  const typeList = useMemo(() => {
    const list = [...EXPENSE_CATEGORIES].filter((c) => !OWN_FORM[c] || (editId && c === category)) as string[];
    if (editId && !list.includes(category)) list.push(category);
    return list;
  }, [editId, category]);
  // The six used most first as tiles; the rest behind "More".
  const MAIN = ['Toll & Parking', 'Salary', 'Rent', 'Government Fees', 'Tyres', 'Utilities'];
  const tiles = (moreTypes ? typeList : typeList.filter((c) => MAIN.includes(c) || c === category)).map((c) => ({ value: c, label: categoryMeta(c).short, icon: categoryMeta(c).icon, tone: categoryMeta(c).tone }));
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
    const cur = e?.trip;
    if (cur && !rows.some((r) => r.value === cur.id)) rows.unshift({ value: cur.id, label: cur.ref_id ?? 'Trip', sub: 'This expense’s trip' });
    return rows;
  }, [trips.data, e]);
  const pickedTrip = trips.data?.find((t) => t.id === tripId) ?? null;

  /* ── Figures ── */
  const A = Number(amount);
  const V = vatMode === 'none' ? 0 : vatMode === 'auto' ? (A > 0 ? vatOf(A) : 0) : Number(vatTyped || 0);
  const net = A > 0 ? r2(A - V) : 0;
  const cat = categoryMeta(category);

  /* ── Earlier expenses ── */
  const others = useMemo(() => (recent.data ?? []).filter((x) => x.id !== editId), [recent.data, editId]);
  const payeeNames = useMemo(() => [...new Set(others.map((x) => x.payee?.trim()).filter((p): p is string => !!p))].slice(0, 40), [others]);
  const lastTime = useMemo(() => {
    const p = payee.trim().toLowerCase();
    if (p.length < 2) return null;
    return others.filter((x) => x.payee?.trim().toLowerCase() === p).sort((a, b) => b.expense_date.localeCompare(a.expense_date))[0] ?? null;
  }, [others, payee]);
  const duplicates = useMemo(() => {
    if (!(A > 0)) return [];
    const p = payee.trim().toLowerCase();
    return others.filter((x) => Math.abs(x.amount - A) < 0.5
      && Math.abs(new Date(x.expense_date).getTime() - at.getTime()) <= 3 * 86_400_000
      && ((p && x.payee?.trim().toLowerCase() === p) || x.category === category)).slice(0, 2);
  }, [others, A, payee, at, category]);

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

  /* ── Scan a receipt ── */
  const scanFrom = async (from: 'camera' | 'gallery') => {
    if (scan.state === 'reading') return;
    let shot: CapturedPhoto | null = null;
    try {
      shot = from === 'camera' ? await capturePhoto() : await pickFromGallery();
    } catch (err) {
      setToast({ text: (err as Error).message, error: true });
      return;
    }
    if (!shot) return;
    tap();
    setPhoto(shot);
    setScan({ state: 'reading' });
    try {
      const url = await costsApi.uploadReceipt(shot);
      setPhoto({ ...shot, uri: url, uploaded: true });
      const read = await financeApi.scanReceipt(url);
      apply(read);
      setScan({ state: 'done', read });
    } catch (err) {
      setScan({ state: 'failed', error: (err as Error).message });
    }
  };

  /** Puts what the receipt says into the form (the operator checks it before saving). */
  const apply = (r: ReceiptRead) => {
    if (r.total_amount) setAmount(String(r.total_amount));
    if (r.vat_amount) { setVatMode('typed'); setVatTyped(String(r.vat_amount)); } else if (r.total_amount) setVatMode('none');
    if (r.vendor) setPayee(r.vendor);
    if (r.date) setAt(new Date(`${r.date}T12:00:00+03:00`));
    if (r.category && !OWN_FORM[r.category] && (EXPENSE_CATEGORIES as readonly string[]).includes(r.category)) setCategory(r.category);
    const bits = [r.description, r.invoice_number ? `Invoice ${r.invoice_number}` : null, r.vendor_vat_number ? `VAT no. ${r.vendor_vat_number}` : null].filter(Boolean);
    if (bits.length && !note.trim()) setNote(bits.join(' · '));
  };

  const reset = () => { setAmount(''); setVatTyped(''); setVatMode('none'); setNote(''); setPhoto(null); setBillIssued(''); setScan({ state: 'idle' }); };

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
      const saved = editId ? await financeApi.updateExpense(editId, body) : await financeApi.createExpense(body);
      if (status === 'Paid' && accountId) safeSecureStore.setItemAsync(PAY_FROM_KEY(method), accountId).catch(() => {});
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
  const dmy = (iso: string) => ymdText(riyadhYmd(iso), false);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader
        title={editId ? `Edit ${e?.ref_id ?? 'expense'}` : copy ? 'Copy of an expense' : 'New expense'}
        sub={editId ? cat.short : copy ? `From ${e?.ref_id ?? 'an expense'} · dated now` : 'Scan a receipt or type it in'}
        onBack={() => router.back()}
      />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 200 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {!editId ? (
            <View style={s.scan}>
              <View style={s.scanHead}>
                <View style={s.scanIcon}><ScanLine size={19} color="#fff" /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.scanTitle}>Scan the receipt</Text>
                  <Text style={s.scanSub} numberOfLines={2}>
                    {scan.state === 'reading' ? 'Reading the receipt…'
                      : scan.state === 'done' ? 'Filled from the receipt — check the figures below.'
                        : scan.state === 'failed' ? scan.error ?? 'Couldn’t read it. Type the figures.'
                          : 'Amount, VAT, who was paid and the date are filled for you.'}
                  </Text>
                </View>
                {scan.state === 'reading' ? <ActivityIndicator color="#fff" /> : scan.state === 'done' ? <Sparkles size={18} color="#F5C57A" /> : null}
              </View>
              <View style={s.scanBtns}>
                <TouchableOpacity style={s.scanBtn} onPress={() => scanFrom('camera')} disabled={scan.state === 'reading'} accessibilityRole="button">
                  <Camera size={16} color="#fff" /><Text style={s.scanBtnText}>Take photo</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.scanBtn} onPress={() => scanFrom('gallery')} disabled={scan.state === 'reading'} accessibilityRole="button">
                  <ImageIcon size={16} color="#fff" /><Text style={s.scanBtnText}>From photos</Text>
                </TouchableOpacity>
              </View>
              {scan.state === 'done' && scan.read ? (
                <View style={s.readRow}>
                  {[
                    scan.read.total_amount ? `SAR ${sar(scan.read.total_amount)}` : null,
                    scan.read.vat_amount ? `VAT ${sar(scan.read.vat_amount)}` : null,
                    scan.read.vendor,
                    scan.read.date ? ymdText(scan.read.date, false) : null,
                  ].filter(Boolean).map((t) => <View key={t as string} style={s.readChip}><Text style={s.readChipText} numberOfLines={1}>{t}</Text></View>)}
                </View>
              ) : null}
            </View>
          ) : null}

          {duplicates.length ? (
            <View style={s.dup}>
              <AlertTriangle size={16} color="#A15C07" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.dupTitle}>Already entered?</Text>
                {duplicates.map((x) => (
                  <Text key={x.id} style={s.dupText} onPress={() => router.push({ pathname: '/expense-details', params: { id: x.id } })}>
                    {`${x.ref_id ?? 'An expense'} · SAR ${sar(x.amount)} · ${x.payee ?? categoryMeta(x.category).short} · ${dmy(x.expense_date)}`}
                    <Text style={f.link}>  Open</Text>
                  </Text>
                ))}
              </View>
            </View>
          ) : null}

          <Section icon={Receipt} tone="coral" title="What was it" right={!editId ? (
            <TouchableOpacity onPress={() => { tap(); setMoreTypes((m) => !m); }} hitSlop={8}><Text style={f.link}>{moreTypes ? 'Fewer' : 'All types'}</Text></TouchableOpacity>
          ) : undefined}>
            <TileChoice value={category} onChange={setCategory} options={tiles} columns={3} />
            {!moreTypes && !editId ? (
              <TouchableOpacity style={s.moreTypes} onPress={() => { tap(); setMoreTypes(true); }} accessibilityRole="button">
                <MoreHorizontal size={15} color={C.sub} /><Text style={s.moreTypesText}>{`More types · ${typeList.length - tiles.length} more`}</Text>
              </TouchableOpacity>
            ) : null}
            {LEGACY_EXPENSE_CATEGORIES.includes(category) ? <Text style={f.hint}>An old type, kept as it was saved.</Text> : null}
            <NumField label="Amount paid (VAT included)" value={amount} onChange={setAmount} prefix="SAR" big />
            <View style={{ gap: 6 }}>
              <Segments<VatMode>
                value={vatMode}
                onChange={setVatMode}
                options={[{ value: 'none', label: 'No VAT' }, { value: 'auto', label: '15% inside' }, { value: 'typed', label: 'Type VAT' }]}
              />
              {vatMode === 'typed' ? (
                <NumField label="VAT on the tax invoice" value={vatTyped} onChange={setVatTyped} prefix="SAR" warn={V > 0 && A > 0 && V >= A ? 'Must be less than the amount' : null} />
              ) : null}
              {A > 0 ? (
                <View style={s.netRow}>
                  <Text style={s.netLabel}>{V > 0 ? `VAT ${sar(V)} · cost without VAT` : 'Cost'}</Text>
                  <Text style={s.netValue}>{`SAR ${sar(net)}`}</Text>
                </View>
              ) : null}
            </View>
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
              {link === 'trip'
                ? pickedTrip ? `Comes off ${pickedTrip.ref_id ?? 'the trip'}’s profit${pickedTrip.plate ? ` and counts on ${pickedTrip.plate}` : ''}${pickedTrip.driver ? ` · ${niceName(pickedTrip.driver)}` : ''}.` : 'Comes off that trip’s profit, and counts on its truck.'
                : link === 'vehicle' ? 'Counts in that truck’s profit.' : link === 'driver' ? 'Recorded against the driver.' : 'Company overhead — not on any truck or trip.'}
            </Text>
          </Section>

          <Section icon={status === 'Paid' ? Wallet : FileBadge} tone="amber" title={status === 'Paid' ? 'Paid to & payment' : 'Supplier & bill'}>
            <TextField
              label={status === 'Paid' ? 'Paid to' : 'Supplier'}
              value={payee}
              onChange={setPayee}
              placeholder={category === 'Salary' ? 'Employee name' : category === 'Rent' ? 'Landlord' : 'Shop, office or supplier'}
              suggestions={payeeNames}
            />
            {lastTime ? (
              <TouchableOpacity style={s.last} activeOpacity={0.75} onPress={() => { tap(); setCategory(lastTime.category); if (!amount) setAmount(String(lastTime.amount)); if (lastTime.payment_method) setMethod(lastTime.payment_method); }} accessibilityRole="button">
                <History size={15} color={C.sub} />
                <Text style={s.lastText} numberOfLines={1}>{`Last time: SAR ${sar(lastTime.amount)} · ${categoryMeta(lastTime.category).short} · ${dmy(lastTime.expense_date)}`}</Text>
                <Text style={f.link}>Use</Text>
              </TouchableOpacity>
            ) : null}
            {status === 'Paid' ? (
              <Row>
                <PickField label="Paid with" title="Paid with" value={method} onChange={(m) => { setMethod(m); setAccountId(''); }} options={methodOptions} style={{ flex: 1, minWidth: 0 }} />
                <PickField label="From account" title="Paid from" value={accountId} onChange={setAccountId} options={accountOptions} placeholder="Not set" style={{ flex: 1, minWidth: 0 }} />
              </Row>
            ) : (
              <Text style={f.hint}>Saved as a bill still to pay. Mark it paid from its page when the money goes out.</Text>
            )}
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => { setPhoto(null); setScan({ state: 'idle' }); }} uploading={(busy || scan.state === 'reading') && !!photo && !photo.uploaded} label="Receipt / invoice photo" />
            <TextField label="Note" value={note} onChange={setNote} placeholder="What it was for, invoice number (optional)" multiline />
          </Section>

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
        disabled={problems.length > 0 || scan.state === 'reading'}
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
  scan: { backgroundColor: C.ink, borderRadius: 18, padding: 14, gap: 12 },
  scanHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  scanIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  scanTitle: { fontSize: 15.5, fontWeight: '800', color: '#fff' },
  scanSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.72)', marginTop: 1 },
  scanBtns: { flexDirection: 'row', gap: 8 },
  scanBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.13)' },
  scanBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  readRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  readChip: { backgroundColor: 'rgba(255,255,255,0.13)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, maxWidth: '100%' },
  readChipText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  dup: { flexDirection: 'row', gap: 10, backgroundColor: '#FFF7E6', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#F5D9A6' },
  dupTitle: { fontSize: 14, fontWeight: '800', color: '#7A4A06' },
  dupText: { fontSize: 13, color: '#7A4A06', marginTop: 3 },
  moreTypes: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 2 },
  moreTypesText: { fontSize: 13, fontWeight: '700', color: C.sub },
  netRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.field, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  netLabel: { fontSize: 13, color: C.sub, fontWeight: '600' },
  netValue: { fontSize: 15, fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'] },
  last: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.field, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginTop: -4 },
  lastText: { flex: 1, fontSize: 13, color: C.sub, fontWeight: '600' },
  shortcuts: { flexDirection: 'row', gap: 8 },
  shortcut: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderColor: C.line },
  shortcutTitle: { fontSize: 13, fontWeight: '800', color: C.ink },
  shortcutSub: { fontSize: 11, color: C.sub, fontWeight: '500' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  footText: { fontSize: 12, color: C.faint, fontWeight: '500', flex: 1 },
});
