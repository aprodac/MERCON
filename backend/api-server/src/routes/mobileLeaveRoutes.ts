import { Router } from 'express';
import { z } from 'zod';
import { cancelMyLeave, mobileLeaveBody, myLeave, requestLeave } from '../controllers/driverLeaveController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Driver app: own leave. 403 MODULE_DISABLED tells the app to hide the screen.
const router = Router();
router.use(authenticateJWT);
router.use(authorizeRoles('Driver'));
router.use(requireModuleEnabled('driver-leave'));

router.get('/', myLeave);
router.post('/', validate({ body: mobileLeaveBody }), requestLeave);
router.post('/:id/cancel', validate({ params: z.object({ id: z.string().uuid() }) }), cancelMyLeave);

export default router;
