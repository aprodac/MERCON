/**
 * End of service and final settlement.
 *
 *   Set aside   Dr end-of-service cost, salaries (leave)   Cr the two provisions
 *               the difference between what everyone has earned by a day and what the books hold
 *   Settle      Dr provisions (what they hold), then cost   Cr salaries payable, employee advances
 *   Pay         Dr salaries payable                         Cr bank / cash
 *
 * The last month's salary is not in a settlement: it is in that month's payroll, up to the last day.
 */
import { endOfService, leaveValue, monthEnd, payR2, type LeavingReason, type PayrollPostingLine } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';
import { holdingAccounts } from '../../utils/advanceEngine';
import { localDay } from '../vehicleFinancials/engine';
import { balanceOf, leavePeople, type LeavePerson } from './leave';
import { employeeName, giveBackAdvances, openAdvances, partyOf, postEntry, reverseEntry, takeBack, useAdvance, type Tx } from './runs';
import { openCharges } from './charges';
import { companyTz, salariesOf, serializePackage } from './salaries';
import { getPayrollSettings } from './settings';

export const PROVISION_SOURCE = 'PayrollProvision';
export const SETTLEMENT_SOURCE = 'EmployeeSettlement';
const num = (v: unknown) => Number(v ?? 0);
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The monthly wage in force on a day, or the last one before it. */
async function wagesOn(db: Tx | typeof prisma, people: { id: string; driverId: string | null }[], on: (id: string) => string, tz: string) {
  const all = await salariesOf(db, people);
  return new Map(people.map((e) => {
    const rows = (all.get(e.id) ?? []).map((s) => serializePackage(s, tz)); // newest first
    return [e.id, rows.find((s) => s.effective_from <= on(e.id))?.monthly_total ?? null];
  }));
}

/** What a liability account holds (credit balance) up to a day. */
async function held(db: Tx | typeof prisma, accountId: string | null, upTo?: string) {
  if (!accountId) return 0;
  const r = await db.journalLine.aggregate({ where: { accountId, journalEntry: { status: { in: ['Posted', 'Voided'] }, ...(upTo ? { entry_date: { lte: new Date(`${upTo}T23:59:59Z`) } } : {}) } }, _sum: { debit: true, credit: true } });
  return payR2(num(r._sum.credit) - num(r._sum.debit));
}

const lastDayOf = (e: LeavePerson, on: string) => { const l = day(e.leaving_date); return l && l < on ? l : on; };

/** Everyone not settled yet, with what they have earned by `on`. */
async function earnedBy(db: Tx | typeof prisma, on: string, tz: string) {
  const people = (await leavePeople(db, { settlement: null })).filter((e) => !e.joining_date || day(e.joining_date)! <= on);
  const wages = await wagesOn(db, people, (id) => lastDayOf(people.find((e) => e.id === id)!, on), tz);
  return people.map((e) => {
    const wage = wages.get(e.id) ?? null;
    const joined = day(e.joining_date);
    const leave = balanceOf(e, on);
    const service = joined && wage !== null ? endOfService({ joined, last_day: lastDayOf(e, on), monthly_wage: wage, reason: 'Ended' }) : null;
    return { e, wage, joined, leave, service, leave_value: leave && wage !== null ? leaveValue(leave.left, wage) : 0 };
  });
}

const ready = (s: { serviceExpenseAccountId: string | null; serviceProvisionAccountId: string | null; leaveProvisionAccountId: string | null; salaryExpenseAccountId: string | null; salaryPayableAccountId: string | null }) =>
  !!(s.serviceExpenseAccountId && s.serviceProvisionAccountId && s.leaveProvisionAccountId && s.salaryExpenseAccountId && s.salaryPayableAccountId);

