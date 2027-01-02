/** Days away from work, and annual leave earned and left. Unpaid days come off that month's salary (runs.ts). */
import type { EmployeeLeave, Prisma } from '@prisma/client';
import { LEAVE_TYPES, addDays, calendarDays, leaveBalance, leaveOverlap, sickPayPercent, type LeaveBalance } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';
import { localDay } from '../vehicleFinancials/engine';
import { attendanceFacts } from './attendanceFacts';
import { companyTz } from './salaries';
import { employeeName, employeeSelect, lockRuns, monthName, syncLeave, type Tx } from './runs';

const day = (d: Date) => d.toISOString().slice(0, 10);
const dayOrNull = (d: Date | null) => (d ? day(d) : null);
export const serializeLeave = (l: EmployeeLeave) => ({ id: l.id, employee_id: l.employeeId, type: l.type, start_date: day(l.start_date), end_date: day(l.end_date), days: calendarDays(day(l.start_date), day(l.end_date)), pay_percent: l.pay_percent, note: l.note });

const people = { ...employeeSelect, createdAt: true, annual_leave_days: true, leave_opening_days: true, leave_opening_date: true, own_days_off: true, weekly_off: true, daysWorked: { select: { day: true } }, leaves: { orderBy: { start_date: 'desc' as const } } } satisfies Prisma.EmployeeSelect;
export type LeavePerson = Prisma.EmployeeGetPayload<{ select: typeof people }>;
export const leavePeople = (db: Tx | typeof prisma, where: Prisma.EmployeeWhereInput = {}): Promise<LeavePerson[]> => db.employee.findMany({ where: { deletedAt: null, ...where }, select: people, orderBy: { full_name: 'asc' } });

/**
 * Annual leave on a day. Without an opening balance it is counted from 1 January of the year the
 * person was put on this list (or the day they joined): what came before is not known here.
 * Null without a joining date.
 */
export function balanceOf(e: LeavePerson, on: string): (LeaveBalance & { opening: boolean }) | null {
  const joined = dayOrNull(e.joining_date);
  if (!joined) return null;
  const opening = dayOrNull(e.leave_opening_date);
  const last = dayOrNull(e.leaving_date);
  return {
    ...leaveBalance({
      joined, on: last && last < on ? last : on, since: opening ? addDays(opening, 1) : `${e.createdAt.toISOString().slice(0, 4)}-01-01`,
      brought_in: opening ? Number(e.leave_opening_days ?? 0) : 0, agreed: e.annual_leave_days === null ? null : Number(e.annual_leave_days), leaves: e.leaves.map(serializeLeave),
    }),
    opening: !!opening,
  };
}

