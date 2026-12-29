/**
 * Small pieces of the Profit pages. One rule for colour: green earns, red loses, amber needs a look —
 * always with a sign, an arrow or a word beside it, never colour alone.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronRight, ChevronUp, Equal, type LucideIcon } from 'lucide-react-native';
import { C, TONES, type Tone } from '../costs/formUi';
import { ActionSheet, MONO } from '../finance/financeUi';
import { RANGES, type RangeId } from '../finance/reports/finReportUi';
import { compact } from '../finance/reports/finCharts';
import { niceName, tap } from '../trips/create/components/ui';
import type { MissingCost, Period, ProfitBy } from './profitApi';

export const GOOD = '#13804B';
export const BAD = '#B42318';
export const WARN = '#A15C07';
export const SOFT = { good: '#E3F4EA', bad: '#FBE4E1', warn: '#FFF1DC', flat: '#F1F1F3' };

export const FACE = { customers: 'customer', trucks: 'truck', routes: 'route', drivers: 'driver' } as const;
export const ONE: Record<ProfitBy, string> = { customers: 'customer', trucks: 'truck', routes: 'route', drivers: 'driver' };
export const MISSING: Record<MissingCost, string> = { fuel: 'No fuel entered', truck_costs: 'No insurance or price set' };

/** Names as people read them: customers and drivers tidied, plates and routes as they are. */
export const nameOf = (by: ProfitBy, name: string) => (by === 'customers' || by === 'drivers' ? niceName(name) : name);
export const signed = (n: number) => `${n < -0.5 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
export const sar = (n: number) => `${n < -0.5 ? '−' : ''}SAR ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
export const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

