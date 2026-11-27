/**
 * Staff invites — a one-time "set your password" link instead of a password chosen by someone else
 * (Linaul plan Phase 4: a new company's first Admin is invited from the Control Center).
 *
 *   POST /platform/admin-invites   (signed platform API) make an Admin without a password + link
 *   POST /auth/invite/check {token}            who the link is for (the page shows it)
 *   POST /auth/invite/accept {token, password} set the password; the link stops working
 *
 * The link is /welcome#<token> on the company's web address: the token stays out of server logs.
 */
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { noRoomMessage } from '../services/plan/access';

const HOURS = 72;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });

export const adminInviteBody = z.object({
  by: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Username: 3–40 letters, digits, dots, dashes or underscores'),
  email: z.string().trim().toLowerCase().email().max(120).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  web_base: z.string().trim().url().optional(),
});

function webBase(req: Request, given?: string) {
  if (given) return given.replace(/\/+$/, '');
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

/** POST /platform/admin-invites — a new Admin (no password yet) and a link to set it. */
export const createAdminInvite = async (req: Request, res: Response) => {
  const parsed = adminInviteBody.safeParse(req.body ?? {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the request');
  const b = parsed.data;
  try {
    const clash = await prisma.user.findFirst({
      where: { OR: [{ username: b.username }, ...(b.email ? [{ email: b.email }] : []), ...(b.phone ? [{ phone: b.phone }] : [])] },
      select: { username: true, email: true, phone: true },
    });
    if (clash) {
      const what = clash.username === b.username ? 'username' : clash.email === b.email ? 'email' : 'phone number';
      return fail(res, 409, 'EXISTS', `Someone in this company already has this ${what}.`);
    }
    const noRoom = await noRoomMessage('users');
    if (noRoom) return fail(res, 409, 'PLAN_LIMIT', noRoom);
    const token = randomBytes(32).toString('base64url');
    const user = await prisma.user.create({
      data: { name: b.name, username: b.username, email: b.email || null, phone: b.phone || null, role: Role.Admin, isActive: true, password_hash: null },
    });
    const invite = await prisma.userInvite.create({
      data: { userId: user.id, token_hash: hash(token), expires_at: new Date(Date.now() + HOURS * 3600_000), created_by: `Linaul Control Center (${b.by})` },
    });
    await logAuditEvent({ req, action: 'USER_INVITED', entityType: 'User', entityId: user.id, metadata: { username: user.username, role: 'Admin', invited_by: invite.created_by } });
    res.status(201).json({
      success: true,
      data: { user_id: user.id, username: user.username, invite_url: `${webBase(req, b.web_base)}/welcome#${token}`, expires_at: invite.expires_at.toISOString() },
    });
  } catch (error) {
    logger.error({ err: error }, '[invite] create failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not make the invite');
  }
};

async function openInvite(token: unknown) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const inv = await prisma.userInvite.findUnique({ where: { token_hash: hash(token.trim()) } });
  if (!inv || inv.used_at || inv.expires_at <= new Date()) return null;
  const user = await prisma.user.findUnique({ where: { id: inv.userId }, select: { id: true, name: true, username: true, isActive: true, deletedAt: true } });
  if (!user || !user.isActive || user.deletedAt) return null;
  return { inv, user };
}

/** POST /auth/invite/check {token} — who the link is for. */
export const checkInvite = async (req: Request, res: Response) => {
  const o = await openInvite(req.body?.token);
  if (!o) return fail(res, 400, 'INVITE_INVALID', 'This link has expired or was already used. Ask for a new one.');
  res.json({ success: true, data: { name: o.user.name, username: o.user.username, expires_at: o.inv.expires_at.toISOString() } });
};

/** POST /auth/invite/accept {token, password} — set the password; the link stops working. */
export const acceptInvite = async (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8) return fail(res, 400, 'VALIDATION_ERROR', 'Use at least 8 characters.');
  const o = await openInvite(req.body?.token);
  if (!o) return fail(res, 400, 'INVITE_INVALID', 'This link has expired or was already used. Ask for a new one.');
  await prisma.$transaction([
    prisma.user.update({ where: { id: o.user.id }, data: { password_hash: await bcrypt.hash(password, 10) } }),
    prisma.userInvite.update({ where: { id: o.inv.id }, data: { used_at: new Date() } }),
  ]);
  await logAuditEvent({ req, userId: o.user.id, action: 'USER_INVITE_ACCEPTED', entityType: 'User', entityId: o.user.id, metadata: { username: o.user.username } });
  res.json({ success: true, data: { username: o.user.username } });
};
