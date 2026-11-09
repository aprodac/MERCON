/**
 * Route: /monthly-sets — one customer's monthly roster for one day as ONE set,
 * including trucks that load after midnight (00:00–05:59 is still the previous
 * day's set). Header with day arrows, a progress ring and driver avatars; one
 * card per trip (by loading time); "Send set on WhatsApp" in the sticky footer.
 * Data: GET /trips/monthly. Grouping/status logic: @mercon/shared-types.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, Linking, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, MessageCircle, Moon, Phone, Send } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { ErrorState } from '@mercon/mobile-shared/ui';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { shiftDay } from '@mercon/shared-types';
import { operatorService } from '../../../lib/operator';
import { useNow } from '../list/useTripList';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { initialsOf } from '../create/components/ui';
import { shareMultipleCombinedToWhatsApp } from '../../dashboard/components/ActiveTripsSection';
import {
  buildSetView, closesLabel, dayTitle, defaultSetDay, monthsForDay, pickCustomer, type SetRow, type SetStatusKind,
} from './monthlySetsModel';

const INK = '#3E3C3D';
const MUTED = '#5F5F6E';
const KEY = 'operator_monthly_sets_customer_v1';
const tap = () => Haptics.selectionAsync().catch(() => {});

const KIND: Record<SetStatusKind, { color: string; label: string }> = {
  done: { color: '#1F9D55', label: 'Done' },
  leg2: { color: '#7651D6', label: 'Leg 2' },
  road: { color: '#2F5FD0', label: 'On road' },
  loading: { color: '#F08A24', label: 'Loading' },
  delayed: { color: '#D92D20', label: 'Delayed' },
  scheduled: { color: '#9898A4', label: 'Scheduled' },
};
const RING_ORDER: SetStatusKind[] = ['done', 'leg2', 'road', 'loading', 'delayed'];

function Ring({ kinds, total, size = 64 }: { kinds: Record<SetStatusKind, number>; total: number; size?: number }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.22)" strokeWidth={7} fill="none" />
        {total > 0 ? RING_ORDER.filter((k) => kinds[k] > 0).map((k) => {
          const len = (kinds[k] / total) * c;
          const el = <Circle key={k} cx={size / 2} cy={size / 2} r={r} stroke={KIND[k].color} strokeWidth={7} fill="none" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        }) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={s.ringNum}>{kinds.done}/{total}</Text>
      </View>
    </View>
  );
}

function Card({ row, onOpen, onActions }: { row: SetRow; onOpen: () => void; onActions: () => void }) {
  const started = row.kind !== 'scheduled';
  const dots = Array.from({ length: row.stopsTotal }, (_, i) => (i < row.stopsDone ? 'done' : i === row.stopsDone && started && row.kind !== 'done' ? 'current' : 'todo'));
  const phone = row.driverPhone;
  return (
    <TouchableOpacity style={s.card} onPress={() => { tap(); onOpen(); }} onLongPress={onActions} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${row.driverName ?? 'No driver'}, ${row.chip.label}`}>
      <View style={s.cardTop}>
        <View>
          <DriverAvatar initials={initialsOf(row.driverName)} avatarUrl={row.avatarUrl} size={42} />
          <View style={[s.statusDot, { backgroundColor: KIND[row.kind].color }]} />
        </View>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={s.name} numberOfLines={1}>{row.driverName ?? 'No driver yet'}</Text>
          <View style={s.routeLine}>
            <Text style={s.route} numberOfLines={1}>{row.headline}</Text>
            {row.plate ? <Text style={s.plate}>{row.plate}</Text> : null}
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.time}>{row.time}</Text>
          <Text style={[s.statusLine, { color: KIND[row.kind].color }]} numberOfLines={1}>{row.statusLine}</Text>
        </View>
      </View>
      {started && (dots.length > 0 || phone) ? (
        <View style={s.cardBottom}>
          <View style={s.dots}>
            {dots.map((d, i) => <View key={i} style={[s.sdot, d === 'done' && { backgroundColor: KIND.done.color }, d === 'current' && s.sdotNow]} />)}
          </View>
          {phone ? (
            <View style={s.quick}>
              <TouchableOpacity style={s.qbtn} onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})} accessibilityLabel={`Call ${row.driverName ?? 'driver'}`} hitSlop={6}><Phone size={15} color="#146C3C" /></TouchableOpacity>
              <TouchableOpacity style={s.qbtn} onPress={() => Linking.openURL(`https://wa.me/${phone.replace(/[^0-9]/g, '')}`).catch(() => {})} accessibilityLabel={`WhatsApp ${row.driverName ?? 'driver'}`} hitSlop={6}><MessageCircle size={15} color="#0F6B37" /></TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

export default function MonthlySetsScreen() {
  const router = useRouter();
  const now = useNow();
  const [tz, setTz] = useState('Asia/Riyadh');
  const [day, setDay] = useState<string>(() => defaultSetDay(Date.now(), 'Asia/Riyadh'));
  const [dayTouched, setDayTouched] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [actionsFor, setActionsFor] = useState<SetRow | null>(null);

  useEffect(() => {
    operatorService.deploymentTimezone().then((z) => { setTz(z); if (!dayTouched) setDay(defaultSetDay(Date.now(), z)); }).catch(() => {});
    safeSecureStore.getItemAsync(KEY).then((v) => { if (v) setRemembered(v); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const months = useMemo(() => monthsForDay(day), [day]);
  const q = useQuery({ queryKey: ['trips', 'monthly-sets', months.join(',')], queryFn: () => operatorService.monthlyBoards(months) });
  const companies = useMemo(() => q.data ?? [], [q.data]);
  const customerId = useMemo(() => pickCustomer(companies, remembered), [companies, remembered]);
  const customerName = companies.find((c) => c.customer.id === customerId)?.customer.name ?? 'Customer';
  const view = useMemo(() => (customerId ? buildSetView(companies, customerId, day, tz, now) : null), [companies, customerId, day, tz, now]);

  const go = (delta: number) => { tap(); setDayTouched(true); setDay((d) => shiftDay(d, delta)); };
  const choose = (id: string) => { setRemembered(id); safeSecureStore.setItemAsync(KEY, id).catch(() => {}); setPickerOpen(false); };

  const send = async () => {
    if (!view || !view.tripIds.length || sending) return;
    setSending(true);
    try { await shareMultipleCombinedToWhatsApp(view.tripIds.map((id) => ({ id }) as any)); }
    catch { Alert.alert('Unable to Share', 'Could not open WhatsApp.'); }
    finally { setSending(false); }
  };

  const customers = companies.filter((c) => c.days.some((d) => d.trips.length));
  const span = view?.span;
  const drivers = (view?.rows ?? []).filter((r) => r.driverName);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.band}>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
          <Defs><LinearGradient id="g" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#2A2829" /><Stop offset="1" stopColor={Colors.primary} /></LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#g)" />
        </Svg>
        <View style={s.bandTop}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back"><ArrowLeft size={22} color="#fff" /></TouchableOpacity>
          <Text style={s.bandTitle}>Monthly sets</Text>
          <TouchableOpacity style={s.picker} onPress={() => { tap(); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel="Choose customer">
            <Text style={s.pickerText} numberOfLines={1}>{customerName}</Text><ChevronDown size={14} color="#fff" />
          </TouchableOpacity>
        </View>
        <View style={s.dayRow}>
          <TouchableOpacity onPress={() => go(-1)} hitSlop={10} accessibilityLabel="Previous day"><ChevronLeft size={24} color="#fff" /></TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={s.dayText}>{dayTitle(day)} · {view?.counts.total ?? 0} trucks</Text>
            {span ? <Text style={s.spanText}>Loading {span.first.time} → {span.last.time}{span.last.nextDay ? ' (+1 day)' : ''}</Text> : null}
          </View>
          <TouchableOpacity onPress={() => go(1)} hitSlop={10} accessibilityLabel="Next day"><ChevronRight size={24} color="#fff" /></TouchableOpacity>
        </View>
        {view ? (
          <View style={s.bandBottom}>
            <Ring kinds={view.kinds} total={view.counts.total} />
            <View style={{ flex: 1, marginLeft: 14 }}>
              <Text style={s.summary}>{view.counts.done} done · {view.counts.running} running · {view.counts.scheduled} scheduled</Text>
              <Text style={s.closes}>Set closes {closesLabel(day)}</Text>
            </View>
            <View style={s.avatars}>
              {drivers.slice(0, 3).map((r, i) => (
                <View key={r.trip.id} style={[s.avWrap, i > 0 && { marginLeft: -10 }]}><DriverAvatar initials={initialsOf(r.driverName)} avatarUrl={r.avatarUrl} size={28} /></View>
              ))}
              {drivers.length > 3 ? <Text style={s.more}>+{drivers.length - 3}</Text> : null}
            </View>
          </View>
        ) : null}
      </View>

      {q.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={Colors.primary} /> : q.isError ? (
        <ErrorState message="Couldn't load the monthly trips." onRetry={() => q.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 110 }} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
          {view?.banner ? (
            <TouchableOpacity style={s.banner} onPress={() => go(-1)} accessibilityRole="button">
              <Text style={s.bannerText}>{`${dayTitle(view.banner.day)}’s set still`} has {view.banner.unfinished.length} unfinished trip{view.banner.unfinished.length === 1 ? '' : 's'} — tap to open</Text>
            </TouchableOpacity>
          ) : null}
          {view && view.rows.length === 0 ? <Text style={s.empty}>No monthly trips in this set.</Text> : null}
          {view?.rows.map((r) => (
            <React.Fragment key={r.trip.id}>
              {r.dividerBefore ? (
                <View style={s.divider}><Moon size={13} color={MUTED} /><Text style={s.dividerText}>{`After midnight · still ${dayTitle(day)}’s set`}</Text></View>
              ) : null}
              <Card row={r} onOpen={() => router.push({ pathname: '/trip-details', params: { id: r.trip.id } })} onActions={() => setActionsFor(r)} />
            </React.Fragment>
          ))}
        </ScrollView>
      )}

      <View style={s.footer}>
        <TouchableOpacity style={[s.sendBtn, (!view?.tripIds.length || sending) && { opacity: 0.5 }]} onPress={send} disabled={!view?.tripIds.length || sending} accessibilityRole="button" accessibilityLabel="Send set on WhatsApp">
          {sending ? <ActivityIndicator color="#fff" /> : <Send size={18} color="#fff" />}
          <Text style={s.sendText}>Send set on WhatsApp</Text>
        </TouchableOpacity>
      </View>

      <AppModal visible={pickerOpen} onClose={() => setPickerOpen(false)} type="bottom-sheet" title="Customer">
        <View>
          {customers.map((c) => (
            <TouchableOpacity key={c.customer.id} style={s.pickRow} onPress={() => choose(c.customer.id)}>
              <Text style={[s.pickText, c.customer.id === customerId && { color: Colors.primary }]}>{c.customer.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </AppModal>
      <AppModal visible={!!actionsFor} onClose={() => setActionsFor(null)} type="bottom-sheet" title={actionsFor?.trip.ref_id ?? 'Trip'}>
        <View>
          {actionsFor?.driverPhone ? (
            <>
              <TouchableOpacity style={s.pickRow} onPress={() => { Linking.openURL(`tel:${actionsFor.driverPhone}`).catch(() => {}); setActionsFor(null); }}><Text style={s.pickText}>Call {actionsFor.driverName ?? 'driver'}</Text></TouchableOpacity>
              <TouchableOpacity style={s.pickRow} onPress={() => { Linking.openURL(`https://wa.me/${(actionsFor.driverPhone ?? '').replace(/[^0-9]/g, '')}`).catch(() => {}); setActionsFor(null); }}><Text style={s.pickText}>WhatsApp driver</Text></TouchableOpacity>
            </>
          ) : null}
          <TouchableOpacity style={s.pickRow} onPress={() => { const id = actionsFor?.trip.id; setActionsFor(null); if (id) router.push({ pathname: '/trip-details', params: { id } }); }}><Text style={s.pickText}>Open trip</Text></TouchableOpacity>
        </View>
      </AppModal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F5F8' },
  band: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, overflow: 'hidden' },
  bandTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bandTitle: { flex: 1, color: '#fff', fontSize: 19, fontWeight: '800' },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, maxWidth: 160 },
  pickerText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  dayText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  spanText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  bandBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  ringNum: { color: '#fff', fontWeight: '800', fontSize: 14 },
  summary: { color: '#fff', fontWeight: '700', fontSize: 13 },
  closes: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 3 },
  avatars: { flexDirection: 'row', alignItems: 'center' },
  avWrap: { borderWidth: 2, borderColor: '#fff', borderRadius: 16 },
  more: { color: '#fff', fontWeight: '800', fontSize: 12, marginLeft: 6 },
  banner: { backgroundColor: '#FFF4E5', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#F6D9A8' },
  bannerText: { color: '#8A4B00', fontWeight: '700', fontSize: 13 },
  empty: { textAlign: 'center', color: MUTED, marginTop: 30 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8 },
  dividerText: { color: MUTED, fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 10, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  statusDot: { position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#fff' },
  name: { color: INK, fontWeight: '800', fontSize: 15 },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  route: { color: MUTED, fontSize: 12.5, flexShrink: 1 },
  plate: { color: INK, fontSize: 11, fontWeight: '700', borderWidth: 1, borderColor: '#C9CAD2', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  time: { color: INK, fontWeight: '800', fontSize: 16 },
  statusLine: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#EEF0F4' },
  dots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  sdot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#D8D8DC' },
  sdotNow: { backgroundColor: '#fff', borderWidth: 2, borderColor: '#2F5FD0' },
  quick: { flexDirection: 'row', gap: 8 },
  qbtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#E8F5EE', alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 14, paddingBottom: 22, backgroundColor: '#F4F5F8', borderTopWidth: 1, borderTopColor: '#E4E6EC' },
  sendBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F9D55', borderRadius: 14, paddingVertical: 14 },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  pickRow: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EEF0F4' },
  pickText: { color: INK, fontWeight: '700', fontSize: 15 },
});
