import { Router } from 'express';
import { z } from 'zod';
import { endSupportSessionByClient, listSupportSessions } from '../controllers/platformController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Settings → Support access: this company's Admins see every Linaul support session and can end one.
const router = Router();
router.use(authenticateJWT);
router.use(authorizeRoles('Admin'));

router.get('/', listSupportSessions);
router.post('/:id/end', validate({ params: z.object({ id: z.string().uuid() }) }), endSupportSessionByClient);

export default router;
