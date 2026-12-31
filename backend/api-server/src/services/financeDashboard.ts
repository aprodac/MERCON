/**
 * The finance dashboard (web /finance, operator app /finance): what an owner asks about money today —
 * how much there is, who owes us, what we owe, what is not billed yet, and what to do about it.
 * Every figure is the one its own page shows (bank accounts, ageing, ready to bill, driver pay, VAT).
 * Profit for a period comes beside it, from reports/profitPage.
 */
import type { FinanceDashboard, FinanceTodo, FinanceUnpaid } from '@mercon/shared-types';
import { prisma } from '../db';
import { computeAPAgeing, computeARAgeing, parseAsOfDate, type AgeingBillDetail, type AgeingBucketRow } from '../controllers/ageingReportsController';
import { enrichBankAccountsBatch } from '../controllers/bankAccountController';
import { localDateToUtc } from '../controllers/financeReportsController';
import { loadUnbilledTrips } from '../controllers/invoiceController';
import { unpaidByDriver } from '../utils/driverSettlementEngine';
import { inlineImageLink } from './inlineImages';
import { deploymentTimezone } from './sameDayTrips';
import { loadVatReturn } from './vatReturn';
import { localDay } from './vehicleFinancials/engine';

const TOP = 5;
const OUTLOOK_DAYS = 30;
const SOON_DAYS = 7;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const sum = <T>(rows: T[], f: (r: T) => number) => r2(rows.reduce((s, r) => s + f(r), 0));

/* ───────── Pure ───────── */

type Doc = Pick<AgeingBillDetail, 'due_date' | 'bill_date' | 'days_overdue' | 'balance' | 'bucket'>;
export type PartyRow = Omit<AgeingBucketRow, 'bills' | 'invoices' | 'party'> & { docs: Doc[] };

export function unpaidOf(rows: PartyRow[]): FinanceUnpaid {
  const docs = rows.flatMap((r) => r.docs);
  const late = docs.filter((d) => d.bucket !== 'current');
  const parties = rows.map((r) => ({
    id: r.party_id, name: r.party_name, logo_url: null, total: r2(r.total), overdue: r2(r.total - r.current),
    days_late: Math.max(0, ...r.docs.filter((d) => d.bucket !== 'current').map((d) => d.days_overdue)),
  }));
  return {
    total: sum(rows, (r) => r.total),
    overdue: sum(rows, (r) => r.total - r.current),
    count: docs.length,
    overdue_count: late.length,
    buckets: [sum(rows, (r) => r.current), sum(rows, (r) => r.days_1_30), sum(rows, (r) => r.days_31_60), sum(rows, (r) => r.days_61_90), sum(rows, (r) => r.days_90_plus)],
    top: parties.sort((a, b) => b.overdue - a.overdue || b.total - a.total).slice(0, TOP),
  };
}

/** Not late yet and due by that day. */
const dueBy = (rows: PartyRow[], day: string) => rows.flatMap((r) => r.docs).filter((d) => d.bucket === 'current' && (d.due_date ?? d.bill_date).slice(0, 10) <= day);

/** The next 30 days: everything we must pay (late bills too) against what customers must pay (late invoices not counted). */
export function outlookOf(cash: number | null, receivable: PartyRow[], payable: PartyRow[], driverPay: number, today: string): FinanceDashboard['outlook'] {
  if (cash === null) return null;
  const until = addDays(today, OUTLOOK_DAYS);
  const customers = sum(dueBy(receivable, until), (d) => d.balance);
  const bills = r2(sum(dueBy(payable, until), (d) => d.balance) + sum(payable, (r) => r.total - r.current));
  return { cash, customers, bills, drivers: driverPay, end: r2(cash + customers - bills - driverPay), late_customers: sum(receivable, (r) => r.total - r.current) };
}

export const billsSoon = (payable: PartyRow[], today: string) => {
  const docs = dueBy(payable, addDays(today, SOON_DAYS));
  return { count: docs.length, amount: sum(docs, (d) => d.balance) };
};

/**
 * Money in and out of the bank without moves between own accounts: an entry counts for what it changed
 * over all of them together. A voided entry and its reversal count as one, so they cancel out.
 */
export function flowOf(lines: { entry: string; debit: number; credit: number }[]): { month_in: number; month_out: number } {
  const byEntry = new Map<string, number>();
  for (const l of lines) byEntry.set(l.entry, (byEntry.get(l.entry) ?? 0) + l.debit - l.credit);
  const nets = [...byEntry.values()];
  return { month_in: sum(nets, (n) => Math.max(0, n)), month_out: sum(nets, (n) => Math.max(0, -n)) };
}

/* ───────── Database ───────── */

