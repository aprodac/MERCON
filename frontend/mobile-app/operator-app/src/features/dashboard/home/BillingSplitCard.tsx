/**
 * Home's main block: Monthly | Extra (Lazin, customer group 9 Nov #8952–#8955:
 * "Extra is one category, Monthly another"; 15 Nov #9642–#9643: make it the main
 * thing, right under the alerts). Owner asked for it in the operator app (#8958);
 * requests [289], and the 15 Nov reorder.
 *
 *   Monthly · one row per customer with a monthly roster in today's set (06:00
 *             cut-off, shared-types monthlySetDay): the customer's logo, done / total,
 *             a bar of the states, "2 running · 3 to start · 1 after midnight", and
 *             the set's drivers as faces ringed in their trip's status colour.
 *             Tap → Monthly sets. Yesterday's set still running shows as its own row.
 *   Extra   · today's extra trips by calendar day, one row each: the driver's photo,
 *             truck, customer logo, route, loading time and status. Tap → the trip.
 *
 * Data: GET /trips/monthly (the same query and cache as the Monthly sets screen),
 * which already carries driver photos and customer logos.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronRight, Zap } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import {
  boardCrew, dayInZone, extraTripsOn, fmtClock, monthlySetSummaries, previousSetBanner, setStatusChip, setStatusKind, shiftDay, tripsInSet,
  type MonthlyBoardCompany, type MonthlyBoardTrip, type SetChipTone, type SetStatusKind,
} from '@mercon/shared-types';
import { operatorService } from '../../../lib/operator';
import { defaultSetDay, dayTitle, monthsForDay } from '../../trips/sets/monthlySetsModel';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { CompanyLogo } from '../../quotations/components/CompanyLogo';
import { initialsOf, niceName } from '../../trips/create/components/ui';
import { INK, LINE, MUTED, tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';

type Mode = 'monthly' | 'extra';
const KEY = 'operator_home_billing_split_v1';

const COLOR: Record<SetStatusKind, string> = {
  done: '#1F9D55', leg2: '#7651D6', road: '#2F5FD0', loading: '#F08A24', delayed: '#D92D20', scheduled: '#D4D4DA',
};
const ORDER: SetStatusKind[] = ['done', 'leg2', 'road', 'loading', 'delayed', 'scheduled'];
const CHIP: Record<SetChipTone, { bg: string; fg: string }> = {
  neutral: { bg: '#F1F1F4', fg: '#52525B' },
  blue: { bg: '#EAF0FF', fg: '#2F5FD0' },
  amber: { bg: '#FFF4E5', fg: '#B54708' },
  green: { bg: '#ECFDF3', fg: '#15803D' },
  red: { bg: '#FEF3F2', fg: '#D92D20' },
};
/** Faces on a Monthly row before "+N". */
const FACES = 6;
/** Extra rows before "See all". */
const EXTRA_ROWS = 5;

const logoOf = (c: { logo_url?: string | null } | null | undefined) => (c?.logo_url ? resolveMediaUrl(c.logo_url) : null);
/** "RUH — Riyadh" → "Riyadh"; plain names stay as they are. */
const place = (s: string | null) => (s ? (s.split(' — ')[1] ?? s).trim() : null);

