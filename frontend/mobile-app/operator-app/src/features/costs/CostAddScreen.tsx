/**
 * Route: /cost-add — a toll, parking, tyres, fee or other cost, charged to a truck so it counts in
 * that truck's profit (owner, 17 Nov). Modern form: pick what it was from icon tiles, the amount
 * up top, the truck from a sheet, payment as pills, receipt photo.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Building2, CircleDot, CreditCard, FileBadge, Landmark, MoreHorizontal, ParkingSquare, Receipt, ShieldCheck, Truck, Wallet } from 'lucide-react-native';
import { expenseCategoryRule } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Face } from '../reports/reportUi';
import { costsApi } from './costsApi';
import { C, NumField, PickField, Pills, ReceiptField, Row, SaveBar, Section, TextField, TileChoice, WhenField, f, sar } from './formUi';

/** What gets entered here — fuel and maintenance have their own forms; salary is on the web. */
const CATEGORIES = [
  { value: 'Toll & Parking', label: 'Toll & parking', icon: ParkingSquare, tone: 'blue' as const },
  { value: 'Tyres', label: 'Tyres', icon: CircleDot, tone: 'gray' as const },
  { value: 'Government Fees', label: 'Gov. fees', icon: Landmark, tone: 'violet' as const },
  { value: 'Insurance', label: 'Insurance', icon: ShieldCheck, tone: 'green' as const },
  { value: 'Other', label: 'Other', icon: MoreHorizontal, tone: 'amber' as const },
];
const METHODS = [
  { value: 'Company cash', label: 'Cash', icon: Banknote },
  { value: 'Bank transfer', label: 'Transfer', icon: Building2 },
  { value: 'Company card', label: 'Card', icon: CreditCard },
  { value: 'Driver paid', label: 'Driver paid', icon: Wallet },
];
const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };

export default function CostAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [category, setCategory] = useState('Toll & Parking');
  const [at, setAt] = useState(() => new Date());
  const [amount, setAmount] = useState('');
  const [vat, setVat] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [payee, setPayee] = useState('');
  const [method, setMethod] = useState('Company cash');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const trucks = useQuery({ queryKey: ['vehicles', 'lookup'], queryFn: () => operatorService.vehiclesLookup() });
  const rule = expenseCategoryRule(category);
  const needsTruck = !!rule.needsTruckWhenPaid || !rule.allowed.includes('company');
  const truckOpts = useMemo(() => [
    ...(needsTruck ? [] : [{ value: '', label: 'Company (no truck)', sub: 'Overhead, not on a truck', leading: <View style={s.co}><Building2 size={16} color={C.sub} /></View> }]),
    ...(trucks.data ?? []).map((v: any) => ({ value: v.id, label: v.plate_number, sub: v.asset_type ?? undefined, leading: <Face kind="truck" name={v.plate_number} image={null} size={30} /> })),
  ], [trucks.data, needsTruck]);
  const A = Number(amount);
  const V = Number(vat || 0);
  const cat = CATEGORIES.find((c) => c.value === category)!;
  const problems = [
    !(A > 0) && 'Enter the amount',
    V > A && 'VAT is more than the amount',
    needsTruck && !vehicleId && `${cat.label} needs a truck`,
  ].filter(Boolean) as string[];

  const save = async (another: boolean) => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const receipt = photo ? await costsApi.uploadReceipt(photo) : null;
      await costsApi.addCost({ category, amount: A, vat_amount: V || 0, expense_date: at.toISOString(), vehicle_id: vehicleId || null, payee: payee.trim() || null, description: note.trim() || null, payment_method: method, receipt_url: receipt });
      qc.invalidateQueries({ queryKey: ['costs'] });
      setToast({ text: `Saved ${cat.label} · SAR ${sar(A)}` });
      if (another) { setAmount(''); setVat(''); setNote(''); setPhoto(null); } else router.back();
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Add cost" onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 150 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={s.hero}>
            <View style={s.heroIcon}><cat.icon size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.heroLabel}>{cat.label}</Text>
              <Text style={[s.heroAmount, MONO]}>{`SAR ${sar(A > 0 ? A : 0)}`}</Text>
            </View>
          </View>

          <Section icon={Receipt} tone="coral" title="What was it">
            <TileChoice value={category} onChange={(v) => { setCategory(v); }} options={CATEGORIES} columns={3} />
          </Section>

          <Section icon={Banknote} tone="green" title="Amount">
            <Row>
              <NumField label="Amount" value={amount} onChange={setAmount} prefix="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} prefix="SAR" placeholder="0" hint="From the tax invoice" warn={V > A && A > 0 ? 'More than the amount' : null} />
            </Row>
            <WhenField value={at} onChange={setAt} label="Paid on" />
          </Section>

          <Section icon={Truck} tone="blue" title={needsTruck ? 'Truck (needed)' : 'Charged to'}>
            <PickField label="Truck" title="Charge it to" value={vehicleId} onChange={setVehicleId} options={truckOpts} placeholder={needsTruck ? 'Pick the truck' : 'Company (no truck)'} />
            <TextField label="Paid to" value={payee} onChange={setPayee} placeholder={category === 'Toll & Parking' ? 'e.g. Riyadh airport parking' : 'Shop or office'} />
          </Section>

          <Section icon={FileBadge} tone="amber" title="Payment">
            <Pills value={method} onChange={setMethod} options={METHODS} />
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo} />
            <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          </Section>
          <Text style={[f.hint, { textAlign: 'center' }]}>On a truck, it counts in that truck's profit.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save cost" onPrimary={() => save(false)} secondary="Save & add another" onSecondary={() => save(true)} busy={busy} disabled={problems.length > 0} note={problems.join(' · ') || null} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.ink, borderRadius: 24, padding: 18 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  heroLabel: { fontSize: 14, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  heroAmount: { fontSize: 32, fontWeight: '900', color: '#fff', letterSpacing: -0.5 },
  co: { width: 30, height: 30, borderRadius: 9, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
});
