/**
 * The four statements, read-only, as on the web's Finance pages — each opens with the chart
 * that answers it:
 *   /fin-pnl      Profit & loss — waterfall revenue → cost groups → profit; where the costs went
 *   /fin-balance  Balance sheet — what we own beside what we owe + equity, standing level
 *   /fin-cash     Cash flow — waterfall start cash → operations → investing → financing → end
 *   /fin-trial    Trial balance — every account's debit / credit, which must agree
 */
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle } from 'lucide-react-native';
import { ListSearch } from '@/components/ListSearch';
import { C } from '../../costs/formUi';
import {
  AS_OFS, Card, Chips, GroupedLines, Heading, Line, RANGES, ReportShell, Summary, amt, asOfOf, rangeOf, s, sarWhole, ymdNice,
  type AsOfId, type RangeId,
} from './finReportUi';
import { BalanceColumns, SegmentedBar, Waterfall, topParts, type Part, type Step } from './finCharts';
import { finReportsApi, type LineItem, type TrialRow } from './finReportsApi';

const rangeParam = (v?: string): RangeId => (RANGES.some(([k]) => k === v) ? v : 'month') as RangeId;

/** Accounts summed under their parent ("Trip costs", "Overheads"), largest first. */
function groupsOf(items: LineItem[]) {
  const m = new Map<string, number>();
  for (const it of items) if (it.amount) m.set(it.parent_name || it.name, (m.get(it.parent_name || it.name) ?? 0) + it.amount);
  return [...m.entries()].map(([label, value]) => ({ key: label, label, value })).sort((a, b) => b.value - a.value);
}

/* ───────── Profit & loss ───────── */

export function ProfitLossScreen() {
  const p = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<RangeId>(rangeParam(p.range));
  const r = rangeOf(range);
  const q = useQuery({ queryKey: ['fin', 'pnl', r.from, r.to], queryFn: () => finReportsApi.profitAndLoss(r.from, r.to) });
  const d = q.data;
  const marginPct = d && d.total_revenue > 0 ? Math.round((d.net_profit / d.total_revenue) * 100) : null;

  const costGroups = useMemo(() => (d ? groupsOf(d.expenses) : []), [d]);
  // Revenue, the three biggest cost groups (the rest as one step), profit.
  const steps: Step[] = useMemo(() => {
    if (!d) return [];
    const big = costGroups.slice(0, 3);
    const rest = costGroups.slice(3).reduce((a, g) => a + g.value, 0);
    return [
      { label: 'Revenue', value: d.total_revenue, kind: 'start' },
      ...big.map((g) => ({ label: g.label, value: -g.value, kind: 'delta' as const })),
      ...(rest ? [{ label: 'Other costs', value: -rest, kind: 'delta' as const }] : []),
      { label: d.net_profit < 0 ? 'Loss' : 'Profit', value: d.net_profit, kind: 'total' },
    ];
  }, [d, costGroups]);

  // Where the costs went, by account (the parts people recognise: diesel, salaries…).
  const costParts: Part[] = useMemo(() => topParts((d?.expenses ?? []).map((e) => ({ key: e.account_id ?? e.name, label: e.name, value: e.amount }))), [d]);

  return (
    <ReportShell title="Profit & loss" subtitle={`${ymdNice(r.from)} – ${ymdNice(r.to)}`} query={q} top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {d ? (
        <>
          <Summary
            kicker={`Net ${d.net_profit < 0 ? 'loss' : 'profit'} · ${r.label}`}
            big={sarWhole(d.net_profit)}
            bigTone={d.net_profit < 0 ? 'bad' : 'good'}
            note={marginPct == null ? 'No revenue posted in this period' : `Kept ${marginPct}% of every riyal earned`}
            stats={[
              { label: 'Revenue', value: amt(d.total_revenue) },
              { label: 'Costs', value: amt(d.total_expense) },
              { label: 'Margin', value: marginPct == null ? '—' : `${marginPct}%`, tone: marginPct == null ? undefined : marginPct < 0 ? 'bad' : marginPct < 10 ? 'warn' : 'good' },
            ]}
          >
            {d.total_revenue || d.total_expense ? <Waterfall steps={steps} /> : null}
          </Summary>

          {costParts.length ? (
            <Card style={{ paddingVertical: 14 }}>
              <Text style={st.cardTitle}>Where the costs went</Text>
              <SegmentedBar parts={costParts} />
            </Card>
          ) : null}

          <Heading title="Revenue" total={d.total_revenue} />
          <Card><GroupedLines items={d.revenues} emptyText="No revenue posted in this period." /></Card>
          <Heading title="Costs" total={d.total_expense} />
          <Card><GroupedLines items={d.expenses} color="#eb6834" emptyText="No costs posted in this period." /></Card>
          <Text style={s.empty}>From posted invoices, bills and expenses in the ledger — the same figures as Finance → Profit & loss on the web.</Text>
        </>
      ) : null}
    </ReportShell>
  );
}

