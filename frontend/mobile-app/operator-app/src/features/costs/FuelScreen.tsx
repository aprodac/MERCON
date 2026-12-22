/**
 * Route: /fuel?vehicle_id=… — the fuel log (owner, 17 Nov; redesigned 25 Nov to the Expenses look).
 * A dark card with the period's fuel spend, litres and the fleet's km per litre; the company diesel
 * price as one row (tap to change); then By truck — each truck's km per litre against the fleet,
 * the ones using too much first — or Fills, copied in from the Petro app, grouped by day.
 * "+" in the top bar adds a fill (for the picked truck when one is picked).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Modal, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Fuel, Gauge, Plus, Route as RouteIcon, TrendingDown, X } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { periodRange, type PeriodId } from '../reports/reportModel';
import { Face } from '../reports/reportUi';
import { Hero, HeroSegments, HeroStat, IconTile, MONO, Segments, Tag, addDaysYmd, money, riyadhYmd, shadow, todayYmd, u } from '../finance/financeUi';
import { costsApi, type FuelEntry, type TruckFuel } from './costsApi';
import { C, NO_OUTLINE, Pill, f } from './formUi';

type Tab = 'trucks' | 'fills';
const PERIODS: [PeriodId, string][] = [['week', '7 days'], ['month', 'This month'], ['last_month', 'Last month']];
/** A truck this far under the fleet's km per litre is flagged (red); a little under is amber. */
const BAD = 0.85;
const FAIR = 0.95;

const dayLabel = (day: string) => {
  const today = todayYmd();
  if (day === today) return 'Today';
  if (day === addDaysYmd(today, -1)) return 'Yesterday';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Riyadh' });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' });
/** A pump-total entry shows its range ("1 Dec – 10 Dec"); a single fill its time. */
const whenOf = (e: FuelEntry) => (e.period_start ? `${dayOf(e.period_start)} – ${dayOf(e.at)}` : timeOf(e.at));

