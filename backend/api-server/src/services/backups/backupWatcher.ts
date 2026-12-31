/**
 * The two steps of a restore only the API can do (scripts/backup/worker.sh
 * waits for each):
 *   migrating   run this release's migrations on the side copy
 *   restarting  the restored data is live: note it in its audit log, then exit
 *               so Docker starts the API again with nothing cached from before
 * Also logs an error (Error console) when backups stop happening.
 */
import { execFile } from 'child_process';
import path from 'path';
import { logger } from '../../utils/logger';
import { logAuditEvent } from '../auditService';
import { controlDir, isLate, isOnline, migrateTarget, readState, sendReply, urlForDatabase, WorkerJob } from './backupControl';

const POLL_MS = 3_000;
const LATE_CHECK_MS = 60 * 60_000;
const LATE_REPEAT_MS = 24 * 60 * 60_000;

const API_ROOT = path.resolve(__dirname, '../../..');

/** `prisma migrate deploy` against the copy. Rejects when any migration fails. */
export function migrateCopy(databaseUrl: string, database: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(API_ROOT, 'prisma/schema.prisma')],
      { cwd: API_ROOT, env: { ...process.env, DATABASE_URL: urlForDatabase(databaseUrl, database) }, timeout: 9 * 60_000, maxBuffer: 10 * 1024 * 1024 },
      (err, _stdout, stderr) => (err ? reject(new Error(stderr.trim().slice(-2000) || err.message)) : resolve()),
    );
  });
}

const handled = new Set<string>();

export async function handleJob(job: WorkerJob, db: string, exit: () => void = () => process.exit(0)): Promise<void> {
  const step = `${job.id}:${job.phase}`;
  if (handled.has(step)) return;

  if (job.phase === 'migrating') {
    handled.add(step);
    const target = await migrateTarget(db);
    try {
      if (!target) throw new Error('No side copy to migrate');
      logger.info({ database: target }, '[backups] migrating the copy');
      await migrateCopy(process.env.DATABASE_URL || '', target);
      await sendReply(job.id, 'migrated');
    } catch (err) {
      logger.error({ err }, '[backups] the restored copy could not be migrated');
      await sendReply(job.id, 'migrate-failed');
    }
  } else if (job.phase === 'restarting') {
    handled.add(step);
    // Into the database that is live now; the entry made when it was asked for went with the old one.
    await logAuditEvent({
      userId: job.by || undefined,
      action: job.type === 'undo' ? 'BACKUP_RESTORE_UNDONE' : 'BACKUP_RESTORED',
      entityType: 'Settings',
      entityId: job.file || 'undo',
      metadata: { requested_by: job.by || null },
    });
    await sendReply(job.id, 'restarted');
    logger.warn({ job: job.type, file: job.file }, '[backups] database switched, restarting the API');
    setTimeout(exit, 500);
  }
}

let lateLoggedAt = 0;
let lateCheckedAt = Date.now();

async function checkFreshness() {
  if (Date.now() - lateCheckedAt < LATE_CHECK_MS) return;
  lateCheckedAt = Date.now();
  const state = await readState();
  if ((state && isOnline(state) && !isLate(state)) || Date.now() - lateLoggedAt < LATE_REPEAT_MS) return;
  lateLoggedAt = Date.now();
  logger.error('[backups] Automatic backups have stopped — open Settings → Backups');
}

export function startBackupWatcher(): void {
  if (!controlDir()) return;
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const state = await readState();
      if (state?.job && (state.job.type === 'restore' || state.job.type === 'undo')) await handleJob(state.job, state.db);
      await checkFreshness();
    } catch (err) {
      logger.error({ err }, '[backups] watcher failed');
    } finally {
      busy = false;
    }
  }, POLL_MS).unref();
}