/* ───────── Balance sheet ───────── */

/** What we own: a charcoal scale, darkest = biggest group. */
const OWN = ['#3E3C3D', '#6B6966', '#9A9893', '#CBC9C3'];

export function BalanceSheetScreen() {
  const [asOf, setAsOf] = useState<AsOfId>('today');
  const date = asOfOf(asOf);
  const q = useQuery({ queryKey: ['fin', 'balance', date], queryFn: () => finReportsApi.balanceSheet(date) });
  const d = q.data;
  const banks = d?.assets.filter((a) => a.is_bank_or_cash) ?? [];
  const cash = banks.length ? banks.reduce((a, x) => a + x.amount, 0) : null;

  // What we own: the biggest asset groups in one charcoal scale (dark = biggest); owed + equity beside it.
  const own: Part[] = useMemo(() => {
    const g = groupsOf(d?.assets ?? []).filter((x) => x.value > 0);
    const head = g.slice(0, 3).map((x, i) => ({ ...x, color: OWN[i] }));
    const rest = g.slice(3).reduce((a, x) => a + x.value, 0);
    return rest ? [...head, { key: 'other', label: 'Other assets', value: rest, color: OWN[3] }] : head;
  }, [d]);
  const owe: Part[] = d ? [
    { key: 'liab', label: 'Owed (liabilities)', value: Math.max(0, d.total_liabilities), color: '#eb6834' },
    { key: 'eq', label: 'Owners’ equity', value: Math.max(0, d.total_equity), color: '#1baf7a' },
  ] : [];

  return (
    <ReportShell title="Balance sheet" subtitle={`As of ${ymdNice(date)}`} query={q} top={<Chips value={asOf} onChange={setAsOf} options={AS_OFS} />}>
      {d ? (
        <>
          <Summary
            kicker={`What the company owns · ${ymdNice(date)}`}
            big={sarWhole(d.total_assets)}
            note={d.is_balanced ? 'Balanced: what we own = what we owe + equity' : 'Out of balance — check the journal on the web'}
            stats={[
              { label: 'Cash & bank', value: cash == null ? 'Not linked' : amt(cash) },
              { label: 'Owed', value: amt(d.total_liabilities), tone: 'warn' },
              { label: 'Equity', value: amt(d.total_equity), tone: d.total_equity < 0 ? 'bad' : 'good' },
            ]}
          >
            <BalanceColumns left={{ title: 'What we own', parts: own }} right={{ title: 'Owed + equity', parts: owe }} />
          </Summary>
          <Heading title="Assets" total={d.total_assets} />
          <Card><GroupedLines items={d.assets} emptyText="No assets on the books." /></Card>
          <Heading title="Liabilities" total={d.total_liabilities} />
          <Card><GroupedLines items={d.liabilities} color="#eb6834" emptyText="Nothing owed." /></Card>
          <Heading title="Equity" total={d.total_equity} />
          <Card><GroupedLines items={d.equity} color="#1baf7a" emptyText="No equity accounts." /></Card>
          <Balanced ok={d.is_balanced} />
        </>
      ) : null}
    </ReportShell>
  );
}

/* ───────── Cash flow ───────── */

