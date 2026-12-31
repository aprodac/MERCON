import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { TripStatus, DocType } from '@prisma/client';
import { isOfferedToDriver, orderDriverOffers } from '../services/notRecordedTrips';
import { isValidTransition, markOnTrip, completeTripAndInvoice, driverEndTimeProblem, stampStopTransition, stampWorkflowTransition, resolveIncomingWorkflowState, stampIntermediateStopVisit, resolveAuthoritativeActiveStop, type DelayDetection } from '../services/tripLifecycle';
import { buildTripRouteTimeline, getLegEndpoints } from '../services/tripRouteTimeline';
import { notifyOperatorsOfDelay } from './notificationController';
import { recordDriverActivity } from '../services/driverPhone/activity';
import { notifyStaffOfTripPhoto, notifyStaffOfTripStatus } from '../services/staffAlerts/notify';
import { publicBaseUrl } from './operatorInboxController';
import { getDrivingRoute, RoutingUnavailableError } from '../services/routing/routeProvider';
import { compressUploadedImage } from '../services/imageCompressor';
import { queueVideoCompression } from '../services/media/videoCompressor';
import { queueTripLogRead } from '../services/tripLogRead';
import { calculateBackendTripFinancials } from '../utils/tripFinancials';
import { splitDelayReason } from '../utils/delayReason';
import { isUuid } from '../utils/uuid';
import { deliveryPunctuality, historyFinishedAt } from '../services/driverPerformance';
import { loadDriverChargeMonths } from '../services/driverPayouts';
import { canResumeTripLog, countLogSends, knockedOffTripLog, runsAsTripLog, stopPhotosAsSends } from '../services/tripLogState';
import { isDelayReport } from '../services/timesToCheck';
import { TRIP_LOG_OPERATION, TRIP_LOG_STATE, TRIP_LOG_UNDO_MINUTES, canUndoTripLogEntry, tripLogEntries, usesTripLog } from '@mercon/shared-types';
import { DAY_QUEUE_STATUSES, deploymentTimezone, findTripAhead, findTripOnTheRoad, isOnTheRoad, isWaitingToStart, tripAheadIn, tripLogFinishAllowed, tripLogFinishProblem, tripWaitingError } from '../services/sameDayTrips';

/**
 * Everything the driver's app needs about a trip, in one shape.
 *
 * Defined once because every endpoint here returns a trip and they used to
 * each build their own include — some with `stops: true`, which returns the
 * stop's columns but not its Location, so which endpoint the app happened to
 * call decided whether the driver saw a route or a pair of coordinates.
 *
 * Stops carry both halves of "where": `location` is the lane endpoint
 * ("Jeddah"), while location_name/location_address/lat/lng are the exact yard
 * inside it that the driver actually drives to.
 */
export const tripInclude = {
  customer: true,
  // Explicit select, never `vehicle: true`: Vehicle.image_url can hold a
  // base64 data-URL photo (2.5 MB on dev), and it was sent with every trip —
  // an 18-trip history came to ~44 MB and made the driver app crawl. The app
  // only shows the plate; these are the fields a driver-facing trip needs.
  vehicle: {
    select: {
      id: true,
      ref_id: true,
      plate_number: true,
      asset_type: true,
      status: true,
      capacity_kg: true,
      trailer_number: true,
      trailer_type: true,
      trailer_capacity_kg: true,
    },
  },
  quotation: {
    select: {
      id: true,
      name: true,
      line_type: true,
      operation_type: true,
      rate: true,
      driver_payout: true,
      stops: {
        orderBy: { sequence: 'asc' as const },
        include: { location: { select: { id: true, name: true, address: true, code: true } } },
      },
    },
  },
  stops: {
    where: { deletedAt: null },
    orderBy: { stop_sequence: 'asc' as const },
    include: { location: { select: { id: true, name: true, address: true, code: true } } },
  },
  subcontract: true,
  // Job orders (Linaul): which order this trip belongs to, shown on the driver's trip card.
  jobOrderLine: { select: { line_no: true, quantity: true, order: { select: { ref_id: true } } } },
};

const formatMobileTrip = (trip: any) => {
  if (!trip) return trip;
  // Single source of truth for driver payout — calculateBackendTripFinancials
  // is the same function tripController.ts (web dashboard) uses, so the
  // driver app can never disagree with the dashboard about what a trip pays.
  const fin = calculateBackendTripFinancials(trip);
  return {
    ...trip,
    driver_payout: fin.primaryDriverPayout,
    driver_charge: fin.primaryDriverPayout,
    trip_charges: fin.primaryDriverPayout,
    co_driver_payout: fin.coDriverPayout,
    // Server-computed once, from the same function the web dashboard uses —
    // the app should render this directly instead of re-deriving its own
    // route timeline from raw stops.
    route_timeline: buildTripRouteTimeline(trip),
    job_order_ref: trip.jobOrderLine?.order?.ref_id ?? null,
  };
};

