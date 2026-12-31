import { describe, expect, it } from 'vitest';
import type { TrialBalanceData, TrialBalanceItem } from '@/services/financeService';
import { groupTrialBalance, periodDates, sortPeriods, trialBalanceRows, trialBalanceTypeTotals } from './trialBalance';

const item = (code: string, name: string, account_type: TrialBalanceItem['account_type'], debit: number, credit: number): TrialBalanceItem => ({
  account_id: `id-${code}`,
  account_code: code,
  name,
  account_type,
  debit,
  credit,
  balance: account_type === 'Asset' || account_type === 'Expense' ? debit - credit : credit - debit,
});
const report = (items: TrialBalanceItem[]): TrialBalanceData => {
  const total_debit = items.reduce((s, i) => s + i.debit, 0);
  const total_credit = items.reduce((s, i) => s + i.credit, 0);
  return { items, total_debit, total_credit, is_balanced: total_debit === total_credit };
};

const now = report([
  item('4010', 'Freight income', 'Revenue', 0, 700),
  item('1010', 'Bank', 'Asset', 900, 200),
  item('1519', 'Accumulated depreciation', 'Asset', 0, 300),
  item('5010', 'Fuel', 'Expense', 300, 0),
]);
const before = report([item('1010', 'Bank', 'Asset', 500, 100), item('5020', 'Tyres', 'Expense', 50, 0), item('4010', 'Freight income', 'Revenue', 0, 450)]);

describe('trialBalanceRows', () => {
  it('flags a balance on the other side from normal, and only that', () => {
    expect(trialBalanceRows(now).filter((r) => r.opposite).map((r) => r.item.account_code)).toEqual(['1519']);
  });

  it('gives each account its share of the type by size, whatever the side', () => {
    const rows = trialBalanceRows(now);
    expect(rows.find((r) => r.item.account_code === '1010')!.share).toBeCloseTo(70);
    expect(rows.find((r) => r.item.account_code === '1519')!.share).toBeCloseTo(30);
  });

  it('keeps accounts that only had postings in the comparison period', () => {
    const rows = trialBalanceRows(now, before);
    expect(rows.find((r) => r.item.account_code === '5020')).toMatchObject({ debit: 0, credit: 0, net: 0, compareNet: 50 });
    expect(rows.find((r) => r.item.account_code === '5010')).toMatchObject({ net: 300, compareNet: 0 });
    expect(trialBalanceRows(now)[0].compareNet).toBeNull();
  });
});

describe('grouping', () => {
  const rows = trialBalanceRows(now, before);

  it('totals match the report, and nets add up to zero when balanced', () => {
    const t = Object.values(trialBalanceTypeTotals(rows, true));
    expect(t.reduce((s, x) => s + x.debit, 0)).toBe(now.total_debit);
    expect(t.reduce((s, x) => s + x.credit, 0)).toBe(now.total_credit);
    expect(t.reduce((s, x) => s + x.net, 0)).toBe(0);
  });

  it('lists types in statement order and filters by type, side and words', () => {
    expect(groupTrialBalance(rows, {}, true).map((g) => g.type)).toEqual(['Asset', 'Revenue', 'Expense']);
    expect(groupTrialBalance(rows, { type: 'Expense' }, true)[0].rows).toHaveLength(2);
    expect(groupTrialBalance(rows, { oppositeOnly: true }, true)[0].rows).toHaveLength(1);
    expect(groupTrialBalance(rows, { search: 'income freight' }, true)[0].rows[0].item.account_code).toBe('4010');
    expect(groupTrialBalance(rows, { search: 'nothing' }, true)).toEqual([]);
  });

  it('sorts by size of balance', () => {
    expect(groupTrialBalance(rows, { type: 'Expense', sort: 'balance' }, true)[0].rows.map((r) => r.item.account_code)).toEqual(['5010', '5020']);
  });
});

describe('periods', () => {
  it('reads the calendar days of UTC and company-midnight periods alike', () => {
    const aug = { from: '2026-08-01', to: '2026-08-31' };
    expect(periodDates({ start_date: '2026-08-01T00:00:00Z', end_date: '2026-08-31T00:00:00Z' })).toEqual(aug);
    expect(periodDates({ start_date: '2026-07-31T21:00:00Z', end_date: '2026-08-31T20:59:59.999Z' })).toEqual(aug);
  });

  it('sorts newest first', () => {
    expect(sortPeriods([{ start_date: '2026-08-01' }, { start_date: '2026-10-01' }, { start_date: '2026-09-01' }]).map((p) => p.start_date)).toEqual(['2026-10-01', '2026-09-01', '2026-08-01']);
  });
});
