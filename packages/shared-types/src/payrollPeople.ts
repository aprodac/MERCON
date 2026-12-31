/**
 * Leave, end of service and loan arithmetic, used by the API to pay and post and by the web to show
 * the result while someone types. Days are company-local YYYY-MM-DD. The legal defaults follow the
 * Saudi Labour Law as published for 2026 (Articles 84, 85, 109 and 117).
 */
import { monthEnd, monthStart, payR2 } from './payroll';

const DAY = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(ms(day) + n * DAY);
/** Calendar days from a to b, both counted; 0 when b is before a. */
export const calendarDays = (a: string, b: string) => Math.max(0, Math.round((ms(b) - ms(a)) / DAY) + 1);
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

/* ── Leave ─────────────────────────────────────────────────────────────── */

export const LEAVE_TYPES = ['Annual', 'Sick', 'Family', 'Hajj', 'Maternity', 'Unpaid', 'Absent'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export const LEAVE_LABEL: Record<LeaveType, string> = {
  Annual: 'Annual leave', Sick: 'Sick leave', Family: 'Marriage, birth or death', Hajj: 'Hajj leave', Maternity: 'Maternity leave', Unpaid: 'Unpaid leave', Absent: 'Absent without leave',
};
/** How much of the salary is paid on these days, unless someone chooses otherwise. */
export const LEAVE_PAY: Record<LeaveType, number> = { Annual: 100, Sick: 100, Family: 100, Hajj: 100, Maternity: 100, Unpaid: 0, Absent: 0 };

export interface LeaveSpan { type: string; start_date: string; end_date: string; pay_percent: number }

/** The days of a leave that fall between two days. */
export const leaveOverlap = (l: { start_date: string; end_date: string }, from: string, to: string) => calendarDays(later(l.start_date, from), earlier(l.end_date, to));

/** Days of pay lost to leave in a month: a day at 75% pay counts as a quarter. */
export const unpaidLeaveDays = (leaves: LeaveSpan[], month: string) =>
  payR2(leaves.reduce((t, l) => t + (leaveOverlap(l, monthStart(month), monthEnd(month)) * (100 - l.pay_percent)) / 100, 0));

/** Sick pay by law: the first 30 days of a year in full, the next 60 at 75%, the next 30 unpaid. */
export const sickPayPercent = (daysUsedThisYear: number) => (daysUsedThisYear < 30 ? 100 : daysUsedThisYear < 90 ? 75 : 0);

/** Whole years and the part of the year after them, from the first day to the last day worked. */
export function serviceYears(joined: string, lastDay: string): number {
  if (lastDay < joined) return 0;
  const end = addDays(lastDay, 1);
  const [y, m, d] = joined.split('-').map(Number);
  const anniversary = (n: number) => iso(Date.UTC(y + n, m - 1, d));
  let whole = Number(end.slice(0, 4)) - y;
  if (anniversary(whole) > end) whole -= 1;
  return whole + (ms(end) - ms(anniversary(whole))) / (ms(anniversary(whole + 1)) - ms(anniversary(whole)));
}

/** 21 days a year, 30 from the fifth year on, unless the contract gives more. */
export const annualLeaveDays = (joined: string, on: string, agreed: number | null) => agreed ?? (serviceYears(joined, addDays(on, -1)) >= 5 ? 30 : 21);

export interface LeaveBalance { earned: number; taken: number; booked: number; left: number; per_year: number; since: string }

/**
 * Annual leave earned day by day since `since` (plus what was brought in), less what was taken.
 * Leave is counted in calendar days, as the law does.
 */
export function leaveBalance(p: { joined: string; since: string; brought_in: number; agreed: number | null; leaves: { type: string; start_date: string; end_date: string }[]; on: string }): LeaveBalance {
  const since = later(p.since, p.joined);
  const fifth = `${Number(p.joined.slice(0, 4)) + 5}${p.joined.slice(4)}`;
  const span = (a: string, b: string) => calendarDays(a, b) / 365;
  const earned = p.agreed !== null ? span(since, p.on) * p.agreed
    : span(since, earlier(p.on, addDays(fifth, -1))) * 21 + span(later(since, fifth), p.on) * 30;
  const annual = p.leaves.filter((l) => l.type === 'Annual');
  const taken = annual.reduce((t, l) => t + leaveOverlap(l, since, p.on), 0);
  const booked = annual.reduce((t, l) => t + leaveOverlap(l, later(since, addDays(p.on, 1)), '9999-12-31'), 0);
  const total = payR2(p.brought_in + earned);
  return { earned: total, taken, booked, left: payR2(total - taken), per_year: annualLeaveDays(p.joined, p.on, p.agreed), since };
}

/* ── End of service ────────────────────────────────────────────────────── */

export const LEAVING_REASONS = ['Ended', 'Resigned', 'Dismissed'] as const;
export type LeavingReason = (typeof LEAVING_REASONS)[number];
export const LEAVING_REASON_LABEL: Record<LeavingReason, string> = {
  Ended: 'The contract ended or the company let them go', Resigned: 'They resigned', Dismissed: 'Dismissed for misconduct (Article 80)',
};

export interface EndOfService { years: number; full: number; share: number; amount: number }

/** Half a month's wage for each of the first five years and a month for each after; less on resigning. */
export function endOfService(p: { joined: string; last_day: string; monthly_wage: number; reason: LeavingReason }): EndOfService {
  const years = serviceYears(p.joined, p.last_day);
  const full = payR2(p.monthly_wage * (Math.min(years, 5) * 0.5 + Math.max(0, years - 5)));
  const share = p.reason === 'Dismissed' ? 0 : p.reason === 'Ended' ? 1 : years < 2 ? 0 : years < 5 ? 1 / 3 : years < 10 ? 2 / 3 : 1;
  return { years: Math.round(years * 100) / 100, full, share, amount: payR2(full * share) };
}

/** What unused leave is worth: a thirtieth of the monthly wage a day. */
export const leaveValue = (days: number, monthlyWage: number) => payR2((Math.max(0, days) * monthlyWage) / 30);

/* ── Loans ─────────────────────────────────────────────────────────────── */

export const nextMonth = (month: string, n = 1) => { const [y, m] = month.split('-').map(Number); return iso(Date.UTC(y, m - 1 + n, 1)).slice(0, 7); };

/** The month a loan is paid off when `installment` is taken back from `from` on. */
export const loanEnds = (remaining: number, installment: number, from: string) => (remaining > 0 && installment > 0 ? nextMonth(from, Math.ceil(payR2(remaining / installment) - 1e-9) - 1) : null);
