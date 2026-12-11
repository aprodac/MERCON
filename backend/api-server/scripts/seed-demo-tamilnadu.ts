/**
 * Loads the Tamil Nadu demo pack (src/services/demo/tamilNaduPack.ts) from the command line.
 * On a demo server use the Linaul Control Center instead (company → Demo data).
 *
 * **This is not the production seed.** Guards, as in seed-demo-local.ts:
 *   - refuses a non-local database unless DEMO_ALLOW_REMOTE=yes-i-understand;
 *   - DEMO_RESET=yes first clears the business data (local only);
 *   - every row is tagged created_by = DEMO_MARKER, so `demo:purge` removes exactly it.
 *
 *   npm run seed:demo:tn -w @mercon/api-server            # dates relative to today (IST)
 *   DEMO_TODAY=2026-12-11 npm run seed:demo:tn             # pin the dates
 */
import { prisma } from '../src/db';
import { clearBusinessData } from '../src/services/demo/demoData';
import { loadTamilNaduDemo } from '../src/services/demo/tamilNaduPack';

const DB = process.env.DATABASE_URL ?? '';
const isLocal = /@(localhost|127\.0\.0\.1|host\.docker\.internal)[:/]/.test(DB);
if (!DB) { console.error('Refusing to run: DATABASE_URL is unset.'); process.exit(1); }
if (!isLocal && process.env.DEMO_ALLOW_REMOTE !== 'yes-i-understand') {
  console.error('Refusing to run against a non-local database. Only for an empty demo database:\n  DEMO_ALLOW_REMOTE=yes-i-understand npm run seed:demo:tn');
  process.exit(1);
}
const RESET = process.env.DEMO_RESET === 'yes';
if (RESET && !isLocal) { console.error('DEMO_RESET=yes only works on a local database (use the Control Center on a demo server).'); process.exit(1); }

(async () => {
  console.log(`Tamil Nadu demo → ${DB.replace(/:[^:@/]*@/, ':***@')}`);
  if (RESET) console.log(`cleared: ${(await clearBusinessData()).trips} trips`);
  const r = await loadTamilNaduDemo({ today: process.env.DEMO_TODAY, log: (l) => console.log(`  ✓ ${l}`) });
  console.log(`✅ Tamil Nadu demo data ready: ${r.trips} trips, ${r.drivers} drivers, ${r.trucks} trucks, ${r.customers} customers (dates around ${r.today}).`);
})()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
