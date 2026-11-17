/**
 * Route: /fuel-add?vehicle_id=… — copy one Petro app fill in (owner, 17 Nov: the Petro app has no
 * integration, so the office enters its fills by hand). In the order the Petro app shows them:
 * truck, when, litres, price (the company price prefilled), amount (worked out; type the Petro
 * amount to check it), odometer (last reading shown), station, receipt. The trip is matched
 * from the truck and time. "Save & add another" keeps the day, price and station for the next fill.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fuel, Link2Off } from 'lucide-react-native';
import { FUEL_PAYMENT_METHODS, fuelAmount, fuelAmountMismatch } from '@mercon/shared-types';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { niceName } from '../trips/create/components/ui';
import { Dropdown, Face, FilterGrid, MONO, R } from '../reports/reportUi';
import { ApiProblem, costsApi } from './costsApi';
import { ConfirmSheet, FormCard, NumField, ReceiptField, Row, SaveBar, TextField, WhenField, f, sar } from './formUi';

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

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
  const [odometer, setOdometer] = useState('');
  const [station, setStation] = useState('');
  const [method, setMethod] = useState<string>('Petro app');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [noTrip, setNoTrip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askOdo, setAskOdo] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [saved, setSaved] = useState(0);

  const trucks = useQuery({ queryKey: ['vehicles', 'lookup'], queryFn: () => operatorService.vehiclesLookup() });
  const companyPrice = useQuery({ queryKey: ['fuel', 'price'], queryFn: () => costsApi.price() });
  const atIso = at.toISOString();
  const ctx = useQuery({ queryKey: ['fuel', 'context', vehicleId, atIso.slice(0, 15)], queryFn: () => costsApi.context(vehicleId, atIso), enabled: !!vehicleId });
  const recent = useQuery({
    queryKey: ['fuel', 'recent-stations'],
    queryFn: async () => {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
      const r = await costsApi.fills({ startDate: start, endDate: end });
      const count = new Map<string, number>();
      for (const e of r.entries) if (e.station) count.set(e.station, (count.get(e.station) ?? 0) + 1);
      return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
    },
  });

  // The company price prefills an empty price.
  useEffect(() => {
    if (!price && companyPrice.data?.price) setPrice(String(companyPrice.data.price));
  }, [companyPrice.data?.price]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const truckOpts = useMemo(() => (trucks.data ?? []).map((v: any) => ({ value: v.id, label: v.plate_number, image: null, hint: v.asset_type ?? undefined })), [trucks.data]);
  const truck = truckOpts.find((o) => o.value === vehicleId);
  const trip = noTrip ? null : ctx.data?.trip ?? null;

  const problems = [
    !vehicleId && 'Pick the truck',
    !(L > 0) && 'Enter the litres',
    !(P > 0) && 'Enter the price per litre',
  ].filter(Boolean) as string[];

  const reset = (keep: boolean) => {
    setLitres(''); setAmount(''); setOdometer(''); setNote(''); setPhoto(null); setNoTrip(false);
    if (!keep) { setVehicleId(''); setStation(''); }
  };

  const save = async (another: boolean, odometerOk = false) => {
    if (problems.length || busy) return;
    setBusy(true);
    try {
      const receipt = photo ? await costsApi.uploadReceipt(photo) : null;
      const r = await costsApi.addFill({
        vehicle_id: vehicleId,
        at: at.toISOString(),
        litres: L,
        price_per_litre: P,
        amount: A > 0 ? A : null,
        odometer_km: odo > 0 ? odo : null,
        odometer_ok: odometerOk,
        station: station.trim() || null,
        payment_method: method,
        note: note.trim() || null,
        receipt_url: receipt,
        match_trip: !noTrip,
      });
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setSaved((n) => n + 1);
      setToast({ text: `Saved ${r.ref_id ?? ''} · ${truck?.label ?? ''} · ${L} L` });
      if (another) reset(true); else router.back();
    } catch (e) {
      if (e instanceof ApiProblem && e.code === 'ODOMETER_BACK') setAskOdo(e.message);
      else setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Add fuel fill" onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 130 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={s.banner}>
            <Fuel size={18} color={R.xl} />
            <Text style={s.bannerText}>Copy the fill from the Petro app. Fields are in the same order as its transaction.</Text>
            {saved ? <Text style={s.count}>{`${saved} saved`}</Text> : null}
          </View>

          <FilterGrid>
            <Dropdown form wide face="truck" label="Truck" value={vehicleId} onChange={setVehicleId} options={truckOpts} placeholder={trucks.isLoading ? 'Loading trucks…' : 'Pick the truck'} />
          </FilterGrid>

          <FormCard>
            <WhenField value={at} onChange={setAt} label="Filled at" />
            <Row>
              <NumField label="Litres" value={litres} onChange={setLitres} unit="L" big />
              <NumField
                label="Price / litre"
                value={price}
                onChange={setPrice}
                unit="SAR"
                big
                hint={companyPrice.data?.price ? `Company price ${companyPrice.data.price}` : 'No company price set'}
                warn={priceOff ? `Company price is ${companyPrice.data!.price}` : null}
              />
            </Row>
            <View style={s.total}>
              <View style={{ flex: 1 }}>
                <Text style={f.label}>Amount</Text>
                <Text style={[s.totalValue, MONO]}>{computed != null ? `SAR ${sar(A > 0 ? A : computed)}` : 'SAR —'}</Text>
                <Text style={f.hint}>{computed != null ? `${litres} L × ${price} = ${sar(computed)}` : 'Litres × price'}</Text>
              </View>
              <View style={{ width: 132 }}>
                <NumField label="Petro amount" value={amount} onChange={setAmount} unit="SAR" placeholder="optional" warn={mismatch ? `≠ ${sar(computed)}` : null} />
              </View>
            </View>
          </FormCard>

          <FormCard>
            <NumField
              label="Odometer"
              value={odometer}
              onChange={setOdometer}
              unit="km"
              decimals={false}
              placeholder={last ? String(Math.round(last)) : 'e.g. 120950'}
              warn={odoBack ? `Lower than the last fill (${Math.round(last!).toLocaleString()} km)` : null}
              hint={
                sinceLast != null ? `${sinceLast.toLocaleString()} km since the last fill`
                  : last != null ? `Last fill: ${Math.round(last).toLocaleString()} km`
                  : ctx.data?.tracker_odometer ? `Tracker shows ${Math.round(ctx.data.tracker_odometer).toLocaleString()} km`
                  : 'Needed to work out km per litre'
              }
            />
            <TextField label="Station" value={station} onChange={setStation} placeholder="e.g. Aldrees · Kharj Rd" suggestions={recent.data} />
          </FormCard>

          <FormCard title="Trip">
            {!vehicleId ? (
              <Text style={f.hint}>Pick the truck first. The trip it was on at that time is linked.</Text>
            ) : trip ? (
              <View style={s.trip}>
                <Face kind="customer" name={trip.customer ?? '?'} image={trip.customer_logo} size={34} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.tripRef}>{trip.ref ?? 'Trip'}</Text>
                  <Text style={f.hint} numberOfLines={1}>{[trip.customer && niceName(trip.customer), trip.driver?.name].filter(Boolean).join(' · ')}</Text>
                </View>
                {trip.driver ? <Face kind="driver" name={trip.driver.name} image={trip.driver.avatar} size={30} /> : null}
                <TouchableOpacity onPress={() => setNoTrip(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Don't link a trip"><Link2Off size={18} color={R.sub} /></TouchableOpacity>
              </View>
            ) : (
              <View style={{ gap: 6 }}>
                <Text style={f.hint}>{noTrip ? 'Not linked to a trip — it counts on the truck only.' : ctx.isLoading ? 'Looking for the trip…' : 'No trip on this truck at that time — it counts on the truck only.'}</Text>
                {noTrip ? <TouchableOpacity onPress={() => setNoTrip(false)}><Text style={f.link}>Link the trip again</Text></TouchableOpacity> : null}
              </View>
            )}
          </FormCard>

          <FormCard>
            <FilterGrid>
              <Dropdown form wide label="Paid with" value={method} onChange={setMethod} options={FUEL_PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} />
            </FilterGrid>
            <ReceiptField photo={photo} onPick={setPhoto} onClear={() => setPhoto(null)} uploading={busy && !!photo} />
            <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          </FormCard>
        </ScrollView>
      </KeyboardAvoidingView>

      <SaveBar
        primary="Save"
        onPrimary={() => save(false)}
        secondary="Save & add another"
        onSecondary={() => save(true)}
        busy={busy}
        disabled={problems.length > 0}
        note={problems.length ? problems.join(' · ') : computed != null ? `${truck?.label ?? ''} · ${litres} L · SAR ${sar(A > 0 ? A : computed)}` : null}
      />
      <ConfirmSheet
        visible={askOdo != null}
        title="Odometer is lower than before"
        text={askOdo ?? ''}
        yes="Save anyway"
        no="Fix it"
        onNo={() => setAskOdo(null)}
        onYes={() => { setAskOdo(null); save(false, true); }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: R.xlSoft, borderRadius: 4, borderWidth: 1, borderColor: '#C9E2D3', padding: 10 },
  bannerText: { flex: 1, fontSize: 12.5, color: R.ink, fontWeight: '600', lineHeight: 17 },
  count: { fontSize: 12, fontWeight: '900', color: R.xl, ...MONO },
  total: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: R.grid },
  totalValue: { fontSize: 24, fontWeight: '900', color: R.xl },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tripRef: { fontSize: 15, fontWeight: '900', color: R.ink },
});
