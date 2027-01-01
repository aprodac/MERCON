/**
 * The books a new Saudi transport company starts with: a chart of accounts, the accounts each
 * document posts to, and this year's months open. Without them it can't issue an invoice.
 * Only for books with no accounts at all: it never adds to, or changes, a chart already in use.
 */
import { AccountType, CashFlowCategory, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError } from '../utils/accountingEngine';
import { localDateToUtc } from '../controllers/financeReportsController';
import { setUpPayrollAccounts } from './payroll/settings';

const { Asset, Liability, Equity, Revenue, Expense } = AccountType;
const { Operating, Investing, Financing } = CashFlowCategory;

/** Payroll finds its accounts by these names (PAYROLL_ACCOUNTS in payroll/settings). */
export const STARTER_ACCOUNTS: [code: string, name: string, type: AccountType, cashFlow?: CashFlowCategory][] = [
  ['1010', 'Cash in hand', Asset],
  ['1020', 'Bank account', Asset],
  ['1100', 'Accounts receivable (customers)', Asset, Operating],
  ['1210', 'VAT on purchases (input VAT)', Asset, Operating],
  ['1310', 'Employee advances', Asset, Operating],
  ['1320', 'Advances to suppliers and carriers', Asset, Operating],
  ['1410', 'Prepaid expenses', Asset, Operating],
  ['1510', 'Vehicles', Asset, Investing],
  ['1520', 'Equipment', Asset, Investing],
  ['1590', 'Accumulated depreciation', Asset, Investing],
  ['2010', 'Accounts payable (suppliers and carriers)', Liability, Operating],
  ['2110', 'Customer advances', Liability, Operating],
  ['2210', 'VAT on sales (output VAT)', Liability, Operating],
  ['2310', 'Salaries payable', Liability, Operating],
  ['2320', 'GOSI payable', Liability, Operating],
  ['2330', 'End of service provision', Liability, Operating],
  ['2340', 'Leave provision', Liability, Operating],
  ['2510', 'Vehicle loans and leases', Liability, Financing],
  ['3010', 'Owner’s capital', Equity, Financing],
  ['3900', 'Retained earnings', Equity],
  ['4010', 'Transport and service income', Revenue],
  ['4900', 'Other income', Revenue],
  ['5010', 'Fuel', Expense],
  ['5020', 'Tolls and parking', Expense],
  ['5030', 'Driver trip pay', Expense],
  ['5040', 'Driver allowances', Expense],
  ['5050', 'Third-party carriers', Expense],
  ['5060', 'Vehicle maintenance', Expense],
  ['5070', 'Tyres', Expense],
  ['6010', 'Salaries and wages', Expense],
  ['6020', 'GOSI (company share)', Expense],
  ['6030', 'End of service benefits', Expense],
  ['6110', 'Rent', Expense],
  ['6120', 'Utilities', Expense],
  ['6130', 'Office supplies', Expense],
  ['6140', 'Insurance', Expense],
  ['6150', 'Government fees', Expense],
  ['6160', 'Bank charges', Expense],
  ['6210', 'Depreciation', Expense],
  ['6900', 'Other expenses', Expense],
];

const CATEGORY_ACCOUNT: Record<string, string> = {
  Salary: '6010', Fuel: '5010', 'Toll & Parking': '5020', Rent: '6110', Utilities: '6120', 'Office Supplies': '6130',
  Insurance: '6140', 'Vehicle Maintenance': '5060', Tyres: '5070', 'Government Fees': '6150', Bata: '5040', Other: '6900',
};

/** The twelve months of `year`, from midnight to midnight in the company's timezone. */
export function monthsOf(year: number, tz: string) {
  return Array.from({ length: 12 }, (_, m) => {
    const first = (month: number) => localDateToUtc(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10), tz, false);
    return {
      name: new Date(Date.UTC(year, m, 15)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      start_date: first(m),
      end_date: new Date(first(m + 1).getTime() - 1),
    };
  });
}

export async function createStarterBooks(userId?: string | null) {
  const made = await prisma.$transaction(async (tx) => {
    // One at a time: two clicks must not make two charts
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('starter-books'))`;
    const settings = await tx.settings.findUnique({ where: { id: 'singleton' } });
    if (!settings) throw new AccountingError('Settings not found', 'SETTINGS_NOT_CONFIGURED', 400);
    if (settings.defaultCountryCode.toUpperCase() !== 'SA') throw new AccountingError('The ready-made chart of accounts is for companies in Saudi Arabia.', 'NOT_SAUDI', 409);
    if (await tx.account.count()) throw new AccountingError('This company already has a chart of accounts.', 'BOOKS_EXIST', 409);

    await tx.account.createMany({
      data: STARTER_ACCOUNTS.map(([account_code, name, account_type, cash]) => ({ account_code, name, account_type, cash_flow_category: cash ?? null, created_by: userId ?? null })),
    });
    const id = Object.fromEntries((await tx.account.findMany({ select: { id: true, account_code: true } })).map((a) => [a.account_code, a.id]));
    await tx.bankAccount.create({ data: { accountId: id['1010'], is_cash: true, currency: settings.baseCurrency, created_by: userId ?? null } });
    await tx.settings.update({
      where: { id: 'singleton' },
      data: {
        defaultReceivableAccountId: id['1100'], defaultRevenueAccountId: id['4010'], defaultPayableAccountId: id['2010'],
        defaultCustomerAdvanceAccountId: id['2110'], defaultProviderAdvanceAccountId: id['1320'], defaultEmployeeAdvanceAccountId: id['1310'],
        defaultRetainedEarningsAccountId: id['3900'], defaultVatOutputAccountId: id['2210'], defaultVatInputAccountId: id['1210'],
        defaultDriverPayAccountId: id['5030'], defaultExpenseAccountId: id['6900'], defaultBankChargesAccountId: id['6160'],
        expenseAccountMap: Object.fromEntries(Object.entries(CATEGORY_ACCOUNT).map(([c, code]) => [c, id[code]])) as Prisma.InputJsonValue,
      },
    });

    let periods = 0;
    if (!(await tx.accountingPeriod.count())) {
      const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: settings.timezone, year: 'numeric' }).format(new Date()));
      periods = (await tx.accountingPeriod.createMany({ data: monthsOf(year, settings.timezone).map((p) => ({ ...p, created_by: userId ?? null })) })).count;
    }
    return { accounts: STARTER_ACCOUNTS.length, periods };
  }, { timeout: 30_000 });
  await setUpPayrollAccounts(userId);
  return made;
}
