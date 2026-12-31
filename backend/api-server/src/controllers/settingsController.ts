import { Request, Response } from 'express';
import { prisma } from '../db';
import { DEFAULT_MODULE_KEYS, COMMON_TIMEZONES, FEATURE_KEYS, MODULE_KEYS, checkModules, isFeatureOn, moduleDef, featureDef, normalizeAssistantConfig, type FeatureKey } from '@mercon/shared-types';
import { AccountingError } from '../utils/accountingEngine';
import { saveAdvanceAccounts } from '../services/advanceAccounts';
import { logAuditEvent } from '../services/auditService';

const SINGLETON_ID = 'singleton';

const DEFAULT_SETTINGS = {
  id: SINGLETON_ID,
  appName: 'MERCON Operator Platform',
  companyLegalName: 'MERCON Operations Ltd.',
  vatNumber: '312709215800003',
  crNumber: '1009152862',
  logoUrl: null,
  primaryColor: '#E8450F',
  timezone: 'Asia/Riyadh',
  defaultCountryCode: 'SA',
  defaultCountryDialCode: '+966',
  enabledModules: [...DEFAULT_MODULE_KEYS],
  hiddenModules: [],
  disabledFeatures: [],
  knownModules: [...MODULE_KEYS],
  defaultRedirectModule: 'quotations',
  themeColors: null,
  taxonomyConfig: null,
  maintenanceMode: false,
  maintenanceBanner: null,
  updated_by: null,
  updatedAt: new Date(),
};

/** Used by trip creation to stamp carrier_name from this deployment's own name, not a hardcoded literal. */
export async function getCompanyLegalName(): Promise<string> {
  try {
    const settings = await getOrCreateSettings();
    return settings?.companyLegalName || 'MERCON Operations Ltd.';
  } catch {
    return 'MERCON Operations Ltd.';
  }
}

/**
 * Single source of truth for "is module X on for this deployment" — used by
 * requireModuleEnabled and by controllers that need to filter cross-module
 * data (reports, trash, vehicle financials) rather than 403 outright.
 */
export async function getEnabledModules(): Promise<Set<string>> {
  try {
    const settings = await getOrCreateSettings();
    return new Set(settings?.enabledModules || DEFAULT_MODULE_KEYS);
  } catch {
    return new Set(DEFAULT_MODULE_KEYS);
  }
}

/**
 * Is a feature (a switch inside a module, FEATURE_KEYS) on for this deployment? On unless its module
 * is off or it is listed in Settings.disabledFeatures.
 */
export async function isFeatureEnabled(feature: FeatureKey): Promise<boolean> {
  try {
    const settings = await getOrCreateSettings();
    return isFeatureOn(feature, settings?.enabledModules || DEFAULT_MODULE_KEYS, (settings as any)?.disabledFeatures || []);
  } catch {
    return true;
  }
}

// enabledModules defaults to every known module on first creation — this is
// the row's *only* creation path (also used by seed.ts's own upsert with the
// same default), so a deployment can never end up with an empty list simply
// because a request created the row before the seed ran. requireModuleEnabled
// fails closed on an empty list, so getting this default wrong 403s every
// gated module at once.
async function getOrCreateSettings() {
  try {
    return await prisma.settings.upsert({
      where: { id: SINGLETON_ID },
      update: {},
      create: { 
        id: SINGLETON_ID, 
        enabledModules: [...DEFAULT_MODULE_KEYS], knownModules: [...MODULE_KEYS], 
        hiddenModules: [], 
        defaultRedirectModule: 'quotations',
        vatNumber: '312709215800003',
        crNumber: '1009152862'
      },
    });
  } catch (err: any) {
    console.warn('[Settings] Unable to query Settings from database, using defaults:', err.message || err);
    return DEFAULT_SETTINGS as any;
  }
}

