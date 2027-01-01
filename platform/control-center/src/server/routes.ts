/**
 * Control Center API (/api). Who may do what:
 *   Owner     everything, including staff and archiving clients
 *   Support   see clients, refresh status, change modules / branding / banner, open support sessions
 *   Engineer  see clients, refresh status, add clients and change how they are reached, see activity
 */
import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Client, ClientSnapshot } from '@prisma/client';
import { COMPANY_REGION_KEYS, FEATURE_KEYS, MODULE_KEYS, PLAN_KEYS, regionSettings } from '@mercon/shared-types';
import { prisma } from './db';
import { env } from './env';
import { decrypt, encrypt } from './crypto';
import { PlatformError, platformCall } from './platformClient';
import { record } from './activity';
import { countAttempt, fail, issue, presentStaff, requireStaff, tooManyAttempts, type StaffRequest } from './auth';

export const router = Router();

const parse = <T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null => {
  const r = schema.safeParse(body ?? {});
  if (!r.success) { fail(res, 400, 'VALIDATION_ERROR', r.error.issues[0]?.message ?? 'Check the form'); return null; }
  return r.data;
};
const platformFail = (res: Response, e: unknown) => {
  if (e instanceof PlatformError) return fail(res, 502, e.code || 'CLIENT_ERROR', e.message);
  console.error(e);
  return fail(res, 500, 'SERVER_ERROR', 'Something went wrong');
};

// ─── Sign-in ──────────────────────────────────────────────────────────────────

const password = z.string().min(10, 'Use at least 10 characters').max(200);

router.post('/auth/login', async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }), req.body, res);
  if (!b) return;
  if (tooManyAttempts(b.email)) return fail(res, 429, 'TOO_MANY', 'Too many tries. Wait 15 minutes.');
  const staff = await prisma.staffUser.findUnique({ where: { email: b.email } });
  const ok = !!staff && staff.is_active && (await bcrypt.compare(b.password, staff.password_hash));
  countAttempt(b.email, ok);
  if (!ok || !staff) return fail(res, 401, 'WRONG_PASSWORD', 'Email or password is wrong.');
  // Email + password only (owner, 30 Nov: no two-step sign-in, no forced password change).
  const saved = await prisma.staffUser.update({ where: { id: staff.id }, data: { last_login_at: new Date() } });
  await record(staff.id, 'signed in');
  res.json({ success: true, data: { token: issue(staff.id, 'session'), staff: presentStaff(saved) } });
});

router.get('/auth/me', requireStaff(), async (req: StaffRequest, res) => {
  res.json({ success: true, data: presentStaff(req.staff!) });
});

router.post('/auth/password', requireStaff(), async (req: StaffRequest, res) => {
  const b = parse(z.object({ current: z.string().min(1), next: password }), req.body, res);
  if (!b) return;
  if (!(await bcrypt.compare(b.current, req.staff!.password_hash))) return fail(res, 400, 'WRONG_PASSWORD', 'Your current password is wrong.');
  if (b.current === b.next) return fail(res, 400, 'SAME_PASSWORD', 'Choose a different password.');
  const saved = await prisma.staffUser.update({ where: { id: req.staff!.id }, data: { password_hash: await bcrypt.hash(b.next, 12), must_change_password: false } });
  await record(req.staff!.id, 'changed own password');
  res.json({ success: true, data: presentStaff(saved) });
});

// ─── Staff (Owner) ────────────────────────────────────────────────────────────

const ROLES = ['Owner', 'Support', 'Engineer'] as const;

router.get('/staff', requireStaff('Owner'), async (_req, res) => {
  const rows = await prisma.staffUser.findMany({ orderBy: [{ is_active: 'desc' }, { role: 'asc' }, { name: 'asc' }] });
  res.json({ success: true, data: rows.map(presentStaff) });
});

