import { Router } from 'express';
import {
  getBills,
  getBillById,
  createDraftBill,
  updateDraftBill,
  deleteDraftBill,
  approveBillHandler,
  recordBillPaymentHandler,
  voidBillHandler,
  reverseBillPaymentHandler,
} from '../controllers/billController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('finance'));

router.get('/', getBills);
// Before '/:id' routes; undo a payment recorded by mistake (reason required, audit-logged)
router.post('/payments/:paymentId/reverse', reverseBillPaymentHandler);
router.post('/', createDraftBill);
router.get('/:id', getBillById);
router.patch('/:id', updateDraftBill);
router.delete('/:id', deleteDraftBill);
router.post('/:id/approve', approveBillHandler);
router.post('/:id/payments', recordBillPaymentHandler);
router.post('/:id/void', voidBillHandler);

export default router;
