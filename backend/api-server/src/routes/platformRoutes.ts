import { Router } from 'express';
import { z } from 'zod';
import {
  endSupportSessionByPlatform, listSupportSessions, openSupportSession, platformConfig, platformPlan, platformStatus, requirePlatformSignature,
} from '../controllers/platformController';
import { validate } from '../middlewares/validate';
import { createAdminInvite } from '../controllers/inviteController';
import { createPlatformAccount, listPlatformAccounts } from '../controllers/platformAccountsController';

// Linaul platform API: every call signed with this client's PLATFORM_API_KEY (no user sign-in).
const router = Router();
router.use(requirePlatformSignature);

router.get('/status', platformStatus);
router.put('/config', platformConfig);
router.put('/plan', platformPlan);
router.post('/admin-invites', createAdminInvite);
router.get('/accounts', listPlatformAccounts);
router.post('/accounts', createPlatformAccount);
router.get('/support-sessions', listSupportSessions);
router.post('/support-sessions', openSupportSession);
router.post('/support-sessions/:id/end', validate({ params: z.object({ id: z.string().uuid() }) }), endSupportSessionByPlatform);

export default router;
