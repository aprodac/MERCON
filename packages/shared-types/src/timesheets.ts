/**
 * Daily timesheets on job order work and the client's sign-off per day (Multi-service phase 3).
 * GET /job-orders/:id/work/:workId/timesheets returns a TimesheetView.
 */

export interface TimesheetRow {
  id: string;
  /** The crew member; null = the machine itself or someone not in the register (see label). */
  worker: { id: string; name: string; trade: string | null } | null;
  label: string | null;
  /** "07:00" */
  start_time: string | null;
  end_time: string | null;
  break_minutes: number;
  hours: number;
  notes: string | null;
}

export interface TimesheetSignoff {
  signer_name: string;
  signer_role: string | null;
  signed_at: string;
  /** Image data URL (PNG from the web, SVG from the phone). */
  signature: string;
  /** The operator who took the signature. */
  signed_by: string | null;
}

export interface TimesheetDay {
  /** YYYY-MM-DD */
  day: string;
  total_hours: number;
  rows: TimesheetRow[];
  signoff: TimesheetSignoff | null;
}

export interface TimesheetSummary {
  units: number;
  cost: number;
  hours: number;
  days_signed: number;
  people: { name: string; units: number; hours: number }[];
}

export interface TimesheetView {
  work: {
    id: string; work_no: number; status: string; headcount: number; resource_label: string | null;
    what: string; service: string; rate_unit: string; order_ref: string | null;
  };
  crew: { id: string; name: string; trade: string | null; role: string | null; is_lead: boolean; provider: string | null }[];
  /** Today in the deployment time zone (YYYY-MM-DD); later days can't be filled. */
  today: string;
  /** Why nothing can change (billed, cancelled…), or null. */
  locked: string | null;
  /** The signed days, summed (null: none signed, or a whole-job line). */
  summary: TimesheetSummary | null;
  days: TimesheetDay[];
}

/** PUT …/timesheets/:day */
export interface TimesheetDayPayload {
  rows: {
    worker_id?: string | null;
    label?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    break_minutes?: number;
    hours?: number | null;
    notes?: string | null;
  }[];
}

/** POST …/timesheets/:day/sign */
export interface TimesheetSignPayload {
  signer_name: string;
  signer_role?: string | null;
  signature: string;
}

/** A work entry's timesheet state on the order page. */
export interface WorkTimesheetState {
  /** Billed units from signed days (all people); null = billing uses the work's own units. */
  units: number | null;
  hours: number | null;
  days_signed: number;
  /** Filled-in days waiting for the client's signature. */
  days_open: number;
  people: { name: string; units: number; hours: number }[];
  last_signed: string | null;
}

/** Hours between two "HH:mm" times less a break, to the quarter hour; a finish before the start runs past midnight. */
export function sheetHours(start: string | null | undefined, end: string | null | undefined, breakMinutes = 0): number | null {
  const m = (t: string | null | undefined) => {
    const x = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((t ?? '').trim());
    return x ? Number(x[1]) * 60 + Number(x[2]) : null;
  };
  const a = m(start); const b = m(end);
  if (a == null || b == null) return null;
  const span = b > a ? b - a : b + 24 * 60 - a;
  return Math.round((Math.max(0, span - Math.max(0, breakMinutes)) / 60) * 4) / 4;
}