router.post('/staff', requireStaff('Owner'), async (req: StaffRequest, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email(), role: z.enum(ROLES), temp_password: password }), req.body, res);
  if (!b) return;
  if (await prisma.staffUser.findUnique({ where: { email: b.email } })) return fail(res, 409, 'EXISTS', 'Someone already has this email.');
  const s = await prisma.staffUser.create({ data: { name: b.name, email: b.email, role: b.role, password_hash: await bcrypt.hash(b.temp_password, 12), must_change_password: false } });
  await record(req.staff!.id, 'added staff', null, { name: s.name, email: s.email, role: s.role });
  res.status(201).json({ success: true, data: presentStaff(s) });
});

router.patch('/staff/:id', requireStaff('Owner'), async (req: StaffRequest, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2).max(80).optional(),
    email: z.string().trim().toLowerCase().email().optional(),
    role: z.enum(ROLES).optional(),
    is_active: z.boolean().optional(),
    temp_password: password.optional(),
  }), req.body, res);
  if (!b) return;
  const s = await prisma.staffUser.findUnique({ where: { id: req.params.id } });
  if (!s) return fail(res, 404, 'NOT_FOUND', 'Staff member not found');
  const self = s.id === req.staff!.id;
  if (self && (b.role && b.role !== s.role || b.is_active === false)) return fail(res, 400, 'SELF', 'You can’t change your own role or switch yourself off.');
  const losingOwner = s.role === 'Owner' && s.is_active && ((b.role && b.role !== 'Owner') || b.is_active === false);
  if (losingOwner && (await prisma.staffUser.count({ where: { role: 'Owner', is_active: true } })) <= 1) {
    return fail(res, 400, 'LAST_OWNER', 'There must always be one active Owner.');
  }
  if (b.email && b.email !== s.email && (await prisma.staffUser.findUnique({ where: { email: b.email } }))) return fail(res, 409, 'EXISTS', 'Someone already has this email.');
  const saved = await prisma.staffUser.update({
    where: { id: s.id },
    data: {
      ...(b.name ? { name: b.name } : {}),
      ...(b.email ? { email: b.email } : {}),
      ...(b.role ? { role: b.role } : {}),
      ...(b.is_active !== undefined ? { is_active: b.is_active } : {}),
      ...(b.temp_password ? { password_hash: await bcrypt.hash(b.temp_password, 12), must_change_password: false } : {}),
      // Naming a placeholder (new name or email) makes it a real account.
      ...((b.name || b.email) ? { placeholder: false } : {}),
    },
  });
  const changed = Object.keys(b).filter((k) => k !== 'temp_password');
  await record(req.staff!.id, 'changed staff', null, { name: saved.name, changed: [...changed, ...(b.temp_password ? ['password'] : [])] });
  res.json({ success: true, data: presentStaff(saved) });
});

// ─── Clients ──────────────────────────────────────────────────────────────────

type Row = Client & { snapshots: ClientSnapshot[] };
const presentClient = (c: Row) => {
  const last = c.snapshots[0] ?? null;
  return {
    id: c.id, key: c.key, name: c.name, status: c.status, api_base: c.api_base, web_base: c.web_base,
    pack: c.pack, ring: c.ring, app_code: c.app_code, notes: c.notes, archived: !!c.archived_at, created_at: c.createdAt.toISOString(),
    last_check: last ? { ok: last.ok, at: last.createdAt.toISOString(), ms: last.ms, error: last.error, status: last.status } : null,
  };
};
const withLast = { snapshots: { orderBy: { createdAt: 'desc' as const }, take: 1 } };

async function checkClient(c: Client) {
  const started = Date.now();
  try {
    const status = await platformCall<Record<string, unknown>>(c.api_base, decrypt(c.platform_key_enc), 'GET', '/platform/status');
    return prisma.clientSnapshot.create({ data: { clientId: c.id, ok: true, status: status as object, ms: Date.now() - started } });
  } catch (e) {
    return prisma.clientSnapshot.create({ data: { clientId: c.id, ok: false, error: (e as Error).message, ms: Date.now() - started } });
  }
}

