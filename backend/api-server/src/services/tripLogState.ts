/**
 * Keeping a trip on the driver's trip-log screens.
 *
 * The office's "Go back" and "Next step" used to write the old step-by-step screens' state
 * (GOING_TO_STOP, IN_TRANSIT, …) on a trip the driver runs as a trip log. The driver was then
 * refused on their own trip: "This is not the trip you are on" on Arrived, and the next
 * screenshot could not be put on its stop (driver at Al Qunfudhah, 23 Dec, after the office moved
 * a screenshot back to its stop).
 */
import { TripStatus, type Prisma, type PrismaClient } from '@prisma/client';
import { TRIP_LOG_OPERATION, TRIP_LOG_STATE, usesTripLog } from '@mercon/shared-types';

type Db = Prisma.TransactionClient | PrismaClient;
const CLOSED: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];

const SENDS = { path: ['operation'], equals: TRIP_LOG_OPERATION };

export const countLogSends = (db: Db, tripId: string): Promise<number> =>
  db.document.count({ where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, ai_extracted_json: SENDS } });

/**
 * The trip was run as a trip log whatever its state says now: it has the driver's sends (also ones
 * the office removed on the way back), or the office itself moved its steps.
 */
async function ranAsTripLog(db: Db, tripId: string): Promise<boolean> {
  if (await db.document.count({ where: { entity_type: 'Trip', entity_id: tripId, ai_extracted_json: SENDS } })) return true;
  return (await db.auditLog.count({ where: { entityType: 'Trip', entityId: tripId, action: { in: ['TRIP_STEPPED_BACK', 'TRIP_STEPPED_FORWARD'] } } })) > 0;
}

/** The driver runs this trip as a trip log: its state says so, or it ran as one before (a finished one reopened). */
export const runsAsTripLog = async (db: Db, trip: { id: string; driver_workflow_state: string | null }): Promise<boolean> =>
  usesTripLog(trip) || ranAsTripLog(db, trip.id);

/** An open trip the driver ran as a trip log, whose state isn't that any more: to be put back on it. */
export const canResumeTripLog = async (db: Db, trip: { id: string; status: string; driver_workflow_state: string | null }): Promise<boolean> =>
  trip.driver_workflow_state !== TRIP_LOG_STATE && !CLOSED.includes(trip.status as TripStatus) && ranAsTripLog(db, trip.id);

/** Only its state is one of the old step screens' (not finished, not simply waiting to start): knocked off by the office. */
export const knockedOffTripLog = async (db: Db, trip: { id: string; status: string; driver_workflow_state: string | null }): Promise<boolean> =>
  !usesTripLog(trip) && trip.driver_workflow_state !== 'COMPLETED' && canResumeTripLog(db, trip);

/** What the trip's status, driver state and start are after the office moves it to a step (null: not started). */
export function stateAfterStep(
  target: { status: TripStatus; workflow: string | null } | null,
  tripLog: boolean,
): { status: TripStatus; workflow: string | null } {
  if (!target) return { status: TripStatus.Scheduled, workflow: null };
  if (!tripLog) return { status: target.status, workflow: target.workflow };
  // Starting a trip log puts the trip on the road at once (beginTripLog), before any stop.
  return { status: target.status === TripStatus.Scheduled ? TripStatus.InTransit : target.status, workflow: TRIP_LOG_STATE };
}

/**
 * What the driver's app gets for a trip log: a stop's photo that isn't a send (the office added it, or
 * the old step screens did) counts as one, so that stop is done and the app goes on to the next.
 * Without it the app kept asking for the Al Qunfudhah screenshot the office had already added, and
 * never reached the return (TRP-0550, 22 Dec). Only in the answer: nothing is saved.
 */
export function stopPhotosAsSends<D extends { id: string; mime_type?: string | null; ai_extracted_json?: unknown }>(docs: D[]): D[] {
  return docs.map((d) => {
    const m = (d.ai_extracted_json ?? {}) as { log_entry?: unknown; operation?: unknown; stop_id?: unknown };
    if (m.log_entry || typeof m.stop_id !== 'string' || !m.stop_id) return d;
    if (/delay/i.test(String(m.operation ?? '')) || /^video\/|pdf/i.test(d.mime_type ?? '')) return d;
    return { ...d, ai_extracted_json: { ...m, operation: TRIP_LOG_OPERATION, log_entry: d.id } };
  });
}
