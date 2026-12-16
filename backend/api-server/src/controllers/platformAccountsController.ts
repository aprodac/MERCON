/**
 * Company accounts made from the Linaul Control Center (owner, 30 Nov: "from the company page I
 * should be able to create operators or admins or drivers accounts, not invite").
 *
 * Signed platform API (requirePlatformSignature), no user sign-in:
 *   GET  /platform/accounts   the company's office users (Admin / Operator) and drivers
 *   POST /platform/accounts   one new account, ready to sign in with:
 *     { kind: 'office', role: 'Admin' | 'Operator', name, username, password, phone?, email?, by }
 *     { kind: 'driver', first_name, last_name, phone_primary, license_number, license_expiry, password?, by }
 *
 * Same rules as the company's own screens: the plan's user / driver limits, no two users with
 * one username / phone / email, drivers through the driver rules (one login per phone, Saudi phone
 * and licence formats). Linaul's own accounts (superadmins, the support login) are never listed.
 * Every account made is in the company's audit log with the staff member's name.
 */
import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { noRoomMessage, LINAUL_SUPPORT_USERNAME } from '../services/plan/access';
import { generateRefId } from '../utils/refId';
import { createDriverBody } from '../schemas';
import { DriverLoginConflict, cleanPhone, findPhoneClash, phoneInUseMessage, releaseDeletedDriverPhones, setDriverLoginPassword } from '../services/driverLogin';

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });
const by = z.string().trim().min(1).max(120);
const optional = (s: z.ZodTypeAny) => z.preprocess((v) => (v === '' ? null : v), s.nullable().optional());

export const officeAccountBody = z.object({
  kind: z.literal('office'),
  role: z.enum(['Admin', 'Operator']),
  name: z.string().trim().min(2, 'Name: at least 2 characters').max(120),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Username: 3–40 lowercase letters, digits, dot, dash or underscore'),
  password: z.string().min(8, 'Password: at least 8 characters').max(200),
  phone: optional(z.string().trim().max(30)),
  email: optional(z.string().trim().toLowerCase().email('Email is not valid')),
  by,
});

export const driverAccountBody = createDriverBody.pick({ first_name: true, last_name: true, phone_primary: true, license_number: true, license_expiry: true }).extend({
  kind: z.literal('driver'),
  password: optional(z.string().trim().min(4, 'Driver password: at least 4 characters').max(200)),
  by,
});

const accountBody = z.discriminatedUnion('kind', [officeAccountBody, driverAccountBody]);

