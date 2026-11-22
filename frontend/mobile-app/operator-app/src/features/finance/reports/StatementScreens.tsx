/**
 * The four statements, read-only, as on the web's Finance pages:
 *   /fin-pnl      Profit & loss — revenue, costs, net profit for a period
 *   /fin-balance  Balance sheet — assets = liabilities + equity at a date
 *   /fin-cash     Cash flow — where the cash came from and went
 *   /fin-trial    Trial balance — every account's debit / credit, which must agree
 */
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle } from 'lucide-react-native';
import { C } from '../../costs/formUi';
import { ListSearch } from '@/components/ListSearch';
import {
  AS_OFS, Card, Chips, GroupedLines, Heading, Line, RANGES, ReportShell, SplitBar, Summary, amt, asOfOf, rangeOf, s, sarWhole, ymdNice,
  type AsOfId, type RangeId,
} from './finReportUi';
import { finReportsApi, type TrialRow } from './finReportsApi';

const rangeParam = (v?: string): RangeId => (RANGES.some(([k]) => k === v) ? v : 'month') as RangeId;

/* ───────── Profit & loss ───────── */

export function ProfitLossScreen() {
  const p = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<RangeId>(rangeParam(p.range));
  const r = rangeOf(range);
  const q = useQuery({ queryKey: ['fin', 'pnl', r.from, r.to], queryFn: () => finReportsApi.profitAndLoss(r.from, r.to) });
  const d = q.data;
  const marginPct = d && d.total_revenue > 0 ? Math.round((d.net_profit / d.total_revenue) * 100) : null;
  return (
    <ReportShell title="Profit & loss" subtitle={`${ymdNice(r.from)} – ${ymdNice(r.to)}`} query={q} top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {d ? (
        <>
          <Summary
            kicker={`Net ${d.net_profit < 0 ? 'loss' : 'profit'} · ${r.label}`}
            big={sarWhole(d.net_profit)}
            bigTone={d.net_profit < 0 ? 'bad' : 'good'}
            note={marginPct == null ? 'No revenue posted in this period' : `${marginPct}% of revenue kept as profit`}
            stats={[
              { label: 'Revenue', value: sarWhole(d.total_revenue) },
              { label: 'Costs', value: sarWhole(d.total_expense) },
              { label: 'Margin', value: marginPct == null ? '—' : `${marginPct}%`, tone: marginPct == null ? undefined : marginPct < 0 ? 'bad' : marginPct < 10 ? 'warn' : 'good' },
            ]}
          >
            <SplitBar parts={[{ value: d.total_revenue, color: '#4CC38A' }, { value: d.total_expense, color: '#F2765F' }]} />
          </Summary>
          <Heading title="Revenue" total={d.total_revenue} />
          <Card><GroupedLines items={d.revenues} emptyText="No revenue posted in this period." /></Card>
          <Heading title="Costs" total={d.total_expense} />
          <Card><GroupedLines items={d.expenses} emptyText="No costs posted in this period." /></Card>
          <Card>
            <Line name="Revenue" value={d.total_revenue} />
            <Line name="Costs" value={-d.total_expense} />
            <Line name={d.net_profit < 0 ? 'Net loss' : 'Net profit'} value={d.net_profit} strong last tone={d.net_profit < 0 ? 'bad' : 'good'} />
          </Card>
          <Text style={s.empty}>From posted invoices, bills and expenses in the ledger — the same figures as Finance → Profit & loss on the web.</Text>
        </>
      ) : null}
    </ReportShell>
  );
}

/* ───────── Balance sheet ───────── */

