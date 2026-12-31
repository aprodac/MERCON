import { describe, expect, test } from 'vitest';
import { tableFromRows } from '@/utils/exportUtils';
import { ageingTable, balanceSheetTable, pnlTable, trialBalanceTable } from './reportTables';
import { buildStructuredVerticalPnl } from './pnlStructure';
import { buildBalanceSheetTree } from './bsStructure';
import { trialBalanceRows } from './trialBalance';

const last = <T,>(a: T[]) => a[a.length - 1];

describe('tableFromRows', () => {
  test('amounts are money with the currency in the heading, counts are not', () => {
    const t = tableFromRows('MERCON customer accounts', ['Name', 'Balance', 'Total trips', 'Created', 'Status'], [['A', '1,234.50', 3, '2026-12-01', 'Active'], ['TOTAL', 1234.5, 3, '', '']]);
    expect(t.title).toBe('Customer accounts');
    expect(t.columns.map((c) => [c.label, c.kind])).toEqual([['Name', 'text'], ['Balance (SAR)', 'money'], ['Total trips', 'number'], ['Created', 'date'], ['Status', 'text']]);
    expect(t.rows[0].cells).toEqual(['A', 1234.5, 3, '2026-12-01', 'Active']);
    expect(t.rows[1]).toEqual({ cells: ['TOTAL', 1234.5, 3, null, null], style: 'total' });
  });
  test('money handed over as text keeps its sign; a phone number is left alone', () => {
    const t = tableFromRows('x', ['Amount (SAR)', 'Phone'], [['(20.00)', '0501234567'], ['-5.00', '']]);
    expect(t.rows.map((r) => r.cells)).toEqual([[-20, '0501234567'], [-5, null]]);
  });
});

test('ageing adds up', () => {
  const row = { party_id: '1', party_name: 'iMile', current: 100, days_1_30: 50, days_31_60: 0, days_61_90: 0, days_90_plus: 25, total: 175 };
  const t = ageingTable([row, { ...row, party_id: '2', party_name: 'JD' }], { title: 'Receivables Ageing', party: 'Customer', subtitle: '', currency: 'SAR' });
  expect(last(t.rows).cells).toEqual(['Total', 200, 100, 0, 0, 50, 350]);
});

const item = (account_code: string, name: string, amount: number, extra = {}) => ({ account_id: account_code, account_code, name, amount, ...extra }) as any;

test('profit and loss ends on the net profit, with the comparison beside it', () => {
  const revenues = [item('4010', 'Freight income', 1000)];
  const expenses = [item('5010', 'Driver trip pay', 300), item('6010', 'Office rent', 200)];
  const v = buildStructuredVerticalPnl(revenues, expenses, {}, { prev: { revenues: [item('4010', 'Freight income', 400)], expenses: [] } });
  const t = pnlTable(v, { subtitle: 'December', currency: 'SAR', extra: [{ key: 'prev', label: 'November' }] });
  expect(t.columns.map((c) => c.label)).toEqual(['Account', 'Amount (SAR)', 'November']);
  expect(last(t.rows)).toEqual({ cells: ['Net profit', 500, 400], style: 'total' });
  const m = pnlTable(v, { subtitle: '', currency: 'SAR', extra: [{ key: 'prev', label: 'Nov 2026' }], monthly: true });
  expect(last(m.rows).cells).toEqual(['Net profit', 400, 500]);
  for (const r of [...t.rows, ...m.rows]) if (r.style !== 'section') expect(r.cells).toHaveLength(3);
});

test('balance sheet: both sides are printed and agree with the page', () => {
  const data = { assets: [item('1010', 'Cash', 700)], liabilities: [item('2010', 'Payables', 300)], equity: [item('3010', 'Capital', 400)], total_assets: 700, total_liabilities: 300, total_equity: 400 } as any;
  const tree = buildBalanceSheetTree(data, null, { overrides: {}, keepZero: false } as any);
  const t = balanceSheetTable(tree, { subtitle: '', asOf: '31 Dec 2026', currency: 'SAR' });
  const total = (label: string) => t.rows.find((r) => r.style === 'total' && String(r.cells[0]).toLowerCase() === label)?.cells[1];
  expect(total('total assets')).toBe(700);
  expect(total('total liabilities and equity')).toBe(700);
});

test('trial balance: total debit equals total credit', () => {
  const data = { items: [{ account_id: 'a', account_code: '1010', name: 'Cash', account_type: 'Asset', debit: 500, credit: 0, balance: 500 }, { account_id: 'b', account_code: '4010', name: 'Income', account_type: 'Revenue', debit: 0, credit: 500, balance: 500 }], total_debit: 500, total_credit: 500, is_balanced: true } as any;
  const rows = trialBalanceRows(data, null);
  const t = trialBalanceTable(rows, { subtitle: '', currency: 'SAR' });
  expect(rows).toHaveLength(2);
  expect(last(t.rows).cells.slice(2, 4)).toEqual([500, 500]);
});
