/**
 * Route: /maintenance-add — a service, repair or tyre job on a truck, so it counts in the truck's
 * profit (owner, 17 Nov). Was web-only. Odometer prefills from the truck; workshops from the ones
 * used before.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, KeyboardAvoidingView, Platform, Text } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Dropdown, FilterGrid, R } from '../reports/reportUi';
import { costsApi } from './costsApi';
import { FormCard, NumField, Row, SaveBar, TextField, WhenField, f, sar } from './formUi';

const TYPES = [
  { value: 'Routine', label: 'Service (routine)' },
  { value: 'Repair', label: 'Repair' },
  { value: 'Inspection', label: 'Inspection' },
  { value: 'Emergency', label: 'Breakdown (emergency)' },
  { value: 'Renewal', label: 'Renewal' },
];
const SYSTEMS = [
  { value: 'engine', label: 'Engine' }, { value: 'tires', label: 'Tyres' }, { value: 'brakes', label: 'Brakes' },
  { value: 'axles', label: 'Axles' }, { value: 'air_system', label: 'Air system' }, { value: 'electrical', label: 'Electrical' }, { value: 'others', label: 'Other' },
];
const STATUSES = [{ value: 'Completed', label: 'Done' }, { value: 'In_Progress', label: 'In the workshop' }, { value: 'Scheduled', label: 'Booked' }];

export default function MaintenanceAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [vehicleId, setVehicleId] = useState('');
  const [type, setType] = useState('Routine');
  const [system, setSystem] = useState('engine');
  const [status, setStatus] = useState('Completed');
  const [at, setAt] = useState(() => new Date());
  const [odometer, setOdometer] = useState('');
  const [cost, setCost] = useState('');
  const [vat, setVat] = useState('');
  const [workshop, setWorkshop] = useState('');
  const [work, setWork] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const trucks = useQuery({ queryKey: ['vehicles', 'lookup'], queryFn: () => operatorService.vehiclesLookup() });
  const shops = useQuery({ queryKey: ['maintenance', 'workshops'], queryFn: () => costsApi.workshops() });
  const truckOpts = useMemo(() => (trucks.data ?? []).map((v: any) => ({ value: v.id, label: v.plate_number })), [trucks.data]);
  const truck = (trucks.data ?? []).find((v: any) => v.id === vehicleId) as any;
  useEffect(() => { if (truck?.current_odometer && !odometer) setOdometer(String(Math.round(truck.current_odometer))); }, [vehicleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const C = Number(cost || 0);
  const V = Number(vat || 0);
  const O = Number(odometer);
  const problems = [
    !vehicleId && 'Pick the truck',
    !workshop.trim() && 'Enter the workshop',
    !(O > 0) && 'Enter the odometer',
    V > C && 'VAT is more than the cost',
  ].filter(Boolean) as string[];

  const save = async () => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const day = at.toISOString();
      await costsApi.addMaintenance({
        vehicle_id: vehicleId, maintenance_type: type, system, status, start_date: day, service_date: day,
        ...(status === 'Completed' ? { end_date: day } : {}),
        odometer_reading: O, cost: C + 0, vat_amount: V, workshop_name: workshop.trim(), work_done: work.trim() || null,
        payment_status: status === 'Completed' ? 'Paid' : 'Pending',
      });
      qc.invalidateQueries({ queryKey: ['maintenance'] });
      qc.invalidateQueries({ queryKey: ['costs'] });
      setToast({ text: `Saved · ${truck?.plate_number ?? ''} · SAR ${sar(C)}` });
      router.back();
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Add maintenance" onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 130 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <FilterGrid>
            <Dropdown form wide face="truck" label="Truck" value={vehicleId} onChange={setVehicleId} options={truckOpts} placeholder={trucks.isLoading ? 'Loading trucks…' : 'Pick the truck'} />
            <Dropdown form label="Job" value={type} onChange={setType} options={TYPES} />
            <Dropdown form label="Part of the truck" value={system} onChange={setSystem} options={SYSTEMS} />
            <Dropdown form wide label="Status" value={status} onChange={setStatus} options={STATUSES} />
          </FilterGrid>
          <FormCard>
            <WhenField value={at} onChange={setAt} label={status === 'Scheduled' ? 'Booked for' : 'Went in'} />
            <NumField label="Odometer" value={odometer} onChange={setOdometer} unit="km" decimals={false} hint={truck?.current_odometer ? `Truck shows ${Math.round(truck.current_odometer).toLocaleString()} km` : undefined} />
            <Row>
              <NumField label="Cost incl. VAT" value={cost} onChange={setCost} unit="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} unit="SAR" placeholder="0" warn={V > C && C > 0 ? 'More than the cost' : null} />
            </Row>
          </FormCard>
          <FormCard>
            <TextField label="Workshop" value={workshop} onChange={setWorkshop} placeholder="Workshop name" suggestions={(shops.data ?? []).map((w) => w.workshop_name)} />
            <TextField label="Work done" value={work} onChange={setWork} placeholder="e.g. Oil and filters, front brake pads" multiline />
          </FormCard>
          <Text style={[f.hint, { paddingHorizontal: 2 }]}>Parts and labour lines, and the invoice, can be added on the web (Maintenance).</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save maintenance" onPrimary={save} busy={busy} disabled={problems.length > 0} note={problems.join(' · ') || null} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
});
