/**
 * One person's pay for one month — the only place the arithmetic lives. The API uses it to fill and
 * approve a payroll run; the web uses it to show the result while someone types.
 *
 *   gross  = salary and allowances for the days employed + overtime + bonus − unpaid absence
 *   net    = gross − GOSI (employee) − fixed and other deductions − advance taken back
 */
export const GOSI_TYPES = ['Expat', 'SaudiNew', 'SaudiOld', 'None'] as const;
export type GosiType = (typeof GOSI_TYPES)[number];
export const GOSI_TYPE_LABEL: Record<GosiType, string> = {
  Expat: 'Expatriate',
  SaudiNew: 'Saudi, joined GOSI from 3 July 2024',
  SaudiOld: 'Saudi, joined GOSI before 3 July 2024',
  None: 'Not in GOSI',
};
export interface GosiRate { employee: number; employer: number }
export type GosiRates = Record<Exclude<GosiType, 'None'>, GosiRate>;
/**
 * Percent of basic + housing, as published for July 2026. They change (yearly for newer Saudi
 * members), so Payroll settings holds the ones in use.
 */
export const DEFAULT_GOSI_RATES: GosiRates = {
  Expat: { employee: 0, employer: 2 },
  SaudiNew: { employee: 10.75, employer: 12.75 },
  SaudiOld: { employee: 9.75, employer: 11.75 },
};

export interface PayRules {
  gosi_rates: GosiRates;
  gosi_wage_cap: number;
  /** '30': a day is a thirtieth of the month's pay; 'calendar': the month's real number of days. */
  day_basis: '30' | 'calendar';
  hours_per_day: number;
  /** Percent of the basic hourly wage added to the full hourly wage. */
  overtime_percent: number;
}

export interface PayPackage {
  base_salary: number;
  /** All allowances together; the named ones below are part of it. */
  allowances: number;
  housing_allowance: number;
  transport_allowance: number;
  food_allowance: number;
  fixed_deduction: number;
  /** Company-local days, YYYY-MM-DD. */
  effective_from: string;
  effective_to: string | null;
}

export interface PayInputs {
  overtime_hours: number;
  bonus: number;
  absent_days: number;
  /** Days of pay lost to leave, from the leave page. */
  leave_days?: number;
  other_deduction: number;
  /** This month's part of fines and charges. */
  charge_deduction?: number;
  advance_recovery: number;
}

export interface PayResult {
  days_paid: number;
  base_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  food_allowance: number;
  other_allowance: number;
  overtime_amount: number;
  absence_amount: number;
  fixed_deduction: number;
  gosi_employee: number;
  gosi_employer: number;
  gross: number;
  net: number;
}

export const payR2 = (n: number) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100;