export const attachTripDocuments = async (trip: any) => {
  if (!trip) return trip;
  let docs: any[] = [];
  try {
    docs = await prisma.document.findMany({
      where: { entity_type: 'Trip', entity_id: trip.id, deletedAt: null },
      select: {
        id: true,
        doc_type: true,
        file_url: true,
        mime_type: true,
        createdAt: true,
        ai_extracted_json: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  } catch (e) {
    logger.warn({ err: e }, 'Failed to attach trip documents:');
  }
  // Knocked off the trip log by the office: the app still opens it there (services/tripLogState).
  const driver_workflow_state = (await knockedOffTripLog(prisma, trip).catch(() => false)) ? TRIP_LOG_STATE : trip.driver_workflow_state;
  if (driver_workflow_state === TRIP_LOG_STATE) docs = stopPhotosAsSends(docs);
  const authoritative_active_stop = resolveAuthoritativeActiveStop(
    trip.stops,
    driver_workflow_state,
    trip.status,
  );
  return formatMobileTrip({ ...trip, driver_workflow_state, documents: docs, authoritative_active_stop });
};

export const getCurrentTrip = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  const include = tripInclude;

  try {
    // 1. Prefer a trip on the road. A Delayed trip that was never started is
    // only late to start: it waits in the queue below like a Scheduled one, so
    // Home shows the trip the driver is allowed to start (#9570).
    const active = await prisma.trip.findMany({
      where: {
        driverId,
        deletedAt: null,
        status: {
          in: [TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed]
        },
        // NOT { state: 'COMPLETED' } alone drops rows where the state is NULL
        // (SQL: NULL = 'COMPLETED' is unknown), i.e. every trip the office
        // started before the driver touched it — the driver saw "No active trip".
        OR: [
          { driver_workflow_state: null },
          { driver_workflow_state: { not: 'COMPLETED' } }
        ]
      },
      select: { id: true, status: true, actual_start: true, driver_workflow_state: true },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
    const onRoad = active.find(isOnTheRoad);
    let trip = onRoad ? await prisma.trip.findUnique({ where: { id: onRoad.id }, include }) : null;

    // 2. Otherwise the next upcoming trip that is assigned (Scheduled or Draft):
    // the earliest day, and on a day with two trips the one created first —
    // the later one waits until it is done (services/sameDayTrips).
    if (!trip) {
      const upcoming = await prisma.trip.findMany({
        where: {
          driverId,
          deletedAt: null,
          status: { in: [TripStatus.Scheduled, TripStatus.Draft, TripStatus.Delayed] },
          OR: [
            { driver_workflow_state: null },
            { driver_workflow_state: { not: 'COMPLETED' } }
          ]
        },
        select: { id: true, status: true, actual_start: true, driver_workflow_state: true, planned_start: true, planned_end: true, createdAt: true, stops: { where: { deletedAt: null }, select: { actual_arrival: true, actual_departure: true } } },
        orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }],
        // Room for old trips the office hasn't settled yet, which are filtered out below.
        take: 200,
      });
      const tz = await deploymentTimezone();
      // A trip from a past day the driver never started is the office's to settle
      // (Not recorded, services/notRecordedTrips) — not today's trip for the driver.
      // One with a stop time is kept: the truck is on it, the driver only never tapped Start.
      const waiting = upcoming.filter((t) => (t.status !== TripStatus.Delayed || isWaitingToStart(t)) && isOfferedToDriver(t));
      const first = orderDriverOffers(waiting, tz)[0];
      trip = first ? await prisma.trip.findUnique({ where: { id: first.id }, include }) : null;
    }

    res.json({ success: true, data: trip ? await attachTripDocuments(trip) : null });
  } catch (error) {
    logger.error({ err: error }, 'getCurrentTrip error:');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/**
 * Past trips for the logged-in driver: finished, invoiced, or cancelled,
 * newest first by when they ended (`finished_at`). Supports ?limit (default
 * 30, max 100). Each trip also carries `punctuality` (on_time / late / null).
 *
 * Sorting by actual_end alone put every cancelled trip (no actual_end) above
 * the completed ones, whatever their dates.
 */
export const getTripHistory = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  const parsedLimit = parseInt(String(req.query.limit ?? ''), 10);
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 30;

  try {
    const where = {
      driverId,
      deletedAt: null,
      status: { in: [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled] },
    };
    // Order by the finish time first (four small columns), then load only the page.
    const keys = await prisma.trip.findMany({
      where,
      select: { id: true, status: true, actual_end: true, updatedAt: true },
    });
    const finishedAt = new Map(keys.map((k) => [k.id, historyFinishedAt(k)]));
    const pageIds = keys
      .sort((a, b) => finishedAt.get(b.id)!.getTime() - finishedAt.get(a.id)!.getTime())
      .slice(0, limit)
      .map((k) => k.id);

    const trips = await prisma.trip.findMany({ where: { id: { in: pageIds } }, include: tripInclude });
    const byId = new Map(trips.map((t) => [t.id, t]));

    res.json({
      success: true,
      data: pageIds
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((t: any) => ({
          ...formatMobileTrip(t),
          finished_at: finishedAt.get(t.id)!.toISOString(),
          punctuality: t.status === TripStatus.Cancelled ? null : deliveryPunctuality(t.stops, undefined, t),
        })),
    });
  } catch (error) {
    logger.error({ err: error }, 'getTripHistory error:');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/** Scheduled/upcoming trips for the logged-in driver. */
export const getScheduledTrips = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  try {
    const trips = await prisma.trip.findMany({
      where: {
        driverId,
        deletedAt: null,
        // Delayed: late to start but not started yet — still upcoming (#9570).
        status: { in: [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Delayed] },
        OR: [
          { driver_workflow_state: null },
          { driver_workflow_state: { not: 'COMPLETED' } }
        ]
      },
      include: tripInclude,
      orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }],
      // Room for old trips the office hasn't settled yet, which are filtered out below.
      take: 100,
    }).then(async (rows) => {
      const tz = await deploymentTimezone();
      // Past-day trips never started are left to the office (Not recorded).
      return orderDriverOffers(rows.filter((t) => (t.status !== TripStatus.Delayed || isWaitingToStart(t)) && isOfferedToDriver(t)), tz).slice(0, 20);
    });

    // Two trips on one day: the one created first comes first, and the later
    // one says which trip it waits for.
    const tz = await deploymentTimezone();
    const open = await prisma.trip.findMany({
      where: { driverId, deletedAt: null, status: { in: DAY_QUEUE_STATUSES } },
      select: { id: true, ref_id: true, status: true, planned_start: true, createdAt: true },
    });
    res.json({
      success: true,
      data: trips.map((t) => {
        const ahead = tripAheadIn(t, open, tz);
        return { ...formatMobileTrip(t), waiting_for: ahead ? { id: ahead.id, ref_id: ahead.ref_id } : null };
      }),
    });
  } catch (error) {
    logger.error({ err: error }, 'getScheduledTrips error:');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/** Fetch details for a specific trip by ID for the logged-in driver. */
/** GET /mobile/trips/charges — what the logged-in driver earned, month by month, newest first. */
export const getDriverCharges = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });
  try {
    res.json({ success: true, data: { months: await loadDriverChargeMonths(driverId) } });
  } catch (error) {
    logger.error({ err: error }, 'getDriverCharges error:');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

export const getMobileTripDetails = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  const idStr = String(req.params.id || '');

  try {
    const trip = await prisma.trip.findFirst({
      where: {
        driverId,
        // `id` is a uuid column: comparing it to a ref id ("TRP-0001") is a
        // query error (500), not a miss, so only offer it a real uuid.
        OR: isUuid(idStr) ? [{ id: idStr }, { ref_id: idStr }] : [{ ref_id: idStr }],
        deletedAt: null,
      },
      include: tripInclude,
    });

    if (!trip) {
      return res.status(404).json({ success: false, error: { message: 'Trip not found' } });
    }

    res.json({ success: true, data: await attachTripDocuments(trip) });
  } catch (error) {
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

export const updateTripStatus = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const id = req.params.id as string;
  const { status, driver_workflow_state, reason, completed_stop_id, trip_id: claimedTripId } = req.body;

  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });
  
  if (!Object.values(TripStatus).includes(status)) {
    return res.status(400).json({ success: false, error: { message: 'Invalid status' } });
  }

  try {
    const trip = await prisma.trip.findFirst({
      where: { id, driverId, deletedAt: null }
    });

    if (!trip) {
      return res.status(404).json({ success: false, error: { message: 'Trip not found or not assigned to you' } });
    }
    // Finish on a started trip log always goes through (tripLogFinishAllowed): its status may have
    // drifted to Loading / Scheduled while the driver was on duty.
    // A customer-app trip that never got its Start but already has the driver's screenshots
    // (sent by an app build before the send started it): those sends say it ran.
    const closedForLog: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
    const logSends = status === TripStatus.Completed && trip.driver_workflow_state !== TRIP_LOG_STATE && !closedForLog.includes(trip.status)
      ? (await countLogSends(prisma, id)) || ((await knockedOffTripLog(prisma, trip)) ? 1 : 0)
      : 0;
    const logFinish = status === TripStatus.Completed && (tripLogFinishAllowed(trip) || logSends > 0);
    if (!isValidTransition(trip.status, status) && !logFinish) {
      logger.warn({ driverId, tripId: id, from: trip.status, to: status, workflow: trip.driver_workflow_state }, 'driver status change refused');
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_TRANSITION',
          message: status === TripStatus.Completed
            ? `This trip can't be finished yet (it shows as ${trip.status}). Ask the office to check it.`
            : 'That status change is not allowed from the trip\'s current state',
        },
      });
    }
    // ALLOWED_TRANSITIONS lets an operator reopen a finished trip or restore a
    // cancelled one from the dashboard. A driver never may: a stale or retried
    // request from the app would otherwise put a done trip back on the road.
    const finishedForDriver: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
    if (finishedForDriver.includes(trip.status) && status !== trip.status) {
      return res.status(409).json({ success: false, error: { message: `This trip is already ${trip.status === TripStatus.Cancelled ? 'cancelled' : 'finished'}` } });
    }
    // A second trip on the same day starts only once the driver's earlier one
    // (created first) is finished. A trip Delayed before it started is still waiting (#9570).
    const notStarted = isWaitingToStart(trip);
    if (notStarted && status !== TripStatus.Cancelled) {
      const ahead = await findTripAhead(trip, driverId);
      if (ahead) {
        return res.status(409).json({
          success: false,
          error: { code: 'TRIP_WAITING', message: `Finish ${ahead.ref_id ?? 'your earlier trip today'} first — this trip starts after it.` },
        });
      }
      const onRoad = await findTripOnTheRoad(trip.id, driverId);
      if (onRoad) return res.status(409).json({ success: false, error: tripWaitingError(onRoad) });
    }

    // Finish on a trip-log trip must be for the trip the driver is on.
    if (status === TripStatus.Completed && (usesTripLog(trip) || logSends > 0) && trip.status !== TripStatus.Completed) {
      const problem = tripLogFinishProblem(logSends > 0 ? { ...trip, driver_workflow_state: TRIP_LOG_STATE } : trip, claimedTripId);
      if (problem) {
        logger.warn({ driverId, tripId: id, claimedTripId, problem }, 'trip-log Finish refused');
        return res.status(409).json({ success: false, error: { code: 'WRONG_TRIP', message: 'This is not the trip you are on. Open the trip from Home and finish it there.' } });
      }
    }

    // Completing a trip always goes through the shared helper — this is the
    // path that previously let a driver mark a trip Completed without ever
    // generating its invoice, since only the web dashboard's deliveryVerify
    // did that.
    if (status === TripStatus.Completed) {
      // After a long silence the app asks the driver when the trip ended (TRP-0509: tapped a
      // day late, the duty read 20 h). Only an answer no earlier than the stops already tapped.
      let endedAt: Date | null = null;
      if (req.body?.ended_at != null && trip.status !== TripStatus.Completed) {
        endedAt = new Date(String(req.body.ended_at));
        const stops = await prisma.tripStop.findMany({ where: { tripId: id, deletedAt: null }, select: { actual_arrival: true, actual_departure: true } });
        const problem = driverEndTimeProblem(trip, stops, endedAt);
        if (problem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: problem } });
      }
      const updatedTrip = await prisma.$transaction(async (tx) => {
        await stampWorkflowTransition(tx, id, driver_workflow_state ?? 'COMPLETED');
        // The final stop's departure was just stamped "now": it moves back to the chosen end.
        const ut = await completeTripAndInvoice(tx, id, null, endedAt, endedAt ? 'move' : null);
        return tx.trip.update({
          where: { id: ut.id },
          data: {
            driver_workflow_state: driver_workflow_state ?? 'COMPLETED',
          },
        });
      });
      const full = await prisma.trip.findUnique({
        where: { id: updatedTrip.id },
        include: tripInclude,
      });
      void recordDriverActivity(driverId, 'TripStatusChanged', {
        tripId: id,
        metadata: { from: trip.status, to: status, workflow: driver_workflow_state ?? 'COMPLETED', ...(endedAt ? { endedAtChosen: endedAt.toISOString() } : {}) },
      });
      void notifyStaffOfTripStatus(driverId, id, {
        fromStatus: trip.status,
        toStatus: status,
        fromWorkflow: trip.driver_workflow_state,
        toWorkflow: driver_workflow_state ?? 'COMPLETED',
      }, publicBaseUrl(req));
      return res.json({ success: true, data: await attachTripDocuments(full) });
    }

    // This is the path the driver's app actually takes — including the GPS
    // geofence auto-arrival. It previously moved the trip's status without
    // recording anything on the stop, so a driver arriving through the app
    // left no arrival time at all and the trip was invisible to the delay
    // report. Wrapped in a transaction so status and clock cannot diverge.
    // Driver-app builds up to now send a delay's reason in the workflow-state
    // slot (`updateStatus(id, 'Delayed', reason)`), so the reason was saved as
    // the trip's workflow state and lost as a reason. Workflow states are
    // UPPER_SNAKE_CASE; on a Delayed update anything else is the reason.
    const split = splitDelayReason(status, driver_workflow_state, reason);
    const { delayReason } = split;

    let delay: DelayDetection | null = null;
    let workflowState = split.workflowState;
    const updatedTrip = await prisma.$transaction(async (tx) => {
      if (workflowState) workflowState = await resolveIncomingWorkflowState(tx, id, workflowState);
      if (typeof completed_stop_id === 'string' && completed_stop_id) {
        await stampIntermediateStopVisit(tx, id, completed_stop_id);
      }
      if (workflowState) {
        await stampWorkflowTransition(tx, id, workflowState);
      }
      delay = await stampStopTransition(tx, id, status as TripStatus);
      // The reason goes on the stop the driver is heading for — the same place
      // system-detected delays are recorded, so every screen reads it from one field.
      if (delayReason) {
        const headingTo = await tx.tripStop.findFirst({
          where: { tripId: id, deletedAt: null, actual_arrival: null },
          orderBy: { stop_sequence: 'asc' },
          select: { id: true },
        });
        if (headingTo) {
          await tx.tripStop.update({
            where: { id: headingTo.id },
            data: { delay_note: delayReason, delay_logged_at: new Date() },
          });
        }
      }
      // Loading / under way: the driver and truck are on the road now.
      if (status === TripStatus.Loading || status === TripStatus.InTransit || status === TripStatus.Delayed) {
        await markOnTrip(tx, trip);
      }
      return tx.trip.update({
        where: { id },
        data: {
          // Start Trip sends "Scheduled"; a trip the office already sees as
          // Delayed stays Delayed until the driver reaches the pickup.
          status: trip.status === TripStatus.Delayed && status === TripStatus.Scheduled ? TripStatus.Delayed : status,
          driver_workflow_state: workflowState !== undefined ? workflowState : undefined,
          actual_start: status === TripStatus.InTransit && !trip.actual_start ? new Date() : undefined,
        },
        include: tripInclude
      });
    });

    // A late arrival/departure already alerts staff (and says where); a second
    // "arrived at …" push for the same moment would only repeat it.
    if (delay) await notifyOperatorsOfDelay(delay);
    else {
      void notifyStaffOfTripStatus(driverId, id, {
        fromStatus: trip.status,
        toStatus: updatedTrip.status,
        fromWorkflow: trip.driver_workflow_state,
        toWorkflow: workflowState,
        completedStopId: typeof completed_stop_id === 'string' ? completed_stop_id : null,
        delayReason: delayReason ?? null,
      }, publicBaseUrl(req));
    }

    void recordDriverActivity(driverId, 'TripStatusChanged', {
      tripId: id,
      metadata: { from: trip.status, to: status, workflow: workflowState ?? null },
    });

    res.json({ success: true, data: await attachTripDocuments(updatedTrip) });
  } catch (error: any) {
    // The return leg cannot start before the outbound delivery — a rule the
    // driver broke, not a server fault.
    if (String(error?.message).startsWith('OUTBOUND_DELIVERY_NOT_COMPLETED')) {
      return res.status(409).json({ success: false, error: { message: 'Finish the first delivery before starting the return trip' } });
    }
    logger.error({ err: error }, 'updateTripStatus error:');
    res.status(500).json({ success: false, error: { message: error?.message || 'Failed to update trip status' } });
  }
};

