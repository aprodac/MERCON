/** Names and defaults that depend on whose system this is (CLIENT_NAME). Mercon keeps its own; others stay neutral. */
import { companyShortName, isMerconClient, MERCON_SETTINGS_DEFAULTS, NEW_COMPANY_SETTINGS_DEFAULTS } from '@mercon/shared-types';

export const isMercon = (): boolean => isMerconClient(process.env.CLIENT_NAME);

export const settingsDefaults = () => (isMercon() ? MERCON_SETTINGS_DEFAULTS : NEW_COMPANY_SETTINGS_DEFAULTS);

/** The saved legal name, or null while it is still a placeholder. */
export function savedCompanyName(name: string | null | undefined): string | null {
  const n = name?.trim();
  return n && n !== MERCON_SETTINGS_DEFAULTS.companyLegalName && n !== NEW_COMPANY_SETTINGS_DEFAULTS.companyLegalName ? n : null;
}

/** Text that said Mercon's name: unchanged on Mercon's own system, else this company's (or `neutral`). */
export const companyText = (mercon: string, name: string | null | undefined, neutral = 'Our company'): string =>
  isMercon() ? mercon : savedCompanyName(name) ?? neutral;

/** "Ask the MERCON office…" / "Ask the office…" — for messages sent before anything is read from the database. */
export const officeName = (): string => (isMercon() ? 'the MERCON office' : 'the office');

/** Start of a download's file name: "MERCON", else the company's short name, else nothing but `fallback`. */
export const filePrefix = (name: string | null | undefined, fallback = 'company'): string =>
  isMercon() ? 'MERCON' : companyShortName(savedCompanyName(name) ?? fallback).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || fallback;
