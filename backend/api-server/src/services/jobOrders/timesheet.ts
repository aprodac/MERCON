/**
 * Daily timesheets on job order work (Multi-service phase 3): each person's (or the machine's)
 * hours per day, and the client's sign-off per day. Only signed days count: they set what the
 * customer is billed for (hours on hour lines, days worked on day lines) and what our own people
 * cost (their own rate from the workers register, else the line's cost). Pure functions here; the
 * controller loads and saves.
 */
import { sheetHours } from '@mercon/shared-types';
import { dayStartInZone } from '../reports/transitDelayReport';

export type SheetRate = 'Hour' | 'Day' | 'Job' | 'Trip';

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Minutes since midnight of "HH:mm", or null. */
export function minutesOf(t: string | null | undefined): number | null {
  const m = HHMM.exec((t ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * Hours between two clock times less the break, to the quarter hour. A finish at or before the
 * start runs past midnight (night shift). Null when a time is missing or invalid.
 */
export function hoursFromTimes(start: string | null | undefined, end: string | null | undefined, breakMinutes = 0): number | null {
  // Same sum as the screens use (shared-types), so what they show is what is saved.
  return sheetHours(start, end, breakMinutes);
}

/** The instant a day's clock time stands for in the deployment time zone. */
export function instantOf(day: string, time: string | null | undefined, tz: string): Date {
  const base = dayStartInZone(day, tz);
  const m = minutesOf(time);
  return new Date(base.getTime() + (m ?? 0) * 60_000);
}

export interface SheetRow {
  day: string;
  hours: number;
  worker: { id: string; name: string; cost_per_hour: number | null; cost_per_day: number | null } | null;
  label: string | null;
}

export interface SheetLine {
  rate_unit: SheetRate;
  fulfilment: 'OwnFleet' | 'ThirdParty';
  unit_cost: number | null;
}

/** Billable units of one timesheet row: its hours on hour lines, one day on day lines. */
export function rowUnits(rate: SheetRate, hours: number): number {
  if (hours <= 0) return 0;
  return rate === 'Hour' ? hours : rate === 'Day' ? 1 : 0;
}

/** What a row costs: our own worker at their own rate when set, else the line's cost per unit. */
export function rowCost(line: SheetLine, row: SheetRow): number {
  const units = rowUnits(line.rate_unit, row.hours);
  const w = row.worker;
  if (line.fulfilment === 'OwnFleet' && w) {
    if (line.rate_unit === 'Hour' && w.cost_per_hour != null) return r2(row.hours * w.cost_per_hour);
    if (line.rate_unit === 'Day' && w.cost_per_day != null) return r2(w.cost_per_day);
    if (line.rate_unit === 'Day' && w.cost_per_hour != null) return r2(row.hours * w.cost_per_hour);
  }
  return r2(units * (line.unit_cost ?? 0));
}

export interface SheetSummary {
  /** Billable units from signed days (hours or person-days). */
  units: number;
  cost: number;
  hours: number;
  days_signed: number;
  /** Per person (or machine), for the invoice line and the order page. */
  people: { name: string; units: number; hours: number }[];
}

/**
 * The signed part of a work entry's timesheets. Null when nothing is signed yet, or on a whole-job
 * line (a job is billed once, whatever the hours) — then billing falls back to the work's units.
 */
export function signedSummary(line: SheetLine, rows: SheetRow[], signedDays: Set<string>): SheetSummary | null {
  if (line.rate_unit !== 'Hour' && line.rate_unit !== 'Day') return null;
  const signed = rows.filter((r) => signedDays.has(r.day));
  if (!signed.length) return null;
  const people = new Map<string, { name: string; units: number; hours: number }>();
  let units = 0; let cost = 0; let hours = 0;
  for (const r of signed) {
    const u = rowUnits(line.rate_unit, r.hours);
    units += u; hours += r.hours; cost += rowCost(line, r);
    const key = r.worker?.id ?? `label:${r.label ?? ''}`;
    const p = people.get(key) ?? { name: r.worker?.name ?? r.label ?? 'Unnamed', units: 0, hours: 0 };
    p.units += u; p.hours += r.hours;
    people.set(key, p);
  }
  return {
    units: r2(units), cost: r2(cost), hours: r2(hours),
    days_signed: new Set(signed.map((r) => r.day)).size,
    people: [...people.values()].map((p) => ({ ...p, units: r2(p.units), hours: r2(p.hours) })),
  };
}

/** "Rashid Khan 30 h · Ali Hassan 2 days" — who worked how much, for the invoice line. */
export function peopleText(rate: SheetRate, people: SheetSummary['people']): string {
  return people.map((p) => `${p.name} ${rate === 'Hour' ? `${p.units} h` : `${p.units} day${p.units === 1 ? '' : 's'}`}`).join(' · ');
}

/** YYYY-MM-DD of a @db.Date value. */
export const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
