/**
 * Linaul platform API and support sessions — docs/linaul-platform/LINAUL_PLATFORM_PLAN.html, Phase 2.
 *
 * Platform (signed with this client's PLATFORM_API_KEY, see services/platform/signature.ts):
 *   GET  /platform/status                     version, health, counts, modules
 *   PUT  /platform/config                     modules, features, branding, maintenance banner
 *   POST /platform/support-sessions           open a named, time-limited support session → one-time sign-in link
 *   GET  /platform/support-sessions           recent sessions
 *   POST /platform/support-sessions/:id/end   end one now
 *   GET/POST /platform/accounts               the company's Admins, Operators and drivers; make one (platformAccountsController)
 * Web (public): POST /auth/support-login {token} → a token that stops working when the session ends.
 * Support staff:  POST /auth/support-session/end
 * Client Admins:  GET /support-sessions, POST /support-sessions/:id/end
 */
import type { NextFunction, Request, Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { Prisma, Role, TripStatus } from '@prisma/client';
import { PLAN_KEYS, planDef } from '@mercon/shared-types';
import { prisma } from '../db';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { MIN_KEY_LENGTH, NonceCache, verify } from '../services/platform/signature';
import { updateSettings } from './settingsController';
import { LINAUL_SUPPORT_USERNAME, clearPlanCache, planSummary } from '../services/plan/access';
import { isMercon } from '../utils/companyIdentity';
import { createStarterBooks } from '../services/starterBooks';

const nonces = new NonceCache();
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });

/** The username of the one account support sessions sign in as (role Admin + superadmin flag, no password). */
export const SUPPORT_USERNAME = LINAUL_SUPPORT_USERNAME;

// ─── Signed requests ──────────────────────────────────────────────────────────

/** Path as the caller signs it: what follows the API base, starting at /platform (so /api/platform/x and /platform/x agree). */
const signedPath = (req: Request) => req.originalUrl.replace(/^\/api(?=\/)/, '');

export function requirePlatformSignature(req: Request, res: Response, next: NextFunction) {
  const key = process.env.PLATFORM_API_KEY?.trim();
  if (!key || key.length < MIN_KEY_LENGTH) {
    return fail(res, 503, 'PLATFORM_NOT_CONFIGURED', 'The platform API is not set up on this server (PLATFORM_API_KEY).');
  }
  const result = verify({
    key,
    method: req.method,
    path: signedPath(req),
    body: (req as any).rawBody ?? '',
    timestamp: req.header('x-platform-timestamp') ?? undefined,
    nonce: req.header('x-platform-nonce') ?? undefined,
    signature: req.header('x-platform-signature') ?? undefined,
    nonces,
  });
  if (!result.ok) {
    logger.warn({ code: result.code, path: req.originalUrl }, '[platform] refused a request');
    return fail(res, 401, `PLATFORM_${result.code}`, result.message);
  }
  next();
}

// ─── Status & config ──────────────────────────────────────────────────────────