export function resolveTripPhotoStopId(
  trip: { stops?: Array<{ id: string; leg_index?: number | null; stop_sequence: number; stop_type?: string | null }> | null },
  stopIdInput?: string | null
): string | undefined {
  if (!stopIdInput || typeof stopIdInput !== 'string') return undefined;
  const rawId = stopIdInput.trim();
  if (!rawId) return undefined;

  const validStops = trip.stops || [];

  // 1. Direct match on active TripStop ID of THIS trip
  const directMatch = validStops.find((s) => s.id === rawId);
  if (directMatch) return directMatch.id;

  // 2. Legacy timeline ID match: outbound-stop-N or return-stop-N
  const match = rawId.match(/^(outbound|return)-stop-(\d+)$/);
  if (match) {
    const legIndex = match[1] === 'return' ? 1 : 0;
    const intermediateIdx = parseInt(match[2], 10);
    const endpoints = getLegEndpoints(trip as any, legIndex);
    const targetIntermediate = endpoints.intermediates[intermediateIdx];
    if (targetIntermediate?.id) {
      return targetIntermediate.id;
    }
  }

  return undefined;
}

/**
 * Upload a trip photo (cargo at pickup, or POD at delivery) and attach it to the
 * trip as a Document. Expects multipart form-data: file field "file" + "kind".
 */
