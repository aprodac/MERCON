/**
 * The finance reports as printed tables: sections, lines, subtotals and totals, in the order the
 * statement reads. The page's figures go in as they are; nothing is worked out again here except
 * the running totals of what is printed.
 */
import type { CompanyTable } from '@/lib/companyPdf';
import type { AgeingRow } from '@/services/financeService';
import type { BalanceSheetTree } from './bsStructure';
import type { PnlClass, StructuredVerticalPnl } from './pnlStructure';
import { GL_TYPE_META, GL_TYPES, naturalAmount, type GlSummaryModel } from './glSummary';
import type { TbRow } from './trialBalance';
import { PNL_SECTION_META } from './pnlView';

type Row = CompanyTable['rows'][number];
const named = (code: string | null | undefined, name: string) => (code ? `${code}  ${name}` : name);
const sum = <T,>(rows: T[], of: (r: T) => number) => rows.reduce((a, r) => a + of(r), 0);

/** Profit and loss. `extra` are the comparison period, or one column per month. */
export function pnlTable(v: StructuredVerticalPnl, o: { subtitle: string; currency: string; extra: { key: string; label: string }[]; monthly?: boolean }): CompanyTable {
  const cols = o.extra;
  const line = (label: string, amount: number, by: Record<string, number> | undefined, style?: Row['style']): Row => ({
    cells: o.monthly ? [label, ...cols.map((c) => by?.[c.key] ?? 0), amount] : [label, amount, ...cols.map((c) => by?.[c.key] ?? 0)],
    ...(style ? { style } : {}),
  });
  const rows: Row[] = [];
  const section = (key: PnlClass) => {
    const s = v.sections[key];
    if (!s.groups.length) return;
    rows.push({ cells: [PNL_SECTION_META[key].label], style: 'section' });
    for (const g of s.groups) {
      if (g.items.length === 1) { rows.push(line(named(g.items[0].code, g.items[0].name), g.items[0].amount, g.items[0].compareAmounts)); continue; }
      rows.push(line(g.name, g.total, g.compareTotals, 'strong'));
      for (const i of g.items) rows.push(line(`–  ${named(i.code, i.name)}`, i.amount, i.compareAmounts));
    }
    rows.push(line(`Total ${PNL_SECTION_META[key].label.toLowerCase()}`, s.total, s.compareTotals, 'total'));
  };
  section('operating_income');
  section('cost_of_sales');
  rows.push(line('Gross profit', v.grossProfit, v.compareGrossProfit, 'total'));
  section('operating_expense');
  rows.push(line('Operating profit', v.operatingProfit, v.compareOperatingProfit, 'total'));
  section('other_income');
  section('non_operating_expense');
  rows.push(line(v.netProfit < 0 ? 'Net loss' : 'Net profit', v.netProfit, v.compareNetProfit, 'total'));
  const amounts = cols.map((c) => ({ label: c.label, kind: 'money' as const }));
  const total = { label: `${o.monthly ? 'Total' : 'Amount'} (${o.currency})`, kind: 'money' as const };
  return { title: 'Profit and Loss', subtitle: o.subtitle, columns: [{ label: 'Account' }, ...(o.monthly ? [...amounts, total] : [total, ...amounts])], rows };
}

export function balanceSheetTable(tree: BalanceSheetTree, o: { subtitle: string; asOf: string; compare?: string; currency: string }): CompanyTable {
  const line = (label: string, r: { amount: number; compare: number | null }, style?: Row['style']): Row => ({
    cells: [label, r.amount, ...(o.compare ? [r.compare ?? 0] : [])],
    ...(style ? { style } : {}),
  });
  const rows: Row[] = [];
  for (const s of [tree.assets, tree.liabilities, tree.equity]) {
    rows.push({ cells: [s.label], style: 'section' });
    for (const b of s.blocks) {
      if (b.label !== s.label) rows.push(line(b.label, b, 'strong'));
      for (const g of b.groups) for (const a of g.accounts) rows.push(line(`–  ${named(a.item.account_code, a.item.name)}`, a));
    }
    rows.push(line(`Total ${s.label.toLowerCase()}`, s, 'total'));
  }
  rows.push(line('Total liabilities and equity', { amount: tree.totals.liabilitiesAndEquity, compare: (tree.liabilities.compare ?? 0) + (tree.equity.compare ?? 0) }, 'total'));
  return {
    title: 'Balance Sheet',
    subtitle: o.subtitle,
    columns: [{ label: 'Account' }, { label: `${o.asOf} (${o.currency})`, kind: 'money' }, ...(o.compare ? [{ label: `${o.compare} (${o.currency})`, kind: 'money' as const }] : [])],
    rows,
  };
}