export function BillingSplitCard({ tz, now, onOpen, onOpenTrip }: {
  tz: string;
  now: number;
  /** Open the sets screen: mode, customer (monthly) and day. */
  onOpen: (p: { mode: Mode; customer?: string; day: string }) => void;
  onOpenTrip: (id: string) => void;
}) {
  const [mode, setMode] = useState<Mode>('monthly');
  useEffect(() => {
    safeSecureStore.getItemAsync(KEY).then((v) => { if (v === 'monthly' || v === 'extra') setMode(v); }).catch(() => {});
  }, []);
  const pick = (m: Mode) => { tap(); setMode(m); safeSecureStore.setItemAsync(KEY, m).catch(() => {}); };

  const setDay = defaultSetDay(now, tz);
  const today = dayInZone(new Date(now), tz);
  const months = useMemo(() => [...new Set([...monthsForDay(setDay), today.slice(0, 7)])], [setDay, today]);
  const q = useQuery({ queryKey: ['trips', 'monthly-sets', months.join(',')], queryFn: () => operatorService.monthlyBoards(months), staleTime: 60_000 });
  const companies = useMemo<MonthlyBoardCompany[]>(() => q.data ?? [], [q.data]);

  const sets = useMemo(() => monthlySetSummaries(companies, setDay, tz), [companies, setDay, tz]);
  // Yesterday's set with trucks still out: its own row, so nothing gets lost after midnight.
  const leftovers = useMemo(() => companies
    .map((c) => ({ c, b: previousSetBanner(companies, c.customer.id, setDay, tz) }))
    .filter((x) => !!x.b), [companies, setDay, tz]);
  const extra = useMemo(() => extraTripsOn(companies, today, tz), [companies, today, tz]);
  // Which customer (and logo) each extra trip is for.
  const customerOf = useMemo(() => {
    const m = new Map<string, MonthlyBoardCompany['customer']>();
    for (const c of companies) for (const d of c.days) for (const t of d.trips) if (!m.has(t.id)) m.set(t.id, c.customer);
    return m;
  }, [companies]);
  const monthlyTotal = sets.reduce((n, s_) => n + s_.counts.total, 0);

  if (!q.isLoading && monthlyTotal === 0 && extra.length === 0 && leftovers.length === 0) return null;

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title={`Monthly & Extra · ${dayTitle(setDay)}`} icon={CalendarDays} tone="violet" />
      <View style={s.card}>
        <View style={s.seg} accessibilityRole="radiogroup">
          {([['monthly', 'Monthly', CalendarDays, monthlyTotal], ['extra', 'Extra', Zap, extra.length]] as const).map(([m, label, Icon, n]) => (
            <TouchableOpacity key={m} style={[s.segBtn, mode === m && s.segOn]} onPress={() => pick(m)} accessibilityRole="radio" accessibilityState={{ selected: mode === m }}
              accessibilityLabel={`${label}, ${n} trips`}>
              <Icon size={15} color={mode === m ? Colors.white : MUTED} />
              <Text style={[s.segText, mode === m && { color: Colors.white }]}>{label}</Text>
              <View style={[s.segCount, mode === m && { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
                <Text style={[s.segCountText, mode === m && { color: Colors.white }]}>{n}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {q.isLoading ? <Skeleton /> : mode === 'monthly' ? (
          <View>
            {sets.length === 0 && leftovers.length === 0 ? <Text style={s.empty}>No monthly trucks in {dayTitle(setDay)}’s set.</Text> : null}
            {sets.map((st, i) => {
              const total = st.counts.total;
              const trips = tripsInSet(companies, st.customer.id, setDay, tz);
              return (
                <TouchableOpacity key={st.customer.id} style={[s.row, i > 0 && s.rowLine]} activeOpacity={0.8}
                  onPress={() => { tap(); onOpen({ mode: 'monthly', customer: st.customer.id, day: setDay }); }}
                  accessibilityRole="button" accessibilityLabel={`${niceName(st.customer.name)}: ${total} trucks, ${st.counts.done} done, ${st.counts.running} running. Open the set`}>
                  <View style={s.rowTop}>
                    <CompanyLogo name={st.customer.name} uri={logoOf(st.customer)} size={44} />
                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <View style={s.rowHead}>
                        <Text style={s.rowTitle} numberOfLines={1}>{niceName(st.customer.name)}</Text>
                        <Text style={s.rowCount}>{st.counts.done}<Text style={s.rowOf}>/{total} done</Text></Text>
                      </View>
                      <View style={s.bar}>
                        {ORDER.filter((k) => st.kinds[k] > 0).map((k) => (
                          <View key={k} style={{ flex: st.kinds[k], backgroundColor: COLOR[k] }} />
                        ))}
                      </View>
                      <Text style={s.rowSub} numberOfLines={2}>
                        {st.counts.running} running · {st.counts.scheduled} to start{st.afterMidnight ? ` · ${st.afterMidnight} after midnight` : ''}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={MUTED} />
                  </View>
                  <Faces trips={trips} onOpenTrip={onOpenTrip} />
                </TouchableOpacity>
              );
            })}
            {leftovers.map(({ c, b }) => (
              <TouchableOpacity key={`prev-${c.customer.id}`} style={s.leftover} activeOpacity={0.8}
                onPress={() => { tap(); onOpen({ mode: 'monthly', customer: c.customer.id, day: shiftDay(setDay, -1) }); }} accessibilityRole="button">
                <Text style={s.leftoverText} numberOfLines={1}>{dayTitle(b!.day)}’s set ({niceName(c.customer.name)}) · {b!.unfinished.length} still running</Text>
                <ChevronRight size={16} color="#8A4B00" />
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View>
            {extra.length === 0 ? <Text style={s.empty}>No extra trips today.</Text> : null}
            {extra.slice(0, EXTRA_ROWS).map((t, i) => (
              <ExtraRow key={t.id} t={t} tz={tz} customer={customerOf.get(t.id) ?? null} line={i > 0} onPress={() => onOpenTrip(t.id)} />
            ))}
            {extra.length ? (
              <TouchableOpacity style={s.openAll} onPress={() => { tap(); onOpen({ mode: 'extra', day: today }); }} accessibilityRole="button">
                <Text style={s.openAllText}>{extra.length > EXTRA_ROWS ? `See all ${extra.length} extra trips` : 'Open Extra trips'}</Text>
                <ChevronRight size={16} color={INK} />
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}

/**
 * The set's drivers, each ringed in its trip's status colour; trips without a driver show
 * as a grey "?". Tapping a face opens that trip (call / WhatsApp the driver from there).
 */
function Faces({ trips, onOpenTrip }: { trips: MonthlyBoardTrip[]; onOpenTrip: (id: string) => void }) {
  if (!trips.length) return null;
  const shown = trips.slice(0, FACES);
  const rest = trips.length - shown.length;
  return (
    <View style={s.faces}>
      {shown.map((t, i) => (
        <TouchableOpacity key={t.id} onPress={() => { tap(); onOpenTrip(t.id); }} hitSlop={4} activeOpacity={0.7}
          style={[s.face, { borderColor: COLOR[setStatusKind(t)], marginLeft: i ? -8 : 0, zIndex: FACES - i }]}
          accessibilityRole="button" accessibilityLabel={`${boardCrew(t).driverName ?? 'No driver'}, ${boardCrew(t).plate ?? t.ref_id ?? 'trip'}. Open the trip`}>
          <DriverAvatar initials={initialsOf(boardCrew(t).driverName) || '?'} avatarUrl={t.driver?.avatar_url ?? null} size={26} />
        </TouchableOpacity>
      ))}
      {rest > 0 ? <View style={[s.face, s.faceMore, { marginLeft: -8 }]}><Text style={s.faceMoreText}>+{rest}</Text></View> : null}
    </View>
  );
}

/** Two grey rows shaped like the real ones while the sets load. */
function Skeleton() {
  return (
    <View>
      {[0, 1].map((i) => (
        <View key={i} style={[s.row, i > 0 && s.rowLine]}>
          <View style={s.rowTop}>
            <View style={[s.skel, { width: 44, height: 44, borderRadius: 14 }]} />
            <View style={{ flex: 1, gap: 8 }}>
              <View style={[s.skel, { width: '55%', height: 14 }]} />
              <View style={[s.skel, { width: '100%', height: 6 }]} />
              <View style={[s.skel, { width: '40%', height: 10 }]} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

function ExtraRow({ t, tz, customer, line, onPress }: {
  t: MonthlyBoardTrip;
  tz: string;
  customer: MonthlyBoardCompany['customer'] | null;
  line: boolean;
  onPress: () => void;
}) {
  const chip = setStatusChip(t, tz);
  const tone = CHIP[chip.tone];
  const from = place(t.origin);
  const to = place(t.destination);
  const route = from && to ? `${from} → ${to}` : from || to || t.ref_id || 'Trip';
  const time = t.planned_start ? fmtClock(t.planned_start, tz) : null;
  return (
    <TouchableOpacity style={[s.xrow, line && s.rowLine]} onPress={() => { tap(); onPress(); }} activeOpacity={0.8} accessibilityRole="button"
      accessibilityLabel={`${route}, ${boardCrew(t).driverName ?? 'no driver'}, ${chip.label}`}>
      <DriverAvatar initials={initialsOf(boardCrew(t).driverName) || '?'} avatarUrl={t.driver?.avatar_url ?? null} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.xroute} numberOfLines={1}>{route}</Text>
        <View style={s.xmeta}>
          {/* A tiny initial says nothing, so the small logo shows only when there is one. */}
          {customer && logoOf(customer) ? <CompanyLogo name={customer.name} uri={logoOf(customer)} size={16} /> : null}
          <Text style={s.xsub} numberOfLines={1}>
            {[niceName(customer?.name) || null, boardCrew(t).plate, t.is_third_party ? boardCrew(t).partner : boardCrew(t).driverName?.split(/\s+/)[0]].filter(Boolean).join(' · ') || 'No driver or truck yet'}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        {time ? <Text style={s.xtime}>{time}</Text> : null}
        <View style={[s.chip, { backgroundColor: tone.bg }]}><Text style={[s.chipText, { color: tone.fg }]} numberOfLines={1}>{chip.label}</Text></View>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: Colors.white, borderRadius: 22, padding: 12, borderWidth: 1, borderColor: LINE },
  seg: { flexDirection: 'row', backgroundColor: '#F1F1F4', borderRadius: 14, padding: 3, gap: 3, marginBottom: 4 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 11 },
  segOn: { backgroundColor: INK },
  segText: { fontSize: 14, fontWeight: '800', color: MUTED },
  segCount: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4E4E7' },
  segCountText: { fontSize: 12, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  empty: { color: MUTED, fontSize: 13, textAlign: 'center', paddingVertical: 16 },

  row: { paddingVertical: 12, paddingHorizontal: 4, gap: 10 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  rowTitle: { flex: 1, color: INK, fontSize: 15.5, fontWeight: '800' },
  rowCount: { color: INK, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rowOf: { color: MUTED, fontSize: 12.5, fontWeight: '700' },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: '#EEF0F3', gap: 2 },
  rowSub: { color: MUTED, fontSize: 12.5, fontWeight: '600' },
  faces: { flexDirection: 'row', alignItems: 'center', paddingLeft: 56 },
  face: { borderWidth: 2, borderRadius: 16, backgroundColor: Colors.white, padding: 1 },
  faceMore: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderColor: Colors.white, backgroundColor: '#F1F1F4' },
  skel: { backgroundColor: '#EEEEF1', borderRadius: 6 },
  faceMoreText: { fontSize: 11, fontWeight: '800', color: MUTED },

  leftover: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, padding: 10, borderRadius: 12, backgroundColor: '#FFF4E5', borderWidth: 1, borderColor: '#F6D9A8' },
  leftoverText: { flex: 1, color: '#8A4B00', fontWeight: '700', fontSize: 13 },

  xrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 4 },
  xroute: { color: INK, fontSize: 15, fontWeight: '800' },
  xmeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  xsub: { flex: 1, color: MUTED, fontSize: 12.5, fontWeight: '600' },
  xtime: { color: INK, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chip: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, maxWidth: 120 },
  chipText: { fontSize: 11.5, fontWeight: '700' },
  openAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 8, paddingVertical: 11, borderRadius: 12, borderWidth: 1.5, borderColor: '#E4E4E7' },
  openAllText: { color: INK, fontWeight: '800', fontSize: 14 },
});
