import { Router } from 'express';
import {
  createQuotation,
  getQuotations,
  getQuotationById,
  updateQuotation,
  deleteQuotation,
  lookupQuotation,
  bulkDeleteQuotations,
  bulkImportQuotations,
  getQuotationHistory,
  getLanePriceHistory,
  getQuotationsPdf,
  exportQuotationsExcel,
  clearDriverPayouts,
} from '../controllers/quotationController';
import { applyToTrips, applyToTripsBody, getOtherPriceTrips } from '../controllers/quotationRepriceController';
import { validate } from '../middlewares/validate';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles } from '../middlewares/rbac';

const router = Router();

// All Quotation routes are protected
router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));

router.post('/bulk-delete', bulkDeleteQuotations);
router.post('/import', bulkImportQuotations);
router.post('/clear-driver-payouts', clearDriverPayouts);
router.post('/pdf', getQuotationsPdf);
router.post('/export', exportQuotationsExcel);

// Must stay above '/:id' — otherwise Express matches "lookup", "lane-history" or "pdf" as an id.
router.get('/lookup', lookupQuotation);
router.get('/lane-history', getLanePriceHistory);
router.get('/pdf', getQuotationsPdf);

router.post('/', createQuotation);
router.get('/', getQuotations);
router.get('/:id', getQuotationById);
router.get('/:id/history', getQuotationHistory);
router.get('/:id/pdf', getQuotationsPdf);
router.get('/:id/other-price-trips', getOtherPriceTrips);
router.post('/:id/apply-to-trips', validate({ body: applyToTripsBody }), applyToTrips);
router.put('/:id', updateQuotation);
router.delete('/:id', deleteQuotation);

export default router;
