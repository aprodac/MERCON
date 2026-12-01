/**
 * Workers register (job orders, multi-service manpower): people who work on site but are not
 * drivers — our own staff, or a partner's people (third-party manpower). Records only: workers
 * never sign in. API: /api/workers (module `job-orders`, Admin + Operator).
 */

/** Trades offered as quick picks; any other trade can be typed. */
export const WORKER_TRADES = [
  'Labourer', 'Helper', 'Rigger', 'Signalman', 'Crane operator', 'Forklift operator', 'Equipment operator',
  'Welder', 'Electrician', 'Packer', 'Loader', 'Supervisor', 'Foreman', 'Safety officer',
] as const;

/** Days before expiry that an Iqama shows as due (Needs you, lists). */
export const IQAMA_WARN_DAYS = 30;

export type IqamaStatus = 'none' | 'valid' | 'due' | 'expired';

/** Whole days from `now` to the expiry (negative once expired); null without a date. */
export function daysUntilIqama(expiry: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!expiry) return null;
  const t = new Date(expiry).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((t - now.getTime()) / 86_400_000);
}

/** none = no date · expired · due = within IQAMA_WARN_DAYS · valid. */
export function iqamaStatus(expiry: string | Date | null | undefined, now: Date = new Date()): IqamaStatus {
  const d = daysUntilIqama(expiry, now);
  if (d === null) return 'none';
  if (d < 0) return 'expired';
  return d <= IQAMA_WARN_DAYS ? 'due' : 'valid';
}

export interface WorkerRecord {
  id: string;
  ref_id: string | null;
  name: string;
  trade: string | null;
  phone: string | null;
  nationality: string | null;
  iqama_number: string | null;
  /** ISO date-time or null. */
  iqama_expiry: string | null;
  iqama_status: IqamaStatus;
  /** Whole days to the Iqama's expiry; negative once expired. */
  iqama_days: number | null;
  cost_per_hour: number | null;
  cost_per_day: number | null;
  /** Supplying partner (third-party manpower); null = our own. */
  provider: { id: string; name: string } | null;
  notes: string | null;
  is_active: boolean;
  /** The job they're on today, if any (list only). */
  today?: { order_id: string; order_ref: string | null; what: string } | null;
  /** Their work entries, latest first (single worker only). */
  jobs?: WorkerJob[];
  created_at: string;
  updated_at: string;
}

export interface WorkersSummary {
  total: number;
  own: number;
  partner: number;
  iqama_due: number;
  iqama_expired: number;
  inactive: number;
  /** Active workers named on a work entry that covers today. */
  on_job_today: number;
}

/* ─── Crew on job order work (Multi-service phase 2) ─────────────────────── */

/** Another work entry a worker is booked on, on at least one of the same days. */
export interface CrewClash {
  work_id: string;
  work_no: number;
  order_id: string;
  order_ref: string | null;
  /** What the work is: "Crane 50 TON", "Labourer"… */
  what: string;
  /** Shared days (YYYY-MM-DD), first few. */
  days: string[];
}

/** A worker as shown on a crew or in the crew picker. */
export interface CrewWorker {
  id: string;
  ref_id: string | null;
  name: string;
  trade: string | null;
  phone: string | null;
  provider: { id: string; name: string } | null;
  iqama_status: IqamaStatus;
  /** Removed from the register or inactive: stays on old crews, can't be added to new ones. */
  unavailable: boolean;
  clashes: CrewClash[];
}

/** A named member of a work entry's crew. */
export interface CrewMember extends CrewWorker {
  member_id: string;
  /** Role on this job; null = their trade. */
  role: string | null;
  is_lead: boolean;
}

/** GET /job-orders/:id/work/:workId/crew-options */
export interface CrewOptions {
  /** Days the work takes up (YYYY-MM-DD); empty when it has no start yet. */
  days: string[];
  supplier: { kind: 'own' | 'partner'; partner: { id: string; name: string } | null };
  headcount: number;
  service: string;
  workers: (CrewWorker & { on_crew: boolean })[];
}

/** PUT /job-orders/:id/work/:workId/crew body. */
export interface CrewPayload {
  members: { worker_id: string; role?: string | null; is_lead?: boolean }[];
  allow_clash?: boolean;
}

/** A work entry a worker is (or was) named on — the worker's jobs. */
export interface WorkerJob {
  work_id: string;
  work_no: number;
  order_id: string;
  order_ref: string | null;
  customer: string | null;
  what: string;
  status: string;
  role: string | null;
  is_lead: boolean;
  start: string | null;
  end: string | null;
  /** First and last calendar day it takes up (YYYY-MM-DD, deployment time zone); null without a start. */
  first_day: string | null;
  last_day: string | null;
}