export async function loadFinanceDashboard(now = new Date()): Promise<FinanceDashboard> {
  const tz = await deploymentTimezone();
  const today = localDay(now, tz);
  const monthStart = `${today.slice(0, 7)}-01`;
  const quarterStart = `${today.slice(0, 4)}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const asOf = parseAsOfDate(today);

  const [accounts, ar, ap, unbilled, owedDrivers, vat, draftInvoices, draftBills] = await Promise.all([
    prisma.bankAccount.findMany({ where: { deletedAt: null }, include: { account: { select: { name: true } } } }).then(enrichBankAccountsBatch),
    computeARAgeing({ asOf, includeInvoices: true }),
    computeAPAgeing({ asOf, includeBills: true }),
    loadUnbilledTrips(),
    unpaidByDriver(prisma),
    loadVatReturn(quarterStart, today),
    prisma.invoice.aggregate({ where: { status: 'Draft' }, _count: { _all: true }, _sum: { total_amount: true } }),
    prisma.bill.aggregate({ where: { status: 'Draft' }, _count: { _all: true }, _sum: { total_amount: true } }),
  ]);
  const flow = accounts.length
    ? await prisma.journalLine.findMany({
      where: {
        accountId: { in: accounts.map((a) => a.accountId) },
        journalEntry: { status: { in: ['Posted', 'Voided'] }, entry_date: { gte: localDateToUtc(monthStart, tz, false), lte: localDateToUtc(today, tz, true) } },
      },
      select: { debit: true, credit: true, journalEntryId: true, journalEntry: { select: { reversalOfId: true } } },
    })
    : [];

  const inRows: PartyRow[] = ar.rows.map(({ invoices, ...r }) => ({ ...r, docs: invoices ?? [] }));
  const outRows: PartyRow[] = ap.rows.map(({ bills, ...r }) => ({ ...r, docs: bills ?? [] }));
  const receivable = unpaidOf(inRows);
  const payable = unpaidOf(outRows);
  const logos = await prisma.customer.findMany({ where: { id: { in: receivable.top.map((t) => t.id).filter((id) => id !== 'unknown_customer') } }, select: { id: true, logo_url: true } });
  for (const c of logos) receivable.top.find((t) => t.id === c.id)!.logo_url = inlineImageLink('customer', c.id, c.logo_url);

  const cash = accounts.length ? sum(accounts, (a) => a.book_balance) : null;
  const driverPay = sum([...owedDrivers.values()], (d) => d.amount);
  const outlook = outlookOf(cash, inRows, outRows, driverPay, today);
  const soon = billsSoon(outRows, today);
  const behind = accounts.filter((a) => a.isActive && !a.is_cash && a.unreconciled_count > 0 && (!a.last_reconciled_at || a.last_reconciled_at < lastMonthEnd));

  const todo: FinanceTodo[] = [
    { kind: 'cash_short', count: outlook && outlook.end < 0 ? 1 : 0, amount: Math.abs(outlook?.end ?? 0) },
    { kind: 'collect', count: receivable.overdue_count, amount: receivable.overdue },
    { kind: 'pay_bills', count: payable.overdue_count, amount: payable.overdue },
    { kind: 'bills_soon', ...soon },
    { kind: 'to_bill', count: unbilled.trip_count, amount: r2(unbilled.amount) },
    { kind: 'missing_price', count: unbilled.missing_amount_count, amount: 0 },
    { kind: 'approve_invoices', count: draftInvoices._count._all, amount: Number(draftInvoices._sum.total_amount ?? 0) },
    { kind: 'approve_bills', count: draftBills._count._all, amount: Number(draftBills._sum.total_amount ?? 0) },
    { kind: 'pay_drivers', count: owedDrivers.size, amount: driverPay },
    { kind: 'reconcile', count: behind.length, amount: 0 },
  ];

  return {
    today,
    cash: {
      total: cash,
      ...flowOf(flow.map((l) => ({ entry: l.journalEntry.reversalOfId ?? l.journalEntryId, debit: Number(l.debit), credit: Number(l.credit) }))),
      accounts: accounts
        .map((a) => ({ id: a.id, name: (a.is_cash ? a.account?.name : a.bank_name || a.account?.name) || 'Account', is_cash: a.is_cash, balance: a.book_balance }))
        .sort((a, b) => b.balance - a.balance),
      series: accounts.length ? accounts[0].balance_series.map((p: { date: string }, i: number) => ({ date: p.date, balance: sum(accounts, (a) => a.balance_series[i].balance) })) : [],
    },
    receivable,
    payable: { ...payable, driver_pay: driverPay, drivers: owedDrivers.size },
    to_bill: { amount: r2(unbilled.amount), trips: unbilled.trip_count, customers: unbilled.customers.filter((c) => c.trip_ids.length).length, missing_price: unbilled.missing_amount_count },
    vat: { from: quarterStart, to: today, net: vat.net_vat },
    outlook,
    todo: todo.filter((t) => t.count > 0),
  };
}