export async function leaveOverview(month: string) {
  const today = localDay(new Date(), await companyTz());
  const rows = await leavePeople(prisma);
  const from = `${month}-01`;
  const [approved, sheet] = await Promise.all([
    prisma.payrollRun.findMany({ where: { status: { not: 'Draft' } }, select: { month: true } }),
    attendanceFacts(month, rows),
  ]);
  return {
    today, month, approved_months: approved.map((r) => r.month), run: sheet.run, weekly_off: sheet.weekly_off,
    people: rows
      .filter((e) => !e.leaving_date || day(e.leaving_date) >= from)
      .map((e) => {
        const leaves = e.leaves.map(serializeLeave);
        const sick = leaves.filter((l) => l.type === 'Sick').reduce((t, l) => t + leaveOverlap(l, `${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`), 0);
        return {
          employee_id: e.id, name: employeeName(e), ref_id: e.ref_id, job_title: e.job_title, department: e.department, photo: e.driver?.avatar_url ?? null, is_driver: !!e.driverId,
          joining_date: dayOrNull(e.joining_date), leaving_date: dayOrNull(e.leaving_date),
          annual_leave_days: e.annual_leave_days === null ? null : Number(e.annual_leave_days),
          leave_opening_days: e.leave_opening_days === null ? null : Number(e.leave_opening_days), leave_opening_date: dayOrNull(e.leave_opening_date),
          days_off: e.own_days_off ? e.weekly_off : sheet.weekly_off, own_days_off: e.own_days_off, trips: sheet.trips.get(e.driverId ?? '') ?? [], off_worked: e.daysWorked.map((w) => day(w.day)).filter((d) => d.startsWith(month)), pay: sheet.pay.get(e.id) ?? null,
          leaves, balance: balanceOf(e, today), sick_days_this_year: sick, sick_pay_percent: sickPayPercent(sick),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export interface LeaveInput { type: string; start_date: string; end_date: string; pay_percent: number; note: string | null }

/** Pay in an approved month is settled: a leave that changes it needs that payroll reopened first. */
function checkPaidMonths(locked: { month: string; status: string }[], spans: { start_date: string; end_date: string; pay_percent: number }[]) {
  const runs = locked.filter((r) => r.status !== 'Draft');
  for (const s of spans.filter((x) => x.pay_percent < 100)) {
    const hit = runs.find((r) => r.month >= s.start_date.slice(0, 7) && r.month <= s.end_date.slice(0, 7));
    if (hit) throw new AccountingError(`The ${monthName(hit.month)} payroll is approved, and this leave changes that month’s pay. Reopen that payroll first.`, 'MONTH_APPROVED', 409);
  }
}

export async function saveLeave(employeeId: string, id: string | null, b: LeaveInput, userId?: string | null) {
  if (!(LEAVE_TYPES as readonly string[]).includes(b.type)) throw new AccountingError('Choose the kind of leave', 'VALIDATION_ERROR', 400);
  if (b.end_date < b.start_date) throw new AccountingError('The last day is before the first day', 'VALIDATION_ERROR', 400);
  if (calendarDays(b.start_date, b.end_date) > 366) throw new AccountingError('A leave can be a year long at most', 'VALIDATION_ERROR', 400);
  const tz = await companyTz();
  return prisma.$transaction(async (tx) => {
    // One leave at a time for a person, so two of the same days are never both counted
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employeeId}::uuid FOR NO KEY UPDATE`;
    const e = await tx.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: employeeSelect });
    if (!e) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
    if (e.joining_date && b.start_date < day(e.joining_date)) throw new AccountingError(`${employeeName(e)} had not joined yet on the first day`, 'VALIDATION_ERROR', 400);
    const old = id ? await tx.employeeLeave.findFirst({ where: { id, employeeId } }) : null;
    if (id && !old) throw new AccountingError('Leave not found', 'NOT_FOUND', 404);
    const clash = await tx.employeeLeave.findFirst({ where: { employeeId, ...(id ? { id: { not: id } } : {}), start_date: { lte: new Date(b.end_date) }, end_date: { gte: new Date(b.start_date) } } });
    if (clash) throw new AccountingError(`${employeeName(e)} is already away from ${day(clash.start_date).split('-').reverse().join('/')} to ${day(clash.end_date).split('-').reverse().join('/')}.`, 'CONFLICT', 409);
    const spans = [b, ...(old ? [serializeLeave(old)] : [])];
    const runs = await lockRuns(tx, spans.map((s) => s.start_date).sort()[0].slice(0, 7), spans.map((s) => s.end_date).sort().reverse()[0].slice(0, 7));
    checkPaidMonths(runs, spans);
    const data = { type: b.type, start_date: new Date(b.start_date), end_date: new Date(b.end_date), pay_percent: b.pay_percent, note: b.note, updated_by: userId };
    const saved = old ? await tx.employeeLeave.update({ where: { id: old.id }, data }) : await tx.employeeLeave.create({ data: { ...data, employeeId, created_by: userId } });
    await syncLeave(tx, runs, [employeeId], tz);
    return saved;
  });
}

export async function removeLeave(employeeId: string, id: string) {
  const tz = await companyTz();
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employeeId}::uuid FOR NO KEY UPDATE`;
    const old = await tx.employeeLeave.findFirst({ where: { id, employeeId } });
    if (!old) throw new AccountingError('Leave not found', 'NOT_FOUND', 404);
    const runs = await lockRuns(tx, day(old.start_date).slice(0, 7), day(old.end_date).slice(0, 7));
    checkPaidMonths(runs, [serializeLeave(old)]);
    await tx.employeeLeave.delete({ where: { id } });
    await syncLeave(tx, runs, [employeeId], tz);
  });
}
