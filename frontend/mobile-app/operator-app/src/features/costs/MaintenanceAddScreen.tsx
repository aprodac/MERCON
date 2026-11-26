/**
 * Route: /maintenance-add — a service, repair or tyre job on a truck, so it counts in the truck's
 * profit (owner, 17 Nov). Was web-only. Laid out like Create trip, dropdowns not chips (owner,
 * 18 Nov): the truck dropdown with its photo and driver; the job type, part and where it is now
 * (done / in the workshop / booked) as dropdowns; odometer from the truck; workshops used before.
 * ?vehicle_id= / ?work= prefill the truck and the job (Maintenance → Due).
 */
import React, { useEffect, useState } from 'react';
import { Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, Banknote, CalendarClock, CheckCircle2, ClipboardCheck, Hammer, RefreshCcw, Truck, Warehouse, Wrench } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { costsApi } from './costsApi';
import { C, FormHeader, NumField, PickField, Row, SaveBar, Section, TextField, WhenField, f, iconOptions, sar } from './formUi';
import { TruckField, useTrucks } from './TruckField';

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

const TYPE_OPTIONS = iconOptions(TYPES);
const SYSTEM_OPTIONS = iconOptions(SYSTEMS);
const STATUS_OPTIONS = iconOptions([
  { value: 'Completed', label: 'Done', sub: 'Back on the road', icon: CheckCircle2, tone: 'green' },
  { value: 'In_Progress', label: 'In the workshop', sub: 'Still being worked on', icon: Warehouse, tone: 'amber' },
  { value: 'Scheduled', label: 'Booked', sub: 'Not gone in yet', icon: CalendarClock, tone: 'violet' },
]);

export default function MaintenanceAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  // Opened from Maintenance → Due (?vehicle_id=&work=): the truck and the service already filled in.
  const p = useLocalSearchParams<{ vehicle_id?: string; work?: string }>();
  const [vehicleId, setVehicleId] = useState(p.vehicle_id ?? '');
  const [type, setType] = useState('Routine');
  const [system, setSystem] = useState('engine');
  const [status, setStatus] = useState('Completed');
  const [at, setAt] = useState(() => new Date());
  const [odometer, setOdometer] = useState('');
  const [cost, setCost] = useState('');
  const [vat, setVat] = useState('');
  const [workshop, setWorkshop] = useState('');
  const [work, setWork] = useState(p.work ?? '');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const trucks = useTrucks();
  const shops = useQuery({ queryKey: ['maintenance', 'workshops'], queryFn: () => costsApi.workshops() });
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

  const figures = [
    { label: 'Cost', value: Cst > 0 ? `SAR ${sar(Cst)}` : '—' },
    { label: 'VAT', value: V > 0 ? sar(V) : '—' },
    { label: 'Truck', value: truck?.plate_number ?? '—' },
  ];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="Add maintenance" sub="Counts in the truck's profit" onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 190 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={Truck} tone="blue" title="Truck">
            <TruckField label="" value={vehicleId} onChange={setVehicleId} />
          </Section>

          <Section icon={Wrench} tone="coral" title="Job">
            <Row>
              <PickField style={{ flex: 1, minWidth: 0 }} label="Type" title="What job" value={type} onChange={setType} options={TYPE_OPTIONS} />
              <PickField style={{ flex: 1, minWidth: 0 }} label="Part of the truck" value={system} onChange={setSystem} options={SYSTEM_OPTIONS} />
            </Row>
            <PickField label="Where is it now" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
            <WhenField value={at} onChange={setAt} label={status === 'Scheduled' ? 'Booked for' : 'Went in'} compact />
            <NumField label="Odometer" value={odometer} onChange={setOdometer} unit="km" decimals={false} hint={truck?.current_odometer ? `Truck shows ${Math.round(truck.current_odometer).toLocaleString()} km` : undefined} />
          </Section>

          <Section icon={Banknote} tone="green" title="Cost and workshop">
            <Row>
              <NumField label="Cost incl. VAT" value={cost} onChange={setCost} prefix="SAR" big />
              <NumField label="VAT inside" value={vat} onChange={setVat} prefix="SAR" placeholder="0" big warn={V > Cst && Cst > 0 ? 'More than the cost' : null} />
            </Row>
            <TextField label="Workshop" value={workshop} onChange={setWorkshop} placeholder="Workshop name" suggestions={(shops.data ?? []).map((w) => w.workshop_name)} />
            <TextField label="Work done" value={work} onChange={setWork} placeholder="e.g. Oil and filters, front brake pads" multiline />
          </Section>
          <Text style={[f.hint, { textAlign: 'center' }]}>Parts and labour lines and the invoice can be added on the web.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar primary="Save maintenance" onPrimary={save} busy={busy} disabled={problems.length > 0} note={problems.join(' · ') || null} figures={figures} pill={{ text: job.label, tone: 'none' }} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
});
