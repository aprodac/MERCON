/**
 * Training videos over HTTP: upload, who may do what, watched per person, private links, delete.
 * Run: npm run test:learning-db (needs DATABASE_URL and ffmpeg).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learning-'));
process.env.UPLOADS_DIR = path.join(dir, 'uploads');

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';

const clip = (name: string, codec: string) => {
  const file = path.join(dir, name);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=270x480:rate=10:duration=4', '-c:v', codec, '-pix_fmt', 'yuv420p', file]);
  return file;
};

test('training videos', async (t) => {
  // After UPLOADS_DIR is set.
  const { prisma } = await import('../db');
  const { env } = await import('../config/env');
  const { apiFileLinks, uploadsGuard } = await import('../middlewares/fileLinks');
  const learningRoutes = (await import('../routes/learningRoutes')).default;

  const app = express();
  app.use(express.json());
  app.use('/uploads', uploadsGuard, express.static(process.env.UPLOADS_DIR!));
  app.use('/learning', apiFileLinks, learningRoutes);
  app.use((err: Error, _q: any, res: any, _n: any) => res.status(400).json({ error: { message: err.message } }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const users: string[] = [];
  t.after(async () => {
    await prisma.learningVideo.deleteMany({ where: { title: { startsWith: 'Create a trip' } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const signIn = async (role: 'Admin' | 'Operator') => {
    const u = await prisma.user.create({ data: { username: `learn-${role}-${Date.now()}`, name: role, role } });
    users.push(u.id);
    return `Bearer ${jwt.sign({ id: u.id, role, username: u.username, name: role }, env.JWT_SECRET, { expiresIn: '1h' })}`;
  };
  const admin = await signIn('Admin');
  const operator = await signIn('Operator');
  const call = async (as: string, method: string, url: string, body?: any) => {
    const form = body instanceof FormData;
    const r = await fetch(base + url, {
      method, body: form ? body : body && JSON.stringify(body),
      headers: { Authorization: as, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  const form = (file: string, fields: Record<string, string> = {}) => {
    const f = new FormData();
    f.append('video', new Blob([fs.readFileSync(file)]), path.basename(file));
    for (const [k, v] of Object.entries({ title: 'Create a trip', ...fields })) f.append(k, v);
    return f;
  };
  const onDisk = () => fs.readdirSync(process.env.UPLOADS_DIR!);

  const good = clip('a.mp4', 'libx264');
  let id = '';

  await t.test('an operator cannot add one, and nothing is left on the disk', async () => {
    assert.equal((await call(operator, 'POST', '/learning', form(good))).status, 403);
    assert.deepEqual(onDisk(), []);
  });
  await t.test('a video browsers cannot play, or one without a title, is refused and removed', async () => {
    const odd = await call(admin, 'POST', '/learning', form(clip('b.mp4', 'mpeg4')));
    assert.equal(odd.status, 400);
    assert.match(odd.body.error.message, /H\.264/);
    assert.equal((await call(admin, 'POST', '/learning', form(good, { title: ' ' }))).status, 400);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(onDisk(), []);
  });
  await t.test('an admin adds one: length, picture, pages and steps are there', async () => {
    const r = await call(admin, 'POST', '/learning', form(good, { app: 'operator', pages: '["trips","live-map"]', steps: '[{"at":2,"title":"Pick the truck","part":"New Trip"}]' }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const v = r.body.data;
    id = v.id;
    assert.equal(v.duration_seconds, 4);
    assert.deepEqual([v.app, v.pages, v.steps, v.watched], ['operator', ['trips', 'live-map'], [{ at: 2, title: 'Pick the truck', part: 'New Trip' }], false]);
    assert.equal(onDisk().length, 2);
  });
  await t.test('the video plays from its signed link only, also from the middle', async () => {
    const v = (await call(operator, 'GET', '/learning')).body.data.find((x: any) => x.id === id);
    assert.match(v.video_url, /^\/uploads\/s\//);
    assert.match(v.thumbnail_url, /^\/uploads\/s\//);
    const part = await fetch(base + v.video_url, { headers: { Range: 'bytes=100-199' } });
    assert.equal(part.status, 206);
    assert.equal((await fetch(`${base}/uploads/${v.video_url.split('/').pop()}`)).status, 403);
  });
  await t.test('watched is per person, and can be taken back', async () => {
    const watched = async (as: string) => (await call(as, 'GET', '/learning')).body.data.find((x: any) => x.id === id).watched;
    for (let i = 0; i < 2; i++) assert.equal((await call(operator, 'PUT', `/learning/${id}/watch`, { watched: true })).status, 200);
    assert.deepEqual([await watched(operator), await watched(admin)], [true, false]);
    await call(operator, 'PUT', `/learning/${id}/watch`, { watched: false });
    assert.equal(await watched(operator), false);
  });
  await t.test('another language points at the original, and outlives it', async () => {
    const add = (fields: Record<string, string>) => call(admin, 'POST', '/learning', form(good, fields));
    const first = (await add({})).body.data;
    assert.deepEqual([first.language, first.translation_of], ['en', null]);
    const ml = await add({ language: 'ml', translation_of: first.id });
    assert.deepEqual([ml.status, ml.body.data.language, ml.body.data.translation_of], [201, 'ml', first.id]);
    const files = onDisk().length;
    assert.equal((await add({ language: 'fr' })).status, 400);
    assert.equal((await add({ language: 'hi', translation_of: '00000000-0000-4000-8000-000000000000' })).status, 404);
    assert.equal(onDisk().length, files);
    await call(admin, 'DELETE', `/learning/${first.id}`);
    const left = (await call(admin, 'GET', '/learning')).body.data.find((x: any) => x.id === ml.body.data.id);
    assert.equal(left.translation_of, null);
    await call(admin, 'DELETE', `/learning/${left.id}`);
  });
  await t.test('only an admin edits or deletes; deleting removes the files', async () => {
    assert.equal((await call(operator, 'PATCH', `/learning/${id}`, { pages: [] })).status, 403);
    assert.equal((await call(operator, 'DELETE', `/learning/${id}`)).status, 403);
    const r = await call(admin, 'PATCH', `/learning/${id}`, { pages: ['trips'] });
    assert.deepEqual([r.body.data.pages, r.body.data.title], [['trips'], 'Create a trip']);
    assert.equal((await call(admin, 'DELETE', `/learning/${id}`)).status, 200);
    assert.deepEqual(onDisk(), []);
    assert.equal((await call(admin, 'PUT', `/learning/${id}/watch`, { watched: true })).status, 404);
  });
});
