import { Router } from 'express';
import {
  createAdvance,
  listAdvances,
  getAdvanceById,
  getAdvancePdf,
  applyAdvanceHandler,
  voidAdvanceHandler,
  reverseAdvanceApplicationHandler,
  returnAdvanceHandler,
} from '../controllers/advanceController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('finance'));

router.get('/', listAdvances);
router.post('/', createAdvance);
router.post('/applications/:applicationId/reverse', reverseAdvanceApplicationHandler);
router.get('/:id', getAdvanceById);
router.get('/:id/pdf', getAdvancePdf);
router.post('/:id/return', returnAdvanceHandler);
router.post('/:id/apply', applyAdvanceHandler);
router.post('/:id/void', voidAdvanceHandler);

export default router;
