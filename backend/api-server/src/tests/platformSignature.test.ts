import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NonceCache, sign, verify } from '../services/platform/signature';

const KEY = 'k'.repeat(44);
const body = JSON.stringify({ staff_name: 'Ilan', reason: 'Invoice layout' });
const base = (over: Partial<Parameters<typeof verify>[0]> = {}) => {
  const now = 1_800_000_000_000;
  const timestamp = String(now);
  const nonce = 'n-' + Math.random().toString(36).slice(2);
  return { key: KEY, method: 'POST', path: '/platform/support-sessions', body, timestamp, nonce, signature: sign(KEY, 'POST', '/platform/support-sessions', timestamp, nonce, body), now, nonces: new NonceCache(() => now), ...over };
};

test('a correctly signed request passes once and is refused when replayed', () => {
  const r = base();
  assert.deepEqual(verify(r), { ok: true });
  assert.equal((verify(r) as any).code, 'REPLAY');
});

test('changing the body, path, method or key breaks the signature', () => {
  assert.equal((verify({ ...base(), body: body.replace('Ilan', 'Eve') }) as any).code, 'BAD_SIGNATURE');
  assert.equal((verify({ ...base(), path: '/platform/config' }) as any).code, 'BAD_SIGNATURE');
  assert.equal((verify({ ...base(), method: 'PUT' }) as any).code, 'BAD_SIGNATURE');
  assert.equal((verify({ ...base(), key: 'x'.repeat(44) }) as any).code, 'BAD_SIGNATURE');
});

test('old requests and missing headers are refused, and a refused request does not use up its nonce', () => {
  const r = base();
  assert.equal((verify({ ...r, now: r.now! + 3 * 60_000 }) as any).code, 'STALE');
  assert.equal((verify({ ...r, signature: undefined }) as any).code, 'MISSING');
  assert.deepEqual(verify(r), { ok: true });
});
