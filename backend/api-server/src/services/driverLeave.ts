/**
 * Driver leave (module `driver-leave`, opt-in): whole days off, first and last day included, in
 * the deployment's time zone. Approved leave keeps the driver off trips on those days; asked-for
 * leave only shows. Nothing here runs when the module is off, so a deployment without it (Mercon)
 * behaves exactly as before.
 */
import { DriverLeaveStatus, TripStatus, type DriverLeaveType } from '@prisma/client';
import { DRIVER_LEAVE_TYPE_LABEL, addDaysToDateStr, dateInZone } from '@mercon/shared-types';
import { prisma } from '../db';
import { getEnabledModules } from '../controllers/settingsController';
import { deploymentTimezone } from './sameDayTrips';

export const LEAVE_MODULE = 'driver-leave';

export async function leaveEnabled(): Promise<boolean> {
  return (await getEnabledModules()).has(LEAVE_MODULE);
}

// ─── Pure day helpers (tested in tests/driverLeave.test.ts) ─────────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`));

/** A @db.Date value as "YYYY-MM-DD". */
export const dayOf = (d: Date) => d.toISOString().slice(0, 10);
/** "YYYY-MM-DD" as the value Prisma stores in a @db.Date column. */
export const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysToDateStr(d, 1)) out.push(d);
  return out;
}

/** Two inclusive day ranges share at least one day. */
export const overlaps = (aFrom: string, aTo: string, bFrom: string, bTo: string) => aFrom <= bTo && bFrom <= aTo;

/** The days a trip covers in the deployment time zone; a trip with no end is taken as 4 h (the clash rule). */
export function tripDaySpan(start: Date, end: Date | null, tz: string): { from: string; to: string } {
  const s = start.getTime();
  const e = end && end.getTime() > s ? end.getTime() : s + 4 * 3_600_000;
  // The end instant itself belongs to the previous day when it is exactly midnight.
  return { from: dateInZone(s, tz), to: dateInZone(e - 1, tz) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "3 Dec", "3–7 Dec", "28 Dec – 2 Jan" (years only when they differ from each other). */
export function rangeText(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (from === to) return `${fd} ${MONTHS[fm - 1]}`;
  if (fy !== ty) return `${fd} ${MONTHS[fm - 1]} ${fy} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fm === tm) return `${fd}–${td} ${MONTHS[fm - 1]}`;
  return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]}`;
}

export const leaveLabel = (type: DriverLeaveType) => DRIVER_LEAVE_TYPE_LABEL[type] ?? 'Leave';

// ─── Database checks ─────────────────────────────────────────────────────────

/** Trip statuses that still need their driver (finished and cancelled trips don't). */
export const OPEN_TRIP_STATUSES: TripStatus[] = [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed];

export interface LeaveClash {
  leaveId: string;
  driverId: string;
  driverName: string;
  from: string;
  to: string;
  message: string;
}

/** A driver away on whole days: approved driver leave, or days away on the attendance sheet (HR & Payroll). */
export interface Away { id: string; driverId: string; from: string; to: string; /** "annual leave"; only "away" from the sheet, which is for Admins. */ what: string }

export async function approvedLeaveBetween(from: string, to: string, driverIds?: string[]): Promise<Away[]> {
  const on = await getEnabledModules();
  const days = { start_date: { lte: dateOf(to) }, end_date: { gte: dateOf(from) } };
  const [asked, sheet] = await Promise.all([
    on.has(LEAVE_MODULE) ? prisma.driverLeave.findMany({ where: { status: DriverLeaveStatus.Approved, ...days, ...(driverIds ? { driverId: { in: driverIds } } : {}) } }) : [],
    on.has('payroll') ? prisma.employeeLeave.findMany({
      // Half a day absent still leaves half a day to drive
      where: { ...days, NOT: { type: 'Absent', pay_percent: { gt: 0, lt: 100 } }, employee: { deletedAt: null, driverId: driverIds ? { in: driverIds } : { not: null } } },
      include: { employee: { select: { driverId: true } } },
    }) : [],
  ]);
  return [
    ...asked.map((l) => ({ id: l.id, driverId: l.driverId, from: dayOf(l.start_date), to: dayOf(l.end_date), what: `on ${leaveLabel(l.type).toLowerCase()}` })),
    ...sheet.map((l) => ({ id: l.id, driverId: l.employee.driverId!, from: dayOf(l.start_date), to: dayOf(l.end_date), what: 'away' })),
  ].sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Approved leave of any of `driverIds` on a day the trip [start, end] covers — or null. Returns
 * null when the trip has no start or both modules are off.
 */
export async function findLeaveClash(opts: { driverIds: (string | null | undefined)[]; start: Date | null; end?: Date | null; tz?: string }): Promise<LeaveClash | null> {
  const ids = [...new Set(opts.driverIds.filter((x): x is string => typeof x === 'string' && x.length > 0))];
  if (!opts.start || !ids.length) return null;
  const tz = opts.tz ?? (await deploymentTimezone());
  const span = tripDaySpan(opts.start, opts.end ?? null, tz);
  const [hit] = await approvedLeaveBetween(span.from, span.to, ids);
  if (!hit) return null;
  const driver = await prisma.driver.findUnique({ where: { id: hit.driverId }, select: { first_name: true, last_name: true } });
  const name = [driver?.first_name, driver?.last_name].filter(Boolean).join(' ') || 'The driver';
  return {
    leaveId: hit.id, driverId: hit.driverId, driverName: name, from: hit.from, to: hit.to,
    message: `${name} is ${hit.what} ${rangeText(hit.from, hit.to)}. Pick another driver or another date.`,
  };
}



/** Open trips of the driver (or as co-driver) on the days [from, to]: what approving leave would leave without a driver. */
export async function tripsDuringLeave(driverId: string, from: string, to: string, tz?: string) {
  const zone = tz ?? (await deploymentTimezone());
  const trips = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      status: { in: OPEN_TRIP_STATUSES },
      OR: [{ driverId }, { co_driver_id: driverId }],
      // A day either side covers any time zone; the exact test is below.
      planned_start: { gte: dateOf(addDaysToDateStr(from, -31)), lt: dateOf(addDaysToDateStr(to, 2)) },
    },
    select: { id: true, ref_id: true, status: true, planned_start: true, planned_end: true },
    orderBy: { planned_start: 'asc' },
  });
  return trips
    .filter((t) => t.planned_start && (() => { const s = tripDaySpan(t.planned_start!, t.planned_end, zone); return overlaps(s.from, s.to, from, to); })())
    .map((t) => ({ id: t.id, ref: t.ref_id, status: t.status, start: t.planned_start!.toISOString() }));
}
