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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Circle } from 'react-native-svg';
import { AlertTriangle, CalendarCheck, CheckCircle2, Circle as CircleIcon, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, Copy, MessageCircle, Moon, MoreHorizontal, MoveHorizontal, Phone, Send, Truck, Zap } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { ErrorState } from '@mercon/mobile-shared/ui';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { shiftDay } from '@mercon/shared-types';
import { operatorService } from '../../../lib/operator';
import { TourPart } from '@/features/help/tourParts';
import { AppTopBar } from '@/components/AppTopBar';
import { useTripSheetAction } from '../../reports/useTripSheetAction';
import { useNow } from '../list/useTripList';
import { RepeatTripsSheet } from '../list/RepeatTripsSheet';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { CompanyAvatar, initialsOf, niceName } from '../create/components/ui';
import { EmptyState } from '@/ui';
import { shareMultipleCombinedToWhatsApp } from '../../dashboard/components/ActiveTripsSection';
import {
  buildSetView, closesLabel, dayTitle, defaultSetDay, monthsForDay, pickCustomer, type SetMode, type SetRow, type SetStatusKind,
  setGroupOf, type SetGroup,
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
/** Loading time and photo ring: the same three colours as the numbers on top. The pill says the rest (late, arrived…). */
const GROUP: Record<SetGroup, string> = { done: '#1F9D55', running: '#2F5FD0', scheduled: '#6B6B76' };
const ARRIVED = { color: '#0E7C86' };

/** The ring shows only what the numbers beside it say: Done and Running (purple "Leg 2" had no label — TestFlight 21 Dec "whats the purple thing"). */
function Ring({ done, running, total, size = 64 }: { done: number; running: number; total: number; size?: number }) {
  const parts = [{ n: done, color: KIND.done.color }, { n: running, color: KIND.road.color }].filter((p) => p.n > 0);
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#EEF0F3" strokeWidth={7} fill="none" />
        {total > 0 ? parts.map((p) => {
          const len = (p.n / total) * c;
          const el = <Circle key={p.color} cx={size / 2} cy={size / 2} r={r} stroke={p.color} strokeWidth={7} fill="none" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        }) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={s.ringNum}>{done}/{total}</Text>
      </View>
    </View>
  );
}

/** "MUHAMMED ABRAR" → "Muhammed Abrar"; mixed case is left alone. */
const titleCase = (t: string | null | undefined) => {
  const v = (t ?? '').trim();
  return v && v === v.toUpperCase() ? v.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()) : v;
};
/** "RUH-2>>>RUH-2(LOCAL)" → "RUH-2 → RUH-2 (LOCAL)". */
const cleanRoute = (t: string) => t.replace(/\s*>{2,}\s*/g, ' → ').replace(/(\S)\(/g, '$1 (');

/**
 * One trip of the set (owner, 22 Nov: "the border colour and stuff is cheap — upgrade it"): no
 * coloured side border; the loading time leads, the driver's face is ringed in the trip's status
 * colour, chips for truck / status / to confirm, then a stop bar with call and WhatsApp.
 */
function Card({ row, onOpen, onCheck, onAddTime, onActions, showCustomer, picked }: { row: SetRow; onOpen: () => void; onCheck: () => void; onAddTime: () => void; onActions: () => void; showCustomer?: boolean; picked?: boolean | null }) {
  const started = row.kind !== 'scheduled';
  const phone = row.driverPhone;
  // Arrived but not closed is its own colour: blue is only for a truck on the road (TestFlight 22 Dec, TRP-0630).
  const k = row.arrived && row.kind !== 'delayed' ? ARRIVED : KIND[row.kind];
  const group = GROUP[setGroupOf(row.trip)];
  const name = titleCase(row.driverName) || 'No driver yet';
  return (
    <TouchableOpacity style={[s.card, picked && s.cardPicked]} onPress={() => { tap(); onOpen(); }} onLongPress={onActions} activeOpacity={0.85} accessibilityRole={picked == null ? 'button' : 'checkbox'}
      accessibilityState={picked == null ? undefined : { checked: picked }}
      accessibilityLabel={`${row.setNo != null ? `Number ${row.setNo}, ` : ''}${row.time}, ${name}, ${row.headline}, ${row.chip.label}`}>
      <View style={s.cardTop}>
        {/* Picking several to move at once (a roster of 10–16 trucks, voice note 19 Dec). */}
        {picked != null ? (picked ? <CheckCircle2 size={22} color="#7651D6" /> : <CircleIcon size={22} color="#B9BBC4" />) : null}
        {/* Face first, then who and where; the loading time on the right (owner, 22 Nov: time left of the photo read badly). */}
        <View style={[s.faceRing, { borderColor: group }]}>
          <DriverAvatar initials={initialsOf(row.driverName)} avatarUrl={row.avatarUrl} size={40} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.name} numberOfLines={1}>{row.setNo != null ? `${row.setNo}. ` : ''}{name}</Text>
          <Text style={s.route} numberOfLines={2}>{showCustomer && row.customerName ? `${niceName(row.customerName)} · ` : ''}{cleanRoute(row.headline)}</Text>
        </View>
        <View style={s.timeCol}>
          <Text style={[s.time, { color: group }]}>{row.time}</Text>
          {row.afterMidnight ? <Text style={s.nextDay}>+1 day</Text> : row.dayBefore ? <Text style={s.nextDay}>day before</Text> : null}
          {row.startedAt ? <Text style={s.started} numberOfLines={1}>{`Started ${row.startedAt}`}</Text> : null}
        </View>
      </View>
      {/* "…" has its own place on the right, so it never drops to a line of its own. */}
      <View style={s.metaLine}>
      <View style={[s.metaRow, { flex: 1, marginTop: 0 }]}>
        {row.plate ? <View style={s.plate}><Truck size={12} color={MUTED} /><Text style={s.plateText} numberOfLines={1}>{row.plate}</Text></View> : null}
        {/* The 3PL partner running it, or the one its truck is rented from (TestFlight 30 Dec: "Show its 3dp"). */}
        {row.partner ? <View style={[s.statePill, { backgroundColor: '#F0EBFC' }]}><Text style={[s.stateText, { color: '#5B34B0' }]} numberOfLines={1}>{row.partner}</Text></View> : null}
        <View style={[s.statePill, { backgroundColor: `${k.color}18` }]}>
          <View style={[s.stateDot, { backgroundColor: k.color }]} />
          <Text style={[s.stateText, { color: k.color }]} numberOfLines={1}>{row.statusLine}</Text>
        </View>
        {/* Late against the transit time (TestFlight 19 Dec): a leg running late, or done over the TT. */}
        {row.late ? (
          <View style={[s.statePill, { backgroundColor: '#FDE8E7' }]}>
            <AlertTriangle size={12} color="#B42318" />
            <Text style={[s.stateText, { color: '#B42318' }]} numberOfLines={1}>{row.late}</Text>
          </View>
        ) : null}
        {/* Screenshots waiting for their time (TestFlight 14 Nov: "show if any time stamp should be confirmed"). */}
        {/* Put here by hand (Monthly sets voice note, 19 Dec): not where its loading time puts it. */}
        {row.moved ? (
          <View style={[s.statePill, { backgroundColor: '#EEE8FB' }]}>
            <MoveHorizontal size={12} color="#7651D6" />
            <Text style={[s.stateText, { color: '#7651D6' }]} numberOfLines={1}>Moved to this set</Text>
          </View>
        ) : null}
        {row.trip.to_check ? (
          <TouchableOpacity style={[s.statePill, { backgroundColor: '#FDF0D5' }]} onPress={() => { tap(); onCheck(); }} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${row.trip.to_check} to confirm, check them`}>
            <Clock3 size={12} color="#9A5B05" />
            <Text style={[s.stateText, { color: '#9A5B05' }]} numberOfLines={1}>{row.trip.to_check} to confirm</Text>
          </TouchableOpacity>
        ) : null}
        {/* Passed, but nobody timed it (voice note 22 Dec, TRP-0548 "6/7"): tap to fill it in. */}
        {row.missingTime ? (
          <TouchableOpacity style={[s.statePill, { backgroundColor: '#FDF0D5' }]} onPress={() => { tap(); onAddTime(); }} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${row.missingTime}, add it`}>
            <Clock3 size={12} color="#9A5B05" />
            <Text style={[s.stateText, { color: '#9A5B05' }]} numberOfLines={1}>{row.missingTime}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
        {picked != null ? null : <TouchableOpacity style={s.moreBtn} onPress={() => { tap(); onActions(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="More: move to another day's set, call, open">
          <MoreHorizontal size={18} color={MUTED} />
        </TouchableOpacity>}
      </View>
      {/* Where it is now: loaded, last stop done, next stop and its due time by the TT (owner 21 Dec). */}
      {row.progress ? <Text style={s.progress} numberOfLines={2}>{row.progress}</Text> : null}
      {started && (row.stopsTotal > 0 || phone) ? (
        <View style={s.cardBottom}>
          {row.stopsTotal > 0 ? (
            <View style={s.stopsWrap}>
              <View style={s.stopBar}>
                {row.stopMarks.map((m, i) => (
                  <View key={i} style={[s.stopSeg, { backgroundColor: m === 'done' ? KIND.done.color : m === 'missing' ? '#F0A020' : m === 'next' ? `${k.color}66` : '#E6E7EB' }]} />
                ))}
              </View>
              <Text style={s.dotsText}>{row.stopsDone}/{row.stopsTotal} stops</Text>
            </View>
          ) : <View style={{ flex: 1 }} />}
          {phone ? (
            <View style={s.quick}>
              <TouchableOpacity style={s.qbtn} onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})} accessibilityLabel={`Call ${name}`} hitSlop={6}><Phone size={15} color="#146C3C" /></TouchableOpacity>
              <TouchableOpacity style={s.qbtn} onPress={() => Linking.openURL(`https://wa.me/${phone.replace(/[^0-9]/g, '')}`).catch(() => {})} accessibilityLabel={`WhatsApp ${name}`} hitSlop={6}><MessageCircle size={15} color="#0F6B37" /></TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

export default function MonthlySetsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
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
  const pickedCustomer = companies.find((c) => c.customer.id === (mode === 'extra' ? extraCustomer : customerId))?.customer ?? null;
  const customerName = pickedCustomer?.name ?? (mode === 'extra' ? 'All customers' : 'Pick a customer');
  const extra = mode === 'extra';
  const viewCustomer = extra ? extraCustomer : customerId;
  const view = useMemo(() => (extra || customerId ? buildSetView(companies, viewCustomer, day, tz, now, mode) : null), [companies, customerId, viewCustomer, day, tz, now, mode, extra]);

  const sheetAction = useTripSheetAction(day);
  const go = (delta: number) => { tap(); setDayTouched(true); setDay((d) => shiftDay(d, delta)); };
  const choose = (id: string | null) => {
    if (mode === 'extra') setExtraCustomer(id);
    else if (id) { setRemembered(id); safeSecureStore.setItemAsync(KEY, id).catch(() => {}); }
    setPickerOpen(false);
  };

  // Repeat a set's trips on other days (TestFlight 27 Dec). null = closed.
  const [repeat, setRepeat] = useState<{ from: string; days: string[]; only?: string[] } | null>(null);
  const setToday = extra ? dayInZone(new Date(now), tz) : defaultSetDay(now, tz);
  const openRepeat = (from: string, to?: string, only?: string[]) => { tap(); setRepeat({ from, days: [to ?? (from < setToday ? setToday : shiftDay(from, 1))], only }); };
  // The day repeated can be in a month this screen hasn't loaded.
  const repeatMonths = useMemo(() => monthsForDay(repeat?.from ?? day), [repeat?.from, day]);
  const rq = useQuery({ queryKey: ['trips', 'monthly-sets', repeatMonths.join(',')], queryFn: () => operatorService.monthlyBoards(repeatMonths), enabled: !!repeat });
  const repeatItems = useMemo(() => (repeat && (extra || customerId)
    ? buildSetView(rq.data ?? [], viewCustomer, repeat.from, tz, now, mode).rows.filter((r) => r.trip.status !== 'Cancelled' && r.trip.planned_start).map((r) => ({
      id: r.trip.id, ref: r.trip.ref_id, time: `${r.time}${r.afterMidnight ? ' (+1 day)' : ''}`, loadAt: r.trip.planned_start,
      route: `${extra && !extraCustomer && r.customerName ? `${niceName(r.customerName)} · ` : ''}${cleanRoute(r.headline)}`,
      driverId: r.trip.driver?.id ?? null, driverName: r.driverName, plate: r.plate, hired: r.hired,
    }))
    : []), [repeat, rq.data, viewCustomer, customerId, extra, extraCustomer, tz, now, mode]);

  // Put a trip in another day's set, or back to automatic (voice note 19 Dec: a trip created
  // for after midnight landed in the next day's set — "make it yesterday's set").
  const [moving, setMoving] = useState(false);
  // Several at once: null = not picking.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const togglePick = (id: string) => setPicked((p) => { const n = new Set(p ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const moveMany = async (ids: string[], toDay: string) => {
    if (moving || !ids.length) return;
    setMoving(true);
    let failed = 0;
    for (const id of ids) {
      try { await operatorService.setTripSetDay(id, toDay); } catch { failed += 1; }
    }
    await queryClient.invalidateQueries({ queryKey: ['trips', 'monthly-sets'] });
    queryClient.invalidateQueries({ queryKey: ['trips'] }).catch(() => {});
    setMoving(false);
    setPicked(null);
    const done = ids.length - failed;
    Alert.alert(failed ? `Moved ${done} of ${ids.length}` : `Moved ${done} trip${done === 1 ? '' : 's'}`,
      `${failed ? `${failed} could not be moved — check the connection and try again. ` : ''}They are now in ${dayTitle(toDay)}’s set.`, [
        { text: 'Stay here', style: 'cancel' },
        { text: `Open ${dayTitle(toDay)}`, onPress: () => { setDayTouched(true); setDay(toDay); } },
      ]);
  };
  const moveSet = async (row: SetRow, toDay: string | null) => {
    setActionsFor(null);
    if (moving) return;
    setMoving(true);
    try {
      await operatorService.setTripSetDay(row.trip.id, toDay);
      await queryClient.invalidateQueries({ queryKey: ['trips', 'monthly-sets'] });
      queryClient.invalidateQueries({ queryKey: ['trips'] }).catch(() => {});
      const target = toDay ?? row.autoDay;
      Alert.alert('Moved', `${row.trip.ref_id ?? 'The trip'} is now in ${dayTitle(target)}’s set.`, [
        { text: 'Stay here', style: 'cancel' },
        { text: `Open ${dayTitle(target)}`, onPress: () => { setDayTouched(true); setDay(target); } },
      ]);
    } catch {
      Alert.alert('Not moved', 'Could not change the trip’s set. Check the connection and try again.');
    } finally {
      setMoving(false);
    }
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
      <AppTopBar title={extra ? 'Extra trips' : 'Monthly sets'} onBack={() => router.back()} actions={sheetAction} />

      {/* Plain, readable controls (owner, 11 Nov: no gradient band). */}
      <View style={s.controls}>
        {/* Monthly | Extra (Lazin, 9 Nov: "Extra is one category, Monthly another"). */}
        <TourPart name="set-mode" style={s.seg} accessibilityRole="radiogroup">
          {([['monthly', 'Monthly', CalendarDays], ['extra', 'Extra', Zap]] as const).map(([m, label, Icon]) => (
            <TouchableOpacity key={m} style={[s.segBtn, mode === m && s.segOn]} onPress={() => switchMode(m)} accessibilityRole="radio" accessibilityState={{ selected: mode === m }}>
              <Icon size={15} color={mode === m ? '#fff' : MUTED} />
              <Text style={[s.segText, mode === m && { color: '#fff' }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </TourPart>
        {/* Customer and day in one bar (22 Nov redesign). */}
        <TourPart name="set-bar" style={s.bar}>
          <TouchableOpacity style={s.picker} onPress={() => { tap(); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel={`Customer: ${customerName}. Change`}>
            {pickedCustomer ? <CompanyAvatar name={pickedCustomer.name} url={(pickedCustomer as { logo_url?: string | null }).logo_url ?? null} size={30} /> : null}
            <Text style={s.pickerText} numberOfLines={1}>{niceName(customerName) || customerName}</Text>
            <ChevronDown size={15} color={MUTED} />
          </TouchableOpacity>
          <View style={s.barLine} />
          <View style={s.dayNav}>
            <TouchableOpacity style={s.dayBtn} onPress={() => go(-1)} hitSlop={6} accessibilityLabel="Previous day"><ChevronLeft size={18} color={INK} /></TouchableOpacity>
            <Text style={s.dayText} numberOfLines={1}>{dayTitle(day)}</Text>
            <TouchableOpacity style={s.dayBtn} onPress={() => go(1)} hitSlop={6} accessibilityLabel="Next day"><ChevronRight size={18} color={INK} /></TouchableOpacity>
          </View>
        </TourPart>
      </View>

      {q.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={Colors.primary} /> : q.isError ? (
        <ErrorState message="Couldn't load the monthly trips." onRetry={() => q.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 110 }} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
          {view && view.counts.total > 0 ? (
            <View style={s.summary}>
              <View style={s.summaryBox}>
                <Ring done={view.counts.done} running={view.counts.running} total={view.counts.total} />
                <View style={s.stats}>
                  {([['Done', view.counts.done, KIND.done.color], ['Running', view.counts.running, KIND.road.color], ['To start', view.counts.scheduled, KIND.scheduled.color]] as const).map(([label, n, c]) => (
                    <View key={label} style={s.stat}>
                      <Text style={[s.statNum, !n && { color: '#B4B4BE' }]}>{n}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <View style={[s.stateDot, { backgroundColor: n ? c : '#C9CAD2' }]} />
                        <Text style={s.statLabel}>{label}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
              <Text style={s.closes} numberOfLines={1}>
                {[
                  extra ? `${view.counts.total} extra trip${view.counts.total === 1 ? '' : 's'}` : `${view.counts.total} trucks`,
                  span ? `${span.first.time} → ${span.last.time}${span.last.nextDay ? ' +1' : ''}` : null,
                  extra ? 'by calendar day' : `closes ${closesLabel(day)}`,
                ].filter(Boolean).join('  ·  ')}
              </Text>
              <TouchableOpacity style={s.repeatBtn} onPress={() => openRepeat(day)} activeOpacity={0.8} accessibilityRole="button">
                <Copy size={16} color="#5B39BF" strokeWidth={2.4} />
                <Text style={s.repeatText}>Repeat on other days</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {view?.banner ? (
            <TouchableOpacity style={s.banner} onPress={() => go(-1)} accessibilityRole="button">
              <AlertTriangle size={16} color="#B26A00" />
              <Text style={s.bannerText}>{`${dayTitle(view.banner.day)}’s set still`} has {view.banner.unfinished.length} unfinished trip{view.banner.unfinished.length === 1 ? '' : 's'}</Text>
              <ChevronRight size={16} color="#B26A00" />
            </TouchableOpacity>
          ) : null}
          {view && view.rows.length === 0 ? (
            // Create from here (TestFlight 14 Nov, an empty JDL set: "Create option needed").
            <EmptyState icon={extra ? Zap : CalendarCheck} tone={extra ? 'amber' : 'violet'} title={extra ? 'No extra trips this day' : 'No trips in this set'}
              action={extra ? 'Create an extra trip' : 'Create monthly trips'}
              onAction={() => router.push({ pathname: '/create-trip', params: { ...(customerId ? { customerId } : {}), billingType: extra ? 'Extra' : 'Monthly' } })} />
          ) : null}
          {view && view.rows.length === 0 && (extra || customerId) ? (
            <TouchableOpacity style={[s.repeatBtn, { marginTop: 14 }]} onPress={() => openRepeat(shiftDay(day, -1), day)} activeOpacity={0.8} accessibilityRole="button">
              <Copy size={16} color="#5B39BF" strokeWidth={2.4} />
              <Text style={s.repeatText}>{`Repeat trips from ${dayTitle(shiftDay(day, -1))}`}</Text>
            </TouchableOpacity>
          ) : null}
          {!extra && !customerId && !q.isLoading ? <EmptyState icon={CalendarCheck} tone="violet" title="No monthly trips yet" text="Trips priced per month show up here, one set per day." /> : null}
          {view?.rows.map((r) => (
            <React.Fragment key={r.trip.id}>
              {r.dividerBefore ? (
                <View style={s.divider}><Moon size={13} color={MUTED} /><Text style={s.dividerText}>{`After midnight · still ${dayTitle(day)}’s set`}</Text></View>
              ) : null}
              <Card row={r} showCustomer={extra && !extraCustomer} picked={picked ? picked.has(r.trip.id) : null}
                onOpen={() => (picked ? togglePick(r.trip.id) : router.push({ pathname: '/trip-details', params: { id: r.trip.id } }))}
                onCheck={() => router.push({ pathname: '/trip-details', params: { id: r.trip.id, tab: 'stops', times: '1' } })} onAddTime={() => router.push({ pathname: '/trip-details', params: { id: r.trip.id, tab: 'stops', times: 'missing' } })} onActions={() => setActionsFor(r)} />
            </React.Fragment>
          ))}
        </ScrollView>
      )}

      {/* Only when there is something to send — no big disabled button on an empty set. */}
      {picked ? (
        <View style={s.footer}>
          <Text style={s.pickCount}>{picked.size ? `${picked.size} picked — move to:` : 'Tap the trips to move'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={[s.moveBtn, (!picked.size || moving) && { opacity: 0.45 }]} disabled={!picked.size || moving}
              onPress={() => moveMany([...picked], shiftDay(day, -1))} accessibilityRole="button">
              {moving ? <ActivityIndicator color="#fff" /> : <Text style={s.moveText}>{dayTitle(shiftDay(day, -1))}’s set</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={[s.moveBtn, (!picked.size || moving) && { opacity: 0.45 }]} disabled={!picked.size || moving}
              onPress={() => moveMany([...picked], shiftDay(day, 1))} accessibilityRole="button">
              <Text style={s.moveText}>{dayTitle(shiftDay(day, 1))}’s set</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.cancelBtn} onPress={() => setPicked(null)} accessibilityRole="button"><Text style={s.cancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      ) : view?.tripIds.length ? <View style={s.footer}>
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
          {actionsFor ? (
            <TouchableOpacity style={s.pickRow} onPress={() => { const id = actionsFor.trip.id; setActionsFor(null); setTimeout(() => openRepeat(day, undefined, [id]), 300); }} accessibilityRole="button">
              <Text style={s.pickText}>Repeat this trip on other days…</Text>
            </TouchableOpacity>
          ) : null}
          {!extra && actionsFor ? (
            <>
              <Text style={s.sheetLabel}>MONTHLY SET</Text>
              <TouchableOpacity style={s.pickRow} onPress={() => moveSet(actionsFor, shiftDay(day, -1))} accessibilityRole="button">
                <Text style={s.pickText}>Move to {dayTitle(shiftDay(day, -1))}’s set (day before)</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.pickRow} onPress={() => moveSet(actionsFor, shiftDay(day, 1))} accessibilityRole="button">
                <Text style={s.pickText}>Move to {dayTitle(shiftDay(day, 1))}’s set (day after)</Text>
              </TouchableOpacity>
              {actionsFor.moved ? (
                <TouchableOpacity style={s.pickRow} onPress={() => moveSet(actionsFor, null)} accessibilityRole="button">
                  <Text style={s.pickText}>Back to automatic · {dayTitle(actionsFor.autoDay)}’s set</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={s.pickRow} onPress={() => { const id = actionsFor.trip.id; setActionsFor(null); setPicked(new Set([id])); }} accessibilityRole="button">
                <Text style={s.pickText}>Pick several to move…</Text>
              </TouchableOpacity>
              <Text style={s.sheetHint}>Only the set changes: times, stops and price stay the same.</Text>
            </>
          ) : null}
          <TouchableOpacity style={s.pickRow} onPress={() => { const id = actionsFor?.trip.id; setActionsFor(null); if (id) router.push({ pathname: '/trip-details', params: { id } }); }}><Text style={s.pickText}>Open trip</Text></TouchableOpacity>
        </View>
      </AppModal>
      <RepeatTripsSheet
        visible={!!repeat}
        items={repeatItems}
        loading={rq.isLoading}
        sourceDay={repeat?.from ?? day}
        sourceLabel={extra ? dayTitle(repeat?.from ?? day) : `${dayTitle(repeat?.from ?? day)}’s set`}
        onSourceDay={(d) => setRepeat((r) => (r ? { ...r, from: d, only: undefined } : r))}
        bySet
        todayKey={setToday}
        startDays={repeat?.days}
        startPicked={repeat?.only}
        dayText={dayTitle}
        onClose={() => setRepeat(null)}
        onCreated={() => { queryClient.invalidateQueries({ queryKey: ['trips'] }).catch(() => {}); }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F5F8' },
  controls: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 10, gap: 10 },
  seg: { flexDirection: 'row', backgroundColor: '#E9EAEE', borderRadius: 12, padding: 3, gap: 3 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 10 },
  segOn: { backgroundColor: INK },
  segText: { color: MUTED, fontWeight: '800', fontSize: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, paddingLeft: 10, paddingRight: 6, height: 54 },
  picker: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 },
  pickerText: { color: INK, fontWeight: '800', fontSize: 15.5, flexShrink: 1 },
  barLine: { width: 1, height: 28, backgroundColor: '#ECECEF', marginHorizontal: 6 },
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  dayBtn: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  dayText: { color: INK, fontSize: 14.5, fontWeight: '800', minWidth: 78, textAlign: 'center' },
  summary: { backgroundColor: '#fff', borderRadius: 20, padding: 14, gap: 10, marginBottom: 12 },
  summaryBox: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stats: { flex: 1, flexDirection: 'row', gap: 6 },
  stat: { flex: 1, alignItems: 'center', borderRadius: 12, paddingVertical: 8, gap: 2, backgroundColor: '#F5F5F7' },
  statNum: { color: INK, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: MUTED, fontSize: 11.5, fontWeight: '700' },
  repeatBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 12, backgroundColor: '#F3EEFD' },
  repeatText: { color: '#5B39BF', fontWeight: '800', fontSize: 14 },
  closes: { color: MUTED, fontSize: 12, fontWeight: '600' },
  ringNum: { color: INK, fontWeight: '800', fontSize: 14 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF6E5', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 12 },
  bannerText: { flex: 1, color: '#8A4B00', fontWeight: '700', fontSize: 13 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8 },
  dividerText: { color: MUTED, fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#ECECEF' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timeCol: { alignItems: 'flex-end', alignSelf: 'flex-start', paddingTop: 2 },
  time: { color: INK, fontWeight: '800', fontSize: 18, fontVariant: ['tabular-nums'] },
  nextDay: { color: '#7651D6', fontSize: 10.5, fontWeight: '800', marginTop: 1 },
  started: { color: MUTED, fontSize: 10.5, fontWeight: '600', marginTop: 1 },
  faceRing: { width: 48, height: 48, borderRadius: 24, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  name: { color: INK, fontWeight: '800', fontSize: 15 },
  route: { color: MUTED, fontSize: 12.5, fontWeight: '600', marginTop: 2, lineHeight: 17 },
  progress: { color: INK, fontSize: 12.5, fontWeight: '700', marginTop: 8, lineHeight: 17 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  plate: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F1F1F4', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  plateText: { color: INK, fontSize: 12, fontWeight: '800', letterSpacing: 0.3, fontVariant: ['tabular-nums'] },
  statePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  stateDot: { width: 7, height: 7, borderRadius: 4 },
  stateText: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F1F3' },
  stopsWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  stopBar: { flex: 1, maxWidth: 140, flexDirection: 'row', gap: 3 },
  stopSeg: { flex: 1, height: 6, borderRadius: 3 },
  dotsText: { color: MUTED, fontSize: 12, fontWeight: '700' },
  quick: { flexDirection: 'row', gap: 8 },
  qbtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#E8F5EE', alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 14, paddingBottom: 22, backgroundColor: '#F4F5F8' },
  sendBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F9D55', borderRadius: 16, paddingVertical: 14 },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  pickRow: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EEF0F4' },
  pickText: { color: INK, fontWeight: '700', fontSize: 15 },
  cardPicked: { borderColor: '#7651D6', borderWidth: 2 },
  pickCount: { color: INK, fontWeight: '800', fontSize: 13.5, marginBottom: 8 },
  moveBtn: { flex: 1, height: 46, borderRadius: 12, backgroundColor: '#7651D6', alignItems: 'center', justifyContent: 'center' },
  moveText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  cancelBtn: { height: 46, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#ECEDF1', alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: INK, fontWeight: '800', fontSize: 14 },
  metaLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 },
  moreBtn: { width: 30, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F2F5' },
  sheetLabel: { color: MUTED, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginTop: 14 },
  sheetHint: { color: MUTED, fontSize: 12, marginTop: 8, marginBottom: 4 },
});
