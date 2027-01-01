/**
 * Third-party trips: the partner driver's one-trip link (public) and the office's
 * "Add their update" (services/partnerLink.ts explains both).
 */
import { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { getUploadDir } from '../middlewares/upload';
import { compressUploadedImage } from '../services/imageCompressor';
import { logAuditEvent } from '../services/auditService';
import { notifyStaffOfPartnerStep } from '../services/staffAlerts/notify';
import { trackingBaseUrl } from './operatorInboxController';
import {
  PartnerError,
  currentPartnerLink,
  ensurePartnerLink,
  partnerTripsToWatch,
  partnerTripView,
  recordPartnerLocation,
  recordPartnerStep,
  resolvePartnerToken,
  revokePartnerLinks,
} from '../services/partnerLink';
import { officeName } from '../utils/companyIdentity';

const PHOTO_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime|webm|3gpp))$/;
const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif|mp4|mov|webm|3gp)$/i;

/** One photo or short video per step — smaller cap than office uploads, since anyone holding a link can send. */
export const partnerPhotoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getUploadDir()),
    filename: (_req, file, cb) => cb(null, `partner-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 40 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (_req, file, cb) => cb(null, PHOTO_TYPES.test(file.mimetype) || (file.mimetype === 'application/octet-stream' && PHOTO_EXT.test(file.originalname))),
});

const discard = (req: Request) => {
  if (req.file) fs.promises.unlink(req.file.path).catch(() => undefined);
};

const fail = (res: Response, req: Request, e: unknown, what: string) => {
  discard(req);
  if (e instanceof PartnerError) return res.status(e.status).json({ success: false, error: { code: e.code, message: e.message } });
  logger.error({ err: e }, `partner link: ${what} failed`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}` } });
};

async function savedFile(req: Request): Promise<{ url: string; mime: string } | null> {
  if (!req.file) return null;
  const isVideo = req.file.mimetype.startsWith('video/') || /\.(mp4|mov|webm|3gp)$/i.test(req.file.originalname);
  if (!isVideo) await compressUploadedImage(req.file.path);
  return { url: `/uploads/${req.file.filename}`, mime: isVideo ? (req.file.mimetype.startsWith('video/') ? req.file.mimetype : 'video/mp4') : req.file.mimetype || 'image/jpeg' };
}

const stepBody = z.object({
  stop_id: z.string().uuid(),
  step: z.enum(['arrived', 'left']),
  note: z.string().max(500).optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
});

const userIdOf = (req: Request): string | null => (req as any).user?.id ?? null;

/** The page address the partner opens (the customer-links host when set up). */
const withUrl = <T extends { token: string } | null>(req: Request, link: T) =>
  (link ? { ...link, url: `${trackingBaseUrl(req)}/p/${link.token}` } : null);

// ── Office (Admin / Operator) ───────────────────────────────────────────────

/** GET /trips/:id/partner-link — the live link, or null. */
export const getPartnerLink = async (req: Request, res: Response) => {
  try {
    res.json({ success: true, data: withUrl(req, await currentPartnerLink(prisma, req.params.id as string)) });
  } catch (e) {
    fail(res, req, e, 'load the partner link');
  }
};

/** GET /trips/partner-watch — running third-party trips and when the partner was last heard from (to-do). */
export const getPartnerWatch = async (req: Request, res: Response) => {
  try {
    res.json({ success: true, data: await partnerTripsToWatch(prisma) });
  } catch (e) {
    fail(res, req, e, 'load third-party trips');
  }
};

/** POST /trips/:id/partner-link { renew? } — the link to send (made on first ask). */
export const createPartnerLink = async (req: Request, res: Response) => {
  try {
    const renew = req.body?.renew === true || req.body?.renew === 'true';
    const link = await ensurePartnerLink(prisma, req.params.id as string, { userId: userIdOf(req), renew });
    if (link.created) {
      await logAuditEvent({ req, action: renew ? 'PARTNER_LINK_RENEWED' : 'PARTNER_LINK_CREATED', entityType: 'Trip', entityId: req.params.id as string });
    }
    res.json({ success: true, data: withUrl(req, link) });
  } catch (e) {
    fail(res, req, e, 'make the partner link');
  }
};

/** DELETE /trips/:id/partner-link — turn it off. */
export const revokePartnerLink = async (req: Request, res: Response) => {
  try {
    const n = await revokePartnerLinks(prisma, req.params.id as string, userIdOf(req));
    if (n) await logAuditEvent({ req, action: 'PARTNER_LINK_REVOKED', entityType: 'Trip', entityId: req.params.id as string });
    res.json({ success: true, data: { revoked: n } });
  } catch (e) {
    fail(res, req, e, 'turn off the partner link');
  }
};

