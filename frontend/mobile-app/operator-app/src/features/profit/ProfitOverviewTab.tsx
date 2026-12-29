/**
 * Profit → Overview: what is kept after every cost (against the same days before), what to do about it,
 * where each riyal went, who earns and who loses, and — folded — what is missing in the numbers.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banknote, Building2, CheckCircle2, ChevronDown, ChevronUp, Fuel, Route as RouteIcon, ShieldAlert, ShieldCheck, Tag, TrendingDown, Truck, UserRound, type LucideIcon } from 'lucide-react-native';
import { C, type Tone } from '../costs/formUi';
import { MonthColumns, SegmentedBar } from '../finance/reports/finCharts';
import { Card, Heading, s as rs } from '../finance/reports/finReportUi';
import { tap } from '../trips/create/components/ui';
import type { Period, ProfitAction, ProfitBy, ProfitOverview } from './profitApi';
import { BAD, Delta, EarnLose, GOOD, IconRow, WARN, monthName, nameOf, periodText, sar, signed } from './profitUi';

export type Tab = 'overview' | ProfitBy | 'trips';
type Only = 'loss' | 'unpriced';

const ENTERED: Record<ProfitOverview['entered'][number]['key'], { icon: LucideIcon; label: string; unit: string; go?: '/unpriced-trips' | '/fuel-add'; hint?: string }> = {
  price: { icon: Tag, label: 'Trip prices', unit: 'trips', go: '/unpriced-trips' },
  driver_pay: { icon: Banknote, label: 'Driver trip pay', unit: 'trips', hint: 'Add it on the trip' },
  fuel: { icon: Fuel, label: 'Fuel', unit: 'trucks', go: '/fuel-add' },
  salary: { icon: UserRound, label: 'Driver salaries', unit: 'drivers', hint: 'Set on the web: Truck cost setup' },
  truck_costs: { icon: ShieldCheck, label: 'Insurance, truck price', unit: 'trucks', hint: 'Set on the web: Truck cost setup' },
};

const GROUPS: { tab: Exclude<Tab, 'overview'>; title: string; icon: LucideIcon }[] = [
  { tab: 'customers', title: 'Customers', icon: Building2 }, { tab: 'trucks', title: 'Trucks', icon: Truck },
  { tab: 'routes', title: 'Routes', icon: RouteIcon }, { tab: 'drivers', title: 'Drivers', icon: UserRound },
];

/** Things to do shown before "more": the first screen should fit them. */
const TOP = 3;

