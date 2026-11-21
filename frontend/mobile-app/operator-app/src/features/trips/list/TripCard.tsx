/**
 * One trip as a card read at a glance (UI/UX plan rule 6, owner 21 Nov: "less descriptions, visual
 * cues for everything"), top to bottom:
 *   faces (driver photo + customer logo) · customer · status pill / driver · plate · call
 *   tags: [TRP-0126] [📅 Today 11:43] [Monthly | Extra] [↺ Round trip | 12 h duty] [Leg 2] [10 TON]
 *   📍 route on one line (+N stops)
 *   one alert line at most: late · reason, needs attention, clash, started early
 * Long-press for quick actions.
 */
import { dutyHours } from '@mercon/shared-types';
import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { Phone, Truck, AlertCircle, Clock3, RotateCcw, CalendarDays, CalendarCheck, CircleCheck, MapPin, Weight, Zap } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';

import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { OperatorTrip } from '../../../lib/operator';
import { niceName, shortName } from '../create/components/ui';
import { Faces } from '../../notifications/components/RowCard';
import { StatusPill, Tag, tone as uiTone, type Tone } from '@/ui';
import { legLabel } from '../tripLegs';
import {
  billingOf, sizeOf, isLateToStart, delayReasonOf, driverNameOf, driverPhoneOf, lateLineOf, phaseOf, plateOf, routeOf, statusText,
  type TimeFmt,
} from './tripListModel';

const INK = '#3E3C3D';
const MUTED = '#71717A';
const RED = '#B42318';

interface Props {
  trip: OperatorTrip;
  f: TimeFmt;
  now: number;
  /** Show the day as well as the time (search results, the Now list). */
  showDay?: boolean;
  /** This trip double-books its driver or truck ("Overlaps TRP-0026 · same driver"). */
  clash?: string | null;
  /**
   * Why it needs attention ("No truck", "Not started · 20m late"), shown on the card so
   * "1 need attention" points at something (TestFlight 1 Nov: "What need attention?").
   */
  attention?: string[];
  onPress: (t: OperatorTrip) => void;
  onLongPress: (t: OperatorTrip) => void;
}

