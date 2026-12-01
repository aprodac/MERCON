/**
 * One look for the Multi-service states on the web and the phone (Multi-service phase 5): what a
 * worker's Iqama, a crew, a timesheet day, a work entry and a partner bill are called, and the cue
 * (colour meaning) each shows. Each app maps a cue to its own palette — web `Chip` tones, phone
 * `@/ui` tones — so the same state reads the same on both:
 *
 *   bad      red     can't go ahead (Iqama expired)
 *   warn     amber   needs someone (Iqama due, double-booked, day to sign, crew to name)
 *   good     green   ready / done (signed, crew complete, paid)
 *   info     blue    happening now (on site, on a job today)
 *   partner  violet  a partner's people, equipment or bill
 *   quiet    grey    nothing to do (our own, planned, draft, no date)
 */
import { IQAMA_WARN_DAYS, type IqamaStatus } from './workers';

export type Cue = 'bad' | 'warn' | 'good' | 'info' | 'partner' | 'quiet';

export interface Look {
  cue: Cue;
  /** Plain words for a chip: "Iqama expired 28 Nov 2026". */
  label: string;
  /** Fewer words, for a tight spot: "Expired". */
  short: string;
}

const dayMonthYear = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

/** A worker's Iqama: expired (red), due within IQAMA_WARN_DAYS (amber), valid (green), no date (grey). */
export function iqamaLook(w: { iqama_status: IqamaStatus; iqama_days?: number | null; iqama_expiry?: string | null }): Look {
  switch (w.iqama_status) {
    case 'expired': return { cue: 'bad', label: `Iqama expired${w.iqama_expiry ? ` ${dayMonthYear(w.iqama_expiry)}` : ''}`, short: 'Iqama expired' };
    case 'due': {
      const left = w.iqama_days == null ? `due in ${IQAMA_WARN_DAYS} days` : w.iqama_days <= 0 ? 'expires today' : `${w.iqama_days} day${w.iqama_days === 1 ? '' : 's'} left`;
      return { cue: 'warn', label: `Iqama ${left}`, short: 'Iqama due' };
    }
    case 'valid': return { cue: 'good', label: `Iqama to ${dayMonthYear(w.iqama_expiry)}`, short: 'Iqama valid' };
    default: return { cue: 'quiet', label: 'No Iqama date', short: 'No Iqama date' };
  }
}

/** Who supplies a worker or a line: our own (grey) or the partner, by name (violet). */
export function supplierLook(partner: string | null | undefined): Look {
  return partner ? { cue: 'partner', label: partner, short: 'Partner' } : { cue: 'quiet', label: 'Our own', short: 'Own' };
}

/** A work entry (a crew or a machine on an order). */
export function workLook(status: string, late?: boolean): Look {
  if (late && status === 'Planned') return { cue: 'warn', label: 'Not started', short: 'Late' };
  switch (status) {
    case 'InProgress': return { cue: 'info', label: 'On site', short: 'On site' };
    case 'Done': return { cue: 'good', label: 'Done', short: 'Done' };
    case 'Cancelled': return { cue: 'quiet', label: 'Cancelled', short: 'Cancelled' };
    default: return { cue: 'quiet', label: 'Planned', short: 'Planned' };
  }
}

/** How many of the people a crew is for are named. */
export function crewLook(named: number, wanted: number): Look {
  if (wanted <= 0 || named >= wanted) return { cue: 'good', label: `${named} of ${Math.max(wanted, named)} named`, short: `${named}/${Math.max(wanted, named)}` };
  return { cue: 'warn', label: named ? `${named} of ${wanted} named` : `${wanted} to name`, short: `${named}/${wanted}` };
}

/** A named crew member: Iqama expired (red), double-booked (amber), a partner's (violet), our own (grey). */
export function memberLook(m: { iqama_status: IqamaStatus; clashes: { order_ref: string | null }[]; provider: { name: string } | null; unavailable?: boolean }): Look {
  if (m.unavailable) return { cue: 'quiet', label: 'No longer available', short: 'Unavailable' };
  if (m.iqama_status === 'expired') return { cue: 'bad', label: 'Iqama expired', short: 'Iqama expired' };
  if (m.clashes.length) return { cue: 'warn', label: `Also on ${m.clashes[0].order_ref ?? 'another order'}`, short: 'Double-booked' };
  return supplierLook(m.provider?.name);
}

/** One timesheet day: signed by the client (green), filled and waiting to be signed (amber), or not filled (grey). */
export function timesheetDayLook(day: { signoff: unknown | null; rows: unknown[]; total_hours: number } | null | undefined): Look {
  if (day?.signoff) return { cue: 'good', label: 'Signed', short: 'Signed' };
  if (day && (day.rows.length || day.total_hours > 0)) return { cue: 'warn', label: 'To sign', short: 'To sign' };
  return { cue: 'quiet', label: 'Not filled', short: 'Not filled' };
}

/** A work entry's timesheets on the order: days waiting to be signed come first. Null = none kept. */
export function workSheetLook(t: { days_signed: number; days_open: number; units: number | null; hours: number | null } | null | undefined, unit: 'Hour' | 'Day' | string): Look | null {
  if (!t || (!t.days_signed && !t.days_open)) return null;
  if (t.days_open) return { cue: 'warn', label: `${t.days_open} day${t.days_open === 1 ? '' : 's'} to sign`, short: 'To sign' };
  const amount = unit === 'Hour' ? `${t.units ?? t.hours ?? 0} h` : `${t.units ?? 0} ${t.units === 1 ? 'day' : 'days'}`;
  return { cue: 'good', label: `${amount} signed`, short: 'Signed' };
}

/** A supplier bill holding a partner's work. */
export function partnerBillLook(status: string): Look {
  switch (status) {
    case 'Approved': return { cue: 'info', label: 'Approved', short: 'Approved' };
    case 'PartiallyPaid': return { cue: 'warn', label: 'Part paid', short: 'Part paid' };
    case 'Paid': return { cue: 'good', label: 'Paid', short: 'Paid' };
    case 'Void': return { cue: 'quiet', label: 'Void', short: 'Void' };
    default: return { cue: 'quiet', label: 'Draft', short: 'Draft' };
  }
}
