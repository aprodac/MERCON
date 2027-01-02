/**
 * The attendance page: what each day of a month was for a person. Days at work are worked out, never
 * stored: a day is at work unless a leave covers it, it is the weekly day off, or it is still to come.
 * Used by the web page and its export; the pay side stays in payrollPeople.ts (unpaidLeaveDays).
 */
import { addDays, calendarDays, leaveOverlap, type LeaveType } from './payrollPeople';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

export type DayKind =
  | 'work' // at work, or counted as such until someone says otherwise
  | 'off' // the weekly day off
  | 'offWorked' // came to work, or had a trip, on the day off
  | 'leave' // away; `leave` says which kind and how much is paid
  | 'ahead' // still to come
  | 'out'; // not employed yet, or any more

export interface AttendancePerson<L extends AttendanceLeave = AttendanceLeave> {
  joining_date: string | null;
  leaving_date: string | null;
  /** Weekly days off, 0 = Sunday. */
  days_off: number[];
  leaves: L[];
  /** Days with a trip that started, or marked as worked on a day off. */
  worked_days?: string[];
}
export interface AttendanceLeave { type: LeaveType; start_date: string; end_date: string; pay_percent: number }

export const employedOn = (p: { joining_date: string | null; leaving_date: string | null }, day: string) =>
  (!p.joining_date || p.joining_date <= day) && (!p.leaving_date || p.leaving_date >= day);

export function dayOf<L extends AttendanceLeave>(p: AttendancePerson<L>, day: string, today: string): { kind: DayKind; leave: L | null } {
  if (!employedOn(p, day)) return { kind: 'out', leave: null };
  const leave = p.leaves.find((l) => l.start_date <= day && day <= l.end_date) ?? null;
  if (leave) return { kind: 'leave', leave };
  if (p.days_off.includes(weekdayOf(day))) return { kind: day <= today && p.worked_days?.includes(day) ? 'offWorked' : 'off', leave: null };
  return { kind: day > today ? 'ahead' : 'work', leave: null };
}

/** Half a day absent: still partly at work. */
export const isPartDay = (l: AttendanceLeave | null) => !!l && l.type === 'Absent' && l.pay_percent > 0 && l.pay_percent < 100;

/** Days at work up to today; a half day counts for the part that is paid. */
export function daysWorked(p: AttendancePerson, days: string[], today: string): number {
  return Math.round(days.reduce((t, d) => {
    const { kind, leave } = dayOf(p, d, today);
    if (d > today) return t;
    return t + (kind === 'work' || kind === 'offWorked' ? 1 : isPartDay(leave) ? leave!.pay_percent / 100 : 0);
  }, 0) * 100) / 100;
}

/** One change on the attendance page: these days become this. `type` null = at work (no leave). */
export interface AttendanceChange { employee_id: string; from: string; to: string; type: LeaveType | null; pay_percent?: number; note?: string | null; /** With `type` null: they worked on these days off. */ worked?: boolean; /** The approved driver leave these days came from. */ driverLeaveId?: string | null }

interface Stored { type: string; start_date: string; end_date: string; pay_percent: number; note: string | null; driverLeaveId?: string | null }

/** What is left of a leave on either side of the days taken out of it. */
export function leaveWithout(l: { start_date: string; end_date: string }, from: string, to: string) {
  return [
    ...(l.start_date < from ? [{ start_date: l.start_date, end_date: l.end_date < from ? l.end_date : addDays(from, -1) }] : []),
    ...(l.end_date > to ? [{ start_date: l.start_date > to ? l.start_date : addDays(to, 1), end_date: l.end_date }] : []),
  ];
}

/** The changes that put back what these days were. */
export function undoChanges(employee_id: string, before: Stored[], from: string, to: string, worked: string[] = []): AttendanceChange[] {
  const pieces = before.filter((l) => leaveOverlap(l, from, to) > 0);
  return [
    { employee_id, from, to, type: null },
    ...pieces.map((l) => ({ employee_id, from: l.start_date > from ? l.start_date : from, to: l.end_date < to ? l.end_date : to, type: l.type as LeaveType, pay_percent: l.pay_percent, note: l.note, ...(l.driverLeaveId ? { driverLeaveId: l.driverLeaveId } : {}) })),
    ...worked.filter((d) => d >= from && d <= to).map((d) => ({ employee_id, from: d, to: d, type: null, worked: true })),
  ];
}

/** Two leaves that are one: same kind, pay and note, one right after the other, at most a year together. */
export const joinsOn = (a: Stored, b: Stored) =>
  a.type === b.type && a.pay_percent === b.pay_percent && a.note === b.note && addDays(a.end_date, 1) === b.start_date && calendarDays(a.start_date, b.end_date) <= 366;

/** "5–7, 12 Jan": days of one month in a line, for the payslip. */
export function dayList(spans: { start_date: string; end_date: string }[], month: string): string {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const first = `${month}-01`; const last = `${month}-31`;
  const parts = spans
    .filter((s) => s.start_date <= last && s.end_date >= first)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .map((s) => {
      const a = s.start_date < first ? 1 : Number(s.start_date.slice(8));
      const b = s.end_date > last ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() : Number(s.end_date.slice(8));
      return a === b ? `${a}` : `${a}–${b}`;
    });
  return parts.length ? `${parts.join(', ')} ${MONTHS[Number(month.slice(5)) - 1]}` : '';
}
