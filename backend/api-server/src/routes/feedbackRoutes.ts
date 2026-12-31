import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { createFeedback, listFeedback, updateFeedback } from '../controllers/feedbackController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireSuperAdmin } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';
import { createFeedbackBody, feedbackListQuery, updateFeedbackBody } from '../schemas';

// Feedback from the web dashboard. The office sends and reads; only superadmins
// (Linaul, also in a support session) acknowledge, fix and answer.
const router = Router();
router.use(authenticateJWT, authorizeRoles('Admin', 'Operator'));

// In memory: each picture is re-encoded before anything is written to disk.
const screenshots = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 4 },
});

router.get('/', validate({ query: feedbackListQuery }), listFeedback);
router.post('/', screenshots.array('screenshots', 4), validate({ body: createFeedbackBody }), createFeedback);
router.patch('/:id', requireSuperAdmin, validate({ params: z.object({ id: z.string().uuid() }), body: updateFeedbackBody }), updateFeedback);

export default router;
