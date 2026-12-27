/**
 * Repeating trips on other days (Schedule / History and Monthly sets). TestFlight 27 Dec: "select
 * 7 trips from yesterday and schedule the same trip for another week or the days we wanted … only
 * 3-4 trips change drivers, rest are same".
 */
import { addDaysToDateStr } from '@mercon/shared-types';
import type { OperatorDriver, RepeatResult } from '../../../lib/operator';

/** One trip offered to be repeated. */
export interface RepeatItem {
  id: string;
  ref: string | null;
  /** Loading time as shown, "09:30". */
  time: string;
  /** Loading time (ISO), to say which copies would already be in the past. */
  loadAt: string | null;
  route: string;
  driverId: string | null;
  driverName: string | null;
  plate: string | null;
  /** A hired truck keeps its own driver. */
  hired: boolean;
}

/** Another driver for one trip, and the truck he drives (none = the trip keeps its truck). */
export interface DriverChange { driverId: string; name: string; vehicleId: string | null; plate: string | null }

const DAY = 86_400_000;
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** The days offered: from today on, without the day the trips come from. */
export const repeatDays = (today: string, count: number, sourceDay: string): string[] =>
  Array.from({ length: count }, (_, i) => addDaysToDateStr(today, i)).filter((d) => d !== sourceDay);

/** "Next 7 days": the seven days after the later of today and the source day. */
export const nextWeek = (today: string, sourceDay: string): string[] => {
  const from = sourceDay > today ? sourceDay : today;
  return Array.from({ length: 7 }, (_, i) => addDaysToDateStr(from, i + 1));
};

/** Trips whose loading time on `day` has already passed: the server leaves them out. */
export const passedOn = (items: RepeatItem[], sourceDay: string, day: string, shiftMin: number, now: number): RepeatItem[] =>
  items.filter((t) => t.loadAt && Date.parse(t.loadAt) + daysFrom(sourceDay, day) * DAY + shiftMin * 60_000 < now - 5 * 60_000);

/** The change for a picked driver; null when it is the trip's own driver again. */
export function driverChange(item: RepeatItem, d: OperatorDriver): DriverChange | null {
  if (d.id === item.driverId) return null;
  const vehicleId = d.assignedVehicleId || d.assignedVehicle?.id || null;
  return {
    driverId: d.id,
    name: `${d.first_name} ${d.last_name}`.trim(),
    vehicleId,
    plate: vehicleId ? d.assignedVehicle?.plate_number ?? d.assigned_vehicle?.plate_number ?? null : null,
  };
}

/** A result and the day it is for. */
export type DayResult = RepeatResult & { day: string };
export const resultKey = (r: { day: string; trip_id: string }) => `${r.day}|${r.trip_id}`;

/** "21 created on 3 days, 2 skipped (That time has already passed), 1 needs a decision". */
export function repeatLine(all: DayResult[]): string {
  const created = all.filter((r) => r.status === 'created');
  const skipped = all.filter((r): r is Extract<DayResult, { status: 'skipped' }> => r.status === 'skipped');
  const clashes = all.filter((r) => r.status === 'clash').length;
  const days = new Set(created.map((r) => r.day)).size;
  return [
    `${created.length} created${days > 1 ? ` on ${days} days` : ''}`,
    skipped.length ? `${skipped.length} skipped (${[...new Set(skipped.map((r) => r.reason))].join('; ')})` : '',
    clashes ? `${clashes} need${clashes === 1 ? 's' : ''} a decision` : '',
  ].filter(Boolean).join(', ');
}
