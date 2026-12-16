import { Prisma, TripStatus, DriverStatus, AssetStatus, StopType } from '@prisma/client';
import { STOPS_AFTER_END, stopsPastEnd, type EndTimeStopChange, type StopsAfterEnd, TRANSIT_GRACE_MIN, getLegEndpoints, isRoundTrip, resolveAuthoritativeActiveStop, routeStops, stopVerdict, type AuthoritativeActiveStop } from '@mercon/shared-types';

export { resolveAuthoritativeActiveStop, type AuthoritativeActiveStop };

/**
 * Legal next statuses for a trip, keyed by current status. Enforced by every
 * status-changing endpoint (web + mobile) so a trip can't skip stages (e.g.
 * straight to Invoiced without ever being Completed) or go backwards out of a
 * terminal state.
 */
export const ALLOWED_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  [TripStatus.Draft]: [TripStatus.Scheduled, TripStatus.Loading, TripStatus.InTransit, TripStatus.Cancelled],
  [TripStatus.Scheduled]: [TripStatus.Draft, TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed, TripStatus.Cancelled],
  [TripStatus.Loading]: [TripStatus.Draft, TripStatus.Scheduled, TripStatus.InTransit, TripStatus.Delayed, TripStatus.Cancelled],
  [TripStatus.InTransit]: [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Loading, TripStatus.Delayed, TripStatus.Completed, TripStatus.Cancelled],
  [TripStatus.Delayed]: [TripStatus.Draft, TripStatus.Scheduled, TripStatus.Loading, TripStatus.InTransit, TripStatus.Completed, TripStatus.Cancelled],
  [TripStatus.Completed]: [TripStatus.Invoiced, TripStatus.InTransit, TripStatus.Loading, TripStatus.Scheduled],
  [TripStatus.Invoiced]: [TripStatus.Completed],
  [TripStatus.Cancelled]: [TripStatus.Draft, TripStatus.Scheduled],
};