export function ProfitOverviewTab({ d, label, onTab, onOpen }: {
  d: ProfitOverview; label: string; onTab: (t: Tab, only?: Only) => void; onOpen: (by: ProfitBy, id: string) => void;
}) {
  const router = useRouter();
  const m = d.summary;
  const before: Period = d.compared_with;
  const [allActions, setAllActions] = useState(false);
  const [trust, setTrust] = useState(false);
  // The one figure called profit here is what is kept after every cost, trucks and salaries included.
  const kept = m.after_all_costs;
  const noCosts = m.revenue > 0 && m.revenue - kept <= 0;
  const left = m.revenue > 0 ? Math.round((kept / m.revenue) * 100) : null;
  const actions = allActions ? d.actions : d.actions.slice(0, TOP);
  const gaps = d.entered.filter((e) => e.done < e.total);

  if (!m.trips) {
    return <Card><Text style={rs.empty}>No finished trips in this period. Pick another one above.</Text></Card>;
  }
  return (
    <>
      <View style={rs.hero}>
        <Text style={rs.kicker}>{noCosts ? `Billed · ${label}` : `Profit after all costs · ${label}`}</Text>
        <Text style={[rs.big, { color: noCosts ? C.ink : kept < 0 ? BAD : GOOD }]} numberOfLines={1} adjustsFontSizeToFit>{sar(noCosts ? m.revenue : kept)}</Text>
        {noCosts ? <Text style={[rs.note, { color: WARN, fontWeight: '700' }]}>No costs entered yet, so there is no profit to show.</Text> : (
          <View style={{ marginTop: 6 }}><Delta now={kept} before={d.previous?.after_all_costs ?? null} against={periodText(before)} /></View>
        )}
      </View>

      <Heading title="What to do" />
      <Card>
        {d.actions.length ? actions.map((a, i) => <ActionRow key={`${a.kind}${a.id ?? ''}`} a={a} against={periodText(before)} last={i === actions.length - 1 && d.actions.length <= TOP}
          onPress={() => (a.kind === 'loss_trips' ? onTab('trips', 'loss') : a.kind === 'unpriced' ? onTab('trips', 'unpriced')
            : onOpen(a.kind === 'route_price' ? 'routes' : a.kind === 'truck_losing' ? 'trucks' : 'customers', a.id!))} />)
          : <IconRow last icon={CheckCircle2} tone="green" title="Nothing to fix" sub="No losing trips, weak routes or missing prices." />}
        {d.actions.length > TOP ? (
          <TouchableOpacity style={st.more} onPress={() => { tap(); setAllActions((x) => !x); }} accessibilityRole="button">
            <Text style={st.moreText}>{allActions ? 'Show less' : `${d.actions.length - TOP} more`}</Text>
            {allActions ? <ChevronUp size={16} color={C.sub} /> : <ChevronDown size={16} color={C.sub} />}
          </TouchableOpacity>
        ) : null}
      </Card>

      <Heading title="Where the money goes" />
      <View style={rs.hero}>
        {noCosts ? null : (
          <>
            <Text style={st.lead}>
              {left != null && left >= 0 ? <>Of every <Text style={st.b}>SAR 100</Text> you bill, you keep <Text style={[st.b, { color: GOOD }]}>{`SAR ${left}`}</Text></> : 'You spent more than you billed'}
            </Text>
            <View style={{ marginTop: 12, marginBottom: 14 }}>
              <SegmentedBar hideEmpty parts={[
                { key: 'e', label: 'Fuel & trip costs', value: m.expenses, color: '#eb6834' },
                { key: 'o', label: 'Workshop & salaries', value: Math.max(0, m.other_costs), color: '#eda100' },
                { key: 'dp', label: 'Driver trip pay', value: m.driver_pay, color: '#2a78d6' },
                { key: 'h', label: 'Hired trucks', value: m.subcontract, color: '#6250d6' },
                { key: 'p', label: 'You keep', value: Math.max(0, kept), color: '#1baf7a' },
              ]} />
            </View>
          </>
        )}
        <Text style={st.chartTitle}>Last 6 months</Text>
        <MonthColumns height={120} points={d.months.map((x, i) => ({ label: monthName(x.month), value: x.after_all_costs || null, current: i === d.months.length - 1 }))} />
      </View>

      <Heading title="Who earns, who loses" />
      <View style={st.tiles}>
        {GROUPS.map(({ tab, title, icon: Icon }) => {
          const g = d.groups[tab];
          const show = g.losing && g.worst ? g.worst : g.best;
          return (
            <TouchableOpacity key={tab} style={st.tile} activeOpacity={0.8} onPress={() => { tap(); onTab(tab); }} accessibilityRole="button" accessibilityLabel={`${title}: ${g.earning} earning, ${g.losing} losing`}>
              <View style={st.tileHead}><Icon size={16} color={C.ink} strokeWidth={2.3} /><Text style={st.tileTitle}>{title}</Text></View>
              <EarnLose earning={g.earning} losing={g.losing} />
              {show ? (
                <View>
                  <Text style={st.tileSub}>{show.profit < 0 ? 'Losing most' : 'Earning most'}</Text>
                  <Text style={st.tileName} numberOfLines={1}>{nameOf(tab as ProfitBy, show.name)}</Text>
                  <Text style={[st.tileValue, { color: show.profit < 0 ? BAD : GOOD }]}>{signed(show.profit)}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      <Card>
        <IconRow last={!trust} icon={gaps.length ? ShieldAlert : ShieldCheck} tone={gaps.length ? 'amber' : 'green'} onPress={() => setTrust((x) => !x)} arrow={trust ? 'up' : 'down'}
          title={gaps.length ? `${gaps.length} thing${gaps.length === 1 ? '' : 's'} missing in these numbers` : 'All prices and costs are entered'}
          sub={gaps.length ? gaps.map((g) => ENTERED[g.key].label).join(', ') : undefined} />
        {trust ? (
          <>
            {gaps.length ? <Text style={st.trust}>Missing costs make profit look better than it is; missing prices make it look worse.</Text> : null}
            {d.entered.filter((e) => e.total > 0).map((e, i, all) => {
              const meta = ENTERED[e.key];
              const full = e.done >= e.total;
              const go = !full && meta.go ? () => router.push(meta.go!) : undefined;
              return (
                <IconRow key={e.key} icon={meta.icon} tone={full ? 'green' : 'amber'} title={meta.label} last={i === all.length - 1}
                  sub={full ? `All ${e.total} ${meta.unit}` : `${e.total - e.done} of ${e.total} ${meta.unit} missing${meta.hint ? ` · ${meta.hint}` : ''}`}
                  right={<View style={st.meter}><View style={{ width: `${(e.done / e.total) * 100}%`, height: 6, borderRadius: 3, backgroundColor: full ? '#1BAF7A' : '#E0A84A' }} /></View>} onPress={go} />
              );
            })}
          </>
        ) : null}
      </Card>
      {d.truncated ? <Text style={rs.empty}>Too many trips to add up in one go — pick a shorter period for exact figures.</Text> : null}
    </>
  );
}

function ActionRow({ a, against, last, onPress }: { a: ProfitAction; against: string; last: boolean; onPress: () => void }) {
  const n = a.count ?? 0;
  const amount = sar(a.amount ?? 0);
  const v: { icon: LucideIcon; tone: Tone; title: string; sub: string } =
    a.kind === 'loss_trips' ? { icon: TrendingDown, tone: 'coral', title: `${n} trip${n === 1 ? '' : 's'} lost money`, sub: `${amount} lost in total. See which ones.` }
      : a.kind === 'unpriced' ? { icon: Tag, tone: 'amber', title: `${n} trip${n === 1 ? ' has' : 's have'} no price`, sub: 'They count as zero billed. Add the price.' }
        : a.kind === 'route_price' ? { icon: RouteIcon, tone: 'amber', title: `Raise the price: ${a.name}`, sub: `${(a.pct ?? 0) < 0 ? 'It loses money' : 'It earns less than most'}. About ${amount} more a trip would match your other trips.` }
          : a.kind === 'truck_losing' ? { icon: Truck, tone: 'coral', title: `${a.name} lost money ${n} months in a row`, sub: `${amount} lost. See what it spends on.` }
            : { icon: Building2, tone: 'violet', title: `${nameOf('customers', a.name ?? '')} brings ${a.pct}% less`, sub: `${amount} less profit than ${against}.` };
  return <IconRow icon={v.icon} tone={v.tone} title={v.title} sub={v.sub} last={last} onPress={onPress} />;
}

const st = StyleSheet.create({
  lead: { fontSize: 16, color: C.ink, lineHeight: 22 },
  b: { fontWeight: '800' },
  chartTitle: { fontSize: 13.5, fontWeight: '700', color: C.ink, marginBottom: 2 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 44 },
  moreText: { fontSize: 14, fontWeight: '700', color: C.sub },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 13, gap: 10 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  tileTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  tileSub: { fontSize: 12, color: C.sub },
  tileName: { fontSize: 13.5, fontWeight: '600', color: C.ink, marginTop: 1 },
  tileValue: { fontSize: 16, fontWeight: '800', marginTop: 1 },
  trust: { fontSize: 13.5, color: C.sub, paddingTop: 10, paddingBottom: 2 },
  meter: { width: 64, height: 6, borderRadius: 3, backgroundColor: '#F1F0EC', overflow: 'hidden' },
});