/* ─── Public branding — unauthenticated, so the login page can brand itself ── */
export const getPublicSettings = async (_req: Request, res: Response) => {
  try {
    const settings = await getOrCreateSettings();
    return res.json({
      success: true,
      data: {
        appName: settings.appName,
        companyLegalName: settings.companyLegalName,
        vatNumber: settings.vatNumber,
        crNumber: settings.crNumber,
        logoUrl: settings.logoUrl,
        primaryColor: settings.primaryColor,
        themeColors: settings.themeColors,
        timezone: settings.timezone,
        supportWhatsapp: settings.supportWhatsapp,
        defaultCountryCode: settings.defaultCountryCode,
        defaultCountryDialCode: settings.defaultCountryDialCode,
        baseCurrency: settings.baseCurrency,
        maintenanceMode: settings.maintenanceMode,
        maintenanceBanner: settings.maintenanceBanner,
      },
    });
  } catch (error) {
    return res.json({
      success: true,
      data: {
        appName: DEFAULT_SETTINGS.appName,
        companyLegalName: DEFAULT_SETTINGS.companyLegalName,
        vatNumber: DEFAULT_SETTINGS.vatNumber,
        crNumber: DEFAULT_SETTINGS.crNumber,
        logoUrl: DEFAULT_SETTINGS.logoUrl,
        primaryColor: DEFAULT_SETTINGS.primaryColor,
        themeColors: null,
        timezone: DEFAULT_SETTINGS.timezone,
        supportWhatsapp: null,
        defaultCountryCode: DEFAULT_SETTINGS.defaultCountryCode,
        defaultCountryDialCode: DEFAULT_SETTINGS.defaultCountryDialCode,
        baseCurrency: 'SAR',
        maintenanceMode: false,
        maintenanceBanner: null,
      },
    });
  }
};

/* ─── Full settings — authenticated ─────────────────────────────────────────── */
export const getSettings = async (_req: Request, res: Response) => {
  try {
    const settings = await getOrCreateSettings();
    return res.json({ success: true, data: settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load settings' } });
  }
};

/* ─── The floating assistant: what it reports and how it looks — any Admin ──── */
export const updateAssistantConfig = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    // Already validated by the route; normalising fills anything missing with defaults.
    const assistantConfig = normalizeAssistantConfig(req.body);
    await getOrCreateSettings();
    const settings = await prisma.settings.update({
      where: { id: SINGLETON_ID },
      data: { assistantConfig: assistantConfig as any, updated_by: userId },
    });
    return res.json({ success: true, data: settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the assistant settings' } });
  }
};

/* ─── Update just the timezone — any Admin ──────────────────────────────────── */
/** Tax invoice letterhead: images are /uploads/… links; text prints as given; '' or null clears. */
const LETTERHEAD_FIELDS = ['invoiceHeaderUrl', 'invoiceFooterUrl', 'invoiceStampUrl', 'companyNameAr', 'companyAddress', 'companyPhone', 'companyEmail', 'companyWebsite'] as const;

/** PUT /settings/invoice-letterhead — the printed tax invoice's header, footer, stamp and contact lines (Admin). */
export const updateInvoiceLetterhead = async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {};
    for (const key of LETTERHEAD_FIELDS) {
      const v = req.body?.[key];
      if (v === undefined) continue;
      if (v !== null && typeof v !== 'string') {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: `${key} must be text` } });
      }
      if (key.endsWith('Url') && v && v.trim() && !/^\/uploads\//.test(v.trim())) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Upload the image first; only /uploads/… links are accepted' } });
      }
      data[key] = v && v.trim() ? v.trim().slice(0, 1000) : null;
    }
    data.updated_by = (req as any).user?.id;
    await getOrCreateSettings();
    const settings = await prisma.settings.update({ where: { id: SINGLETON_ID }, data });
    const out: Record<string, unknown> = {};
    for (const key of LETTERHEAD_FIELDS) out[key] = (settings as any)[key] ?? null;
    return res.json({ success: true, data: out });
  } catch (error: any) {
    console.error('[Settings] Failed to update the invoice letterhead:', error);
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the invoice letterhead' } });
  }
};

export const updateTimezone = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { timezone } = req.body;

    if (typeof timezone !== 'string' || !(COMMON_TIMEZONES as readonly string[]).includes(timezone)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'timezone must be one of the supported IANA timezones' },
      });
    }

    await getOrCreateSettings();
    const settings = await prisma.settings.update({
      where: { id: SINGLETON_ID },
      data: { timezone, updated_by: userId },
    });

    return res.json({ success: true, data: settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update timezone' } });
  }
};

