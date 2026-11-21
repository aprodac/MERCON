/**
 * Route: /cost-add — a toll, parking, tyres, fee or other cost, charged to a truck so it counts in
 * that truck's profit (owner, 17 Nov). Laid out like Create trip, dropdowns not chips (owner, 18 Nov):
 * what it was, amount + VAT and the day in one section, the truck dropdown with its photo and
 * driver, then payment; the amount and who it is charged to sit in the bottom bar.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Banknote, Building2, CircleDot, CreditCard, FileBadge, Landmark, MoreHorizontal, ParkingSquare, Receipt, ShieldCheck, StickyNote, Truck, Wallet } from 'lucide-react-native';
import { expenseCategoryRule } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { tap } from '../trips/create/components/ui';
import { costsApi } from './costsApi';
import { C, FormHeader, NumField, PickField, ReceiptField, Row, SaveBar, Section, TextField, WhenField, f, iconOptions, sar } from './formUi';
import { TruckField, useTrucks } from './TruckField';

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

const CATEGORY_OPTIONS = iconOptions(CATEGORIES);
const METHOD_OPTIONS = iconOptions(METHODS);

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

  const trucks = useTrucks();
  const [showNote, setShowNote] = useState(false);
  const rule = expenseCategoryRule(category);
  const needsTruck = !!rule.needsTruckWhenPaid || !rule.allowed.includes('company');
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
      if (another) { setAmount(''); setVat(''); setNote(''); setShowNote(false); setPhoto(null); } else router.back();
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const picked = trucks.data?.find((v) => v.id === vehicleId);
  const figures = [
    { label: 'Amount', value: A > 0 ? `SAR ${sar(A)}` : '—' },
    { label: 'VAT', value: V > 0 ? sar(V) : '—' },
    { label: 'Charged to', value: picked ? picked.plate_number : needsTruck ? '—' : 'Company' },
  ];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="Add cost" sub="On a truck, it counts in that truck's profit" onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 190 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={Receipt} tone="coral" title="What was it">
            <PickField label="Type" title="What was it" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
            <Row>
              <NumField label="Amount" value={amount} onChange={setAmount} prefix="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} prefix="SAR" placeholder="0" big hint="From the tax invoice" warn={V > A && A > 0 ? 'More than the amount' : null} />
            </Row>
            <WhenField value={at} onChange={setAt} label="Paid on" compact />
          </Section>

          <Section icon={Truck} tone="blue" title={needsTruck ? 'Truck (needed)' : 'Charged to'}>
            <TruckField label="" value={vehicleId} onChange={setVehicleId} optional={needsTruck ? undefined : 'Company (no truck)'} />
            <TextField label="Paid to" value={payee} onChange={setPayee} placeholder={category === 'Toll & Parking' ? 'e.g. Riyadh airport parking' : 'Shop or office'} />
          </Section>

          <Section icon={FileBadge} tone="amber" title="Payment">
            <PickField label="Paid with" value={method} onChange={setMethod} options={METHOD_OPTIONS} />
            {photo ? <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo} compact /> : null}
            {showNote ? <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" /> : null}
            {!photo || !showNote ? (
              <View style={s.extras}>
                {!photo ? <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} compact /> : null}
                {!showNote ? <TouchableOpacity onPress={() => { tap(); setShowNote(true); }} style={s.extra} accessibilityRole="button"><StickyNote size={15} color={C.brand} /><Text style={f.link}>Note</Text></TouchableOpacity> : null}
              </View>
            ) : null}
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save cost" onPrimary={() => save(false)} secondary="Save & next" onSecondary={() => save(true)} busy={busy} disabled={problems.length > 0}
        note={problems.join(' · ') || null} figures={figures} pill={{ text: cat.label, tone: 'none' }} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
  extras: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  extra: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
});