export function isValidTransition(from: TripStatus, to: TripStatus): boolean {
  if (from === to) return true; // no-op update, not a transition
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * The moment each transition represents at a stop.
 */
const STOP_MARK_BY_STATUS: Partial<
  Record<TripStatus, { stop_type: StopType; field: 'actual_arrival' | 'actual_departure' }>
> = {
  [TripStatus.Loading]: { stop_type: StopType.Pickup, field: 'actual_arrival' },
  [TripStatus.InTransit]: { stop_type: StopType.Pickup, field: 'actual_departure' },
  [TripStatus.Completed]: { stop_type: StopType.Dropoff, field: 'actual_departure' },
};

/**
 * How late an arrival must be before it counts as a delay worth explaining.
 * Below this it is ordinary variance, and flagging it would only train
 * operators to ignore the alert.
 */
// One grace for every "late" (owner, 15 Nov): the same TRANSIT_GRACE_MIN the apps and reports use.
export const DELAY_THRESHOLD_MINUTES = TRANSIT_GRACE_MIN;

/** A late arrival nobody has explained yet. */
export interface DelayDetection {
  tripId: string;
  tripRefId: string | null;
  stopId: string;
  stopType: StopType;
  locationName: string | null;
  delayMinutes: number;
  /**
   * What is late. Stamping a stop reports `arrived_late` (the default); the
   * delay monitor also reports trips that have not reached the stop yet, or
   * have not left it, which must not read as "reached … late" to the office.
   * `not_started`: the trip is past its start and the driver never started it.
   */
  situation?: 'arrived_late' | 'not_arrived' | 'not_departed' | 'not_started';
}

/**
 * Record the real-world moment a status change stands for, and report back
 * whether that moment was late.
 *
 * **Every path that changes a trip's status must call this.** A stop that is
 * missed here is missed permanently — the moment has passed and no later job
 * can reconstruct when the driver actually arrived. That is exactly how
 * dropoff arrival came to be backfilled at completion time (making every
 * delivery look like it arrived the instant it finished), and how the mobile
 * geofence path recorded nothing at all.
 *
 * Only ever writes into a column that is still null, so a re-sent request or
 * an operator's manual correction is never clobbered by a later transition.
 * That same guard is what keeps the returned detection firing once instead of
 * on every retry.
 *
 * Returns null when nothing was stamped, when the moment was a departure
 * (only an arrival can be late), when no arrival was planned to measure
 * against, or when the delay is under the threshold. A non-null result is the
 * caller's cue to alert operators — **after its transaction commits**, so no
 * alert is ever sent for a trip update that then rolls back.
 */
export async function stampStopTransition(
  tx: Prisma.TransactionClient,
  tripId: string,
  to: TripStatus,
): Promise<DelayDetection | null> {
  const mark = STOP_MARK_BY_STATUS[to];
  if (!mark) return null;

  const now = new Date();
  
  // Dynamically find the specific stop relevant to this status change
  let targetStop = null;
  if (to === TripStatus.Loading || to === TripStatus.InTransit) {
    // Targets the outbound pickup stop (leg 0)
    targetStop = await tx.tripStop.findFirst({
      where: { tripId, stop_type: mark.stop_type, leg_index: 0, deletedAt: null },
      orderBy: { stop_sequence: 'asc' },
    }) || await tx.tripStop.findFirst({
      where: { tripId, stop_type: mark.stop_type, deletedAt: null },
      orderBy: { stop_sequence: 'asc' },
    });
  } else if (to === TripStatus.Completed) {
    // Targets the final dropoff stop (highest sequence)
    targetStop = await tx.tripStop.findFirst({
      where: { tripId, stop_type: mark.stop_type, deletedAt: null },
      orderBy: { stop_sequence: 'desc' },
    });
  }

  if (!targetStop) return null;
  if (targetStop[mark.field] !== null) return null; // already stamped — do not re-alert

  await tx.tripStop.update({
    where: { id: targetStop.id },
    data: { [mark.field]: now },
  });

  if (mark.field !== 'actual_arrival') return null;

  // Judged by the transit time (shared-types tripTransit): the loading by its booked time, the
  // leg's last stop by leaving the loading + the TT, a stop in between not at all (pace only).
  const trip = await tx.trip.findUnique({
    where: { id: tripId },
    select: {
      ref_id: true, rate_category: true, planned_start: true, actual_start: true,
      stops: { where: { deletedAt: null }, select: { id: true, stop_sequence: true, stop_type: true, leg_index: true, planned_arrival: true, actual_arrival: true, actual_departure: true, location_lat: true, location_lng: true } },
    },
  });
  if (!trip) return null;
  const ordered = routeStops(trip.stops);
  const idx = ordered.findIndex((s) => s.id === targetStop!.id);
  if (idx < 0) return null;
  const v = stopVerdict(trip, idx, now.getTime());
  if (v.role === 'pace' || v.state !== 'late' || v.minutes == null) return null;
  const delayMinutes = v.minutes;
  if (delayMinutes <= TRANSIT_GRACE_MIN) return null;

  return {
    tripId,
    tripRefId: trip?.ref_id ?? null,
    stopId: targetStop.id,
    stopType: mark.stop_type,
    locationName: targetStop.location_name,
    delayMinutes,
  };
}

/**
 * The one place a trip is marked Completed: releases the driver/vehicle back
 * to Available and stamps the final dropoff arrival and departure timestamps.
 *
 * NOTE: Invoice creation is intentionally NOT performed here. Invoices are
 * created manually by an operator via the POST /trips/:id/mark-invoiced
 * endpoint AFTER the trip is completed. This gives the billing team full
 * control over when and how trips are invoiced.
 *
 * Call from inside an existing `prisma.$transaction`.
 */
export async function completeTrip(
  tx: Prisma.TransactionClient,
  tripId: string,
  userId: string | null | undefined,
  /**
   * When the trip really ended, if the office says so. A driver who never closed
   * the trip used to get "now" — the moment the office tapped Confirm delivery —
   * so a duty ended at 14:27 read "ended 08:25 · 6 h 42 over" (TestFlight 4 Nov).
   * Check it with endTimeProblem() first.
   */
  endedAt?: Date | null,
  /** With endedAt: stop times the driver recorded after it are moved back to it, or cleared. */
  stopsAfterEnd?: StopsAfterEnd | null,
) {
  const trip = await tx.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new Error('NOT_FOUND');

  // Stamp the final dropoff stop
  const now = endedAt ?? new Date();
  const finalDropoff = await tx.tripStop.findFirst({
    where: { tripId, stop_type: StopType.Dropoff, deletedAt: null },
    orderBy: { stop_sequence: 'desc' },
  }) || await tx.tripStop.findFirst({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'desc' },
  });

  if (finalDropoff) {
    await tx.tripStop.update({
      where: { id: finalDropoff.id },
      data: {
        actual_arrival: finalDropoff.actual_arrival ?? now,
        actual_departure: finalDropoff.actual_departure ?? now,
      },
    });
  }

  if (endedAt && stopsAfterEnd) await pullStopsBackToEnd(tx, tripId, endedAt, stopsAfterEnd);

  const updatedTrip = await tx.trip.update({
    where: { id: tripId },
    data: {
      status: TripStatus.Completed,
      actual_end: endedAt ?? trip.actual_end ?? now,
      updated_by: userId ?? undefined,
    },
  });

  await releaseDriversIfFree(tx, [trip.driverId, trip.co_driver_id]);
  await releaseVehiclesIfFree(tx, [trip.vehicleId]);

  return updatedTrip;
}

