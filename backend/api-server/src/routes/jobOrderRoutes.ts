import { Router } from 'express';
import { z } from 'zod';
import {
  addJobOrderWork,
  addWorkBody,
  crewBody,
  getCrewOptions,
  setWorkCrew,
  assignJobOrderTrips,
  assignTripsBody,
  cancelJobOrder,
  cancelJobOrderBody,
  checkAssignmentsBody,
  checkJobOrderAssignments,
  confirmJobOrder,
  createJobOrder,
  createJobOrderBody,
  duplicateJobOrder,
  getJobOrder,
  getJobOrderSuggestions,
  invoiceJobOrder,
  invoiceJobOrderBody,
  lineQuantityBody,
  listJobOrders,
  listJobOrdersQuery,
  updateJobOrder,
  updateJobOrderBody,
  updateJobOrderLineQuantity,
  updateJobOrderWork,
  suggestionsQuery,
  workUpdateBody,
} from '../controllers/jobOrderController';
import {
  catalogueQuery,
  createService,
  createStarterCatalogue,
  createType,
  deleteService,
  deleteType,
  getCatalogue,
  serviceBody,
  serviceUpdateBody,
  typeBody,
  typeUpdateBody,
  updateService,
  updateType,
} from '../controllers/jobServiceController';
import { dayParams, getTimesheets, saveTimesheetDay, signBody, signTimesheetDay, timesheetDayBody, unsignBody, unsignTimesheetDay } from '../controllers/jobOrderTimesheetController';
import { billJobOrderPartners, billPartnersBody } from '../controllers/jobOrderPartnerBillController';
import { getWorkBoard, workBoardQuery } from '../controllers/jobOrderWorkController';
import { boardQuery, getBoard } from '../controllers/jobOrderBoardController';
import { createRate, deleteRate, listRates, rateBody, rateUpdateBody, ratesQuery, updateRate } from '../controllers/jobServiceRateController';
import { acceptQuote, createQuote, deleteQuote, getQuote, listQuotes, orderFromQuote, quoteBody, quotePdf, quotesQuery, rejectBody, rejectQuote, reopenQuote, sendQuote, updateQuote } from '../controllers/serviceQuoteController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';

// Job orders — opt-in module (off on Mercon), Admin + Operator only.
const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('job-orders'));

const lineParams = z.object({ id: z.string().min(1).max(64), lineId: z.string().uuid() });
const workParams = z.object({ id: z.string().min(1).max(64), workId: z.string().uuid() });

// Service catalogue (before /:id so "catalogue" isn't read as an order number)
const idParam = z.object({ id: z.string().uuid() });
router.get('/catalogue', validate({ query: catalogueQuery }), getCatalogue);
router.post('/catalogue/starter', createStarterCatalogue);
router.post('/catalogue/services', validate({ body: serviceBody }), createService);
router.patch('/catalogue/services/:id', validate({ params: idParam, body: serviceUpdateBody }), updateService);
router.delete('/catalogue/services/:id', validate({ params: idParam }), deleteService);
router.post('/catalogue/services/:id/types', validate({ params: idParam, body: typeBody }), createType);
router.patch('/catalogue/types/:id', validate({ params: idParam, body: typeUpdateBody }), updateType);
router.delete('/catalogue/types/:id', validate({ params: idParam }), deleteType);
// Customers' agreed rates for equipment and manpower types (before /:id).
router.get('/rates', validate({ query: ratesQuery }), listRates);
router.post('/rates', validate({ body: rateBody }), createRate);
router.patch('/rates/:id', validate({ params: idParam, body: rateUpdateBody }), updateRate);
router.delete('/rates/:id', validate({ params: idParam }), deleteRate);
// Service quotes: several services for a customer, as a PDF; accepted → a draft job order (before /:id).
const quoteParam = z.object({ id: z.string().min(1).max(64) });
router.get('/quotes', validate({ query: quotesQuery }), listQuotes);
router.post('/quotes', validate({ body: quoteBody }), createQuote);
router.get('/quotes/:id', validate({ params: quoteParam }), getQuote);
router.get('/quotes/:id/pdf', validate({ params: quoteParam }), quotePdf);
router.put('/quotes/:id', validate({ params: quoteParam, body: quoteBody }), updateQuote);
router.post('/quotes/:id/send', validate({ params: quoteParam }), sendQuote);
router.post('/quotes/:id/accept', validate({ params: quoteParam }), acceptQuote);
router.post('/quotes/:id/reject', validate({ params: quoteParam, body: rejectBody }), rejectQuote);
router.post('/quotes/:id/reopen', validate({ params: quoteParam }), reopenQuote);
router.post('/quotes/:id/order', validate({ params: quoteParam }), orderFromQuote);
router.delete('/quotes/:id', validate({ params: quoteParam }), deleteQuote);

router.get('/', validate({ query: listJobOrdersQuery }), listJobOrders);
router.get('/suggestions', validate({ query: suggestionsQuery }), getJobOrderSuggestions);
// Machines and crews by day (Home's Working today, the planning board) — before /:id.
router.get('/work', validate({ query: workBoardQuery }), getWorkBoard);
// The planning board: trucks, drivers, machines, workers by day (before /:id).
router.get('/board', validate({ query: boardQuery }), getBoard);
router.post('/check-assignments', validate({ body: checkAssignmentsBody }), checkJobOrderAssignments);
router.post('/', validate({ body: createJobOrderBody }), createJobOrder);
router.get('/:id', getJobOrder);
router.patch('/:id', validate({ body: updateJobOrderBody }), updateJobOrder);
router.post('/:id/confirm', confirmJobOrder);
router.post('/:id/cancel', validate({ body: cancelJobOrderBody }), cancelJobOrder);
router.patch('/:id/lines/:lineId', validate({ params: lineParams, body: lineQuantityBody }), updateJobOrderLineQuantity);
router.post('/:id/lines/:lineId/work', validate({ params: lineParams, body: addWorkBody }), addJobOrderWork);
router.patch('/:id/work/:workId', validate({ params: workParams, body: workUpdateBody }), updateJobOrderWork);
router.get('/:id/work/:workId/crew-options', validate({ params: workParams }), getCrewOptions);
router.put('/:id/work/:workId/crew', validate({ params: workParams, body: crewBody }), setWorkCrew);
router.post('/:id/bill-partners', validate({ body: billPartnersBody }), billJobOrderPartners);
router.get('/:id/work/:workId/timesheets', validate({ params: workParams }), getTimesheets);
router.put('/:id/work/:workId/timesheets/:day', validate({ params: dayParams, body: timesheetDayBody }), saveTimesheetDay);
router.post('/:id/work/:workId/timesheets/:day/sign', validate({ params: dayParams, body: signBody }), signTimesheetDay);
router.delete('/:id/work/:workId/timesheets/:day/sign', validate({ params: dayParams, body: unsignBody }), unsignTimesheetDay);
router.post('/:id/duplicate', duplicateJobOrder);
router.post('/:id/assign', validate({ body: assignTripsBody }), assignJobOrderTrips);
router.post('/:id/invoice', validate({ body: invoiceJobOrderBody }), invoiceJobOrder);

export default router;
