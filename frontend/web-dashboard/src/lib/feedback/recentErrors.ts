import { AxiosError, isCancel } from 'axios';

/** Something that failed shortly before feedback was sent; superadmins see it with the feedback. */
export interface RecentError {
  at: string;
  route: string;
  message: string;
  /** "GET /trips/overview": never the query or the body, which can hold customer data. */
  request?: string;
  status?: number;
  /** The server's reference, to find the full error in the error console. */
  ref?: string;
}

const KEY = 'mercon_recent_errors';
const KEEP = 10;
const MAX_AGE_MS = 10 * 60_000;

/** What failed in the last ten minutes, newest first. In sessionStorage, so it survives reloading a broken page. */
export function recentErrors(): RecentError[] {
  try {
    const all = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as RecentError[];
    return all.filter((e) => Date.now() - Date.parse(e.at) < MAX_AGE_MS);
  } catch {
    return [];
  }
}

export function rememberError(e: Omit<RecentError, 'at' | 'route'>) {
  try {
    const entry: RecentError = { ...e, message: e.message.slice(0, 500), at: new Date().toISOString(), route: window.location.pathname.slice(0, 300) };
    // The same failure repeating (a page that refreshes itself) counts once, at its latest time.
    const others = recentErrors().filter((o) => !(o.message === entry.message && o.request === entry.request && o.route === entry.route));
    sessionStorage.setItem(KEY, JSON.stringify([entry, ...others].slice(0, KEEP)));
  } catch {
    // Storage full or blocked: only this extra help is lost.
  }
}

/** A failed API call. Not those cancelled by leaving a page, signed out, or made by this feature and the error reports. */
export function rememberRequestError(error: AxiosError<{ error?: { message?: string } }>) {
  const path = (error.config?.url ?? '').split('?')[0];
  if (isCancel(error) || error.response?.status === 401 || /^\/?(client-errors|feedback|auth)(\/|$)/.test(path)) return;
  const ref = error.response?.headers?.['x-request-id'];
  rememberError({
    message: String(error.response?.data?.error?.message || error.message || 'Request failed'),
    request: `${(error.config?.method ?? 'get').toUpperCase()} ${path}`.slice(0, 300),
    status: error.response?.status,
    ref: ref ? String(ref).slice(0, 100) : undefined,
  });
}
