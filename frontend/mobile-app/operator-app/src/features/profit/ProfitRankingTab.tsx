/** Profit → Customers / Trucks / Routes / Drivers: a card each, ranked, with up or down since before. */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C } from '../costs/formUi';
import { MONO } from '../finance/financeUi';
import { Card, Chips, s as rs } from '../finance/reports/finReportUi';
import { Face } from '../reports/reportUi';
import { tap } from '../trips/create/components/ui';
import type { ProfitRanking, RankedRow } from './profitApi';
import { BAD, Delta, EarnLose, FACE, MISSING, Pill, ProfitBar, nameOf, signed } from './profitUi';

type Sort = 'best' | 'worst' | 'dropped';
const RULE = {
  customers: 'Billed, less driver pay, hired trucks and trip costs. Workshop and salaries are not taken off here.',
  trucks: 'Billed, less every cost: fuel, workshop, pay, salary, insurance and truck value.',
  routes: 'Billed, less driver pay, hired trucks and trip costs. Workshop and salaries are not taken off here.',
  drivers: 'What each driver’s trips billed, less trip pay and trip costs. Monthly salary is not taken off here.',
};

/** Only what needs a look, the two that matter most: a healthy row stays quiet. */
function flags(r: RankedRow): { tone: 'bad' | 'warn'; text: string }[] {
  const out: { tone: 'bad' | 'warn'; text: string }[] = [];
  if (r.profit < 0) out.push({ tone: 'bad', text: 'Losing money' });
  for (const x of r.missing) out.push({ tone: 'warn', text: MISSING[x] });
  if (r.unpriced_trips) out.push({ tone: 'warn', text: `${r.unpriced_trips} trip${r.unpriced_trips === 1 ? '' : 's'} no price` });
  if (r.on_time_pct != null && r.on_time_pct < 70) out.push({ tone: 'bad', text: `Only ${r.on_time_pct}% on time` });
  if (r.loss_trips) out.push({ tone: 'bad', text: `${r.loss_trips} losing trip${r.loss_trips === 1 ? '' : 's'}` });
  if (r.profit >= 0 && r.cost > 0 && r.margin_pct != null && r.margin_pct < 15) out.push({ tone: 'warn', text: 'Little left' });
  return out.slice(0, 2);
}

export function ProfitRankingTab({ d, onOpen }: { d: ProfitRanking; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<Sort>('best');
  if (!d.rows.length) return <Card><Text style={rs.empty}>No finished trips in this period. Pick another one above.</Text></Card>;
  const drop = (r: RankedRow) => (r.prev_profit == null ? Infinity : r.profit - r.prev_profit);
  const rows = sort === 'best' ? d.rows : [...d.rows].sort((a, b) => (sort === 'worst' ? a.profit - b.profit : drop(a) - drop(b)));
  const max = Math.max(...d.rows.map((r) => Math.abs(r.profit)));
  const losing = d.rows.filter((r) => r.profit < 0).length;
  return (
    <>
      <View style={rs.hero}>
        <EarnLose earning={d.rows.filter((r) => r.profit > 0).length} losing={losing} />
        <Text style={[rs.note, { marginTop: 8 }]}>{RULE[d.by]}</Text>
      </View>
      <Chips value={sort} onChange={setSort} options={[['best', 'Most profit'], ['worst', 'Least profit'], ['dropped', 'Dropped most']]} />
      {rows.map((r) => {
        const name = nameOf(d.by, r.name);
        const marks = flags(r);
        const [from, to] = d.by === 'routes' ? r.name.split(' → ') : [name];
        return (
          <TouchableOpacity key={r.id} style={st.card} activeOpacity={0.75} onPress={() => { tap(); onOpen(r.id); }} accessibilityRole="button" accessibilityLabel={`${name}, profit ${signed(r.profit)} riyals`}>
            <View style={st.head}>
              <Face kind={FACE[d.by]} name={name} image={r.image} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name} numberOfLines={1}>{from}</Text>
                {to ? <Text style={st.to} numberOfLines={1}>{`→ ${to}`}</Text> : null}
                <Text style={st.sub} numberOfLines={1}>{[`${r.trips} trip${r.trips === 1 ? '' : 's'}`, r.margin_pct != null && r.cost > 0 && r.profit >= 0 ? `keeps ${Math.round(r.margin_pct)}%` : null, r.sub ? nameOf('drivers', r.sub) : null].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 3 }}>
                <Text style={[st.profit, MONO, r.profit < 0 && { color: BAD }]}>{signed(r.profit)}</Text>
                <Delta small now={r.profit} before={r.prev_profit} />
              </View>
            </View>
            <ProfitBar value={r.profit} max={max} />
            {marks.length ? <View style={st.pills}>{marks.map((x) => <Pill key={x.text} tone={x.tone} text={x.text} />)}</View> : null}
          </TouchableOpacity>
        );
      })}
    </>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, gap: 11 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 15.5, fontWeight: '700', color: C.ink },
  to: { fontSize: 14, fontWeight: '600', color: C.ink },
  sub: { fontSize: 12.5, color: C.sub, marginTop: 1 },
  profit: { fontSize: 18, fontWeight: '800', color: C.ink },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