export async function serviceOverview() {
  const tz = await companyTz();
  const today = localDay(new Date(), tz);
  const [rows, s, settled, last] = await Promise.all([
    earnedBy(prisma, today, tz), getPayrollSettings(),
    prisma.employeeSettlement.findMany({ include: { employee: { select: { full_name: true, ref_id: true, job_title: true, driver: { select: { first_name: true, last_name: true, avatar_url: true } } } } }, orderBy: { last_day: 'desc' } }),
    prisma.journalEntry.findFirst({ where: { source_type: PROVISION_SOURCE, status: 'Posted', reversalOfId: null }, orderBy: { entry_date: 'desc' }, select: { id: true, ref_id: true, entry_date: true } }),
  ]);
  const advances = await openAdvances(prisma, rows.map((r) => partyOf(r.e)));
  return {
    today, accounts_ready: ready(s),
    held: { service: await held(prisma, s.serviceProvisionAccountId), leave: await held(prisma, s.leaveProvisionAccountId) },
    last_booked: last ? { id: last.id, ref_id: last.ref_id, date: day(last.entry_date) } : null,
    people: rows.map((r) => ({
      employee_id: r.e.id, name: employeeName(r.e), ref_id: r.e.ref_id, job_title: r.e.job_title, photo: r.e.driver?.avatar_url ?? null, is_driver: !!r.e.driverId,
      joining_date: r.joined, leaving_date: day(r.e.leaving_date), has_left: !!r.e.leaving_date && day(r.e.leaving_date)! < today,
      wage: r.wage, years: r.service?.years ?? null, service_amount: r.service?.full ?? 0, leave_left: r.leave?.left ?? 0, leave_opening: r.leave?.opening ?? false, leave_amount: r.leave_value,
      owes: payR2(advances.filter((a) => a.party_id === partyOf(r.e)).reduce((t, a) => t + num(a.remaining_amount), 0)),
    })).sort((a, b) => Number(b.has_left) - Number(a.has_left) || b.service_amount - a.service_amount),
    settlements: settled.map((x) => ({
      id: x.id, employee_id: x.employeeId, name: employeeName(x.employee), ref_id: x.employee.ref_id, job_title: x.employee.job_title, photo: x.employee.driver?.avatar_url ?? null,
      last_day: day(x.last_day), reason: x.reason, years: num(x.years), monthly_wage: num(x.monthly_wage), service_amount: num(x.service_amount), leave_days: num(x.leave_days), leave_amount: num(x.leave_amount),
      other_amount: num(x.other_amount), deduction_amount: num(x.deduction_amount), loan_amount: num(x.loan_amount), total: num(x.total), note: x.note, status: x.status, paid_date: day(x.paid_date),
      journal_entry_id: x.journalEntryId, payment_entry_id: x.paymentEntryId,
    })),
  };
}

const NOT_READY = () => new AccountingError('Choose the end-of-service and leave accounts in Payroll settings first.', 'SETTINGS_NOT_CONFIGURED', 400);

/** Brings what the books set aside up to what everyone has earned by the end of a month. */
export async function bookProvision(month: string, userId?: string | null) {
  const tz = await companyTz();
  const on = monthEnd(month);
  return prisma.$transaction(async (tx) => {
    await getPayrollSettings(tx);
    await tx.$queryRaw`SELECT id FROM "PayrollSettings" WHERE id = 'singleton' FOR UPDATE`; // twice at once would book it twice
    const s = await getPayrollSettings(tx);
    if (!ready(s)) throw NOT_READY();
    const rows = await earnedBy(tx, on, tz);
    const change = [
      { what: 'End of service', cost: s.serviceExpenseAccountId!, provision: s.serviceProvisionAccountId!, amount: payR2(rows.reduce((t, r) => t + (r.service?.full ?? 0), 0) - (await held(tx, s.serviceProvisionAccountId, on))) },
      { what: 'Unused leave', cost: s.salaryExpenseAccountId!, provision: s.leaveProvisionAccountId!, amount: payR2(rows.reduce((t, r) => t + r.leave_value, 0) - (await held(tx, s.leaveProvisionAccountId, on))) },
    ].filter((c) => Math.abs(c.amount) > 0.005);
    if (!change.length) throw new AccountingError('The books already hold the right amount for this month.', 'NOTHING_TO_BOOK', 409);
    const lines: PayrollPostingLine[] = change.flatMap(({ what, cost, provision, amount }) => {
      const up = Math.max(0, amount); const down = Math.max(0, -amount);
      return [{ accountId: cost, debit: up, credit: down, description: `${what}: ${month}` }, { accountId: provision, debit: down, credit: up, description: `${what}: ${month}` }];
    });
    const entry = await postEntry(tx, { date: on, memo: `Set aside for end of service and leave ${month}`, source: PROVISION_SOURCE, sourceId: null, reference: `EOS-${month}`, lines, userId });
    return { id: entry.id, ref_id: entry.ref_id, amount: payR2(change.reduce((t, c) => t + c.amount, 0)) };
  }, { timeout: 60_000 });
}

