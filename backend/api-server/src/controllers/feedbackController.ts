import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Response } from 'express';
import type { Feedback, Prisma } from '@prisma/client';
import sharp from 'sharp';
import { prisma } from '../db';
import type { AuthenticatedRequest } from '../middlewares/auth';
import { getUploadDir } from '../middlewares/upload';
import { logger } from '../utils/logger';
import { createNotification } from './notificationController';

type FeedbackStatus = 'Open' | 'Acknowledged' | 'Fixed';
type FeedbackEvent = FeedbackStatus | 'Confirmed' | 'Reopened';

const isTeam = (req: AuthenticatedRequest) => (req.user as { isSuperAdmin?: boolean } | undefined)?.isSuperAdmin === true;

/** Error details are for Linaul only. */
const visible = <T extends Feedback>(item: T, req: AuthenticatedRequest) => (isTeam(req) ? item : { ...item, errors: null });

const actorName = (req: AuthenticatedRequest) =>
  req.user?.support?.staff_name || req.user?.name || req.user?.username || 'Unknown';

const short = (text: string) => (text.length > 140 ? `${text.slice(0, 139)}…` : text);

const serverError = (res: Response, message: string) =>
  res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message } });

/** Re-encodes the pictures (a file that isn't one is refused) and only then writes them. */
async function saveScreenshots(files: Express.Multer.File[]): Promise<string[]> {
  const pictures = await Promise.all(
    files.map((f) =>
      sharp(f.buffer).rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer(),
    ),
  );
  return Promise.all(
    pictures.map(async (buf) => {
      const name = `feedback-${randomUUID()}.jpg`;
      await fs.writeFile(path.join(getUploadDir(), name), buf);
      return `/uploads/${name}`;
    }),
  );
}

const deleteScreenshots = (urls: string[]) =>
  Promise.all(urls.map((u) => fs.unlink(path.join(getUploadDir(), path.basename(u))).catch(() => {})));

const superAdminIds = async () =>
  (await prisma.user.findMany({ where: { isSuperAdmin: true, isActive: true, deletedAt: null }, select: { id: true } })).map((u) => u.id);

/** The pictures of a request, saved; null when one couldn't be read (already answered). */
async function readScreenshots(req: AuthenticatedRequest, res: Response): Promise<string[] | null> {
  try {
    return await saveScreenshots((req.files as Express.Multer.File[] | undefined) ?? []);
  } catch (err) {
    logger.warn({ err }, 'Feedback screenshot could not be read');
    res.status(400).json({ success: false, error: { code: 'INVALID_IMAGE', message: 'A picture could not be read. Remove it and send again.' } });
    return null;
  }
}

/**
 * The feedback that needs this person: something they haven't read yet, plus what waits for
 * an answer from them (a superadmin: still open; the sender: marked fixed, "does it work?").
 */
async function needsMe(req: AuthenticatedRequest): Promise<string[]> {
  const me = req.user!.id;
  const [unread, waiting] = await Promise.all([
    prisma.notification.findMany({ where: { userId: me, is_read: false, entity_type: 'Feedback', entity_id: { not: null } }, select: { entity_id: true }, distinct: ['entity_id'] }),
    prisma.feedback.findMany({
      where: { OR: [{ created_by_id: me, status: 'Fixed', confirmed_at: null }, ...(isTeam(req) ? [{ status: 'Open' }] : [])] },
      select: { id: true },
    }),
  ]);
  return [...new Set([...unread.map((n) => n.entity_id!), ...waiting.map((f) => f.id)])];
}

/** The number on the Feedback menu item. */
export const countFeedback = async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ success: true, data: { count: (await needsMe(req)).length } });
  } catch (err) {
    logger.error({ err }, 'Failed to count feedback');
    serverError(res, 'Failed to count feedback');
  }
};

export const createFeedback = async (req: AuthenticatedRequest, res: Response) => {
  const screenshots = await readScreenshots(req, res);
  if (!screenshots) return;

  try {
    const item = await prisma.feedback.create({
      data: { ...req.body, screenshots, created_by_id: req.user!.id, created_by: actorName(req) },
    });
    res.status(201).json({ success: true, data: visible(item, req) });

    for (const id of await superAdminIds()) {
      if (id === req.user!.id) continue;
      await createNotification(id, `Feedback #${item.number} from ${item.created_by}`, short(item.message), 'System', 'Feedback', item.id, false);
    }
  } catch (err) {
    logger.error({ err }, 'Failed to save feedback');
    if (res.headersSent) return;
    await deleteScreenshots(screenshots);
    serverError(res, 'Failed to save feedback');
  }
};

export const listFeedback = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { page, per_page, status } = req.query as unknown as { page: number; per_page: number; status?: FeedbackStatus };
    const where = status ? { status } : {};
    const [items, groups, mine] = await Promise.all([
      prisma.feedback.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * per_page,
        take: per_page,
        include: {
          messages: { where: { message: { not: '' } }, orderBy: { createdAt: 'desc' }, take: 1 },
          _count: { select: { messages: { where: { message: { not: '' } } } } },
        },
      }),
      prisma.feedback.groupBy({ by: ['status'], _count: { _all: true } }),
      needsMe(req),
    ]);
    const counts: Record<FeedbackStatus, number> = { Open: 0, Acknowledged: 0, Fixed: 0 };
    for (const g of groups) counts[g.status as FeedbackStatus] = g._count._all;
    const total = status ? counts[status] : counts.Open + counts.Acknowledged + counts.Fixed;
    res.json({ success: true, data: { items: items.map(({ messages, _count, ...f }) => ({ ...visible(f, req), needs_me: mine.includes(f.id), last_message: messages[0] ?? null, message_count: _count.messages })), counts }, meta: { page, per_page, total, total_pages: Math.ceil(total / per_page) } });
  } catch (err) {
    logger.error({ err }, 'Failed to fetch feedback');
    serverError(res, 'Failed to fetch feedback');
  }
};

