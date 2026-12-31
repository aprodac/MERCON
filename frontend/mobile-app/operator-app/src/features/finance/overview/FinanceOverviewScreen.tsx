/**
 * Route: /finance?range=month. The company's money on one page, for owners: what there is today, what is
 * owed both ways, what to do about it, and whether the work makes money. Same figures as the web's /finance
 * (GET /finance/dashboard and /finance/dashboard/profit); every figure opens the page it comes from.
 */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  Banknote, Building2, CheckCircle2, ChevronDown, ChevronUp, FileClock, FilePenLine, HandCoins, Landmark, PackageCheck, ReceiptText, Route as RouteIcon, Scale,
  ShieldAlert, Siren, Tag, TrendingDown, Truck, UserRound, Wallet, type LucideIcon,
} from 'lucide-react-native';
import { financeTodo, profitSplit, type FinanceDashboard, type FinancePeriod, type FinanceTodo, type ProfitAction, type ProfitGroup, type ProfitOverview } from '@mercon/shared-types';
import { api } from '@mercon/mobile-shared/lib/api';
import { C, type Tone } from '../../costs/formUi';
import { BAD, Delta, EarnLose, GOOD, IconRow, PeriodPicker, WARN, nameOf, periodText, sar, signed } from '../../profit/profitUi';
import { tap } from '../../trips/create/components/ui';
import { AGE, SegmentedBar, ThinSegments } from '../reports/finCharts';
import { Card, Heading, RANGES, ReportShell, rangeOf, s as rs, type RangeId } from '../reports/finReportUi';
import { BilledKept, CashLine, DebtorRow, Foot, HUE, MoneyCard, OutlookSteps } from './OverviewParts';

const getToday = async (): Promise<FinanceDashboard> => (await api.get('/finance/dashboard')).data.data;
const getProfit = async (r: FinancePeriod): Promise<ProfitOverview> =>
  (await api.get('/finance/dashboard/profit', { params: { startDate: r.from, endDate: r.to }, timeout: 60_000 })).data.data;

const TOP = 4;

export default function FinanceOverviewScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<RangeId>(RANGES.find(([r]) => r === params.range)?.[0] ?? 'month');
  const r = rangeOf(range);
  const money = useQuery({ queryKey: ['finance-overview', 'today'], queryFn: getToday });
  const profit = useQuery({ queryKey: ['finance-overview', 'profit', r.from, r.to], queryFn: () => getProfit(r), placeholderData: (prev) => prev });
  const go = (to: Href) => router.push(to);
  const d = money.data;
  const p = profit.data;
  const query = { ...money, isRefetching: money.isRefetching && !money.isLoading, refetch: () => Promise.all([money.refetch(), profit.refetch()]) };

  return (
    <ReportShell hub title="Finance overview" query={query}>
      {d ? (
        <>
          <MoneyToday d={d} go={go} />
          <Heading title="What needs you" />
          <Todo list={financeTodo(d.todo, p?.actions ?? [])} range={range} go={go} />

          <View style={st.head}>
            <Text style={rs.headingText}>Profit</Text>
            <PeriodPicker value={range} onChange={setRange} />
          </View>
          {p ? <View style={profit.isPlaceholderData ? { opacity: 0.5 } : null}><Profit p={p} /></View> : <Waiting q={profit} />}

          <Heading title="Next 30 days" />
          <View style={rs.hero}>
            {d.outlook ? (
              <>
                <OutlookSteps o={d.outlook} />
                <Text style={[st.small, { marginTop: 10 }]}>
                  {d.outlook.late_customers > 0 ? `Another ${signed(d.outlook.late_customers)} is already late from customers. It is not counted, as it may not come.` : 'If customers pay on their due date.'}
                  {' Salaries, fuel, rent and VAT not yet entered as bills are not counted, so expect less.'}
                </Text>
              </>
            ) : <Text style={rs.empty}>Add a bank or cash account to see this.</Text>}
          </View>
          <Card>
            <IconRow last icon={Landmark} tone="violet" title={d.vat.net >= 0 ? 'VAT to pay' : 'VAT to get back'} sub="This quarter so far, not in the figures above"
              right={<Text style={st.value}>{signed(Math.abs(d.vat.net))}</Text>} onPress={() => go('/fin-vat')} />
          </Card>

          <Heading title="Who owes you most" />
          <Card>
            {d.receivable.top.length ? d.receivable.top.map((x, i, all) => (
              <DebtorRow key={x.id} d={x} max={Math.max(1, ...all.map((t) => t.total))} last={i === all.length - 1} onPress={() => go({ pathname: '/customer-details', params: { id: x.id } })} />
            )) : <Text style={rs.empty}>Nobody owes you anything.</Text>}
          </Card>

          {p?.summary.trips ? <><Heading title="Who earns, who loses" /><Earners p={p} range={range} go={go} /></> : null}
        </>
      ) : null}
    </ReportShell>
  );
}