export default function FuelScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ vehicle_id?: string }>();
  const [period, setPeriod] = useState<PeriodId>('month');
  const [truck, setTruck] = useState(p.vehicle_id ?? '');
  const [tab, setTab] = useState<Tab>(p.vehicle_id ? 'fills' : 'trucks');
  const [editPrice, setEditPrice] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const { start, end } = periodRange(period);

  const ov = useQuery({ queryKey: ['fuel', 'overview', start, end], queryFn: () => costsApi.overview({ startDate: start, endDate: end }) });
  const fills = useQuery({ queryKey: ['fuel', 'fills', start, end, truck], queryFn: () => costsApi.fills({ startDate: start, endDate: end, vehicle_id: truck || undefined }) });
  const d = ov.data;
  const entries = useMemo(() => fills.data?.entries ?? [], [fills.data]);

  const fleetKmL = useMemo(() => {
    const withEff = (d?.trucks ?? []).filter((t) => t.km_per_litre);
    return withEff.length ? withEff.reduce((s, t) => s + t.km_per_litre!, 0) / withEff.length : null;
  }, [d]);
  const vsFleet = (t: TruckFuel) => (t.km_per_litre != null && fleetKmL ? t.km_per_litre / fleetKmL : null);
  // The trucks using too much first, then by what they cost.
  const trucks = useMemo(() => [...(d?.trucks ?? [])].sort((a, b) => {
    const ra = vsFleet(a), rb = vsFleet(b);
    const fa = ra != null && ra < BAD ? 0 : 1, fb = rb != null && rb < BAD ? 0 : 1;
    return fa - fb || b.cost - a.cost;
  }), [d, fleetKmL]); // eslint-disable-line react-hooks/exhaustive-deps
  const heavy = trucks.filter((t) => (vsFleet(t) ?? 1) < BAD);
  const best = Math.max(0.01, ...trucks.map((t) => t.km_per_litre ?? 0));
  const picked = trucks.find((t) => t.vehicle.id === truck) ?? null;

  const totals = picked
    ? { cost: picked.cost, litres: picked.litres, fills: picked.fills, avg: picked.avg_price, kml: picked.km_per_litre, cpk: picked.cost_per_km }
    : { cost: d?.totals.cost ?? 0, litres: d?.totals.litres ?? 0, fills: d?.totals.fills ?? 0, avg: d?.totals.avg_price ?? null, kml: fleetKmL, cpk: avgCostPerKm(trucks) };

  const byDay = useMemo(() => {
    const g = new Map<string, FuelEntry[]>();
    for (const e of entries) { const k = riyadhYmd(e.at); g.set(k, [...(g.get(k) ?? []), e]); }
    return [...g.entries()];
  }, [entries]);

  const pickTruck = (id: string) => { tap(); setTruck(id); if (id) setTab('fills'); };
  const addFill = () => router.push({ pathname: '/fuel-add', params: truck ? { vehicle_id: truck } : {} });
  const refresh = () => { ov.refetch(); fills.refetch(); };
  const price = d?.price;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Fuel log" actions={[{ icon: Plus, label: 'Add fuel fill', onPress: addFill }]} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 60 + insets.bottom }]} refreshControl={<RefreshControl refreshing={ov.isRefetching} onRefresh={refresh} tintColor={C.brand} />}>
        <Hero>
          <HeroSegments value={period} onChange={setPeriod} options={PERIODS} />
          <Text style={u.heroLabel}>{picked ? `Fuel · ${picked.vehicle.plate}` : 'Spent on fuel'}</Text>
          <Text style={[u.heroAmount, MONO]}>{ov.isLoading ? '…' : money(totals.cost)}</Text>
          <Text style={u.heroFoot}>
            {[`${Math.round(totals.litres).toLocaleString('en-US')} L`, `${totals.fills} fill${totals.fills === 1 ? '' : 's'}`, totals.avg != null ? `avg SAR ${totals.avg.toFixed(2)} / L` : null].filter(Boolean).join('  ·  ')}
          </Text>
          {(heavy.length && !picked) || d?.totals.missing_odometer ? (
            <View style={s.flags}>
              {heavy.length && !picked ? (
                <TouchableOpacity style={[s.flag, { backgroundColor: 'rgba(244,163,163,0.16)' }]} onPress={() => { tap(); setTab('trucks'); }} accessibilityRole="button" accessibilityLabel={`${heavy.length} trucks using 15% more fuel than the fleet`}>
                  <TrendingDown size={13} color="#F4A3A3" strokeWidth={2.6} />
                  <Text style={[s.flagText, { color: '#F4A3A3' }]}>{`${heavy.length} truck${heavy.length === 1 ? '' : 's'}`}</Text>
                </TouchableOpacity>
              ) : null}
              {d?.totals.missing_odometer ? (
                <TouchableOpacity style={[s.flag, { backgroundColor: 'rgba(245,197,122,0.16)' }]} onPress={() => { tap(); setTab('fills'); }} accessibilityRole="button" accessibilityLabel={`${d.totals.missing_odometer} fills with no odometer`}>
                  <Gauge size={13} color="#F5C57A" strokeWidth={2.6} />
                  <Text style={[s.flagText, { color: '#F5C57A' }]}>{`${d.totals.missing_odometer} no odo`}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          <View style={u.heroStats}>
            <HeroStat label={picked ? 'Km per litre' : 'Fleet km / L'} value={totals.kml != null ? totals.kml.toFixed(2) : '—'} tone={picked && vsFleet(picked) != null ? (vsFleet(picked)! < BAD ? 'bad' : vsFleet(picked)! < FAIR ? 'warn' : 'good') : undefined} />
            <HeroStat label="SAR per km" value={totals.cpk != null ? totals.cpk.toFixed(2) : '—'} />
            <HeroStat label={picked ? 'Fleet km / L' : 'Trucks'} value={picked ? (fleetKmL != null ? fleetKmL.toFixed(2) : '—') : String(d?.totals.trucks ?? trucks.length)} />
          </View>
        </Hero>

        {/* The company diesel price — one row, tap to change. */}
        <TouchableOpacity style={s.price} activeOpacity={0.8} onPress={() => { tap(); setEditPrice(true); }} accessibilityRole="button" accessibilityLabel="Change the company diesel price">
          <IconTile icon={Fuel} tone="coral" size={34} />
          <Text style={[s.priceLabel, { flex: 1 }]}>Diesel</Text>
          {price?.price != null ? <Text style={[s.priceValue, MONO]}>{`SAR ${price.price.toFixed(2)}`}<Text style={s.priceUnit}> / L</Text></Text> : <Tag text="Not set" tone="warn" />}
          <ChevronRight size={18} color={C.faint} />
        </TouchableOpacity>

        <Segments<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'trucks', label: `By truck · ${trucks.length}` },
            { value: 'fills', label: `Fills · ${fills.isLoading ? '–' : entries.length}` },
          ]}
        />

        {trucks.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={f.pills}>
            <Pill text="All trucks" on={!truck} onPress={() => pickTruck('')} />
            {trucks.map((t) => <Pill key={t.vehicle.id} text={t.vehicle.plate} on={truck === t.vehicle.id} onPress={() => pickTruck(truck === t.vehicle.id ? '' : t.vehicle.id)} />)}
          </ScrollView>
        ) : null}

        {ov.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /></View>
        ) : ov.isError ? (
          <EmptyState title="Couldn’t load the fuel log" subtitle="Check the connection and pull to try again." />
        ) : tab === 'trucks' ? (
          trucks.length ? (
            <View style={s.group}>
              {(picked ? [picked] : trucks).map((t, i, all) => (
                <TruckRow key={t.vehicle.id} t={t} ratio={vsFleet(t)} best={best} last={i === all.length - 1} onPress={() => pickTruck(t.vehicle.id)} />
              ))}
            </View>
          ) : <Empty onAdd={addFill} />
        ) : fills.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={74} radius={18} /><SkeletonBlock height={74} radius={18} /></View>
        ) : entries.length ? (
          byDay.map(([day, rows]) => (
            <View key={day} style={{ gap: 8 }}>
              <View style={s.dayHead}>
                <Text style={s.dayLabel}>{dayLabel(day)}</Text>
                <Text style={[s.dayTotal, MONO]}>{money(rows.reduce((a, e) => a + e.amount, 0))}</Text>
              </View>
              <View style={s.group}>
                {rows.map((e, i) => <FillRow key={e.id} e={e} companyPrice={price?.price ?? null} last={i === rows.length - 1} />)}
              </View>
            </View>
          ))
        ) : <Empty onAdd={addFill} truck={picked?.vehicle.plate} onClear={truck ? () => pickTruck('') : undefined} />}
      </ScrollView>

      <PriceSheet
        visible={editPrice}
        current={price?.price ?? null}
        onClose={() => setEditPrice(false)}
        onSaved={(v) => { setEditPrice(false); qc.invalidateQueries({ queryKey: ['fuel'] }); setToast({ text: `Diesel price is now SAR ${v.toFixed(2)} / L` }); }}
        onError={(m) => setToast({ text: m, error: true })}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

