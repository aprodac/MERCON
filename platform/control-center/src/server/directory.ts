/**
 * Public company directory for the Linaul apps: a driver or operator types their company code
 * (e.g. MMT) and the app learns which server to use. No sign-in: it answers only what the app
 * needs to show the company and reach it (name, brand, API address), never notes, keys or counts.
 * Archived and suspended companies are not found. Rate limited per address to stop guessing codes.
 */
import { Router } from 'express';
import { prisma } from './db';

export const directory = Router();

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, { n: number; until: number }>();

directory.get('/directory/:code', async (req, res) => {
  const now = Date.now();
  const ip = req.ip || 'unknown';
  const h = hits.get(ip);
  if (h && h.until > now && h.n >= MAX_PER_WINDOW) {
    res.setHeader('Retry-After', String(Math.ceil((h.until - now) / 1000)));
    return res.status(429).json({ success: false, error: { code: 'TOO_MANY', message: 'Too many tries. Wait a minute and try again.' } });
  }
  hits.set(ip, h && h.until > now ? { n: h.n + 1, until: h.until } : { n: 1, until: now + WINDOW_MS });
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k);

  const code = String(req.params.code || '').trim().toUpperCase();
  const notFound = () => res.status(404).json({ success: false, error: { code: 'UNKNOWN_CODE', message: 'No company has this code. Check it with your company.' } });
  if (!/^[A-Z0-9]{3,12}$/.test(code)) return notFound();
  const c = await prisma.client.findUnique({ where: { app_code: code }, include: { snapshots: { where: { ok: true }, orderBy: { createdAt: 'desc' }, take: 1 } } });
  if (!c || c.archived_at || c.status === 'Suspended') return notFound();
  const b = ((c.snapshots[0]?.status ?? null) as { branding?: { app_name?: string | null; logo_url?: string | null; primary_color?: string | null } } | null)?.branding ?? null;
  // Relative logo paths (/uploads/…) are served by the company's own API host.
  const origin = c.api_base.replace(/\/api\/?$/, '');
  const logo = b?.logo_url ? (/^(https?:|data:)/.test(b.logo_url) ? b.logo_url : `${origin}${b.logo_url.startsWith('/') ? '' : '/'}${b.logo_url}`) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, data: { code, name: b?.app_name || c.name, api_base: c.api_base, logo_url: logo, primary_color: b?.primary_color ?? null } });
});
