/**
 * Route: /fuel — the fuel log (owner, 17 Nov). The company diesel price on top (edit it here), the
 * period's litres and cost, every truck's km per litre and cost per km (the cue for a truck
 * using too much), and the fills copied in from the Petro app. + Add fill opens the quick form.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Modal, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fuel, Pencil, Plus } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { PERIODS, periodRange, rangeText, type PeriodId } from '../reports/reportModel';
import { DataBar, Dropdown, Face, FilterGrid, MONO, R, ReportHeader, Sheet, SheetTabs, T, Who, type Col } from '../reports/reportUi';
import { costsApi, type FuelEntry, type TruckFuel } from './costsApi';
import { NO_OUTLINE, sar } from './formUi';

type Tab = 'trucks' | 'fills';
const FUEL_PERIODS = PERIODS.filter(([k]) => k !== 'today');

export default function FuelScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [period, setPeriod] = useState<PeriodId>('month');
  const [truck, setTruck] = useState('');
  const [tab, setTab] = useState<Tab>('trucks');
  const [editPrice, setEditPrice] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const { start, end } = periodRange(period);

  const ov = useQuery({ queryKey: ['fuel', 'overview', start, end], queryFn: () => costsApi.overview({ startDate: start, endDate: end }) });
  const fills = useQuery({ queryKey: ['fuel', 'fills', start, end, truck], queryFn: () => costsApi.fills({ startDate: start, endDate: end, vehicle_id: truck || undefined }) });
  const d = ov.data;
  const trucks = d?.trucks ?? [];
  const entries = fills.data?.entries ?? [];
  const fleetKmL = useMemo(() => {
    const withEff = trucks.filter((t) => t.km_per_litre);
    return withEff.length ? withEff.reduce((s, t) => s + t.km_per_litre!, 0) / withEff.length : null;
  }, [trucks]);
  const maxCostKm = Math.max(0.01, ...trucks.map((t) => t.cost_per_km ?? 0));

  const effColor = (k: number | null) => (k == null || fleetKmL == null ? R.faint : k >= fleetKmL * 0.95 ? R.ok : k >= fleetKmL * 0.85 ? R.warn : R.late);

  const truckCols: Col<TruckFuel>[] = [
    { key: 'truck', title: 'Truck', width: 132, render: (t) => <Who kind="truck" name={t.vehicle.plate} image={t.vehicle.image} strong size={24} /> },
    { key: 'kml', title: 'Km / L', width: 74, align: 'right', fill: (t) => (t.km_per_litre != null && fleetKmL != null && t.km_per_litre < fleetKmL * 0.85 ? R.lateSoft : undefined), render: (t) => <T strong color={effColor(t.km_per_litre)}>{t.km_per_litre != null ? t.km_per_litre.toFixed(2) : '—'}</T> },
    { key: 'cpk', title: 'SAR / km', width: 96, render: (t) => (t.cost_per_km != null ? <DataBar share={t.cost_per_km / maxCostKm} color={R.coral}><T strong>{t.cost_per_km.toFixed(2)}</T></DataBar> : <T dim>No km</T>) },
    { key: 'cost', title: 'Cost', width: 92, align: 'right', render: (t) => <T strong>{sar(t.cost, 0)}</T> },
    { key: 'litres', title: 'Litres', width: 76, align: 'right', render: (t) => <T>{Math.round(t.litres).toLocaleString()}</T> },
    { key: 'km', title: 'Km', width: 96, align: 'right', render: (t) => <T dim={t.km == null}>{t.km != null ? `${t.km.toLocaleString()}${t.km_source === 'gps' ? ' · GPS' : ''}` : '—'}</T> },
    { key: 'fills', title: 'Fills', width: 52, align: 'right', render: (t) => <T>{t.fills}</T> },
    { key: 'odo', title: 'Last odo', width: 92, align: 'right', render: (t) => <T dim={t.last_odometer == null}>{t.last_odometer != null ? Math.round(t.last_odometer).toLocaleString() : '—'}</T> },
  ];

  const fillCols: Col<FuelEntry>[] = [
    {
      key: 'truck', title: 'Truck', width: 132,
      render: (e) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Face kind="truck" name={e.vehicle?.plate ?? '?'} image={e.vehicle?.image} size={22} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T strong>{e.vehicle?.plate ?? '—'}</T>
            <T dim small>{new Date(e.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Riyadh' })}</T>
          </View>
        </View>
      ),
    },
    { key: 'litres', title: 'Litres', width: 70, align: 'right', render: (e) => <T strong>{e.litres != null ? e.litres.toFixed(1) : '—'}</T> },
    { key: 'amount', title: 'SAR', width: 84, align: 'right', render: (e) => <T strong>{sar(e.amount)}</T> },
    { key: 'price', title: 'Price', width: 60, align: 'right', fill: (e) => (e.price_per_litre != null && d?.price.price && Math.abs(e.price_per_litre - d.price.price) > 0.2 ? R.warnSoft : undefined), render: (e) => <T>{e.price_per_litre != null ? e.price_per_litre.toFixed(2) : '—'}</T> },
    { key: 'odo', title: 'Odometer', width: 90, align: 'right', fill: (e) => (e.odometer_km == null ? R.warnSoft : undefined), render: (e) => <T dim={e.odometer_km == null} color={e.odometer_km == null ? R.warn : undefined}>{e.odometer_km != null ? Math.round(e.odometer_km).toLocaleString() : 'Missing'}</T> },
    { key: 'station', title: 'Station', width: 140, render: (e) => <T>{e.station ?? '—'}</T> },
    { key: 'trip', title: 'Trip', width: 140, render: (e) => (e.trip ? <Who kind="customer" name={e.trip.ref ?? '—'} image={e.trip.customer_logo} /> : <T dim>Truck only</T>) },
    { key: 'driver', title: 'Driver', width: 130, render: (e) => (e.driver ? <Who kind="driver" name={e.driver.name} image={e.driver.avatar} /> : <T dim>—</T>) },
    { key: 'paid', title: 'Paid with', width: 96, render: (e) => <T>{e.payment_method ?? '—'}</T> },
  ];

  const truckOpts = [{ value: '', label: 'All trucks' }, ...trucks.map((t) => ({ value: t.vehicle.id, label: t.vehicle.plate, image: t.vehicle.image, hint: `${t.fills}` }))];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Fuel log" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 110 + insets.bottom }]} refreshControl={<RefreshControl refreshing={ov.isRefetching} onRefresh={() => { ov.refetch(); fills.refetch(); }} />}>
        <ReportHeader kicker="Fuel" title="Fuel log" period={rangeText(start, end)} note="Fills copied in from the Petro app. Km per litre comes from the odometer readings." />

        <TouchableOpacity activeOpacity={0.85} onPress={() => { tap(); setEditPrice(true); }} style={s.price} accessibilityRole="button" accessibilityLabel="Change the company fuel price">
          <View style={s.priceIcon}><Fuel size={20} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.priceLabel}>COMPANY DIESEL PRICE</Text>
            <Text style={[s.priceValue, MONO]}>{d?.price.price != null ? `SAR ${d.price.price.toFixed(2)} / L` : 'Not set'}</Text>
            <Text style={s.priceSub}>{d?.price.updated_at ? `Changed ${new Date(d.price.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${d.price.updated_by ? ` by ${d.price.updated_by}` : ''}` : 'Prefills every fill and estimates trips with no receipt'}</Text>
          </View>
          <View style={s.edit}><Pencil size={14} color={R.xl} /><Text style={s.editText}>Change</Text></View>
        </TouchableOpacity>

        <FilterGrid>
          <Dropdown label="Period" value={period} onChange={(v) => setPeriod(v as PeriodId)} options={FUEL_PERIODS.map(([k, l]) => ({ value: k, label: l }))} />
          <Dropdown face="truck" label="Truck" value={truck} onChange={(v) => { setTruck(v); if (v) setTab('fills'); }} options={truckOpts} placeholder="All trucks" />
        </FilterGrid>

        {ov.isLoading ? <SkeletonBlock height={120} radius={4} /> : d ? (
          <View style={s.summary}>
            <Fig label="Fuel cost" value={`SAR ${sar(d.totals.cost, 0)}`} big />
            <View style={s.figRow}>
              <Fig label="Litres" value={Math.round(d.totals.litres).toLocaleString()} />
              <Fig label="Fills" value={String(d.totals.fills)} />
              <Fig label="Avg price" value={d.totals.avg_price != null ? d.totals.avg_price.toFixed(2) : '—'} />
              <Fig label="Fleet km/L" value={fleetKmL != null ? fleetKmL.toFixed(2) : '—'} last />
            </View>
            {d.totals.missing_odometer ? (
              <View style={s.cue}><View style={[s.cueDot, { backgroundColor: R.warn }]} /><Text style={s.cueText}>{`${d.totals.missing_odometer} fill${d.totals.missing_odometer === 1 ? '' : 's'} with no odometer — km per litre can't use them`}</Text></View>
            ) : null}
          </View>
        ) : null}

        {ov.isError ? (
          <EmptyState title="Couldn’t load the fuel log" subtitle="Check the connection and try again." />
        ) : (
          <View>
            {tab === 'trucks' ? (
              <Sheet cols={truckCols} rows={trucks} keyOf={(t) => t.vehicle.id} onRow={(t) => { setTruck(t.vehicle.id); setTab('fills'); }} empty="No fills in this period. Tap Add fill to copy one in from the Petro app." />
            ) : (
              <Sheet cols={fillCols} rows={entries} keyOf={(e) => e.id} empty="No fills for this truck in this period." />
            )}
            <SheetTabs<Tab> value={tab} onChange={setTab} tabs={[['trucks', 'By truck', trucks.length], ['fills', 'Fills', entries.length]]} />
          </View>
        )}
        <Text style={s.note}>Km per litre is green when the truck is at or above the fleet average, amber a little below, red more than 15% below. Swipe the sheet sideways for more columns.</Text>
      </ScrollView>

      <View style={[s.fabWrap, { bottom: 18 + insets.bottom }]}>
        <TouchableOpacity style={s.fab} onPress={() => { tap(); router.push({ pathname: '/fuel-add', params: truck ? { vehicle_id: truck } : {} }); }} accessibilityRole="button" accessibilityLabel="Add fuel fill">
          <Plus size={20} color="#fff" strokeWidth={2.6} />
          <Text style={s.fabText}>Add fill</Text>
        </TouchableOpacity>
      </View>

      <PriceSheet
        visible={editPrice}
        current={d?.price.price ?? null}
        onClose={() => setEditPrice(false)}
        onSaved={(p) => { setEditPrice(false); qc.invalidateQueries({ queryKey: ['fuel'] }); setToast({ text: `Company price is now SAR ${p.toFixed(2)} / L` }); }}
        onError={(m) => setToast({ text: m, error: true })}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function Fig({ label, value, big, last }: { label: string; value: string; big?: boolean; last?: boolean }) {
  return (
    <View style={[big ? null : s.fig, last && { borderRightWidth: 0 }]}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[big ? s.figBig : s.figValue, MONO]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function PriceSheet({ visible, current, onClose, onSaved, onError }: { visible: boolean; current: number | null; onClose: () => void; onSaved: (p: number) => void; onError: (m: string) => void }) {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const v = Number(value);
  const ok = v > 0 && v < 50;
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try { const r = await costsApi.setPrice(v); onSaved(r.price ?? v); setValue(''); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onShow={() => setValue(current != null ? String(current) : '')}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: 14 + insets.bottom }]}>
        <Text style={s.sheetTitle}>Company diesel price</Text>
        <Text style={s.sheetText}>Prefills the price on every new fill. Fills already saved keep their own price.</Text>
        <View style={s.priceBox}>
          <Text style={s.priceCur}>SAR</Text>
          <TextInput value={value} onChangeText={(t) => setValue(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" autoFocus style={[s.priceInput, MONO]} placeholder="2.33" placeholderTextColor="#B9B8B4" accessibilityLabel="Price per litre" />
          <Text style={s.priceCur}>/ L</Text>
        </View>
        <TouchableOpacity style={[s.save, (!ok || busy) && { opacity: 0.45 }]} disabled={!ok || busy} onPress={save} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save price</Text>}
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  price: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, borderLeftWidth: 4, borderLeftColor: R.xl, padding: 12 },
  priceIcon: { width: 40, height: 40, borderRadius: 8, backgroundColor: R.xl, alignItems: 'center', justifyContent: 'center' },
  priceLabel: { fontSize: 9.5, fontWeight: '900', color: R.faint, letterSpacing: 1 },
  priceValue: { fontSize: 20, fontWeight: '900', color: R.ink },
  priceSub: { fontSize: 11.5, color: R.sub, fontWeight: '600' },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, backgroundColor: R.xlSoft },
  editText: { fontSize: 12.5, fontWeight: '900', color: R.xl },
  summary: { backgroundColor: R.paper, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 4, padding: 12, gap: 10 },
  figRow: { flexDirection: 'row', paddingTop: 10, borderTopWidth: 1, borderTopColor: R.grid },
  fig: { flex: 1, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: R.grid },
  figLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 0.9, textTransform: 'uppercase' },
  figBig: { fontSize: 26, fontWeight: '900', color: R.ink },
  figValue: { fontSize: 16, fontWeight: '900', color: R.ink },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: R.warnSoft, borderRadius: 4, paddingHorizontal: 10, paddingVertical: 7 },
  cueDot: { width: 7, height: 7, borderRadius: 4 },
  cueText: { flex: 1, fontSize: 12, fontWeight: '700', color: R.warn },
  note: { fontSize: 11.5, color: R.sub },
  fabWrap: { position: 'absolute', right: 16 },
  fab: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: R.xl, borderRadius: 28, paddingHorizontal: 20, paddingVertical: 14, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  fabText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  sheet: { backgroundColor: R.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: R.ink },
  sheetText: { fontSize: 14, color: R.sub, lineHeight: 20 },
  priceBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 2, borderColor: R.xl, borderRadius: 8, paddingHorizontal: 14 },
  priceCur: { fontSize: 16, fontWeight: '800', color: R.sub },
  priceInput: { flex: 1, minWidth: 0, width: '100%', fontSize: 32, fontWeight: '900', color: R.ink, paddingVertical: 10, ...NO_OUTLINE },
  save: { backgroundColor: R.xl, borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
