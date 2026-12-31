import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { addFeedbackMessage, countFeedback, createFeedback, getFeedback, listFeedback } from '../controllers/feedbackController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';
import { createFeedbackBody, feedbackListQuery, feedbackMessageBody } from '../schemas';

// Feedback from the web dashboard and the operator app. The office sends, reads and replies; only
// superadmins (Linaul, also in a support session) acknowledge and fix, and only the
// sender says whether a fix works (checked in addFeedbackMessage).
const router = Router();
router.use(authenticateJWT, authorizeRoles('Admin', 'Operator'));

// In memory: each picture is re-encoded before anything is written to disk.
const screenshots = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 4 },
});

router.get('/', validate({ query: feedbackListQuery }), listFeedback);
router.post('/', screenshots.array('screenshots', 4), validate({ body: createFeedbackBody }), createFeedback);
router.get('/count', countFeedback);
const byId = z.object({ id: z.string().uuid() });
router.get('/:id', validate({ params: byId }), getFeedback);
router.post('/:id/messages', screenshots.array('screenshots', 4), validate({ params: byId, body: feedbackMessageBody }), addFeedbackMessage);

export default router;
