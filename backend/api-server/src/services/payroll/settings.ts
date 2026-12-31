/** Payroll settings: the ledger accounts payroll posts to, GOSI rates and how a day / an hour is worked out. */
import type { AccountType, PayrollSettings, Prisma } from '@prisma/client';
import { DEFAULT_GOSI_RATES, type GosiRates, type PayRules } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';

type Db = Prisma.TransactionClient | typeof prisma;

export const PAYROLL_ACCOUNTS = {
  salaryExpenseAccountId: { type: 'Expense', label: 'Salaries', create: 'Salaries and wages', like: /^(salar|wage|staff cost)/i, required: true },
  driverExpenseAccountId: { type: 'Expense', label: 'Drivers’ salaries', required: false },
  salaryPayableAccountId: { type: 'Liability', label: 'Salaries payable', create: 'Salaries payable', like: /(salar|wage).*(payable|accru)|accru.*(salar|wage)/i, required: true },
  gosiExpenseAccountId: { type: 'Expense', label: 'GOSI cost', create: 'GOSI (company share)', like: /gosi|social insurance/i, required: true },
  gosiPayableAccountId: { type: 'Liability', label: 'GOSI payable', create: 'GOSI payable', like: /gosi|social insurance/i, required: true },
  serviceExpenseAccountId: { type: 'Expense', label: 'End of service cost', create: 'End of service benefits', like: /end.of.service|gratuity|indemnity/i, required: false },
  serviceProvisionAccountId: { type: 'Liability', label: 'Set aside for end of service', create: 'End of service provision', like: /end.of.service|gratuity|indemnity/i, required: false },
  leaveProvisionAccountId: { type: 'Liability', label: 'Set aside for unused leave', create: 'Leave provision', like: /leave.*(provision|accru|payable)|(provision|accru).*leave/i, required: false },
  deductionAccountId: { type: null, label: 'Fines and other deductions', required: false },
} as const satisfies Record<string, { type: AccountType | null; label: string; create?: string; like?: RegExp; required: boolean }>;
export type PayrollAccountKey = keyof typeof PAYROLL_ACCOUNTS;
export const PAYROLL_ACCOUNT_KEYS = Object.keys(PAYROLL_ACCOUNTS) as PayrollAccountKey[];

export const getPayrollSettings = (db: Db = prisma): Promise<PayrollSettings> =>
  db.payrollSettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} });

export const ratesOf = (s: PayrollSettings): GosiRates => ({ ...DEFAULT_GOSI_RATES, ...((s.gosi_rates as Partial<GosiRates> | null) ?? {}) });

export const rulesOf = (s: PayrollSettings): PayRules => ({
  gosi_rates: ratesOf(s),
  gosi_wage_cap: Number(s.gosi_wage_cap),
  day_basis: s.day_basis === 'calendar' ? 'calendar' : '30',
  hours_per_day: Number(s.hours_per_day),
  overtime_percent: Number(s.overtime_percent),
});

export async function checkPayrollAccounts(db: Db, picks: Partial<Record<PayrollAccountKey, string | null>>) {
  for (const key of PAYROLL_ACCOUNT_KEYS) {
    const id = picks[key];
    if (!id) continue;
    const { type, label } = PAYROLL_ACCOUNTS[key];
    const a = await db.account.findUnique({ where: { id }, include: { bankAccount: { select: { id: true } } } });
    if (!a || (type && a.account_type !== type) || !a.is_postable || !a.isActive || a.deletedAt) {
      throw new AccountingError(`${label} must be an active, postable ${type ?? ''} account.`.replace('  ', ' '), 'VALIDATION_ERROR', 400);
    }
    if (a.bankAccount) throw new AccountingError(`${label} can’t be a bank or cash account.`, 'VALIDATION_ERROR', 400);
  }
}

/** The next free account number of this kind: ten above the highest in use. */
function nextCode(used: string[], sameType: string[], fallback: number): string {
  const numbers = sameType.filter((c) => /^\d{3,6}$/.test(c)).map(Number);
  let code = numbers.length ? Math.max(...numbers) + 10 : fallback;
  while (used.includes(String(code))) code += 10;
  return String(code);
}

/**
 * For each required account not chosen yet: use the one in the chart that is clearly it, else add
 * it. Returns what was done, so the page can say so.
 */
export async function setUpPayrollAccounts(userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const settings = await getPayrollSettings(tx);
    const company = await tx.settings.findUnique({ where: { id: 'singleton' }, select: { defaultPayableAccountId: true, defaultExpenseAccountId: true } });
    const done: { label: string; account: string; created: boolean }[] = [];
    const data: Partial<Record<PayrollAccountKey, string>> = {};
    for (const key of PAYROLL_ACCOUNT_KEYS) {
      const spec = PAYROLL_ACCOUNTS[key];
      if (!('create' in spec) || settings[key]) continue;
      const accounts = await tx.account.findMany({ include: { bankAccount: { select: { id: true } } } });
      const usable = accounts.filter((a) => a.account_type === spec.type && a.is_postable && a.isActive && !a.deletedAt && !a.bankAccount && !Object.values(data).includes(a.id));
      let account: { id: string; account_code: string; name: string } | undefined = usable.find((a) => spec.like.test(a.name));
      const created = !account;
      if (!account) {
        // Beside the account of the same kind already used, so it falls under the same heading
        const sibling = accounts.find((a) => a.id === (spec.type === 'Liability' ? company?.defaultPayableAccountId : company?.defaultExpenseAccountId));
        account = await tx.account.create({
          data: {
            account_code: nextCode(accounts.map((a) => a.account_code), accounts.filter((a) => a.account_type === spec.type).map((a) => a.account_code), spec.type === 'Liability' ? 2300 : 5300),
            // Only what is owed: costs reach the cash flow through net income, and would count twice
            name: spec.create, account_type: spec.type, cash_flow_category: spec.type === 'Liability' ? 'Operating' : null, parentId: sibling?.parentId ?? null,
            description: 'Added by HR & Payroll', created_by: userId,
          },
        });
      }
      // Without the tag, unpaid salaries would be missing from the cash flow
      else if (spec.type === 'Liability') await tx.account.updateMany({ where: { id: account.id, cash_flow_category: null }, data: { cash_flow_category: 'Operating' } });
      data[key] = account.id;
      done.push({ label: spec.label, account: `${account.account_code} ${account.name}`, created });
    }
    if (Object.keys(data).length) await tx.payrollSettings.update({ where: { id: 'singleton' }, data: { ...data, updated_by: userId } });
    return done;
  });
}
