/**
 * Signed calls from the Linaul Control Center to this deployment's platform API (/platform/*).
 * docs/linaul-platform/LINAUL_PLATFORM_PLAN.html, Phase 2.
 *
 * Every request carries:
 *   X-Platform-Timestamp  milliseconds since 1970 (must be within 2 minutes of the server's clock)
 *   X-Platform-Nonce      random, never reused (kept 5 minutes to refuse replays)
 *   X-Platform-Signature  hex HMAC-SHA256(PLATFORM_API_KEY, canonical string)
 * canonical string = METHOD \n PATH (with query) \n TIMESTAMP \n NONCE \n hex SHA-256 of the raw body ('' when none)
 *
 * The key is per client, made on the server by scripts/provision/client-secrets.sh and never in git.
 * scripts/platform/platform-call.mjs signs the same way, for staff until the Control Center exists.
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';

export const MAX_SKEW_MS = 2 * 60_000;
const NONCE_TTL_MS = 5 * 60_000;
export const MIN_KEY_LENGTH = 32;

export const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

export function canonical(method: string, path: string, timestamp: string, nonce: string, body: string): string {
  return [method.toUpperCase(), path, timestamp, nonce, sha256Hex(body)].join('\n');
}

export function sign(key: string, method: string, path: string, timestamp: string, nonce: string, body: string): string {
  return createHmac('sha256', key).update(canonical(method, path, timestamp, nonce, body)).digest('hex');
}

export type VerifyResult = { ok: true } | { ok: false; code: 'BAD_SIGNATURE' | 'STALE' | 'REPLAY' | 'MISSING'; message: string };

/** Remembers nonces for NONCE_TTL_MS so a captured request can't be sent again. */
export class NonceCache {
  private seen = new Map<string, number>();
  constructor(private now: () => number = Date.now) {}
  /** True when new (and remembers it); false when seen within the window. */
  take(nonce: string): boolean {
    const t = this.now();
    for (const [k, at] of this.seen) if (t - at > NONCE_TTL_MS) this.seen.delete(k);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, t);
    return true;
  }
}

export function verify(opts: {
  key: string; method: string; path: string; body: string;
  timestamp?: string; nonce?: string; signature?: string;
  now?: number; nonces: NonceCache;
}): VerifyResult {
  const { timestamp, nonce, signature } = opts;
  if (!timestamp || !nonce || !signature) return { ok: false, code: 'MISSING', message: 'Signed platform headers are missing.' };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs((opts.now ?? Date.now()) - ts) > MAX_SKEW_MS) {
    return { ok: false, code: 'STALE', message: 'The request is too old or the clocks differ by more than 2 minutes.' };
  }
  if (!/^[0-9a-f]{64}$/i.test(signature) || nonce.length < 8 || nonce.length > 128) return { ok: false, code: 'BAD_SIGNATURE', message: 'The signature does not match.' };
  const expected = Buffer.from(sign(opts.key, opts.method, opts.path, timestamp, nonce, opts.body), 'hex');
  const given = Buffer.from(signature, 'hex');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, code: 'BAD_SIGNATURE', message: 'The signature does not match.' };
  // Checked last, so a bad request never uses up a nonce.
  if (!opts.nonces.take(nonce)) return { ok: false, code: 'REPLAY', message: 'This request was already used.' };
  return { ok: true };
}
