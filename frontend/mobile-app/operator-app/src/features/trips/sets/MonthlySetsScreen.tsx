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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle } from 'react-native-svg';
import { CalendarCheck, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, MessageCircle, Moon, Phone, Send, Zap } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { ErrorState } from '@mercon/mobile-shared/ui';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { shiftDay } from '@mercon/shared-types';
import { operatorService } from '../../../lib/operator';
import { AppTopBar } from '@/components/AppTopBar';
import { useNow } from '../list/useTripList';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { CompanyAvatar, initialsOf, niceName } from '../create/components/ui';
import { EmptyState } from '@/ui';
import { shareMultipleCombinedToWhatsApp } from '../../dashboard/components/ActiveTripsSection';
import {
  buildSetView, closesLabel, dayTitle, defaultSetDay, monthsForDay, pickCustomer, type SetMode, type SetRow, type SetStatusKind,
} from './monthlySetsModel';
import { dayInZone } from '@mercon/shared-types';

const INK = '#3E3C3D';
const MUTED = '#5F5F6E';
const KEY = 'operator_monthly_sets_customer_v1';
const MODE_KEY = 'operator_sets_mode_v1';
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
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#EEF0F3" strokeWidth={7} fill="none" />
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

function Card({ row, onOpen, onCheck, onActions, showCustomer }: { row: SetRow; onOpen: () => void; onCheck: () => void; onActions: () => void; showCustomer?: boolean }) {
  const started = row.kind !== 'scheduled';
  const dots = Array.from({ length: row.stopsTotal }, (_, i) => (i < row.stopsDone ? 'done' : i === row.stopsDone && started && row.kind !== 'done' ? 'current' : 'todo'));
  const phone = row.driverPhone;
  const k = KIND[row.kind];
  return (
    <TouchableOpacity style={[s.card, { borderLeftColor: k.color }]} onPress={() => { tap(); onOpen(); }} onLongPress={onActions} activeOpacity={0.8} accessibilityRole="button"
      accessibilityLabel={`${row.time}, ${row.driverName ?? 'No driver'}, ${row.headline}, ${row.chip.label}`}>
      {/* Line 1: who and when. Line 2: the route, whole. Line 3: truck and state. (Owner, 11 Nov: the old card was cramped.) */}
      <View style={s.cardTop}>
        <View>
          <DriverAvatar initials={initialsOf(row.driverName)} avatarUrl={row.avatarUrl} size={40} />
          <View style={[s.statusDot, { backgroundColor: k.color }]} />
        </View>
        <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
          <Text style={s.name} numberOfLines={1}>{row.driverName ?? 'No driver yet'}</Text>
          {showCustomer && row.customerName ? <Text style={s.customer} numberOfLines={1}>{row.customerName}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.time}>{row.time}</Text>
          {row.afterMidnight ? <Text style={s.nextDay}>+1 day</Text> : null}
        </View>
      </View>
      <Text style={s.route} numberOfLines={2}>{row.headline}</Text>
      <View style={s.metaRow}>
        {row.plate ? <Text style={s.plate} numberOfLines={1}>{row.plate}</Text> : null}
        <View style={[s.statePill, { backgroundColor: `${k.color}1A` }]}>
          <View style={[s.stateDot, { backgroundColor: k.color }]} />
          <Text style={[s.stateText, { color: k.color }]} numberOfLines={1}>{row.statusLine}</Text>
        </View>
        {/* Screenshots waiting for their time (TestFlight 14 Nov: "show if any time stamp should be confirmed"). */}
        {row.trip.to_check ? (
          <TouchableOpacity style={[s.statePill, { backgroundColor: '#FDF0D5' }]} onPress={() => { tap(); onCheck(); }} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${row.trip.to_check} to confirm, check them`}>
            <Clock3 size={12} color="#9A5B05" />
            <Text style={[s.stateText, { color: '#9A5B05' }]} numberOfLines={1}>{row.trip.to_check} to confirm</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {started && (dots.length > 0 || phone) ? (
        <View style={s.cardBottom}>
          <View style={s.dots}>
            {dots.map((d, i) => <View key={i} style={[s.sdot, d === 'done' && { backgroundColor: KIND.done.color }, d === 'current' && s.sdotNow]} />)}
            {dots.length ? <Text style={s.dotsText}>{row.stopsDone}/{row.stopsTotal} stops</Text> : null}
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
  // Opened from Home's Monthly | Extra card: the mode, customer and day come along.
  const params = useLocalSearchParams<{ mode?: string; customer?: string; day?: string }>();
  const linkedDay = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : null;
  const [day, setDay] = useState<string>(() => linkedDay ?? defaultSetDay(Date.now(), 'Asia/Riyadh'));
  const [dayTouched, setDayTouched] = useState(!!linkedDay);
  const [remembered, setRemembered] = useState<string | null>(params.customer ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [actionsFor, setActionsFor] = useState<SetRow | null>(null);
  const [mode, setMode] = useState<SetMode>(params.mode === 'extra' ? 'extra' : 'monthly');
  const [extraCustomer, setExtraCustomer] = useState<string | null>(null);
  useEffect(() => {
    if (!params.mode) safeSecureStore.getItemAsync(MODE_KEY).then((v) => { if (v === 'extra' || v === 'monthly') setMode(v); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const switchMode = (m: SetMode) => {
    tap();
    setMode(m);
    safeSecureStore.setItemAsync(MODE_KEY, m).catch(() => {});
    // Extra trips go by calendar day: before 06:00 "today" is today, not yesterday's set.
    if (!dayTouched) setDay(m === 'extra' ? dayInZone(new Date(now), tz) : defaultSetDay(now, tz));
  };

  useEffect(() => {
    operatorService.deploymentTimezone().then((z) => { setTz(z); if (!dayTouched) setDay(defaultSetDay(Date.now(), z)); }).catch(() => {});
    if (!params.customer) safeSecureStore.getItemAsync(KEY).then((v) => { if (v) setRemembered(v); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const months = useMemo(() => monthsForDay(day), [day]);
  const q = useQuery({ queryKey: ['trips', 'monthly-sets', months.join(',')], queryFn: () => operatorService.monthlyBoards(months) });
  const companies = useMemo(() => q.data ?? [], [q.data]);
  const customerId = useMemo(() => pickCustomer(companies, remembered), [companies, remembered]);
  const picked = companies.find((c) => c.customer.id === (mode === 'extra' ? extraCustomer : customerId))?.customer ?? null;
  const customerName = picked?.name ?? (mode === 'extra' ? 'All customers' : 'Pick a customer');
  const extra = mode === 'extra';
  const viewCustomer = extra ? extraCustomer : customerId;
  const view = useMemo(() => (extra || customerId ? buildSetView(companies, viewCustomer, day, tz, now, mode) : null), [companies, customerId, viewCustomer, day, tz, now, mode, extra]);

  const go = (delta: number) => { tap(); setDayTouched(true); setDay((d) => shiftDay(d, delta)); };
  const choose = (id: string | null) => {
    if (mode === 'extra') setExtraCustomer(id);
    else if (id) { setRemembered(id); safeSecureStore.setItemAsync(KEY, id).catch(() => {}); }
    setPickerOpen(false);
  };

  const send = async () => {
    if (!view || !view.tripIds.length || sending) return;
    setSending(true);
    try { await shareMultipleCombinedToWhatsApp(view.tripIds.map((id) => ({ id }) as any)); }
    catch { Alert.alert('Unable to Share', 'Could not open WhatsApp.'); }
    finally { setSending(false); }
  };

  const customers = companies.filter((c) => c.days.some((d) => d.trips.length));
  const span = view?.span;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <AppTopBar title={extra ? 'Extra trips' : 'Monthly sets'} onBack={() => router.back()} />

      {/* Plain, readable controls (owner, 11 Nov: no gradient band). */}
      <View style={s.controls}>
        {/* Monthly | Extra (Lazin, 9 Nov: "Extra is one category, Monthly another"). */}
        <View style={s.seg} accessibilityRole="radiogroup">
          {([['monthly', 'Monthly', CalendarDays], ['extra', 'Extra', Zap]] as const).map(([m, label, Icon]) => (
            <TouchableOpacity key={m} style={[s.segBtn, mode === m && s.segOn]} onPress={() => switchMode(m)} accessibilityRole="radio" accessibilityState={{ selected: mode === m }}>
              <Icon size={15} color={mode === m ? '#fff' : MUTED} />
              <Text style={[s.segText, mode === m && { color: '#fff' }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={s.pickRowTop}>
          <TouchableOpacity style={s.picker} onPress={() => { tap(); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel={`Customer: ${customerName}. Change`}>
            {/* The customer's logo and name, not "Customer / Customer" (UI/UX plan rule 6). */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {picked ? <CompanyAvatar name={picked.name} url={(picked as { logo_url?: string | null }).logo_url ?? null} size={26} /> : null}
              <Text style={[s.pickerText, { flexShrink: 1 }]} numberOfLines={1}>{niceName(customerName) || customerName}</Text>
              <ChevronDown size={15} color={INK} />
            </View>
          </TouchableOpacity>
          <View style={s.dayNav}>
            <TouchableOpacity style={s.dayBtn} onPress={() => go(-1)} hitSlop={6} accessibilityLabel="Previous day"><ChevronLeft size={18} color={INK} /></TouchableOpacity>
            <View style={{ alignItems: 'center', minWidth: 92 }}>
              <Text style={s.dayText}>{dayTitle(day)}</Text>
              <Text style={s.spanText} numberOfLines={1}>{span ? `${span.first.time} → ${span.last.time}${span.last.nextDay ? ' +1' : ''}` : 'No loadings'}</Text>
            </View>
            <TouchableOpacity style={s.dayBtn} onPress={() => go(1)} hitSlop={6} accessibilityLabel="Next day"><ChevronRight size={18} color={INK} /></TouchableOpacity>
          </View>
        </View>
        {view && view.counts.total > 0 ? (
          <View style={s.summaryBox}>
            <Ring kinds={view.kinds} total={view.counts.total} />
            <View style={s.stats}>
              {([['Done', view.counts.done, KIND.done.color], ['Running', view.counts.running, KIND.road.color], ['To start', view.counts.scheduled, KIND.scheduled.color]] as const).map(([label, n, c]) => (
                <View key={label} style={s.stat}>
                  <Text style={[s.statNum, { color: n ? c : '#B4B4BE' }]}>{n}</Text>
                  <Text style={s.statLabel}>{label}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {view && view.counts.total > 0 ? (
          <Text style={s.closes}>{view.counts.total} {extra ? `extra trip${view.counts.total === 1 ? '' : 's'} · by calendar day` : `trucks in this set · closes ${closesLabel(day)}`}</Text>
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
          {view && view.rows.length === 0 ? (
            // Create from here (TestFlight 14 Nov, an empty JDL set: "Create option needed").
            <EmptyState icon={extra ? Zap : CalendarCheck} tone={extra ? 'amber' : 'violet'} title={extra ? 'No extra trips this day' : 'No trips in this set'}
              action={extra ? 'Create an extra trip' : 'Create monthly trips'}
              onAction={() => router.push({ pathname: '/create-trip', params: { ...(customerId ? { customerId } : {}), billingType: extra ? 'Extra' : 'Monthly' } })} />
          ) : null}
          {!extra && !customerId && !q.isLoading ? <EmptyState icon={CalendarCheck} tone="violet" title="No monthly trips yet" text="Trips priced per month show up here, one set per day." /> : null}
          {view?.rows.map((r) => (
            <React.Fragment key={r.trip.id}>
              {r.dividerBefore ? (
                <View style={s.divider}><Moon size={13} color={MUTED} /><Text style={s.dividerText}>{`After midnight · still ${dayTitle(day)}’s set`}</Text></View>
              ) : null}
              <Card row={r} showCustomer={extra && !extraCustomer} onOpen={() => router.push({ pathname: '/trip-details', params: { id: r.trip.id } })}
                onCheck={() => router.push({ pathname: '/trip-details', params: { id: r.trip.id, tab: 'stops', times: '1' } })} onActions={() => setActionsFor(r)} />
            </React.Fragment>
          ))}
        </ScrollView>
      )}

      {/* Only when there is something to send — no big disabled button on an empty set. */}
      {view?.tripIds.length ? <View style={s.footer}>
        <TouchableOpacity style={[s.sendBtn, (!view?.tripIds.length || sending) && { opacity: 0.5 }]} onPress={send} disabled={!view?.tripIds.length || sending} accessibilityRole="button" accessibilityLabel="Send set on WhatsApp">
          {sending ? <ActivityIndicator color="#fff" /> : <Send size={18} color="#fff" />}
          <Text style={s.sendText}>{extra ? 'Send these trips on WhatsApp' : 'Send set on WhatsApp'}</Text>
        </TouchableOpacity>
      </View> : null}

      <AppModal visible={pickerOpen} onClose={() => setPickerOpen(false)} type="bottom-sheet" title="Customer">
        <View>
          {extra ? (
            <TouchableOpacity style={s.pickRow} onPress={() => choose(null)}>
              <Text style={[s.pickText, !extraCustomer && { color: Colors.primary }]}>All customers</Text>
            </TouchableOpacity>
          ) : null}
          {customers.map((c) => (
            <TouchableOpacity key={c.customer.id} style={s.pickRow} onPress={() => choose(c.customer.id)}>
              <Text style={[s.pickText, c.customer.id === viewCustomer && { color: Colors.primary }]}>{c.customer.name}</Text>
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
  createBtn: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, backgroundColor: INK, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12 },
  createText: { color: '#fff', fontWeight: '800', fontSize: 14.5 },
  safe: { flex: 1, backgroundColor: '#F4F5F8' },
  controls: { backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: '#ECECEF', gap: 12 },
  seg: { flexDirection: 'row', backgroundColor: '#F1F1F4', borderRadius: 12, padding: 3, gap: 3 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10 },
  segOn: { backgroundColor: INK },
  segText: { color: MUTED, fontWeight: '800', fontSize: 14 },
  pickRowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  picker: { flex: 1, minWidth: 0, borderWidth: 1.5, borderColor: '#E4E4E7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7 },
  pickerLabel: { color: MUTED, fontSize: 11, fontWeight: '700' },
  pickerText: { color: INK, fontWeight: '800', fontSize: 15, flexShrink: 1 },
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dayBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1.5, borderColor: '#E4E4E7', alignItems: 'center', justifyContent: 'center' },
  dayText: { color: INK, fontSize: 14.5, fontWeight: '800' },
  spanText: { color: MUTED, fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  summaryBox: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stats: { flex: 1, flexDirection: 'row' },
  stat: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: MUTED, fontSize: 12, fontWeight: '700', marginTop: 1 },
  closes: { color: MUTED, fontSize: 12, fontWeight: '600', marginTop: -4 },
  ringNum: { color: INK, fontWeight: '800', fontSize: 14 },
  banner: { backgroundColor: '#FFF4E5', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#F6D9A8' },
  bannerText: { color: '#8A4B00', fontWeight: '700', fontSize: 13 },
  empty: { textAlign: 'center', color: MUTED, marginTop: 30 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8 },
  dividerText: { color: MUTED, fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 10, borderLeftWidth: 4, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  customer: { color: MUTED, fontSize: 12, fontWeight: '700', marginTop: 1 },
  nextDay: { color: '#7651D6', fontSize: 11, fontWeight: '800', marginTop: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  statePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  stateDot: { width: 7, height: 7, borderRadius: 4 },
  stateText: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
  dotsText: { color: MUTED, fontSize: 12, fontWeight: '700', marginLeft: 4 },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  statusDot: { position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#fff' },
  name: { color: INK, fontWeight: '800', fontSize: 15 },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  route: { color: INK, fontSize: 13, fontWeight: '600', marginTop: 8, lineHeight: 18 },
  plate: { color: INK, fontSize: 12, fontWeight: '800', borderWidth: 1.5, borderColor: '#C9CAD2', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, letterSpacing: 0.3 },
  time: { color: INK, fontWeight: '800', fontSize: 18, fontVariant: ['tabular-nums'] },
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