/** Days in YYYY-MM. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;

export function computePay(p: {
  month: string;
  joining_date: string | null;
  leaving_date: string | null;
  gosi_type: string;
  packages: PayPackage[];
  inputs: PayInputs;
  rules: PayRules;
}): PayResult {
  const length = daysInMonth(p.month);
  // The package in force each day: the latest to have started
  const byDay: (PayPackage | null)[] = [];
  const ordered = [...p.packages].sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1));
  for (let d = 1; d <= length; d++) {
    const day = `${p.month}-${String(d).padStart(2, '0')}`;
    const employed = (!p.joining_date || p.joining_date <= day) && (!p.leaving_date || p.leaving_date >= day);
    byDay.push(employed ? ordered.find((k) => k.effective_from <= day && (!k.effective_to || k.effective_to >= day)) ?? null : null);
  }
  const paid = byDay.filter(Boolean).length;
  const basis = p.rules.day_basis === '30' ? 30 : length;
  // A whole month is always a whole salary, whatever its length
  const whole = paid === length;
  const weight = new Map<PayPackage, number>();
  for (const k of byDay) if (k) weight.set(k, (weight.get(k) ?? 0) + 1);
  const scale = whole ? 1 / length : 1 / Math.max(basis, paid);
  const sum = (get: (k: PayPackage) => number) => {
    let t = 0;
    for (const [k, days] of weight) t += get(k) * days * scale;
    return payR2(t);
  };
  const base = sum((k) => k.base_salary);
  const housing = sum((k) => k.housing_allowance);
  const transport = sum((k) => k.transport_allowance);
  const food = sum((k) => k.food_allowance);
  const other = Math.max(0, payR2(sum((k) => k.allowances) - housing - transport - food));
  const fixed = payR2(base + housing + transport + food + other);

  // Overtime and absence use the pay in force at the end of the month (or the last day employed)
  const last = [...byDay].reverse().find(Boolean) ?? null;
  const monthly = last ? last.base_salary + last.allowances : 0;
  const hours = Math.max(basis * p.rules.hours_per_day, 1);
  const hourly = monthly / hours + ((last?.base_salary ?? 0) / hours) * (p.rules.overtime_percent / 100);
  const overtime = payR2(hourly * p.inputs.overtime_hours);
  const onLeave = p.inputs.leave_days ?? 0;
  // Away the whole month is no pay at all, also in February on a 30-day basis
  const absence = onLeave > 0 && onLeave >= paid ? fixed : Math.min(fixed, payR2((monthly / basis) * (p.inputs.absent_days + onLeave)));

  const rate = p.gosi_type in p.rules.gosi_rates ? p.rules.gosi_rates[p.gosi_type as keyof GosiRates] : { employee: 0, employer: 0 };
  const gosiWage = Math.min(base + housing, p.rules.gosi_wage_cap || Infinity); // 0 = no limit
  const gosiEmployee = payR2((gosiWage * rate.employee) / 100);
  const gosiEmployer = payR2((gosiWage * rate.employer) / 100);

  const fixedDeduction = paid ? last!.fixed_deduction : 0;
  const gross = payR2(fixed + overtime + p.inputs.bonus - absence);
  const net = payR2(gross - gosiEmployee - fixedDeduction - p.inputs.other_deduction - (p.inputs.charge_deduction ?? 0) - p.inputs.advance_recovery);
  return {
    days_paid: whole ? basis : Math.min(paid, basis),
    base_salary: base, housing_allowance: housing, transport_allowance: transport, food_allowance: food, other_allowance: other,
    overtime_amount: overtime, absence_amount: absence, fixed_deduction: fixedDeduction,
    gosi_employee: gosiEmployee, gosi_employer: gosiEmployer, gross, net,
  };
}

export interface PayrollAccounts {
  salaryExpense: string;
  /** Drivers' salaries; the same account unless set apart. */
  driverExpense: string;
  salaryPayable: string;
  gosiExpense: string | null;
  gosiPayable: string | null;
  /** Fines and other deductions; null = they reduce the salary cost. */
  deduction: string | null;
}
export interface PayrollPostingLine { accountId: string; debit: number; credit: number; description: string }

/**
 * The entry an approved month posts. No names in it: everyone who can read the ledger would see
 * people's pay. Dr salaries + GOSI cost · Cr salaries payable, GOSI payable, advances, deductions.
 */
export function payrollPosting(p: {
  label: string;
  people: { driver: boolean; gross: number; net: number; gosi_employee: number; gosi_employer: number; deductions: number }[];
  advances: { accountId: string; amount: number }[];
  accounts: PayrollAccounts;
}): PayrollPostingLine[] {
  const { accounts: a } = p;
  const total = (rows: number[]) => payR2(rows.reduce((t, n) => t + n, 0));
  const expense = new Map<string, number>();
  for (const x of p.people) {
    const acc = x.driver ? a.driverExpense : a.salaryExpense;
    expense.set(acc, payR2((expense.get(acc) ?? 0) + x.gross - (a.deduction ? 0 : x.deductions)));
  }
  const employer = total(p.people.map((x) => x.gosi_employer));
  const gosi = total(p.people.map((x) => x.gosi_employee + x.gosi_employer));
  const deductions = total(p.people.map((x) => x.deductions));
  const advances = new Map<string, number>();
  for (const x of p.advances) advances.set(x.accountId, payR2((advances.get(x.accountId) ?? 0) + x.amount));
  const lines: PayrollPostingLine[] = [];
  const dr = (accountId: string | null, amount: number, what: string) => { if (accountId && amount > 0) lines.push({ accountId, debit: amount, credit: 0, description: `${what}: ${p.label}` }); };
  const cr = (accountId: string | null, amount: number, what: string) => { if (accountId && amount > 0) lines.push({ accountId, debit: 0, credit: amount, description: `${what}: ${p.label}` }); };
  for (const [acc, amount] of expense) dr(acc, amount, 'Salaries');
  dr(a.gosiExpense, employer, 'GOSI, company share');
  cr(a.salaryPayable, total(p.people.map((x) => x.net)), 'Salaries to pay');
  cr(a.gosiPayable, gosi, 'GOSI to pay');
  for (const [acc, amount] of advances) cr(acc, amount, 'Advances taken back');
  if (a.deduction) cr(a.deduction, deductions, 'Deductions');
  return lines;
}
