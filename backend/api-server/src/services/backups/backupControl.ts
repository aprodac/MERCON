/**
 * Settings → Backups: the API's side of the conversation with the `backup`
 * container (scripts/backup/worker.sh), which holds the dumps and does the
 * work. They share only a small volume of files, so requests and status
 * survive the database being swapped underneath both of them.
 *
 *   BACKUP_CONTROL_DIR  that volume. Unset or empty (local dev, older stacks):
 *                       the page says backups aren't set up here.
 */
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export type BackupKind = 'auto' | 'manual' | 'safety' | 'release' | 'nightly';
export type JobPhase = 'starting' | 'saving' | 'loading' | 'migrating' | 'switching' | 'restarting' | 'done' | 'failed';

export interface WorkerJob {
  id: string;
  type: 'auto' | 'backup' | 'restore' | 'undo';
  file: string;
  by: string;
  phase: JobPhase;
  started: number;
  finished: number;
  error: string;
}

export interface WorkerState {
  updated: number;
  db: string;
  every_hours: number;
  undo_days: number;
  free_mb: number;
  backups: { file: string; kind: BackupKind; created: number; bytes: number; checked: boolean; by: string; note: string }[];
  undo: { switched: number; until: number } | null;
  job: WorkerJob | null;
}

export class BackupError extends Error {
  constructor(message: string, public status = 400, public code = 'BACKUP_FAILED') {
    super(message);
    this.name = 'BackupError';
  }
}

export const controlDir = () => (process.env.BACKUP_CONTROL_DIR || '').trim();
const BACKUP_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,110}\.dump$/;
/** The service writes its state every few seconds; a job that long without news has died with it. */
const OFFLINE_AFTER_S = 120;
const JOB_STUCK_AFTER_S = 2 * 3600;

export async function readState(): Promise<WorkerState | null> {
  if (!controlDir()) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(controlDir(), 'state.json'), 'utf8'));
  } catch {
    return null;
  }
}

export const jobActive = (job: WorkerJob | null | undefined): job is WorkerJob =>
  Boolean(job && job.phase !== 'done' && job.phase !== 'failed');

export function isOnline(state: WorkerState, nowS = Date.now() / 1000): boolean {
  if (nowS - state.updated < OFFLINE_AFTER_S) return true;
  return jobActive(state.job) && nowS - state.job.started < JOB_STUCK_AFTER_S;
}

/** Newest automatic backup older than two turns: the page and the log say so. */
export function isLate(state: WorkerState, nowS = Date.now() / 1000): boolean {
  const newest = state.backups.find((b) => b.kind === 'auto');
  return !newest || nowS - newest.created > (state.every_hours * 2 + 1) * 3600;
}

export async function queuedRequests(): Promise<number> {
  try {
    return (await fs.readdir(path.join(controlDir(), 'requests'))).filter((f) => f.endsWith('.req')).length;
  } catch {
    return 0;
  }
}

export const encodeNote = (note: string) => Buffer.from(note.trim().slice(0, 80), 'utf8').toString('base64');
export const decodeNote = (note: string) => Buffer.from(note, 'base64').toString('utf8');

/** Hands the service one job. One at a time: a second click must not queue a second restore. */
export async function sendRequest(action: 'backup' | 'restore' | 'undo', opts: { file?: string; by?: string; note?: string } = {}): Promise<string> {
  const state = await readState();
  if (!state || !isOnline(state)) throw new BackupError('The backup service is not running on this server.', 503, 'BACKUP_OFFLINE');
  if (jobActive(state.job) || (await queuedRequests()) > 0) {
    throw new BackupError('A backup or restore is already running. Wait for it to finish.', 409, 'BACKUP_BUSY');
  }
  if (action === 'undo' && !state.undo) throw new BackupError('There is nothing to undo.', 409, 'NOTHING_TO_UNDO');
  if (action === 'restore' && !findBackup(state, opts.file)) throw new BackupError('That backup is no longer on the server.', 404, 'BACKUP_NOT_FOUND');

  const id = randomUUID();
  const body = `action=${action}\nfile=${opts.file ?? ''}\nby=${opts.by ?? ''}\nnote=${opts.note ? encodeNote(opts.note) : ''}\n`;
  const target = path.join(controlDir(), 'requests', `${id}.req`);
  await fs.writeFile(`${target}.tmp`, body);
  await fs.rename(`${target}.tmp`, target);
  return id;
}

export const findBackup = (state: WorkerState, file: unknown) =>
  typeof file === 'string' && BACKUP_FILE.test(file) ? state.backups.find((b) => b.file === file) : undefined;

export async function sendReply(jobId: string, reply: 'migrated' | 'migrate-failed' | 'restarted'): Promise<void> {
  await fs.writeFile(path.join(controlDir(), 'replies', `${jobId}.${reply}`), '');
}

/** The side copy waiting for this release's migrations. Only ever <db>_restoring or <db>_before, never the live one. */
export async function migrateTarget(db: string): Promise<string | null> {
  const name = (await fs.readFile(path.join(controlDir(), 'migrate-target'), 'utf8').catch(() => '')).trim();
  return name === `${db}_restoring` || name === `${db}_before` ? name : null;
}

export function urlForDatabase(databaseUrl: string, name: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}
