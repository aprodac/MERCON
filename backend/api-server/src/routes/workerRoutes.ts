import { Router } from 'express';
import { z } from 'zod';
import {
  createWorker, deleteWorker, getWorker, listWorkers, updateWorker, workerBody, workerListQuery, workerUpdateBody,
} from '../controllers/workerController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Workers register (job orders manpower) — Admin + Operator, module job-orders.
const router = Router();
router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('job-orders'));

const idParam = z.object({ id: z.string().uuid() });
router.get('/', validate({ query: workerListQuery }), listWorkers);
router.get('/:id', validate({ params: idParam }), getWorker);
router.post('/', validate({ body: workerBody }), createWorker);
router.patch('/:id', validate({ params: idParam, body: workerUpdateBody }), updateWorker);
router.delete('/:id', validate({ params: idParam }), deleteWorker);

export default router;
