/**
 * Route: /fuel-add?vehicle_id=… — copy one Petro app fill in (owner, 17 Nov: the Petro app has no
 * integration, so the office enters its fills by hand). Laid out like Create trip (owner, 18 Nov):
 * three short sections — the truck (a dropdown with its photo and driver, and the trip it was on),
 * the fill (when, litres × price, odometer and station) and payment — and the amount building up
 * in the bottom bar. The company price is prefilled; "Save & next" keeps the day, price and station.
 *
 * Date range (owner, 22 Dec): the office copies the petrol pump's totals for a period, e.g. the
 * 1st to the 10th, as one entry per truck — they can't enter every fill daily. A range counts on
 * the truck only (it spans many trips). "Save & next" keeps the range for the next truck.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Droplets, Link2, Link2Off, Route, StickyNote, Truck, Wallet } from 'lucide-react-native';
import { fuelAmount, fuelAmountMismatch } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { niceName, tap } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { ApiProblem, costsApi } from './costsApi';
import { C, ConfirmSheet, DayField, FormHeader, NumField, PickField, Pills, ReceiptField, Row, SaveBar, Section, TextField, WhenField, f, fromRiyadh, iconOptions, riyadhParts, sar } from './formUi';
import { TruckField, useTrucks } from './TruckField';

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
const METHODS = [
  { value: 'Petro app', label: 'Petro app', icon: CreditCard },
  { value: 'Company cash', label: 'Cash', icon: Banknote },
  { value: 'Driver paid', label: 'Driver paid', icon: Wallet },
];

const METHOD_OPTIONS = iconOptions(METHODS);

type Mode = 'range' | 'one';
const MODES: { value: Mode; label: string }[] = [
  { value: 'range', label: 'Date range' },
  { value: 'one', label: 'One fill' },
];
const dayStart = (d: Date) => { const p = riyadhParts(d); return fromRiyadh(p.y, p.m, p.d, 0, 0); };
/** End of that Riyadh day, or now if the day is today. */
const dayEnd = (d: Date) => { const p = riyadhParts(d); return new Date(Math.min(fromRiyadh(p.y, p.m, p.d, 23, 59).getTime(), Date.now())); };
const firstOfMonth = () => { const p = riyadhParts(new Date()); return fromRiyadh(p.y, p.m, 1, 12, 0); };
const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' });