/**
 * POST /trips/:id/partner-step (multipart: file?, stop_id, step, at, note) — the
 * office records what the partner sent on WhatsApp, at the time it happened.
 */
export const addPartnerStep = async (req: Request, res: Response) => {
  try {
    const body = stepBody.extend({ at: z.string().datetime({ offset: true }).optional() }).safeParse(req.body ?? {});
    if (!body.success) {
      discard(req);
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: body.error.issues[0]?.message ?? 'Invalid request' } });
    }
    const tripId = req.params.id as string;
    const result = await recordPartnerStep(prisma, tripId, {
      stopId: body.data.stop_id,
      step: body.data.step,
      source: 'office',
      at: body.data.at ? new Date(body.data.at) : new Date(),
      file: await savedFile(req),
      note: body.data.note ?? null,
      userId: userIdOf(req),
    });
    await logAuditEvent({ req, action: 'PARTNER_STEP_ADDED', entityType: 'Trip', entityId: tripId, metadata: { stop_id: result.stop_id, step: result.step, at: body.data.at ?? null, photo: !!result.document_id } });
    res.status(201).json({ success: true, data: result });
  } catch (e) {
    fail(res, req, e, 'save the update');
  }
};

// ── Public (the partner's page) ─────────────────────────────────────────────

const GONE: Record<string, { status: number; message: string }> = {
  not_found: { status: 404, message: 'This link is not valid.' },
  expired: { status: 410, message: `This link has expired. Ask ${officeName()} for a new one.` },
  closed: { status: 410, message: 'This trip is finished. Thank you!' },
};

const gone = (res: Response, state: string) => {
  const g = GONE[state] ?? GONE.not_found;
  return res.status(g.status).json({ success: false, error: { code: state.toUpperCase(), message: g.message } });
};

/** GET /public/partner/:token[?open=1] — the trip's stops and progress. */
export const getPartnerTrip = async (req: Request, res: Response) => {
  try {
    const found = await resolvePartnerToken(prisma, req.params.token as string, { countOpen: req.query.open === '1' });
    if (found.state !== 'ok') return gone(res, found.state);
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: await partnerTripView(prisma, found.trip) });
  } catch (e) {
    fail(res, req, e, 'load the trip');
  }
};

/** POST /public/partner/:token/step (multipart: file?, stop_id, step, note?, lat?, lng?) — Arrived / Left now. */
export const postPartnerStep = async (req: Request, res: Response) => {
  try {
    const found = await resolvePartnerToken(prisma, req.params.token as string);
    if (found.state !== 'ok') {
      discard(req);
      return gone(res, found.state);
    }
    const body = stepBody.safeParse(req.body ?? {});
    if (!body.success) {
      discard(req);
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Choose a stop and a step' } });
    }
    const gps = body.data.lat != null && body.data.lng != null ? { lat: body.data.lat, lng: body.data.lng } : null;
    const result = await recordPartnerStep(prisma, found.trip.id, {
      stopId: body.data.stop_id,
      step: body.data.step,
      source: 'partner_link',
      file: await savedFile(req),
      note: body.data.note ?? null,
      gps,
    });
    if (gps) await recordPartnerLocation(prisma, found.trip.id, gps).catch(() => false);
    void notifyStaffOfPartnerStep(found.trip.id, { stopId: result.stop_id, step: result.step, photo: !!result.document_id, allDone: result.all_done });
    const fresh = await resolvePartnerToken(prisma, req.params.token as string);
    res.status(201).json({ success: true, data: { result, trip: fresh.state === 'ok' ? await partnerTripView(prisma, fresh.trip) : null } });
  } catch (e) {
    fail(res, req, e, 'save the update');
  }
};

const locationBody = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  accuracy_m: z.coerce.number().min(0).max(100_000).optional(),
  speed_kph: z.coerce.number().min(0).max(400).optional(),
  heading: z.coerce.number().min(0).max(360).optional(),
});

/** POST /public/partner/:token/location — the phone's position while the page is open. */
export const postPartnerLocation = async (req: Request, res: Response) => {
  try {
    const found = await resolvePartnerToken(prisma, req.params.token as string);
    if (found.state !== 'ok') return gone(res, found.state);
    if (found.trip.status !== 'Loading' && found.trip.status !== 'InTransit' && found.trip.status !== 'Delayed') {
      return res.json({ success: true, data: { saved: false } });
    }
    const body = locationBody.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid position' } });
    res.json({ success: true, data: { saved: await recordPartnerLocation(prisma, found.trip.id, body.data) } });
  } catch (e) {
    fail(res, req, e, 'save the position');
  }
};
