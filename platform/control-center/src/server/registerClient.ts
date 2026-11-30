/**
 * Registers (or refreshes) one company in the Control Center from the server itself — what
 * Companies → New company does, without a staff sign-in. Used by the deploy job to keep the
 * Linaul demo (demo.linaul.com, same server) listed: it reads the demo's platform key on the
 * server, so the key is never typed or shown anywhere.
 *
 *   CLIENT_KEY=linaul CLIENT_NAME="Linaul Demo" CLIENT_API_BASE=https://demo.linaul.com/api \
 *   CLIENT_WEB_BASE=https://demo.linaul.com CLIENT_STATUS=Demo CLIENT_APP_CODE=DEMO CLIENT_RING=pilot \
 *   CLIENT_PLATFORM_KEY=… node dist/server/registerClient.js
 *
 * Like POST /clients: the key must work (GET /platform/status) before anything is saved, and the
 * key is stored encrypted. Already there: its addresses and key are brought up to date (a rotated
 * key keeps working); name, status, code and ring set in the Control Center are left as they are.
 * Nothing is applied to the company (no modules, no branding). Recorded in Activity.
 */
import { prisma } from './db';
import { decrypt, encrypt } from './crypto';
import { platformCall } from './platformClient';
import { record } from './activity';

const need = (name: string) => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is required`);
  return v;
};
const strip = (u: string) => u.replace(/\/+$/, '');

async function main() {
  const key = need('CLIENT_KEY').toLowerCase();
  const apiBase = strip(need('CLIENT_API_BASE'));
  const webBase = strip(need('CLIENT_WEB_BASE'));
  const platformKey = need('CLIENT_PLATFORM_KEY');
  const name = process.env.CLIENT_NAME?.trim() || key;
  const status = (process.env.CLIENT_STATUS?.trim() || 'Live') as 'Live' | 'Trial' | 'Demo' | 'Suspended';
  const ring = process.env.CLIENT_RING?.trim() === 'pilot' ? 'pilot' : 'general';
  const appCode = process.env.CLIENT_APP_CODE?.trim().toUpperCase() || null;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(key)) throw new Error('CLIENT_KEY: lowercase letters, digits and dashes');
  if (appCode && !/^[A-Z0-9]{3,12}$/.test(appCode)) throw new Error('CLIENT_APP_CODE: 3–12 letters or digits');

  // Only a company the Control Center can actually reach with this key.
  const s = await platformCall<{ company?: { name?: string } }>(apiBase, platformKey, 'GET', '/platform/status');

  const existing = await prisma.client.findUnique({ where: { key } });
  let id: string;
  if (existing) {
    let same = false;
    try { same = decrypt(existing.platform_key_enc) === platformKey; } catch { /* unreadable: replace it */ }
    if (same && existing.api_base === apiBase && existing.web_base === webBase) {
      console.log(`✓ ${key} already registered (${existing.name}), nothing to change`);
      id = existing.id;
    } else {
      await prisma.client.update({ where: { id: existing.id }, data: { api_base: apiBase, web_base: webBase, ...(same ? {} : { platform_key_enc: encrypt(platformKey) }) } });
      await record(null, 'updated client connection (deploy)', existing.id, { api_base: apiBase, key_changed: !same });
      console.log(`✓ ${key} connection updated${same ? '' : ' (new platform key)'}`);
      id = existing.id;
    }
  } else {
    const codeFree = !appCode || !(await prisma.client.findUnique({ where: { app_code: appCode } }));
    if (!codeFree) console.log(`  · company code ${appCode} is taken: registered without a code`);
    const c = await prisma.client.create({
      data: { key, name, status, api_base: apiBase, web_base: webBase, ring, app_code: codeFree ? appCode : null, platform_key_enc: encrypt(platformKey) },
    });
    await record(null, 'added client (deploy)', c.id, { name, api_base: apiBase });
    console.log(`✓ ${key} registered as "${name}"${codeFree && appCode ? `, company code ${appCode}` : ''} — its system says: ${s.company?.name ?? 'no company name'}`);
    id = c.id;
  }
  // A first health snapshot, as the app does after adding (Companies list shows it).
  const started = Date.now();
  await prisma.clientSnapshot.create({ data: { clientId: id, ok: true, status: s as object, ms: Date.now() - started } });
}

main()
  .catch((e) => { console.error(`✗ ${(e as Error).message}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
