import { isoToWall } from '@mercon/shared-types';

const MIN = 60_000;
const DAY_MIN = 24 * 60;
const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/**
 * Left, from the clock on the wheel: the first time at or after Arrived that shows that clock —
 * the same day, or the next day when the clock is earlier than Arrived's (past midnight).
 *
 * Worked out from Arrived on every turn, never from the Left shown before: the wheel reports every
 * tick while it spins, and a tick that passed below Arrived used to move Left to the next day and
 * leave it there ("Arrived 04:55 16 Nov, Left 04:53 17 Nov, 23 h 57 min at the stop", TestFlight
 * 16 Nov TRP-0269; "Arrived 00:21, Left 00:22 the next day, 24 h 01 min", TRP-0293 #9778).
 * Whole days the operator added with › (current a day or more after Arrived) are kept.
 */
export function leftOnClock(arrive: string, clock: string, tz: string, current?: string | null): string {
  const aMin = Math.floor(Date.parse(arrive) / MIN);
  const aClock = Math.floor(secsOf(isoToWall(arrive, tz).clock) / 60);
  const secs = secsOf(clock);
  const delta = (((Math.floor(secs / 60) - aClock) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  // A full day or more past Arrived only comes from › (one wheel tick puts Left under 24 h after it).
  const extraDays = current ? Math.max(0, Math.floor((Math.floor(Date.parse(current) / MIN) - aMin) / DAY_MIN)) : 0;
  return new Date((aMin + delta + extraDays * DAY_MIN) * MIN + (secs % 60) * 1000).toISOString();
}

/** Minutes at the stop when Left is many hours after Arrived — worth a second look ("23 h 57 min"). */
export function longStayMin(arrive: string | null, depart: string | null): number | null {
  if (!arrive || !depart) return null;
  const m = Math.round((Date.parse(depart) - Date.parse(arrive)) / MIN);
  return m >= 12 * 60 ? m : null;
}

export const stayText = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
