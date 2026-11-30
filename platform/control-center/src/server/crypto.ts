/**
 * AES-256-GCM for secrets kept in the Control Center database (client platform keys, staff
 * authenticator secrets). Stored as "v1:<iv>:<tag>:<ciphertext>" in base64.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { env } from './env';

function key(): Buffer {
  const k = Buffer.from(env.encryptionKey, 'base64');
  if (k.length !== 32) throw new Error('CC_ENCRYPTION_KEY must be 32 bytes, base64 (openssl rand -base64 32)');
  return k;
}

export function encrypt(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decrypt(stored: string, k: Buffer = key()): string {
  const [v, iv, tag, data] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Unknown secret format');
  const d = createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}
