/**
 * Route: /cost-add — a toll, parking, tyres, fee or other cost, charged to a truck or a trip so it
 * counts in that truck's and trip's profit (owner, 17 Nov). Same look as the fuel form.
 */
import React, { useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Text, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { expenseCategoryRule } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Dropdown, FilterGrid, R } from '../reports/reportUi';
import { costsApi } from './costsApi';
import { FormCard, NumField, ReceiptField, Row, SaveBar, TextField, WhenField, f, sar } from './formUi';

/** What gets entered here — fuel and maintenance have their own forms; salary is on the web. */
const CATEGORIES = ['Toll & Parking', 'Tyres', 'Government Fees', 'Insurance', 'Other'];
const METHODS = ['Company cash', 'Bank transfer', 'Company card', 'Driver paid'];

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
  const truckOpts = useMemo(() => [{ value: '', label: 'Company (no truck)' }, ...(trucks.data ?? []).map((v: any) => ({ value: v.id, label: v.plate_number }))], [trucks.data]);
  const rule = expenseCategoryRule(category);
  const needsTruck = rule.needsTruckWhenPaid || (!rule.allowed.includes('company'));
  const A = Number(amount);
  const V = Number(vat || 0);
  const problems = [
    !(A > 0) && 'Enter the amount',
    V > A && 'VAT is more than the amount',
    needsTruck && !vehicleId && `${category} needs a truck`,
  ].filter(Boolean) as string[];

  const save = async (another: boolean) => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const receipt = photo ? await costsApi.uploadReceipt(photo) : null;
      await costsApi.addCost({ category, amount: A, vat_amount: V || 0, expense_date: at.toISOString(), vehicle_id: vehicleId || null, payee: payee.trim() || null, description: note.trim() || null, payment_method: method, receipt_url: receipt });
      qc.invalidateQueries({ queryKey: ['costs'] });
      setToast({ text: `Saved ${category} · SAR ${sar(A)}` });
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
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 130 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <FilterGrid>
            <Dropdown form label="Cost" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
            <Dropdown form face="truck" label={needsTruck ? 'Truck (needed)' : 'Truck'} value={vehicleId} onChange={setVehicleId} options={truckOpts} placeholder={needsTruck ? 'Pick the truck' : 'Company (no truck)'} />
          </FilterGrid>
          <FormCard>
            <WhenField value={at} onChange={setAt} label="Paid on" />
            <Row>
              <NumField label="Amount" value={amount} onChange={setAmount} unit="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} unit="SAR" placeholder="0" hint="From the tax invoice" warn={V > A && A > 0 ? 'More than the amount' : null} />
            </Row>
          </FormCard>
          <FormCard>
            <TextField label="Paid to" value={payee} onChange={setPayee} placeholder={category === 'Toll & Parking' ? 'e.g. Riyadh airport parking' : 'Shop or office'} />
            <FilterGrid>
              <Dropdown form wide label="Paid with" value={method} onChange={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
            </FilterGrid>
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo} />
            <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          </FormCard>
          <Text style={[f.hint, { paddingHorizontal: 2 }]}>Charged to a truck, it counts in that truck's profit. Fuel and maintenance have their own forms.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save" onPrimary={() => save(false)} secondary="Save & add another" onSecondary={() => save(true)} busy={busy} disabled={problems.length > 0} note={problems.join(' · ') || null} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
});
