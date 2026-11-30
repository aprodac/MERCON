/**
 * Calls a client stack's platform API (/platform/*), signed with that client's PLATFORM_API_KEY —
 * the same signing as backend/api-server/src/services/platform/signature.ts.
 */
import { createHash, createHmac, randomBytes } from 'crypto';

export function signRequest(key: string, method: string, path: string, body: string, now = Date.now()) {
  const timestamp = String(now);
  const nonce = randomBytes(16).toString('hex');
  const canonical = [method.toUpperCase(), path, timestamp, nonce, createHash('sha256').update(body, 'utf8').digest('hex')].join('\n');
  return { 'x-platform-timestamp': timestamp, 'x-platform-nonce': nonce, 'x-platform-signature': createHmac('sha256', key).update(canonical).digest('hex') };
}

export class PlatformError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

/** One signed call; throws PlatformError with the client's message when it refuses. */
export async function platformCall<T>(apiBase: string, key: string, method: 'GET' | 'PUT' | 'POST', path: string, payload?: unknown, timeoutMs = 10_000): Promise<T> {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(apiBase.replace(/\/+$/, '') + path, {
      method,
      headers: { 'content-type': 'application/json', ...signRequest(key, method, path, body) },
      ...(body ? { body } : {}),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new PlatformError(ctrl.signal.aborted ? 'The client server did not answer in time.' : `Could not reach the client server (${(e as Error).message}).`, 0, 'UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok || json?.success === false) {
    throw new PlatformError(json?.error?.message || `The client server answered ${res.status}.`, res.status, json?.error?.code);
  }
  return (json?.data ?? json) as T;
}