/* ─── Ops WhatsApp number for the tracking page's "Ask us" button — any Admin ─ */
export const updateSupportWhatsapp = async (req: Request, res: Response) => {
  try {
    const raw = req.body?.supportWhatsapp;
    const digits = typeof raw === 'string' ? raw.replace(/[^0-9]/g, '') : '';
    if (raw != null && raw !== '' && (digits.length < 8 || digits.length > 15)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Enter the WhatsApp number with its country code, e.g. 966501234567' },
      });
    }
    await getOrCreateSettings();
    const settings = await prisma.settings.update({
      where: { id: SINGLETON_ID },
      data: { supportWhatsapp: digits || null, updated_by: (req as any).user?.id },
    });
    return res.json({ success: true, data: settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the WhatsApp number' } });
  }
};

/** PUT /settings/advance-accounts (Admin): the ledger account each kind of advance is held in. */
export const updateAdvanceAccounts = async (req: Request, res: Response) => {
  try {
    await getOrCreateSettings();
    return res.json({ success: true, data: await saveAdvanceAccounts(req.body, (req as any).user?.id) });
  } catch (error) {
    if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the advance accounts' } });
  }
};

/* ─── Bata: the company's default rate per trip day — any Admin ─────────────── */
export const updateBataSettings = async (req: Request, res: Response) => {
  try {
    const raw = req.body?.defaultBataPerDay;
    const rate = raw === null || raw === '' || raw === undefined ? null : Number(raw);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 1_000_000)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Bata per day must be a positive amount, or empty for none.' } });
    }
    await getOrCreateSettings();
    const settings = await prisma.settings.update({
      where: { id: SINGLETON_ID },
      data: { defaultBataPerDay: rate === null ? null : Math.round(rate * 100) / 100, updated_by: (req as any).user?.id },
    });
    return res.json({ success: true, data: { defaultBataPerDay: settings.defaultBataPerDay === null ? null : Number(settings.defaultBataPerDay) } });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the bata rate' } });
  }
};

type ModuleState = 'on' | 'coming soon' | 'hidden';
const stateOf = (s: { enabledModules: string[]; hiddenModules: string[] }, key: string): ModuleState =>
  s.enabledModules.includes(key) ? 'on' : s.hiddenModules.includes(key) ? 'hidden' : 'coming soon';

/** What changed in modules, features and the landing page between two Settings rows. */
export function moduleChanges(
  a: { enabledModules: string[]; hiddenModules: string[]; disabledFeatures?: string[]; defaultRedirectModule?: string | null },
  b: { enabledModules: string[]; hiddenModules: string[]; disabledFeatures?: string[]; defaultRedirectModule?: string | null },
): { key: string; label: string; from: string; to: string }[] {
  const out: { key: string; label: string; from: string; to: string }[] = [];
  for (const k of MODULE_KEYS) {
    const from = stateOf(a, k), to = stateOf(b, k);
    if (from !== to) out.push({ key: k, label: moduleDef(k)?.label ?? k, from, to });
  }
  for (const f of FEATURE_KEYS) {
    const from = (a.disabledFeatures ?? []).includes(f) ? 'off' : 'on';
    const to = (b.disabledFeatures ?? []).includes(f) ? 'off' : 'on';
    if (from !== to) out.push({ key: f, label: featureDef(f)?.label ?? f, from, to });
  }
  if ((a.defaultRedirectModule ?? '') !== (b.defaultRedirectModule ?? '')) {
    out.push({ key: 'landing', label: 'Landing page', from: moduleDef(a.defaultRedirectModule ?? '')?.label ?? (a.defaultRedirectModule || '—'), to: moduleDef(b.defaultRedirectModule ?? '')?.label ?? (b.defaultRedirectModule || '—') });
  }
  return out;
}

/** GET /settings/module-history — recent module changes (who, when, what), newest first. */
export const getModuleHistory = async (_req: Request, res: Response) => {
  try {
    const rows = await prisma.auditLog.findMany({
      where: { action: 'MODULES_UPDATED' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, createdAt: true, metadata: true, user: { select: { name: true, username: true } } },
    });
    res.json({
      success: true,
      data: rows.map((r) => {
        const m = (r.metadata ?? {}) as { changes?: unknown; pack?: unknown; platform_actor?: unknown; support_staff?: unknown };
        const by = typeof m.platform_actor === 'string' ? m.platform_actor
          : typeof m.support_staff === 'string' ? `Linaul support (${m.support_staff})`
            : r.user?.name || r.user?.username || 'Someone';
        return { id: r.id, at: r.createdAt.toISOString(), by, pack: typeof m.pack === 'string' ? m.pack : null, changes: Array.isArray(m.changes) ? m.changes : [] };
      }),
    });
  } catch (error) {
    console.error('[Settings] module history failed:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load the module history' } });
  }
};