/** Litre-weighted SAR per km across the trucks that have km. */
function avgCostPerKm(trucks: TruckFuel[]): number | null {
  const withKm = trucks.filter((t) => t.km && t.km > 0);
  const km = withKm.reduce((a, t) => a + (t.km ?? 0), 0);
  return km > 0 ? withKm.reduce((a, t) => a + t.cost, 0) / km : null;
}

function TruckRow({ t, ratio, best, last, onPress }: { t: TruckFuel; ratio: number | null; best: number; last: boolean; onPress: () => void }) {
  const tone = ratio == null ? null : ratio < BAD ? 'bad' : ratio < FAIR ? 'warn' : 'good';
  const color = tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : tone === 'good' ? C.ok : C.faint;
  const pct = ratio != null ? Math.round((ratio - 1) * 100) : null;
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.7} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${t.vehicle.plate}, ${t.km_per_litre != null ? `${t.km_per_litre.toFixed(2)} km per litre` : 'no km'}`}>
      <Face kind="truck" name={t.vehicle.plate} image={t.vehicle.image} size={32} />
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={s.rowTop}>
          <Text style={s.rowTitle} numberOfLines={1}>{t.vehicle.plate}</Text>
          {pct != null && tone !== 'good' ? <Tag text={`${pct}% vs fleet`} tone={tone === 'bad' ? 'bad' : 'warn'} /> : null}
        </View>
        <Text style={[s.rowSub, MONO]} numberOfLines={1}>{money(t.cost)}</Text>
        <View style={s.track}><View style={[s.trackFill, { flex: Math.max(0.02, (t.km_per_litre ?? 0) / best), backgroundColor: color }]} /><View style={{ flex: Math.max(0, 1 - (t.km_per_litre ?? 0) / best) }} /></View>
      </View>
      <View style={{ alignItems: 'flex-end', minWidth: 58 }}>
        <Text style={[s.kml, MONO, { color: t.km_per_litre != null ? color : C.faint }]}>{t.km_per_litre != null ? t.km_per_litre.toFixed(2) : '—'}</Text>
        <Text style={s.kmlUnit}>{t.km_per_litre != null ? 'km / L' : 'No km'}</Text>
      </View>
    </TouchableOpacity>
  );
}

function FillRow({ e, companyPrice, last }: { e: FuelEntry; companyPrice: number | null; last: boolean }) {
  const offPrice = e.price_per_litre != null && companyPrice != null && Math.abs(e.price_per_litre - companyPrice) > 0.2;
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <Face kind="truck" name={e.vehicle?.plate ?? '?'} image={e.vehicle?.image} size={32} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{[e.vehicle?.plate ?? 'Truck', e.station].filter(Boolean).join('  ·  ')}</Text>
        <View style={s.meta}>
          <Text style={s.metaText}>{whenOf(e)}</Text>
          {e.litres != null ? <Text style={s.metaText}>{`${e.litres.toFixed(0)} L`}</Text> : null}
          {e.price_per_litre != null ? <Text style={[s.metaText, offPrice && { color: C.warn }]}>{`@ ${e.price_per_litre.toFixed(2)}`}</Text> : null}
          {e.driver ? <View style={s.chip}><Face kind="driver" name={e.driver.name} image={e.driver.avatar} size={14} /><Text style={s.chipText} numberOfLines={1}>{e.driver.name.split(' ')[0]}</Text></View> : null}
          {e.trip?.ref ? <View style={s.chip}><RouteIcon size={11} color={C.text} /><Text style={s.chipText}>{e.trip.ref}</Text></View> : null}
          {e.odometer_km == null ? <Tag text="No odometer" tone="warn" /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[s.amount, MONO]}>{e.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
        {e.odometer_km != null ? <Text style={s.ref}>{`${Math.round(e.odometer_km).toLocaleString('en-US')} km`}</Text> : null}
      </View>
    </View>
  );
}

function Empty({ onAdd, truck, onClear }: { onAdd: () => void; truck?: string; onClear?: () => void }) {
  return (
    <View style={u.empty}>
      <View style={u.emptyIcon}><Fuel size={26} color={C.brand} /></View>
      <Text style={u.emptyTitle}>{truck ? `No fills for ${truck}` : 'No fills in this period'}</Text>
      <Text style={u.emptyText}>Copy a fill in from the Petro app.</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {onClear ? (
          <TouchableOpacity style={[u.emptyBtn, s.ghostBtn]} onPress={() => { tap(); onClear(); }}><X size={16} color={C.ink} /><Text style={[u.emptyBtnText, { color: C.ink }]}>All trucks</Text></TouchableOpacity>
        ) : null}
        <TouchableOpacity style={u.emptyBtn} onPress={() => { tap(); onAdd(); }}><Plus size={16} color="#fff" /><Text style={u.emptyBtnText}>Add a fill</Text></TouchableOpacity>
      </View>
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
        <Text style={s.sheetTitle}>Diesel price</Text>
        <Text style={s.sheetText}>Prefills every new fill. Saved fills keep their own price.</Text>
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
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  price: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 11, ...shadow },
  priceLabel: { fontSize: 15, fontWeight: '700', color: C.ink },
  priceUnit: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  flags: { flexDirection: 'row', gap: 8, marginTop: 2 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  flagText: { fontSize: 12.5, fontWeight: '800' },
  priceValue: { fontSize: 16, fontWeight: '800', color: C.ink },
  group: { backgroundColor: '#fff', borderRadius: 18, ...shadow },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTitle: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: C.ink },
  rowSub: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  track: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: C.field },
  trackFill: { borderRadius: 3 },
  kml: { fontSize: 18, fontWeight: '800' },
  kmlUnit: { fontSize: 11, fontWeight: '700', color: C.faint },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  dayLabel: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaText: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, maxWidth: 120 },
  chipText: { fontSize: 12, fontWeight: '800', color: C.text },
  amount: { fontSize: 16, fontWeight: '800', color: C.ink },
  ref: { fontSize: 11, fontWeight: '600', color: C.faint },
  ghostBtn: { backgroundColor: C.field },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: C.ink },
  sheetText: { fontSize: 14, color: C.sub, lineHeight: 20 },
  priceBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 2, borderColor: C.brand, borderRadius: 14, paddingHorizontal: 14 },
  priceCur: { fontSize: 16, fontWeight: '800', color: C.sub },
  priceInput: { flex: 1, minWidth: 0, width: '100%', fontSize: 32, fontWeight: '800', color: C.ink, paddingVertical: 10, ...NO_OUTLINE },
  save: { backgroundColor: C.brand, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
