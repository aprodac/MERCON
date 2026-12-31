/** The monthly pay arithmetic and the entry it posts (packages/shared-types/src/payroll.ts). Run: npm run test:payroll */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GOSI_RATES, computePay, payrollPosting, type PayInputs, type PayPackage, type PayRules } from '@mercon/shared-types';

const rules: PayRules = { gosi_rates: DEFAULT_GOSI_RATES, gosi_wage_cap: 45000, day_basis: '30', hours_per_day: 8, overtime_percent: 50 };
const pack = (p: Partial<PayPackage> = {}): PayPackage => ({ base_salary: 2400, allowances: 600, housing_allowance: 400, transport_allowance: 100, food_allowance: 0, fixed_deduction: 0, effective_from: '2026-01-01', effective_to: null, ...p });
const none: PayInputs = { overtime_hours: 0, bonus: 0, absent_days: 0, other_deduction: 0, advance_recovery: 0 };
const pay = (o: Partial<Parameters<typeof computePay>[0]> = {}) => computePay({ month: '2026-12', joining_date: null, leaving_date: null, gosi_type: 'Expat', packages: [pack()], inputs: none, rules, ...o });

test('a whole month is a whole salary in 28, 30 and 31 days, on either day basis', () => {
  for (const month of ['2026-02', '2026-11', '2026-12']) for (const day_basis of ['30', 'calendar'] as const) {
    const r = pay({ month, rules: { ...rules, day_basis } });
    assert.deepEqual([r.base_salary, r.housing_allowance, r.transport_allowance, r.other_allowance, r.gross, r.net], [2400, 400, 100, 100, 3000, 3000]);
  }
});

test('expatriates: the company pays 2% of basic + housing, nothing comes off the salary', () => {
  const r = pay();
  assert.deepEqual([r.gosi_employee, r.gosi_employer], [0, 56]);
});

test('Saudis pay their share; the wage is capped; “not in GOSI” pays none', () => {
  const r = pay({ gosi_type: 'SaudiOld' });
  assert.deepEqual([r.gosi_employee, r.gosi_employer, r.net], [273, 329, 2727]);
  const top = pay({ gosi_type: 'SaudiNew', packages: [pack({ base_salary: 60000 })] });
  assert.deepEqual([top.gosi_employee, top.gosi_employer], [4837.5, 5737.5]);
  assert.equal(pay({ gosi_type: 'None' }).gosi_employer, 0);
  assert.equal(pay({ rules: { ...rules, gosi_wage_cap: 0 } }).gosi_employer, 56); // 0 = no limit
});

test('joining on the 16th of December pays 16 of 30 days; outside the month pays nothing', () => {
  const r = pay({ joining_date: '2026-12-16' });
  assert.deepEqual([r.days_paid, r.base_salary, r.gross], [16, 1280, 1600]);
  assert.equal(pay({ joining_date: '2026-12-16', rules: { ...rules, day_basis: 'calendar' } }).base_salary, 1238.71);
  assert.equal(pay({ leaving_date: '2026-11-30' }).days_paid, 0);
  assert.equal(pay({ packages: [] }).days_paid, 0);
});

test('a raise in the middle of the month pays each part at its own salary', () => {
  const r = pay({ month: '2026-11', packages: [pack({ effective_to: '2026-11-15' }), pack({ base_salary: 3000, effective_from: '2026-11-16' })] });
  assert.equal(r.base_salary, 2700);
  assert.equal(r.gross, 3300);
});

test('overtime is the hourly wage plus half the basic hour; absence is a thirtieth of the month a day', () => {
  // 3000 / 240 = 12.50 an hour + 2400 / 240 × 50% = 5.00
  assert.equal(pay({ inputs: { ...none, overtime_hours: 10 } }).overtime_amount, 175);
  const r = pay({ inputs: { ...none, absent_days: 2, bonus: 50 } });
  assert.deepEqual([r.absence_amount, r.gross], [200, 2850]);
  assert.equal(pay({ inputs: { ...none, absent_days: 31 } }).gross, 0); // never below zero
});

test('deductions come off the net, not the gross', () => {
  const r = pay({ packages: [pack({ fixed_deduction: 100 })], inputs: { ...none, other_deduction: 50, advance_recovery: 500 } });
  assert.deepEqual([r.gross, r.net], [3000, 2350]);
});

const accounts = { salaryExpense: 'exp', driverExpense: 'drv', salaryPayable: 'pay', gosiExpense: 'gexp', gosiPayable: 'gpay', deduction: null as string | null };
test('the entry balances, splits drivers, and reduces the cost by deductions unless they have an account', () => {
  const people = [
    { driver: true, gross: 3000, net: 2350, gosi_employee: 0, gosi_employer: 56, deductions: 150 },
    { driver: false, gross: 8000.1, net: 7220.1, gosi_employee: 780, gosi_employer: 940, deductions: 0 },
  ];
  const advances = [{ accountId: 'adv', amount: 300 }, { accountId: 'adv', amount: 200 }];
  for (const deduction of [null, 'ded']) {
    const lines = payrollPosting({ label: 'December 2026', people, advances, accounts: { ...accounts, deduction } });
    const total = (k: 'debit' | 'credit') => Math.round(lines.reduce((t, l) => t + l[k], 0) * 100);
    assert.equal(total('debit'), total('credit'));
    const by = Object.fromEntries(lines.map((l) => [l.accountId, l.debit || -l.credit]));
    assert.deepEqual(by, { drv: deduction ? 3000 : 2850, exp: 8000.1, gexp: 996, pay: -9570.1, gpay: -1776, adv: -500, ...(deduction ? { ded: -150 } : {}) });
  }
});
