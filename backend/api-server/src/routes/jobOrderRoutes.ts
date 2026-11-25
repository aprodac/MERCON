import { Router } from 'express';
import { z } from 'zod';
import {
  cancelJobOrder,
  cancelJobOrderBody,
  confirmJobOrder,
  createJobOrder,
  createJobOrderBody,
  getJobOrder,
  lineQuantityBody,
  listJobOrders,
  listJobOrdersQuery,
  updateJobOrder,
  updateJobOrderBody,
  updateJobOrderLineQuantity,
} from '../controllers/jobOrderController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Job orders — opt-in module (off on Mercon), Admin + Operator only.
const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('job-orders'));

const lineParams = z.object({ id: z.string().min(1).max(64), lineId: z.string().uuid() });

router.get('/', validate({ query: listJobOrdersQuery }), listJobOrders);
router.post('/', validate({ body: createJobOrderBody }), createJobOrder);
router.get('/:id', getJobOrder);
router.patch('/:id', validate({ body: updateJobOrderBody }), updateJobOrder);
router.post('/:id/confirm', confirmJobOrder);
router.post('/:id/cancel', validate({ body: cancelJobOrderBody }), cancelJobOrder);
router.patch('/:id/lines/:lineId', validate({ params: lineParams, body: lineQuantityBody }), updateJobOrderLineQuantity);

export default router;