export const uploadTripPhoto = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const id = req.params.id as string;
  const kind = req.body?.kind === 'pod' ? 'pod' : 'cargo';

  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });
  if (!req.file) return res.status(400).json({ success: false, error: { message: 'No photo uploaded' } });

  try {
    const trip = await prisma.trip.findFirst({
      where: { id, driverId, deletedAt: null },
      select: {
        id: true,
        driver_workflow: true,
        stops: {
          where: { deletedAt: null },
          orderBy: { stop_sequence: 'asc' },
          select: { id: true, leg_index: true, stop_sequence: true, stop_type: true },
        },
      },
    });
    if (!trip) return res.status(404).json({ success: false, error: { message: 'Trip not found or not assigned to you' } });

    // Tags evidence from the EXTERNAL_APP workflow so the web dashboard can
    // surface exactly these for operator time confirmation, without also
    // picking up ordinary NATIVE-workflow cargo/POD photos.
    const isExternalAppEvidence = trip.driver_workflow === 'EXTERNAL_APP';

    const { location_lat, location_lng, captured_at, leg_index, operation, stop_id, log_entry, place } = req.body || {};
    // Trip log entry (customer-app trips, shared-types tripLog): a group of
    // screenshots with no stop — the office makes stops from them later.
    const logEntry = operation === TRIP_LOG_OPERATION && typeof log_entry === 'string' && /^[\w-]{6,64}$/.test(log_entry) ? log_entry : null;
    const logPlace = logEntry && typeof place === 'string' && place.trim() ? place.trim().slice(0, 120) : null;
    const notes = (location_lat && location_lng)
      ? `📍 [GPS: ${location_lat}, ${location_lng}] Captured: ${captured_at || new Date().toISOString()}`
      : undefined;

    // A screenshot on a customer-app trip that was never started starts it (TRP-0222, 10–11 Nov:
    // the driver's sends went onto today's trip while yesterday's was still open, so today's never
    // started and its Finish was refused). Refused while another trip is still on the road, with
    // the reason, so nothing lands on a trip the driver isn't on.
    if (logEntry) {
      const full = await prisma.trip.findFirst({ where: { id, driverId, deletedAt: null } });
      const closed: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
      if (full && full.driver_workflow_state !== TRIP_LOG_STATE && !closed.includes(full.status)) {
        const begun = await beginTripLog(full, driverId);
        if ('refused' in begun) {
          fs.promises.unlink(req.file.path).catch(() => undefined);
          logger.warn({ driverId, tripId: id, error: begun.refused.error }, 'trip-log send on a trip not started refused');
          return res.status(begun.refused.status).json({ success: false, error: begun.refused.error });
        }
        logger.info({ driverId, tripId: id, from: full.status }, 'trip log started by its first send');
        void notifyStaffOfTripStatus(driverId, id, {
          fromStatus: full.status,
          toStatus: begun.updated.status,
          fromWorkflow: full.driver_workflow_state,
          toWorkflow: TRIP_LOG_STATE,
        }, publicBaseUrl(req));
      }
    }

    const resolvedStopId = logEntry ? undefined : resolveTripPhotoStopId(trip, stop_id);

    // Compress image to save disk space & mobile data bandwidth
    await compressUploadedImage(req.file.path);

    const userId = (req as any).user?.id;
    const isValidUuid = typeof userId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);

    const isVideo = (req.file.mimetype && req.file.mimetype.startsWith('video/')) ||
      /\.(mp4|mov|webm|avi|mkv|3gp)$/i.test(req.file.originalname) ||
      /\.(mp4|mov|webm|avi|mkv|3gp)$/i.test(req.file.filename);
    const resolvedMime = isVideo
      ? (req.file.mimetype && req.file.mimetype !== 'application/octet-stream' ? req.file.mimetype : 'video/mp4')
      : (req.file.mimetype || 'image/jpeg');

    const document = await prisma.document.create({
      data: {
        entity_type: 'Trip',
        entity_id: id,
        // No dedicated "cargo photo" enum value; POD for delivery, Waybill for pickup cargo.
        doc_type: kind === 'pod' ? DocType.POD : DocType.Waybill,
        file_url: `/uploads/${req.file.filename}`,
        mime_type: resolvedMime,
        ocr_raw_text: notes,
        ai_extracted_json: {
          gps: (location_lat && location_lng) ? { latitude: location_lat, longitude: location_lng, captured_at } : undefined,
          leg_index: leg_index !== undefined ? Number(leg_index) : undefined,
          operation: operation || undefined,
          stop_id: resolvedStopId,
          source: isExternalAppEvidence && !isDelayReport(operation) ? 'external_app_screenshot' : undefined,
          log_entry: logEntry ?? undefined,
          place: logPlace ?? undefined,
        },
        created_by: isValidUuid ? userId : undefined,
      },
    });

    // Phone videos are 20–60 MB; shrink them in the background (keeps the original on failure).
    if (isVideo) queueVideoCompression(document.id, req.file.path);
    // Customer-app trip log: read the stop and times off the screenshot in the background.
    if (logEntry && !isVideo) queueTripLogRead(document.id);

    void recordDriverActivity(driverId, 'PhotoUploaded', {
      tripId: id,
      lat: location_lat,
      lng: location_lng,
      metadata: { kind: isVideo ? 'video' : kind, operation: operation || null, documentId: document.id },
    });
    void notifyStaffOfTripPhoto(driverId, id, { kind, isVideo, operation: operation || null, stopId: resolvedStopId ?? null, documentId: document.id, place: logPlace }, publicBaseUrl(req));

    res.status(201).json({ success: true, data: document });
  } catch (error: any) {
    logger.error({ err: error }, 'uploadTripPhoto error:');
    res.status(500).json({ success: false, error: { message: error?.message || 'Failed to upload photo' } });
  }
};

