import { Router } from 'express';
import { z } from 'zod';
import {
  endSupportSessionByPlatform, listSupportSessions, openSupportSession, platformConfig, platformPlan, platformStatus, requirePlatformSignature,
} from '../controllers/platformController';
import { validate } from '../middlewares/validate';
import { createAdminInvite } from '../controllers/inviteController';
import { createPlatformAccount, listPlatformAccounts, updatePlatformAccount } from '../controllers/platformAccountsController';
import { getDemoData, postDemoData } from '../controllers/platformDemoController';

// Linaul platform API: every call signed with this client's PLATFORM_API_KEY (no user sign-in).
const router = Router();
router.use(requirePlatformSignature);

router.get('/status', platformStatus);
router.put('/config', platformConfig);
router.put('/plan', platformPlan);
router.post('/admin-invites', createAdminInvite);
router.get('/accounts', listPlatformAccounts);
router.post('/accounts', createPlatformAccount);
router.put('/accounts/:kind/:id', validate({ params: z.object({ kind: z.enum(['office', 'driver']), id: z.string().uuid() }) }), updatePlatformAccount);
// Demo data: only on a server started with DEMO_DATA=on (the Linaul demo)
router.get('/demo-data', getDemoData);
router.post('/demo-data', postDemoData);
router.get('/support-sessions', listSupportSessions);
router.post('/support-sessions', openSupportSession);
router.post('/support-sessions/:id/end', validate({ params: z.object({ id: z.string().uuid() }) }), endSupportSessionByPlatform);

export default router;
