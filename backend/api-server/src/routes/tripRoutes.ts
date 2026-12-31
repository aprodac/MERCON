import { Router } from 'express';
import {
  getTrips, getTripById, createTrip, updateTripStatus, updateTripEndTime,
  dispatchTrip, replaceDriver, pickupArrive, pickupVerify, deliveryVerify,
  bulkDeleteTrips, bulkUpdateTripStatus, bulkAssignTrips, getUnsettledCompletedTrips, updateTripFinancials, reviewTripCharges,
  logStopDelay, confirmEvidenceTime, confirmTripTimes, dismissTripScreenshots, dismissScreenshotsBulk, bulkImportTrips, updateTripStop, pinStop, updateTripStopsRoute, addExtraStopCharge, getMonthlyTripBoard, shareTripMediaToWhatsApp, sameDayCheck
} from '../controllers/tripController';
import { exportTrips } from '../controllers/tripExportController';
import { getTripTrackingLink, getTripTrackingLinks, trackingLinkBody, trackingLinksBody } from '../controllers/trackingController';
import { idParam, logEntryToStopBody } from '../schemas';
import { autoCheckTripLog, readTripLogEntry, deleteTripPhoto, deleteTripStop, logEntryOffStop, logEntryToStop, moveTripPhoto } from '../controllers/tripLogController';
import { getTripDriverTrail } from '../controllers/driverPhoneController';
import { addPartnerStep, createPartnerLink, getPartnerLink, getPartnerWatch, partnerPhotoUpload, revokePartnerLink } from '../controllers/partnerLinkController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireFeatureEnabled, requireModuleEnabled } from '../middlewares/rbac';
import { validate } from '../middlewares/validate';
import { createTripBody, listQuery, logStopDelayBody, confirmEvidenceTimeBody, confirmTripTimesBody, bulkImportTripsBody, updateTripStopBody, updateTripStopsRouteBody, extraStopChargeBody, pinBody, reviewTripChargesBody, tripStepBackBody, dismissScreenshotsBulkBody, setTripSetDayBody } from '../schemas';
import { repeatTrips, repeatTripsBody } from '../controllers/tripRepeatController';
import { setTripSetDay } from '../controllers/tripSetDayController';
import { correctStopPlace, correctStopPlaceBody, setTripBilling, setTripBillingBody, unassignDriver, rentTruck, rentTruckBody } from '../controllers/tripCorrectionsController';
import { changeTruckBody, changeTruckFrom, getTruckChangeTrips } from '../controllers/tripTruckChangeController';
import { setTripTransitTime, setTripTransitTimeBody } from '../controllers/tripTransitTimeController';
import { getProgressSteps, restoreStepBackPhotosHandler, undoStepBackHandler, stepBack, stepForward } from '../controllers/tripStepBackController';

import { getDriverRecommendations, getVehicleRecommendations } from '../controllers/fleetDispatchController';
import { getTimesToCheck } from '../controllers/documentController';
import { completeNotRecordedBody, completeNotRecordedTrips, getNotRecordedTrips } from '../controllers/notRecordedTripsController';

import { getTripKanakkuHandler, offsetTripKanakkuHandler } from '../controllers/driverKanakkuController';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.get('/recommendations/drivers', getDriverRecommendations);
router.get('/recommendations/vehicles', getVehicleRecommendations);
router.get('/unsettled', getUnsettledCompletedTrips);
// Every driver send still to check (screenshots + our customers' photos) — the Check stop times to-do.
router.get('/times-to-check', getTimesToCheck);
// Third-party trips on the road and when the partner was last heard from (operator to-do).
router.get('/partner-watch', getPartnerWatch);
// Trips from past days the driver never recorded in the app: the office completes them here.
router.get('/not-recorded', getNotRecordedTrips);
router.post('/not-recorded/complete', validate({ body: completeNotRecordedBody }), completeNotRecordedTrips);
// Literal paths first — `/:id` would otherwise capture "monthly" as a trip id.
// A whole month grouped company → day, for the monthly-commitment board.
router.get('/monthly', getMonthlyTripBoard);
router.post('/bulk-delete', bulkDeleteTrips);
router.post('/bulk-update-status', bulkUpdateTripStatus);
router.post('/bulk-assign', bulkAssignTrips);
// Customer tracking links for several trips at once (trip list share).
router.post('/tracking-links', requireFeatureEnabled('trips:tracking-links'), validate({ body: trackingLinksBody }), getTripTrackingLinks);
// Create Trip: does the driver already have a trip that day?
router.post('/same-day-check', sameDayCheck);
router.post('/repeat', validate({ body: repeatTripsBody }), repeatTrips);
router.post('/bulk-import', validate({ body: bulkImportTripsBody }), bulkImportTrips);
// Admin only: Check timestamp's bulk "Mark checked" — several trips' screenshots at once (TestFlight 6 Dec).
router.post('/screenshots/dismiss', authorizeRoles('Admin'), validate({ body: dismissScreenshotsBulkBody }), dismissScreenshotsBulk);


