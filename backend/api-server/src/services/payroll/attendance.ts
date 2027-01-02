/**
 * Marking days on the attendance sheet. Only days away are stored (EmployeeLeave), so marking is:
 * take the days out of whatever leave covers them, put the new one in, and join it to the same leave
 * beside it. Drafts of the payroll follow in the same transaction; approved months don't change.
 */
import { Prisma } from '@prisma/client';
import { LEAVE_PAY, calendarDays, joinsOn, leaveOverlap, leaveWithout, monthEnd, monthStart, sickPayPercent, undoChanges, weekdayOf, type AttendanceChange, type LeaveType } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError } from '../../utils/accountingEngine';
import { eachDay } from '../driverLeave';
import { employeeName, employeeSelect, lockRuns, monthName, syncLeave } from './runs';
import { companyTz } from './salaries';
import { getPayrollSettings } from './settings';

const day = (d: Date) => d.toISOString().slice(0, 10);
const bad = (m: string) => new AccountingError(m, 'VALIDATION_ERROR', 400);
interface Row { id: string | null; type: string; start_date: string; end_date: string; pay_percent: number; note: string | null; driverLeaveId: string | null; touched?: boolean }

/** Pay of every day of a month, as one string: two are the same only if no day's pay changed. */
const payOf = (rows: Row[], month: string) => eachDay(monthStart(month), monthEnd(month)).map((d) => rows.find((r) => r.start_date <= d && d <= r.end_date)?.pay_percent ?? 100).join();

function apply(rows: Row[], c: { from: string; to: string; type: LeaveType | null; pay_percent?: number; note?: string | null; driverLeaveId?: string | null }): Row[] {
  const kept = rows.flatMap((r) => {
    if (!leaveOverlap(r, c.from, c.to)) return [r];
    // The first piece stays the same record; a second one is new
    return leaveWithout(r, c.from, c.to).map((s, i) => ({ ...r, ...s, id: i ? null : r.id, touched: true }));
  });
  if (c.type) {
    const year = c.from.slice(0, 4);
    const sick = kept.filter((r) => r.type === 'Sick').reduce((t, r) => t + leaveOverlap(r, `${year}-01-01`, `${year}-12-31`), 0);
    kept.push({ id: null, type: c.type, start_date: c.from, end_date: c.to, pay_percent: c.pay_percent ?? (c.type === 'Sick' ? sickPayPercent(sick) : LEAVE_PAY[c.type]), note: c.note ?? null, driverLeaveId: c.driverLeaveId ?? null, touched: true });
  }
  const out: Row[] = [];
  for (const r of kept.sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    const last = out[out.length - 1];
    if (last && (last.touched || r.touched) && last.driverLeaveId === r.driverLeaveId && joinsOn(last, r)) out[out.length - 1] = { ...last, id: last.id ?? r.id, end_date: r.end_date, touched: true };
    else out.push(r);
  }
  return out;
}

export async function setAttendance(changes: AttendanceChange[], userId?: string | null) {
  for (const c of changes) {
    if (c.to < c.from) throw bad('The last day is before the first day');
    if (calendarDays(c.from, c.to) > 366) throw bad('Mark a year at most');
  }
  const ids = [...new Set(changes.map((c) => c.employee_id))].sort();
  const tz = await companyTz();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR NO KEY UPDATE`;
    const people = await tx.employee.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { ...employeeSelect, leaves: true, daysWorked: true, own_days_off: true, weekly_off: true } });
    const { weekly_off } = await getPayrollSettings(tx);
    if (people.length !== ids.length) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
    const runs = await lockRuns(tx, changes.map((c) => c.from).sort()[0].slice(0, 7), changes.map((c) => c.to).sort().reverse()[0].slice(0, 7));
    const undo: AttendanceChange[] = [];
    const changed: string[] = [];
    for (const e of people) {
      const joined = e.joining_date && day(e.joining_date); const left = e.leaving_date && day(e.leaving_date);
      // Only days they were employed
      const own = changes.filter((c) => c.employee_id === e.id)
        .map((c) => ({ ...c, from: joined && joined > c.from ? joined : c.from, to: left && left < c.to ? left : c.to })).filter((c) => c.from <= c.to);
      if (!own.length) {
        if (ids.length > 1) continue;
        throw bad(`${employeeName(e)} was not employed on ${changes[0].from === changes[0].to ? 'that day' : 'those days'}`);
      }
      const before: Row[] = e.leaves.map((l) => ({ id: l.id, type: l.type, start_date: day(l.start_date), end_date: day(l.end_date), pay_percent: l.pay_percent, note: l.note, driverLeaveId: l.driverLeaveId }));
      const after = own.reduce(apply, before);
      const hit = runs.find((r) => r.status !== 'Draft' && payOf(before, r.month) !== payOf(after, r.month));
      if (hit) throw new AccountingError(`The ${monthName(hit.month)} payroll is approved, and this changes that month’s pay. Reopen that payroll first.`, 'MONTH_APPROVED', 409);

      const keep = new Set(after.map((r) => r.id));
      const gone = before.filter((r) => !keep.has(r.id)).map((r) => r.id!);
      if (gone.length) await tx.employeeLeave.deleteMany({ where: { id: { in: gone } } });
      for (const r of after.filter((x) => x.touched)) {
        const data = { type: r.type, start_date: new Date(r.start_date), end_date: new Date(r.end_date), pay_percent: r.pay_percent, note: r.note, driverLeaveId: r.driverLeaveId, updated_by: userId };
        if (r.id) await tx.employeeLeave.update({ where: { id: r.id }, data });
        else await tx.employeeLeave.create({ data: { ...data, employeeId: e.id, created_by: userId } });
      }
      // Work on a day off is kept apart: it changes no pay by itself
      const off = e.own_days_off ? e.weekly_off : weekly_off;
      for (const c of own) {
        await tx.employeeDayWorked.deleteMany({ where: { employeeId: e.id, day: { gte: new Date(c.from), lte: new Date(c.to) } } });
        const days = c.worked && !c.type ? eachDay(c.from, c.to).filter((d) => off.includes(weekdayOf(d))) : [];
        if (days.length) await tx.employeeDayWorked.createMany({ data: days.map((d) => ({ employeeId: e.id, day: new Date(d), created_by: userId })) });
      }
      undo.push(...undoChanges(e.id, before, own.map((c) => c.from).sort()[0], own.map((c) => c.to).sort().reverse()[0], e.daysWorked.map((w) => day(w.day))));
      changed.push(e.id);
    }
    await syncLeave(tx, runs, changed, tz);
    return { people: changed.length, undo };
  }, { timeout: 60_000 });
}
