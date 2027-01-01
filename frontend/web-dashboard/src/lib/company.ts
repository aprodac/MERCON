/**
 * Whose dashboard this is. One build serves every company; Mercon was the first, and its name,
 * logo and colours were written into the pages. Anything that shows them asks here instead, so
 * Mercon looks exactly as it always has and another company only ever sees its own name.
 *
 * Plain functions, not hooks, because exports and message texts need the name too. The company is
 * kept in localStorage (like the currency), so a reload starts with the right name. On a first
 * visit it is unknown until the public settings arrive: pages seen before sign-in use `useCompany`.
 */
import { companyShortName, isMerconName, NEW_COMPANY_SETTINGS_DEFAULTS } from '@mercon/shared-types';

export interface Company { mercon: boolean; legalName: string; appName: string; logoUrl: string | null; color: string }

const KEY = 'app.company';
const MERCON: Company = { mercon: true, legalName: 'MERCON Logistics', appName: 'MERCON Operator Platform', logoUrl: null, color: '#E8450F' };
const UNKNOWN: Company = { mercon: false, legalName: '', appName: '', logoUrl: null, color: NEW_COMPANY_SETTINGS_DEFAULTS.primaryColor };

function start(): Company {
  if (typeof window === 'undefined') return MERCON;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.mercon === 'boolean' && typeof saved.legalName === 'string') return { ...UNKNOWN, ...saved };
  } catch { /* private mode, or not ours */ }
  return /(^|\.)mercon\.tech$|^localhost$/i.test(window.location.hostname) ? MERCON : UNKNOWN;
}
let current = start();

/** `is_mercon` comes from the server (its CLIENT_NAME); an older server is judged by its name. */
export function setCompany(s: { is_mercon?: boolean; companyLegalName?: string | null; appName?: string | null; logoUrl?: string | null; primaryColor?: string | null }): Company {
  current = {
    mercon: s.is_mercon ?? (isMerconName(s.companyLegalName) || isMerconName(s.appName)),
    legalName: s.companyLegalName?.trim() || '', appName: s.appName?.trim() || '', logoUrl: s.logoUrl || null,
    color: s.primaryColor || UNKNOWN.color,
  };
  try {
    // An inline logo can be 400 KB: it comes with the settings, no need to keep it here
    localStorage.setItem(KEY, JSON.stringify({ ...current, logoUrl: current.logoUrl?.startsWith('data:') ? null : current.logoUrl }));
  } catch { /* this session only */ }
  return current;
}

export const getCompany = (): Company => current;
export const isMercon = (): boolean => current.mercon;

const nameOf = (c: Company) => {
  const placeholder = c.legalName === NEW_COMPANY_SETTINGS_DEFAULTS.companyLegalName;
  return (placeholder ? '' : c.legalName) || (c.appName === NEW_COMPANY_SETTINGS_DEFAULTS.appName ? '' : c.appName) || 'Our Company';
};
/** "MERCON Logistics" / "Al Rayyan Logistics Co." — in reports, messages and prints. */
export const companyName = (c: Company = current): string => (c.mercon ? 'MERCON Logistics' : nameOf(c));
/** "MERCON" / "Al Rayyan Logistics" — in running text. */
export const companyShort = (c: Company = current): string => (c.mercon ? 'MERCON' : companyShortName(nameOf(c)));
/** Start of a download's file name: "MERCON_" / "Al_Rayyan_Logistics_". */
export const companyFilePrefix = (): string => `${companyShort().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'Company'}_`;

/** The phone app drivers use. */
export const driverApp = (): string => (current.mercon ? 'MERCON Driver app' : 'Driver app');

/** Import templates: Mercon's own files, or the plain ones everyone else gets (/templates/standard). */
export const importTemplate = (merconFile: string, standardFile: string): string =>
  current.mercon ? `/templates/${merconFile}` : `/templates/standard/${standardFile}`;

/** The 3D truck beside trips: Mercon's has its name on the side. */
export const truckImage = (): string => (current.mercon ? '/mercon_truck_3d.png' : '/truck_3d_orange_transparent.png');
