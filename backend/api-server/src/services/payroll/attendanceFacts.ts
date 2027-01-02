/** What the attendance sheet shows beside the leave: trips, days off, and what the days cost each person this month. */
import { TripStatus } from '@prisma/client';
import { addDays, dayList, monthEnd, monthStart } from '@mercon/shared-types';
import { prisma } from '../../db';
import { eachDay, tripDaySpan } from '../driverLeave';
import { figures, leaveIn, NO_INPUTS } from './runs';
import { companyTz, salariesOf, toPackage } from './salaries';
import { getPayrollSettings, rulesOf } from './settings';

const day = (d: Date) => d.toISOString().slice(0, 10);
type Person = Parameters<typeof figures>[0];

export interface TripDay { day: string; ref: string | null; /** It set off: the driver was working. */ started: boolean }
const UNDERWAY: TripStatus[] = [TripStatus.InTransit, TripStatus.Completed, TripStatus.Invoiced];

/** The days of the month each driver had a trip, as driver or co-driver. */
async function tripDays(month: string, driverIds: string[], tz: string): Promise<Map<string, TripDay[]>> {
  const out = new Map<string, TripDay[]>();
  if (!driverIds.length) return out;
  const first = monthStart(month); const last = monthEnd(month);
  // Trips can start in the month before; a day more on each side covers any time zone
  const window = { gte: new Date(addDays(first, -32)), lt: new Date(addDays(last, 2)) };
  const trips = await prisma.trip.findMany({
    where: {
      deletedAt: null, status: { notIn: [TripStatus.Cancelled, TripStatus.Draft] },
      AND: [{ OR: [{ driverId: { in: driverIds } }, { co_driver_id: { in: driverIds } }] }, { OR: [{ actual_start: window }, { actual_start: null, planned_start: window }] }],
    },
    select: { ref_id: true, status: true, driverId: true, co_driver_id: true, planned_start: true, planned_end: true, actual_start: true, actual_end: true },
  });
  const wanted = new Set(driverIds);
  for (const t of trips) {
    const span = tripDaySpan((t.actual_start ?? t.planned_start)!, t.actual_end ?? t.planned_end, tz);
    const from = span.from < first ? first : span.from; const to = span.to > last ? last : span.to;
    const started = !!t.actual_start || UNDERWAY.includes(t.status);
    for (const id of new Set([t.driverId, t.co_driver_id])) {
      if (id && wanted.has(id)) out.set(id, [...(out.get(id) ?? []), ...eachDay(from, to).map((d) => ({ day: d, ref: t.ref_id, started }))]);
    }
  }
  return out;
}

export interface MonthPay { days: number; /** Typed in the payroll by hand, on top of the sheet. */ typed_days: number; /** Null without a salary. */ amount: number | null }

export async function attendanceFacts(month: string, people: Person[]) {
  const tz = await companyTz();
  const [settings, run, lost, salaries, trips] = await Promise.all([
    getPayrollSettings(),
    prisma.payrollRun.findUnique({ where: { month }, select: { id: true, status: true, items: { select: { employeeId: true, included: true, leave_days: true, absent_days: true, absence_amount: true } } } }),
    leaveIn(prisma, month, people.map((e) => e.id)),
    salariesOf(prisma, people),
    tripDays(month, people.flatMap((e) => (e.driverId ? [e.driverId] : [])), tz),
  ]);
  const rules = rulesOf(settings);
  const pay = new Map<string, MonthPay>();
  for (const e of people) {
    const i = run?.items.find((x) => x.employeeId === e.id && x.included);
    if (i) { pay.set(e.id, { days: Number(i.leave_days), typed_days: Number(i.absent_days), amount: Number(i.absence_amount) }); continue; }
    const leave_days = lost.get(e.id) ?? 0;
    const f = figures(e, (salaries.get(e.id) ?? []).map((s) => toPackage(s, tz)), { ...NO_INPUTS, leave_days }, month, rules);
    pay.set(e.id, { days: leave_days, typed_days: 0, amount: f.days_paid ? f.absence_amount : null });
  }
  return { run: run && { id: run.id, status: run.status }, weekly_off: settings.weekly_off, trips, pay };
}

/** Which days cost pay, for the payslip: "No pay: 5–6 Jan · 50% pay: 7 Jan". */
export async function lostDays(month: string, employeeIds: string[]): Promise<Map<string, string>> {
  const rows = await prisma.employeeLeave.findMany({ where: { employeeId: { in: employeeIds }, pay_percent: { lt: 100 }, start_date: { lte: new Date(monthEnd(month)) }, end_date: { gte: new Date(monthStart(month)) } }, orderBy: { start_date: 'asc' } });
  const out = new Map<string, string>();
  for (const id of employeeIds) {
    const own = rows.filter((r) => r.employeeId === id);
    const line = [...new Set(own.map((r) => r.pay_percent))].sort((a, b) => a - b)
      .map((p) => `${p ? `${p}% pay` : 'No pay'}: ${dayList(own.filter((r) => r.pay_percent === p).map((r) => ({ start_date: day(r.start_date), end_date: day(r.end_date) })), month)}`).join(' · ');
    if (line) out.set(id, line);
  }
  return out;
}
