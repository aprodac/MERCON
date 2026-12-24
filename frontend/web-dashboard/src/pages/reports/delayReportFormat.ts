/** Periods and formatting shared by the delay report pages (web). Days are in the deployment zone. */

export const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
] as const;

/** yyyy-mm-dd today in the zone. */
export const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

export const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function resolvePeriod(id: string, tz: string, from?: string | null, to?: string | null): { start: string; end: string } {
  const today = todayIn(tz);
  switch (id) {
    case 'custom':
      if (from && to && from <= to) return { start: from, end: to };
      return { start: addDays(today, -6), end: today };
    case 'today':
      return { start: today, end: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { start: y, end: y };
    }
    case 'month':
      return { start: `${today.slice(0, 8)}01`, end: today };
    case 'last_month': {
      const firstThis = `${today.slice(0, 8)}01`;
      const lastPrev = addDays(firstThis, -1);
      return { start: `${lastPrev.slice(0, 8)}01`, end: lastPrev };
    }
    case 'week':
    default:
      return { start: addDays(today, -6), end: today };
  }
}

/** "8 Jul – 7 Aug 2026"; the month spelled so the date can't be read two ways. */
export function fmtRange(start: string, end: string): string {
  const f = (ymd: string, year: boolean) =>
    new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  if (start === end) return f(start, true);
  return `${f(start, start.slice(0, 4) !== end.slice(0, 4))} – ${f(end, true)}`;
}

/** 95 → "1 h 35 m", 11 → "11 m". */
export function fmtMinutes(min: number): string {
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  const out = h === 0 ? `${r} m` : r === 0 ? `${h} h` : `${h} h ${r} m`;
  return min < 0 ? `−${out}` : out;
}
