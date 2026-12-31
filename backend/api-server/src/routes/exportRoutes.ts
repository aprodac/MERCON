import { Router } from 'express';
import { exportTablePdf, getExportLetterhead } from '../controllers/exportController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));

router.get('/letterhead', getExportLetterhead);
router.post('/table-pdf', exportTablePdf);

export default router;
