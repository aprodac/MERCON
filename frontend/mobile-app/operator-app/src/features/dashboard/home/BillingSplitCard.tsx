/**
 * Home, right under the Today card: Monthly | Extra (Lazin, customer group 9 Nov
 * #8952–#8955: "keep the top of the dashboard as it is; right below it show Monthly
 * and Extra split — Extra is one category, Monthly another"). Owner asked for it in
 * the operator app (#8958); request [289].
 *
 *   Monthly · one row per customer with a monthly roster in today's set (06:00
 *             cut-off, shared-types monthlySetDay): "8 trucks · 2 done · 3 running",
 *             a bar of the states, "2 after midnight". Tap → Monthly sets.
 *             Yesterday's set still running shows as its own row.
 *   Extra   · today's extra trips by calendar day: Done / On the road / To start.
 *             Tap → the sets screen in Extra mode.
 *
 * Data: GET /trips/monthly (the same query and cache as the Monthly sets screen).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronRight, Zap } from 'lucide-react-native';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { dayInZone, extraTripsOn, monthlySetSummaries, previousSetBanner, setCounts, shiftDay, type SetStatusKind } from '@mercon/shared-types';
import { operatorService } from '../../../lib/operator';
import { defaultSetDay, dayTitle, monthsForDay } from '../../trips/sets/monthlySetsModel';
import { INK, MUTED, tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';

type Mode = 'monthly' | 'extra';
const KEY = 'operator_home_billing_split_v1';

const COLOR: Record<SetStatusKind, string> = {
  done: '#1F9D55', leg2: '#7651D6', road: '#2F5FD0', loading: '#F08A24', delayed: '#D92D20', scheduled: '#D4D4DA',
};
const ORDER: SetStatusKind[] = ['done', 'leg2', 'road', 'loading', 'delayed', 'scheduled'];

export function BillingSplitCard({ tz, now, onOpen }: {
  tz: string;
  now: number;
  /** Open the sets screen: mode, customer (monthly) and day. */
  onOpen: (p: { mode: Mode; customer?: string; day: string }) => void;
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
  const companies = useMemo(() => q.data ?? [], [q.data]);

  const sets = useMemo(() => monthlySetSummaries(companies, setDay, tz), [companies, setDay, tz]);
  // Yesterday's set with trucks still out: its own row, so nothing gets lost after midnight.
  const leftovers = useMemo(() => companies
    .map((c) => ({ c, b: previousSetBanner(companies, c.customer.id, setDay, tz) }))
    .filter((x) => !!x.b), [companies, setDay, tz]);
  const extra = useMemo(() => extraTripsOn(companies, today, tz), [companies, today, tz]);
  const extraCounts = setCounts(extra);
  const monthlyTotal = sets.reduce((n, s_) => n + s_.counts.total, 0);

  if (!q.isLoading && monthlyTotal === 0 && extra.length === 0 && leftovers.length === 0) return null;

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title={`Today by billing · ${dayTitle(setDay)}`} />
      <View style={s.card}>
        <View style={s.seg} accessibilityRole="radiogroup">
          {([['monthly', 'Monthly', CalendarDays, monthlyTotal], ['extra', 'Extra', Zap, extra.length]] as const).map(([m, label, Icon, n]) => (
            <TouchableOpacity key={m} style={[s.segBtn, mode === m && s.segOn]} onPress={() => pick(m)} accessibilityRole="radio" accessibilityState={{ selected: mode === m }}
              accessibilityLabel={`${label}, ${n} trips`}>
              <Icon size={15} color={mode === m ? '#fff' : MUTED} />
              <Text style={[s.segText, mode === m && { color: '#fff' }]}>{label}</Text>
              <View style={[s.segCount, mode === m && { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
                <Text style={[s.segCountText, mode === m && { color: '#fff' }]}>{n}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {q.isLoading ? <ActivityIndicator style={{ marginVertical: 18 }} color={INK} /> : mode === 'monthly' ? (
          <View>
            {sets.length === 0 && leftovers.length === 0 ? <Text style={s.empty}>No monthly trucks in {dayTitle(setDay)}’s set.</Text> : null}
            {sets.map((st, i) => {
              const total = st.counts.total;
              return (
                <TouchableOpacity key={st.customer.id} style={[s.row, i > 0 && s.rowLine]} activeOpacity={0.8}
                  onPress={() => { tap(); onOpen({ mode: 'monthly', customer: st.customer.id, day: setDay }); }}
                  accessibilityRole="button" accessibilityLabel={`${st.customer.name}: ${total} trucks, ${st.counts.done} done, ${st.counts.running} running. Open the set`}>
                  <View style={s.tile}><Text style={s.tileText}>{initials(st.customer.name)}</Text></View>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={s.rowHead}>
                      <Text style={s.rowTitle} numberOfLines={1}>{st.customer.name}</Text>
                      <Text style={s.rowCount}>{st.counts.done}/{total}</Text>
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
                </TouchableOpacity>
              );
            })}
            {leftovers.map(({ c, b }) => (
              <TouchableOpacity key={`prev-${c.customer.id}`} style={[s.leftover]} activeOpacity={0.8}
                onPress={() => { tap(); onOpen({ mode: 'monthly', customer: c.customer.id, day: shiftDay(setDay, -1) }); }} accessibilityRole="button">
                <Text style={s.leftoverText} numberOfLines={1}>{dayTitle(b!.day)}’s set ({c.customer.name}) · {b!.unfinished.length} still running</Text>
                <ChevronRight size={16} color="#8A4B00" />
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View>
            <View style={s.tiles}>
              {([['Done', extraCounts.done, COLOR.done], ['On the road', extraCounts.running, COLOR.road], ['To start', extraCounts.scheduled, '#6B6B76']] as const).map(([label, n, c]) => (
                <TouchableOpacity key={label} style={s.statTile} activeOpacity={0.8} onPress={() => { tap(); onOpen({ mode: 'extra', day: today }); }} accessibilityRole="button" accessibilityLabel={`${n} extra trips ${label.toLowerCase()} today`}>
                  <Text style={[s.statNum, { color: n ? c : '#B4B4BE' }]}>{n}</Text>
                  <Text style={s.statLabel}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={s.openAll} onPress={() => { tap(); onOpen({ mode: 'extra', day: today }); }} accessibilityRole="button">
              <Text style={s.openAllText}>{extra.length ? `See today’s ${extra.length} extra trip${extra.length === 1 ? '' : 's'}` : 'No extra trips today'}</Text>
              {extra.length ? <ChevronRight size={16} color={INK} /> : null}
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 12, borderWidth: 1, borderColor: '#EDEDF0' },
  seg: { flexDirection: 'row', backgroundColor: '#F1F1F4', borderRadius: 14, padding: 3, gap: 3, marginBottom: 6 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 11 },
  segOn: { backgroundColor: INK },
  segText: { fontSize: 14, fontWeight: '800', color: MUTED },
  segCount: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4E4E7' },
  segCountText: { fontSize: 12, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  empty: { color: MUTED, fontSize: 13, textAlign: 'center', paddingVertical: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E4E7' },
  tile: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#FFF1EC', alignItems: 'center', justifyContent: 'center' },
  tileText: { color: '#C2412D', fontWeight: '800', fontSize: 14 },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  rowTitle: { flex: 1, color: INK, fontSize: 15.5, fontWeight: '800' },
  rowCount: { color: INK, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: '#EEF0F3', gap: 2 },
  rowSub: { color: MUTED, fontSize: 12.5, fontWeight: '600' },
  leftover: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, padding: 10, borderRadius: 12, backgroundColor: '#FFF4E5', borderWidth: 1, borderColor: '#F6D9A8' },
  leftoverText: { flex: 1, color: '#8A4B00', fontWeight: '700', fontSize: 13 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 6 },
  statTile: { flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 14, backgroundColor: '#F7F7F9' },
  statNum: { fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: MUTED, fontSize: 12.5, fontWeight: '700', marginTop: 2 },
  openAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 10, paddingVertical: 11, borderRadius: 12, borderWidth: 1.5, borderColor: '#E4E4E7' },
  openAllText: { color: INK, fontWeight: '800', fontSize: 14 },
});
