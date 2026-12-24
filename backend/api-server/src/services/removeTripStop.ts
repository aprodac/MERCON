/**
 * The office takes one stop off a running trip, reached or not: a stop the driver added twice
 * stayed on the trip for good, because "Edit stops" only changes stops not reached yet
 * (TestFlight 22 Dec, TRP-0578: "Remove specific stops which were duplicated by driver").
 *
 * Only on a trip the driver runs as a trip log (his app reads the stops as they are), only a stop
 * with no photo on it (the photo is moved or removed first), and never where a leg starts or ends.
 * The stop is soft-deleted, so its times are kept in the database.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import { canRemoveStop, stopsEditMode, tripDutyCategory } from '@mercon/shared-types';
import { PlaceLogError } from './tripLogPlace';
import { settleStopOrder } from './stopOrder';
import { runsAsTripLog } from './tripLogState';

export interface RemovedStop { id: string; name: string | null; arrival: string | null; departure: string | null }

export async function removeTripStop(db: PrismaClient, tripId: string, stopId: string): Promise<RemovedStop> {
  return db.$transaction(async (tx: Prisma.TransactionClient) => {
    const trip = await tx.trip.findFirst({
      where: { id: tripId, deletedAt: null },
      select: {
        id: true, status: true, rate_category: true, driver_workflow_state: true, financials: { select: { quotation_line_type: true } },
        stops: {
          where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' },
          select: { id: true, stop_sequence: true, leg_index: true, location_name: true, actual_arrival: true, actual_departure: true },
        },
      },
    });
    if (!trip) throw new PlaceLogError(404, 'NOT_FOUND', 'Trip not found');
    const stop = trip.stops.find((s) => s.id === stopId);
    if (!stop) throw new PlaceLogError(404, 'UNKNOWN_STOP', 'That stop is not on this trip');
    if (stopsEditMode(trip.status) === 'locked') throw new PlaceLogError(409, 'ROUTE_LOCKED', 'This trip is finished, so its stops can\'t be removed');
    if (!(await runsAsTripLog(tx, trip))) throw new PlaceLogError(409, 'NOT_TRIP_LOG', 'Use Edit stops on this trip');

    const duty = !!tripDutyCategory(trip.rate_category, trip.financials?.quotation_line_type);
    if (!canRemoveStop(trip, stop.id, duty)) {
      throw new PlaceLogError(409, 'STOP_NEEDED', duty ? 'A trip needs at least one stop' : 'The first and last stop of a leg can\'t be removed');
    }

    const photos = await tx.document.count({
      where: {
        deletedAt: null,
        OR: [
          { entity_type: 'Trip', entity_id: trip.id, ai_extracted_json: { path: ['stop_id'], equals: stop.id } },
          { entity_type: 'TripStop', entity_id: stop.id },
        ],
      },
    });
    if (photos) throw new PlaceLogError(409, 'STOP_HAS_PHOTOS', 'This stop has a photo. Move or remove the photo first');

    await tx.tripStop.update({ where: { id: stop.id }, data: { deletedAt: new Date() } });
    const rest = trip.stops.filter((s) => s.id !== stop.id);
    for (const [i, s] of rest.entries()) await tx.tripStop.update({ where: { id: s.id }, data: { stop_sequence: i + 1 } });
    await settleStopOrder(tx, trip.id);
    return { id: stop.id, name: stop.location_name, arrival: stop.actual_arrival?.toISOString() ?? null, departure: stop.actual_departure?.toISOString() ?? null };
  });
}
