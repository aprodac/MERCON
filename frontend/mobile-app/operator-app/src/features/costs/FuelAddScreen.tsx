/**
 * Route: /fuel-add?vehicle_id=… — copy one Petro app fill in (owner, 17 Nov: the Petro app has no
 * integration, so the office enters its fills by hand). Modern form: the amount builds up live on
 * top as litres and price go in, trucks are one tap, the company price is prefilled, the trip is
 * matched from the truck and time, and "Save & add another" keeps the day, price and station.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Droplets, Fuel, Gauge, Link2, Link2Off, Route, Truck, Wallet } from 'lucide-react-native';
import { fuelAmount, fuelAmountMismatch } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { niceName, tap } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { ApiProblem, costsApi } from './costsApi';
import { C, ConfirmSheet, NumField, Pills, ReceiptField, Row, SaveBar, Section, TextField, WhenField, f, sar } from './formUi';

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
const METHODS = [
  { value: 'Petro app', label: 'Petro app', icon: CreditCard },
  { value: 'Company cash', label: 'Company cash', icon: Banknote },
  { value: 'Driver paid', label: 'Driver paid', icon: Wallet },
];

export default function FuelAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ vehicle_id?: string }>();

  const [vehicleId, setVehicleId] = useState(p.vehicle_id ?? '');
  const [at, setAt] = useState(() => new Date());
  const [litres, setLitres] = useState('');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [showCheck, setShowCheck] = useState(false);
  const [odometer, setOdometer] = useState('');
  const [station, setStation] = useState('');
  const [method, setMethod] = useState('Petro app');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [noTrip, setNoTrip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askOdo, setAskOdo] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [saved, setSaved] = useState(0);
  const [allTrucks, setAllTrucks] = useState(false);

  const trucks = useQuery({ queryKey: ['vehicles', 'lookup'], queryFn: () => operatorService.vehiclesLookup() });
  const companyPrice = useQuery({ queryKey: ['fuel', 'price'], queryFn: () => costsApi.price() });
  const atIso = at.toISOString();
  const ctx = useQuery({ queryKey: ['fuel', 'context', vehicleId, atIso.slice(0, 15)], queryFn: () => costsApi.context(vehicleId, atIso), enabled: !!vehicleId });
  const recent = useQuery({
    queryKey: ['fuel', 'recent'],
    queryFn: async () => {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
      const r = await costsApi.fills({ startDate: start, endDate: end });
      const stations = new Map<string, number>();
      const trucksUsed = new Map<string, number>();
      for (const e of r.entries) {
        if (e.station) stations.set(e.station, (stations.get(e.station) ?? 0) + 1);
        if (e.vehicle) trucksUsed.set(e.vehicle.id, (trucksUsed.get(e.vehicle.id) ?? 0) + 1);
      }
      return { stations: [...stations.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s), trucks: trucksUsed };
    },
  });

  useEffect(() => {
    if (!price && companyPrice.data?.price) setPrice(String(companyPrice.data.price));
  }, [companyPrice.data?.price]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trucks the office fills most come first.
  const truckList = useMemo(() => {
    const used = recent.data?.trucks ?? new Map<string, number>();
    return [...(trucks.data ?? [])].sort((a: any, b: any) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.plate_number.localeCompare(b.plate_number));
  }, [trucks.data, recent.data]);
  const shownTrucks = allTrucks ? truckList : truckList.slice(0, 8);
  const truck = truckList.find((v: any) => v.id === vehicleId) as any;

  const L = num(litres);
  const P = num(price);
  const A = num(amount);
  const computed = L > 0 && P > 0 ? fuelAmount(L, P) : null;
  const mismatch = computed != null && A > 0 && fuelAmountMismatch(A, L, P);
  const last = ctx.data?.last_fill?.odometer_km ?? null;
  const odo = num(odometer);
  const odoBack = odo > 0 && last != null && odo < last - 1;
  const sinceLast = odo > 0 && last != null && odo > last ? Math.round(odo - last) : null;
  const priceOff = P > 0 && companyPrice.data?.price && Math.abs(P - companyPrice.data.price) > 0.2;
  const trip = noTrip ? null : ctx.data?.trip ?? null;

  const problems = [
    !vehicleId && 'Pick the truck',
    !(L > 0) && 'Enter the litres',
    !(P > 0) && 'Enter the price',
  ].filter(Boolean) as string[];

  const save = async (another: boolean, odometerOk = false) => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const receipt = photo ? await costsApi.uploadReceipt(photo) : null;
      const r = await costsApi.addFill({
        vehicle_id: vehicleId, at: at.toISOString(), litres: L, price_per_litre: P, amount: A > 0 ? A : null,
        odometer_km: odo > 0 ? odo : null, odometer_ok: odometerOk, station: station.trim() || null, payment_method: method,
        note: note.trim() || null, receipt_url: receipt, match_trip: !noTrip,
      });
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setSaved((n) => n + 1);
      setToast({ text: `Saved ${r.ref_id ?? ''} · ${truck?.plate_number ?? ''} · ${L} L` });
      if (another) { setLitres(''); setAmount(''); setOdometer(''); setNote(''); setPhoto(null); setNoTrip(false); setVehicleId(''); setShowCheck(false); }
      else router.back();
    } catch (e) {
      if (e instanceof ApiProblem && e.code === 'ODOMETER_BACK') setAskOdo(e.message);
      else setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Add fuel" onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 150 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          {/* Live amount */}
          <View style={s.hero}>
            <View style={s.heroTop}>
              <View style={s.heroIcon}><Fuel size={20} color="#fff" /></View>
              <Text style={s.heroLabel}>{truck ? truck.plate_number : 'New fill'}</Text>
              {saved ? <View style={s.savedPill}><Text style={s.savedText}>{`${saved} saved`}</Text></View> : null}
            </View>
            <Text style={[s.heroAmount, MONO]}>{computed != null ? `SAR ${sar(A > 0 ? A : computed)}` : 'SAR 0.00'}</Text>
            <Text style={s.heroSub}>{computed != null ? `${litres} L × ${price} per litre` : 'Copy the fill from the Petro app'}</Text>
          </View>

          <Section icon={Truck} tone="blue" title="Truck" right={truckList.length > 8 ? <TouchableOpacity onPress={() => { tap(); setAllTrucks(!allTrucks); }}><Text style={f.link}>{allTrucks ? 'Fewer' : `All ${truckList.length}`}</Text></TouchableOpacity> : null}>
            <View style={s.trucks}>
              {trucks.isLoading ? <Text style={f.hint}>Loading trucks…</Text> : shownTrucks.map((v: any) => {
                const on = v.id === vehicleId;
                return (
                  <TouchableOpacity key={v.id} onPress={() => { tap(); setVehicleId(on ? '' : v.id); }} style={[s.truck, on && s.truckOn]} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={v.plate_number}>
                    <Face kind="truck" name={v.plate_number} image={v.image_url ?? null} size={30} />
                    <Text style={[s.plate, on && { color: C.brandDark }]} numberOfLines={1}>{v.plate_number}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Section>

          <Section icon={Droplets} tone="coral" title="Fill">
            <WhenField value={at} onChange={setAt} label="Filled at" />
            <Row>
              <NumField label="Litres" value={litres} onChange={setLitres} unit="L" big />
              <NumField label="Price per litre" value={price} onChange={setPrice} prefix="SAR" big
                hint={companyPrice.data?.price ? `Company price ${companyPrice.data.price}` : 'No company price set'}
                warn={priceOff ? `Company price is ${companyPrice.data!.price}` : null} />
            </Row>
            {showCheck ? (
              <NumField label="Amount in the Petro app" value={amount} onChange={setAmount} prefix="SAR" placeholder={computed != null ? sar(computed) : '0'}
                warn={mismatch ? `Doesn't match ${sar(computed)} — check the litres or price` : null}
                hint={A > 0 && !mismatch ? 'Matches litres × price' : 'We save this amount if you type it'} />
            ) : (
              <TouchableOpacity onPress={() => { tap(); setShowCheck(true); }}><Text style={f.link}>+ Check against the Petro app amount</Text></TouchableOpacity>
            )}
          </Section>

          <Section icon={Gauge} tone="violet" title="Odometer and station">
            <NumField label="Odometer" value={odometer} onChange={setOdometer} unit="km" decimals={false}
              placeholder={last ? String(Math.round(last)) : 'e.g. 120950'}
              warn={odoBack ? `Lower than the last fill (${Math.round(last!).toLocaleString()} km)` : null}
              hint={sinceLast != null ? `${sinceLast.toLocaleString()} km since the last fill`
                : last != null ? `Last fill was at ${Math.round(last).toLocaleString()} km`
                : ctx.data?.tracker_odometer ? `Tracker shows ${Math.round(ctx.data.tracker_odometer).toLocaleString()} km`
                : 'Used to work out km per litre'} />
            <TextField label="Station" value={station} onChange={setStation} placeholder="e.g. Aldrees · Kharj Rd" suggestions={recent.data?.stations} />
          </Section>

          <Section icon={Route} tone="green" title="Trip">
            {!vehicleId ? (
              <Text style={[f.hint, { marginTop: 0 }]}>Pick the truck — the trip it was on at that time is linked.</Text>
            ) : trip ? (
              <View style={s.trip}>
                <Face kind="customer" name={trip.customer ?? '?'} image={trip.customer_logo} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.tripRef}>{trip.ref ?? 'Trip'}</Text>
                  <Text style={s.tripSub} numberOfLines={1}>{[trip.customer && niceName(trip.customer), trip.driver?.name].filter(Boolean).join(' · ')}</Text>
                </View>
                {trip.driver ? <Face kind="driver" name={trip.driver.name} image={trip.driver.avatar} size={34} /> : null}
                <TouchableOpacity onPress={() => { tap(); setNoTrip(true); }} hitSlop={8} style={s.unlink} accessibilityRole="button" accessibilityLabel="Don't link a trip"><Link2Off size={16} color={C.sub} /></TouchableOpacity>
              </View>
            ) : (
              <View style={s.noTrip}>
                <Text style={[f.hint, { marginTop: 0, flex: 1 }]}>{noTrip ? 'Not linked — it counts on the truck only.' : ctx.isLoading ? 'Looking for the trip…' : 'No trip on this truck then — it counts on the truck only.'}</Text>
                {noTrip ? <TouchableOpacity onPress={() => { tap(); setNoTrip(false); }} style={s.relink}><Link2 size={14} color={C.brand} /><Text style={f.link}>Link</Text></TouchableOpacity> : null}
              </View>
            )}
          </Section>

          <Section icon={CreditCard} tone="amber" title="Payment">
            <Pills value={method} onChange={setMethod} options={METHODS} />
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo} />
            <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>

      <SaveBar
        primary="Save fill"
        onPrimary={() => save(false)}
        secondary="Save & add another"
        onSecondary={() => save(true)}
        busy={busy}
        disabled={problems.length > 0}
        note={problems.length ? problems.join(' · ') : null}
      />
      <ConfirmSheet visible={askOdo != null} title="Odometer is lower than before" text={askOdo ?? ''} yes="Save anyway" no="Fix it" onNo={() => setAskOdo(null)} onYes={() => { setAskOdo(null); save(false, true); }} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  hero: { backgroundColor: C.ink, borderRadius: 24, padding: 18, gap: 4 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  heroIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  heroLabel: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  savedPill: { marginLeft: 'auto', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  savedText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  heroAmount: { fontSize: 36, fontWeight: '900', color: '#fff', letterSpacing: -0.5 },
  heroSub: { fontSize: 13.5, color: 'rgba(255,255,255,0.65)', fontWeight: '600' },
  trucks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  truck: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 6, paddingRight: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: C.field, borderWidth: 1.5, borderColor: 'transparent' },
  truckOn: { backgroundColor: C.brandSoft, borderColor: C.brand },
  plate: { fontSize: 14, fontWeight: '800', color: C.ink, ...MONO },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F7FBF1', borderRadius: 16, padding: 12 },
  tripRef: { fontSize: 16, fontWeight: '800', color: C.ink },
  tripSub: { fontSize: 13, color: C.sub, fontWeight: '600' },
  unlink: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  noTrip: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.field, borderRadius: 14, padding: 12 },
  relink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
