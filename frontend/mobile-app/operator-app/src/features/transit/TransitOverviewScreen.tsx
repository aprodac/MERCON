/**
 * Route: /transit — Transit times (side menu). Every customer's quotation
 * routes on one page, one card per complete trip: the way out and its way back together, not a
 * card per leg (TestFlight 22 Dec: "Show complete trip not leg sets"). Each leg keeps its own Given
 * TT — what Create trip plans for new trips, in every truck size — next to the actual average of
 * the last 90 days and how it compares. Admin / Operator set the Given TT, use the
 * actual average or reset it right here; a customer's own Transit times page
 * keeps the per-trip detail.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, RotateCcw, Route as RouteIcon, Search, SquarePen, X } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { TourPart } from '@/features/help/tourParts';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Card, INK, MUTED, PAGE, tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { TransitSheet } from '../trips/create/components/TransitSheet';
import { RouteSketch } from './RouteSketch';
import { TONE, completeTrips, hm, overText, overviewRoutes, quotationRouteMatches, routeKm, routeTone, runsLate, type CompleteTrip, type OverviewRoute } from './transitModel';

type Filter = 'all' | 'set' | 'unset' | 'late';
const FILTERS: [Filter, string][] = [['all', 'All'], ['set', 'TT set'], ['unset', 'Not set'], ['late', 'Running late']];
export default function TransitOverviewScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { role } = useAuth();
  const canSet = role === 'Admin' || role === 'Operator';
  const q = useQuery({ queryKey: ['transit', 'overview'], queryFn: () => operatorService.transitOverview() });
  const all = useMemo(() => overviewRoutes(q.data ?? []), [q.data]);
  const [customer, setCustomer] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<OverviewRoute | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  // A trip counts as set once every leg has its TT, and late when any leg runs late.
  const isSet = (t: CompleteTrip) => t.legs.every((l) => l.saved);
  const isLate = (t: CompleteTrip) => t.legs.some(runsLate);
  const allTrips = useMemo(() => completeTrips(all), [all]);
  const trips = useMemo(() => allTrips.filter((t) =>
    (!customer || t.legs[0].customerId === customer)
    && (filter === 'all' || (filter === 'set' ? isSet(t) : filter === 'unset' ? !isSet(t) : isLate(t)))
    && t.legs.some((r) => quotationRouteMatches(r, search) || r.customerName.toLowerCase().includes(search.trim().toLowerCase()))), [allTrips, customer, filter, search]);
  const customers = useMemo(() => (q.data ?? []).map((c) => ({ id: c.customerId, name: c.name, n: allTrips.filter((t) => t.legs[0].customerId === c.customerId).length })), [q.data, allTrips]);
  const kpi = { routes: allTrips.length, set: allTrips.filter(isSet).length, late: allTrips.filter(isLate).length };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['transit'] });
  const run = async (r: OverviewRoute, work: () => Promise<void>, ok: string, fail: string) => {
    if (busy) return;
    setBusy(r.uid);
    try {
      await work();
      setToast({ text: ok });
      await refresh();
    } catch {
      setToast({ text: fail, error: true });
    } finally {
      setBusy(null);
    }
  };
  const save = (r: OverviewRoute, min: number) => {
    setEditing(null);
    return run(r, () => operatorService.setPlannedTransit(r.customerId, r.key, min), `${niceName(r.from)} → ${niceName(r.to)}: new trips plan ${hm(min)}`, 'Couldn’t save the time');
  };
  const reset = (r: OverviewRoute) =>
    run(r, () => operatorService.clearPlannedTransit(r.customerId, r.key), 'Given TT reset — new trips plan what Create trip works out', 'Couldn’t reset the time');
  const pick = (r: OverviewRoute) => {
    tap();
    setPickedId(pickedId === r.uid ? null : r.uid);
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Transit times" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        <TourPart name="transit-kpis" style={s.kpis}>
          <Kpi value={q.data ? String(kpi.routes) : '—'} label="Routes" />
          <Kpi value={q.data ? String(kpi.set) : '—'} label="TT set" tone="#1F4FD1" />
          <Kpi value={q.data ? String(kpi.late) : '—'} label="Running late" tone={kpi.late ? TONE.red.fg : undefined} />
        </TourPart>

        <Text style={s.hint}>Each card is the complete trip. Tap the way out or the way back to set its TT.</Text>

        <TourPart name="search" style={s.search}>
          <Search size={16} color={MUTED} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search a place, customer or #quote"
            placeholderTextColor="#A0A0AA"
            style={s.searchInput}
            autoCorrect={false}
            returnKeyType="search"
          />
          {search ? <TouchableOpacity onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="Clear search"><X size={16} color={MUTED} /></TouchableOpacity> : null}
        </TourPart>

        {customers.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            <Pill label={`All customers · ${allTrips.length}`} on={!customer} onPress={() => setCustomer(null)} />
            {customers.map((c) => <Pill key={c.id} label={`${niceName(c.name)} · ${c.n}`} on={customer === c.id} onPress={() => setCustomer(customer === c.id ? null : c.id)} />)}
          </ScrollView>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {FILTERS.map(([k, label]) => <Pill key={k} label={label} on={filter === k} onPress={() => setFilter(k)} soft />)}
        </ScrollView>

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={120} radius={16} /><SkeletonBlock height={120} radius={16} /></View>
        ) : q.isError ? (
          <View style={{ alignItems: 'center' }}>
            <EmptyState title="Couldn’t load the routes" subtitle="Check the connection and try again." />
            <TouchableOpacity style={s.retry} onPress={() => { tap(); q.refetch(); }}><Text style={s.retryText}>Try again</Text></TouchableOpacity>
          </View>
        ) : !all.length ? (
          <EmptyState title="No routes yet" subtitle="A customer's quotation with a pickup and drop-off adds its route here." Icon={RouteIcon} />
        ) : !trips.length ? (
          <EmptyState title="No route matches" subtitle="Change the search or the filters." />
        ) : (
          trips.map((t) => (
            <TripCard key={t.uid} trip={t} pickedId={pickedId} onPick={pick}>
              {(r) => {
                const actual5 = r.actualAvgMin != null ? Math.round(r.actualAvgMin / 5) * 5 : null;
                const offerActual = actual5 != null && r.trips >= 3 && actual5 !== r.givenMin && r.source !== 'duty';
                return (
                  <View style={[s.actions, busy === r.uid && { opacity: 0.5 }]} pointerEvents={busy ? 'none' : 'auto'}>
                    {canSet ? (
                      <>
                        <TouchableOpacity style={[s.btn, s.btnMain]} onPress={() => { tap(); setEditing(r); }} accessibilityRole="button">
                          <SquarePen size={14} color={Colors.white} strokeWidth={2.4} />
                          <Text style={[s.btnText, { color: Colors.white }]}>{r.saved ? 'Change TT' : 'Set TT'}</Text>
                        </TouchableOpacity>
                        {offerActual ? (
                          <TouchableOpacity style={s.btn} onPress={() => { tap(); save(r, actual5!); }} accessibilityRole="button">
                            <Text style={s.btnText}>Use actual {hm(actual5)}</Text>
                          </TouchableOpacity>
                        ) : null}
                        {r.saved ? (
                          <TouchableOpacity style={s.btn} onPress={() => { tap(); reset(r); }} accessibilityRole="button">
                            <RotateCcw size={14} color={INK} strokeWidth={2.4} />
                            <Text style={s.btnText}>Reset</Text>
                          </TouchableOpacity>
                        ) : null}
                      </>
                    ) : null}
                    <TouchableOpacity
                      style={s.btn}
                      onPress={() => { tap(); router.push({ pathname: '/transit-times', params: { customerId: r.customerId, customerName: r.customerName } }); }}
                      accessibilityRole="button"
                    >
                      <Text style={s.btnText}>Trips & detail</Text>
                      <ChevronRight size={14} color={INK} />
                    </TouchableOpacity>
                  </View>
                );
              }}
            </TripCard>
          ))
        )}
        {trips.length ? (
          <View style={s.legend}>
            {([['green', '≤ 15 min over'], ['amber', '≤ 1 h over'], ['red', 'later']] as const).map(([t, l]) => (
              <View key={t} style={s.legendItem}><View style={[s.legendDot, { backgroundColor: TONE[t].fg }]} /><Text style={s.legendText}>{l}</Text></View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <TransitSheet
        visible={editing != null}
        title={editing ? `${niceName(editing.from)} → ${niceName(editing.to)}` : 'Transit time'}
        value={editing ? editing.givenMin : null}
        arrivalText={(m) => (editing?.actualAvgMin != null ? `Actual avg ${hm(editing.actualAvgMin)} · new trips plan ${hm(m)}` : `New trips plan ${hm(m)}`)}
        onDone={(m) => editing && save(editing, m)}
        onClose={() => setEditing(null)}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

/** One complete trip: the route with its whole TT on top, then a row for each leg; the tapped leg opens its actions. */
function TripCard({ trip, pickedId, onPick, children }: { trip: CompleteTrip; pickedId: string | null; onPick: (r: OverviewRoute) => void; children: (r: OverviewRoute) => React.ReactNode }) {
  const out = trip.legs[0];
  const kms = trip.legs.map((l) => routeKm(l.points));
  const km = kms.every((k) => k != null) ? kms.reduce<number>((a, k) => a + k!, 0) : null;
  const via = trip.legs.reduce((a, l) => a + l.via, 0);
  const setLegs = trip.legs.filter((l) => l.saved).length;
  const quotes = [...new Set(trip.legs.flatMap((l) => l.quotes))];
  return (
    <Card style={s.card}>
      <View style={s.top}>
        <RouteSketch points={out.points} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={s.route} numberOfLines={2}>{`${niceName(out.from)} ${trip.round ? '⇄' : '→'} ${niceName(out.to)}`}</Text>
          <Text style={s.customer} numberOfLines={1}>{niceName(out.customerName)}</Text>
          <View style={s.tags}>
            <Tag text={out.source === 'duty' ? 'Duty line' : trip.round ? 'Round trip' : out.leg === 'return' ? 'Way back only' : 'One way'} />
            {via ? <Tag text={`${via} stop${via === 1 ? '' : 's'} between`} /> : null}
            {km ? <Tag text={`~${km} km`} /> : null}
          </View>
        </View>
        <View style={s.given}>
          <Text style={s.givenLabel}>{trip.round ? 'Total TT' : 'Given TT'}</Text>
          <Text style={[s.givenValue, trip.givenMin == null && { color: MUTED, fontSize: 15 }]}>{trip.givenMin != null ? hm(trip.givenMin) : setLegs ? `${setLegs} of ${trip.legs.length} set` : 'No TT set'}</Text>
          {trip.actualMin != null ? <Text style={s.givenSub}>{`took ${hm(trip.actualMin)}`}</Text> : null}
        </View>
      </View>

      <View style={s.legs}>
        <View style={s.legRow}>
          <Text style={[s.statLabel, s.legCol]}>Leg</Text>
          <Text style={[s.statLabel, s.num]}>Given TT</Text>
          <Text style={[s.statLabel, s.num]}>Actual avg</Text>
          <Text style={[s.statLabel, s.num]}>Against TT</Text>
        </View>
        {trip.legs.map((r) => {
          const tone = r.saved ? routeTone(r) : null;
          const on = r.uid === pickedId;
          return (
            <View key={r.uid} style={[s.leg, on && s.legOn]}>
              <TouchableOpacity activeOpacity={0.7} onPress={() => onPick(r)} style={s.legRow} accessibilityRole="button" accessibilityState={{ expanded: on }}
                accessibilityLabel={`${r.leg === 'return' ? 'Way back' : 'Way out'}, ${r.from} to ${r.to}, ${r.customerName}`}>
                <View style={s.legCol}>
                  <Text style={s.legName} numberOfLines={1}>{r.leg === 'return' ? 'Way back' : 'Way out'}</Text>
                  <Text style={s.legTrips} numberOfLines={1}>{`${r.trips} trip${r.trips === 1 ? '' : 's'} · 90 d`}</Text>
                </View>
                <Text style={[s.legValue, s.num, r.saved ? { color: '#1F4FD1' } : s.legUnset]} numberOfLines={1}>{r.saved ? hm(r.givenMin) : 'Not set'}</Text>
                <Text style={[s.legValue, s.num]} numberOfLines={1}>{hm(r.actualAvgMin)}</Text>
                <Text style={[s.legValue, s.num, tone && { color: tone.fg }]} numberOfLines={1}>{r.trips && r.saved ? overText(r.actualAvgMin, r.givenMin) || '—' : '—'}</Text>
              </TouchableOpacity>
              {on ? children(r) : null}
            </View>
          );
        })}
      </View>
      <Text style={s.quotes} numberOfLines={1}>{`Quotations ${quotes.join(' · ')}`}</Text>
    </Card>
  );
}