/** GET /platform/status — what the Control Center shows for this client. No business data. */
export const platformStatus = async (_req: Request, res: Response) => {
  try {
    const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
    const started = Date.now();
    const [settings, users, drivers, trucks, tripsThisMonth, activeSupport, plan] = await Promise.all([
      prisma.settings.findUnique({ where: { id: 'singleton' } }),
      prisma.user.count({ where: { isActive: true, deletedAt: null, role: { not: Role.Driver }, username: { not: SUPPORT_USERNAME } } }),
      prisma.driver.count({ where: { deletedAt: null, isActive: true } }),
      prisma.vehicle.count({ where: { deletedAt: null } }),
      prisma.trip.count({ where: { deletedAt: null, status: { not: TripStatus.Cancelled }, createdAt: { gte: monthStart } } }),
      prisma.platformSupportSession.count({ where: { ended_at: null, ends_at: { gt: new Date() }, signed_in_at: { not: null } } }),
      planSummary(),
    ]);
    res.json({
      success: true,
      data: {
        client: process.env.CLIENT_NAME || null,
        version: process.env.APP_VERSION || process.env.GIT_SHA || null,
        server_time: new Date().toISOString(),
        database_ms: Date.now() - started,
        company: {
          name: settings?.appName ?? null, legal_name: settings?.companyLegalName ?? null, timezone: settings?.timezone ?? null,
          // Region: what the Control Center's Region card shows and changes.
          country_code: settings?.defaultCountryCode ?? null, dial_code: settings?.defaultCountryDialCode ?? null, currency: settings?.baseCurrency ?? null,
          bata_per_day: settings?.defaultBataPerDay != null ? Number(settings.defaultBataPerDay) : null,
          fuel_price_per_litre: settings?.fuelPricePerLitre != null ? Number(settings.fuelPricePerLitre) : null,
        },
        // Current branding, for the Control Center's Branding tab (logo: a link, an /uploads path or an inline image).
        branding: {
          app_name: settings?.appName ?? null, legal_name: settings?.companyLegalName ?? null, legal_name_ar: settings?.companyNameAr ?? null, vat_number: settings?.vatNumber ?? null, cr_number: settings?.crNumber ?? null,
          logo_url: settings?.logoUrl ?? null, primary_color: settings?.primaryColor ?? null,
        },
        counts: { users, drivers, trucks, trips_this_month: tripsThisMonth },
        modules: { enabled: settings?.enabledModules ?? [], hidden: settings?.hiddenModules ?? [], disabled_features: settings?.disabledFeatures ?? [] },
        maintenance: { on: settings?.maintenanceMode ?? false, banner: settings?.maintenanceBanner ?? null },
        active_support_sessions: activeSupport,
        // Linaul plan, limits with usage, trial and access (services/plan/access.ts).
        plan,
      },
    });
  } catch (error) {
    logger.error({ err: error }, '[platform] status failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not read the status');
  }
};

const CONFIG_KEYS = ['enabledModules', 'hiddenModules', 'disabledFeatures', 'defaultRedirectModule', 'appName', 'companyLegalName', 'vatNumber', 'crNumber', 'primaryColor', 'logoUrl', 'themeColors', 'maintenanceMode', 'maintenanceBanner', 'timezone', 'defaultCountryCode', 'defaultCountryDialCode', 'baseCurrency'] as const;
const companyNumbersBody = z.object({
  vatNumber: z.string().trim().regex(/^(\d{15})?$/, 'The VAT number has 15 digits').nullable().optional(),
  crNumber: z.string().trim().regex(/^(\d{10})?$/, 'The CR number has 10 digits').nullable().optional(),
});
const actorBody = z.object({ by: z.string().trim().min(2).max(80) });

/**
 * PUT /platform/config — the same rules as Settings → Modules / Branding (it runs the settings
 * handler), recorded in the change history as "Linaul Control Center (<by>)". Body: any of
 * CONFIG_KEYS plus `by` (the staff member's name) and an optional `pack`.
 */
