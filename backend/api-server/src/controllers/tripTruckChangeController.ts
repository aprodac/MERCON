/**
 * "From which trip?" when a trip gets another truck (customer voice note, 26 Dec). The truck is often
 * swapped on the road one day and entered the next, on the next trip; the day before then stays on the
 * old truck and the reports are wrong.
 *
 *   GET  /trips/:id/truck-change  the driver's trips just before this one, still on its old truck
 *   POST /trips/:id/truck-change  { vehicle_id, from_trip_id } — that trip, those after it, and this one
 *
 * Changing this trip only stays with POST /trips/:id/dispatch. A finished trip can be corrected here
 * until it is billed: only its truck changes, never a driver's or truck's status.
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { AssignmentEntityType, Prisma, TripStatus } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { getValidUuid } from '../utils/uuid';
import { RUNNING_TRIP_STATUSES } from '../services/driverDuty';
import { releaseVehiclesIfFree } from '../services/tripLifecycle';
import { findScheduleClash, isFinanciallyProtectedTrip, resolveTripId } from './tripController';

export const changeTruckBody = z.object({ vehicle_id: z.string().uuid('Invalid truck'), from_trip_id: z.string().uuid('Invalid trip') });

const DAYS_BACK = 7;
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isRunning = (status: TripStatus) => (RUNNING_TRIP_STATUSES as readonly string[]).includes(status);

class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

const TRIP = {
  id: true, ref_id: true, status: true, driverId: true, vehicleId: true, is_third_party: true, planned_start: true, planned_end: true,
  invoiceId: true, is_post_trip_settled: true, paid_amount: true, vehicle: { select: { plate_number: true } },
  invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { id: true }, take: 1 },
  stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, select: { location_name: true, location_address: true, leg_index: true } },
} satisfies Prisma.TripSelect;
type Row = Prisma.TripGetPayload<{ select: typeof TRIP }>;

const billed = (t: Row) => !!t.invoiceId || t.invoiceLines.length > 0 || isFinanciallyProtectedTrip(t);

async function load(db: Prisma.TransactionClient, raw: string): Promise<{ trip: Row; earlier: Row[] }> {
  const id = isUuid(raw) ? raw : await resolveTripId(raw);
  const trip = id ? await db.trip.findFirst({ where: { id, deletedAt: null }, select: TRIP }) : null;
  if (!trip) throw new Refused(404, 'NOT_FOUND', 'Trip not found');
  // A finished trip is corrected on its own (POST /trips/:id/dispatch).
  if (!trip.driverId || !trip.vehicleId || !trip.planned_start || trip.is_third_party || ['Completed', 'Invoiced', 'Cancelled'].includes(trip.status)) return { trip, earlier: [] };
  const before = await db.trip.findMany({
    where: {
      id: { not: trip.id }, deletedAt: null, driverId: trip.driverId, is_third_party: false, status: { notIn: ['Draft', 'Cancelled'] },
      planned_start: { lt: trip.planned_start, gte: new Date(trip.planned_start.getTime() - DAYS_BACK * 86_400_000) },
    },
    select: TRIP,
    orderBy: { planned_start: 'desc' },
  });
  // Back in one line: a trip with another truck, or one already billed, is where it ends.
  const stop = before.findIndex((t) => t.vehicleId !== trip.vehicleId || billed(t));
  return { trip, earlier: stop < 0 ? before : before.slice(0, stop) };
}

const routeOf = (t: Row): string => {
  const out = t.stops.filter((s) => (s.leg_index ?? 0) === 0);
  const names = (out.length ? out : t.stops).map((s) => s.location_name || s.location_address).filter(Boolean);
  return names.length > 1 ? `${names[0]} → ${names[names.length - 1]}` : names[0] ?? '';
};

const answer = (res: Response, err: unknown, what: string) => {
  if (err instanceof Refused) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  logger.error({ err }, what);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not change the truck' } });
};

export const getTruckChangeTrips = async (req: Request, res: Response) => {
  try {
    const { trip, earlier } = await load(prisma, String(req.params.id));
    return res.json({
      success: true,
      data: {
        plate: trip.vehicle?.plate_number ?? null,
        earlier: earlier.map((t) => ({ id: t.id, ref_id: t.ref_id, status: t.status, planned_start: t.planned_start!.toISOString(), route: routeOf(t) })),
      },
    });
  } catch (err) {
    return answer(res, err, 'getTruckChangeTrips failed');
  }
};

export const changeTruckFrom = async (req: Request, res: Response) => {
  try {
    const { vehicle_id, from_trip_id } = req.body as z.infer<typeof changeTruckBody>;
    const userId = getValidUuid((req as any).user?.id);
    const found = await load(prisma, String(req.params.id));
    const picked = (f: { trip: Row; earlier: Row[] }) => {
      const at = f.earlier.findIndex((t) => t.id === from_trip_id);
      if (at < 0) throw new Refused(409, 'TRIPS_CHANGED', 'These trips have changed. Open Change truck again.');
      if (['Completed', 'Invoiced', 'Cancelled'].includes(f.trip.status)) throw new Refused(409, 'TRIP_CLOSED', "This trip is finished — its truck can't be changed.");
      return [f.trip, ...f.earlier.slice(0, at + 1)];
    };
    const list = picked(found);
    if (vehicle_id === found.trip.vehicleId) throw new Refused(400, 'VALIDATION_ERROR', 'This truck is already on the trip.');
    if (!await prisma.vehicle.findFirst({ where: { id: vehicle_id, deletedAt: null }, select: { id: true } })) throw new Refused(404, 'NOT_FOUND', 'Truck not found');

    // The same double-booking rule as /dispatch, for the trips that are still open.
    for (const t of list.filter((x) => x.status !== 'Completed')) {
      const clash = await findScheduleClash({ tripId: t.id, start: t.planned_start, end: t.planned_end, driverIds: [], vehicleId: vehicle_id, bufferHours: 0 });
      if (clash) throw new Refused(409, 'SCHEDULE_CLASH', clash.message);
    }

    const changed = await prisma.$transaction(async (tx) => {
      const now = await load(tx, found.trip.id);
      const trips = picked(now);
      const oldTruck = now.trip.vehicleId!;
      if (trips.length !== list.length || oldTruck !== found.trip.vehicleId) throw new Refused(409, 'TRIPS_CHANGED', 'These trips have changed. Open Change truck again.');
      const ids = trips.map((t) => t.id);
      if (trips.some((t) => isRunning(t.status))) {
        const claim = await tx.vehicle.updateMany({ where: { id: vehicle_id, status: 'Available' }, data: { status: 'OnTrip' } });
        if (claim.count === 0) throw new Refused(409, 'VEHICLE_UNAVAILABLE', 'That truck is on another trip or in the workshop. Pick a free truck.');
      }
      await tx.trip.updateMany({ where: { id: { in: ids } }, data: { vehicleId: vehicle_id, updated_by: userId } });
      await tx.tripAssignmentEvent.createMany({
        data: ids.map((tripId) => ({
          tripId, entityType: AssignmentEntityType.VEHICLE, fromId: oldTruck, toId: vehicle_id, changedBy: userId,
          reason: tripId === now.trip.id ? 'Truck changed' : `Truck changed from ${now.trip.ref_id ?? 'a later trip'}`,
        })),
      });
      await releaseVehiclesIfFree(tx, [oldTruck], ids);
      return ids;
    });
    return res.json({ success: true, data: { changed: changed.length } });
  } catch (err) {
    return answer(res, err, 'changeTruckFrom failed');
  }
};