/* ─── Update settings — requireSuperAdmin gated ─────────────────────────────── */
export const updateSettings = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const {
      appName,
      companyLegalName,
      vatNumber,
      crNumber,
      logoUrl,
      primaryColor,
      themeColors,
      taxonomyConfig,
      maintenanceMode,
      maintenanceBanner,
      timezone,
      defaultCountryCode,
      defaultCountryDialCode,
      baseCurrency,
      enabledModules,
      hiddenModules,
      disabledFeatures,
      defaultRedirectModule,
      pack,
    } = req.body;


    const data: Record<string, unknown> = {};
    if (appName !== undefined) data.appName = String(appName).trim();
    if (companyLegalName !== undefined) data.companyLegalName = String(companyLegalName).trim();
    if (vatNumber !== undefined) data.vatNumber = vatNumber ? String(vatNumber).trim() : null;
    if (crNumber !== undefined) data.crNumber = crNumber ? String(crNumber).trim() : null;
    if (logoUrl !== undefined) data.logoUrl = logoUrl ? String(logoUrl).trim() : null;
    if (primaryColor !== undefined) data.primaryColor = String(primaryColor).trim();
    if (themeColors !== undefined) data.themeColors = themeColors;
    if (taxonomyConfig !== undefined) data.taxonomyConfig = taxonomyConfig;
    if (maintenanceMode !== undefined) data.maintenanceMode = Boolean(maintenanceMode);
    if (maintenanceBanner !== undefined) data.maintenanceBanner = maintenanceBanner ? String(maintenanceBanner).trim() : null;
    if (timezone !== undefined) {
      if (typeof timezone !== 'string' || !timezone.trim()) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'timezone must be a non-empty string' } });
      }
      data.timezone = timezone.trim();
    }
    if (defaultCountryCode !== undefined) data.defaultCountryCode = String(defaultCountryCode).trim();
    if (defaultCountryDialCode !== undefined) data.defaultCountryDialCode = String(defaultCountryDialCode).trim();
    if (baseCurrency !== undefined) {
      const code = String(baseCurrency).trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Base currency must be a 3-letter code, e.g. INR or SAR' } });
      data.baseCurrency = code;
    }
    if (defaultRedirectModule !== undefined) data.defaultRedirectModule = String(defaultRedirectModule).trim();
    if (enabledModules !== undefined) {
      if (!Array.isArray(enabledModules) || !enabledModules.every((m) => typeof m === 'string')) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'enabledModules must be an array of strings' } });
      }
      data.enabledModules = enabledModules;
    }
    if (hiddenModules !== undefined) {
      if (!Array.isArray(hiddenModules) || !hiddenModules.every((m) => typeof m === 'string')) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'hiddenModules must be an array of strings' } });
      }
      data.hiddenModules = hiddenModules;
    }
    if (disabledFeatures !== undefined) {
      if (!Array.isArray(disabledFeatures) || !disabledFeatures.every((f) => (FEATURE_KEYS as readonly string[]).includes(f))) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: `disabledFeatures must only hold: ${FEATURE_KEYS.join(', ')}` } });
      }
      data.disabledFeatures = [...new Set(disabledFeatures as string[])];
    }
    data.updated_by = userId;

    const before = await getOrCreateSettings();

    // Module rules (shared-types MODULES): known keys only, core modules stay on, requirements met;
    // a module can't be on and hidden at once.
    if (enabledModules !== undefined || hiddenModules !== undefined) {
      const nextEnabled: string[] = [...new Set((data.enabledModules as string[] | undefined) ?? (before.enabledModules as string[]))];
      const unknown = nextEnabled.filter((k) => !(MODULE_KEYS as readonly string[]).includes(k));
      if (unknown.length) {
        return res.status(400).json({ success: false, error: { code: 'UNKNOWN_MODULE', message: `Unknown module: ${unknown.join(', ')}` } });
      }
      const problems = checkModules(nextEnabled);
      if (problems.length) {
        return res.status(400).json({ success: false, error: { code: 'MODULE_RULES', message: problems.map((p) => p.message).join(' '), details: problems } });
      }
      data.enabledModules = nextEnabled;
      const nextHidden = ((data.hiddenModules as string[] | undefined) ?? (before.hiddenModules as string[])).filter((k: string) => !nextEnabled.includes(k));
      data.hiddenModules = [...new Set(nextHidden)];
    }

    const settings = await prisma.settings.update({ where: { id: SINGLETON_ID }, data });

    // Change history for Settings → Modules (audit log, action MODULES_UPDATED).
    const changes = moduleChanges(before, settings);
    if (changes.length) {
      await logAuditEvent({ req, action: 'MODULES_UPDATED', entityType: 'Settings', entityId: SINGLETON_ID, metadata: { changes, ...(typeof pack === 'string' && pack ? { pack } : {}), ...((req as any).platformActor ? { platform_actor: (req as any).platformActor } : {}) } });
    }

    return res.json({ success: true, data: settings });
  } catch (error: any) {
    console.error('[Settings] Failed to update settings:', error);
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error?.message || 'Failed to update settings' } });
  }
};

