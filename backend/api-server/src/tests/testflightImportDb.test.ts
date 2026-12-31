/** Needs a database (DATABASE_URL). TestFlight notes and crashes join the Feedback list once. */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { prisma } from '../db';
import { deletePictures } from '../services/feedbackPictures';
import { crashSummary, importTestflight } from '../services/testflightImport';

const tag = `tf${Date.now()}`;
let dir = '', userId = '';
const mine = () => prisma.feedback.findMany({ where: { external_id: { startsWith: `testflight:${tag}` } }, orderBy: { number: 'asc' } });

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-'));
  await Promise.all(['screenshots', 'crash-logs'].map((d) => fs.mkdir(path.join(dir, d))));
  await fs.writeFile(path.join(dir, 'screenshots/a.png'), await sharp({ create: { width: 20, height: 40, channels: 3, background: '#fff' } }).png().toBuffer());
  await fs.writeFile(path.join(dir, 'screenshots/bad.png'), 'not a picture');
  await fs.writeFile(path.join(dir, 'crash-logs/c.txt'), 'Process: x\nException Type:  EXC_CRASH (SIGABRT)\nOther: y\n');
  userId = (await prisma.user.create({ data: { username: tag, email: `${tag}@example.test`, password_hash: 'x', name: 'Office Person', role: 'Operator' } as any })).id;
  const item = (o: object) => ({ kind: 'screenshot', tester: 'Tester', email: null, build: '110', comment: '', device: 'iPhone15_2', os: '19.1', files: [], ...o });
  await fs.writeFile(path.join(dir, 'feedback.json'), JSON.stringify({ bundleId: 'tech.mercon.operator', items: [
    item({ id: `${tag}-2`, kind: 'crash', createdDate: '2026-12-30T10:00:00Z', files: ['crash-logs/c.txt'] }),
    item({ id: `${tag}-1`, createdDate: '2026-12-29T10:00:00Z', comment: 'Button is hidden', email: `${tag.toUpperCase()}@example.test`, files: ['screenshots/a.png'] }),
    item({ id: `${tag}-3`, createdDate: '2026-12-31T10:00:00Z', files: ['screenshots/bad.png'] }),
  ] }));
});
after(async () => {
  const rows = await mine();
  await deletePictures(rows.flatMap((r) => r.screenshots));
  await prisma.notification.deleteMany({ where: { entity_id: { in: rows.map((r) => r.id) } } });
  await prisma.feedback.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await prisma.user.delete({ where: { id: userId } });
  await fs.rm(dir, { recursive: true });
  await prisma.$disconnect();
});

it('adds each note once, oldest first, and one bad picture stops nothing', async () => {
  assert.deepEqual(await importTestflight(dir), { added: 2, known: 0, failed: 1 });
  assert.deepEqual(await importTestflight(dir), { added: 0, known: 2, failed: 1 });
  const [note, crash] = await mine();
  assert.equal(note.message, 'Button is hidden');
  assert.equal(note.page_title, 'Operator app, TestFlight');
  assert.equal(note.browser, 'iPhone15_2 · iOS 19.1 · build 110');
  assert.equal(note.createdAt.toISOString(), '2026-12-29T10:00:00.000Z');
  assert.equal(note.screenshots.length, 1);
  assert.deepEqual([note.created_by_id, note.created_by], [userId, 'Office Person'], 'matched by email');
  assert.deepEqual([crash.message, crash.created_by_id, (crash.errors as any)[0].message], ['The app crashed.', null, 'Exception Type: EXC_CRASH (SIGABRT)']);
});

it('says something for a log it cannot read', () => assert.equal(crashSummary(''), 'The app crashed'));
