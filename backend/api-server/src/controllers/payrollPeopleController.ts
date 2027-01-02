/** HR & Payroll: leave, loans, end of service, final settlement and reports. Rules in services/payroll. */
import type { Request } from 'express';
import { z } from 'zod';
import { LEAVING_REASONS, LEAVE_TYPES } from '@mercon/shared-types';
import { prisma } from '../db';
import { logAuditEvent } from '../services/auditService';
import { setAttendance } from '../services/payroll/attendance';
import { addCharge, changeCharge, chargeOfExpense, listCharges, stopCharge } from '../services/payroll/charges';
import { leaveOverview, removeLeave, saveLeave } from '../services/payroll/leave';
import { cancelLoan, giveLoan, listLoans, savePlan } from '../services/payroll/loans';
import { driverSalariesIn } from '../services/payroll/tripPay';
import { payrollReport } from '../services/payroll/reports';
import { bookProvision, paySettlement, serviceOverview, settle, settlementFigures, undoSettlement } from '../services/payroll/service';
import { AccountingError } from '../utils/accountingEngine';
import { daysOff, idOf, isoDay, money, monthField, payroll, text, userOf } from './payrollController';

const log = (req: Request, action: string, entityType: string, entityId?: string, metadata?: Record<string, unknown>) => logAuditEvent({ req, action, entityType, entityId, metadata });

/* ── Leave ─────────────────────────────────────────────────────────────── */

const leaveBody = z.object({ type: z.enum(LEAVE_TYPES), start_date: isoDay, end_date: isoDay, pay_percent: z.coerce.number().int().min(0, 'Pay is 0 to 100%').max(100, 'Pay is 0 to 100%'), note: text(300) });
export const getLeave = payroll('load the leave', (req) => leaveOverview(monthField.parse(req.query.month)));
export const putLeave = payroll('save the leave', async (req) => {
  const b = leaveBody.parse(req.body);
  const l = await saveLeave(idOf(req), req.params.leaveId ? idOf(req, 'leaveId') : null, b, userOf(req));
  await log(req, 'LEAVE_SAVED', 'EmployeeLeave', l.id, { employeeId: l.employeeId, type: b.type, from: b.start_date, to: b.end_date });
  return { id: l.id };
});
export const deleteLeave = payroll('remove the leave', async (req) => {
  await removeLeave(idOf(req), idOf(req, 'leaveId'));
  await log(req, 'LEAVE_REMOVED', 'EmployeeLeave', idOf(req, 'leaveId'), { employeeId: idOf(req) });
});
/** Mark days on the attendance sheet, for one or many people. Answers with the changes that undo it. */
export const postAttendance = payroll('save the attendance', async (req) => {
  const change = z.object({
    employee_id: z.string().uuid(), from: isoDay, to: isoDay, type: z.enum(LEAVE_TYPES).nullable(),
    pay_percent: z.coerce.number().int().min(0, 'Pay is 0 to 100%').max(100, 'Pay is 0 to 100%').optional(), note: text(300).optional(), worked: z.boolean().optional(), driverLeaveId: z.string().uuid().optional(),
  });
  const { changes } = z.object({ changes: z.array(change).min(1, 'Choose at least one day').max(2000) }).parse(req.body);
  const r = await setAttendance(changes, userOf(req));
  await log(req, 'ATTENDANCE_MARKED', 'EmployeeLeave', undefined, { people: r.people, changes: changes.slice(0, 50).map(({ note: _n, ...c }) => c) });
  return r;
});
/** Days a year in the contract, and leave left from before this list. */
export const putLeaveTerms = payroll('save the leave balance', async (req) => {
  const days = z.coerce.number().min(-365, 'That is not a real balance').max(730, 'That is not a real balance');
  const b = z.object({ annual_leave_days: z.coerce.number().min(0).max(120, 'Leave a year is 120 days at most').nullable(), leave_opening_days: days.nullable(), leave_opening_date: isoDay.nullable(), own_days_off: z.boolean().optional(), weekly_off: daysOff.optional() })
    .refine((x) => (x.leave_opening_days === null) === (x.leave_opening_date === null), 'Enter both the days left and the day they were counted').parse(req.body);
  const done = await prisma.employee.updateMany({ where: { id: idOf(req), deletedAt: null }, data: { ...b, leave_opening_date: b.leave_opening_date ? new Date(b.leave_opening_date) : null, updated_by: userOf(req) } });
  if (!done.count) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
  await log(req, 'LEAVE_BALANCE_SET', 'Employee', idOf(req));
});

/* ── Loans ─────────────────────────────────────────────────────────────── */

