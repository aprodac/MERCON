import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'crypto';
import { base32Decode, base32Encode, checkTotp, totp } from '../totp';
import { decrypt, encrypt } from '../crypto';
import { signRequest } from '../platformClient';
// The client stack's verifier: proves the two sides sign the same way.
import { NonceCache, verify } from '../../../../../backend/api-server/src/services/platform/signature';

test('authenticator codes match RFC 6238 and allow one step of clock drift', () => {
  // RFC 6238 test secret "12345678901234567890", T = 59 s → 94287082 (last 6 digits 287082).
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 59_000), '287082');
  assert.equal(base32Decode(secret).toString(), '12345678901234567890');
  const now = 1_800_000_000_000;
  assert.ok(checkTotp(secret, totp(secret, now - 30_000), now));
  assert.ok(!checkTotp(secret, totp(secret, now - 90_000), now));
  assert.ok(!checkTotp(secret, 'abcdef', now));
});

test('secrets round-trip and a wrong key cannot read them', () => {
  const k = randomBytes(32);
  const box = encrypt('platform-key-123', k);
  assert.equal(decrypt(box, k), 'platform-key-123');
  assert.throws(() => decrypt(box, randomBytes(32)));
});

test('a Control Center request passes the client stack’s signature check', () => {
  const key = randomBytes(32).toString('hex');
  const body = JSON.stringify({ by: 'Ilan', disabledFeatures: [] });
  const h = signRequest(key, 'PUT', '/platform/config', body);
  const r = verify({ key, method: 'PUT', path: '/platform/config', body, timestamp: h['x-platform-timestamp'], nonce: h['x-platform-nonce'], signature: h['x-platform-signature'], nonces: new NonceCache() });
  assert.deepEqual(r, { ok: true });
});
