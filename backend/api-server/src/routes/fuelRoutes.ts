import { Router } from 'express';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireFeatureEnabled, requireModuleEnabled } from '../middlewares/rbac';
import { getContext, getFills, getOverview, getPrice, postBatch, postFill, putPrice } from '../controllers/fuelController';

/** Fuel log — Admin and Operator; part of the Expenses module. */
const router = Router();
router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('expenses'));
router.use(requireFeatureEnabled('expenses:fuel-log'));

router.get('/price', getPrice);
router.put('/price', putPrice);
router.get('/context', getContext);
router.get('/overview', getOverview);
router.get('/', getFills);
router.post('/batch', postBatch);
router.post('/', postFill);

export default router;