/* ─── SuperAdmin Health Diagnostics Endpoint ───────────────────────────────── */
export const getSystemHealth = async (_req: Request, res: Response) => {
  try {
    const dbStartTime = Date.now();
    const userCount = await prisma.user.count({ where: { isActive: true } });
    const dbLatencyMs = Date.now() - dbStartTime;

    const tripCount = await prisma.trip.count();
    const driverCount = await prisma.driver.count({ where: { isActive: true } });
    const vehicleCount = await prisma.vehicle.count({ where: { isActive: true } });

    return res.json({
      success: true,
      data: {
        status: 'HEALTHY',
        timestamp: new Date().toISOString(),
        database: {
          connected: true,
          latencyMs: dbLatencyMs,
        },
        telemetry: {
          activeUsers: userCount,
          activeDrivers: driverCount,
          activeVehicles: vehicleCount,
          totalTrips: tripCount,
          serverUptimeSeconds: process.uptime(),
          nodeVersion: process.version,
          memoryUsage: process.memoryUsage(),
        },
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: { code: 'HEALTH_CHECK_FAILED', message: error.message || 'System health verification failed' },
    });
  }
};

/* ─── SuperAdmin Audit Logs Endpoint ────────────────────────────────────────── */
/**
 * Real audit trail, backed by the AuditLog table that auditService.logAuditEvent
 * writes to (user management actions, Finance journal/invoice/bill state changes,
 * etc.) — not a reconstructed feed. Supports filtering and pagination for the
 * dedicated Audit Log page; called with no query params for the small
 * System Health widget's recent-activity stream.
 */
export const getAuditLogs = async (req: Request, res: Response) => {
  try {
    const { action, entityType, userId, date_from, date_to, search, page = '1', per_page = '50' } = req.query;

    const pageNumber = Math.max(1, parseInt(page as string) || 1);
    const limit = Math.max(1, parseInt(per_page as string) || 50);
    const skip = (pageNumber - 1) * limit;

    const whereClause: any = {};

    if (action && action !== 'all') {
      whereClause.action = action as string;
    }

    if (entityType && entityType !== 'all') {
      whereClause.entityType = entityType as string;
    }

    if (userId && userId !== 'all') {
      whereClause.userId = userId as string;
    }

    if (date_from || date_to) {
      whereClause.createdAt = {};
      if (date_from) whereClause.createdAt.gte = new Date(date_from as string);
      if (date_to) whereClause.createdAt.lte = new Date(date_to as string);
    }

    if (search) {
      const q = String(search).trim();
      whereClause.OR = [
        { action: { contains: q, mode: 'insensitive' } },
        { entityType: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [logs, total, distinctActions, distinctEntityTypes] = await Promise.all([
      prisma.auditLog.findMany({
        where: whereClause,
        include: {
          user: { select: { id: true, name: true, username: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where: whereClause }),
      prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
      prisma.auditLog.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' } }),
    ]);

    return res.json({
      success: true,
      data: logs,
      pagination: {
        page: pageNumber,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
      filters: {
        actions: distinctActions.map((a) => a.action),
        entityTypes: distinctEntityTypes.map((e) => e.entityType),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to fetch audit logs' } });
  }
};