function Kpi({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <View style={s.kpi}>
      <Text style={[s.kpiValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={s.kpiLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Pill({ label, on, onPress, soft }: { label: string; on: boolean; onPress: () => void; soft?: boolean }) {
  return (
    <TouchableOpacity onPress={() => { tap(); onPress(); }} style={[s.chip, on && (soft ? s.chipSoftOn : s.chipOn)]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && (soft ? s.chipSoftTextOn : s.chipTextOn)]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

function Tag({ text }: { text: string }) {
  return <View style={s.tag}><Text style={s.tagText}>{text}</Text></View>;
}

const s = StyleSheet.create({
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 14, paddingVertical: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, fontWeight: '600', color: MUTED },
  page: { flex: 1, backgroundColor: PAGE },
  body: { paddingHorizontal: 16, paddingBottom: 40, gap: 12 },
  kpis: { flexDirection: 'row', gap: 10 },
  kpi: { flex: 1, backgroundColor: Colors.white, borderRadius: 16, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: '#ECECEF' },
  kpiValue: { fontSize: 22, fontWeight: '800', color: INK },
  kpiLabel: { fontSize: 12, fontWeight: '600', color: MUTED, marginTop: 2 },
  hint: { fontSize: 12, color: MUTED, marginTop: -2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.white, borderRadius: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: '#E4E4E8' },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: INK },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#E4E4E8', maxWidth: 220 },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipSoftOn: { backgroundColor: '#EEF1FB', borderColor: '#C9D4F5' },
  chipText: { fontSize: 13, fontWeight: '700', color: INK },
  chipTextOn: { color: Colors.white },
  chipSoftTextOn: { color: '#1F4FD1', fontWeight: '800' },
  retry: { backgroundColor: INK, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: Colors.white, fontWeight: '800' },
  card: { padding: 12, gap: 10 },
  top: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  route: { fontSize: 15, fontWeight: '800', color: INK },
  customer: { fontSize: 12.5, fontWeight: '700', color: MUTED },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: '#F1F1F3' },
  tagText: { fontSize: 10.5, fontWeight: '700', color: MUTED },
  given: { alignItems: 'flex-end', minWidth: 74 },
  givenLabel: { fontSize: 10.5, fontWeight: '800', color: MUTED, textTransform: 'uppercase', letterSpacing: 0.4 },
  givenValue: { fontSize: 20, fontWeight: '800', color: '#1F4FD1' },
  givenSub: { fontSize: 10.5, fontWeight: '600', color: MUTED },
  legs: { gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F0F0F2' },
  leg: { borderRadius: 12, backgroundColor: '#F7F7F9', borderWidth: 1.5, borderColor: '#F7F7F9', paddingVertical: 9, gap: 10 },
  legOn: { borderColor: '#1F4FD1', backgroundColor: '#F5F8FF' },
  legRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  legCol: { flex: 1.25, minWidth: 0 },
  num: { flex: 1, textAlign: 'right' },
  legName: { fontSize: 14, fontWeight: '700', color: INK },
  legTrips: { fontSize: 11.5, color: MUTED, marginTop: 1 },
  legValue: { fontSize: 14.5, fontWeight: '800', color: INK },
  legUnset: { color: MUTED, fontSize: 13, fontWeight: '700' },
  statLabel: { fontSize: 10, fontWeight: '700', color: MUTED, textTransform: 'uppercase', letterSpacing: 0.2 },
  quotes: { fontSize: 11.5, fontWeight: '600', color: MUTED },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#F1F1F3' },
  btnMain: { backgroundColor: INK },
  btnText: { fontSize: 13, fontWeight: '800', color: INK },
  note: { fontSize: 12, color: MUTED },
});