router.get('/clients', requireStaff(), async (req, res) => {
  const rows = await prisma.client.findMany({ where: req.query.archived === 'true' ? {} : { archived_at: null }, include: withLast, orderBy: { name: 'asc' } });
  res.json({ success: true, data: rows.map(presentClient) });
});

router.get('/clients/:id', requireStaff(), async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id }, include: withLast });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  res.json({ success: true, data: presentClient(c) });
});

const base = z.string().trim().url().transform((s) => s.replace(/\/+$/, ''));
const clientBody = z.object({
  key: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'Short name: lowercase letters, digits and dashes (the stack’s CLIENT_NAME)'),
  name: z.string().trim().min(2).max(120),
  status: z.enum(['Live', 'Trial', 'Demo', 'Suspended']).default('Live'),
  api_base: base,
  web_base: base,
  pack: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  ring: z.enum(['pilot', 'general']).default('general'),
  app_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,12}$/, 'Company code: 3–12 letters or digits').optional().nullable().or(z.literal('').transform(() => null)),
  platform_key: z.string().trim().min(32, 'The platform key is at least 32 characters (client-secrets.sh show-platform)').max(200),
});

/** Does the company's web address answer (dashboard reachable for its team)? */
async function webAnswers(url: string): Promise<{ ok: boolean; status?: number; error?: string }> {
  if (!/^https?:\/\//.test(url)) return { ok: false, error: 'Not a web address' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal });
    return { ok: r.status < 500, status: r.status };
  } catch (e) {
    return { ok: false, error: ctrl.signal.aborted ? 'No answer in 6 seconds' : (e as Error).message };
  } finally { clearTimeout(t); }
}

/** POST /clients/test — can the Control Center reach this address with this key? (Nothing is saved.) */
router.post('/clients/test', requireStaff('Owner', 'Engineer'), async (req, res) => {
  const b = parse(clientBody.pick({ api_base: true, platform_key: true }), req.body, res);
  if (!b) return;
  try {
    const status = await platformCall<Record<string, any>>(b.api_base, b.platform_key, 'GET', '/platform/status');
    const web = typeof req.body?.web_base === 'string' ? await webAnswers(req.body.web_base) : null;
    res.json({ success: true, data: { client: status.client, company: status.company, branding: status.branding, version: status.version, counts: status.counts, web } });
  } catch (e) { platformFail(res, e); }
});

router.post('/clients', requireStaff('Owner', 'Engineer'), async (req: StaffRequest, res) => {
  const b = parse(clientBody, req.body, res);
  if (!b) return;
  if (await prisma.client.findUnique({ where: { key: b.key } })) return fail(res, 409, 'EXISTS', 'A client with this short name already exists.');
  if (b.app_code && await prisma.client.findUnique({ where: { app_code: b.app_code } })) return fail(res, 409, 'CODE_TAKEN', 'Another company already has this company code.');
  // Only save a client the Control Center can actually reach with this key.
  try { await platformCall(b.api_base, b.platform_key, 'GET', '/platform/status'); } catch (e) { return platformFail(res, e); }
  const c = await prisma.client.create({ data: { key: b.key, name: b.name, status: b.status, api_base: b.api_base, web_base: b.web_base, pack: b.pack || null, notes: b.notes || null, ring: b.ring, app_code: b.app_code || null, platform_key_enc: encrypt(b.platform_key) } });
  await checkClient(c);
  await record(req.staff!.id, 'added client', c.id, { name: c.name, api_base: c.api_base });
  const row = await prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: withLast });
  res.status(201).json({ success: true, data: presentClient(row) });
});

