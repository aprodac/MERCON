import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { BackupError, decodeNote, isLate, isOnline, migrateTarget, sendRequest, urlForDatabase, WorkerJob, WorkerState } from './backupControl';

const now = Math.floor(Date.now() / 1000);
const FILE = 'backup-auto-20261231T060000Z.dump';
let dir: string;
const state = (over: Partial<WorkerState> = {}): WorkerState => ({
  updated: now, db: 'app_db', every_hours: 6, undo_days: 3, free_mb: 9000, undo: null, job: null,
  backups: [{ file: FILE, kind: 'auto', created: now - 3600, bytes: 10, checked: true, by: '', note: '' }], ...over,
});
const job = (over: Partial<WorkerJob> = {}): WorkerJob => ({ id: 'x', type: 'restore', file: FILE, by: '', phase: 'loading', started: now, finished: 0, error: '', ...over });
const write = (s: WorkerState) => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
const code = (c: string) => (e: unknown) => e instanceof BackupError && e.code === c;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backups-'));
  fs.mkdirSync(path.join(dir, 'requests'));
  process.env.BACKUP_CONTROL_DIR = dir;
});

test('a request is written once, with the note safe for the shell side', async () => {
  write(state());
  const id = await sendRequest('backup', { by: '0b0e0f4e-0000-4000-8000-000000000000', note: 'قبل الأسعار "x"\naction=restore' });
  const body = fs.readFileSync(path.join(dir, 'requests', `${id}.req`), 'utf8');
  assert.equal(body.split('\n').length, 5);
  assert.match(body, /^action=backup\nfile=\nby=[0-9a-f-]{36}\nnote=[A-Za-z0-9+/=]+\n$/);
  assert.equal(decodeNote(body.match(/note=(.*)/)![1]), 'قبل الأسعار "x"\naction=restore');
  await assert.rejects(sendRequest('restore', { file: FILE }), code('BACKUP_BUSY'));
});

test('refuses while a job runs, with the service offline, or for files not in the list', async () => {
  write(state({ job: job() }));
  await assert.rejects(sendRequest('backup'), code('BACKUP_BUSY'));
  write(state({ updated: now - 600 }));
  await assert.rejects(sendRequest('backup'), code('BACKUP_OFFLINE'));
  write(state());
  await assert.rejects(sendRequest('restore', { file: '../../etc/x.dump' }), code('BACKUP_NOT_FOUND'));
  await assert.rejects(sendRequest('restore', { file: 'other.dump' }), code('BACKUP_NOT_FOUND'));
  await assert.rejects(sendRequest('undo'), code('NOTHING_TO_UNDO'));
});

test('online and late', () => {
  assert.equal(isOnline(state({ updated: now - 600, job: job({ started: now - 600 }) }), now), true);
  assert.equal(isOnline(state({ updated: now - 9000, job: job({ started: now - 9000 }) }), now), false);
  assert.equal(isLate(state(), now), false);
  assert.equal(isLate(state(), now + 13 * 3600), true);
  assert.equal(isLate(state({ backups: [] }), now), true);
});

test('migrations only ever go to a side copy, never the live database', async () => {
  const target = (v: string) => { fs.writeFileSync(path.join(dir, 'migrate-target'), v); return migrateTarget('app_db'); };
  assert.equal(await target('app_db_restoring'), 'app_db_restoring');
  assert.equal(await target('app_db_before'), 'app_db_before');
  assert.equal(await target('app_db'), null);
  assert.equal(urlForDatabase('postgresql://u:p%40s@h:5432/app_db?schema=public', 'app_db_before'), 'postgresql://u:p%40s@h:5432/app_db_before?schema=public');
});
