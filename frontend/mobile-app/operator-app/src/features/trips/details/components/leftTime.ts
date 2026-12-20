import { isoToWall } from '@mercon/shared-types';

const MIN = 60_000;
const DAY_MIN = 24 * 60;
const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/**
 * Left, from the clock on the wheel: that clock on the day Left is on (else Arrived's day). The
 * wheel never changes the day — only ‹ › does. A Left earlier than Arrived stays on its day and the
 * screen says so ("Left is before arrived — after midnight? Move it to 21 Dec"), so the operator
 * decides (voice note 19 Dec: "just give a notification … when the date changes by itself it's a
 * problem"). Before, a clock under Arrived's jumped to the next day by itself (TestFlight 11 Nov),
 * and once stuck there while the wheel spun (TestFlight 16 Nov, TRP-0269 / TRP-0293).
 */
export function leftOnClock(arrive: string, clock: string, tz: string, current?: string | null): string {
  const ref = current ?? arrive;
  const refSecs = secsOf(isoToWall(ref, tz).clock);
  return new Date(Date.parse(ref) + (secsOf(clock) - refSecs) * 1000).toISOString();
}

/** Left is before Arrived: the same Left a day later, if that is after Arrived (past midnight). */
export function leftNextDay(arrive: string | null, depart: string | null): string | null {
  if (!arrive || !depart || Math.floor(Date.parse(depart) / MIN) >= Math.floor(Date.parse(arrive) / MIN)) return null;
  const next = Date.parse(depart) + DAY_MIN * MIN;
  return next > Date.parse(arrive) ? new Date(next).toISOString() : null;
}

/** Minutes at the stop when Left is many hours after Arrived — worth a second look ("23 h 57 min"). */
export function longStayMin(arrive: string | null, depart: string | null): number | null {
  if (!arrive || !depart) return null;
  const m = Math.round((Date.parse(depart) - Date.parse(arrive)) / MIN);
  return m >= 12 * 60 ? m : null;
}

export const stayText = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