router.patch('/clients/:id', requireStaff('Owner', 'Engineer'), async (req: StaffRequest, res) => {
  const b = parse(clientBody.partial().omit({ key: true }), req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  if (b.app_code && b.app_code !== c.app_code && await prisma.client.findUnique({ where: { app_code: b.app_code } })) return fail(res, 409, 'CODE_TAKEN', 'Another company already has this company code.');
  const apiBase = b.api_base ?? c.api_base;
  const key = b.platform_key ?? decrypt(c.platform_key_enc);
  if (b.api_base || b.platform_key) {
    try { await platformCall(apiBase, key, 'GET', '/platform/status'); } catch (e) { return platformFail(res, e); }
  }
  // Suspended here = paused in their system too (nobody signs in); leaving Suspended switches it back on.
  if (b.status && (b.status === 'Suspended') !== (c.status === 'Suspended')) {
    try { await platformCall(apiBase, key, 'PUT', '/platform/plan', { by: req.staff!.name, access: b.status === 'Suspended' ? 'suspended' : 'full' }); }
    catch (e) { return platformFail(res, e); }
  }
  await prisma.client.update({
    where: { id: c.id },
    data: {
      ...(b.name ? { name: b.name } : {}), ...(b.status ? { status: b.status } : {}),
      ...(b.api_base ? { api_base: b.api_base } : {}), ...(b.web_base ? { web_base: b.web_base } : {}),
      ...(b.pack !== undefined ? { pack: b.pack || null } : {}), ...(b.ring ? { ring: b.ring } : {}), ...(b.app_code !== undefined ? { app_code: b.app_code || null } : {}), ...(b.notes !== undefined ? { notes: b.notes || null } : {}),
      ...(b.platform_key ? { platform_key_enc: encrypt(b.platform_key) } : {}),
    },
  });
  await record(req.staff!.id, 'changed client', c.id, { changed: Object.keys(b).map((k) => (k === 'platform_key' ? 'platform key' : k)) });
  const row = await prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: withLast });
  res.json({ success: true, data: presentClient(row) });
});

router.post('/clients/:id/archive', requireStaff('Owner'), async (req: StaffRequest, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  const archive = req.body?.archive !== false;
  await prisma.client.update({ where: { id: c.id }, data: { archived_at: archive ? new Date() : null } });
  await record(req.staff!.id, archive ? 'archived client' : 'restored client', c.id, { name: c.name });
  res.json({ success: true, data: { archived: archive } });
});

router.post('/clients/:id/refresh', requireStaff(), async (req: StaffRequest, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  await checkClient(c);
  const row = await prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: withLast });
  res.json({ success: true, data: presentClient(row) });
});

router.post('/clients/refresh-all', requireStaff(), async (_req, res) => {
  const all = await prisma.client.findMany({ where: { archived_at: null } });
  await Promise.all(all.map(checkClient));
  const rows = await prisma.client.findMany({ where: { archived_at: null }, include: withLast, orderBy: { name: 'asc' } });
  res.json({ success: true, data: rows.map(presentClient) });
});

// ─── Modules, branding, banner (Owner, Support) ───────────────────────────────

const configBody = z.object({
  enabledModules: z.array(z.enum(MODULE_KEYS)).optional(),
  hiddenModules: z.array(z.enum(MODULE_KEYS)).optional(),
  disabledFeatures: z.array(z.enum(FEATURE_KEYS)).optional(),
  defaultRedirectModule: z.string().optional(),
  appName: z.string().trim().min(1).max(80).optional(),
  companyLegalName: z.string().trim().min(1).max(160).optional(),
  /** Printed on the company's invoices. */
  vatNumber: z.string().trim().regex(/^\d{15}$/, 'The VAT number has 15 digits').nullable().optional(),
  crNumber: z.string().trim().regex(/^\d{10}$/, 'The CR number has 10 digits').nullable().optional(),
  /** A link, or a small inline image (data:image/…;base64) — the client keeps it in its settings. */
  logoUrl: z.string().trim().max(400_000, 'The logo is too big: keep it under 300 KB.').nullable().optional(),
  primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Colour like #FD4D03').optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceBanner: z.string().trim().max(300).nullable().optional(),
  pack: z.string().trim().max(40).optional(),
  /** Where the company operates: sets its timezone, phone country and currency (COMPANY_REGIONS). */
  region: z.enum(COMPANY_REGION_KEYS).optional(),
  /** Overrides on top of the region (null clears): the currency code, and the company's bata and diesel price. */
  baseCurrency: z.string().trim().regex(/^[A-Z]{3}$/, 'Currency: a 3-letter code like INR').optional(),
  defaultBataPerDay: z.number().min(0).max(100_000).nullable().optional(),
  fuelPricePerLitre: z.number().min(0).max(10_000).nullable().optional(),
});

