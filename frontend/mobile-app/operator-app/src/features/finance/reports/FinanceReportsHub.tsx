/**
 * Route: /finance-reports — Finance → Financial reports. The money questions an owner asks on
 * the phone, each with today's answer on its tile, then the full statements:
 *   this month's profit · cash in the bank · customers owe us · we owe suppliers · VAT so far
 * Every tile and row opens the full report (read-only; the same figures as the web's Finance).
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft, ArrowUpRight, BarChart3, ChevronRight, Landmark, Percent, Receipt, Route as RouteIcon, Scale, Wallet, type LucideIcon,
} from 'lucide-react-native';
import { C, TONES, type Tone } from '../../costs/formUi';
import { tap } from '../../trips/create/components/ui';
import { MONO } from '../financeUi';
import { Card, ReportShell, Summary, SplitBar, asOfOf, rangeOf, s as rs, sarWhole, short } from './finReportUi';
import { finReportsApi } from './finReportsApi';

interface Item { icon: LucideIcon; tone: Tone; title: string; sub: string; route: string; params?: Record<string, string> }

const REPORTS: Item[] = [
  { icon: BarChart3, tone: 'green', title: 'Profit & loss', sub: 'Revenue, costs and profit for a period', route: '/fin-pnl' },
  { icon: Scale, tone: 'blue', title: 'Balance sheet', sub: 'What we own, owe, and the equity left', route: '/fin-balance' },
  { icon: Wallet, tone: 'violet', title: 'Cash flow', sub: 'Where the cash came from and went', route: '/fin-cash' },
  { icon: ArrowDownLeft, tone: 'coral', title: 'Who owes us', sub: 'Unpaid invoices by how late (AR ageing)', route: '/fin-ageing', params: { side: 'ar' } },
  { icon: ArrowUpRight, tone: 'amber', title: 'What we owe', sub: 'Unpaid bills by how late (AP ageing)', route: '/fin-ageing', params: { side: 'ap' } },
  { icon: Percent, tone: 'gray', title: 'VAT return', sub: 'ZATCA boxes per quarter: to pay or reclaim', route: '/fin-vat' },
  { icon: RouteIcon, tone: 'blue', title: 'Trip profit', sub: 'Every trip’s margin, losers and unpriced', route: '/fin-trip-profit' },
  { icon: Landmark, tone: 'gray', title: 'Trial balance', sub: 'Every account’s debit and credit', route: '/fin-trial' },
];

export default function FinanceReportsHub() {
  const router = useRouter();
  const month = rangeOf('month');
  const quarter = rangeOf('quarter');
  const today = asOfOf('today');
  const pnl = useQuery({ queryKey: ['fin', 'pnl', month.from, month.to], queryFn: () => finReportsApi.profitAndLoss(month.from, month.to) });
  const bs = useQuery({ queryKey: ['fin', 'balance', today], queryFn: () => finReportsApi.balanceSheet(today) });
  const ar = useQuery({ queryKey: ['fin', 'ageing', 'ar', today], queryFn: () => finReportsApi.ageing('ar', today) });
  const ap = useQuery({ queryKey: ['fin', 'ageing', 'ap', today], queryFn: () => finReportsApi.ageing('ap', today) });
  const vat = useQuery({ queryKey: ['fin', 'vat', quarter.from, quarter.to], queryFn: () => finReportsApi.vatReturn(quarter.from, quarter.to) });

  const go = (route: string, params?: Record<string, string>) => { tap(); router.push({ pathname: route as never, params }); };
  const p = pnl.data;
  const banks = bs.data?.assets.filter((a) => a.is_bank_or_cash);
  // null when no ledger account is linked to a bank account yet (Finance → Bank accounts on the web).
  const cash = banks?.length ? banks.reduce((a, x) => a + x.amount, 0) : null;
  const overdue = (x?: typeof ar.data) => (x ? x.summary.total_1_30 + x.summary.total_31_60 + x.summary.total_61_90 + x.summary.total_90_plus : 0);
  const all = { isLoading: pnl.isLoading && bs.isLoading, isRefetching: pnl.isRefetching, error: pnl.error && bs.error ? pnl.error : null, data: p ?? bs.data,
    refetch: () => { pnl.refetch(); bs.refetch(); ar.refetch(); ap.refetch(); vat.refetch(); } };

  return (
    <ReportShell title="Financial reports" subtitle="Read-only · from the ledger" query={all}>
      <TouchableOpacity activeOpacity={0.85} onPress={() => go('/fin-pnl')} accessibilityRole="button" accessibilityLabel="Open profit and loss">
        <Summary
          kicker={`${month.label} so far`}
          big={p ? sarWhole(p.net_profit) : '—'}
          bigTone={p ? (p.net_profit < 0 ? 'bad' : 'good') : undefined}
          note={p ? `${p.net_profit < 0 ? 'Loss' : 'Profit'} · ${p.total_revenue > 0 ? `${Math.round((p.net_profit / p.total_revenue) * 100)}% of revenue` : 'no revenue posted yet'}` : 'Loading…'}
          stats={[{ label: 'Revenue', value: p ? sarWhole(p.total_revenue) : '—' }, { label: 'Costs', value: p ? sarWhole(p.total_expense) : '—' }]}
        >
          {p ? <SplitBar parts={[{ value: p.total_revenue, color: '#4CC38A' }, { value: p.total_expense, color: '#F2765F' }]} /> : null}
        </Summary>
      </TouchableOpacity>

      <View style={st.tiles}>
        <Tile icon={Wallet} tone="violet" label="Cash & bank" value={cash == null ? '—' : short(cash)} sub={bs.data && cash == null ? 'No bank account linked' : 'Today'} onPress={() => go('/fin-balance')} />
        <Tile icon={ArrowDownLeft} tone="coral" label="Customers owe" value={ar.data ? short(ar.data.summary.total_outstanding) : '—'}
          sub={ar.data ? (overdue(ar.data) ? `${short(overdue(ar.data))} overdue` : 'None overdue') : ' '} bad={!!overdue(ar.data)} onPress={() => go('/fin-ageing', { side: 'ar' })} />
        <Tile icon={ArrowUpRight} tone="amber" label="We owe" value={ap.data ? short(ap.data.summary.total_outstanding) : '—'}
          sub={ap.data ? (overdue(ap.data) ? `${short(overdue(ap.data))} overdue` : 'None overdue') : ' '} bad={!!overdue(ap.data)} onPress={() => go('/fin-ageing', { side: 'ap' })} />
        <Tile icon={Receipt} tone="gray" label="VAT this quarter" value={vat.data ? short(Math.abs(vat.data.net_vat)) : '—'}
          sub={vat.data ? (vat.data.net_vat >= 0 ? 'To pay so far' : 'To reclaim so far') : ' '} onPress={() => go('/fin-vat')} />
      </View>

      <Card>
        {REPORTS.map((r, i) => {
          const t = TONES[r.tone];
          return (
            <TouchableOpacity key={r.title} style={[st.item, i < REPORTS.length - 1 && rs.lineBorder]} activeOpacity={0.7} onPress={() => go(r.route, r.params)} accessibilityRole="button" accessibilityLabel={r.title}>
              <View style={[st.icon, { backgroundColor: t.bg }]}><r.icon size={17} color={t.fg} strokeWidth={2.2} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.title}>{r.title}</Text>
                <Text style={st.sub} numberOfLines={1}>{r.sub}</Text>
              </View>
              <ChevronRight size={17} color={C.faint} />
            </TouchableOpacity>
          );
        })}
      </Card>
      <Text style={rs.empty}>Posting, bills and journal entries stay on the web. These pages only read the books.</Text>
    </ReportShell>
  );
}

function Tile({ icon: Icon, tone, label, value, sub, bad, onPress }: { icon: LucideIcon; tone: Tone; label: string; value: string; sub: string; bad?: boolean; onPress: () => void }) {
  const t = TONES[tone];
  return (
    <TouchableOpacity style={st.tile} activeOpacity={0.8} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}, ${sub}`}>
      <View style={[st.tileIcon, { backgroundColor: t.bg }]}><Icon size={15} color={t.fg} strokeWidth={2.3} /></View>
      <Text style={st.tileLabel} numberOfLines={1}>{label}</Text>
      <Text style={[st.tileValue, MONO]} numberOfLines={1} adjustsFontSizeToFit>SAR {value}</Text>
      <Text style={[st.tileSub, bad && { color: C.bad }]} numberOfLines={1}>{sub}</Text>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48.5%', flexGrow: 1, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 13, gap: 3, shadowColor: '#1F1D1E', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  tileIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  tileLabel: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  tileValue: { fontSize: 19, fontWeight: '900', color: C.ink, letterSpacing: -0.3 },
  tileSub: { fontSize: 12, fontWeight: '600', color: C.sub },
  item: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700', color: C.ink },
  sub: { fontSize: 12.5, color: C.sub, marginTop: 1 },
});
