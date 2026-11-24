import { Router } from 'express';
import { getAiUsageCalls, getAiUsageSummary } from '../controllers/aiUsageController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';

// Settings → AI usage: what the Gemini calls cost. Admin only (also enforced on the page).
const router = Router();
router.use(authenticateJWT, authorizeRoles('Admin'));
router.get('/summary', getAiUsageSummary);
router.get('/calls', getAiUsageCalls);
export default router;
