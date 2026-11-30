/**
 * Staff sign-in: email + password, then a code from an authenticator app (set up at the first
 * sign-in; required for everyone). Sign-ins last 12 hours. Roles: Owner, Support, Engineer.
 */
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { StaffRole, StaffUser } from '@prisma/client';
import { prisma } from './db';
import { env } from './env';

export type Purpose = 'session' | 'mfa' | 'setup';
export const SESSION_HOURS = 12;

export function issue(staffId: string, purpose: Purpose): string {
  return jwt.sign({ sub: staffId, purpose }, env.jwtSecret, { expiresIn: purpose === 'session' ? `${SESSION_HOURS}h` : '10m' });
}

export function readToken(token: string, purpose: Purpose): string | null {
  try {
    const d = jwt.verify(token, env.jwtSecret) as { sub?: string; purpose?: string };
    return d.purpose === purpose && d.sub ? d.sub : null;
  } catch {
    return null;
  }
}

export interface StaffRequest extends Request { staff?: StaffUser }

export const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });

/** Signed-in staff only; `roles` limits who may call. Until the first password change only /auth routes work. */
export const requireStaff = (...roles: StaffRole[]) => async (req: StaffRequest, res: Response, next: NextFunction) => {
  const h = req.header('authorization') || '';
  const id = h.startsWith('Bearer ') ? readToken(h.slice(7), 'session') : null;
  if (!id) return fail(res, 401, 'SIGNED_OUT', 'Please sign in.');
  const staff = await prisma.staffUser.findUnique({ where: { id } });
  if (!staff || !staff.is_active) return fail(res, 401, 'SIGNED_OUT', 'Please sign in.');
  if (staff.must_change_password && !req.originalUrl.startsWith('/api/auth/')) return fail(res, 403, 'CHANGE_PASSWORD', 'Choose your own password first.');
  if (roles.length && !roles.includes(staff.role)) return fail(res, 403, 'FORBIDDEN', `Only ${roles.join(' or ')} can do this.`);
  req.staff = staff;
  next();
};

/** What the browser may see of a staff account (never the password hash or authenticator secret). */
export const presentStaff = (s: StaffUser) => ({
  id: s.id, name: s.name, email: s.email, role: s.role, is_active: s.is_active, placeholder: s.placeholder,
  totp_enabled: s.totp_enabled, must_change_password: s.must_change_password,
  last_login_at: s.last_login_at?.toISOString() ?? null, created_at: s.createdAt.toISOString(),
});

/** A few wrong passwords per email in 15 minutes, then wait. */
const attempts = new Map<string, { n: number; at: number }>();
export function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.at > 15 * 60_000) return false;
  return a.n >= 6;
}
export function countAttempt(key: string, ok: boolean) {
  if (ok) { attempts.delete(key); return; }
  const now = Date.now();
  const a = attempts.get(key);
  attempts.set(key, !a || now - a.at > 15 * 60_000 ? { n: 1, at: now } : { n: a.n + 1, at: a.at });
}
