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
}