/**
 * The road route from the driver's current position to the stop they are
 * heading for.
 *
 * The destination is derived here, not accepted from the caller. That is
 * deliberate: an endpoint that routed to arbitrary coordinates would turn
 * MERCON into a free routing proxy for anyone holding a driver token, and the
 * driver app never needed that freedom — it only ever asks for the stop the
 * trip says is next.
 *
 * Which stop that is mirrors the app: a Dispatched trip is still heading to
 * the pickup, anything later is heading to the dropoff.
 */
export const getTripRoute = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const id = req.params.id as string;

  if (!driverId) {
    return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });
  }

  const fromLat = Number(req.query.from_lat);
  const fromLng = Number(req.query.from_lng);
  if (!Number.isFinite(fromLat) || !Number.isFinite(fromLng)) {
    return res.status(400).json({
      success: false,
      error: { message: 'from_lat and from_lng are required' },
    });
  }

  try {
    // Same ownership check every other mobile trip endpoint uses: a trip that
    // is not this driver's is indistinguishable from one that does not exist.
    const trip = await prisma.trip.findFirst({
      where: { id, driverId, deletedAt: null },
      select: {
        status: true,
        stops: {
          select: { stop_sequence: true, stop_type: true, location_lat: true, location_lng: true, actual_arrival: true },
          orderBy: { stop_sequence: 'asc' },
        },
      },
    });

    if (!trip) {
      return res.status(404).json({
        success: false,
        error: { message: 'Trip not found or not assigned to you' },
      });
    }

    const target = trip.stops.find((s) => s.actual_arrival === null);

    if (!target || target.location_lat == null || target.location_lng == null) {
      return res.status(404).json({
        success: false,
        error: { message: 'That stop has no coordinates to route to' },
      });
    }

    // Distinguish invalid coordinates from an unavailable routing provider:
    if (
      (target.location_lat === 0 && target.location_lng === 0) ||
      target.location_lat < -90 || target.location_lat > 90 ||
      target.location_lng < -180 || target.location_lng > 180
    ) {
      return res.status(422).json({
        success: false,
        error: { code: 'INVALID_STOP_COORDINATES', message: 'Destination coordinates are invalid for road routing' },
      });
    }

    const route = await getDrivingRoute(
      { lat: fromLat, lng: fromLng },
      { lat: target.location_lat, lng: target.location_lng },
    );

    return res.json({ success: true, data: route });
  } catch (error) {
    // A routing outage is not a MERCON outage. 503 tells the app to carry on
    // without a drawn route, which is exactly what it did when the old direct
    // OSRM call failed — the driver keeps the map, the marker and the distance.
    if (error instanceof RoutingUnavailableError) {
      return res.status(503).json({
        success: false,
        error: { message: 'Routing is temporarily unavailable' },
      });
    }
    return res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/**
 * Record a driver GPS location update for an active trip.
 * Path: POST /mobile/trips/:id/location
 */
export const recordDriverLocation = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const id = req.params.id as string;

  if (!driverId) {
    return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });
  }

  const { latitude, longitude, speed_kph, heading_deg, accuracy_m, recorded_at } = req.body || {};

  const lat = parseFloat(latitude);
  const lng = parseFloat(longitude);

  if (isNaN(lat) || lat < -90 || lat > 90 || isNaN(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ success: false, error: { message: 'Invalid coordinates' } });
  }

  try {
    const trip = await prisma.trip.findFirst({
      where: { id, driverId, deletedAt: null },
      select: { id: true, status: true, vehicleId: true },
    });

    if (!trip) {
      return res.status(404).json({
        success: false,
        // The app stops sharing location on these two codes (trip moved to another driver / ended).
        error: { code: 'TRIP_NOT_ASSIGNED', message: 'Active trip not found or not assigned to you' },
      });
    }

    const terminalStatuses: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
    if (terminalStatuses.includes(trip.status)) {
      return res.status(400).json({
        success: false,
        error: { code: 'TRIP_CLOSED', message: `Cannot record location for trip in state ${trip.status}` },
      });
    }

    const recordedAt = recorded_at && !isNaN(Date.parse(recorded_at))
      ? new Date(recorded_at)
      : new Date();

    logger.info({
      driverId,
      tripId: trip.id,
      vehicleId: trip.vehicleId,
      lat,
      lng,
      recordedAt: recordedAt.toISOString()
    }, '[LOCATION] Received driver GPS');

    const location = await prisma.tripLocation.create({
      data: {
        tripId: trip.id,
        lat,
        lng,
        speed_kph: speed_kph != null && !isNaN(Number(speed_kph)) ? Number(speed_kph) : null,
        heading: heading_deg != null && !isNaN(Number(heading_deg)) ? Number(heading_deg) : null,
        accuracy_m: accuracy_m != null && !isNaN(Number(accuracy_m)) ? Number(accuracy_m) : null,
        recordedAt,
      },
    });

    try {
      const { io } = require('../index');
      if (io) {
        io.emit('fleet:location_update', {
          tripId: trip.id,
          vehicleId: trip.vehicleId,
          lat,
          lng,
          recordedAt,
        });

        // Also broadcast to the trip's dedicated room for live trip tracking
        const speed = speed_kph != null && !isNaN(Number(speed_kph)) ? Number(speed_kph) : 0;
        const heading = heading_deg != null && !isNaN(Number(heading_deg)) ? Number(heading_deg) : null;
        const accuracy = accuracy_m != null && !isNaN(Number(accuracy_m)) ? Number(accuracy_m) : null;
        const nowIso = new Date().toISOString();

        io.to(`trip:${trip.id}`).emit(`trip:location_update:${trip.id}`, {
          lat,
          lng,
          speed,
          heading,
          accuracy,
          status: null,
          source: 'mobile',
          recordedAt: recordedAt.toISOString(),
          ingestedAt: nowIso,
        });
      }
    } catch {
      // Non-fatal socket broadcast
    }

    return res.json({ success: true, data: location });
  } catch (error: any) {
    logger.error({ err: error }, 'recordDriverLocation error:');
    return res.status(500).json({ success: false, error: { message: error?.message || 'Failed to record driver location' } });
  }
};