/** "1–29 Nov", "Nov", "Jul–Sep", "2025": what the period is compared with. */
export function periodText({ from, to }: Period): string {
  const f = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${Number(to.slice(8))} ${f(to, { month: 'short' })}`;
  return `${f(from, { day: 'numeric', month: 'short' })} – ${f(to, { day: 'numeric', month: 'short' })}`;
}

/** Up or down against the period before. A % only when both sides are a profit; else the riyals. */
export function Delta({ now, before, against, small }: { now: number; before: number | null; against?: string; small?: boolean }) {
  if (before == null) return against ? <View style={[u.delta, { backgroundColor: SOFT.flat }]}><Text style={[u.deltaText, { color: C.sub }]}>{`Nothing to compare in ${against}`}</Text></View> : small ? <Text style={u.fresh}>New</Text> : null;
  const diff = now - before;
  const pct = before > 0 && now >= 0 ? Math.round((diff / before) * 100) : null;
  const flat = pct != null ? pct === 0 : Math.abs(diff) < 1;
  const up = diff > 0;
  const color = flat ? C.sub : up ? GOOD : BAD;
  const Icon = flat ? Equal : up ? ArrowUp : ArrowDown;
  const text = flat ? 'Same' : pct != null && pct <= 300 ? `${Math.abs(pct)}%` : compact(Math.abs(diff));
  const say = `${flat ? 'Same as' : up ? 'Up' : 'Down'} ${flat ? '' : text} ${against ? `against ${against}` : ''}`;
  if (small) return <View style={u.deltaSmall} accessibilityLabel={say}><Icon size={12} color={color} strokeWidth={3} /><Text style={[u.deltaSmallText, { color }]}>{text}</Text></View>;
  return (
    <View style={[u.delta, { backgroundColor: flat ? SOFT.flat : up ? SOFT.good : SOFT.bad }]} accessibilityLabel={say}>
      <Icon size={15} color={color} strokeWidth={3} />
      <Text style={[u.deltaText, { color }]}>{text}</Text>
      {against ? <Text style={[u.deltaAgainst, { color }]}>{`vs ${against}`}</Text> : null}
    </View>
  );
}

export function Pill({ text, tone }: { text: string; tone: 'good' | 'bad' | 'warn' | 'flat' }) {
  return <View style={[u.pill, { backgroundColor: SOFT[tone] }]}><Text style={[u.pillText, { color: tone === 'good' ? GOOD : tone === 'bad' ? BAD : tone === 'warn' ? WARN : C.sub }]} numberOfLines={1}>{text}</Text></View>;
}

/** How big this profit (green) or loss (red) is next to the biggest on the list. */
export function ProfitBar({ value, max }: { value: number; max: number }) {
  return (
    <View style={u.track}>
      <View style={{ width: `${Math.max(2, Math.min(100, (Math.abs(value) / Math.max(1, max)) * 100))}%`, height: 6, borderRadius: 3, backgroundColor: value < 0 ? '#E34948' : '#1BAF7A' }} />
    </View>
  );
}

/** Earning against losing, as one split bar with both counts in words. */
export function EarnLose({ earning, losing }: { earning: number; losing: number }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={u.split}>
        {earning ? <View style={{ flex: earning, backgroundColor: '#1BAF7A' }} /> : null}
        {losing ? <View style={{ flex: losing, backgroundColor: '#E34948' }} /> : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[u.splitText, { color: GOOD }]}>{`${earning} earning`}</Text>
        <Text style={[u.splitText, { color: losing ? BAD : C.sub }]}>{`${losing} losing`}</Text>
      </View>
    </View>
  );
}

export function IconRow({ icon: Icon, tone, title, sub, right, onPress, last, arrow = 'right' }: {
  icon: LucideIcon; tone: Tone; title: string; sub?: string; right?: React.ReactNode; onPress?: () => void; last?: boolean; arrow?: 'right' | 'down' | 'up';
}) {
  const Arrow = arrow === 'down' ? ChevronDown : arrow === 'up' ? ChevronUp : ChevronRight;
  return (
    <TouchableOpacity activeOpacity={0.7} disabled={!onPress} onPress={() => { tap(); onPress?.(); }} style={[u.row, !last && u.line]} accessibilityRole={onPress ? 'button' : undefined}>
      <View style={[u.icon, { backgroundColor: TONES[tone].bg }]}><Icon size={18} color={TONES[tone].fg} strokeWidth={2.2} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={u.title} numberOfLines={2}>{title}</Text>
        {sub ? <Text style={u.sub} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right}
      {onPress ? <Arrow size={17} color={C.faint} /> : null}
    </TouchableOpacity>
  );
}

export interface TripLine { id: string; ref: string | null; line: string; revenue: number; profit: number; margin_pct: number | null }

/** One trip: its number, what it is, and what it left — opens the trip. */
export function TripRow({ t, onPress, last }: { t: TripLine; onPress: () => void; last?: boolean }) {
  const unpriced = t.revenue <= 0.005;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => { tap(); onPress(); }} style={[u.row, !last && u.line]} accessibilityRole="button">
      <View style={[u.mark, { backgroundColor: unpriced ? '#E0A84A' : t.profit < 0 ? '#E34948' : '#1BAF7A' }]} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={u.title} numberOfLines={1}>{t.ref ?? 'Trip'}</Text>
        <Text style={u.sub} numberOfLines={2}>{t.line}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[u.value, MONO, { color: unpriced ? WARN : t.profit < 0 ? BAD : C.ink }]}>{unpriced ? 'No price' : signed(t.profit)}</Text>
        <Text style={[u.sub, MONO]}>{unpriced ? `cost ${signed(-t.profit)}` : `of ${signed(t.revenue)}`}</Text>
      </View>
      <ChevronRight size={16} color={C.faint} />
    </TouchableOpacity>
  );
}

/** The period, as one small button that opens the choices. */
export function PeriodPicker({ value, onChange }: { value: RangeId; onChange: (v: RangeId) => void }) {
  const [open, setOpen] = useState(false);
  const label = RANGES.find(([r]) => r === value)![1];
  return (
    <>
      <TouchableOpacity style={u.period} activeOpacity={0.7} onPress={() => { tap(); setOpen(true); }} accessibilityRole="button" accessibilityLabel={`Period: ${label}. Change`}>
        <CalendarDays size={16} color={C.sub} />
        <Text style={u.periodText}>{label}</Text>
        <ChevronDown size={16} color={C.sub} />
      </TouchableOpacity>
      <ActionSheet visible={open} title="Period" onClose={() => setOpen(false)}
        actions={RANGES.map(([id, l]) => ({ icon: id === value ? Check : CalendarDays, label: l, tone: id === value ? 'green' as const : 'gray' as const, onPress: () => { setOpen(false); onChange(id); } }))} />
    </>
  );
}

/** Billed, each cost, and what is left (or lost): one bar each, on one scale. */
export function MoneyBars({ billed, costs, left }: { billed: number; costs: { key: string; label: string; value: number }[]; left: number }) {
  const rows = [
    { key: 'billed', label: 'Billed', value: billed, color: '#2a78d6', ends: true },
    ...[...costs].sort((a, b) => b.value - a.value).map((c) => ({ ...c, value: -c.value, color: '#eb6834', ends: false })),
    { key: 'left', label: left < 0 ? 'Lost' : 'Left', value: left, color: left < 0 ? '#E34948' : '#1BAF7A', ends: true },
  ];
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <View style={{ gap: 13 }}>
      {rows.map((r) => (
        <View key={r.key} style={{ gap: 5 }}>
          <View style={u.barHead}>
            <Text style={[u.barName, r.ends && u.strong]}>{r.label}</Text>
            <Text style={[u.barValue, MONO, r.key === 'left' && { color: left < 0 ? BAD : GOOD }]}>{signed(r.value)}</Text>
          </View>
          <View style={u.barTrack}><View style={{ width: `${Math.max(1.5, (Math.abs(r.value) / max) * 100)}%`, height: 10, borderRadius: 5, backgroundColor: r.color }} /></View>
        </View>
      ))}
    </View>
  );
}

export const u = StyleSheet.create({
  period: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, height: 40, paddingHorizontal: 13, borderRadius: 13, backgroundColor: '#FFFFFF' },
  periodText: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  barName: { flex: 1, fontSize: 14.5, color: C.ink },
  strong: { fontWeight: '800' },
  barValue: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  barTrack: { height: 10, borderRadius: 5, backgroundColor: '#F1F0EC', overflow: 'hidden' },
  delta: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, borderRadius: 999, paddingHorizontal: 10, height: 30 },
  deltaText: { fontSize: 14, fontWeight: '800' },
  deltaAgainst: { fontSize: 13, fontWeight: '600' },
  deltaSmall: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  deltaSmallText: { fontSize: 12.5, fontWeight: '700' },
  fresh: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 12, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#F1F0EC', overflow: 'hidden' },
  split: { flexDirection: 'row', gap: 2, height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: '#F1F0EC' },
  splitText: { fontSize: 13, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  sub: { fontSize: 12.5, color: C.sub, marginTop: 1 },
  value: { fontSize: 15, fontWeight: '800', color: C.ink },
  mark: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
});
