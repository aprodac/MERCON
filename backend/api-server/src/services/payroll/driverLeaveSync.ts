/**
 * Approved driver leave (module driver-leave) on the attendance sheet and in the payroll. The days are
 * copied, month by month, so the sheet can still be corrected by hand. What is already marked there
 * wins, and an approved month keeps its pay.
 */
import { monthEnd, monthStart, nextMonth, type AttendanceChange, type LeaveType } from '@mercon/shared-types';
import { prisma } from '../../db';
import { getEnabledModules } from '../../controllers/settingsController';
import { AccountingError } from '../../utils/accountingEngine';
import { logger } from '../../utils/logger';
import { eachDay } from '../driverLeave';
import { setAttendance } from './attendance';

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Emergency and other leave have no twin on the sheet: paid, with the reason as a note, until an Admin says otherwise. */
const AS: Record<string, { type: LeaveType; note: string | null }> = {
  Annual: { type: 'Annual', note: null }, Sick: { type: 'Sick', note: null }, Unpaid: { type: 'Unpaid', note: null },
  Emergency: { type: 'Family', note: 'Emergency leave' }, Other: { type: 'Family', note: 'Other leave' },
};

/** Makes the sheet follow one driver leave, whatever its status is now. Never fails the leave itself. */
export async function syncDriverLeave(id: string, userId?: string | null) {
  try {
    if (!(await getEnabledModules()).has('payroll')) return;
    const l = await prisma.driverLeave.findUnique({ where: { id } });
    const e = l && await prisma.employee.findFirst({ where: { driverId: l.driverId, deletedAt: null }, include: { leaves: true } });
    if (!l || !e) return;
    const before = e.leaves.filter((x) => x.driverLeaveId === id);
    const from = day(l.start_date); const to = day(l.end_date);
    const wanted = l.status === 'Approved';
    const first = [from, ...before.map((x) => day(x.start_date))].sort()[0].slice(0, 7);
    const last = [to, ...before.map((x) => day(x.end_date))].sort().reverse()[0].slice(0, 7);
    for (let m = first; m <= last; m = nextMonth(m)) {
      const a = monthStart(m); const b = monthEnd(m);
      const clip = (x: string, y: string) => ({ from: x < a ? a : x, to: y > b ? b : y });
      const changes: AttendanceChange[] = before
        .map((x) => clip(day(x.start_date), day(x.end_date))).filter((s) => s.from <= s.to).map((s) => ({ employee_id: e.id, ...s, type: null }));
      if (wanted) {
        const span = clip(from, to);
        const taken = e.leaves.filter((x) => x.driverLeaveId !== id);
        let last: string | null = null; // the last day added, to keep days in a row together
        for (const d of span.from <= span.to ? eachDay(span.from, span.to) : []) {
          if (taken.some((x) => day(x.start_date) <= d && d <= day(x.end_date))) { last = null; continue; }
          if (last) changes[changes.length - 1].to = d;
          else changes.push({ employee_id: e.id, from: d, to: d, ...AS[l.type], driverLeaveId: id });
          last = d;
        }
      }
      if (!changes.length) continue;
      try {
        await setAttendance(changes, userId);
      } catch (err) {
        if (!(err instanceof AccountingError)) throw err;
        // Approved month, or not employed then: left as it is
        logger.warn({ leaveId: id, month: m, reason: err.message }, '[payroll] driver leave not copied to the attendance sheet');
      }
    }
  } catch (err) {
    logger.error({ err, leaveId: id }, '[payroll] driver leave could not be copied to the attendance sheet');
  }
}