export interface SettlementInput { employee_id: string; last_day: string; reason: LeavingReason; service_amount: number; leave_days: number; other_amount: number; deduction_amount: number; loan_amount: number; note: string | null }

/** What the form starts from, worked out for a last day and a reason. */
export async function settlementFigures(employeeId: string, lastDay: string, reason: LeavingReason, db: Tx | typeof prisma = prisma) {
  const tz = await companyTz();
  const [found] = await leavePeople(db, { id: employeeId });
  if (!found) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
  const e = { ...found, leaving_date: new Date(lastDay) };
  const joined = day(e.joining_date);
  if (!joined) throw new AccountingError('Enter the joining date on the employee first.', 'VALIDATION_ERROR', 400);
  if (lastDay < joined) throw new AccountingError('The last day is before the joining date', 'VALIDATION_ERROR', 400);
  const wage = (await wagesOn(db, [e], () => lastDay, tz)).get(e.id);
  if (!wage) throw new AccountingError('Set a salary for this person first.', 'VALIDATION_ERROR', 400);
  const open = await openAdvances(db, [partyOf(e)]);
  const leave = balanceOf(e, lastDay)!;
  const charges = await openCharges(db, e.id);
  return { e, open, wage, joined, service: endOfService({ joined, last_day: lastDay, monthly_wage: wage, reason }), leave, owes: payR2(open.reduce((t, a) => t + num(a.remaining_amount), 0)), charges: payR2(charges.reduce((t, c) => t + c.remaining, 0)) };
}

