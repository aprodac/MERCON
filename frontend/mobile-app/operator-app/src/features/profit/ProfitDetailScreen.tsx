/**
 * Route: /profit-detail?by=customers|trucks|routes|drivers&id=…&range=month — why one of them earns
 * or loses: up or down, six months, billed → each cost → what is left, the price it would need, where
 * its profit comes from, and its worst and best trips (each opens the trip).
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, Tag, Truck, UserRound } from 'lucide-react-native';
import { C } from '../costs/formUi';
import { MonthColumns, Waterfall } from '../finance/reports/finCharts';
import { Card, Chips, Heading, RANGES, ReportShell, rangeOf, s as rs, ymdNice, type RangeId } from '../finance/reports/finReportUi';
import { Face } from '../reports/reportUi';
import { niceName, tap } from '../trips/create/components/ui';
import { profitApi, type DetailTrip, type ProfitBy, type ProfitDetail } from './profitApi';
import { BAD, Delta, FACE, GOOD, IconRow, MISSING, ONE, Pill, ProfitBar, TripRow, monthName, nameOf, periodText, sar, signed } from './profitUi';

const BY: ProfitBy[] = ['customers', 'trucks', 'routes', 'drivers'];

export default function ProfitDetailScreen() {
  const p = useLocalSearchParams<{ by?: string; id?: string; range?: string }>();
  const by = BY.find((b) => b === p.by) ?? 'customers';
  const id = p.id ?? '';
  const [range, setRange] = useState<RangeId>(RANGES.find(([r]) => r === p.range)?.[0] ?? 'month');
  const r = rangeOf(range);
  const q = useQuery({ queryKey: ['profit', 'detail', by, id, r.from, r.to], queryFn: () => profitApi.detail(by, id, r), enabled: Boolean(id) });
  return (
    <ReportShell title={`${ONE[by][0].toUpperCase()}${ONE[by].slice(1)} profit`} subtitle={q.data ? nameOf(by, q.data.name) : null} query={q} top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {q.data ? <Body d={q.data} range={range} label={r.label.toLowerCase()} /> : null}
    </ReportShell>
  );
}

function Body({ d, range, label }: { d: ProfitDetail; range: RangeId; label: string }) {
  const router = useRouter();
  const [which, setWhich] = useState<'worst' | 'best'>('worst');
  const m = d.summary;
  const name = nameOf(d.by, d.name);
  const noCosts = m.revenue > 0 && m.cost <= 0;
  const trips = which === 'worst' ? d.worst_trips : d.best_trips;
  const splitMax = Math.max(1, ...d.split.rows.map((x) => Math.abs(x.profit)));
  const line = (t: DetailTrip) => [d.by === 'customers' ? null : niceName(t.customer), ymdNice(t.day), d.by === 'routes' ? (t.hired ? 'Hired truck' : t.vehicle) : null].filter(Boolean).join(' · ') + (d.by === 'routes' ? '' : `\n${t.lane}`);
  const profile = d.by === 'customers' ? { icon: Building2, path: '/customer-details' as const } : d.by === 'trucks' ? { icon: Truck, path: '/vehicle-details' as const } : d.by === 'drivers' ? { icon: UserRound, path: '/driver-details' as const } : null;

  return (
    <>
      <View style={rs.hero}>
        <View style={st.who}>
          <Face kind={FACE[d.by]} name={name} image={d.image} size={44} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.name} numberOfLines={2}>{name}</Text>
            <Text style={st.sub}>{[`${m.trips} trip${m.trips === 1 ? '' : 's'} ${label}`, d.sub ? niceName(d.sub) : null].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        <Text style={[rs.big, { color: noCosts || !m.revenue && !m.cost ? C.ink : m.profit < 0 ? BAD : GOOD }]} numberOfLines={1} adjustsFontSizeToFit>{sar(noCosts ? m.revenue : m.profit)}</Text>
        <Text style={rs.note}>{noCosts ? 'Billed. No costs entered yet, so there is no profit to show.' : m.profit < 0 ? 'Costs more than it bills' : m.margin_pct != null ? `Leaves ${Math.round(m.margin_pct)}% of what it bills${d.by !== 'trucks' && d.fleet_pct != null ? ` · all trips ${Math.round(d.fleet_pct)}%` : ''}` : 'Nothing billed in this period'}</Text>
        <View style={{ marginTop: 8 }}><Delta now={m.profit} before={d.prev_profit} against={periodText(d.compared_with)} /></View>
        <View style={st.pills}>
          {d.on_time_pct != null ? <Pill tone={d.on_time_pct >= 85 ? 'good' : d.on_time_pct >= 70 ? 'warn' : 'bad'} text={`${d.on_time_pct}% on time`} /> : null}
          {d.loss_trips ? <Pill tone="bad" text={`${d.loss_trips} losing trip${d.loss_trips === 1 ? '' : 's'}`} /> : null}
          {d.unpriced_trips ? <Pill tone="warn" text={`${d.unpriced_trips} with no price`} /> : null}
          {d.missing.map((x) => <Pill key={x} tone="warn" text={MISSING[x]} />)}
        </View>
        <View style={rs.chart}>
          <MonthColumns height={130} points={d.months.map((x, i) => ({ label: monthName(x.month), value: x.profit || null, current: i === d.months.length - 1 }))} />
        </View>
      </View>

      {d.price ? (
        <View style={st.price}>
          <View style={st.priceHead}><Tag size={18} color="#854F0B" strokeWidth={2.4} /><Text style={st.priceTitle}>{`Price needed to keep ${Math.round(d.price.target_pct)}%, like your other trips`}</Text></View>
          <View style={st.priceRow}>
            <View><Text style={st.priceLabel}>Now, a trip</Text><Text style={st.priceNow}>{sar(d.price.now)}</Text></View>
            <Text style={st.priceArrow}>→</Text>
            <View><Text style={st.priceLabel}>Needed</Text><Text style={st.priceNeed}>{sar(d.price.needed)}</Text></View>
            <View style={{ flex: 1 }} />
            <Pill tone="warn" text={`+${signed(d.price.raise)}`} />
          </View>
        </View>
      ) : null}

      {m.revenue > 0 || m.cost > 0 ? (
        <>
          <Heading title="Where the money goes" />
          <View style={rs.hero}>
            <Waterfall steps={[
              { label: 'Billed', value: m.revenue, kind: 'start' },
              ...[...d.costs].sort((a, b) => b.value - a.value).map((c) => ({ label: c.label, value: -c.value, kind: 'delta' as const })),
              { label: m.profit < 0 ? 'Loss' : 'Left', value: m.profit, kind: 'total' },
            ]} />
            {d.costs.length ? (
              <View style={st.costs}>
                {[...d.costs].sort((a, b) => b.value - a.value).map((c) => (
                  <View key={c.key} style={st.cost}><Text style={st.costName}>{c.label}</Text><Text style={st.costValue}>{signed(c.value)}</Text></View>
                ))}
              </View>
            ) : null}
            {d.truck?.km ? <Text style={[rs.note, { marginTop: 8 }]}>{`${d.truck.km.toLocaleString('en-US')} km · ${d.truck.cost_per_km?.toFixed(2) ?? '—'} cost and ${d.truck.profit_per_km?.toFixed(2) ?? '—'} profit per km`}</Text> : null}
          </View>
        </>
      ) : null}

      {d.split.rows.length ? (
        <>
          <Heading title={d.split.by === 'routes' ? 'By route' : 'By customer'} />
          <Card>
            {d.by === 'trucks' ? <Text style={st.hint}>From its trips only, before workshop, salary and insurance.</Text> : null}
            {d.split.rows.map((x, i) => (
              <TouchableOpacity key={x.id} activeOpacity={0.7} style={[st.split, i < d.split.rows.length - 1 && rs.lineBorder]} accessibilityRole="button"
                onPress={() => { tap(); router.push({ pathname: '/profit-detail', params: { by: d.split.by, id: x.id, range } }); }}>
                <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                  <Text style={st.splitName} numberOfLines={1}>{nameOf(d.split.by, x.name)}</Text>
                  <ProfitBar value={x.profit} max={splitMax} />
                </View>
                <View style={{ alignItems: 'flex-end', minWidth: 58 }}>
                  <Text style={[st.splitValue, x.profit < 0 && { color: BAD }]}>{signed(x.profit)}</Text>
                  <Text style={st.sub}>{`${x.trips} trip${x.trips === 1 ? '' : 's'}`}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </Card>
        </>
      ) : null}

      {d.worst_trips.length ? (
        <>
          <Heading title="Trips" />
          {d.best_trips.length ? <Chips value={which} onChange={setWhich} options={[['worst', 'Least profit'], ['best', 'Most profit']]} /> : null}
          <Card>
            {trips.map((t, i) => <TripRow key={t.id} last={i === trips.length - 1} t={{ ...t, line: line(t) }} onPress={() => router.push({ pathname: '/trip-details', params: { id: t.id } })} />)}
          </Card>
        </>
      ) : null}

      {d.by === 'drivers' ? <Card><IconRow last icon={AlertTriangle} tone="gray" title="Monthly salary is not taken off here" sub="Trip pay is. The salary is counted on the trucks the driver drove." /></Card> : null}
      {profile ? <Card><IconRow last icon={profile.icon} tone="blue" title={`Open ${name}`} onPress={() => router.push({ pathname: profile.path, params: { id: d.id } })} /></Card> : null}
    </>
  );
}

const st = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  name: { fontSize: 17, fontWeight: '800', color: C.ink },
  sub: { fontSize: 12.5, color: C.sub, marginTop: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  price: { backgroundColor: '#FFF6E5', borderRadius: 18, padding: 14, gap: 12 },
  priceHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  priceTitle: { flex: 1, fontSize: 14.5, fontWeight: '700', color: '#854F0B' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  priceLabel: { fontSize: 12, color: '#854F0B' },
  priceNow: { fontSize: 17, fontWeight: '700', color: C.ink },
  priceNeed: { fontSize: 20, fontWeight: '800', color: C.ink },
  priceArrow: { fontSize: 18, color: '#854F0B', marginTop: 12 },
  costs: { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 8 },
  cost: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  costName: { fontSize: 13.5, color: C.ink },
  costValue: { fontSize: 13.5, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12.5, color: C.sub, paddingTop: 10 },
  split: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
  splitName: { fontSize: 14, fontWeight: '600', color: C.ink },
  splitValue: { fontSize: 14.5, fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'] },
});