/**
 * Start a customer-app trip as a trip log (shared-types tripLog): the driver
 * then only sends screenshots, as often as the trip needs. No stop is stamped
 * here — the stops aren't known yet; the office builds them from the log.
 */
/** A trip-log trip planned further ahead than this asks the driver to confirm before it starts. */
const EARLY_START_MS = 3 * 60 * 60 * 1000;

/**
 * Put a trip on the road as a trip log for its driver (the core of Start). Only a
 * trip not started yet waits for an earlier one; one the office already moved on
 * (Loading / In transit) just switches to the trip log, keeping its stop times.
 */
async function beginTripLog(
  trip: Awaited<ReturnType<typeof prisma.trip.findFirst>> & {},
  driverId: string,
): Promise<{ refused: { status: number; error: { code?: string; message: string } } } | { updated: any }> {
  // Already on the road (the office marked the arrival or loading first — TRP-0092, 29 Oct:
  // "Loading" was refused as "already finished"): it just switches to the trip log, keeping
  // the stop times the office set. Only a trip not started yet waits for an earlier one.
  // A trip Delayed before it was started is still waiting too (#9570).
  const waiting = trip.status === TripStatus.Draft || trip.status === TripStatus.Scheduled || isWaitingToStart(trip);
  const ahead = waiting ? await findTripAhead(trip, driverId) : null;
  if (ahead) {
    return { refused: { status: 409, error: { code: 'TRIP_WAITING', message: `Finish ${ahead.ref_id ?? 'your earlier trip today'} first — this trip starts after it.` } } };
  }
  const onRoad = await findTripOnTheRoad(trip.id, driverId);
  if (onRoad) return { refused: { status: 409, error: tripWaitingError(onRoad) } };

  const updated = await prisma.$transaction(async (tx) => {
    await markOnTrip(tx, trip);
    // The truck already left the first stop (its GPS): the trip started then, not at this tap.
    const first = trip.actual_start ? null : await tx.tripStop.findFirst({
      where: { tripId: trip.id, deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { actual_departure: true },
    });
    return tx.trip.update({
      where: { id: trip.id },
      data: {
        // A trip the office already sees as late stays Delayed.
        status: trip.status === TripStatus.Delayed ? TripStatus.Delayed : TripStatus.InTransit,
        driver_workflow_state: TRIP_LOG_STATE,
        actual_start: trip.actual_start ?? first?.actual_departure ?? new Date(),
      },
      include: tripInclude,
    });
  });
  return { updated };
}

/**
 * Before the driver's Arrived or a screenshot is put on its stop: a trip they ran
 * as a trip log that lost that state (the office took it back, or an older "Go back" / "Next step")
 * is put back on the trip log. Refused, with the reason, while another trip is still on the road.
 * Null: nothing in the way (whether it can go on is the caller's own check).
 */
export async function resumeTripLog(tripId: string, driverId: string): Promise<{ status: number; error: { code?: string; message: string } } | null> {
  const trip = await prisma.trip.findFirst({ where: { id: tripId, driverId, deletedAt: null } });
  if (!trip || !(await canResumeTripLog(prisma, trip))) return null;
  const begun = await beginTripLog(trip, driverId);
  if ('refused' in begun) return begun.refused;
  logger.info({ driverId, tripId, from: trip.driver_workflow_state }, 'trip put back on the trip log');
  return null;
}

export const startTripLog = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const id = req.params.id as string;
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  try {
    const trip = await prisma.trip.findFirst({ where: { id, driverId, deletedAt: null } });
    if (!trip) return res.status(404).json({ success: false, error: { message: 'Trip not found or not assigned to you' } });
    if (trip.driver_workflow_state === TRIP_LOG_STATE) {
      const full = await prisma.trip.findUnique({ where: { id }, include: tripInclude });
      return res.json({ success: true, data: await attachTripDocuments(full) });
    }
    if (!(await runsAsTripLog(prisma, trip))) {
      return res.status(409).json({ success: false, error: { code: 'NOT_TRIP_LOG', message: 'This trip uses the step-by-step screens' } });
    }
    const finished: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
    if (finished.includes(trip.status)) {
      return res.status(409).json({ success: false, error: { message: `This trip is already ${trip.status === TripStatus.Cancelled ? 'cancelled' : 'finished'}` } });
    }
    // Not started yet and planned more than 3 h ahead: only when the driver confirms (TestFlight 30 Oct,
    // TRP-0095: a 14:00 trip showed "on the road" in the morning — Start had no check). Older app builds
    // don't send the confirmation, so they get the message instead of starting the trip early.
    const plannedStart = trip.planned_start?.getTime();
    if (
      (trip.status === TripStatus.Draft || trip.status === TripStatus.Scheduled) &&
      plannedStart && plannedStart - Date.now() > EARLY_START_MS && req.body?.confirm_early !== true
    ) {
      return res.status(409).json({
        success: false,
        error: { code: 'TRIP_EARLY', message: 'This trip is planned for later. Start it closer to its time — or confirm to start it now.', planned_start: trip.planned_start },
      });
    }
    const begun = await beginTripLog(trip, driverId);
    if ('refused' in begun) return res.status(begun.refused.status).json({ success: false, error: begun.refused.error });
    const updated = begun.updated;

    void notifyStaffOfTripStatus(driverId, id, {
      fromStatus: trip.status,
      toStatus: updated.status,
      fromWorkflow: trip.driver_workflow_state,
      toWorkflow: TRIP_LOG_STATE,
    }, publicBaseUrl(req));
    void recordDriverActivity(driverId, 'TripStatusChanged', {
      tripId: id,
      metadata: { from: trip.status, to: updated.status, workflow: TRIP_LOG_STATE },
    });
    res.json({ success: true, data: await attachTripDocuments(updated) });
  } catch (error: any) {
    logger.error({ err: error }, 'startTripLog error:');
    res.status(500).json({ success: false, error: { message: 'Failed to start the trip' } });
  }
};

