import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  createLearningVideo, deleteLearningVideo, listLearningVideos, updateLearningVideo, watchLearningVideo,
} from '../controllers/learningController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { getUploadDir } from '../middlewares/upload';
import { validate } from '../middlewares/validate';
import { createLearningVideoBody, updateLearningVideoBody, watchLearningVideoBody } from '../schemas';

// Training videos: the office watches, Admins add and edit.
const router = Router();
router.use(authenticateJWT, authorizeRoles('Admin', 'Operator'), requireModuleEnabled('learning'));

const EXTENSIONS = ['.mp4', '.mov', '.m4v'];

const video = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getUploadDir()),
    filename: (_req, file, cb) => cb(null, `training-${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 240 * 1024 * 1024, files: 1 }, // nginx takes 250 MB
  fileFilter: (_req, file, cb) =>
    EXTENSIONS.includes(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new Error('Choose an MP4 video.')),
});

/** A video refused for its other fields must not stay on the disk. */
const dropRefused = (req: Request, res: Response, next: NextFunction) => {
  res.once('finish', () => { if (res.statusCode >= 400 && req.file) void fs.rm(req.file.path, { force: true }); });
  next();
};

const id = z.object({ id: z.string().uuid() });

router.get('/', listLearningVideos);
router.post('/', authorizeRoles('Admin'), video.single('video'), dropRefused, validate({ body: createLearningVideoBody }), createLearningVideo);
router.patch('/:id', authorizeRoles('Admin'), validate({ params: id, body: updateLearningVideoBody }), updateLearningVideo);
router.delete('/:id', authorizeRoles('Admin'), validate({ params: id }), deleteLearningVideo);
router.put('/:id/watch', validate({ params: id, body: watchLearningVideoBody }), watchLearningVideo);

export default router;