export const platformConfig = async (req: Request, res: Response) => {
  const who = actorBody.safeParse(req.body ?? {});
  if (!who.success) return fail(res, 400, 'VALIDATION_ERROR', 'Say who is making the change (by).');
  const body: Record<string, unknown> = {};
  for (const k of CONFIG_KEYS) if (req.body?.[k] !== undefined) body[k] = req.body[k];
  if (typeof req.body?.pack === 'string') body.pack = req.body.pack;
  // Region money settings, kept here (the settings handler has its own endpoints for them): null clears.
  const money = z.object({
    defaultBataPerDay: z.number().min(0).max(100_000).nullable().optional(),
    fuelPricePerLitre: z.number().min(0).max(10_000).nullable().optional(),
  }).safeParse({ defaultBataPerDay: req.body?.defaultBataPerDay, fuelPricePerLitre: req.body?.fuelPricePerLitre });
  if (!money.success) return fail(res, 400, 'VALIDATION_ERROR', 'Bata per day and diesel price must be amounts of 0 or more (or empty).');
  const moneyData: Prisma.SettingsUpdateInput = {};
  if (money.data.defaultBataPerDay !== undefined) moneyData.defaultBataPerDay = money.data.defaultBataPerDay === null ? null : Math.round(money.data.defaultBataPerDay * 100) / 100;
  if (money.data.fuelPricePerLitre !== undefined) {
    moneyData.fuelPricePerLitre = money.data.fuelPricePerLitre === null ? null : Math.round(money.data.fuelPricePerLitre * 1000) / 1000;
    moneyData.fuelPriceUpdatedAt = new Date();
  }
  if (!Object.keys(body).length && !Object.keys(moneyData).length) return fail(res, 400, 'VALIDATION_ERROR', `Nothing to change. Allowed: ${CONFIG_KEYS.join(', ')}, defaultBataPerDay, fuelPricePerLitre.`);
  if (Object.keys(moneyData).length) {
    await prisma.settings.update({ where: { id: 'singleton' }, data: moneyData });
    await logAuditEvent({ req, action: 'SETTINGS_UPDATED', entityType: 'Settings', metadata: { platform_actor: `Linaul Control Center (${who.data.by})`, changed: Object.keys(moneyData) } });
    if (!Object.keys(body).length) return res.json({ success: true, data: { changed: Object.keys(moneyData) } });
  }
  // A logo sent by the Control Center: a link, or a small inline image (kept in Settings like customer logos).
  if (typeof body.logoUrl === 'string' && body.logoUrl.startsWith('data:')) {
    if (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(body.logoUrl)) return fail(res, 400, 'VALIDATION_ERROR', 'The logo must be a PNG, JPG, WebP or SVG image.');
    if (body.logoUrl.length > 400_000) return fail(res, 400, 'VALIDATION_ERROR', 'The logo is too big: keep it under 300 KB.');
  }
  if (body.primaryColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(body.primaryColor))) return fail(res, 400, 'VALIDATION_ERROR', 'Colour like #FD4D03.');
  const numbers = companyNumbersBody.safeParse(body);
  if (!numbers.success) return fail(res, 400, 'VALIDATION_ERROR', numbers.error.issues[0].message);
  req.body = body;
  (req as any).platformActor = `Linaul Control Center (${who.data.by})`;
  await updateSettings(req, res);
  // A new Saudi company gets its books when its pack is set, so it can invoice at once. A failure here
  // doesn't undo the save: Finance → Chart of accounts has a button that does the same.
  if (typeof body.pack === 'string' && !isMercon() && res.statusCode < 400) {
    const s = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { enabledModules: true, defaultCountryCode: true } });
    if (s?.enabledModules.includes('finance') && s.defaultCountryCode.toUpperCase() === 'SA') {
      await createStarterBooks().catch((err) => { if (err?.code !== 'BOOKS_EXIST') logger.error({ err }, '[platform] starter books failed'); });
    }
  }
};

// ─── Plan and trial ───────────────────────────────────────────────────────────

const limit = z.number().int().min(0).max(100_000).nullable();
const planBody = z.object({
  by: z.string().trim().min(2).max(80),
  plan: z.enum(PLAN_KEYS).nullable().optional(),
  limits: z.object({ drivers: limit, users: limit }).partial().optional(),
  trial_ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  access: z.enum(['full', 'read_only', 'suspended']).optional(),
});

/**
 * PUT /platform/plan — the company's Linaul plan, its limits (null = no limit), trial end and
 * access (full / read_only / suspended). Limits default to the plan's when a plan is chosen and
 * no limits are sent. Takes effect within seconds (the access cache is cleared).
 */
