import { Router } from 'express';
import { z } from 'zod';
import {
  addJobOrderWork,
  addWorkBody,
  assignJobOrderTrips,
  assignTripsBody,
  cancelJobOrder,
  cancelJobOrderBody,
  checkAssignmentsBody,
  checkJobOrderAssignments,
  confirmJobOrder,
  createJobOrder,
  createJobOrderBody,
  duplicateJobOrder,
  getJobOrder,
  getJobOrderSuggestions,
  invoiceJobOrder,
  invoiceJobOrderBody,
  lineQuantityBody,
  listJobOrders,
  listJobOrdersQuery,
  updateJobOrder,
  updateJobOrderBody,
  updateJobOrderLineQuantity,
  updateJobOrderWork,
  suggestionsQuery,
  workUpdateBody,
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
const workParams = z.object({ id: z.string().min(1).max(64), workId: z.string().uuid() });

router.get('/', validate({ query: listJobOrdersQuery }), listJobOrders);
router.get('/suggestions', validate({ query: suggestionsQuery }), getJobOrderSuggestions);
router.post('/check-assignments', validate({ body: checkAssignmentsBody }), checkJobOrderAssignments);
router.post('/', validate({ body: createJobOrderBody }), createJobOrder);
router.get('/:id', getJobOrder);
router.patch('/:id', validate({ body: updateJobOrderBody }), updateJobOrder);
router.post('/:id/confirm', confirmJobOrder);
router.post('/:id/cancel', validate({ body: cancelJobOrderBody }), cancelJobOrder);
router.patch('/:id/lines/:lineId', validate({ params: lineParams, body: lineQuantityBody }), updateJobOrderLineQuantity);
router.post('/:id/lines/:lineId/work', validate({ params: lineParams, body: addWorkBody }), addJobOrderWork);
router.patch('/:id/work/:workId', validate({ params: workParams, body: workUpdateBody }), updateJobOrderWork);
router.post('/:id/duplicate', duplicateJobOrder);
router.post('/:id/assign', validate({ body: assignTripsBody }), assignJobOrderTrips);
router.post('/:id/invoice', validate({ body: invoiceJobOrderBody }), invoiceJobOrder);

export default router;
