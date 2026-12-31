/**
 * Module registry — the one list of what can be switched on or off in a deployment, used by the
 * API (enforcement, seed backfill, validation), the web (menu, Settings → Modules) and both phone
 * apps. Plan: docs/linaul-platform/LINAUL_PLATFORM_PLAN.html (Phase 1).
 *
 * Stored per deployment in `Settings`:
 *  - `enabledModules`  — modules that are on.
 *  - `hiddenModules`   — modules removed from the menu (anything neither on nor hidden shows as "coming soon").
 *  - `disabledFeatures` — features (switches inside a module) that are off; a feature is on unless listed.
 *  - `knownModules`    — every module key this deployment has already been offered, so a module added to
 *                        the product later is switched on once (if `defaultOn`) and never re-enabled after
 *                        someone turned it off.
 */

/**
 * Platform modules that deployment superadmins can toggle via Settings.
 * Supports Agile phased deployment where any page/module can be enabled/disabled.
 */
export const MODULE_KEYS = [
  'dashboard',
  'quotations',
  'trips',
  'drivers',
  'vehicles',
  'customers',
  'locations',
  'taxonomy',
  'expenses',
  'documents',
  'reports',
  'company-reports',
  'report-builder',
  'maintenance',
  'third-party',
  'invoices',
  'aprodac-documents',
  'learning',
  'recycle-bin',
  'finance',
  'zatca',
  'job-orders',
  'driver-leave',
  'payroll',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export type ModuleGroup = 'Operations' | 'Fleet' | 'Finance' | 'Documents & reports' | 'Platform';
export const MODULE_GROUPS: ModuleGroup[] = ['Operations', 'Fleet', 'Finance', 'Documents & reports', 'Platform'];

/** core = always on (the product doesn't work without it) · standard = part of the plan · add-on = sold separately. */
export type ModuleTier = 'core' | 'standard' | 'add-on';
export type ModuleApp = 'web' | 'operator' | 'driver';

export const FEATURE_KEYS = ['trips:tracking-links', 'trips:customer-app', 'expenses:fuel-log'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  apps: ModuleApp[];
}

export interface ModuleDef {
  key: ModuleKey;
  label: string;
  description: string;
  group: ModuleGroup;
  tier: ModuleTier;
  /** On for a new deployment, and switched on once in existing ones when the module is new. */
  defaultOn: boolean;
  /** Modules that must be on for this one to work. */
  requires?: ModuleKey[];
  /** Where switching it off changes something. */
  apps: ModuleApp[];
  features?: FeatureDef[];
  /** Not offered on the Modules page (always on, managed by the platform). */
  internal?: boolean;
}

export const MODULES: ModuleDef[] = [
  // Operations
  { key: 'dashboard', label: 'Dashboard', description: 'Home page with today’s numbers and alerts.', group: 'Operations', tier: 'standard', defaultOn: true, apps: ['web', 'operator'] },
  {
    key: 'trips', label: 'Trips', description: 'Creating, dispatching and tracking trips; the driver app’s trip flow.', group: 'Operations', tier: 'core', defaultOn: true, apps: ['web', 'operator', 'driver'],
    features: [
      { key: 'trips:tracking-links', label: 'Customer tracking links', description: 'Live truck, ETA and stops on a link sent to the customer; customer-wide fleet links; the Customer links screen.', apps: ['web', 'operator'] },
      { key: 'trips:customer-app', label: 'Customer-app check', description: 'Customers whose own app (iMile, JDL…) drivers update: the driver sends screenshots and the office confirms the times. Off: new trips use the normal driver flow.', apps: ['web', 'driver'] },
    ],
  },
  { key: 'job-orders', label: 'Job orders', description: 'One customer order with several services: transport lines create trips, plus equipment and manpower.', group: 'Operations', tier: 'add-on', defaultOn: false, requires: ['trips', 'customers'], apps: ['web', 'operator', 'driver'] },
  { key: 'quotations', label: 'Quotations', description: 'Price quotes, rate agreements, transit times and AI rate import.', group: 'Operations', tier: 'standard', defaultOn: true, requires: ['customers'], apps: ['web', 'operator'] },
  { key: 'customers', label: 'Customers', description: 'Customer records, contacts and billing details.', group: 'Operations', tier: 'core', defaultOn: true, apps: ['web', 'operator'] },
  { key: 'locations', label: 'Locations', description: 'Pickup and delivery places, with map pins.', group: 'Operations', tier: 'core', defaultOn: true, apps: ['web'] },
  // Fleet
  { key: 'drivers', label: 'Drivers', description: 'Driver records, licences, documents and app accounts.', group: 'Fleet', tier: 'core', defaultOn: true, apps: ['web', 'operator', 'driver'] },
  { key: 'driver-leave', label: 'Driver leave', description: 'Availability calendar and leave requests; approved leave keeps a driver off trips.', group: 'Fleet', tier: 'add-on', defaultOn: false, requires: ['drivers'], apps: ['web', 'operator', 'driver'] },
  { key: 'vehicles', label: 'Trucks', description: 'Trucks and trailers, specs, ownership and costs.', group: 'Fleet', tier: 'core', defaultOn: true, apps: ['web', 'operator'] },
  { key: 'maintenance', label: 'Maintenance', description: 'Service orders, workshops, service plans and inspections.', group: 'Fleet', tier: 'standard', defaultOn: true, requires: ['vehicles'], apps: ['web', 'operator'] },
  { key: 'third-party', label: 'Third-party fleet', description: 'Partner carriers and subcontracted trips.', group: 'Fleet', tier: 'standard', defaultOn: true, requires: ['trips'], apps: ['web', 'operator'] },
  // Finance
  { key: 'finance', label: 'Accounting & invoices', description: 'Invoices, bills, driver pay, advances, bank, journals and financial reports.', group: 'Finance', tier: 'standard', defaultOn: true, requires: ['customers'], apps: ['web', 'operator'] },
  { key: 'invoices', label: 'Invoice reports', description: 'Invoice and statement reports (the invoices themselves are part of Accounting).', group: 'Finance', tier: 'standard', defaultOn: true, requires: ['finance'], apps: ['web'] },
  {
    key: 'expenses', label: 'Expenses', description: 'Trip and company expenses with receipts.', group: 'Finance', tier: 'standard', defaultOn: true, apps: ['web', 'operator'],
    features: [
      { key: 'expenses:fuel-log', label: 'Fuel log', description: 'Fuel fills, litres, km per litre and the fuel price, in the operator app.', apps: ['operator'] },
    ],
  },
  { key: 'zatca', label: 'ZATCA e-invoicing', description: 'Sends tax invoices to ZATCA (Fatoora) and adds the QR code.', group: 'Finance', tier: 'add-on', defaultOn: true, requires: ['finance'], apps: ['web', 'operator'] },
  { key: 'payroll', label: 'HR & Payroll', description: 'Employees, salaries, the monthly payroll with GOSI, payslips, and their ledger entries. Admins only.', group: 'Finance', tier: 'add-on', defaultOn: true, requires: ['finance', 'drivers'], apps: ['web'] },
  // Documents & reports
  { key: 'documents', label: 'Documents', description: 'Driver, truck and trip documents with expiry tracking.', group: 'Documents & reports', tier: 'standard', defaultOn: true, apps: ['web', 'operator', 'driver'] },
  { key: 'reports', label: 'Reports', description: 'Operations and performance reports.', group: 'Documents & reports', tier: 'standard', defaultOn: true, apps: ['web', 'operator'] },
  { key: 'company-reports', label: 'Customer Excel exports', description: 'Trips, statements and rates filled into each customer’s own Excel layout.', group: 'Documents & reports', tier: 'add-on', defaultOn: true, apps: ['web'] },
  { key: 'report-builder', label: 'Report builder', description: 'Build custom reports with your own filters.', group: 'Documents & reports', tier: 'add-on', defaultOn: true, apps: ['web'] },
  // Platform
  { key: 'taxonomy', label: 'Taxonomy', description: 'Truck classes, trip line types and billing types.', group: 'Platform', tier: 'standard', defaultOn: true, apps: ['web'] },
  { key: 'aprodac-documents', label: 'Aprodac vault', description: 'Contracts and documents shared with Aprodac.', group: 'Platform', tier: 'standard', defaultOn: true, apps: ['web'] },
  { key: 'learning', label: 'Learning', description: 'Training videos and guides.', group: 'Platform', tier: 'standard', defaultOn: true, apps: ['web', 'operator'] },
  { key: 'recycle-bin', label: 'Recycle bin', description: 'Restore deleted records.', group: 'Platform', tier: 'core', defaultOn: true, apps: ['web', 'operator'], internal: true },
];

const BY_KEY = new Map(MODULES.map((m) => [m.key, m]));
export const moduleDef = (key: string): ModuleDef | undefined => BY_KEY.get(key as ModuleKey);
export const FEATURES: (FeatureDef & { module: ModuleKey })[] = MODULES.flatMap((m) => (m.features ?? []).map((f) => ({ ...f, module: m.key })));
export const featureDef = (key: string) => FEATURES.find((f) => f.key === key);

/**
 * Modules a client must turn on deliberately (Settings → Module governance).
 * They are left out of a new deployment's defaults and out of the seed's
 * "add new keys" backfill, so an existing deployment (Mercon) never gains
 * them by itself.
 */
export const OPT_IN_MODULE_KEYS: readonly ModuleKey[] = MODULES.filter((m) => !m.defaultOn).map((m) => m.key);

/** What a deployment has switched on unless someone changes it. */
export const DEFAULT_MODULE_KEYS: ModuleKey[] = MODULES.filter((m) => m.defaultOn).map((m) => m.key);

/** A feature works only while its module is on and the feature isn't switched off. */
export function isFeatureOn(feature: FeatureKey, enabledModules: readonly string[], disabledFeatures: readonly string[] = []): boolean {
  const def = featureDef(feature);
  if (!def) return false;
  return enabledModules.includes(def.module) && !disabledFeatures.includes(feature);
}

export interface ModuleProblem {
  key: ModuleKey;
  kind: 'core-off' | 'missing-requirement';
  message: string;
  /** For missing-requirement: the modules that need to be on. */
  missing?: ModuleKey[];
}

/** What's wrong with a set of enabled modules: core modules off, or modules on without what they need. */
export function checkModules(enabled: readonly string[]): ModuleProblem[] {
  const on = new Set(enabled);
  const problems: ModuleProblem[] = [];
  for (const m of MODULES) {
    if (m.tier === 'core' && !on.has(m.key)) {
      problems.push({ key: m.key, kind: 'core-off', message: `${m.label} is a core module and can't be switched off.` });
    }
    if (on.has(m.key) && m.requires?.length) {
      const missing = m.requires.filter((r) => !on.has(r));
      if (missing.length) {
        problems.push({
          key: m.key, kind: 'missing-requirement', missing,
          message: `${m.label} needs ${missing.map((r) => moduleDef(r)?.label ?? r).join(' and ')} switched on.`,
        });
      }
    }
  }
  return problems;
}

/** Modules that need `key` (directly or through another module) and are on. */
export function dependentsOf(key: ModuleKey, enabled: readonly string[]): ModuleKey[] {
  const on = new Set(enabled);
  const out = new Set<ModuleKey>();
  const walk = (k: ModuleKey) => {
    for (const m of MODULES) {
      if (on.has(m.key) && !out.has(m.key) && m.requires?.includes(k)) { out.add(m.key); walk(m.key); }
    }
  };
  walk(key);
  return [...out];
}

/** Everything `key` needs, directly or indirectly. */
export function requirementsOf(key: ModuleKey): ModuleKey[] {
  const out = new Set<ModuleKey>();
  const walk = (k: ModuleKey) => { for (const r of moduleDef(k)?.requires ?? []) if (!out.has(r)) { out.add(r); walk(r); } };
  walk(key);
  return [...out];
}

// ─── Business packs ──────────────────────────────────────────────────────────

export interface BusinessPack {
  key: string;
  label: string;
  description: string;
  /** Who it is for, in a few words. */
  example: string;
  /** Modules switched on (core modules are always added). Everything else selectable is switched off. */
  modules: ModuleKey[];
  /** Features switched off; every other feature of an enabled module is on. */
  featuresOff: FeatureKey[];
}

const CORE_KEYS = MODULES.filter((m) => m.tier === 'core').map((m) => m.key);

/**
 * Where a company operates: sets its timezone, phone country, and accounting currency in one go
 * (Control Center → New company). Saudi Arabia is the default for existing companies.
 */
export const COMPANY_REGIONS = [
  { key: 'SA', label: 'Saudi Arabia', defaultCountryCode: 'SA', defaultCountryDialCode: '+966', baseCurrency: 'SAR', timezone: 'Asia/Riyadh' },
  { key: 'IN', label: 'India', defaultCountryCode: 'IN', defaultCountryDialCode: '+91', baseCurrency: 'INR', timezone: 'Asia/Kolkata' },
] as const;
export type CompanyRegionKey = (typeof COMPANY_REGIONS)[number]['key'];
export const COMPANY_REGION_KEYS = COMPANY_REGIONS.map((r) => r.key) as [CompanyRegionKey, ...CompanyRegionKey[]];

/** The settings a region sets on a company's system. */
export function regionSettings(key: CompanyRegionKey) {
  const r = COMPANY_REGIONS.find((x) => x.key === key) ?? COMPANY_REGIONS[0];
  return { defaultCountryCode: r.defaultCountryCode, defaultCountryDialCode: r.defaultCountryDialCode, baseCurrency: r.baseCurrency, timezone: r.timezone };
}

export const BUSINESS_PACKS: BusinessPack[] = [
  {
    key: 'contract', label: 'Contract / last-mile', example: 'Carriers for iMile, JDL and e-commerce, like Mercon',
    description: 'Daily and monthly contract trips with customer-app checks, tracking links and full accounting.',
    modules: ['dashboard', 'quotations', 'maintenance', 'third-party', 'finance', 'invoices', 'expenses', 'payroll', 'zatca', 'documents', 'reports', 'company-reports', 'report-builder', 'taxonomy', 'aprodac-documents', 'learning'],
    featuresOff: [],
  },
  {
    key: 'multi-service', label: 'Multi-service', example: 'Transport plus equipment and manpower, like MMT',
    description: 'Job orders with transport, equipment and manpower lines, a service catalogue, driver leave and accounting.',
    modules: ['dashboard', 'job-orders', 'quotations', 'driver-leave', 'maintenance', 'third-party', 'finance', 'invoices', 'expenses', 'payroll', 'zatca', 'documents', 'reports', 'taxonomy', 'aprodac-documents', 'learning'],
    featuresOff: ['trips:customer-app'],
  },
  {
    key: 'long-haul', label: 'Long-haul', example: 'Intercity and GCC freight',
    description: 'Single and round trips with quotations, transit times, documents and accounting.',
    modules: ['dashboard', 'quotations', 'maintenance', 'third-party', 'finance', 'invoices', 'expenses', 'zatca', 'documents', 'reports', 'taxonomy', 'aprodac-documents', 'learning'],
    featuresOff: ['trips:customer-app'],
  },
  {
    key: 'equipment', label: 'Equipment rental', example: 'Cranes, low-beds and forklifts by the hour or day',
    description: 'Job orders for equipment and crews, maintenance and accounting.',
    modules: ['dashboard', 'job-orders', 'quotations', 'driver-leave', 'maintenance', 'finance', 'invoices', 'expenses', 'zatca', 'documents', 'reports', 'taxonomy', 'aprodac-documents', 'learning'],
    featuresOff: ['trips:customer-app', 'trips:tracking-links'],
  },
  {
    key: 'core', label: 'Start small', example: 'Pick everything yourself',
    description: 'Core modules only: trips, drivers, trucks, customers and locations.',
    modules: [],
    featuresOff: [],
  },
];

/** The enabled modules and disabled features a pack sets (core modules always included). */
export function packSelection(pack: BusinessPack): { enabledModules: ModuleKey[]; disabledFeatures: FeatureKey[] } {
  const on = new Set<ModuleKey>([...CORE_KEYS, ...pack.modules]);
  for (const k of [...on]) for (const r of requirementsOf(k)) on.add(r);
  return { enabledModules: MODULE_KEYS.filter((k) => on.has(k)), disabledFeatures: [...pack.featuresOff] };
}

/**
 * The list to save, without names of modules that no longer exist: clients send the whole saved list
 * back, so an old name (`rate-cards`) must not block every change. A name that was never saved is `unknown`.
 */
export function cleanModules(next: readonly string[], saved: readonly string[]): { modules: string[]; unknown: string[] } {
  const known = (k: string) => (MODULE_KEYS as readonly string[]).includes(k);
  const all = [...new Set(next)];
  return { modules: all.filter(known), unknown: all.filter((k) => !known(k) && !saved.includes(k)) };
}