export function CashFlowScreen() {
  const [range, setRange] = useState<RangeId>('month');
  const r = rangeOf(range);
  const q = useQuery({ queryKey: ['fin', 'cash', r.from, r.to], queryFn: () => finReportsApi.cashFlow(r.from, r.to) });
  const d = q.data;
  const steps: Step[] = d ? [
    { label: 'Start', value: d.opening_cash, kind: 'start' },
    { label: 'Operations', value: d.operating.total, kind: 'delta' },
    { label: 'Investing', value: d.investing.total, kind: 'delta' },
    { label: 'Financing', value: d.financing.total, kind: 'delta' },
    { label: 'End', value: d.closing_cash, kind: 'total' },
  ] : [];
  return (
    <ReportShell title="Cash flow" subtitle={`${ymdNice(r.from)} – ${ymdNice(r.to)}`} query={q} top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {d ? (
        <>
          <Summary
            kicker={`Cash at the end · ${r.label}`}
            big={sarWhole(d.closing_cash)}
            bigTone={d.closing_cash < 0 ? 'bad' : undefined}
            note={`${d.net_change_in_cash >= 0 ? 'Up' : 'Down'} ${amt(Math.abs(d.net_change_in_cash))} from ${amt(d.opening_cash)} at the start`}
          >
            <Waterfall steps={steps} hint="Tap a column: where the cash came from or went" />
          </Summary>
          <Heading title="Operations" total={d.operating.total} />
          <Card>
            <Line name="Net profit" value={d.operating.net_income} />
            {d.operating.adjustments.filter((a) => a.amount).map((a) => <Line key={a.account_id ?? a.name} name={a.name} code={a.account_code} value={a.amount} tone={a.amount < 0 ? 'bad' : undefined} />)}
            <Line name="Cash from operations" value={d.operating.total} strong last />
          </Card>
          <Heading title="Investing" total={d.investing.total} />
          <Card><GroupedLines items={d.investing.items} emptyText="No trucks or equipment bought or sold." /></Card>
          <Heading title="Financing" total={d.financing.total} />
          <Card><GroupedLines items={d.financing.items} emptyText="No loans or owner money in or out." /></Card>
          <Text style={s.empty}>Minus = cash out (e.g. a truck bought), plus = cash in (e.g. a loan or owner money).</Text>
        </>
      ) : null}
    </ReportShell>
  );
}

/* ───────── Trial balance ───────── */

const TYPE_ORDER = ['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'];
const TYPE_LABEL: Record<string, string> = { Asset: 'Assets', Liability: 'Liabilities', Equity: 'Equity', Revenue: 'Revenue', Expense: 'Expenses' };

export function TrialBalanceScreen() {
  const q = useQuery({ queryKey: ['fin', 'trial'], queryFn: () => finReportsApi.trialBalance() });
  const [search, setSearch] = useState('');
  const d = q.data;
  const groups = useMemo(() => {
    const t = search.trim().toLowerCase();
    const rows = (d?.items ?? []).filter((r) => (r.debit || r.credit) && (!t || `${r.account_code} ${r.name}`.toLowerCase().includes(t)));
    const by = new Map<string, TrialRow[]>();
    for (const r of rows) by.set(r.account_type, [...(by.get(r.account_type) ?? []), r]);
    return [...by.entries()].sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]));
  }, [d, search]);
  return (
    <ReportShell title="Trial balance" subtitle={d?.period_name ?? 'All posted entries'} query={q}>
      {d ? (
        <>
          <Summary
            kicker="Debits and credits"
            big={d.is_balanced ? 'Balanced' : 'Not balanced'}
            bigTone={d.is_balanced ? 'good' : 'bad'}
            note={d.is_balanced ? 'Every entry has both sides — the books agree.' : `Off by ${amt(Math.abs(d.total_debit - d.total_credit), 2)} — check the journal on the web.`}
            stats={[{ label: 'Total debit', value: amt(d.total_debit) }, { label: 'Total credit', value: amt(d.total_credit) }]}
          />
          <ListSearch value={search} onChangeText={setSearch} placeholder="Search account name or code" />
          {groups.map(([type, rows]) => (
            <View key={type} style={{ gap: 8 }}>
              <Heading title={TYPE_LABEL[type] ?? type} />
              <Card>
                {rows.map((r, i) => (
                  <Line key={r.account_id} name={r.name} code={r.account_code} last={i === rows.length - 1}
                    sub={`Debit ${amt(r.debit)} · Credit ${amt(r.credit)}`} value={r.balance} tone={r.balance < 0 ? 'bad' : undefined} />
                ))}
              </Card>
            </View>
          ))}
          {!groups.length ? <Text style={s.empty}>{search ? 'No account matches.' : 'No posted entries yet.'}</Text> : null}
        </>
      ) : null}
    </ReportShell>
  );
}

function Balanced({ ok }: { ok: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, justifyContent: 'center' }}>
      {ok ? <CheckCircle2 size={16} color={C.ok} /> : <AlertTriangle size={16} color={C.bad} />}
      <Text style={{ fontSize: 13, fontWeight: '600', color: ok ? C.ok : C.bad }}>{ok ? 'Balanced' : 'Not balanced'}</Text>
    </View>
  );
}

const st = { cardTitle: { fontSize: 15, fontWeight: '700' as const, color: C.ink, marginBottom: 12 } };
