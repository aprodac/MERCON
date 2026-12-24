import { Router } from 'express';
import {
  inspectUploadedTemplate,
  listReportTemplates,
  getReportTemplate,
  getReportTemplateSample,
  createReportTemplate,
  updateReportTemplate,
  deleteReportTemplate,
  previewReportTemplate,
  generateReportTemplate,
  summarizeCustomerExports,
  generateStandardExport,
  previewStandardExport,
  previewOverallTripSheet,
  generateOverallTripSheet,
} from '../controllers/reportTemplateController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { uploadSpreadsheet } from '../middlewares/uploadSpreadsheet';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('company-reports'));

// Upload → inspection JSON + suggested mapping (?source=trips|statement|rates). Does not persist.
router.post('/inspect', uploadSpreadsheet.single('file'), inspectUploadedTemplate);

// Body { customerId, startDate, endDate }: row counts / totals per data type for that period.
router.post('/summary', summarizeCustomerExports);
// MERCON's own layout, no uploaded format. Body { customerId, startDate?, endDate? }.
router.post('/standard/:source', generateStandardExport);
// What that sheet will hold (columns + first rows), shown before downloading.
router.post('/standard/:source/preview', previewStandardExport);

// Every company on one sheet, for Mercon itself (it shows trip charges). Body { startDate, endDate }.
router.post('/overall/preview', previewOverallTripSheet);
router.post('/overall/generate', generateOverallTripSheet);

router.get('/', listReportTemplates);
router.get('/:id', getReportTemplate);
router.get('/:id/sample', getReportTemplateSample);
router.post('/', uploadSpreadsheet.single('file'), createReportTemplate);
router.patch('/:id', uploadSpreadsheet.single('file'), updateReportTemplate);
router.delete('/:id', deleteReportTemplate);

// Body: { invoiceId } for an invoice's trips (trips formats only), { startDate, endDate }
// for the format's customer over a period, or {} for a rates format.
router.post('/:id/preview', previewReportTemplate);
router.post('/:id/generate', generateReportTemplate);

export default router;
