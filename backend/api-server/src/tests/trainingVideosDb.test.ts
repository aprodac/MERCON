/** The videos in training-videos/ reach the Learning page once, with their languages. Run: npm run test:training-videos-db (needs DATABASE_URL and ffmpeg) */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'training-'));
process.env.UPLOADS_DIR = dir;

import test from 'node:test';
import assert from 'node:assert/strict';

test('adds each video once, translations under their original', async (t) => {
  const { prisma } = await import('../db');
  const { addTrainingVideos } = await import('../services/media/addTrainingVideos');
  const folder = path.resolve(__dirname, '../../training-videos');
  const list = JSON.parse(fs.readFileSync(path.join(folder, 'videos.json'), 'utf8')) as { id: string; translation_of?: string; steps: { at: number }[] }[];
  const ids = { id: { in: list.map((v) => v.id) } };
  t.after(async () => {
    await prisma.learningVideo.deleteMany({ where: ids });
    await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  assert.ok((await addTrainingVideos(folder)).every((l) => l.startsWith('Added')));
  const rows = await prisma.learningVideo.findMany({ where: ids });
  assert.equal(rows.length, list.length);
  for (const v of list) {
    const row = rows.find((r) => r.id === v.id)!;
    assert.equal(row.translation_of, v.translation_of ?? null);
    assert.ok(fs.existsSync(path.join(dir, path.basename(row.video_url))) && fs.existsSync(path.join(dir, path.basename(row.thumbnail_url!))));
    assert.ok(v.steps.every((s) => s.at < row.duration_seconds), 'every step is inside the video');
  }
  const files = fs.readdirSync(dir).length;
  assert.ok((await addTrainingVideos(folder)).every((l) => l.startsWith('Already there')));
  assert.equal(fs.readdirSync(dir).length, files);
});
