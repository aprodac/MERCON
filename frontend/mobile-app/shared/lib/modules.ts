/**
 * Which modules and features this deployment has on (Settings → Modules on the web), for hiding menus
 * and screens in the phone apps. The server enforces the same rules; this only keeps people from
 * opening screens that would be refused. Registry: @mercon/shared-types (modules.ts).
 */
import { OPT_IN_MODULE_KEYS, isFeatureOn, type FeatureKey, type ModuleKey } from '@mercon/shared-types';
import { api } from './api';

export interface ModuleState {
  enabledModules: string[];
  disabledFeatures: string[];
  /** Kind of company (BUSINESS_PACKS key) — lays out the apps (packExperience in shared-types). Null = not set. */
  businessPack: string | null;
}
export interface ModuleGate { module?: ModuleKey; feature?: FeatureKey }

/** GET /settings (any signed-in user). Null when it can't be read. */
export async function fetchModuleState(): Promise<ModuleState | null> {
  try {
    const { data } = await api.get('/settings');
    const s = data?.data ?? {};
    if (!Array.isArray(s.enabledModules)) return null;
    return {
      enabledModules: s.enabledModules,
      disabledFeatures: Array.isArray(s.disabledFeatures) ? s.disabledFeatures : [],
      businessPack: typeof s.businessPack === 'string' ? s.businessPack : null,
    };
  } catch {
    return null;
  }
}

/**
 * Should a screen behind `gate` show? Unknown settings (offline, old server): everything shows except
 * opt-in modules (job orders, driver leave), which only show once they are known to be on.
 */
export function allows(state: ModuleState | null | undefined, gate: ModuleGate | undefined): boolean {
  if (!gate) return true;
  if (!state) return !(gate.module && OPT_IN_MODULE_KEYS.includes(gate.module));
  if (gate.module && !state.enabledModules.includes(gate.module)) return false;
  if (gate.feature && !isFeatureOn(gate.feature, state.enabledModules, state.disabledFeatures)) return false;
  return true;
}

export const MODULE_STATE_KEY = ['settings', 'module-state'] as const;

let cached: { at: number; state: ModuleState | null } | null = null;
/** fetchModuleState, reused for a minute (for API helpers that run often, such as share texts). */
export async function moduleStateCached(): Promise<ModuleState | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.state;
  const state = await fetchModuleState();
  cached = { at: Date.now(), state };
  return state;
}

/** Forget the cached module state (company-code builds, when another company is chosen). */
export function resetModuleCache() {
  cached = null;
}

/** Is a feature on? Unknown settings count as on (the server still refuses when it is off). */
export async function featureOn(feature: FeatureKey): Promise<boolean> {
  const state = await moduleStateCached();
  return state ? isFeatureOn(feature, state.enabledModules, state.disabledFeatures) : true;
}

export const TRACKING_OFF_MESSAGE = 'Customer tracking links are switched off for this company (Settings → Modules on the web).';
