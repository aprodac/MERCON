/**
 * Linaul Control Center — server. Serves the API under /api and the built web app (dist/web).
 * Run: npm run dev:server (needs CC_DATABASE_URL, CC_JWT_SECRET, CC_ENCRYPTION_KEY).
 */
import express from 'express';
import path from 'path';
import fs from 'fs';
import { env } from './env';
import { router } from './routes';
import { directory } from './directory';

// Fail at start, not at the first request, when a secret is missing.
void env.databaseUrl; void env.jwtSecret; void env.encryptionKey;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'");
  next();
});
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
// Public (no sign-in): the Linaul apps look up a company code here. Mounted before the staff API.
app.use('/api', (req, res, next) => { if (req.path.startsWith('/directory/')) res.setHeader('Access-Control-Allow-Origin', '*'); next(); }, directory);
app.use('/api', router);
app.use('/api', (_req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }));

const web = path.resolve(__dirname, '../web');
if (fs.existsSync(path.join(web, 'index.html'))) {
  app.use(express.static(web, { index: false, maxAge: '1h' }));
  app.get('*', (_req, res) => res.sendFile(path.join(web, 'index.html')));
}

app.listen(env.port, () => console.log(`Linaul Control Center on :${env.port}`));
