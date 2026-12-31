import { Router } from 'express';
import {
  getInvoices,
  getInvoiceById,
  createDraftInvoice,
  updateDraftInvoice,
  deleteDraftInvoice,
  issueInvoiceHandler,
  recordInvoicePaymentHandler,
  voidInvoiceHandler,
  getInvoiceSummary,
  getUnbilledTrips,
  getInvoiceActivity,
  logInvoiceActivity,
  getInvoiceLedgerSetup,
  updateInvoiceLedgerSetup,
  listCreditNotes,
  createCreditNote,
  voidCreditNoteHandler,
  getCreditNote,
  getCreditNotePdf,
  getRefundPdf,
  applyCreditNoteHandler,
  removeCreditApplicationHandler,
  createRefundHandler,
  listRefunds,
  voidRefundHandler,
  getInvoicePdf,
  previewInvoiceLayout,
  getInvoiceNumbering,
  updateInvoiceNumbering,
  reverseInvoicePaymentHandler,
} from '../controllers/invoiceController';
import { applySheetPrices, matchInvoiceSheet } from '../controllers/invoiceSheetController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('finance'));

router.get('/', getInvoices);
// Before '/:id' so these aren't read as ids
router.get('/summary', getInvoiceSummary);
router.get('/unbilled-trips', getUnbilledTrips);
router.get('/ledger/setup', getInvoiceLedgerSetup);
// Changing where every invoice posts is an Admin decision
router.put('/ledger/setup', authorizeRoles('Admin'), updateInvoiceLedgerSetup);
router.get('/numbering', getInvoiceNumbering);
router.put('/numbering', authorizeRoles('Admin'), updateInvoiceNumbering);
router.get('/credit-notes', listCreditNotes);
router.get('/credit-notes/:noteId', getCreditNote);
router.get('/credit-notes/:noteId/pdf', getCreditNotePdf);
router.post('/credit-notes/:noteId/void', voidCreditNoteHandler);
// Sales return → customer credit: use it on another invoice, or refund it
router.post('/credit-notes/:noteId/apply', applyCreditNoteHandler);
router.delete('/credit-applications/:applicationId', removeCreditApplicationHandler);
router.post('/credit-notes/:noteId/refunds', createRefundHandler);
router.get('/refunds', listRefunds);
router.get('/refunds/:refundId/pdf', getRefundPdf);
router.post('/refunds/:refundId/void', voidRefundHandler);
// Undo a payment recorded by mistake (reverses its entry; reason required, audit-logged)
router.post('/payments/:paymentId/reverse', reverseInvoicePaymentHandler);
// The Excel sheet the customer confirmed → invoice lines
router.post('/sheet/match', matchInvoiceSheet);
router.post('/sheet/prices', applySheetPrices);
// The rows the chosen trips would print as (nothing is saved)
router.post('/layout', previewInvoiceLayout);
router.post('/', createDraftInvoice);
router.get('/:id', getInvoiceById);
router.get('/:id/pdf', getInvoicePdf);
router.patch('/:id', updateDraftInvoice);
router.delete('/:id', deleteDraftInvoice);
router.post('/:id/issue', issueInvoiceHandler);
router.post('/:id/payments', recordInvoicePaymentHandler);
router.post('/:id/void', voidInvoiceHandler);
router.post('/:id/credit-notes', createCreditNote);
router.get('/:id/activity', getInvoiceActivity);
router.post('/:id/activity', logInvoiceActivity);

export default router;
