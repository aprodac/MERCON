import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { whatsappService } from '../services/whatsappService';
import { MAX_COLLAGE_PHOTOS, writeCollage } from '../services/shareCollage';
import {
  MARKED_READ_CHANNEL, SHARE_LINK_TTL_DAYS, buildShareMessage, loadDocumentExpiries, loadDriverUpdates, loadMediaPeople, loadTripDriverUpdates,
  newShareToken, updateHeadline,
} from '../services/operatorInbox';
import { MAX_CARDS, loadDriverCards, loadTripCards } from '../services/tripCards';
import { isUuid } from '../utils/uuid';

/** GET /operator-inbox/driver-updates — recent driver photo/video batches with who forwarded them. */
export const getDriverUpdates = async (_req: Request, res: Response) => {
  try {
    const updates = await loadDriverUpdates(prisma);
    res.json({ success: true, data: { updates, whatsapp_api_available: whatsappService.isConfigured() } });
  } catch (error) {
    logger.error({ err: error }, 'operator inbox driver updates failed');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/** GET /operator-inbox/document-expiries — expired and soon-expiring documents and licences. */
export const getDocumentExpiries = async (_req: Request, res: Response) => {
  try {
    res.json({ success: true, data: { items: await loadDocumentExpiries(prisma) } });
  } catch (error) {
    logger.error({ err: error }, 'operator inbox document expiries failed');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/**
 * Where the photo page lives. PUBLIC_BASE_URL wins when set; otherwise the
 * dashboard the operator is using (the request's Origin), so a link shared from
 * mercon.tech points at mercon.tech and one from dev points at dev — the
 * server's old default sent every environment's links to dev.
 */
/**
 * Where links handed to customers point (/t/, /c/, /s/). TRACKING_BASE_URL puts
 * them on their own address (e.g. https://track.mercon.tech) that serves only
 * those pages — no sign-in page behind them. Unset: the dashboard's address.
 */
export function trackingBaseUrl(req: Request): string {
  const configured = process.env.TRACKING_BASE_URL?.trim();
  return configured ? configured.replace(/\/+$/, '') : publicBaseUrl(req);
}

export function publicBaseUrl(req: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const origin = req.get('origin');
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  const proto = (req.get('x-forwarded-proto') || req.protocol).split(',')[0].trim();
  return `${proto}://${req.get('x-forwarded-host') || req.get('host')}`;
}

export const shareDriverUpdateBody = z.object({
  trip_id: z.string().uuid(),
  update_key: z.string().min(1).max(120),
  media_ids: z.array(z.string().uuid()).min(1).max(50),
  recipient: z.enum(['customer_contact', 'customer_group', 'internal', 'other']),
  recipient_phone: z.string().trim().max(32).optional().nullable(),
  channel: z.enum(['link', 'whatsapp_api']),
  /** The message as the operator edited it; without it the standard one is used. WhatsApp caps captions at 1024 characters. */
  caption: z.string().trim().max(1024).optional().nullable(),
  /** Send 2–4 photos as one combined picture (one image + the message under it). */
  combine: z.boolean().optional(),
});

export const markDriverUpdatesReadBody = z.object({
  updates: z.array(z.object({
    trip_id: z.string().uuid(),
    update_key: z.string().min(1).max(120),
  })).min(1).max(100),
});

export const driverUpdateCollageBody = z.object({
  trip_id: z.string().uuid(),
  update_key: z.string().min(1).max(120),
  media_ids: z.array(z.string().uuid()).min(2).max(MAX_COLLAGE_PHOTOS),
});

/**
 * POST /operator-inbox/driver-updates/collage
 *
 * The chosen photos as one picture, for the phone's share menu: WhatsApp then
 * gets one image with the message as its caption, instead of the text on the
 * first photo (Android) or as a separate message (iPhone).
 */
export const driverUpdateCollage = async (req: Request, res: Response) => {
  const body = req.body as z.infer<typeof driverUpdateCollageBody>;
  try {
    const update = (await loadTripDriverUpdates(prisma, body.trip_id)).find((u) => u.key === body.update_key);
    if (!update) return res.status(404).json({ success: false, error: { message: 'That update no longer exists' } });
    const chosen = body.media_ids.map((id) => update.items.find((i) => i.id === id)).filter((i): i is NonNullable<typeof i> => !!i);
    if (chosen.length !== body.media_ids.length || chosen.some((i) => i.kind === 'video')) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Only photos of this update can be combined' } });
    }
    const { url } = await writeCollage(chosen.map((i) => i.url));
    res.status(201).json({ success: true, data: { url } });
  } catch (error: any) {
    logger.error({ err: error }, 'driver update collage failed');
    res.status(502).json({ success: false, error: { message: error?.message || 'Could not combine the photos' } });
  }
};

/**
 * POST /operator-inbox/driver-updates/share
 *
 * Records a forward (so every operator sees it as sent) and returns the
 * message and a private photo-page link. With channel "whatsapp_api" the
 * photos are also sent as real images through the WhatsApp Business API —
 * only to a single number, which is all that API allows.
 */
export const shareDriverUpdate = async (req: Request, res: Response) => {
  const body = req.body as z.infer<typeof shareDriverUpdateBody>;
  try {
    const update = (await loadTripDriverUpdates(prisma, body.trip_id)).find((u) => u.key === body.update_key);
    if (!update) return res.status(404).json({ success: false, error: { message: 'That update no longer exists' } });
    const chosen = update.items.filter((i) => body.media_ids.includes(i.id));
    if (chosen.length !== body.media_ids.length) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Some of the chosen photos are not part of this update' } });
    }

    const phone = (body.recipient_phone ?? '').replace(/[^0-9]/g, '');
    if (body.channel === 'whatsapp_api') {
      if (!whatsappService.isConfigured()) {
        return res.status(422).json({ success: false, error: { code: 'WHATSAPP_CONFIG_MISSING', message: 'The WhatsApp Business API is not set up on this server.' } });
      }
      if (!phone) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Sending images directly needs a phone number. WhatsApp does not allow it for groups.' } });
      }
    }

    const token = newShareToken();
    const shareUrl = `${trackingBaseUrl(req)}/s/${token}`;
    const text = body.caption || buildShareMessage(update, chosen, shareUrl);

    if (body.channel === 'whatsapp_api') {
      const photosOnly = chosen.every((i) => i.kind !== 'video');
      if (body.combine && photosOnly && chosen.length >= 2 && chosen.length <= MAX_COLLAGE_PHOTOS) {
        // One combined picture with the message under it — the photos always arrive together.
        const collage = await writeCollage(chosen.map((i) => i.url));
        const mediaId = await whatsappService.uploadMedia(collage.filePath, 'image/jpeg');
        await whatsappService.sendMediaMessage(phone, mediaId, 'image', text);
      } else {
        // Photos first, the message on the LAST one, so it sits under all of them
        // (it was on the first, which read as one photo + text, then the rest apart).
        for (const [i, item] of chosen.entries()) {
          const mediaId = await whatsappService.uploadMedia(item.url, item.mime || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'));
          await whatsappService.sendMediaMessage(phone, mediaId, item.kind === 'video' ? 'video' : 'image', i === chosen.length - 1 ? text : '');
        }
      }
    }

    const userId = (req as { user?: { id?: unknown } }).user?.id;
    await prisma.tripUpdateShare.create({
      data: {
        tripId: body.trip_id,
        update_key: body.update_key,
        media_ids: body.media_ids,
        token,
        channel: body.channel,
        recipient: body.recipient,
        recipient_phone: phone || null,
        shared_by: typeof userId === 'string' ? userId : null,
        expiresAt: new Date(Date.now() + SHARE_LINK_TTL_DAYS * 86_400_000),
      },
    });

    res.status(201).json({
      success: true,
      data: {
        share_url: shareUrl,
        text,
        whatsapp_url: `https://wa.me/${phone}?text=${encodeURIComponent(text)}`,
        sent_via_api: body.channel === 'whatsapp_api',
        headline: updateHeadline(update),
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'share driver update failed');
    res.status(502).json({ success: false, error: { message: error?.message || 'Could not share this update' } });
  }
};

/**
 * POST /operator-inbox/driver-updates/mark-read
 *
 * "Mark as read": the sets leave "To send" for every operator without being
 * sent to anyone. Logged in the share log (channel `marked_read`) with the
 * items they held, so photos the driver adds later bring the set back.
 */
export const markDriverUpdatesRead = async (req: Request, res: Response) => {
  const body = req.body as z.infer<typeof markDriverUpdatesReadBody>;
  try {
    const userId = (req as { user?: { id?: unknown } }).user?.id;
    const byTrip = new Map<string, string[]>();
    for (const u of body.updates) byTrip.set(u.trip_id, [...(byTrip.get(u.trip_id) ?? []), u.update_key]);
    let marked = 0;
    for (const [tripId, keys] of byTrip) {
      const updates = (await loadTripDriverUpdates(prisma, tripId)).filter((u) => keys.includes(u.key));
      for (const u of updates) {
        await prisma.tripUpdateShare.create({
          data: {
            tripId,
            update_key: u.key,
            media_ids: u.items.map((i) => i.id),
            token: newShareToken(),
            channel: MARKED_READ_CHANNEL,
            recipient: 'internal',
            shared_by: typeof userId === 'string' ? userId : null,
            expiresAt: new Date(),
          },
        });
        marked += 1;
      }
    }
    res.json({ success: true, data: { marked } });
  } catch (error) {
    logger.error({ err: error }, 'mark driver updates read failed');
    res.status(500).json({ success: false, error: { message: 'Could not mark as read' } });
  }
};

/**
 * GET /public/shares/:token — the photo page behind a forwarded link. No login:
 * the unguessable token is the permission, and it shows only the items chosen
 * for that forward, until the link expires.
 */
export const getPublicShare = async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || '');
    const share = token.length >= 16 && token.length <= 64
      ? await prisma.tripUpdateShare.findUnique({ where: { token } })
      : null;
    if (!share || share.channel === MARKED_READ_CHANNEL) return res.status(404).json({ success: false, error: { message: 'This link is not valid' } });
    if (share.expiresAt < new Date()) return res.status(410).json({ success: false, error: { message: 'This link has expired' } });

    const update = (await loadTripDriverUpdates(prisma, share.tripId)).find((u) => u.key === share.update_key);
    const items = (update?.items ?? []).filter((i) => share.media_ids.includes(i.id));
    if (!update || items.length === 0) {
      const purged = await prisma.document.findFirst({
        where: { id: { in: share.media_ids }, file_purged_at: { not: null } },
        select: { file_purged_at: true },
      });
      if (purged?.file_purged_at) {
        const days = Number(process.env.MEDIA_RETENTION_DAYS) || 60;
        const on = purged.file_purged_at.toISOString().slice(0, 10);
        return res.status(410).json({
          success: false,
          error: { message: `These photos and videos were deleted on ${on}, ${days} days after the trip ended.` },
        });
      }
      return res.status(404).json({ success: false, error: { message: 'These photos are no longer available' } });
    }

    res.json({
      success: true,
      data: {
        trip_ref: update.trip.ref_id,
        headline: updateHeadline(update),
        customer_name: update.customer?.name ?? null,
        route: update.trip.route,
        vehicle_plate: update.vehicle_plate,
        driver_name: update.driver?.name ?? null,
        delay_note: update.delay_note,
        items: items.map((i) => ({ id: i.id, kind: i.kind, stage: i.stage, url: i.url, captured_at: i.captured_at })),
        shared_at: share.createdAt.toISOString(),
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'public share failed');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/** GET /operator-inbox/trips/:id/driver-updates — every driver update for one trip (the trip page's per-stop Send). */
export const getTripDriverUpdates = async (req: Request, res: Response) => {
  try {
    const tripId = req.params.id as string;
    const [found, people] = await Promise.all([loadTripDriverUpdates(prisma, tripId), loadMediaPeople(prisma, tripId)]);
    const updates = found.map((u) => ({ ...u, items: u.items.map((m) => ({ ...m, ...people.get(m.id) })) }));
    res.json({ success: true, data: { updates, whatsapp_api_available: whatsappService.isConfigured() } });
  } catch (error) {
    logger.error({ err: error }, 'trip driver updates failed');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/**
 * GET /operator-inbox/cards?trips=<id,id…>&drivers=<id,id…> — the faces and
 * tags the Notifications tabs show for each row (services/tripCards).
 */
export const getCards = async (req: Request, res: Response) => {
  const list = (v: unknown) => [...new Set(String(v ?? '').split(',').map((x) => x.trim()).filter(isUuid))].slice(0, MAX_CARDS);
  try {
    const [trips, drivers] = await Promise.all([
      loadTripCards(prisma, list(req.query.trips)),
      loadDriverCards(prisma, list(req.query.drivers)),
    ]);
    res.json({ success: true, data: { trips, drivers } });
  } catch (error) {
    logger.error({ err: error }, 'operator inbox cards failed');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};
