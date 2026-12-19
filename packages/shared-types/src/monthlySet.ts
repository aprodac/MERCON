/**
 * Monthly "daily sets". A monthly customer's roster for one day is posted
 * around noon and its trucks load from 11:00 until ~02:00 the next morning.
 * By calendar date the after-midnight trucks fall on the next day, splitting
 * one roster in two. A set is therefore the calendar day of
 * (planned_start − cutoff) in the deployment time zone: loads from 00:00 to
 * 05:59 belong to the previous day's set. Derived from existing fields — no
 * schema change.
 */

/**
 * Hour of day (deployment time zone) at which a new set starts. Loads before
 * it count to the previous day. A constant for now; can become a setting.
 */
export const MONTHLY_SET_CUTOFF_HOUR = 6;

/** YYYY-MM-DD of an instant in a time zone. */
export function dayInZone(instant: Date | string, tz: string): string {
  const d = instant instanceof Date ? instant : new Date(instant);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The set day (YYYY-MM-DD) a monthly trip planned at `plannedStart` belongs to. */
export function monthlySetDay(
  plannedStart: Date | string,
  tz: string,
  cutoffHour: number = MONTHLY_SET_CUTOFF_HOUR,
): string {
  const d = plannedStart instanceof Date ? plannedStart : new Date(plannedStart);
  // Wall-clock hour in the zone (not "minus N absolute hours"), so DST days stay correct.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d));
  const day = dayInZone(d, tz);
  return hour < cutoffHour ? shiftDay(day, -1) : day;
}

/**
 * Each row's monthly set, counted from its own pickup day (Create trip, voice note 19 Dec):
 * null = automatic (no set_day sent), -1 = day before, 0 = pickup day, 1 = day after.
 */
export function withSetDayOffset<R extends { planned_start?: string | null; set_day?: string | null }>(
  rows: R[], offset: number | null, tz: string,
): R[] {
  if (offset === null) return rows;
  return rows.map((r) => (r.planned_start ? { ...r, set_day: shiftDay(dayInZone(r.planned_start, tz), offset) } : r));
}

/** Shift a YYYY-MM-DD by whole days (calendar arithmetic, no zone involved). */
export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + delta));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}
