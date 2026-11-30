/**
 * Linaul plan, limits and trial for this company (rules: shared-types plans.ts).
 *
 * - accessGate: runs inside authenticateJWT for every signed-in request. Suspended → nothing
 *   works; read-only (set by Linaul, or the trial's grace is over) → reading works, changes are
 *   refused. Linaul's own access (support sessions, superadmin accounts) is never blocked.
 * - roomFor*: checked before adding a driver or an office user.
 * Settings are read at most every 30 seconds; PUT /platform/plan clears the cache.
 */
import type { NextFunction, Response } from 'express';
import { Role } from '@prisma/client';
import { accessInfo, limitLevel, planDef, roomFor, type AccessInfo } from '@mercon/shared-types';
import { prisma } from '../../db';
import type { AuthenticatedRequest } from '../../middlewares/auth';

/** The one account Linaul support sessions sign in as (controllers/platformController.ts). */
export const LINAUL_SUPPORT_USERNAME = 'linaul-support';

export interface CompanyPlan {
  plan: string | null;
  limits: { drivers: number | null; users: number | null };
  trial_ends_at: string | null;
  access_setting: string;
  access: AccessInfo;
}

let cache: { at: number; value: Omit<CompanyPlan, 'access'> } | null = null;
const CACHE_MS = 30_000;

export function clearPlanCache() { cache = null; }

export async function companyPlan(now = new Date()): Promise<CompanyPlan> {
  if (!cache || now.getTime() - cache.at > CACHE_MS) {
    const s = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { planKey: true, limitDrivers: true, limitUsers: true, trialEndsAt: true, accessMode: true } });
    cache = {
      at: now.getTime(),
      value: {
        plan: s?.planKey ?? null,
        limits: { drivers: s?.limitDrivers ?? null, users: s?.limitUsers ?? null },
        trial_ends_at: s?.trialEndsAt?.toISOString() ?? null,
        access_setting: s?.accessMode ?? 'full',
      },
    };
  }
  const v = cache.value;
  return { ...v, access: accessInfo(v.access_setting, v.trial_ends_at, now) };
}

/** Counted against the limits: active drivers; active Admin/Operator users that are not Linaul's. */
export async function planUsage() {
  const [drivers, users] = await Promise.all([
    prisma.driver.count({ where: { deletedAt: null, isActive: true } }),
    prisma.user.count({ where: { deletedAt: null, isActive: true, isSuperAdmin: false, role: { in: [Role.Admin, Role.Operator] }, username: { not: LINAUL_SUPPORT_USERNAME } } }),
  ]);
  return { drivers, users };
}

/** Usage with how close each count is to its limit (for /platform/status and the web banner). */
export async function planSummary() {
  const [p, usage] = await Promise.all([companyPlan(), planUsage()]);
  return {
    ...p,
    plan_label: planDef(p.plan)?.label ?? null,
    usage,
    levels: { drivers: limitLevel(usage.drivers, p.limits.drivers), users: limitLevel(usage.users, p.limits.users) },
  };
}

/** null when one more fits; otherwise the message to show. */
export async function noRoomMessage(kind: 'drivers' | 'users'): Promise<string | null> {
  const [p, usage] = await Promise.all([companyPlan(), planUsage()]);
  const limit = p.limits[kind];
  if (roomFor(usage[kind], limit)) return null;
  const one = limit === 1;
  const what = kind === 'drivers' ? (one ? 'active driver' : 'active drivers') : (one ? 'office user (Admin or Operator)' : 'office users (Admin and Operator)');
  return `Your plan allows ${limit} ${what} and ${one ? 'it is' : 'all are'} in use. Switch someone off, or ask Linaul for a bigger plan.`;
}

// Changes still allowed while read-only: signing out, own password, ending a support session,
// and reports that are run with POST (they only read).
const READ_ONLY_ALLOWED = [/^\/api\/auth\//, /^\/api\/support-sessions\//, /^\/api\/reports\//, /^\/api\/report-builder\/(run|preview)/, /^\/api\/company-reports\/(run|preview)/];

export async function accessGate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.support || req.user?.isSuperAdmin) return next();
    const { access } = await companyPlan();
    if (!access.canSignIn) {
      return res.status(403).json({ success: false, error: { code: 'COMPANY_SUSPENDED', message: 'This company’s account is paused. Contact Linaul.' } });
    }
    if (!access.canWrite && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const path = (req.originalUrl || req.url).split('?')[0];
      if (!READ_ONLY_ALLOWED.some((r) => r.test(path))) {
        return res.status(403).json({ success: false, error: { code: 'COMPANY_READ_ONLY', message: access.trialOver ? 'The trial has ended, so this account is read-only: you can view and export, not change. Contact Linaul to choose a plan.' : 'This account is read-only for now: you can view and export, not change. Contact Linaul.' } });
      }
    }
    return next();
  } catch {
    return next(); // never lock a company out because the check itself failed
  }
}
