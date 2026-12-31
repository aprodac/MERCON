/** Pieces of the finance overview: money cards, the cash line, billed against kept, and the 30-day steps. */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path, Polyline } from 'react-native-svg';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { outlookSteps, type FinanceDashboard, type FinanceParty, type ProfitOverview } from '@mercon/shared-types';
import { C, TONES, type Tone } from '../../costs/formUi';
import { BAD, GOOD, monthName, nameOf, sar, signed } from '../../profit/profitUi';
import { Face } from '../../reports/reportUi';
import { tap } from '../../trips/create/components/ui';
import { shadow } from '../financeUi';

export const HUE = { kept: '#1BAF7A', lost: '#E34948', billed: '#DAD9D5', cash: '#0E9384', due: '#2a78d6', owe: '#EB6834', drivers: '#6250D6' };

/** One figure with its icon, a drawing under it, and the line that explains it. Opens its page. */
export function MoneyCard({ icon: Icon, tone, label, value, foot, wide, bad, onPress, children }: {
  icon: LucideIcon; tone: Tone; label: string; value: string; foot: React.ReactNode; wide?: boolean; bad?: boolean; onPress: () => void; children?: React.ReactNode;
}) {
  return (
    <TouchableOpacity style={[p.card, wide ? { width: '100%' } : p.half]} activeOpacity={0.8} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}>
      <View style={p.cardHead}>
        <View style={[p.icon, { backgroundColor: TONES[tone].bg }]}><Icon size={16} color={TONES[tone].fg} strokeWidth={2.3} /></View>
        <Text style={p.cardLabel} numberOfLines={1}>{label}</Text>
        <ChevronRight size={16} color={C.faint} />
      </View>
      <Text style={[p.cardValue, wide && { fontSize: 30 }, bad && { color: BAD }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {children}
      <View style={p.foot}>{foot}</View>
    </TouchableOpacity>
  );
}
export const Foot = ({ children, tone }: { children: React.ReactNode; tone?: 'good' | 'bad' }) => (
  <Text style={[p.footText, tone && { fontWeight: '700', color: tone === 'good' ? GOOD : BAD }]}>{children}</Text>
);

/** Cash over the last three months, standing on zero. */
export function CashLine({ series, height = 54 }: { series: FinanceDashboard['cash']['series']; height?: number }) {
  const [w, setW] = useState(0);
  const vals = series.map((x) => x.balance);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(1, ...vals);
  const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1)) * w},${3 + ((hi - v) / (hi - lo)) * (height - 6)}`);
  return (
    <View style={{ height }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} accessibilityLabel="Cash over the last three months">
      {w > 0 && vals.length > 1 ? (
        <Svg width={w} height={height}>
          <Path d={`M0,${height} L${pts.join(' L')} L${w},${height} Z`} fill={HUE.cash} fillOpacity={0.13} />
          <Polyline points={pts.join(' ')} fill="none" stroke={HUE.cash} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        </Svg>
      ) : null}
    </View>
  );
}

/** Six months: what was billed, and inside it what was kept (or, under the line, lost). Tap a month to read it. */
export function BilledKept({ months, height = 132 }: { months: ProfitOverview['months']; height?: number }) {
  const [sel, setSel] = useState(months.length - 1);
  const hi = Math.max(1, ...months.map((m) => Math.max(m.revenue, m.after_all_costs)));
  const lo = Math.min(0, ...months.map((m) => m.after_all_costs));
  const px = (v: number) => (Math.abs(v) / (hi - lo)) * height;
  const m = months[Math.min(sel, months.length - 1)];
  if (!m) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={p.read}>
        {`${monthName(m.month)}: billed ${signed(m.revenue)}, `}
        <Text style={{ fontWeight: '800', color: m.after_all_costs < 0 ? BAD : GOOD }}>{`${m.after_all_costs < 0 ? 'lost' : 'kept'} ${signed(Math.abs(m.after_all_costs))}`}</Text>
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {months.map((x, i) => {
          const on = x === m;
          return (
            <TouchableOpacity key={x.month} style={{ flex: 1 }} activeOpacity={0.8} onPress={() => { tap(); setSel(i); }} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={`${monthName(x.month)}: billed ${signed(x.revenue)}, ${x.after_all_costs < 0 ? 'lost' : 'kept'} ${signed(Math.abs(x.after_all_costs))}`}>
              <View style={{ height, opacity: on ? 1 : 0.62 }}>
                <View style={[p.bar, { backgroundColor: HUE.billed, bottom: px(lo), height: px(x.revenue) }]} />
                {x.after_all_costs > 0 ? <View style={[p.bar, { backgroundColor: HUE.kept, bottom: px(lo), height: Math.max(2, px(x.after_all_costs)) }]} /> : null}
                {x.after_all_costs < 0 ? <View style={[p.barDown, { top: height - px(lo), height: Math.max(3, px(x.after_all_costs)) }]} /> : null}
              </View>
              <Text style={[p.month, on && { color: C.ink, fontWeight: '800' }]}>{monthName(x.month)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 16 }}><Key color={HUE.billed} label="Billed" /><Key color={HUE.kept} label="Kept" /><Key color={HUE.lost} label="Lost" /></View>
    </View>
  );
}
const Key = ({ color, label }: { color: string; label: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} /><Text style={p.footText}>{label}</Text></View>
);

/** Cash today, what should come in, what must go out, and what is left: each bar starts where the last one ended. */
export function OutlookSteps({ o }: { o: NonNullable<FinanceDashboard['outlook']> }) {
  return (
    <View style={{ gap: 12 }}>
      {outlookSteps(o).map((x) => {
        const end = x.key === 'end';
        const edge = end || x.key === 'cash';
        const color = edge ? (x.value < 0 ? HUE.lost : HUE.cash) : x.value >= 0 ? HUE.kept : HUE.owe;
        return (
          <View key={x.key} style={[{ gap: 6 }, end && p.total]}>
            <View style={p.between}>
              <Text style={[p.stepName, edge && { fontWeight: '700', color: C.ink }]}>{x.label}</Text>
              <Text style={[p.stepValue, end && { fontSize: 20, color: x.value < 0 ? BAD : GOOD }]}>{`${!edge && x.value > 0 ? '+' : ''}${signed(x.value)}`}</Text>
            </View>
            <View style={p.track}><View style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 5, left: `${x.left}%`, width: `${Math.max(x.width, x.value ? 1 : 0)}%`, backgroundColor: color }} /></View>
          </View>
        );
      })}
    </View>
  );
}

/** A customer who owes: logo, amount, and how much of it is late. */
export function DebtorRow({ d, max, last, onPress }: { d: FinanceParty; max: number; last: boolean; onPress: () => void }) {
  const name = nameOf('customers', d.name);
  return (
    <TouchableOpacity style={[p.row, !last && p.line]} activeOpacity={0.7} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${name} owes ${sar(d.total)}, ${sar(d.overdue)} late`}>
      <Face kind="customer" name={name} image={d.logo_url} size={38} />
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={p.between}><Text style={p.name} numberOfLines={1}>{name}</Text><Text style={p.stepValue}>{signed(d.total)}</Text></View>
        <View style={[p.track, { height: 6, flexDirection: 'row' }]}>
          <View style={{ width: `${(d.overdue / max) * 100}%`, backgroundColor: HUE.lost }} /><View style={{ width: `${((d.total - d.overdue) / max) * 100}%`, backgroundColor: HUE.due }} />
        </View>
        {d.overdue > 0 ? <Text style={p.footText}><Text style={{ fontWeight: '700', color: BAD }}>{`${signed(d.overdue)} late`}</Text>{`, oldest ${d.days_late} day${d.days_late === 1 ? '' : 's'}`}</Text> : <Text style={p.footText}>Not due yet</Text>}
      </View>
    </TouchableOpacity>
  );
}

const p = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, gap: 8, ...shadow },
  half: { width: '48%', flexGrow: 1 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cardLabel: { flex: 1, fontSize: 13, fontWeight: '600', color: C.sub },
  cardValue: { fontSize: 21, fontWeight: '800', color: C.ink, letterSpacing: -0.4 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 2 },
  footText: { fontSize: 12.5, color: C.sub },
  read: { fontSize: 14.5, color: C.ink },
  bar: { position: 'absolute', left: 0, right: 0, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  barDown: { position: 'absolute', left: 0, right: 0, backgroundColor: HUE.lost, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  month: { fontSize: 12, color: C.sub, textAlign: 'center', marginTop: 5 },
  between: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  stepName: { fontSize: 14, color: C.sub },
  stepValue: { fontSize: 15, fontWeight: '800', color: C.ink },
  total: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 12 },
  track: { height: 10, borderRadius: 5, backgroundColor: '#F1F0EC', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { flex: 1, fontSize: 14.5, fontWeight: '700', color: C.ink },
});