type Go = (to: Href) => void;

function Waiting({ q }: { q: { isError: boolean; refetch: () => unknown } }) {
  return (
    <View style={[rs.hero, rs.center, { gap: 10 }]}>
      {q.isError ? (
        <><Text style={rs.errText}>Couldn’t load the profit.</Text><TouchableOpacity style={rs.retry} onPress={() => q.refetch()}><Text style={rs.retryText}>Try again</Text></TouchableOpacity></>
      ) : <ActivityIndicator color={C.brand} />}
    </View>
  );
}

function MoneyToday({ d, go }: { d: FinanceDashboard; go: Go }) {
  const { cash, receivable, payable, to_bill } = d;
  return (
    <View style={st.grid}>
      <MoneyCard wide bad={(cash.total ?? 0) < 0} icon={Wallet} tone="green" label="Cash and bank" value={cash.total === null ? 'Not set up' : sar(cash.total)} onPress={() => go('/bank')}
        foot={cash.total === null ? <Foot>Add a bank or cash account</Foot> : <><Foot tone="good">{`${signed(cash.month_in)} in`}</Foot><Foot tone="bad">{`${signed(cash.month_out)} out`}</Foot><Foot>this month</Foot></>}>
        {cash.series.length > 1 ? <CashLine series={cash.series} /> : null}
      </MoneyCard>
      <MoneyCard icon={HandCoins} tone="blue" label="Owed to us" value={sar(receivable.total)} onPress={() => go('/fin-ageing?side=ar')}
        foot={receivable.overdue > 0 ? <Foot tone="bad">{`${signed(receivable.overdue)} late`}</Foot> : <Foot tone="good">Nothing late</Foot>}>
        <ThinSegments parts={receivable.buckets.map((value, i) => ({ value, color: i === 0 ? HUE.due : AGE[i] }))} />
      </MoneyCard>
      <MoneyCard icon={ReceiptText} tone="coral" label="We owe" value={sar(payable.total + payable.driver_pay)} onPress={() => go('/fin-ageing?side=ap')}
        foot={payable.overdue > 0 ? <Foot tone="bad">{`${signed(payable.overdue)} late`}</Foot> : <Foot tone="good">Nothing late</Foot>}>
        <ThinSegments parts={[{ value: payable.overdue, color: HUE.lost }, { value: payable.total - payable.overdue, color: HUE.owe }, { value: payable.driver_pay, color: HUE.drivers }]} />
      </MoneyCard>
      <MoneyCard wide icon={PackageCheck} tone="amber" label="Not billed yet" value={sar(to_bill.amount)} onPress={() => go(to_bill.trips ? '/invoice-create' : '/invoices')}
        foot={<Foot>{to_bill.trips ? `${to_bill.trips} finished trip${to_bill.trips === 1 ? '' : 's'} for ${to_bill.customers} customer${to_bill.customers === 1 ? '' : 's'}` : 'Every finished trip is billed'}</Foot>} />
    </View>
  );
}

const ENTERED: Record<ProfitOverview['entered'][number]['key'], string> = { price: 'trip prices', driver_pay: 'driver trip pay', fuel: 'fuel', salary: 'driver salaries', truck_costs: 'truck insurance and price' };
const PART_COLOR: Record<string, string> = { expenses: '#eb6834', other: '#eda100', driver_pay: '#2a78d6', hired: '#6250d6' };

