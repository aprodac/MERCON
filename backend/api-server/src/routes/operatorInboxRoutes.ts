import { Router } from 'express';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';
import {
  driverUpdateCollage, driverUpdateCollageBody, getCards, getDocumentExpiries, getDriverUpdates, getTripDriverUpdates,
  markDriverUpdatesRead, markDriverUpdatesReadBody, shareDriverUpdate, shareDriverUpdateBody,
} from '../controllers/operatorInboxController';
import { idParam } from '../schemas';
import { getAttention } from '../controllers/driverPhoneController';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.get('/driver-updates', getDriverUpdates);
router.post('/driver-updates/share', validate({ body: shareDriverUpdateBody }), shareDriverUpdate);
router.post('/driver-updates/mark-read', validate({ body: markDriverUpdatesReadBody }), markDriverUpdatesRead);
router.post('/driver-updates/collage', validate({ body: driverUpdateCollageBody }), driverUpdateCollage);
router.get('/document-expiries', getDocumentExpiries);
router.get('/cards', getCards);
router.get('/attention', getAttention);
router.get('/trips/:id/driver-updates', validate({ params: idParam }), getTripDriverUpdates);

export default router;
