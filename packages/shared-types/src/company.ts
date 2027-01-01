/**
 * Whose system is this? One server and database per company, told apart by CLIENT_NAME (see
 * docker-compose.yml). Mercon was the first company and its name, VAT number and artwork were
 * written into the code; everything that prints them goes through here, so no other company does.
 */
export const MERCON_VAT_NUMBER = '312709215800003';
export const MERCON_CR_NUMBER = '1009152862';

/** What a new Settings row holds until the company's own details are saved. */
export const MERCON_SETTINGS_DEFAULTS = {
  appName: 'MERCON Operator Platform', companyLegalName: 'MERCON Operations Ltd.',
  vatNumber: MERCON_VAT_NUMBER as string | null, crNumber: MERCON_CR_NUMBER as string | null, primaryColor: '#E8450F',
};
export const NEW_COMPANY_SETTINGS_DEFAULTS: typeof MERCON_SETTINGS_DEFAULTS = {
  appName: 'Operations Platform', companyLegalName: 'Your Company', vatNumber: null, crNumber: null, primaryColor: '#334155',
};

/** Mercon's own servers: `mercon` (production), `dev` (its copy), and a machine with no name set (local work). */
export function isMerconClient(clientName: string | null | undefined): boolean {
  const c = (clientName ?? '').trim().toLowerCase();
  return c === '' || c === 'mercon' || c === 'dev';
}

/** A company whose saved name is Mercon's. */
export const isMerconName = (name: string | null | undefined): boolean => /\bmercon\b/i.test(name ?? '');

/** "Al Rayyan Logistics Co. Ltd." → "Al Rayyan Logistics": the name without its legal ending. */
export function companyShortName(name: string): string {
  const short = name.trim().replace(/(?:[\s,]+(?:co|company|ltd|limited|llc|l\.l\.c|est|establishment|inc|corp|corporation)\.?)+$/i, '').trim();
  return short || name.trim();
}