router.put('/clients/:id/config', requireStaff('Owner', 'Support'), async (req: StaffRequest, res) => {
  const b = parse(configBody, req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  try {
    const { region, ...rest } = b;
    await platformCall(c.api_base, decrypt(c.platform_key_enc), 'PUT', '/platform/config', { ...(region ? regionSettings(region) : {}), ...rest, by: req.staff!.name });
  } catch (e) { return platformFail(res, e); }
  await record(req.staff!.id, 'changed client settings', c.id, { changed: Object.keys(b) });
  await checkClient(c);
  const row = await prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: withLast });
  res.json({ success: true, data: presentClient(row) });
});

// ─── Plan and trial (Owner, Support) ──────────────────────────────────────────

const limitVal = z.number().int().min(0).max(100_000).nullable();
const planBody = z.object({
  plan: z.enum(PLAN_KEYS).nullable().optional(),
  limits: z.object({ drivers: limitVal, users: limitVal }).partial().optional(),
  trial_ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  access: z.enum(['full', 'read_only', 'suspended']).optional(),
});

/** PUT /clients/:id/plan — plan, limits, trial end and access in the company's system (PUT /platform/plan). */
router.put('/clients/:id/plan', requireStaff('Owner', 'Support'), async (req: StaffRequest, res) => {
  const b = parse(planBody, req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  try { await platformCall(c.api_base, decrypt(c.platform_key_enc), 'PUT', '/platform/plan', { ...b, by: req.staff!.name }); }
  catch (e) { return platformFail(res, e); }
  // Keep the company's status here in step with pausing it there.
  if (b.access === 'suspended' && c.status !== 'Suspended') await prisma.client.update({ where: { id: c.id }, data: { status: 'Suspended' } });
  if (b.access && b.access !== 'suspended' && c.status === 'Suspended') await prisma.client.update({ where: { id: c.id }, data: { status: b.trial_ends_at ? 'Trial' : 'Live' } });
  await record(req.staff!.id, 'changed plan', c.id, b);
  await checkClient(c);
  const row = await prisma.client.findUniqueOrThrow({ where: { id: c.id }, include: withLast });
  res.json({ success: true, data: presentClient(row) });
});

// ─── Support sessions ─────────────────────────────────────────────────────────

router.get('/clients/:id/support-sessions', requireStaff(), async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  try { res.json({ success: true, data: await platformCall(c.api_base, decrypt(c.platform_key_enc), 'GET', '/platform/support-sessions') }); }
  catch (e) { platformFail(res, e); }
});

router.post('/clients/:id/support-sessions', requireStaff('Owner', 'Support'), async (req: StaffRequest, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(3, 'Say why you need to open their system').max(300), minutes: z.coerce.number().int().min(15).max(240).default(60) }), req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  if (c.status === 'Suspended') return fail(res, 400, 'SUSPENDED', 'This client is suspended.');
  try {
    const s = await platformCall<{ id: string; sign_in_url: string; link_expires_at: string; ends_at: string }>(
      c.api_base, decrypt(c.platform_key_enc), 'POST', '/platform/support-sessions',
      { staff_name: req.staff!.name, staff_email: req.staff!.email, reason: b.reason, minutes: b.minutes, web_base: c.web_base },
    );
    await record(req.staff!.id, 'opened support session', c.id, { reason: b.reason, minutes: b.minutes, session_id: s.id });
    res.status(201).json({ success: true, data: s });
  } catch (e) { platformFail(res, e); }
});

