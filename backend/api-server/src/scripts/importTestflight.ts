/** node dist/scripts/importTestflight.js <folder>: see services/testflightImport.ts */
import { prisma } from '../db';
import { importTestflight } from '../services/testflightImport';

importTestflight(process.argv[2])
  .then((r) => { console.log(`TestFlight feedback: ${r.added} added, ${r.known} already there, ${r.failed} failed`); if (r.failed) process.exitCode = 1; })
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