export const getFeedback = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const item = await prisma.feedback.findUnique({
      where: { id: req.params.id as string },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!item) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Feedback not found' } });
    // Reading the conversation is reading its notifications: the count and the bell go down.
    await prisma.notification.updateMany({ where: { userId: req.user!.id, is_read: false, entity_type: 'Feedback', entity_id: item.id }, data: { is_read: true } });
    res.json({ success: true, data: visible(item, req) });
  } catch (err) {
    logger.error({ err }, 'Failed to fetch feedback item');
    serverError(res, 'Failed to fetch feedback');
  }
};

/** What a step changes on the feedback itself. */
function stepChange(event: FeedbackEvent, before: Feedback, by: string): Prisma.FeedbackUpdateManyMutationInput {
  const now = new Date();
  if (event === 'Confirmed') return { confirmed_at: now };
  if (event === 'Acknowledged') return { status: 'Acknowledged', status_by: by, acknowledged_at: before.acknowledged_at ?? now, fixed_at: null, confirmed_at: null };
  // Fixed straight from Open counts as seen too.
  if (event === 'Fixed') return { status: 'Fixed', status_by: by, acknowledged_at: before.acknowledged_at ?? now, fixed_at: now, confirmed_at: null };
  return { status: 'Open', status_by: by, acknowledged_at: null, fixed_at: null, confirmed_at: null };
}

/** The notification title, for the sender and for everyone else in the conversation. */
function stepTitle(event: FeedbackEvent | undefined, number: number, by: string, toSender: boolean): string {
  const which = toSender ? `Your feedback #${number}` : `Feedback #${number}`;
  switch (event) {
    case 'Open': return `${which} is open again`;
    case 'Acknowledged': return `${which} was acknowledged`;
    case 'Fixed': return toSender ? `${which} is fixed. Does it work now?` : `${which} is fixed`;
    case 'Confirmed': return `${which}: ${by} says it works`;
    case 'Reopened': return `${which}: ${by} says it is still a problem`;
    default: return `${by} replied on ${toSender ? 'your feedback' : 'feedback'} #${number}`;
  }
}

/** A reply, a status step, or both at once. */
export const addFeedbackMessage = async (req: AuthenticatedRequest, res: Response) => {
  let screenshots: string[] = [];
  try {
    const { message, event } = req.body as { message: string; event?: FeedbackEvent };
    const me = req.user!.id;
    const by = actorName(req);
    const refuse = (status: number, code: string, text: string) => res.status(status).json({ success: false, error: { code, message: text } });

    const before = await prisma.feedback.findUnique({ where: { id: req.params.id as string } });
    if (!before) return refuse(404, 'NOT_FOUND', 'Feedback not found');
    const senderStep = event === 'Confirmed' || event === 'Reopened';
    if (senderStep && before.created_by_id !== me) return refuse(403, 'FORBIDDEN', 'Only the person who sent this can say whether it is fixed.');
    if (event && !senderStep && !isTeam(req)) return refuse(403, 'FORBIDDEN', 'Only a superadmin can change the status.');
    if (event === before.status) return refuse(409, 'STATUS_CHANGED', `This is already ${before.status.toLowerCase()}.`);
    if (!event && !message && !(req.files as unknown[] | undefined)?.length) return refuse(400, 'EMPTY', 'Write a message or add a picture.');

    const saved = await readScreenshots(req, res);
    if (!saved) return;
    screenshots = saved;

    const done = await prisma.$transaction(async (tx) => {
      if (event) {
        // Only from the status we just read: two people pressing at once can't both win.
        const { count } = await tx.feedback.updateMany({
          where: senderStep
            ? { id: before.id, status: 'Fixed', confirmed_at: null }
            : { id: before.id, status: before.status },
          data: stepChange(event, before, by),
        });
        if (count === 0) return false;
      }
      await tx.feedbackMessage.create({
        data: { feedbackId: before.id, message, screenshots, event, from_team: isTeam(req), created_by_id: me, created_by: by },
      });
      return true;
    });
    if (!done) {
      await deleteScreenshots(screenshots);
      return refuse(409, 'STATUS_CHANGED', 'The status has changed in the meantime. Check it and try again.');
    }

    const item = await prisma.feedback.findUniqueOrThrow({ where: { id: before.id }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    res.status(201).json({ success: true, data: visible(item, req) });

    const team = await superAdminIds();
    const people = new Set([item.created_by_id, ...item.messages.map((m) => m.created_by_id), ...team].filter((id): id is string => !!id && id !== me));
    const known = await prisma.user.findMany({ where: { id: { in: [...people] }, isActive: true, deletedAt: null }, select: { id: true } });
    const text = short(message || (screenshots.length && !event ? 'Sent a picture' : item.message));
    for (const { id } of known) {
      await createNotification(id, stepTitle(event, item.number, by, id === item.created_by_id), text, 'System', 'Feedback', item.id, false);
    }
  } catch (err) {
    logger.error({ err }, 'Failed to save feedback message');
    if (res.headersSent) return;
    await deleteScreenshots(screenshots);
    serverError(res, 'Failed to save the message');
  }
};
