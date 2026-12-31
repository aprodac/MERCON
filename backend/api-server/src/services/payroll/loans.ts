/**
 * Loans and advances of anyone on the payroll. The money is an ordinary employee Advance (Dr employee
 * advances, Cr bank or cash); a plan says how much of it each month's salary pays back.
 */
import { loanEnds, monthEnd, nextMonth, payR2 } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';
import { recordAdvance, voidAdvance } from '../../utils/advanceEngine';
import { localDay } from '../vehicleFinancials/engine';
import { companyTz } from './salaries';
import { employeeName, employeeSelect, partyOf } from './runs';

const num = (v: unknown) => Number(v ?? 0);
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Every advance paid to someone on the payroll, open ones first. Cash for one trip is left to the trip and driver pay. */
export async function listLoans() {
  const tz = await companyTz();
  const month = localDay(new Date(), tz).slice(0, 7);
  const [people, settings] = await Promise.all([
    prisma.employee.findMany({ where: { deletedAt: null }, select: employeeSelect }),
    prisma.settings.findUnique({ where: { id: 'singleton' }, select: { defaultEmployeeAdvanceAccountId: true } }),
  ]);
  const byParty = new Map(people.map((e) => [partyOf(e), e]));
  const rows = await prisma.advance.findMany({
    where: { party_type: 'Employee', direction: 'Paid', status: { not: 'Void' }, tripId: null, party_id: { in: [...byParty.keys()] } },
    include: { loan: true, applications: { orderBy: { applied_date: 'asc' }, include: { payrollItem: { select: { run: { select: { month: true } } } } } } },
    orderBy: { advance_date: 'desc' },
  });
  const lastRun = await prisma.payrollRun.findFirst({ where: { status: { not: 'Draft' } }, orderBy: { month: 'desc' }, select: { month: true } });
  const nextPay = lastRun && lastRun.month >= month ? nextMonth(lastRun.month) : month;
  return {
    today: localDay(new Date(), tz), account_ready: !!settings?.defaultEmployeeAdvanceAccountId,
    loans: rows.map((a) => {
      const e = byParty.get(a.party_id!)!;
      const plan = a.loan ? { installment: num(a.loan.installment), start_month: a.loan.start_month } : null;
      const next = plan ? (plan.start_month > nextPay ? plan.start_month : nextPay) : null;
      const remaining = num(a.remaining_amount);
      return {
        id: a.id, ref_id: a.ref_id, employee_id: e.id, name: employeeName(e), job_title: e.job_title, photo: e.driver?.avatar_url ?? null, is_driver: !!e.driverId,
        date: localDay(a.advance_date, tz), memo: a.memo, amount: num(a.amount), remaining, paid_back: payR2(num(a.amount) - remaining), plan,
        next_month: remaining > 0 ? next : null, ends: plan && next ? loanEnds(remaining, plan.installment, next) : null,
        history: a.applications.map((x) => ({ id: x.id, date: day(x.applied_date), amount: num(x.amount), from: x.payrollItem ? 'salary' : x.driverSettlementId ? 'driver pay' : x.employeeSettlementId ? 'final settlement' : 'paid back' })),
      };
    }).sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0)),
  };
}

export interface LoanInput { employee_id: string; amount: number; date: string; payment_account_id: string; installment: number; start_month: string; memo: string | null }

export async function giveLoan(b: LoanInput, userId?: string | null) {
  const e = await prisma.employee.findFirst({ where: { id: b.employee_id, deletedAt: null }, select: employeeSelect });
  if (!e) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
  if (b.installment - b.amount > 0.005) throw new AccountingError('The monthly amount is more than the loan', 'VALIDATION_ERROR', 400);
  if (monthEnd(b.start_month) < b.date) throw new AccountingError('The first month is before the loan', 'VALIDATION_ERROR', 400);
  const bank = await prisma.bankAccount.findFirst({ where: { accountId: b.payment_account_id, deletedAt: null, isActive: true } });
  if (!bank) throw new AccountingError('Paid from must be an active bank or cash account', 'NOT_A_BANK_ACCOUNT', 400);
  return recordAdvance(
    // No name: everyone who can read the ledger sees the memo
    { party_type: 'Employee', party_id: partyOf(e), direction: 'Paid', amount: b.amount, advance_date: b.date, accountId: b.payment_account_id, memo: b.memo || `Loan to ${e.ref_id}` },
    userId,
    (tx, a) => tx.employeeLoan.create({ data: { employeeId: e.id, advanceId: a.id, installment: b.installment, start_month: b.start_month, created_by: userId } }),
  );
}

const ownLoan = async (advanceId: string) => {
  const a = await prisma.advance.findUnique({ where: { id: advanceId } });
  const e = a?.party_id && a.party_type === 'Employee' ? await prisma.employee.findFirst({ where: { deletedAt: null, OR: [{ id: a.party_id }, { driverId: a.party_id }] }, select: { id: true } }) : null;
  if (!a || !e) throw new AccountingError('Loan not found', 'NOT_FOUND', 404);
  return { a, e };
};

/** The monthly amount and first month; null takes the plan off. */
export async function savePlan(advanceId: string, plan: { installment: number; start_month: string } | null, userId?: string | null) {
  const { a, e } = await ownLoan(advanceId);
  if (!plan) return void (await prisma.employeeLoan.deleteMany({ where: { advanceId } }));
  if (plan.installment - num(a.amount) > 0.005) throw new AccountingError('The monthly amount is more than the loan', 'VALIDATION_ERROR', 400);
  await prisma.employeeLoan.upsert({ where: { advanceId }, create: { advanceId, employeeId: e.id, ...plan, created_by: userId }, update: { ...plan, updated_by: userId } });
}

/** For one entered by mistake: only while nothing is paid back. */
export async function cancelLoan(advanceId: string, userId?: string | null) {
  await ownLoan(advanceId);
  await voidAdvance(advanceId, userId);
  await prisma.employeeLoan.deleteMany({ where: { advanceId } });
}