router.get('/', validate({ query: listQuery }), getTrips);
// Dedicated streaming export — must appear before /:id to avoid capture
router.get('/export', exportTrips);
router.post('/', validate({ body: createTripBody }), createTrip);
router.get('/:id', getTripById);
// The driver's trip kanakku: advance given, bata, what the driver spent, balance
router.get('/:id/kanakku', validate({ params: idParam }), getTripKanakkuHandler);
router.post('/:id/kanakku/offset', validate({ params: idParam }), offsetTripKanakkuHandler);
// What the driver was sent for this trip, whether it reached the phone, and what they did.
router.get('/:id/driver-trail', getTripDriverTrail);
router.patch('/:id/status', updateTripStatus);
router.patch('/:id/end-time', updateTripEndTime);
// Undo the driver's progress back to an earlier step (driver tapped ahead by mistake).
router.get('/:id/progress-steps', validate({ params: idParam }), getProgressSteps);
router.post('/:id/step-back', validate({ params: idParam, body: tripStepBackBody }), stepBack);
router.post('/:id/step-back/restore-photos', validate({ params: idParam }), restoreStepBackPhotosHandler);
router.post('/:id/step-back/undo', validate({ params: idParam }), undoStepBackHandler);
// The reverse: move the trip on one step for the driver.
router.post('/:id/step-forward', validate({ params: idParam }), stepForward);
// Trip log (customer-app trips): make a driver's log entry a stop, or add it to one.
router.post('/:id/log/:entry/stop', validate({ body: logEntryToStopBody }), logEntryToStop);
router.delete('/:id/log/:entry/stop', logEntryOffStop);
router.post('/:id/log/auto-check', autoCheckTripLog);
router.post('/:id/log/:entry/read', readTripLogEntry);
// A driver's photo / screenshot sent by mistake → Recently deleted.
router.delete('/:id/photos/:docId', deleteTripPhoto);
// …or sent at the wrong stop → move it to the right one.
router.patch('/:id/photos/:docId', moveTripPhoto);
router.patch('/:id/financials', updateTripFinancials);
// Move a monthly trip to another day's set, or back to automatic (null).
router.patch('/:id/set-day', validate({ body: setTripSetDayBody }), setTripSetDay);
router.patch('/:id/billing', validate({ body: setTripBillingBody }), setTripBilling);
router.patch('/:id/stops/:stopId/place', validate({ body: correctStopPlaceBody }), correctStopPlace);
router.post('/:id/unassign-driver', unassignDriver);
router.post('/:id/rented-truck', validate({ body: rentTruckBody }), rentTruck);
// Correct a leg's transit time, also on a delivered trip (TestFlight 20 Dec, TRP-0608).
router.patch('/:id/transit-time', validate({ body: setTripTransitTimeBody }), setTripTransitTime);
router.post('/:id/charge-review', validate({ body: reviewTripChargesBody }), reviewTripCharges);

// Phase 1: Dispatch & Assignment
router.post('/:id/dispatch', dispatchTrip);
// Another truck, also on the driver's trips just before this one ("From which trip?").
router.get('/:id/truck-change', getTruckChangeTrips);
router.post('/:id/truck-change', validate({ body: changeTruckBody }), changeTruckFrom);
router.post('/:id/replace-driver', replaceDriver);

// Why a stop ran late — operator-filled, drivers never see this.
router.patch('/:id/stops/:stopId/delay', validate({ body: logStopDelayBody }), logStopDelay);

// Confirm/correct the real time an EXTERNAL_APP evidence screenshot happened
// at. No frozen-trip restriction — see confirmEvidenceTime's own comment.
router.patch('/:id/stops/:stopId/confirm-time', validate({ body: confirmEvidenceTimeBody }), confirmEvidenceTime);
// Same, for every stop of the trip at once (customer apps show all stops on one screen).
router.patch('/:id/confirm-times', validate({ body: confirmTripTimesBody }), confirmTripTimes);
// Admin only: clear a trip's screenshots stuck "to check" (TestFlight 14 Nov).
router.post('/:id/screenshots/dismiss', authorizeRoles('Admin'), dismissTripScreenshots);

// Third-party trips: the partner driver's one-trip link, and the office adding their update by hand.
router.get('/:id/partner-link', validate({ params: idParam }), getPartnerLink);
router.post('/:id/partner-link', validate({ params: idParam }), createPartnerLink);
router.delete('/:id/partner-link', validate({ params: idParam }), revokePartnerLink);
router.post('/:id/partner-step', validate({ params: idParam }), partnerPhotoUpload.single('file'), addPartnerStep);

router.put('/:id/stops', validate({ body: updateTripStopsRouteBody }), updateTripStopsRoute);
// After adding a stop to an existing trip: optional extra-stop charge (TripCharge) and driver payout raise.
router.post('/:id/extra-stop', validate({ body: extraStopChargeBody }), addExtraStopCharge);

// Correct where a stop is (label, address, lane endpoint, pin). Allowed while
// the trip is still running — a wrong address is exactly what needs fixing
// mid-trip — and refused once it's completed, invoiced or cancelled.
router.patch('/:id/stops/:stopId', validate({ body: updateTripStopBody }), updateTripStop);
// Remove a stop with no photo on it, reached or not (a duplicate the driver added).
router.delete('/:id/stops/:stopId', deleteTripStop);
// Pin a stop exactly (and its customer location + other open trips going there).
router.post('/:id/stops/:stopId/pin', validate({ body: pinBody }), pinStop);

// Phase 2: Driver Workflow
router.post('/:id/pickup/arrive', pickupArrive);
router.post('/:id/pickup/verify', pickupVerify);
router.post('/:id/delivery/verify', deliveryVerify);

// Phase 3: Operator WhatsApp Media Dispatch
router.post('/:id/share-whatsapp', shareTripMediaToWhatsApp);
// The customer tracking link for this trip (created on first ask; renew issues a new one).
router.post('/:id/tracking-link', requireFeatureEnabled('trips:tracking-links'), validate({ params: idParam, body: trackingLinkBody }), getTripTrackingLink);

export default router;

