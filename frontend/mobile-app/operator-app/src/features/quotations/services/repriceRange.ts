/** Picking trips by day for "Use this price on trips already made". Days are YYYY-MM-DD, compared as text. */
export interface DayRange { from: string | null; to: string | null }

export const idsInRange = (trips: readonly { id: string; day: string }[], { from, to }: DayRange): string[] =>
  trips.filter((t) => (!from || t.day >= from) && (!to || t.day <= to)).map((t) => t.id);

/** The whole month `back` months before the one `today` is in. */
export function monthDays(today: string, back: number): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - back, 1));
  const last = new Date(Date.UTC(y, m - back, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}
