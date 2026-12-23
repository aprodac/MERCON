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

export const countLogSends = (db: Db, tripId: string): Promise<number> =>
  db.document.count({ where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, ai_extracted_json: { path: ['operation'], equals: TRIP_LOG_OPERATION } } });

/** The driver runs this trip as a trip log: its state says so, or it already has their sends (a finished one reopened). */
export const runsAsTripLog = async (db: Db, trip: { id: string; driver_workflow_state: string | null }): Promise<boolean> =>
  usesTripLog(trip) || (await countLogSends(db, trip.id)) > 0;

/**
 * An open trip with the driver's sends whose state is one of the old step screens': knocked off the
 * trip log by the office. Not a finished state, nor a trip simply not started.
 */
export const knockedOffTripLog = (trip: { status: string; driver_workflow_state: string | null }, logSends: number): boolean =>
  logSends > 0 && !usesTripLog(trip) && trip.driver_workflow_state !== 'COMPLETED' && !CLOSED.includes(trip.status as TripStatus);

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
