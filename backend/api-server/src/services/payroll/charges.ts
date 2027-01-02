/**
 * Fines and other costs taken from a salary, at once or a part each month (SalaryCharge). The cost
 * itself is the expense; what is taken back goes to the deductions account with the payroll entry.
 * A part counts as taken when its payroll is approved (SalaryChargeTake); drafts only show it.
 */
import { loanEnds, nextMonth, payR2 } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';
import { localDay } from '../vehicleFinancials/engine';
import { employeeName, employeeSelect, lockRuns, monthName, syncLeave, type Tx } from './runs';
import { companyTz } from './salaries';

const num = (v: unknown) => Number(v ?? 0);
const day = (d: Date) => d.toISOString().slice(0, 10);
const bad = (m: string) => new AccountingError(m, 'VALIDATION_ERROR', 400);
const takenOf = (c: { takes: { amount: unknown }[] }) => payR2(c.takes.reduce((t, x) => t + num(x.amount), 0));

const withTakes = {
  employee: { select: employeeSelect },
  takes: { orderBy: { createdAt: 'asc' as const }, include: { payrollItem: { select: { run: { select: { month: true } } } } } },
};

async function rows(where: { expenseId?: string } = {}) {
  const tz = await companyTz();
  const today = localDay(new Date(), tz);
  const [charges, lastRun, draft] = await Promise.all([
    prisma.salaryCharge.findMany({ where: { ...where, employee: { deletedAt: null } }, include: withTakes, orderBy: { charge_date: 'desc' } }),
    prisma.payrollRun.findFirst({ where: { status: { not: 'Draft' } }, orderBy: { month: 'desc' }, select: { month: true } }),
    prisma.payrollRun.findFirst({ where: { status: 'Draft' }, orderBy: { month: 'asc' }, select: { month: true } }),
  ]);
  const expenses = await prisma.expense.findMany({ where: { id: { in: charges.flatMap((c) => (c.expenseId ? [c.expenseId] : [])) } }, select: { id: true, ref_id: true } });
  const month = today.slice(0, 7);
  // The next salary still open: a draft already started, or else the month after the last approved one
  const coming = lastRun && lastRun.month >= month ? nextMonth(lastRun.month) : month;
  const nextPay = draft && draft.month < coming ? draft.month : coming;
  return {
    today, next_pay: nextPay,
    charges: charges.map((c) => {
      const taken = takenOf(c);
      const remaining = c.stopped_at ? 0 : payR2(num(c.amount) - taken);
      const next = remaining > 0 ? (c.start_month > nextPay ? c.start_month : nextPay) : null;
      return {
        id: c.id, employee_id: c.employeeId, name: employeeName(c.employee), ref_id: c.employee.ref_id, job_title: c.employee.job_title, photo: c.employee.driver?.avatar_url ?? null, is_driver: !!c.employee.driverId,
        reason: c.reason, date: day(c.charge_date), amount: num(c.amount), taken, remaining, stopped: !!c.stopped_at, installment: num(c.installment), start_month: c.start_month,
        next_month: next, ends: next ? loanEnds(remaining, num(c.installment), next) : null,
        expense: expenses.find((x) => x.id === c.expenseId) ?? null,
        history: c.takes.map((t) => ({ id: t.id, amount: num(t.amount), month: t.payrollItem?.run.month ?? null })),
      };
    }).sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0)),
  };
}

export const listCharges = () => rows();

/** The expense page: whether its cost is being taken from someone, and who it would be. */
export async function chargeOfExpense(expenseId: string) {
  const e = await prisma.expense.findFirst({ where: { id: expenseId, deletedAt: null }, select: { driverId: true } });
  if (!e) throw new AccountingError('Expense not found', 'NOT_FOUND', 404);
  const [found, driver] = await Promise.all([rows({ expenseId }), e.driverId ? prisma.employee.findFirst({ where: { driverId: e.driverId, deletedAt: null }, select: { id: true } }) : null]);
  return { charge: found.charges[0] ?? null, suggested_employee_id: driver?.id ?? null, next_pay: found.next_pay };
}