const above0 = money.refine((v) => v > 0, 'The amount must be above zero');
const plan = z.object({ installment: above0, start_month: monthField });
export const getLoans = payroll('load the loans', listLoans);
export const postLoan = payroll('give the loan', async (req, res) => {
  const b = plan.extend({ employee_id: z.string().uuid('Choose the person'), amount: above0, date: isoDay, payment_account_id: z.string().uuid('Choose the bank or cash account'), memo: text(200) }).parse(req.body);
  const a = await giveLoan(b, userOf(req));
  await log(req, 'EMPLOYEE_LOAN_GIVEN', 'Advance', a.id, { ref_id: a.ref_id });
  res.status(201);
  return { id: a.id };
});
export const putPlan = payroll('save the plan', async (req) => {
  await savePlan(idOf(req), plan.nullable().parse(req.body?.plan ?? null), userOf(req));
  await log(req, 'EMPLOYEE_LOAN_PLAN_SET', 'Advance', idOf(req));
});
export const deleteLoan = payroll('cancel the loan', async (req) => {
  await cancelLoan(idOf(req), userOf(req));
  await log(req, 'EMPLOYEE_LOAN_CANCELLED', 'Advance', idOf(req));
});

/* ── Fines and charges ─────────────────────────────────────────────────── */

const chargeBody = z.object({ employee_id: z.string().uuid('Choose the person'), expense_id: z.string().uuid().nullable().optional(), reason: z.string().trim().min(2, 'Write what it is for').max(120), date: isoDay, amount: above0, installment: above0, start_month: monthField });
/** What drivers' salaries came to in a month, shown beside their trip pay. */
export const getDriverSalaries = payroll('load the driver salaries', (req) => driverSalariesIn(monthField.parse(req.query.month)));

export const getCharges = payroll('load the fines and charges', listCharges);
export const getExpenseCharge = payroll('load the charge', (req) => chargeOfExpense(idOf(req)));
export const postCharge = payroll('save the charge', async (req, res) => {
  const c = await addCharge(chargeBody.parse(req.body), userOf(req));
  await log(req, 'SALARY_CHARGE_ADDED', 'SalaryCharge', c.id, { employeeId: c.employeeId, expenseId: c.expenseId });
  res.status(201);
  return { id: c.id };
});
export const putCharge = payroll('save the charge', async (req) => {
  await changeCharge(idOf(req), chargeBody.pick({ reason: true, installment: true, start_month: true }).parse(req.body), userOf(req));
  await log(req, 'SALARY_CHARGE_CHANGED', 'SalaryCharge', idOf(req));
});
export const deleteCharge = payroll('stop the charge', async (req) => {
  const r = await stopCharge(idOf(req), userOf(req));
  await log(req, r.removed ? 'SALARY_CHARGE_REMOVED' : 'SALARY_CHARGE_STOPPED', 'SalaryCharge', idOf(req));
  return r;
});

/* ── End of service and final settlement ───────────────────────────────── */

const reason = z.enum(LEAVING_REASONS);
export const getService = payroll('load end of service', serviceOverview);
export const postProvision = payroll('book the amount', async (req) => {
  const { month } = z.object({ month: monthField }).parse(req.body);
  const r = await bookProvision(month, userOf(req));
  await log(req, 'PAYROLL_PROVISION_BOOKED', 'JournalEntry', r.id, { month });
  return r;
});
export const getSettlementFigures = payroll('work out the settlement', async (req) => {
  const q = z.object({ last_day: isoDay, reason }).parse(req.query);
  const f = await settlementFigures(idOf(req), q.last_day, q.reason);
  return { joined: f.joined, wage: f.wage, ...f.service, leave_left: f.leave.left, leave_opening: f.leave.opening, owes: f.owes, charges: f.charges };
});
export const postSettlement = payroll('save the settlement', async (req, res) => {
  const b = z.object({ last_day: isoDay, reason, service_amount: money, leave_days: z.coerce.number().min(0).max(730), other_amount: money, deduction_amount: money, loan_amount: money, note: text(500) }).parse(req.body);
  const s = await settle({ employee_id: idOf(req), ...b }, userOf(req));
  await log(req, 'EMPLOYEE_SETTLED', 'EmployeeSettlement', s.id, { employeeId: s.employeeId });
  res.status(201);
  return { id: s.id };
});
export const postSettlementPayment = payroll('record the payment', async (req) => {
  const b = z.object({ payment_account_id: z.string().uuid('Choose the bank or cash account'), paid_date: isoDay, reference: text(80) }).parse(req.body);
  await paySettlement(idOf(req), b, userOf(req));
  await log(req, 'EMPLOYEE_SETTLEMENT_PAID', 'EmployeeSettlement', idOf(req));
});
export const postSettlementUndo = payroll('undo the settlement', async (req) => {
  const undone = await undoSettlement(idOf(req), userOf(req));
  await log(req, 'EMPLOYEE_SETTLEMENT_UNDONE', 'EmployeeSettlement', idOf(req), { undone });
  return { undone };
});

/* ── Reports ───────────────────────────────────────────────────────────── */

export const getReport = payroll('load the report', async (req) => {
  const q = z.object({ from: monthField, to: monthField }).refine((x) => x.from <= x.to, 'The first month is after the last').parse(req.query);
  return payrollReport(q.from, q.to);
});
