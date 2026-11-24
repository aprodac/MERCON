/** Periods and formatting for the operator app's reports. Days are in Riyadh (deployment zone). */
export const TZ = 'Asia/Riyadh';

export type PeriodId = 'today' | 'yesterday' | 'week' | 'month' | 'last_month';
export const PERIODS: [PeriodId, string][] = [['yesterday', 'Yesterday'], ['today', 'Today'], ['week', '7 days'], ['month', 'This month'], ['last_month', 'Last month']];

export const todayIn = (tz = TZ) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

export const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function periodRange(id: PeriodId, tz = TZ): { start: string; end: string } {
  const today = todayIn(tz);
  if (id === 'today') return { start: today, end: today };
  if (id === 'yesterday') { const y = addDays(today, -1); return { start: y, end: y }; }
  if (id === 'month') return { start: `${today.slice(0, 8)}01`, end: today };
  if (id === 'last_month') { const last = addDays(`${today.slice(0, 8)}01`, -1); return { start: `${last.slice(0, 8)}01`, end: last }; }
  return { start: addDays(today, -6), end: today };
}

/** "16 Nov" / "1 – 17 Nov 2026". */
export function rangeText(start: string, end: string): string {
  const f = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  if (start === end) return f(start, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${f(start, { day: 'numeric', month: 'short' })} – ${f(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** 95 → "1 h 35 m". */
export function mins(min: number | null | undefined): string {
  if (min == null) return '—';
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h === 0 ? `${r} m` : r === 0 ? `${h} h` : `${h} h ${r} m`;
}

export const dayText = (iso: string | null, tz = TZ) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: tz }) : '—';
