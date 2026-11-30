/**
 * Company-code builds (the shared Linaul apps): which company this phone works for.
 *
 * The person types their company's code once (e.g. MMT). The Linaul directory
 * (COMPANY_DIRECTORY, the Control Center's public /api/directory/:code) answers with
 * the company's name, brand and API address; it is saved on the phone and every
 * request goes there (setApiUrl). Changing company signs out first.
 * Builds with one fixed server (Mercon, own-brand apps) never use this file's state.
 */
import axios from 'axios';
import Constants from 'expo-constants';
import { safeSecureStore as SecureStore } from './secure-store';
import { COMPANY_DIRECTORY, PUSH_TOKEN_KEY, SESSION_KEY, TOKEN_KEY, setApiUrl, setAuthToken } from './api';
import { resetModuleCache } from './modules';
import { resetCompanyTimeZone } from './dates';

export interface Company {
  code: string;
  name: string;
  api_base: string;
  logo_url: string | null;
  primary_color: string | null;
}

const COMPANY_KEY = `${Constants.expoConfig?.slug ?? 'mercon-app'}_company`;

export class CompanyLookupError extends Error {
  constructor(message: string, readonly kind: 'unknown' | 'offline' | 'busy' | 'bad') { super(message); }
}

const valid = (c: unknown): c is Company =>
  !!c && typeof (c as Company).code === 'string' && typeof (c as Company).name === 'string'
  && typeof (c as Company).api_base === 'string' && /^https?:\/\//.test((c as Company).api_base);

/** Ask the directory which company has this code. */
export async function lookupCompany(rawCode: string): Promise<Company> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{3,12}$/.test(code)) throw new CompanyLookupError('A company code has 3 to 12 letters or digits.', 'bad');
  try {
    const { data } = await axios.get(`${COMPANY_DIRECTORY.replace(/\/+$/, '')}/${encodeURIComponent(code)}`, { timeout: 10000 });
    if (!valid(data?.data)) throw new CompanyLookupError('The answer was not understood. Try again later.', 'bad');
    return data.data;
  } catch (e) {
    if (e instanceof CompanyLookupError) throw e;
    const status = axios.isAxiosError(e) ? e.response?.status : undefined;
    if (status === 404) throw new CompanyLookupError('No company has this code. Check it with your company.', 'unknown');
    if (status === 429) throw new CompanyLookupError('Too many tries. Wait a minute and try again.', 'busy');
    if (!status) throw new CompanyLookupError('No connection. Check your internet and try again.', 'offline');
    throw new CompanyLookupError('Could not check the code right now. Try again later.', 'bad');
  }
}

/** The company saved on this phone, if any (also points the API at it). */
export async function loadSavedCompany(): Promise<Company | null> {
  try {
    const raw = await SecureStore.getItemAsync(COMPANY_KEY);
    const c = raw ? JSON.parse(raw) : null;
    if (!valid(c)) return null;
    setApiUrl(c.api_base);
    return c;
  } catch {
    return null;
  }
}

/** Use this company from now on. */
export async function saveCompany(c: Company): Promise<void> {
  setApiUrl(c.api_base);
  await SecureStore.setItemAsync(COMPANY_KEY, JSON.stringify(c));
}

/** Leave this company: sign out on the phone and forget everything tied to it. */
export async function forgetCompany(): Promise<void> {
  setAuthToken(null);
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(SESSION_KEY),
    SecureStore.deleteItemAsync(PUSH_TOKEN_KEY),
    SecureStore.deleteItemAsync(COMPANY_KEY),
  ].map((p) => p.catch(() => undefined)));
  setApiUrl('');
  resetModuleCache();
  resetCompanyTimeZone();
}