export default function FuelAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ vehicle_id?: string }>();

  const [vehicleId, setVehicleId] = useState(p.vehicle_id ?? '');
  const [at, setAt] = useState(() => new Date());
  const [mode, setMode] = useState<Mode>('range');
  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(() => new Date());
  const range = mode === 'range';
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
  const [showNote, setShowNote] = useState(false);

  const trucks = useTrucks();
  const companyPrice = useQuery({ queryKey: ['fuel', 'price'], queryFn: () => costsApi.price() });
  const atIso = (range ? dayEnd(to) : at).toISOString();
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

  const truck = (trucks.data ?? []).find((v) => v.id === vehicleId);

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
  const trip = noTrip || range ? null : ctx.data?.trip ?? null;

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
        vehicle_id: vehicleId, at: range ? dayEnd(to).toISOString() : at.toISOString(),
        period_start: range ? dayStart(from).toISOString() : null, litres: L, price_per_litre: P, amount: A > 0 ? A : null,
        odometer_km: odo > 0 ? odo : null, odometer_ok: odometerOk, station: station.trim() || null, payment_method: method,
        note: note.trim() || null, receipt_url: receipt, match_trip: !noTrip && !range,
      });
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setSaved((n) => n + 1);
      setToast({ text: `Saved ${r.ref_id ?? ''} · ${truck?.plate_number ?? ''} · ${L} L${range ? ` · ${shortDay(from)} – ${shortDay(to)}` : ''}` });
      if (another) { setLitres(''); setAmount(''); setOdometer(''); setNote(''); setShowNote(false); setPhoto(null); setNoTrip(false); setVehicleId(''); setShowCheck(false); }
      else router.back();
    } catch (e) {
      if (e instanceof ApiProblem && e.code === 'ODOMETER_BACK') setAskOdo(e.message);
      else setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const figures = [
    { label: 'Amount', value: computed != null ? `SAR ${sar(A > 0 ? A : computed)}` : '—' },
    { label: 'Litres', value: L > 0 ? `${litres} L` : '—' },
    ...(sinceLast != null ? [{ label: 'Since last', value: `${sinceLast.toLocaleString()} km` }] : []),
  ];
  const pill = mismatch ? { text: 'Check the amount', tone: 'bad' as const }
    : priceOff ? { text: `Company ${companyPrice.data!.price}`, tone: 'warn' as const }
    : A > 0 && computed != null ? { text: 'Matches Petro', tone: 'good' as const }
    : null;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="Add fuel" sub={saved ? `${saved} saved · ${range ? 'next truck, same dates' : 'copy the next fill'}` : range ? 'Petrol pump totals for a date range' : 'Copy a fill from the Petro app'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 190 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={Truck} tone="blue" title="Truck">
            <TruckField value={vehicleId} onChange={(id) => { setVehicleId(id); setNoTrip(false); }} used={recent.data?.trucks} label="" />
            {vehicleId ? (
              trip ? (
                <View style={s.trip}>
                  <Face kind="customer" name={trip.customer ?? '?'} image={trip.customer_logo} size={26} />
                  <Text style={s.tripText} numberOfLines={1}>
                    <Text style={s.tripRef}>{trip.ref ?? 'Trip'}</Text>
                    {[trip.customer && niceName(trip.customer), trip.driver?.name].filter(Boolean).map((x) => `  ·  ${x}`).join('')}
                  </Text>
                  <TouchableOpacity onPress={() => { tap(); setNoTrip(true); }} hitSlop={10} style={s.unlink} accessibilityRole="button" accessibilityLabel="Don't link this trip"><Link2Off size={14} color={C.sub} /></TouchableOpacity>
                </View>
              ) : (
                <View style={s.noTrip}>
                  <Route size={14} color={C.faint} />
                  <Text style={s.noTripText} numberOfLines={2}>{range ? 'A date range counts on the truck only — not linked to one trip.' : noTrip ? 'Not linked to a trip — counts on the truck only.' : ctx.isLoading ? 'Looking for the trip…' : 'No trip at that time — counts on the truck only.'}</Text>
                  {noTrip && !range ? <TouchableOpacity onPress={() => { tap(); setNoTrip(false); }} style={s.relink}><Link2 size={13} color={C.brand} /><Text style={f.link}>Link</Text></TouchableOpacity> : null}
                </View>
              )
            ) : null}
          </Section>

          <Section icon={Droplets} tone="coral" title="Fill">
            <Pills value={mode} onChange={(m) => { tap(); setMode(m); }} options={MODES} />
            {range ? (
              <Row>
                <DayField label="From" value={from} max={to} onChange={setFrom} />
                <DayField label="To" value={to} min={from} max={new Date()} onChange={setTo} />
              </Row>
            ) : <WhenField value={at} onChange={setAt} label="Filled at" compact />}
            <Row>
              <NumField label={range ? 'Total litres' : 'Litres'} value={litres} onChange={setLitres} unit="L" big />
              <NumField label="Price per litre" value={price} onChange={setPrice} prefix="SAR" big
                hint={companyPrice.data?.price ? `Company ${companyPrice.data.price}` : 'No company price'}
                warn={priceOff ? `Company price is ${companyPrice.data!.price}` : null} />
            </Row>
            {showCheck ? (
              <NumField label={range ? 'Total amount from the pump' : 'Amount in the Petro app'} value={amount} onChange={setAmount} prefix="SAR" placeholder={computed != null ? sar(computed) : '0'}
                warn={mismatch ? `Doesn't match ${sar(computed)} — check the litres or price` : null}
                hint={A > 0 && !mismatch ? 'Matches litres × price' : 'Saved as typed'} />
            ) : (
              <TouchableOpacity onPress={() => { tap(); setShowCheck(true); }} style={{ alignSelf: 'flex-start' }}><Text style={f.link}>{range ? '+ Check against the pump total' : '+ Check against the Petro app amount'}</Text></TouchableOpacity>
            )}
            <Row>
              <NumField label={range ? 'Odometer at the end' : 'Odometer'} value={odometer} onChange={setOdometer} unit="km" decimals={false}
                placeholder={last ? String(Math.round(last)) : 'e.g. 120950'}
                warn={odoBack ? `Below last fill (${Math.round(last!).toLocaleString()})` : null}
                hint={sinceLast != null ? `${sinceLast.toLocaleString()} km since last`
                  : last != null ? `Last ${Math.round(last).toLocaleString()} km`
                  : ctx.data?.tracker_odometer ? `Tracker ${Math.round(ctx.data.tracker_odometer).toLocaleString()} km`
                  : 'For km per litre'} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <TextField label="Station" value={station} onChange={setStation} placeholder="Aldrees · Kharj Rd" suggestions={recent.data?.stations} />
              </View>
            </Row>
          </Section>

          <Section icon={CreditCard} tone="amber" title="Payment">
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

      <SaveBar
        primary="Save fill"
        onPrimary={() => save(false)}
        secondary="Save & next"
        onSecondary={() => save(true)}
        busy={busy}
        disabled={problems.length > 0}
        note={problems.length ? problems.join(' · ') : null}
        figures={figures}
        pill={pill}
      />
      <ConfirmSheet visible={askOdo != null} title="Odometer is lower than before" text={askOdo ?? ''} yes="Save anyway" no="Fix it" onNo={() => setAskOdo(null)} onYes={() => { setAskOdo(null); save(false, true); }} />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7FBF1', borderRadius: 12, paddingVertical: 8, paddingLeft: 8, paddingRight: 6 },
  tripText: { flex: 1, minWidth: 0, fontSize: 13, color: C.sub, fontWeight: '600' },
  tripRef: { fontSize: 13.5, fontWeight: '800', color: C.ink },
  unlink: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  noTrip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  noTripText: { flex: 1, fontSize: 12.5, color: C.sub, fontWeight: '500' },
  relink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  extras: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  extra: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
});