/**
 * Why an end time the office picked can't be used, or null when it can: a real
 * time, not in the future, not before the trip started.
 */
export function endTimeProblem(
  trip: { actual_start: Date | null },
  endedAt: Date,
  now: Date = new Date(),
): string | null {
  if (Number.isNaN(endedAt.getTime())) return 'Pick a valid end time.';
  if (endedAt.getTime() > now.getTime() + 2 * 60_000) return 'The end time can’t be in the future.';
  if (trip.actual_start && endedAt.getTime() < trip.actual_start.getTime()) return 'The end time is before the trip started.';
  return null;
}

/**
 * Why an end time the DRIVER picked on Finish can't be used, or null. The driver
 * app only offers "at my last update" or "now" after a long silence (TRP-0509),
 * so it is never before a stop time already recorded on the trip (a driver
 * can't shorten a trip below what they tapped), nor more than a week back.
 */
export function driverEndTimeProblem(
  trip: { actual_start: Date | null },
  stops: { actual_arrival: Date | null; actual_departure: Date | null }[],
  endedAt: Date,
  now: Date = new Date(),
): string | null {
  const office = endTimeProblem(trip, endedAt, now);
  if (office) return office;
  if (endedAt.getTime() < now.getTime() - 7 * 24 * 3600_000) return 'The end time is too far back. Ask the office to set it.';
  const latest = Math.max(0, ...stops.flatMap((s) => [s.actual_arrival?.getTime() ?? 0, s.actual_departure?.getTime() ?? 0]));
  if (endedAt.getTime() < latest - 60_000) return 'The end time is before your last stop time.';
  return null;
}

/** The office's answer for stop times recorded after a new end time, from a request body. */
export function stopsAfterEndOf(v: unknown): StopsAfterEnd | null {
  return typeof v === 'string' && (STOPS_AFTER_END as readonly string[]).includes(v) ? (v as StopsAfterEnd) : null;
}

/**
 * Pull the stop times recorded after `endedAt` back to it (or clear them) — the
 * same rule the Operator app previews (shared-types stopsPastEnd). Returns what
 * changed, for the audit log. Call inside a transaction.
 */
export async function pullStopsBackToEnd(
  tx: Prisma.TransactionClient,
  tripId: string,
  endedAt: Date,
  mode: StopsAfterEnd,
): Promise<EndTimeStopChange[]> {
  const stops = await tx.tripStop.findMany({
    where: { tripId, deletedAt: null },
    select: { id: true, stop_sequence: true, actual_arrival: true, actual_departure: true },
  });
  const changes = stopsPastEnd(stops, endedAt, mode);
  for (const c of changes) {
    const data: { actual_arrival?: Date | null; actual_departure?: Date | null } = {};
    if (c.arrival) data.actual_arrival = c.arrival.to ? new Date(c.arrival.to) : null;
    if (c.departure) data.actual_departure = c.departure.to ? new Date(c.departure.to) : null;
    await tx.tripStop.update({ where: { id: c.stopId }, data });
  }
  return changes;
}

/** Trip statuses that keep a driver and truck "On trip". */
const RUNNING_TRIP_STATUSES: TripStatus[] = [TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed];

/**
 * The trip is on the road: its driver, co-driver and truck are "On trip". Only
 * Available is flipped — OffDuty / Inactive / Maintenance are someone's decision.
 * The driver app's status path didn't do this, so drivers out on a trip kept
 * reading "Available" everywhere that looks at the stored status.
 */
export async function markOnTrip(
  tx: Prisma.TransactionClient,
  trip: { driverId?: string | null; co_driver_id?: string | null; vehicleId?: string | null },
) {
  for (const id of [trip.driverId, trip.co_driver_id]) {
    if (id) await tx.driver.updateMany({ where: { id, status: DriverStatus.Available }, data: { status: DriverStatus.OnTrip } });
  }
  if (trip.vehicleId) {
    await tx.vehicle.updateMany({ where: { id: trip.vehicleId, status: AssetStatus.Available }, data: { status: AssetStatus.OnTrip } });
  }
}