export const platformPlan = async (req: Request, res: Response) => {
  const parsed = planBody.safeParse(req.body ?? {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the request');
  const b = parsed.data;
  const data: Prisma.SettingsUpdateInput = {};
  if (b.plan !== undefined) {
    data.planKey = b.plan;
    const def = planDef(b.plan);
    if (def && !b.limits) { data.limitDrivers = def.limits.drivers; data.limitUsers = def.limits.users; }
  }
  if (b.limits?.drivers !== undefined) data.limitDrivers = b.limits.drivers;
  if (b.limits?.users !== undefined) data.limitUsers = b.limits.users;
  if (b.trial_ends_at !== undefined) data.trialEndsAt = b.trial_ends_at ? new Date(b.trial_ends_at) : null;
  if (b.access) data.accessMode = b.access;
  if (!Object.keys(data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Nothing to change: send plan, limits, trial_ends_at or access.');
  try {
    const before = await planSummary();
    await prisma.settings.upsert({ where: { id: 'singleton' }, update: data, create: { id: 'singleton', ...(data as Prisma.SettingsCreateInput) } });
    clearPlanCache();
    const after = await planSummary();
    await logAuditEvent({
      req, action: 'PLAN_CHANGED', entityType: 'Settings', entityId: 'singleton',
      metadata: { by: `Linaul Control Center (${b.by})`, before: { plan: before.plan, limits: before.limits, trial_ends_at: before.trial_ends_at, access: before.access_setting }, after: { plan: after.plan, limits: after.limits, trial_ends_at: after.trial_ends_at, access: after.access_setting } },
    });
    res.json({ success: true, data: after });
  } catch (error) {
    logger.error({ err: error }, '[platform] plan update failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not save the plan');
  }
};

// ─── Support sessions ─────────────────────────────────────────────────────────

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const LINK_MINUTES = 10;

export const openSessionBody = z.object({
  staff_name: z.string().trim().min(2).max(80),
  staff_email: z.string().trim().email().max(120).optional().nullable(),
  reason: z.string().trim().min(3, 'Say why the session is needed').max(300),
  minutes: z.coerce.number().int().min(15).max(240).default(120),
  /** Web address of this client's dashboard, for the link; defaults to the address the request came to. */
  web_base: z.string().trim().url().optional(),
});

type SessionRow = Prisma.PlatformSupportSessionGetPayload<object>;
function sessionState(s: SessionRow, now = new Date()): 'waiting' | 'active' | 'ended' | 'expired' | 'unused' {
  if (s.ended_at) return s.signed_in_at ? 'ended' : 'unused';
  if (s.ends_at <= now) return s.signed_in_at ? 'expired' : 'unused';
  if (s.signed_in_at) return 'active';
  return s.login_expires_at && s.login_expires_at > now ? 'waiting' : 'unused';
}

async function presentSessions(rows: SessionRow[]) {
  // Actions taken in each session: audit entries tagged with it (auditService adds support_session_id).
  const counts = await Promise.all(rows.map((s) => prisma.auditLog.count({ where: { metadata: { path: ['support_session_id'], equals: s.id }, action: { notIn: ['SUPPORT_SESSION_STARTED', 'SUPPORT_SESSION_ENDED'] } } })));
  const now = new Date();
  return rows.map((s, i) => ({
    id: s.id,
    staff_name: s.staff_name,
    staff_email: s.staff_email,
    reason: s.reason,
    state: sessionState(s, now),
    created_at: s.createdAt.toISOString(),
    signed_in_at: s.signed_in_at?.toISOString() ?? null,
    ends_at: s.ends_at.toISOString(),
    ended_at: s.ended_at?.toISOString() ?? null,
    ended_by: s.ended_by,
    actions: counts[i],
  }));
}

/** The one account support sessions sign in as; made (or switched back on) when needed. */
async function supportUser() {
  return prisma.user.upsert({
    where: { username: SUPPORT_USERNAME },
    update: { isActive: true, isSuperAdmin: true, role: Role.Admin, deletedAt: null },
    create: { username: SUPPORT_USERNAME, name: 'Linaul support', role: Role.Admin, isActive: true, isSuperAdmin: true, password_hash: null },
  });
}

function webBase(req: Request, given?: string) {
  if (given) return given.replace(/\/+$/, '');
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

/** POST /platform/support-sessions — a one-time sign-in link, valid 10 minutes; the session lasts `minutes`. */
export const openSupportSession = async (req: Request, res: Response) => {
  try {
    const b = openSessionBody.parse(req.body ?? {});
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const s = await prisma.platformSupportSession.create({
      data: {
        staff_name: b.staff_name, staff_email: b.staff_email || null, reason: b.reason,
        ends_at: new Date(now + b.minutes * 60_000),
        login_token_hash: hash(token), login_expires_at: new Date(now + LINK_MINUTES * 60_000),
      },
    });
    await logAuditEvent({ req, action: 'SUPPORT_SESSION_OPENED', entityType: 'PlatformSupportSession', entityId: s.id, metadata: { staff_name: s.staff_name, reason: s.reason, minutes: b.minutes } });
    res.status(201).json({
      success: true,
      data: {
        id: s.id,
        sign_in_url: `${webBase(req, b.web_base)}/support-login#${token}`,
        link_expires_at: s.login_expires_at!.toISOString(),
        ends_at: s.ends_at.toISOString(),
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) return fail(res, 400, 'VALIDATION_ERROR', error.issues[0]?.message ?? 'Check the request');
    logger.error({ err: error }, '[platform] open support session failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not open the session');
  }
};

/** GET /platform/support-sessions and GET /support-sessions — the 50 most recent. */
export const listSupportSessions = async (_req: Request, res: Response) => {
  try {
    const rows = await prisma.platformSupportSession.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    res.json({ success: true, data: await presentSessions(rows) });
  } catch (error) {
    logger.error({ err: error }, '[platform] list support sessions failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not load the support sessions');
  }
};

async function endSession(id: string, by: 'staff' | 'client' | 'platform', userId?: string | null) {
  const s = await prisma.platformSupportSession.findUnique({ where: { id } });
  if (!s) return null;
  if (s.ended_at) return s;
  return prisma.platformSupportSession.update({
    where: { id },
    data: { ended_at: new Date(), ended_by: by, ended_by_user_id: userId ?? null, login_token_hash: null },
  });
}

const endHandler = (by: 'client' | 'platform') => async (req: Request, res: Response) => {
  try {
    const s = await endSession(req.params.id as string, by, (req as any).user?.id);
    if (!s) return fail(res, 404, 'NOT_FOUND', 'Session not found');
    await logAuditEvent({ req, action: 'SUPPORT_SESSION_ENDED', entityType: 'PlatformSupportSession', entityId: s.id, metadata: { ended_by: by, staff_name: s.staff_name } });
    res.json({ success: true, data: (await presentSessions([s]))[0] });
  } catch (error) {
    logger.error({ err: error }, '[platform] end support session failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not end the session');
  }
};
export const endSupportSessionByPlatform = endHandler('platform');
export const endSupportSessionByClient = endHandler('client');

/** POST /auth/support-login {token} — turns a one-time link into a sign-in that ends with the session. */
export const supportLogin = async (req: Request, res: Response) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) return fail(res, 400, 'LINK_INVALID', 'This sign-in link is not valid.');
    const now = new Date();
    const s = await prisma.platformSupportSession.findUnique({ where: { login_token_hash: hash(token) } });
    if (!s || s.ended_at || s.ends_at <= now || !s.login_expires_at || s.login_expires_at <= now) {
      return fail(res, 400, 'LINK_INVALID', 'This sign-in link has expired or was already used. Ask for a new one.');
    }
    const user = await supportUser();
    const session = await prisma.platformSupportSession.update({ where: { id: s.id }, data: { signed_in_at: now, login_token_hash: null } });
    const seconds = Math.max(60, Math.floor((session.ends_at.getTime() - now.getTime()) / 1000));
    const jwtToken = jwt.sign({ id: user.id, username: user.username, role: user.role, support_session_id: session.id }, env.JWT_SECRET, { expiresIn: seconds });
    const support = { session_id: session.id, staff_name: session.staff_name, reason: session.reason, ends_at: session.ends_at.toISOString() };
    (req as any).user = { id: user.id, role: user.role, isActive: true, isSuperAdmin: true, support };
    await logAuditEvent({ req, userId: user.id, action: 'SUPPORT_SESSION_STARTED', entityType: 'PlatformSupportSession', entityId: session.id, metadata: { staff_name: session.staff_name, reason: session.reason } });
    res.json({
      success: true,
      data: {
        token: jwtToken,
        expires_at: support.ends_at,
        user: { id: user.id, username: user.username, name: `Linaul support (${session.staff_name})`, role: user.role, isSuperAdmin: true, support },
      },
    });
  } catch (error) {
    logger.error({ err: error }, '[platform] support login failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not sign in');
  }
};

/** POST /auth/support-session/end — support staff end their own session now. */
export const endOwnSupportSession = async (req: Request, res: Response) => {
  const support = (req as any).user?.support;
  if (!support?.session_id) return fail(res, 400, 'NOT_SUPPORT_SESSION', 'You are not in a support session.');
  const s = await endSession(support.session_id, 'staff', (req as any).user?.id);
  await logAuditEvent({ req, action: 'SUPPORT_SESSION_ENDED', entityType: 'PlatformSupportSession', entityId: support.session_id, metadata: { ended_by: 'staff', staff_name: s?.staff_name } });
  res.json({ success: true, data: { ended: true } });
};