export async function settle(b: SettlementInput, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${b.employee_id}::uuid FOR UPDATE`;
    if (await tx.employeeSettlement.findUnique({ where: { employeeId: b.employee_id } })) throw new AccountingError('This person is already settled.', 'CONFLICT', 409);
    const f = await settlementFigures(b.employee_id, b.last_day, b.reason, tx);
    const s = await getPayrollSettings(tx);
    if (!ready(s)) throw NOT_READY();
    const leaveAmount = leaveValue(b.leave_days, f.wage);
    const total = payR2(b.service_amount + leaveAmount + b.other_amount - b.deduction_amount - b.loan_amount);
    if (total < 0) throw new AccountingError('More is taken off than they get. Lower the loan or the deduction; the rest stays as an open loan.', 'NEGATIVE_PAY', 400);
    const uses = b.loan_amount > 0 ? takeBack(f.open, b.loan_amount, employeeName(f.e)) : [];
    const accounts = await holdingAccounts(tx, uses.map((u) => u.advance.id));

    const label = `Final settlement ${f.e.ref_id ?? ''}`.trim(); // no name: the ledger is open to Operators
    const lines: PayrollPostingLine[] = [];
    const add = (accountId: string, debit: number, credit: number, what: string) => { if (debit > 0.004 || credit > 0.004) lines.push({ accountId, debit: payR2(debit), credit: payR2(credit), description: `${what}: ${label}` }); };
    // What was set aside is used first; only the rest is a new cost
    const from = async (amount: number, provision: string, cost: string, what: string) => {
      const use = Math.min(amount, Math.max(0, await held(tx, provision)));
      add(provision, use, 0, what);
      add(cost, amount - use, 0, what);
    };
    await from(b.service_amount, s.serviceProvisionAccountId!, s.serviceExpenseAccountId!, 'End of service');
    await from(leaveAmount, s.leaveProvisionAccountId!, s.salaryExpenseAccountId!, 'Unused leave');
    add(s.salaryExpenseAccountId!, b.other_amount, 0, 'Other pay');
    add(s.deductionAccountId ?? s.salaryExpenseAccountId!, 0, b.deduction_amount, 'Deductions');
    for (const u of uses) add(accounts.get(u.advance.id)!, 0, u.amount, 'Loan taken back');
    add(s.salaryPayableAccountId!, 0, total, 'To pay');

    const row = await tx.employeeSettlement.create({
      data: {
        employeeId: f.e.id, last_day: new Date(b.last_day), reason: b.reason, years: f.service.years, monthly_wage: f.wage, service_amount: b.service_amount, leave_days: b.leave_days, leave_amount: leaveAmount,
        other_amount: b.other_amount, deduction_amount: b.deduction_amount, loan_amount: b.loan_amount, total, note: b.note, payableAccountId: s.salaryPayableAccountId!, status: total > 0 ? 'Approved' : 'Paid', created_by: userId,
      },
    });
    if (lines.length >= 2) {
      const entry = await postEntry(tx, { date: b.last_day, memo: label, source: SETTLEMENT_SOURCE, sourceId: row.id, lines, userId });
      for (const u of uses) await useAdvance(tx, u.advance, u.amount, { employeeSettlementId: row.id }, entry, userId);
      await tx.employeeSettlement.update({ where: { id: row.id }, data: { journalEntryId: entry.id } });
    }
    // The deduction pays off open fines and charges first, oldest first
    let off = b.deduction_amount;
    for (const c of await openCharges(tx, f.e.id)) {
      const amount = payR2(Math.min(off, c.remaining));
      if (amount <= 0) break;
      await tx.salaryChargeTake.create({ data: { chargeId: c.id, settlementId: row.id, amount } });
      off = payR2(off - amount);
    }
    await tx.employee.update({ where: { id: f.e.id }, data: { leaving_date: new Date(b.last_day), updated_by: userId } });
    return row;
  }, { timeout: 60_000 });
}

const locked = async (tx: Tx, id: string) => {
  await tx.$queryRaw`SELECT id FROM "EmployeeSettlement" WHERE id = ${id}::uuid FOR UPDATE`;
  const x = await tx.employeeSettlement.findUnique({ where: { id }, include: { employee: { select: { ref_id: true } } } });
  if (!x) throw new AccountingError('Settlement not found', 'NOT_FOUND', 404);
  return x;
};

export async function paySettlement(id: string, b: { payment_account_id: string; paid_date: string; reference: string | null }, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const x = await locked(tx, id);
    if (x.status === 'Paid') throw new AccountingError('This settlement is already paid.', 'ALREADY_PAID', 409);
    const bank = await tx.bankAccount.findFirst({ where: { accountId: b.payment_account_id, deletedAt: null, isActive: true } });
    if (!bank) throw new AccountingError('Paid from must be an active bank or cash account', 'NOT_A_BANK_ACCOUNT', 400);
    const label = `Final settlement paid ${x.employee.ref_id ?? ''}`.trim();
    const entry = await postEntry(tx, {
      date: b.paid_date, memo: label, source: SETTLEMENT_SOURCE, sourceId: x.id, reference: b.reference, userId,
      lines: [{ accountId: x.payableAccountId, debit: num(x.total), credit: 0, description: label }, { accountId: b.payment_account_id, debit: 0, credit: num(x.total), description: label }],
    });
    return tx.employeeSettlement.update({ where: { id }, data: { status: 'Paid', paymentEntryId: entry.id, paymentAccountId: b.payment_account_id, paid_date: new Date(b.paid_date), reference: b.reference } });
  });
}

/** One step back: a paid one becomes unpaid; an unpaid one is taken out, and its loans are owed again. */
export async function undoSettlement(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const x = await locked(tx, id);
    if (x.paymentEntryId) {
      await reverseEntry(tx, x.paymentEntryId, userId, `Undo: final settlement paid ${x.employee.ref_id ?? ''}`.trim());
      await tx.employeeSettlement.update({ where: { id }, data: { status: 'Approved', paymentEntryId: null, paymentAccountId: null, paid_date: null, reference: null } });
      return 'payment' as const;
    }
    await reverseEntry(tx, x.journalEntryId, userId, `Undo: final settlement ${x.employee.ref_id ?? ''}`.trim());
    await giveBackAdvances(tx, { employeeSettlementId: id });
    await tx.employeeSettlement.delete({ where: { id } });
    return 'settlement' as const;
  });
}
