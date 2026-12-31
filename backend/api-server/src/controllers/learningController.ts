import fs from 'fs/promises';
import path from 'path';
import type { Response } from 'express';
import type { LearningWatch, LearningVideo, Prisma } from '@prisma/client';
import { prisma } from '../db';
import type { AuthenticatedRequest } from '../middlewares/auth';
import { getUploadDir } from '../middlewares/upload';
import { prepareTrainingVideo, UnplayableVideo } from '../services/media/trainingVideo';
import { logger } from '../utils/logger';

const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ success: false, error: { code, message } });

const serverError = (res: Response, err: unknown, message: string) => {
  logger.error({ err }, message);
  return fail(res, 500, 'SERVER_ERROR', message);
};

const isMissing = (err: unknown) => ['P2025', 'P2003'].includes((err as Prisma.PrismaClientKnownRequestError)?.code);

const present = ({ watches, ...video }: LearningVideo & { watches: LearningWatch[] }) => ({ ...video, watched: watches.length > 0 });
const mine = (req: AuthenticatedRequest) => ({ watches: { where: { user_id: req.user!.id } } });

const removeFiles = (...files: (string | null | undefined)[]) =>
  Promise.all(files.map((f) => f && fs.rm(path.join(getUploadDir(), path.basename(f)), { force: true }).catch(() => {})));

/** Oldest first: videos are made in the order people should learn. */
export const listLearningVideos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const videos = await prisma.learningVideo.findMany({ orderBy: { createdAt: 'asc' }, include: mine(req) });
    res.json({ success: true, data: videos.map(present) });
  } catch (err) {
    serverError(res, err, 'Could not load the training videos');
  }
};

export const createLearningVideo = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.file) return fail(res, 400, 'NO_VIDEO', 'Choose a video file.');
  let saved: { file: string; thumbnail: string | null } = { file: req.file.path, thumbnail: null };
  try {
    const ready = await prepareTrainingVideo(req.file.path);
    saved = ready;
    const video = await prisma.learningVideo.create({
      data: {
        ...req.body,
        video_url: `/uploads/${path.basename(ready.file)}`,
        thumbnail_url: ready.thumbnail && `/uploads/${path.basename(ready.thumbnail)}`,
        duration_seconds: ready.seconds,
        created_by: req.user!.name || req.user!.username || 'Unknown',
      },
      include: mine(req),
    });
    res.status(201).json({ success: true, data: present(video) });
  } catch (err) {
    await removeFiles(saved.file, saved.thumbnail);
    if (isMissing(err)) return fail(res, 404, 'NOT_FOUND', 'The original video is no longer there.');
    if (err instanceof UnplayableVideo) return fail(res, 400, 'UNPLAYABLE_VIDEO', err.message);
    serverError(res, err, 'Could not save the training video');
  }
};

export const updateLearningVideo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const video = await prisma.learningVideo.update({ where: { id: req.params.id as string }, data: req.body, include: mine(req) });
    res.json({ success: true, data: present(video) });
  } catch (err) {
    if (isMissing(err)) return fail(res, 404, 'NOT_FOUND', 'This video is no longer there.');
    serverError(res, err, 'Could not save the training video');
  }
};

export const deleteLearningVideo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const video = await prisma.learningVideo.delete({ where: { id: req.params.id as string } });
    await removeFiles(video.video_url, video.thumbnail_url);
    res.json({ success: true, data: { id: video.id } });
  } catch (err) {
    if (isMissing(err)) return fail(res, 404, 'NOT_FOUND', 'This video is no longer there.');
    serverError(res, err, 'Could not delete the training video');
  }
};

export const watchLearningVideo = async (req: AuthenticatedRequest, res: Response) => {
  const key = { video_id: req.params.id as string, user_id: req.user!.id };
  const { watched } = req.body as { watched: boolean };
  try {
    if (watched) await prisma.learningWatch.upsert({ where: { video_id_user_id: key }, create: key, update: {} });
    else await prisma.learningWatch.deleteMany({ where: key });
    res.json({ success: true, data: { watched } });
  } catch (err) {
    if (isMissing(err)) return fail(res, 404, 'NOT_FOUND', 'This video is no longer there.');
    serverError(res, err, 'Could not save that you watched this video');
  }
};