/**
 * Put drivers back to Available once a trip lets go of them — but only when
 * they have no other trip running. Releasing unconditionally (on complete,
 * cancel, reassign, …) freed drivers who were still on another trip, so the
 * roster and every picker showed busy drivers as free. Only OnTrip is flipped:
 * OffDuty / Inactive are someone's decision and stay.
 */
export async function releaseDriversIfFree(tx: Prisma.TransactionClient, driverIds: Array<string | null | undefined>, exceptTripIds: string[] = []) {
  for (const driverId of [...new Set(driverIds.filter((id): id is string => !!id))]) {
    const running = await tx.trip.count({
      where: {
        deletedAt: null,
        status: { in: RUNNING_TRIP_STATUSES },
        ...(exceptTripIds.length ? { id: { notIn: exceptTripIds } } : {}),
        OR: [{ driverId }, { co_driver_id: driverId }],
      },
    });
    if (running === 0) {
      await tx.driver.updateMany({ where: { id: driverId, status: DriverStatus.OnTrip }, data: { status: DriverStatus.Available } });
    }
  }
}

/** The truck twin of releaseDriversIfFree. Only OnTrip is flipped, so a truck in the workshop stays in Maintenance. */
export async function releaseVehiclesIfFree(tx: Prisma.TransactionClient, vehicleIds: Array<string | null | undefined>, exceptTripIds: string[] = []) {
  for (const vehicleId of [...new Set(vehicleIds.filter((id): id is string => !!id))]) {
    const running = await tx.trip.count({
      where: {
        deletedAt: null,
        vehicleId,
        status: { in: RUNNING_TRIP_STATUSES },
        ...(exceptTripIds.length ? { id: { notIn: exceptTripIds } } : {}),
      },
    });
    if (running === 0) {
      await tx.vehicle.updateMany({ where: { id: vehicleId, status: AssetStatus.OnTrip }, data: { status: AssetStatus.Available } });
    }
  }
}

/**
 * @deprecated Use completeTrip() instead.
 * This alias is kept temporarily to ease migration of any call sites still
 * referencing the old name. It will be removed in a future cleanup.
 */
export const completeTripAndInvoice = completeTrip;

/**
 * A round trip's driver app can still send the round-1 pickup states
 * (ARRIVED_AT_PICKUP / LOADING) after the outbound delivery is done — older
 * builds' map screen does for the return leg's "I've arrived", and the stale
 * state it leaves behind makes the app loop back to the round-1 origin. Once
 * the outbound delivery has arrived or departed those states can only mean the
 * return leg, so they are rewritten to RETURN_LOADING before they are saved
 * or stamped. Any other state, and any one-way trip, passes through.
 */
export async function resolveIncomingWorkflowState(
  tx: Prisma.TransactionClient,
  tripId: string,
  workflowState: string,
): Promise<string> {
  if (workflowState !== 'ARRIVED_AT_PICKUP' && workflowState !== 'LOADING') return workflowState;
  const stops = await tx.tripStop.findMany({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'asc' },
  });
  if (!isRoundTrip({ stops })) return workflowState;
  const { delivery } = getLegEndpoints({ stops }, 0);
  if (delivery && (delivery.actual_arrival || delivery.actual_departure)) return 'RETURN_LOADING';
  return workflowState;
}