/** Take back a trip log entry sent by mistake — only shortly after sending, and only before the office used it. */
export const undoTripLogEntry = async (req: Request, res: Response) => {
  const driverId = (req as any).user?.driver_id;
  const { id, entry } = req.params as { id: string; entry: string };
  if (!driverId) return res.status(403).json({ success: false, error: { message: 'Driver not authenticated' } });

  try {
    const trip = await prisma.trip.findFirst({ where: { id, driverId, deletedAt: null }, select: { id: true, status: true } });
    if (!trip) return res.status(404).json({ success: false, error: { message: 'Trip not found or not assigned to you' } });
    // A finished trip's screenshots are the office's record (and its bill): no taking back.
    if (trip.status === TripStatus.Completed) {
      return res.status(409).json({ success: false, error: { code: 'TRIP_FINISHED', message: 'This trip is finished. Call the office to change it.' } });
    }
    const docs = await prisma.document.findMany({
      where: { entity_type: 'Trip', entity_id: id, deletedAt: null, ai_extracted_json: { path: ['log_entry'], equals: entry } },
      select: { id: true, file_url: true, createdAt: true, ai_extracted_json: true },
    });
    const [e] = tripLogEntries(docs);
    if (!e) return res.status(404).json({ success: false, error: { message: 'That update is already gone' } });
    if (!canUndoTripLogEntry(e)) {
      return res.status(409).json({ success: false, error: { code: 'TOO_LATE', message: `Updates can only be taken back within ${TRIP_LOG_UNDO_MINUTES} minutes. Call the office.` } });
    }
    await prisma.document.updateMany({ where: { id: { in: e.docs.map((d) => d.id) } }, data: { deletedAt: new Date() } });
    res.json({ success: true, data: { removed: e.docs.length } });
  } catch (error: any) {
    logger.error({ err: error }, 'undoTripLogEntry error:');
    res.status(500).json({ success: false, error: { message: 'Failed to take the update back' } });
  }
};
