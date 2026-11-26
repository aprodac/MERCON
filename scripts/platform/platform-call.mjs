#!/usr/bin/env node
/**
 * Calls a client's Linaul platform API with a signed request — for Aprodac staff until the Control
 * Center exists (docs/linaul-platform/LINAUL_PLATFORM_PLAN.html). Same signing as
 * backend/api-server/src/services/platform/signature.ts.
 *
 *   PLATFORM_API_KEY=<key> node scripts/platform/platform-call.mjs <api base> <METHOD> <path> ['<json body>']
 *
 * Examples:
 *   node scripts/platform/platform-call.mjs https://mercon.tech/api GET /platform/status
 *   node scripts/platform/platform-call.mjs https://mercon.tech/api POST /platform/support-sessions \
 *     '{"staff_name":"Ilan","reason":"Invoice layout question","minutes":60}'
 *
 * The key: sudo bash scripts/provision/client-secrets.sh show-platform <client> (on that client's server).
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

const [base, methodArg, path, body = ''] = process.argv.slice(2);
const key = process.env.PLATFORM_API_KEY?.trim();
if (!base || !methodArg || !path?.startsWith('/platform/') || !key) {
  console.error('usage: PLATFORM_API_KEY=<key> node scripts/platform/platform-call.mjs <api base> <METHOD> </platform/...> [json]');
  process.exit(2);
}
const method = methodArg.toUpperCase();
if (body) JSON.parse(body); // fail early on a typo
const timestamp = String(Date.now());
const nonce = randomBytes(16).toString('hex');
const canonical = [method, path, timestamp, nonce, createHash('sha256').update(body, 'utf8').digest('hex')].join('\n');
const signature = createHmac('sha256', key).update(canonical).digest('hex');

const res = await fetch(base.replace(/\/+$/, '') + path, {
  method,
  headers: {
    'content-type': 'application/json',
    'x-platform-timestamp': timestamp,
    'x-platform-nonce': nonce,
    'x-platform-signature': signature,
  },
  ...(body ? { body } : {}),
});
const text = await res.text();
try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
process.exit(res.ok ? 0 : 1);