function Profit({ p }: { p: ProfitOverview }) {
  const m = p.summary;
  const sp = profitSplit(m);
  const kept = m.after_all_costs;
  const gaps = p.entered.filter((e) => e.done < e.total);
  return (
    <View style={rs.hero}>
      {m.trips ? (
        <>
          <Text style={rs.kicker}>{sp.noCosts ? 'Billed' : kept < 0 ? 'Lost after every cost' : 'Kept after every cost'}</Text>
          <Text style={[rs.big, { color: sp.noCosts ? C.ink : kept < 0 ? BAD : GOOD }]} numberOfLines={1} adjustsFontSizeToFit>{sar(sp.noCosts ? m.revenue : kept)}</Text>
          {sp.noCosts ? <Text style={[rs.note, { color: WARN, fontWeight: '700' }]}>No costs entered yet, so there is no profit to show.</Text> : (
            <>
              <View style={{ marginTop: 6 }}><Delta now={kept} before={p.previous?.after_all_costs ?? null} against={periodText(p.compared_with)} /></View>
              <Text style={st.lead}>{sp.keptPct !== null && sp.keptPct >= 0 ? <>Of every <Text style={st.b}>SAR 100</Text> you bill, you keep <Text style={[st.b, { color: GOOD }]}>{`SAR ${sp.keptPct}`}</Text></> : 'You spent more than you billed'}</Text>
              <SegmentedBar hideEmpty parts={[{ key: 'kept', label: 'Kept', value: Math.max(0, kept), color: HUE.kept }, ...sp.parts.map((x) => ({ ...x, color: PART_COLOR[x.key] }))]} />
            </>
          )}
        </>
      ) : <Text style={rs.empty}>No finished trips in this period.</Text>}
      {p.months.some((x) => x.revenue || x.after_all_costs) ? (
        <View style={st.months}>
          <Text style={st.chartTitle}>Last 6 months</Text>
          <BilledKept months={p.months} />
        </View>
      ) : null}
      {gaps.length && m.trips ? (
        <View style={st.gap}><ShieldAlert size={16} color={WARN} /><Text style={[st.small, { flex: 1 }]}>{`Not fully entered: ${gaps.map((g) => ENTERED[g.key]).join(', ')}. The real profit may differ.`}</Text></View>
      ) : null}
    </View>
  );
}

const n = (c: number, one: string) => `${c} ${one}${c === 1 ? '' : 's'}`;

/** What a thing to do says, and the page that settles it. */
function todoRow(t: FinanceTodo | ProfitAction, range: RangeId): { icon: LucideIcon; tone: Tone; title: string; sub: string; to: Href; amount?: number } {
  const c = t.count ?? 0;
  const detail = (by: ProfitGroup): Href => ({ pathname: '/profit-detail', params: { by, id: t.kind === 'route_price' || t.kind === 'truck_losing' || t.kind === 'customer_drop' ? t.id ?? '' : '', range } });
  switch (t.kind) {
    case 'cash_short': return { icon: Siren, tone: 'coral', title: 'Cash may run out in 30 days', sub: 'You owe more than you have and expect', to: '/fin-ageing?side=ap', amount: t.amount };
    case 'collect': return { icon: HandCoins, tone: 'coral', title: `Collect ${n(c, 'late invoice')}`, sub: 'Customers are past their due date', to: '/fin-ageing?side=ar', amount: t.amount };
    case 'pay_bills': return { icon: ReceiptText, tone: 'coral', title: `Pay ${n(c, 'late bill')}`, sub: 'Suppliers are waiting', to: '/bills', amount: t.amount };
    case 'bills_soon': return { icon: FileClock, tone: 'amber', title: `${n(c, 'bill')} due this week`, sub: 'Keep the money ready', to: '/bills', amount: t.amount };
    case 'to_bill': return { icon: FilePenLine, tone: 'blue', title: `Bill ${n(c, 'finished trip')}`, sub: 'Work done, no invoice yet', to: '/invoice-create', amount: t.amount };
    case 'missing_price': case 'unpriced': return { icon: Tag, tone: 'amber', title: `${n(c, 'finished trip')} without a price`, sub: 'Cannot be billed until priced', to: '/unpriced-trips' };
    case 'approve_invoices': return { icon: FilePenLine, tone: 'violet', title: `Approve ${n(c, 'draft invoice')}`, sub: 'Not sent to the customer yet', to: '/invoices', amount: t.amount };
    case 'approve_bills': return { icon: ReceiptText, tone: 'violet', title: `Approve ${n(c, 'draft bill')}`, sub: 'Not in the books yet', to: '/bills', amount: t.amount };
    case 'pay_drivers': return { icon: Banknote, tone: 'amber', title: `Pay ${n(c, 'driver')}`, sub: 'Trip pay not settled yet', to: '/driver-pay', amount: t.amount };
    case 'reconcile': return { icon: Scale, tone: 'gray', title: `Check ${n(c, 'bank account')}`, sub: 'Match it to the bank statement, on the web', to: '/bank' };
    case 'loss_trips': return { icon: TrendingDown, tone: 'coral', title: `${n(c, 'trip')} lost money`, sub: 'They cost more than you billed', to: { pathname: '/profit', params: { tab: 'trips', only: 'loss', range } }, amount: t.amount };
    case 'truck_losing': return { icon: Truck, tone: 'coral', title: `${t.name} lost money`, sub: `${c} months in a row`, to: detail('trucks'), amount: t.amount };
    case 'route_price': return { icon: RouteIcon, tone: 'blue', title: `Low price: ${t.name}`, sub: `About ${sar(t.amount ?? 0)} more a trip would match your other trips`, to: detail('routes') };
    case 'customer_drop': return { icon: Building2, tone: 'amber', title: `${nameOf('customers', t.name ?? '')} brings ${t.pct}% less`, sub: 'Less profit than the period before', to: detail('customers'), amount: t.amount };
  }
}