/** GET /platform/accounts */
export const listPlatformAccounts = async (_req: Request, res: Response) => {
  try {
    const [users, drivers] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null, role: { in: [Role.Admin, Role.Operator] }, isSuperAdmin: false, username: { not: LINAUL_SUPPORT_USERNAME } },
        select: { id: true, name: true, username: true, role: true, phone: true, email: true, isActive: true, password_hash: true, createdAt: true },
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
      }),
      prisma.driver.findMany({
        where: { deletedAt: null },
        select: { id: true, ref_id: true, first_name: true, last_name: true, phone_primary: true, status: true, isActive: true, createdAt: true, user: { select: { password_hash: true, isActive: true } } },
        orderBy: [{ first_name: 'asc' }, { last_name: 'asc' }],
      }),
    ]);
    res.json({
      success: true,
      data: {
        users: users.map((u) => ({
          id: u.id, name: u.name, username: u.username, role: u.role, phone: u.phone, email: u.email, active: u.isActive,
          // An invited admin who hasn't set a password yet can't sign in.
          can_sign_in: u.isActive && !!u.password_hash, created_at: u.createdAt.toISOString(),
        })),
        drivers: drivers.map((d) => ({
          id: d.id, ref_id: d.ref_id, name: `${d.first_name} ${d.last_name}`.trim(), phone: d.phone_primary, status: d.status, active: d.isActive,
          has_password: !!d.user?.password_hash && d.user.isActive, created_at: d.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    logger.error({ err: error }, '[platform] list accounts failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not list the accounts');
  }
};

/** POST /platform/accounts */
export const createPlatformAccount = async (req: Request, res: Response) => {
  const parsed = accountBody.safeParse(req.body ?? {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the form');
  const b = parsed.data;
  const madeBy = `Linaul Control Center (${b.by})`;
  try {
    if (b.kind === 'office') {
      const phone = b.phone ? String(b.phone) : null;
      const email = b.email ? String(b.email) : null;
      const clash = await prisma.user.findFirst({
        where: { OR: [{ username: b.username }, ...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])] },
        select: { username: true, email: true, phone: true },
      });
      if (clash) {
        const what = clash.username === b.username ? 'username' : email && clash.email === email ? 'email' : 'phone number';
        return fail(res, 409, 'EXISTS', `Someone in this company already has this ${what}.`);
      }
      const noRoom = await noRoomMessage('users');
      if (noRoom) return fail(res, 409, 'PLAN_LIMIT', noRoom);
      const user = await prisma.user.create({
        data: { name: b.name, username: b.username, phone, email, role: b.role === 'Admin' ? Role.Admin : Role.Operator, isActive: true, password_hash: await bcrypt.hash(b.password, 10) },
      });
      await logAuditEvent({ req, action: 'USER_CREATED', entityType: 'User', entityId: user.id, metadata: { username: user.username, role: b.role, created_by: madeBy } });
      return res.status(201).json({ success: true, data: { kind: 'office', id: user.id, name: user.name, username: user.username, role: b.role } });
    }

    // Driver: the same rules as Drivers → Add driver.
    const noRoom = await noRoomMessage('drivers');
    if (noRoom) return fail(res, 409, 'PLAN_LIMIT', noRoom);
    const clash = await findPhoneClash(prisma, b.phone_primary);
    if (clash.live) return fail(res, 409, 'PHONE_IN_USE', phoneInUseMessage(clash.live));
    await releaseDeletedDriverPhones(prisma, clash.deleted);
    const ref_id = await generateRefId('DRV', () => prisma.driver.findMany({ select: { ref_id: true } }));
    const driver = await prisma.driver.create({
      data: {
        ref_id,
        first_name: b.first_name,
        last_name: b.last_name,
        phone_primary: cleanPhone(b.phone_primary),
        license_number: String(b.license_number).trim(),
        license_expiry: new Date(b.license_expiry),
      },
    });
    const password = b.password ? String(b.password) : null;
    if (password) await setDriverLoginPassword(driver, password);
    await logAuditEvent({ req, action: 'DRIVER_CREATED', entityType: 'Driver', entityId: driver.id, metadata: { ref_id, with_password: !!password, created_by: madeBy } });
    return res.status(201).json({
      success: true,
      data: { kind: 'driver', id: driver.id, ref_id, name: `${driver.first_name} ${driver.last_name}`.trim(), phone: driver.phone_primary, has_password: !!password },
    });
  } catch (error: any) {
    if (error instanceof DriverLoginConflict) return fail(res, 409, 'PHONE_IN_USE', error.message);
    if (error?.code === 'P2002') return fail(res, 409, 'EXISTS', 'Someone in this company already uses this phone number or username.');
    logger.error({ err: error }, '[platform] create account failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not make the account');
  }
};

/*
 * PUT /platform/accounts/:kind/:id — change an existing account from the Control Center:
 *   office (Admin / Operator, :id = User id): { password?, active?, by }
 *   driver (:id = Driver id):                  { password?, by }   (sets their driver-app password)
 * Linaul's own accounts (superadmins, the support login) are never touched, and the company's
 * last active Admin can't be switched off. The password is never logged.
 */
export const accountUpdateBody = z.object({
  password: optional(z.string().min(4, 'Password: at least 4 characters').max(200)),
  active: z.boolean().optional(),
  by,
});

export const updatePlatformAccount = async (req: Request, res: Response) => {
  const kind = String(req.params.kind);
  const id = String(req.params.id);
  if (kind !== 'office' && kind !== 'driver') return fail(res, 404, 'NOT_FOUND', 'Unknown kind of account');
  const parsed = accountUpdateBody.safeParse(req.body ?? {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the form');
  const b = parsed.data;
  const password = b.password ? String(b.password) : null;
  if (!password && b.active === undefined) return fail(res, 400, 'VALIDATION_ERROR', 'Nothing to change.');
  const madeBy = `Linaul Control Center (${b.by})`;
  try {
    if (kind === 'office') {
      if (password && password.length < 8) return fail(res, 400, 'VALIDATION_ERROR', 'Password: at least 8 characters');
      const user = await prisma.user.findFirst({ where: { id, deletedAt: null } });
      if (!user || user.isSuperAdmin || user.username === LINAUL_SUPPORT_USERNAME || (user.role !== Role.Admin && user.role !== Role.Operator)) {
        return fail(res, 404, 'NOT_FOUND', 'Account not found');
      }
      if (b.active === false && user.role === Role.Admin && user.isActive) {
        const admins = await prisma.user.count({ where: { role: Role.Admin, isActive: true, deletedAt: null, isSuperAdmin: false, username: { not: LINAUL_SUPPORT_USERNAME } } });
        if (admins <= 1) return fail(res, 409, 'LAST_ADMIN', 'This is the company’s only active Admin: add another Admin before switching this one off.');
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { ...(password ? { password_hash: await bcrypt.hash(password, 10) } : {}), ...(b.active !== undefined ? { isActive: b.active } : {}) },
      });
      if (password) await logAuditEvent({ req, action: 'USER_PASSWORD_RESET', entityType: 'User', entityId: user.id, metadata: { username: user.username, changed_by: madeBy } });
      if (b.active !== undefined && b.active !== user.isActive) {
        await logAuditEvent({ req, action: b.active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', entityType: 'User', entityId: user.id, metadata: { username: user.username, changed_by: madeBy } });
      }
      return res.json({ success: true, data: { kind: 'office', id: user.id, name: user.name, username: user.username, role: user.role, active: b.active ?? user.isActive, password_changed: !!password } });
    }

    if (b.active !== undefined) return fail(res, 400, 'VALIDATION_ERROR', 'Drivers are switched on and off in the company’s Drivers page.');
    if (!password) return fail(res, 400, 'VALIDATION_ERROR', 'Enter a new password.');
    const driver = await prisma.driver.findFirst({ where: { id, deletedAt: null } });
    if (!driver) return fail(res, 404, 'NOT_FOUND', 'Driver not found');
    await setDriverLoginPassword(driver, password);
    await logAuditEvent({ req, action: 'DRIVER_PASSWORD_RESET', entityType: 'Driver', entityId: driver.id, metadata: { ref_id: driver.ref_id, changed_by: madeBy } });
    return res.json({ success: true, data: { kind: 'driver', id: driver.id, ref_id: driver.ref_id, name: `${driver.first_name} ${driver.last_name}`.trim(), phone: driver.phone_primary, password_changed: true } });
  } catch (error: any) {
    if (error instanceof DriverLoginConflict) return fail(res, 409, 'PHONE_IN_USE', error.message);
    logger.error({ err: error }, '[platform] update account failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not change the account');
  }
};
