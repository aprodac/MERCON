import { Router } from 'express';
import { z } from 'zod';
import {
  availabilityQuery, cancelLeave, createLeave, decideLeave, decisionBody, getAvailability, leaveBody, leaveListQuery,
  leaveTripsQuery, leaveUpdateBody, listLeave, previewLeave, updateLeave,
} from '../controllers/driverLeaveController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Driver leave — opt-in module (off on Mercon), Admin + Operator only.
const router = Router();
router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('driver-leave'));

const idParam = z.object({ id: z.string().uuid() });
router.get('/', validate({ query: leaveListQuery }), listLeave);
router.get('/availability', validate({ query: availabilityQuery }), getAvailability);
router.get('/trips', validate({ query: leaveTripsQuery }), previewLeave);
router.post('/', validate({ body: leaveBody }), createLeave);
router.patch('/:id', validate({ params: idParam, body: leaveUpdateBody }), updateLeave);
router.post('/:id/approve', validate({ params: idParam, body: decisionBody }), decideLeave('Approved'));
router.post('/:id/reject', validate({ params: idParam, body: decisionBody }), decideLeave('Rejected'));
router.post('/:id/cancel', validate({ params: idParam, body: decisionBody }), cancelLeave);

export default router;
