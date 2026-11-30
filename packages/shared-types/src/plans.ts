/**
 * Linaul plans and trials — the rules every part uses (client API, web dashboard, Control Center).
 *
 * Plans differ by limits; modules stay per company (the Control Center sets them, add-ons are
 * priced separately except on Enterprise). Limits block adding more drivers / office users at the
 * limit; nothing that already exists ever stops working. A limit of null means no limit.
 *
 * Trials: 30 days on Business limits. Banner from 7 days before the end, then 7 days of grace
 * (everything still works), then read-only (sign in, view, print, export; no creating or changing).
 * Suspended is set by Linaul only: nobody signs in, nothing is deleted.
 */

export const PLAN_KEYS = ['starter', 'business', 'enterprise'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export interface PlanLimits {
  /** Active drivers. */
  drivers: number | null;
  /** Active office users (Admin + Operator), not counting Linaul's own accounts. */
  users: number | null;
}

export interface PlanDef {
  key: PlanKey;
  label: string;
  description: string;
  limits: PlanLimits;
  /** Add-on modules (registry tier 'add-on') are included, not priced separately. */
  addOnsIncluded: boolean;
}

export const PLANS: readonly PlanDef[] = [
  { key: 'starter', label: 'Starter', description: 'Small fleets: core and standard modules.', limits: { drivers: 10, users: 3 }, addOnsIncluded: false },
  { key: 'business', label: 'Business', description: 'Growing fleets: the same modules with room to grow.', limits: { drivers: 50, users: 10 }, addOnsIncluded: false },
  { key: 'enterprise', label: 'Enterprise', description: 'No limits, add-on modules included.', limits: { drivers: null, users: null }, addOnsIncluded: true },
];

export const planDef = (key: string | null | undefined): PlanDef | undefined => PLANS.find((p) => p.key === key);

/** Trial length, the warning before it ends, and the grace after it. */
export const TRIAL_DAYS = 30;
export const TRIAL_WARN_DAYS = 7;
export const TRIAL_GRACE_DAYS = 7;
/** Plan whose limits a trial uses. */
export const TRIAL_PLAN: PlanKey = 'business';
/** Share of a limit at which a warning shows. */
export const LIMIT_WARN_SHARE = 0.8;

/** What Linaul sets: normal, forced read-only, or suspended. */
export type AccessSetting = 'full' | 'read_only' | 'suspended';

/** What the company gets now, after the trial dates are applied. */
export type AccessState = 'full' | 'trial' | 'trial_ending' | 'grace' | 'read_only' | 'suspended';

export interface AccessInfo {
  state: AccessState;
  /** Can people create and change things? */
  canWrite: boolean;
  /** Can people sign in? */
  canSignIn: boolean;
  /** Whole days until the next step (trial end, or the end of grace); null when nothing is due. */
  daysLeft: number | null;
  /** When read-only starts because of the trial (trial end + grace); null without a trial. */
  readOnlyFrom: string | null;
  /** Read-only because the trial and its grace are over (not because Linaul set it). */
  trialOver: boolean;
}

const DAY = 86_400_000;

export function accessInfo(setting: AccessSetting | string | null | undefined, trialEndsAt: Date | string | null | undefined, now: Date = new Date()): AccessInfo {
  if (setting === 'suspended') return { state: 'suspended', canWrite: false, canSignIn: false, daysLeft: null, readOnlyFrom: null, trialOver: false };
  const end = trialEndsAt ? new Date(trialEndsAt) : null;
  const valid = end && !Number.isNaN(end.getTime());
  const readOnlyFrom = valid ? new Date(end!.getTime() + TRIAL_GRACE_DAYS * DAY) : null;
  const t = now.getTime();
  const trialOver = !!readOnlyFrom && t >= readOnlyFrom.getTime();
  if (setting === 'read_only') return { state: 'read_only', canWrite: false, canSignIn: true, daysLeft: null, readOnlyFrom: readOnlyFrom?.toISOString() ?? null, trialOver };
  if (!valid) return { state: 'full', canWrite: true, canSignIn: true, daysLeft: null, readOnlyFrom: null, trialOver: false };
  if (t < end!.getTime()) {
    const daysLeft = Math.ceil((end!.getTime() - t) / DAY);
    return { state: daysLeft <= TRIAL_WARN_DAYS ? 'trial_ending' : 'trial', canWrite: true, canSignIn: true, daysLeft, readOnlyFrom: readOnlyFrom!.toISOString(), trialOver: false };
  }
  if (t < readOnlyFrom!.getTime()) {
    return { state: 'grace', canWrite: true, canSignIn: true, daysLeft: Math.ceil((readOnlyFrom!.getTime() - t) / DAY), readOnlyFrom: readOnlyFrom!.toISOString(), trialOver: false };
  }
  return { state: 'read_only', canWrite: false, canSignIn: true, daysLeft: null, readOnlyFrom: readOnlyFrom!.toISOString(), trialOver: true };
}

export type LimitLevel = 'ok' | 'near' | 'full' | 'over';

/** How close a count is to its limit (null limit = no limit). */
export function limitLevel(count: number, limit: number | null | undefined): LimitLevel {
  if (limit == null) return 'ok';
  if (count > limit) return 'over';
  if (count >= limit) return 'full';
  return count >= Math.ceil(limit * LIMIT_WARN_SHARE) ? 'near' : 'ok';
}

/** Can one more be added under this limit? */
export const roomFor = (count: number, limit: number | null | undefined) => limit == null || count < limit;
