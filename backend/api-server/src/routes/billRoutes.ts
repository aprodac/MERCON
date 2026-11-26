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
  updateBillDocumentHandler,
  getBillActivity,
} from '../controllers/billController';
import {
  listSupplierCredits,
  getSupplierCredit,
  createSupplierCredit,
  voidSupplierCreditHandler,
  applySupplierCreditHandler,
  removeSupplierCreditApplicationHandler,
  createSupplierRefund,
  listSupplierRefunds,
  voidSupplierRefundHandler,
} from '../controllers/supplierCreditController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('finance'));

router.get('/', getBills);
// Before '/:id' routes; undo a payment recorded by mistake (reason required, audit-logged)
router.post('/payments/:paymentId/reverse', reverseBillPaymentHandler);
// Supplier credits (debit notes / purchase returns) and refunds — before '/:id'
router.get('/supplier-credits', listSupplierCredits);
router.get('/supplier-credits/:creditId', getSupplierCredit);
router.post('/supplier-credits/:creditId/void', voidSupplierCreditHandler);
router.post('/supplier-credits/:creditId/apply', applySupplierCreditHandler);
router.delete('/supplier-credit-applications/:applicationId', removeSupplierCreditApplicationHandler);
router.post('/supplier-credits/:creditId/refunds', createSupplierRefund);
router.get('/supplier-refunds', listSupplierRefunds);
router.post('/supplier-refunds/:refundId/void', voidSupplierRefundHandler);
router.post('/:id/supplier-credits', createSupplierCredit);
router.post('/', createDraftBill);
router.get('/:id', getBillById);
router.patch('/:id', updateDraftBill);
router.delete('/:id', deleteDraftBill);
router.post('/:id/approve', approveBillHandler);
router.post('/:id/payments', recordBillPaymentHandler);
router.post('/:id/void', voidBillHandler);
router.patch('/:id/document', updateBillDocumentHandler);
router.get('/:id/activity', getBillActivity);

export default router;