router.post('/clients/:id/support-sessions/:sid/end', requireStaff('Owner', 'Support'), async (req: StaffRequest, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Client not found');
  if (!/^[0-9a-f-]{36}$/i.test(req.params.sid)) return fail(res, 400, 'VALIDATION_ERROR', 'Bad session id');
  try {
    const s = await platformCall(c.api_base, decrypt(c.platform_key_enc), 'POST', `/platform/support-sessions/${req.params.sid}/end`);
    await record(req.staff!.id, 'ended support session', c.id, { session_id: req.params.sid });
    res.json({ success: true, data: s });
  } catch (e) { platformFail(res, e); }
});

// ─── Staff invites (Owner, Engineer, Support) ─────────────────────────────────

/** POST /clients/:id/admin-invites — a new Admin in the company with a one-time "set your password" link. */
router.post('/clients/:id/admin-invites', requireStaff('Owner', 'Engineer', 'Support'), async (req: StaffRequest, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2).max(80),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Username: 3–40 letters, digits, dots, dashes or underscores'),
    email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal('')),
    phone: z.string().trim().max(30).optional().nullable(),
  }), req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  try {
    const r = await platformCall<{ user_id: string; username: string; invite_url: string; expires_at: string }>(
      c.api_base, decrypt(c.platform_key_enc), 'POST', '/platform/admin-invites',
      { by: req.staff!.name, name: b.name, username: b.username, email: b.email || null, phone: b.phone || null, web_base: c.web_base },
    );
    await record(req.staff!.id, 'invited an admin', c.id, { name: b.name, username: r.username });
    res.status(201).json({ success: true, data: r });
  } catch (e) { platformFail(res, e); }
});

// ─── Company accounts (made directly, owner 30 Nov: "create accounts, not invite") ───

/** GET /clients/:id/accounts — the company's Admins, Operators and drivers. */
router.get('/clients/:id/accounts', requireStaff(), async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  try { res.json({ success: true, data: await platformCall(c.api_base, decrypt(c.platform_key_enc), 'GET', '/platform/accounts') }); }
  catch (e) { platformFail(res, e); }
});

/**
 * POST /clients/:id/accounts — an Admin / Operator (username + password) or a driver (phone + licence,
 * optional app password), ready to sign in. The company's system checks it (limits, duplicates, formats).
 * The password goes to the company's system only: it is never stored here or written to Activity.
 */
router.post('/clients/:id/accounts', requireStaff('Owner', 'Engineer', 'Support'), async (req: StaffRequest, res) => {
  const kind = req.body?.kind;
  if (kind !== 'office' && kind !== 'driver') return fail(res, 400, 'VALIDATION_ERROR', 'Choose Admin, Operator or Driver');
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  try {
    const r = await platformCall<{ kind: string; id: string; name: string; username?: string; role?: string; ref_id?: string; phone?: string; has_password?: boolean }>(
      c.api_base, decrypt(c.platform_key_enc), 'POST', '/platform/accounts', { ...req.body, by: req.staff!.name },
    );
    await record(req.staff!.id, kind === 'office' ? `added ${String(r.role ?? 'user').toLowerCase()}` : 'added driver', c.id,
      kind === 'office' ? { name: r.name, username: r.username, role: r.role } : { name: r.name, ref_id: r.ref_id, phone: r.phone, with_password: r.has_password });
    res.status(201).json({ success: true, data: r });
  } catch (e) { platformFail(res, e); }
});

/**
 * PUT /clients/:id/accounts/:kind/:aid — new password, or switch an office account off / on.
 * kind: office (Admin / Operator) or driver (driver-app password). The password goes to the
 * company's system only; Activity records that it changed, never what to.
 */