function TripCardBase({ trip: t, f, now, showDay, clash, attention, onPress, onLongPress }: Props) {
  const phase = phaseOf(t.status);
  const route = routeOf(t);
  const duty = dutyHours(t.rate_category ?? null);
  const driver = driverNameOf(t);
  const phone = driverPhoneOf(t);
  const plate = plateOf(t);
  const done = phase === 'done';
  const muted = phase === 'cancelled';
  const open = phase === 'draft' || phase === 'planned' || phase === 'running' || phase === 'delayed';
  const reason = phase === 'delayed' ? delayReasonOf(t) : null;
  const late = lateLineOf(t, now, f.time);

  const when = done && t.actual_end ? t.actual_end : t.planned_start ?? t.createdAt ?? null;
  // With the day shown, today and tomorrow say so ("Today · 20:00") instead of dropping the date.
  const dayWord = (iso: string) => {
    const k = f.dayKey(iso);
    if (k === f.dayKey(now)) return 'Today';
    if (k === f.dayKey(now + 86_400_000)) return 'Tomorrow';
    if (k === f.dayKey(now - 86_400_000)) return 'Yesterday';
    return f.day(iso);
  };
  // Non-breaking spaces keep "Thu 15 Oct · 20:00" on one line when the row wraps.
  const nb = (x: string) => x.replace(/ /g, '\u00A0');
  const at = (iso: string) => nb(showDay ? `${dayWord(iso)} · ${f.time(iso)}` : f.time(iso));
  // Finished trips: started → delivered. The start gets its day when the trip ran overnight.
  const start = done && t.actual_end ? t.actual_start : null;
  const startLabel = start ? (f.dayKey(start) !== f.dayKey(t.actual_end!) ? `${f.day(start)} · ${f.time(start)}` : f.time(start)) : '';
  const timeLabel = start ? `${startLabel} → ${at(t.actual_end!)}` : when ? at(when) : '';

  // One alert line at most, worst first (UI/UX plan rule 5): late · reason, attention, clash, early.
  const startedEarly = t.actual_start && t.planned_start ? Date.parse(t.planned_start) - Date.parse(t.actual_start) : 0;
  const early = (phase === 'running' || phase === 'delayed') && startedEarly >= 60 * 60_000
    ? (() => { const h = Math.round(startedEarly / 3_600_000); return `Started ${h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`} early`; })()
    : null;
  // Over 2 days past its start and never started: left open, not late — say that, quietly
  // (it read "Starting late · Started 19:43 · 34 d 0 h late").
  const neverStarted = isLateToStart(t) && !!t.planned_start && now - Date.parse(t.planned_start) > 2 * 86_400_000;
  const alert = neverStarted ? null : late || reason ? { tone: 'red' as const, icon: Clock3, text: [late, reason].filter(Boolean).join(' · ') }
    : attention?.length ? { tone: 'red' as const, icon: AlertCircle, text: attention.join(' · ') }
      : clash ? { tone: 'red' as const, icon: AlertCircle, text: clash }
        : early ? { tone: 'amber' as const, icon: Clock3, text: early }
          : null;
  const billing = billingOf(t);
  const size = sizeOf(t);
  const via = route.via > 0 && !duty ? route.via : 0;
  const back = route.back ? (niceName(route.back) === niceName(route.from) ? 'Round trip' : `Back to ${niceName(route.back)}`) : null;

  const canCall = !!phone && open;
  return (
    // The card is one button and the call button sits beside it (not inside: a button in a button
    // can fire the wrong one — UI/UX plan audit), laid over the card's top-right corner.
    <View style={[s.card, alert?.tone === 'red' && s.cardUrgent, muted && { opacity: 0.65 }]}>
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => onPress(t)}
      onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); onLongPress(t); }}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={[niceName(t.customer?.name), t.ref_id, statusText(t), alert?.text].filter(Boolean).join(', ')}
      style={s.body}
    >
      {/* Faces: the driver's photo with the customer's logo on its corner (UI/UX plan rule 6). */}
      <View style={s.top}>
        <Faces
          driver={driver ? { name: driver, avatar_url: t.is_third_party ? null : t.driver?.avatar_url ?? null } : null}
          customer={t.customer ? { name: t.customer.name, logo_url: t.customer.logo_url ?? null } : null}
          size={42}
          icon={Truck}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={s.titleRow}>
            <Text style={s.customer} numberOfLines={1}>{niceName(t.customer?.name) || 'No customer'}</Text>
            <StatusPill label={neverStarted ? 'Never started' : statusText(t)} tone={neverStarted ? 'gray' : TONE_OF[phase]} size="sm" />
          </View>
          <View style={s.whoRow}>
            <Text style={[s.driver, !driver && open && { color: RED }]} numberOfLines={1}>
              {driver ? shortName(driver) : open ? 'No driver' : '—'}
            </Text>
            {plate ? <Text style={s.plateText} numberOfLines={1}>{plate}</Text> : open && !t.is_third_party ? <Text style={s.noTruck}>No truck</Text> : null}
          </View>
        </View>
        {canCall ? <View style={s.callSpace} /> : null}
      </View>

      {/* What it is and when, as tags. */}
      <View style={s.tags}>
        <Tag text={t.ref_id ?? t.id.slice(0, 8)} strong />
        {timeLabel ? <Tag icon={done ? CircleCheck : CalendarDays} text={timeLabel} tone={done ? 'green' : 'gray'} mono /> : null}
        {billing === 'monthly' ? <Tag icon={CalendarCheck} text="Monthly" tone="violet" /> : billing === 'extra' ? <Tag icon={Zap} text="Extra" tone="amber" /> : null}
        {duty ? <Tag icon={Clock3} text={`${duty} h duty`} tone="blue" /> : back ? <Tag icon={RotateCcw} text={back} tone="blue" /> : null}
        {route.leg ? <Tag text={legLabel(route.leg)} tone="sky" /> : null}
        {size ? <Tag icon={Weight} text={size} /> : null}
      </View>

      {/* Route on one line. */}
      <View style={s.routeRow}>
        <MapPin size={14} color={Colors.primary} strokeWidth={2.4} />
        <Text style={s.routeText} numberOfLines={1}>
          {niceName(route.from)}
          {duty ? null : <><Text style={s.arrow}>{'  →  '}</Text>{niceName(route.to)}</>}
          {via ? <Text style={s.via}>{`  +${via}`}</Text> : null}
        </Text>
      </View>

      {alert ? (
        <View style={[s.alert, { backgroundColor: uiTone[alert.tone].bg }]}>
          <alert.icon size={14} color={uiTone[alert.tone].fg} strokeWidth={2.4} />
          <Text style={[s.alertText, { color: uiTone[alert.tone].fg }]} numberOfLines={1}>{alert.text}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
      {canCall ? (
        <TouchableOpacity style={s.call} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Call ${driver ?? 'driver'}`}
          onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})}>
          <Phone size={16} color="#15803D" strokeWidth={2.2} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** List phases in the one tone palette — the same colours as everywhere else. */
const TONE_OF: Record<string, Tone> = { draft: 'gray', planned: 'violet', running: 'blue', delayed: 'red', done: 'green', cancelled: 'gray' };

export const TripCard = memo(TripCardBase);

const s = StyleSheet.create({
  body: { paddingHorizontal: 14, paddingVertical: 12, gap: 9 },
  callSpace: { width: 36 },
  card: {
    backgroundColor: Colors.white, borderRadius: 18,
    borderWidth: 1, borderColor: '#ECECEF',
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  cardUrgent: { borderColor: '#FDD5D1' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customer: { flex: 1, fontSize: 15.5, fontWeight: '800', color: INK, lineHeight: 20 },
  whoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  driver: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: MUTED },
  plateText: { fontSize: 12.5, fontWeight: '700', color: '#3F3F46', fontVariant: ['tabular-nums'], letterSpacing: 0.3 },
  noTruck: { fontSize: 12.5, fontWeight: '700', color: RED },
  call: { position: 'absolute', top: 15, right: 14, width: 36, height: 36, borderRadius: 12, backgroundColor: '#ECFDF3', alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeText: { flex: 1, fontSize: 15, fontWeight: '700', color: INK },
  arrow: { color: '#A1A1AA', fontWeight: '600' },
  via: { fontSize: 13, fontWeight: '700', color: MUTED },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  alertText: { flex: 1, fontSize: 12.5, fontWeight: '700' },
});