export function BalanceSheetScreen() {
  const [asOf, setAsOf] = useState<AsOfId>('today');
  const date = asOfOf(asOf);
  const q = useQuery({ queryKey: ['fin', 'balance', date], queryFn: () => finReportsApi.balanceSheet(date) });
  const d = q.data;
  const banks = d?.assets.filter((a) => a.is_bank_or_cash) ?? [];
  const cash = banks.length ? banks.reduce((a, x) => a + x.amount, 0) : null;
  return (
    <ReportShell title="Balance sheet" subtitle={`As of ${ymdNice(date)}`} query={q} top={<Chips value={asOf} onChange={setAsOf} options={AS_OFS} />}>
      {d ? (
        <>
          <Summary
            kicker={`What the company owns · ${ymdNice(date)}`}
            big={sarWhole(d.total_assets)}
            note={d.is_balanced ? 'Assets = liabilities + equity ✓' : 'Out of balance — check the journal on the web'}
            stats={[
              { label: 'Cash & bank', value: cash == null ? 'Not linked' : sarWhole(cash) },
              { label: 'Owed by us', value: sarWhole(d.total_liabilities), tone: 'warn' },
              { label: 'Equity', value: sarWhole(d.total_equity), tone: d.total_equity < 0 ? 'bad' : 'good' },
            ]}
          >
            <SplitBar parts={[{ value: d.total_liabilities, color: '#F5B85A' }, { value: d.total_equity, color: '#4CC38A' }]} />
          </Summary>
          <Heading title="Assets" total={d.total_assets} />
          <Card><GroupedLines items={d.assets} emptyText="No assets on the books." /></Card>
          <Heading title="Liabilities" total={d.total_liabilities} />
          <Card><GroupedLines items={d.liabilities} emptyText="Nothing owed." /></Card>
          <Heading title="Equity" total={d.total_equity} />
          <Card><GroupedLines items={d.equity} emptyText="No equity accounts." /></Card>
          <Card>
            <Line name="Assets" value={d.total_assets} strong />
            <Line name="Liabilities + equity" value={d.total_liabilities + d.total_equity} strong last />
          </Card>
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
  return (
    <ReportShell title="Cash flow" subtitle={`${ymdNice(r.from)} – ${ymdNice(r.to)}`} query={q} top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {d ? (
        <>
          <Summary
            kicker={`Cash at the end · ${r.label}`}
            big={sarWhole(d.closing_cash)}
            note={`${d.net_change_in_cash >= 0 ? 'Up' : 'Down'} ${sarWhole(Math.abs(d.net_change_in_cash))} from ${sarWhole(d.opening_cash)} at the start`}
            bigTone={d.closing_cash < 0 ? 'bad' : undefined}
            stats={[
              { label: 'From operations', value: sarWhole(d.operating.total), tone: d.operating.total < 0 ? 'bad' : 'good' },
              { label: 'Investing', value: sarWhole(d.investing.total), tone: d.investing.total < 0 ? 'warn' : undefined },
              { label: 'Financing', value: sarWhole(d.financing.total) },
            ]}
          />
          <Heading title="Operations" total={d.operating.total} />
          <Card>
            <Line name="Net profit" value={d.operating.net_income} />
            {d.operating.adjustments.filter((a) => a.amount).map((a) => <Line key={a.account_id ?? a.name} name={a.name} code={a.account_code} value={a.amount} />)}
            <Line name="Cash from operations" value={d.operating.total} strong last />
          </Card>
          <Heading title="Investing" total={d.investing.total} />
          <Card><GroupedLines items={d.investing.items} emptyText="No trucks or equipment bought or sold." /></Card>
          <Heading title="Financing" total={d.financing.total} />
          <Card><GroupedLines items={d.financing.items} emptyText="No loans or owner money in or out." /></Card>
          <Card>
            <Line name="Cash at the start" value={d.opening_cash} />
            <Line name="Change in the period" value={d.net_change_in_cash} tone={d.net_change_in_cash < 0 ? 'bad' : 'good'} />
            <Line name="Cash at the end" value={d.closing_cash} strong last />
          </Card>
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
            note={d.is_balanced ? 'Every entry has both sides — the books agree.' : `Off by ${amt(Math.abs(d.total_debit - d.total_credit))} — check the journal on the web.`}
            stats={[{ label: 'Total debit', value: sarWhole(d.total_debit) }, { label: 'Total credit', value: sarWhole(d.total_credit) }]}
          />
          <ListSearch value={search} onChangeText={setSearch} placeholder="Search account name or code" />
          {groups.map(([type, rows]) => (
            <View key={type} style={{ gap: 8 }}>
              <Heading title={TYPE_LABEL[type] ?? type} />
              <Card>
                {rows.map((r, i) => (
                  <Line key={r.account_id} name={r.name} code={r.account_code} last={i === rows.length - 1}
                    sub={`Dr ${amt(r.debit)} · Cr ${amt(r.credit)}`} value={r.balance} tone={r.balance < 0 ? 'bad' : undefined} />
                ))}
              </Card>
            </View>
          ))}
          {!groups.length ? <Text style={s.empty}>{search ? 'No account matches.' : 'No posted entries yet.'}</Text> : null}
          <Card>
            <Line name="Total debit" value={d.total_debit} strong />
            <Line name="Total credit" value={d.total_credit} strong last />
          </Card>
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