export async function stampWorkflowTransition(
  tx: Prisma.TransactionClient,
  tripId: string,
  workflowState: string,
  targetStopId?: string,
) {
  const now = new Date();
  const stops = await tx.tripStop.findMany({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'asc' },
  });
  if (stops.length === 0) return;

  // Direct stop stamping if targetStopId is provided
  if (targetStopId) {
    const specificStop = stops.find(s => s.id === targetStopId);
    if (specificStop) {
      if (workflowState.includes('ARRIV')) {
        await tx.tripStop.updateMany({
          where: { id: specificStop.id, actual_arrival: null },
          data: { actual_arrival: now },
        });
      } else if (workflowState.includes('COMPLET') || workflowState.includes('DEPART') || workflowState === 'IN_TRANSIT') {
        await tx.tripStop.updateMany({
          where: { id: specificStop.id, actual_departure: null },
          data: { actual_departure: now },
        });
      }
      return;
    }
  }

  const outboundEndpoints = getLegEndpoints({ stops }, 0);
  const returnEndpoints = getLegEndpoints({ stops }, 1);

  const outboundOrigin = outboundEndpoints.loading;
  const outboundDelivery = outboundEndpoints.delivery;
  const returnLoading = returnEndpoints.loading;
  const finalDelivery = returnEndpoints.delivery || outboundDelivery;

  const isRound = isRoundTrip({ stops });
  // Read before the guard below auto-stamps the departure.
  const deliveryAlreadyDeparted = !!outboundDelivery?.actual_departure;

  // STRICT RETURN START GUARD:
  // Cannot start return leg loading before outbound delivery is completed.
  const returnStates = [
    'FIRST_DELIVERY_COMPLETED',
    'RETURN_LOADING',
    'RETURN_LOADING_COMPLETED',
    'IN_TRANSIT_RETURN',
    'ARRIVED_AT_FINAL_DELIVERY',
    'RETURN_DELIVERY_COMPLETED',
  ];
  if (isRound && returnStates.includes(workflowState) && outboundDelivery) {
    if (!outboundDelivery.actual_arrival && !outboundDelivery.actual_departure) {
      throw new Error('OUTBOUND_DELIVERY_NOT_COMPLETED: Cannot start return leg before completing outbound delivery.');
    }
    // Auto-stamp outbound departure if it arrived but departure timestamp wasn't recorded yet
    if (outboundDelivery.actual_arrival && !outboundDelivery.actual_departure) {
      await tx.tripStop.updateMany({
        where: { id: outboundDelivery.id, actual_departure: null },
        data: { actual_departure: now },
      });
    }
  }

  if (workflowState === 'ARRIVED_AT_PICKUP' || workflowState === 'LOADING') {
    if (outboundOrigin) {
      await tx.tripStop.updateMany({
        where: { id: outboundOrigin.id, actual_arrival: null },
        data: { actual_arrival: now },
      });
    }
  } else if (workflowState === 'IN_TRANSIT' || workflowState === 'LOADING_COMPLETED' || workflowState === 'GOING_TO_STOP') {
    if (outboundOrigin) {
      await tx.tripStop.updateMany({
        where: { id: outboundOrigin.id, actual_departure: null },
        data: { actual_departure: now },
      });
    }
  } else if (workflowState === 'ARRIVED_AT_DELIVERY') {
    if (outboundDelivery) {
      await tx.tripStop.updateMany({
        where: { id: outboundDelivery.id, actual_arrival: null },
        data: { actual_arrival: now },
      });
    }
  } else if (workflowState === 'FIRST_DELIVERY_COMPLETED' || workflowState === 'RETURN_LOADING') {
    // The driver confirming the outbound delivery sends RETURN_LOADING too, so
    // the first one only closes the delivery: the return pickup is not reached
    // until the driver says so (often the next morning). A RETURN_LOADING that
    // comes once the delivery has already departed is that arrival.
    if (outboundDelivery) {
      await tx.tripStop.updateMany({
        where: { id: outboundDelivery.id, actual_departure: null },
        data: { actual_departure: now },
      });
    }
    if (returnLoading && workflowState === 'RETURN_LOADING' && deliveryAlreadyDeparted) {
      await tx.tripStop.updateMany({
        where: { id: returnLoading.id, actual_arrival: null },
        data: { actual_arrival: now },
      });
    }
  } else if (workflowState === 'IN_TRANSIT_RETURN' || workflowState === 'RETURN_LOADING_COMPLETED' || workflowState === 'GOING_TO_RETURN_STOP') {
    if (returnLoading) {
      await tx.tripStop.updateMany({
        where: { id: returnLoading.id, actual_departure: null },
        data: { actual_departure: now },
      });
    }
  } else if (workflowState === 'ARRIVED_AT_FINAL_DELIVERY') {
    if (finalDelivery) {
      await tx.tripStop.updateMany({
        where: { id: finalDelivery.id, actual_arrival: null },
        data: { actual_arrival: now },
      });
    }
  } else if (workflowState === 'COMPLETED' || workflowState === 'RETURN_DELIVERY_COMPLETED') {
    if (finalDelivery) {
      await tx.tripStop.updateMany({
        where: { id: finalDelivery.id, actual_departure: null },
        data: { actual_departure: now },
      });
    }
  }
}

/**
 * Mark an intermediate stop as visited: the driver arrived, took the stop
 * photos and left. Intermediate stops have no workflow state of their own
 * that stampWorkflowTransition can map to a stop, so the driver app names the
 * stop explicitly. Scoped to `tripId` so a stop id from another trip is
 * ignored, and only fills null columns like every other stamp.
 */
export async function stampIntermediateStopVisit(
  tx: Prisma.TransactionClient,
  tripId: string,
  stopId: string,
) {
  const now = new Date();
  const where = { id: stopId, tripId, deletedAt: null };
  await tx.tripStop.updateMany({ where: { ...where, actual_arrival: null }, data: { actual_arrival: now } });
  await tx.tripStop.updateMany({ where: { ...where, actual_departure: null }, data: { actual_departure: now } });
}


