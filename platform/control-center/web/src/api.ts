/** Control Center API client. The sign-in token lives in sessionStorage (gone when the tab closes). */
import type { AccessInfo, LimitLevel, ModuleKey, FeatureKey } from '@mercon/shared-types';

const TOKEN = 'cc_token';
export const token = {
  get: () => { try { return sessionStorage.getItem(TOKEN); } catch { return null; } },
  set: (t: string | null) => { try { t ? sessionStorage.setItem(TOKEN, t) : sessionStorage.removeItem(TOKEN); } catch { /* private mode */ } },
};

export class ApiError extends Error { constructor(message: string, public code?: string, public status?: number) { super(message); } }

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const t = token.get();
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.success === false) {
    const code = json?.error?.code;
    if (res.status === 401 && code === 'SIGNED_OUT') { token.set(null); if (!location.pathname.startsWith('/sign-in')) location.href = '/sign-in'; }
    if (res.status === 403 && code === 'CHANGE_PASSWORD' && location.pathname !== '/welcome') location.href = '/welcome';
    throw new ApiError(json?.error?.message || `Request failed (${res.status})`, code, res.status);
  }
  return json?.data as T;
}

export type Role = 'Owner' | 'Support' | 'Engineer';
export interface Staff { id: string; name: string; email: string; role: Role; is_active: boolean; placeholder: boolean; totp_enabled: boolean; must_change_password: boolean; last_login_at: string | null; created_at: string }

export interface ClientStatus {
  client: string | null; version: string | null; server_time: string; database_ms: number;
  company: {
    name: string | null; legal_name: string | null; timezone: string | null;
    /** Region (client stacks from 2026-12-11 on; older ones don't send these). */
    country_code?: string | null; dial_code?: string | null; currency?: string | null;
    bata_per_day?: number | null; fuel_price_per_litre?: number | null;
  };
  branding?: { app_name: string | null; legal_name: string | null; legal_name_ar: string | null; logo_url: string | null; primary_color: string | null; vat_number?: string | null; cr_number?: string | null };
  counts: { users: number; drivers: number; trucks: number; trips_this_month: number };
  modules: { enabled: ModuleKey[]; hidden: ModuleKey[]; disabled_features: FeatureKey[] };
  maintenance: { on: boolean; banner: string | null };
  active_support_sessions: number;
  /** Linaul plan (client stacks from Phase 5 on; older ones don't send it). */
  plan?: {
    plan: string | null; plan_label: string | null; limits: { drivers: number | null; users: number | null };
    usage: { drivers: number; users: number }; levels: { drivers: LimitLevel; users: LimitLevel };
    trial_ends_at: string | null; access_setting: 'full' | 'read_only' | 'suspended'; access: AccessInfo;
  };
}
export type CompanyStatus = 'Live' | 'Trial' | 'Demo' | 'Suspended';
export interface Company {
  id: string; key: string; name: string; status: CompanyStatus; api_base: string; web_base: string;
  pack: string | null; ring: 'pilot' | 'general'; app_code: string | null; notes: string | null; archived: boolean; created_at: string;
  last_check: { ok: boolean; at: string; ms: number | null; error: string | null; status: ClientStatus | null } | null;
}
export interface SupportSession { id: string; staff_name: string; staff_email: string | null; reason: string; state: 'waiting' | 'active' | 'ended' | 'expired' | 'unused'; created_at: string; signed_in_at: string | null; ends_at: string; ended_at: string | null; ended_by: string | null; actions: number }
export interface Invite { user_id: string; username: string; invite_url: string; expires_at: string }
export interface Activity { id: string; at: string; action: string; detail: Record<string, unknown> | null; staff: { name: string; role: Role } | null; client: { id: string; name: string } | null }

/** A company's logo as an image source: inline images and links as they are, /uploads paths through its API. */
export function logoSrc(c: Pick<Company, 'api_base'>, logo: string | null | undefined): string | null {
  if (!logo) return null;
  if (/^(data:|https?:)/.test(logo)) return logo;
  return `${c.api_base}${logo.startsWith('/') ? '' : '/'}${logo}`;
}
