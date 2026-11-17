/**
 * Route: /maintenance-add — a service, repair or tyre job on a truck, so it counts in the truck's
 * profit (owner, 17 Nov). Was web-only. Modern form: the job as icon tiles, the part as pills,
 * where it is now (done / in the workshop / booked), odometer from the truck, workshops used before.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, Banknote, CalendarClock, CheckCircle2, ClipboardCheck, Hammer, RefreshCcw, Truck, Warehouse, Wrench } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Segmented } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { costsApi } from './costsApi';
import { C, NumField, PickField, Pills, Row, SaveBar, Section, TextField, TileChoice, WhenField, f, sar } from './formUi';

const TYPES = [
  { value: 'Routine', label: 'Service', icon: Wrench, tone: 'blue' as const },
  { value: 'Repair', label: 'Repair', icon: Hammer, tone: 'coral' as const },
  { value: 'Emergency', label: 'Breakdown', icon: AlertOctagon, tone: 'amber' as const },
  { value: 'Inspection', label: 'Inspection', icon: ClipboardCheck, tone: 'green' as const },
  { value: 'Renewal', label: 'Renewal', icon: RefreshCcw, tone: 'violet' as const },
];
const SYSTEMS = [
  { value: 'engine', label: 'Engine' }, { value: 'tires', label: 'Tyres' }, { value: 'brakes', label: 'Brakes' },
  { value: 'axles', label: 'Axles' }, { value: 'air_system', label: 'Air system' }, { value: 'electrical', label: 'Electrical' }, { value: 'others', label: 'Other' },
];
const STATUSES = [{ value: 'Completed', label: 'Done' }, { value: 'In_Progress', label: 'In workshop' }, { value: 'Scheduled', label: 'Booked' }];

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
  const truckOpts = useMemo(() => (trucks.data ?? []).map((v: any) => ({
    value: v.id, label: v.plate_number,
    sub: v.current_odometer ? `${Math.round(v.current_odometer).toLocaleString()} km` : v.asset_type ?? undefined,
    leading: <Face kind="truck" name={v.plate_number} image={null} size={30} />,
  })), [trucks.data]);
  const truck = (trucks.data ?? []).find((v: any) => v.id === vehicleId) as any;
  useEffect(() => { if (truck?.current_odometer && !odometer) setOdometer(String(Math.round(truck.current_odometer))); }, [vehicleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const Cst = Number(cost || 0);
  const V = Number(vat || 0);
  const O = Number(odometer);
  const job = TYPES.find((t) => t.value === type)!;
  const problems = [
    !vehicleId && 'Pick the truck',
    !workshop.trim() && 'Enter the workshop',
    !(O > 0) && 'Enter the odometer',
    V > Cst && 'VAT is more than the cost',
  ].filter(Boolean) as string[];

  const save = async () => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const day = at.toISOString();
      await costsApi.addMaintenance({
        vehicle_id: vehicleId, maintenance_type: type, system, status, start_date: day, service_date: day,
        ...(status === 'Completed' ? { end_date: day } : {}),
        odometer_reading: O, cost: Cst, vat_amount: V, workshop_name: workshop.trim(), work_done: work.trim() || null,
        payment_status: status === 'Completed' ? 'Paid' : 'Pending',
      });
      qc.invalidateQueries({ queryKey: ['maintenance'] });
      qc.invalidateQueries({ queryKey: ['costs'] });
      setToast({ text: `Saved · ${truck?.plate_number ?? ''} · SAR ${sar(Cst)}` });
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
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 150 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={s.hero}>
            <View style={s.heroIcon}><job.icon size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.heroLabel}>{truck ? `${job.label} · ${truck.plate_number}` : job.label}</Text>
              <Text style={[s.heroAmount, { fontVariant: ['tabular-nums'] }]}>{`SAR ${sar(Cst)}`}</Text>
            </View>
          </View>

          <Section icon={Truck} tone="blue" title="Truck">
            <PickField label="Truck" title="Which truck" value={vehicleId} onChange={setVehicleId} options={truckOpts} placeholder={trucks.isLoading ? 'Loading trucks…' : 'Pick the truck'} />
          </Section>

          <Section icon={Wrench} tone="coral" title="Job">
            <TileChoice value={type} onChange={setType} options={TYPES} columns={3} />
            <View>
              <Text style={f.label}>Part of the truck</Text>
              <Pills value={system} onChange={setSystem} options={SYSTEMS} />
            </View>
            <View>
              <Text style={f.label}>Where is it now</Text>
              <Segmented value={status} onChange={setStatus} options={STATUSES} style={s.seg} />
            </View>
          </Section>

          <Section icon={status === 'Scheduled' ? CalendarClock : CheckCircle2} tone="violet" title={status === 'Scheduled' ? 'Booked for' : 'When and reading'}>
            <WhenField value={at} onChange={setAt} label={status === 'Scheduled' ? 'Booked for' : 'Went in'} />
            <NumField label="Odometer" value={odometer} onChange={setOdometer} unit="km" decimals={false} hint={truck?.current_odometer ? `Truck shows ${Math.round(truck.current_odometer).toLocaleString()} km` : undefined} />
          </Section>

          <Section icon={Banknote} tone="green" title="Cost">
            <Row>
              <NumField label="Cost incl. VAT" value={cost} onChange={setCost} prefix="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} prefix="SAR" placeholder="0" warn={V > Cst && Cst > 0 ? 'More than the cost' : null} />
            </Row>
          </Section>

          <Section icon={Warehouse} tone="amber" title="Workshop">
            <TextField label="Workshop" value={workshop} onChange={setWorkshop} placeholder="Workshop name" suggestions={(shops.data ?? []).map((w) => w.workshop_name)} />
            <TextField label="Work done" value={work} onChange={setWork} placeholder="e.g. Oil and filters, front brake pads" multiline />
          </Section>
          <Text style={[f.hint, { textAlign: 'center' }]}>Parts and labour lines and the invoice can be added on the web.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save maintenance" onPrimary={save} busy={busy} disabled={problems.length > 0} note={problems.join(' · ') || null} />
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
  seg: { backgroundColor: C.field, borderRadius: 14 },
});
