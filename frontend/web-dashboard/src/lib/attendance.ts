import { LEAVE_LABEL, dayOf, daysWorked, isPartDay, type AttendancePerson, type DayKind, type LeaveType } from '@mercon/shared-types';
import { formatDate } from '@/lib/finance/format';
import type { Leave, LeavePerson } from '@/services/payrollService';

/** A person as the sheet needs them: their trips by day, and the days a trip had set off. */
export type SheetPerson = LeavePerson & AttendancePerson<Leave> & { tripOn: Map<string, string[]> };
export function sheetPerson(p: LeavePerson): SheetPerson {
  const tripOn = new Map<string, string[]>();
  for (const t of p.trips) tripOn.set(t.day, [...(tripOn.get(t.day) ?? []), t.ref ?? 'Trip']);
  return { ...p, tripOn, worked_days: [...p.off_worked, ...p.trips.filter((t) => t.started).map((t) => t.day)] };
}

const LETTER: Record<LeaveType, string> = { Annual: 'L', Sick: 'S', Family: 'F', Hajj: 'H', Maternity: 'M', Unpaid: 'U', Absent: 'A' };
export type DayTone = DayKind | 'paid' | 'part' | 'unpaid';
export interface DayCell { tone: DayTone; mark: string; label: string; leave: Leave | null }

/** One square of the sheet. Red is always a day that costs pay; the letter says what kind of day it was. */
export function dayCell(p: SheetPerson, day: string, today: string): DayCell {
  const { kind, leave } = dayOf(p, day, today);
  if (leave) {
    const half = isPartDay(leave);
    const pay = leave.pay_percent === 100 ? 'paid' : leave.pay_percent ? `${leave.pay_percent}% pay` : 'no pay';
    return { tone: leave.pay_percent === 100 ? 'paid' : leave.pay_percent ? 'part' : 'unpaid', mark: half ? '½' : LETTER[leave.type], label: `${half ? 'Part of the day' : LEAVE_LABEL[leave.type]}, ${pay}`, leave };
  }
  const plain: Record<Exclude<DayKind, 'leave'>, [string, string]> = { work: ['✓', 'At work'], off: ['–', 'Day off'], offWorked: ['✓', 'Worked on a day off'], ahead: ['', 'Still to come'], out: ['', 'Not employed'] };
  const [mark, label] = plain[kind as Exclude<DayKind, 'leave'>];
  return { tone: kind, mark, label, leave: null };
}

export const CELL_CLASS: Record<DayTone, string> = {
  work: 'bg-chip-positive-dot/25 text-chip-positive-fg',
  offWorked: 'bg-chip-positive-dot/70 text-foreground',
  off: 'bg-muted text-muted-foreground',
  ahead: 'bg-transparent',
  out: 'bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)]',
  leave: '', // always shown as one of the three below
  paid: 'bg-chip-info-dot/25 text-chip-info-fg font-semibold',
  part: 'bg-[linear-gradient(135deg,color-mix(in_oklab,var(--chip-negative-dot)_45%,transparent)_50%,color-mix(in_oklab,var(--chip-positive-dot)_25%,transparent)_50%)] text-foreground font-semibold',
  unpaid: 'bg-chip-negative-dot/45 text-foreground font-semibold',
};

export const SHEET_LEGEND: { tone: DayTone; mark: string; label: string }[] = [
  { tone: 'work', mark: '✓', label: 'At work' }, { tone: 'unpaid', mark: 'A', label: 'No pay' }, { tone: 'part', mark: '½', label: 'Part pay' },
  { tone: 'paid', mark: 'L', label: 'Paid leave' }, { tone: 'off', mark: '–', label: 'Day off' }, { tone: 'offWorked', mark: '✓', label: 'Worked on a day off' },
];

/** The choices when a day is marked. `pay` undefined: worked out when saved (sick pay follows the days already taken). */
export const MARKS: { id: string; label: string; type: LeaveType | null; pay?: number; tone: DayTone; mark: string }[] = [
  { id: 'work', label: 'At work', type: null, tone: 'work', mark: '✓' },
  { id: 'absent', label: 'Absent, no pay', type: 'Absent', pay: 0, tone: 'unpaid', mark: 'A' },
  { id: 'half', label: 'Half day, half pay', type: 'Absent', pay: 50, tone: 'part', mark: '½' },
  { id: 'sick', label: 'Sick leave', type: 'Sick', tone: 'paid', mark: 'S' },
  { id: 'annual', label: 'Annual leave', type: 'Annual', pay: 100, tone: 'paid', mark: 'L' },
  { id: 'unpaid', label: 'Unpaid leave', type: 'Unpaid', pay: 0, tone: 'unpaid', mark: 'U' },
];
export type Mark = (typeof MARKS)[number];
/** On a day off the first choice is that they came to work, and it can be taken back. */
export const OFF_WORKED: Mark = { id: 'work', label: 'Worked on their day off', type: null, tone: 'offWorked', mark: '✓' };
export const DAY_OFF: Mark = { id: 'off', label: 'Day off', type: null, tone: 'off', mark: '–' };

/** The sheet as rows, for Excel and PDF. */
export function sheetTable(people: SheetPerson[], days: string[], today: string) {
  const heads = ['No.', 'Name', ...days.map((d) => String(Number(d.slice(8)))), 'Worked', 'Days cut', 'Pay cut amount'];
  const code = (p: SheetPerson, d: string) => { const c = dayCell(p, d, today); return c.tone === 'work' ? 'P' : c.tone === 'offWorked' ? 'W' : c.tone === 'off' ? 'O' : c.mark; };
  const rows = people.map((p) => [p.ref_id ?? '', p.name, ...days.map((d) => code(p, d)), daysWorked(p, days, today), (p.pay?.days ?? 0) + (p.pay?.typed_days ?? 0), p.pay?.amount ?? 0]);
  return { heads, rows };
}
export const SHEET_KEY = 'P at work, A absent, ½ part day, L annual leave, S sick, U unpaid leave, F family, H Hajj, M maternity, O day off, W worked on a day off';
export const spanText = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`);