function Todo({ list, range, go }: { list: (FinanceTodo | ProfitAction)[]; range: RangeId; go: Go }) {
  const [all, setAll] = useState(false);
  if (!list.length) return <Card><IconRow last icon={CheckCircle2} tone="green" title="Nothing is waiting" sub="No late money, no unbilled trips, no losses." /></Card>;
  const shown = all ? list : list.slice(0, TOP);
  const more = list.length > TOP;
  return (
    <Card>
      {shown.map((t, i) => {
        const v = todoRow(t, range);
        return (
          <IconRow key={`${t.kind}${'id' in t ? t.id : ''}`} icon={v.icon} tone={v.tone} title={v.title} sub={v.sub} last={!more && i === shown.length - 1} onPress={() => go(v.to)}
            right={v.amount ? <Text style={[st.value, v.tone === 'coral' && { color: BAD }]}>{signed(v.amount)}</Text> : null} />
        );
      })}
      {more ? (
        <TouchableOpacity style={st.more} onPress={() => { tap(); setAll((x) => !x); }} accessibilityRole="button">
          <Text style={st.moreText}>{all ? 'Show less' : `${list.length - TOP} more`}</Text>
          {all ? <ChevronUp size={16} color={C.sub} /> : <ChevronDown size={16} color={C.sub} />}
        </TouchableOpacity>
      ) : null}
    </Card>
  );
}

const GROUPS: { key: ProfitGroup; title: string; icon: LucideIcon }[] = [
  { key: 'customers', title: 'Customers', icon: Building2 }, { key: 'trucks', title: 'Trucks', icon: Truck }, { key: 'routes', title: 'Routes', icon: RouteIcon }, { key: 'drivers', title: 'Drivers', icon: UserRound },
];

function Earners({ p, range, go }: { p: ProfitOverview; range: RangeId; go: Go }) {
  return (
    <View style={st.grid}>
      {GROUPS.map(({ key, title, icon: Icon }) => {
        const g = p.groups[key];
        const best = g.best ?? null;
        const worst = g.worst && g.worst.profit < 0 ? g.worst : null;
        return (
          <TouchableOpacity key={key} style={st.tile} activeOpacity={0.8} onPress={() => { tap(); go({ pathname: '/profit', params: { tab: key, range } }); }} accessibilityRole="button" accessibilityLabel={`${title}: ${g.earning} earning, ${g.losing} losing`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Icon size={16} color={C.ink} strokeWidth={2.3} /><Text style={st.tileTitle}>{title}</Text></View>
            <EarnLose earning={g.earning} losing={g.losing} />
            {[best && { x: best, label: 'Earns most' }, worst && { x: worst, label: 'Loses most' }].map((row) => row ? (
              <View key={row.label}>
                <Text style={st.small}>{row.label}</Text>
                <Text style={st.tileName} numberOfLines={1}>{nameOf(key, row.x.name)}</Text>
                <Text style={[st.value, { color: row.x.profit < 0 ? BAD : GOOD }]}>{signed(row.x.profit)}</Text>
              </View>
            ) : null)}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 6, marginTop: 4 },
  lead: { fontSize: 15.5, color: C.ink, marginTop: 16, marginBottom: 10 },
  b: { fontWeight: '800' },
  months: { marginTop: 18, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  chartTitle: { fontSize: 13.5, fontWeight: '700', color: C.sub, marginBottom: 2 },
  gap: { flexDirection: 'row', gap: 8, marginTop: 14, alignItems: 'flex-start' },
  small: { fontSize: 12.5, lineHeight: 18, color: C.sub },
  value: { fontSize: 15, fontWeight: '800', color: C.ink },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 44 },
  moreText: { fontSize: 14, fontWeight: '700', color: C.sub },
  tile: { width: '48%', flexGrow: 1, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 13, gap: 10 },
  tileTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  tileName: { fontSize: 13.5, fontWeight: '600', color: C.ink },
});