router.put('/clients/:id/accounts/:kind/:aid', requireStaff('Owner', 'Engineer', 'Support'), async (req: StaffRequest, res) => {
  const { kind, aid } = req.params;
  if ((kind !== 'office' && kind !== 'driver') || !/^[0-9a-f-]{36}$/i.test(aid)) return fail(res, 404, 'NOT_FOUND', 'Account not found');
  const b = parse(z.object({ password: z.string().min(4).max(200).optional(), active: z.boolean().optional() }), req.body, res);
  if (!b) return;
  if (!b.password && b.active === undefined) return fail(res, 400, 'VALIDATION_ERROR', 'Nothing to change.');
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  try {
    const r = await platformCall<{ name: string; username?: string; ref_id?: string; active?: boolean; password_changed: boolean }>(
      c.api_base, decrypt(c.platform_key_enc), 'PUT', `/platform/accounts/${kind}/${aid}`, { ...b, by: req.staff!.name },
    );
    const what = [b.password ? 'changed password' : null, b.active === false ? 'switched account off' : b.active === true ? 'switched account on' : null].filter(Boolean).join(', ');
    await record(req.staff!.id, what, c.id, { name: r.name, ...(r.username ? { username: r.username } : {}), ...(r.ref_id ? { ref_id: r.ref_id } : {}) });
    res.json({ success: true, data: r });
  } catch (e) { platformFail(res, e); }
});

// ─── Demo data (companies marked Demo; their server must also run with DEMO_DATA=on) ───

/** GET /clients/:id/demo-data — packs and what is in the company now. */
router.get('/clients/:id/demo-data', requireStaff(), async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  try { res.json({ success: true, data: await platformCall(c.api_base, decrypt(c.platform_key_enc), 'GET', '/platform/demo-data') }); }
  catch (e) { platformFail(res, e); }
});

/**
 * POST /clients/:id/demo-data — { action: load | reset | clear, pack?, confirm }. Only for a
 * company marked Demo here; `confirm` must be its short name (typed in the dialog), as reset and
 * clear remove its trips, customers, drivers, trucks and finance.
 */
router.post('/clients/:id/demo-data', requireStaff('Owner', 'Support'), async (req: StaffRequest, res) => {
  const b = parse(z.object({ action: z.enum(['load', 'reset', 'clear']), pack: z.string().trim().max(40).optional().nullable(), confirm: z.string().trim() }), req.body, res);
  if (!b) return;
  const c = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!c) return fail(res, 404, 'NOT_FOUND', 'Company not found');
  if (c.status !== 'Demo') return fail(res, 409, 'NOT_DEMO', 'Demo data is only for companies marked Demo (Settings → Status).');
  if (b.confirm.toLowerCase() !== c.key) return fail(res, 400, 'CONFIRM', `Type "${c.key}" to confirm.`);
  try {
    const r = await platformCall<Record<string, unknown>>(c.api_base, decrypt(c.platform_key_enc), 'POST', '/platform/demo-data', { action: b.action, pack: b.pack ?? null, by: req.staff!.name }, 120_000);
    await record(req.staff!.id, b.action === 'load' ? 'loaded demo data' : b.action === 'reset' ? 'reset demo data' : 'cleared demo data', c.id, { pack: b.pack ?? null });
    await checkClient(c).catch(() => undefined);
    res.json({ success: true, data: r });
  } catch (e) { platformFail(res, e); }
});

// ─── Activity ─────────────────────────────────────────────────────────────────

router.get('/activity', requireStaff(), async (req, res) => {
  const clientId = typeof req.query.client === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.client) ? req.query.client : undefined;
  const rows = await prisma.activityLog.findMany({
    where: clientId ? { clientId } : {},
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { staff: { select: { name: true, role: true } }, client: { select: { id: true, name: true } } },
  });
  res.json({
    success: true,
    data: rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), action: r.action, detail: r.detail, staff: r.staff ? { name: r.staff.name, role: r.staff.role } : null, client: r.client })),
  });
});
