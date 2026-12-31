import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import sharp from 'sharp';
import { prisma } from '../db';
import type { AuthenticatedRequest } from '../middlewares/auth';
import { getUploadDir } from '../middlewares/upload';
import { logger } from '../utils/logger';
import { createNotification } from './notificationController';

type FeedbackStatus = 'Open' | 'Acknowledged' | 'Fixed';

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

export const createFeedback = async (req: AuthenticatedRequest, res: Response) => {
  let screenshots: string[] = [];
  try {
    screenshots = await saveScreenshots((req.files as Express.Multer.File[] | undefined) ?? []);
  } catch (err) {
    logger.warn({ err }, 'Feedback screenshot could not be read');
    return res.status(400).json({ success: false, error: { code: 'INVALID_IMAGE', message: 'A picture could not be read. Remove it and send again.' } });
  }

  try {
    const item = await prisma.feedback.create({
      data: { ...req.body, screenshots, created_by_id: req.user!.id, created_by: actorName(req) },
    });
    res.status(201).json({ success: true, data: item });

    const team = await prisma.user.findMany({
      where: { isSuperAdmin: true, isActive: true, deletedAt: null, id: { not: req.user!.id } },
      select: { id: true },
    });
    for (const u of team) {
      await createNotification(u.id, `Feedback #${item.number} from ${item.created_by}`, short(item.message), 'System', 'Feedback', item.id, false);
    }
  } catch (err) {
    logger.error({ err }, 'Failed to save feedback');
    if (res.headersSent) return;
    await Promise.all(screenshots.map((u) => fs.unlink(path.join(getUploadDir(), path.basename(u))).catch(() => {})));
    serverError(res, 'Failed to save feedback');
  }
};

export const listFeedback = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { page, per_page, status } = req.query as unknown as { page: number; per_page: number; status?: FeedbackStatus };
    const where = status ? { status } : {};
    const [items, groups] = await Promise.all([
      prisma.feedback.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * per_page, take: per_page }),
      prisma.feedback.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const counts: Record<FeedbackStatus, number> = { Open: 0, Acknowledged: 0, Fixed: 0 };
    for (const g of groups) counts[g.status as FeedbackStatus] = g._count._all;
    const total = status ? counts[status] : counts.Open + counts.Acknowledged + counts.Fixed;
    res.json({ success: true, data: { items, counts }, meta: { page, per_page, total, total_pages: Math.ceil(total / per_page) } });
  } catch (err) {
    logger.error({ err }, 'Failed to fetch feedback');
    serverError(res, 'Failed to fetch feedback');
  }
};

export const updateFeedback = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, reply } = req.body as { status?: FeedbackStatus; reply?: string };
    const before = await prisma.feedback.findUnique({ where: { id: req.params.id as string } });
    if (!before) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Feedback not found' } });

    const now = new Date();
    const moved = status !== undefined && status !== before.status;
    const answered = reply !== undefined && reply !== (before.reply ?? '');
    const data: Prisma.FeedbackUpdateInput = {};
    if (reply !== undefined) data.reply = reply || null;
    if (moved) {
      data.status = status;
      data.status_by = actorName(req);
      // Going back clears the later steps; Fixed straight from Open counts as seen too.
      data.acknowledged_at = status === 'Open' ? null : before.acknowledged_at ?? now;
      data.fixed_at = status === 'Fixed' ? now : null;
    }
    const item = await prisma.feedback.update({ where: { id: before.id }, data });
    res.json({ success: true, data: item });

    if ((moved || (answered && reply)) && item.created_by_id && item.created_by_id !== req.user!.id) {
      const what = !moved ? 'has an answer' : { Open: 'is open again', Acknowledged: 'was acknowledged', Fixed: 'is fixed' }[status];
      const sender = await prisma.user.findUnique({ where: { id: item.created_by_id }, select: { id: true } });
      if (sender) await createNotification(sender.id, `Your feedback #${item.number} ${what}`, short(answered && reply ? reply : item.message), 'System', 'Feedback', item.id, false);
    }
  } catch (err) {
    logger.error({ err }, 'Failed to update feedback');
    if (!res.headersSent) serverError(res, 'Failed to update feedback');
  }
};