/** Puts a change into the open drafts; a month that is approved keeps its pay. */
async function change<T>(employeeId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  const tz = await companyTz();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employeeId}::uuid FOR NO KEY UPDATE`;
    const runs = await lockRuns(tx, '0000-00', '9999-12');
    const value = await run(tx);
    await syncLeave(tx, runs, [employeeId], tz);
    return value;
  }, { timeout: 60_000 });
}

/** The first salary must still be open, or nothing would be taken from it. */
async function checkMonth(tx: Tx, employeeId: string, month: string) {
  const paid = await tx.payrollRun.findFirst({ where: { month, status: { not: 'Draft' }, items: { some: { employeeId, included: true } } } });
  if (paid) throw new AccountingError(`The ${monthName(month)} payroll is already approved. Choose a later month.`, 'MONTH_APPROVED', 409);
}

export interface ChargeInput { employee_id: string; expense_id?: string | null; reason: string; date: string; amount: number; installment: number; start_month: string }

export async function addCharge(b: ChargeInput, userId?: string | null) {
  if (b.installment - b.amount > 0.005) throw bad('The monthly amount is more than the whole amount');
  return change(b.employee_id, async (tx) => {
    const e = await tx.employee.findFirst({ where: { id: b.employee_id, deletedAt: null }, select: { id: true, settlement: { select: { id: true } } } });
    if (!e) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
    if (e.settlement) throw new AccountingError('This person has left and is settled, so there is no salary to take it from.', 'CONFLICT', 409);
    await checkMonth(tx, e.id, b.start_month);
    if (b.expense_id) {
      const x = await tx.expense.findFirst({ where: { id: b.expense_id, deletedAt: null }, select: { amount: true } });
      if (!x) throw new AccountingError('Expense not found', 'NOT_FOUND', 404);
      if (b.amount - num(x.amount) > 0.005) throw bad('That is more than the expense');
      if (await tx.salaryCharge.findUnique({ where: { expenseId: b.expense_id } })) throw new AccountingError('This expense is already taken from a salary.', 'CONFLICT', 409);
    }
    const value = await tx.salaryCharge.create({ data: { employeeId: e.id, expenseId: b.expense_id || null, reason: b.reason, charge_date: new Date(b.date), amount: b.amount, installment: b.installment, start_month: b.start_month, created_by: userId } });
    return value;
  });
}

const own = async (id: string) => {
  const c = await prisma.salaryCharge.findUnique({ where: { id }, select: { employeeId: true } });
  if (!c) throw new AccountingError('Charge not found', 'NOT_FOUND', 404);
  return c.employeeId;
};

/** The reason, the monthly part and the first month; what is already taken stays. */
export async function changeCharge(id: string, b: { reason: string; installment: number; start_month: string }, userId?: string | null) {
  await change(await own(id), async (tx) => {
    const c = await tx.salaryCharge.findUniqueOrThrow({ where: { id } });
    if (c.stopped_at) throw new AccountingError('This charge is stopped.', 'CONFLICT', 409);
    if (b.installment - num(c.amount) > 0.005) throw bad('The monthly amount is more than the whole amount');
    if (b.start_month !== c.start_month) await checkMonth(tx, c.employeeId, b.start_month);
    await tx.salaryCharge.update({ where: { id }, data: { ...b, updated_by: userId } });
    return null;
  });
}

/** Takes nothing more. One that was never taken from a salary is removed. */
export async function stopCharge(id: string, userId?: string | null) {
  return change(await own(id), async (tx) => {
    const c = await tx.salaryCharge.findUniqueOrThrow({ where: { id }, include: { takes: true } });
    const removed = !c.takes.length;
    if (removed) await tx.salaryCharge.delete({ where: { id } });
    else await tx.salaryCharge.update({ where: { id }, data: { stopped_at: c.stopped_at ?? new Date(), updated_by: userId } });
    return { removed };
  });
}

/** What is still to come off for one person, oldest first: a final settlement takes it. */
export async function openCharges(db: Tx | typeof prisma, employeeId: string) {
  const found = await db.salaryCharge.findMany({ where: { employeeId, stopped_at: null }, include: { takes: true }, orderBy: [{ charge_date: 'asc' }, { createdAt: 'asc' }] });
  return found.map((c) => ({ id: c.id, remaining: payR2(num(c.amount) - takenOf(c)) })).filter((c) => c.remaining > 0);
}

/** Before an expense is deleted. One already taken from someone's pay has to stay. */
export async function dropExpenseCharge(expenseId: string, userId?: string | null) {
  const c = await prisma.salaryCharge.findUnique({ where: { expenseId }, include: { takes: true } });
  if (!c) return;
  if (c.takes.length) throw new AccountingError('Part of this expense was already taken from a salary, so it can’t be deleted.', 'CONFLICT', 409);
  await stopCharge(c.id, userId);
}