export function trialBalanceTable(rows: TbRow[], o: { subtitle: string; currency: string; compare?: string }): CompanyTable {
  const out: Row[] = [];
  const figures = (r: { debit: number; credit: number }) => [r.debit || null, r.credit || null];
  for (const t of GL_TYPES) {
    const of = rows.filter((r) => r.type === t);
    if (!of.length) continue;
    const natural = (n: number | null) => naturalAmount(n ?? 0, t);
    out.push({ cells: [GL_TYPE_META[t].label], style: 'section' });
    for (const r of of) out.push({ cells: [r.item.account_code, r.item.name, ...figures(r), natural(r.net), ...(o.compare ? [natural(r.compareNet)] : [])] });
    out.push({
      cells: [`Total ${GL_TYPE_META[t].label.toLowerCase()}`, null, sum(of, (r) => r.debit), sum(of, (r) => r.credit), natural(sum(of, (r) => r.net)), ...(o.compare ? [natural(sum(of, (r) => r.compareNet ?? 0))] : [])],
      style: 'total',
      span: 2,
    });
  }
  out.push({ cells: ['Total', null, sum(rows, (r) => r.debit), sum(rows, (r) => r.credit), null, ...(o.compare ? [null] : [])], style: 'total', span: 2 });
  return {
    title: 'Trial Balance',
    subtitle: o.subtitle,
    columns: [
      { label: 'Code', align: 'center' },
      { label: 'Account' },
      { label: `Debit (${o.currency})`, kind: 'money' },
      { label: `Credit (${o.currency})`, kind: 'money' },
      { label: `Balance (${o.currency})`, kind: 'money' },
      ...(o.compare ? [{ label: `${o.compare} (${o.currency})`, kind: 'money' as const }] : []),
    ],
    rows: out,
  };
}

const BUCKETS = [
  ['current', 'Not due'],
  ['days_1_30', '1–30 days'],
  ['days_31_60', '31–60 days'],
  ['days_61_90', '61–90 days'],
  ['days_90_plus', 'Over 90 days'],
  ['total', 'Total'],
] as const;

export function ageingTable(rows: AgeingRow[], o: { title: string; party: string; subtitle: string; currency: string }): CompanyTable {
  return {
    title: o.title,
    subtitle: o.subtitle,
    columns: [{ label: o.party }, ...BUCKETS.map(([, label]) => ({ label: `${label} (${o.currency})`, kind: 'money' as const }))],
    rows: [
      ...rows.map((r) => ({ cells: [r.party_name, ...BUCKETS.map(([k]) => r[k])] })),
      { cells: ['Total', ...BUCKETS.map(([k]) => sum(rows, (r) => r[k]))], style: 'total' as const },
    ],
  };
}

/** Every account with its opening balance, movement and closing balance. Balances are Dr − Cr. */
export function ledgerSummaryTable(model: GlSummaryModel, o: { subtitle: string; currency: string }): CompanyTable {
  const side = (n: number) => (Math.abs(n) < 0.005 ? '' : n > 0 ? 'Dr' : 'Cr');
  const line = (code: string, name: string, r: { opening: number; debit: number; credit: number; closing: number }, style?: Row['style']): Row => ({
    cells: [code, name, Math.abs(r.opening), side(r.opening), r.debit || null, r.credit || null, Math.abs(r.closing), side(r.closing)],
    ...(style ? { style } : {}),
  });
  const rows: Row[] = [];
  for (const g of model.groups) {
    rows.push({ cells: [g.meta.label], style: 'section' });
    for (const r of g.direct) rows.push(line(r.item.code, r.item.name, r));
    for (const p of g.parents) {
      rows.push(line(p.code ?? '', p.name, p, 'strong'));
      for (const r of p.accounts) rows.push(line(r.item.code, r.item.name, r));
    }
  }
  return {
    title: 'General Ledger Summary',
    subtitle: o.subtitle,
    orientation: 'portrait',
    columns: [
      { label: 'Code', align: 'center' },
      { label: 'Account' },
      { label: `Opening (${o.currency})`, kind: 'money' },
      { label: 'Dr/Cr', align: 'center' },
      { label: `Debit (${o.currency})`, kind: 'money' },
      { label: `Credit (${o.currency})`, kind: 'money' },
      { label: `Closing (${o.currency})`, kind: 'money' },
      { label: 'Dr/Cr', align: 'center' },
    ],
    rows,
  };
}
