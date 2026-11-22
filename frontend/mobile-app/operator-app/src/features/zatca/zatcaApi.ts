/**
 * ZATCA (Fatoora Phase 2) onboarding — the same `/zatca` endpoints as the web's Settings → ZATCA
 * page. Admin only, and only when the `zatca` module is on for this deployment. The status never
 * carries the private key or API secrets.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { ZatcaEnvironment, ZatcaInvoiceTypes, ZatcaStatus } from '@mercon/shared-types';

export type { ZatcaStatus, ZatcaEnvironment, ZatcaInvoiceTypes };

export interface ZatcaProfileForm {
  environment: ZatcaEnvironment;
  sellerNameAr: string;
  sellerNameEn: string;
  vatNumber: string;
  crNumber: string;
  branchName: string;
  businessCategory: string;
  invoiceTypes: ZatcaInvoiceTypes;
  buildingNumber: string;
  streetName: string;
  district: string;
  city: string;
  postalCode: string;
  additionalNumber: string;
  shortAddress: string;
}

/** An error the API explained, with per-field messages when the form was rejected. */
export class ZatcaProblem extends Error {
  constructor(public code: string, message: string, public fields: Record<string, string> = {}) { super(message); }
}

const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  const fields: Record<string, string> = {};
  for (const d of (err?.details ?? []) as { path?: string; message?: string }[]) if (d.path && d.message && !fields[d.path]) fields[d.path] = d.message;
  throw new ZatcaProblem(err?.code ?? (e?.response?.status === 403 ? 'FORBIDDEN' : 'ERROR'), err?.message ?? e?.message ?? 'Something went wrong. Try again.', fields);
};

export const zatcaApi = {
  async status(): Promise<ZatcaStatus> {
    try { const { data } = await api.get('/zatca'); return data.data; } catch (e) { return problem(e); }
  },
  async saveProfile(form: ZatcaProfileForm): Promise<ZatcaStatus> {
    try { const { data } = await api.put('/zatca/profile', form); return data.data; } catch (e) { return problem(e); }
  },
  async connect(otp: string): Promise<ZatcaStatus> {
    try { const { data } = await api.post('/zatca/connect', { otp }, { timeout: 120_000 }); return data.data; } catch (e) { return problem(e); }
  },
  async runChecks(): Promise<ZatcaStatus> {
    try { const { data } = await api.post('/zatca/compliance-checks', {}, { timeout: 120_000 }); return data.data; } catch (e) { return problem(e); }
  },
  async activate(): Promise<ZatcaStatus> {
    try { const { data } = await api.post('/zatca/production'); return data.data; } catch (e) { return problem(e); }
  },
  async reset(): Promise<ZatcaStatus> {
    try { const { data } = await api.post('/zatca/reset', { confirm: 'RESET' }); return data.data; } catch (e) { return problem(e); }
  },
};
