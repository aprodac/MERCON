/**
 * A truck changes driver when the trip it is on ends, not now (TestFlight 29 Dec, SRA-6706: "while
 * changing the vehicle can't we add an option … after the trip the vehicle will move to" the next
 * driver). The office picks "After TRP-0782 finishes" on Edit vehicle / Edit driver; every minute the
 * handovers whose trip is over go through the normal assignment rule (truckAssignment.ts).
 *
 * One open handover per truck and per driver: a new one, or an assignment made now, replaces it.
 */
import { TripStatus } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { AssignmentError, assignTruck, previewTruckAssignment, type AssignmentPreview } from './truckAssignment';

const OPEN = { appliedAt: null, cancelledAt: null } as const;
const OVER: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];

export interface PlannedHandover { id: string; driver: { id: string; name: string }; after_trip: { id: string; ref: string | null } }

export async function planTruckHandover(
  req: { driver_id: string; vehicle_id: string; after_trip_id: string }, userId: string | null,
): Promise<AssignmentPreview> {
  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findFirst({ where: { id: req.after_trip_id, deletedAt: null }, select: { status: true, vehicleId: true } });
    if (!trip || trip.vehicleId !== req.vehicle_id) throw new AssignmentError(409, 'TRIP_CHANGED', 'That trip no longer runs with this truck. Choose again.');
    // It ended while the form was open: nothing left to wait for.
    if (OVER.includes(trip.status)) return assignTruck(tx, req, userId);
    const preview = await previewTruckAssignment(req, tx);
    if (preview.no_change) return preview;
    await tx.truckHandover.updateMany({ where: { ...OPEN, OR: [{ vehicleId: req.vehicle_id }, { driverId: req.driver_id }] }, data: { cancelledAt: new Date() } });
    await tx.truckHandover.create({ data: { vehicleId: req.vehicle_id, driverId: req.driver_id, afterTripId: req.after_trip_id, createdBy: userId } });
    return preview;
  });
}

/** The handover waiting on a truck, for its page. */
export async function plannedHandover(vehicleId: string): Promise<PlannedHandover | null> {
  const h = await prisma.truckHandover.findFirst({
    where: { ...OPEN, vehicleId }, orderBy: { createdAt: 'desc' },
    select: { id: true, driver: { select: { id: true, first_name: true, last_name: true } }, afterTrip: { select: { id: true, ref_id: true } } },
  });
  return h ? {
    id: h.id, driver: { id: h.driver.id, name: `${h.driver.first_name} ${h.driver.last_name ?? ''}`.trim() },
    after_trip: { id: h.afterTrip.id, ref: h.afterTrip.ref_id },
  } : null;
}

export async function cancelHandover(id: string): Promise<boolean> {
  return (await prisma.truckHandover.updateMany({ where: { ...OPEN, id }, data: { cancelledAt: new Date() } })).count > 0;
}

/** Hand over every truck whose trip is over. Returns how many changed driver. */
export async function applyDueHandovers(): Promise<number> {
  const due = await prisma.truckHandover.findMany({
    where: { ...OPEN, afterTrip: { OR: [{ status: { in: OVER } }, { deletedAt: { not: null } }] } },
    orderBy: { createdAt: 'asc' },
  });
  let done = 0;
  for (const h of due) {
    try {
      await prisma.$transaction(async (tx) => {
        // Taken first, so two API processes never apply the same one, and the office can still cancel it.
        const mine = await tx.truckHandover.updateMany({ where: { ...OPEN, id: h.id }, data: { appliedAt: new Date() } });
        if (!mine.count) return;
        await assignTruck(tx, { driver_id: h.driverId, vehicle_id: h.vehicleId }, h.createdBy);
        done += 1;
      });
    } catch (err) {
      // The driver or the truck was removed meanwhile: it can never apply. Anything else is tried again.
      if (err instanceof AssignmentError) await cancelHandover(h.id);
      logger.error({ err, handover: h.id }, '[TruckHandover] Could not hand the truck over');
    }
  }
  return done;
}

let timer: NodeJS.Timeout | null = null;
export function initTruckHandovers(intervalMs = 60_000): void {
  if (timer) return;
  timer = setInterval(() => { applyDueHandovers().catch((err) => logger.error({ err }, '[TruckHandover] Check failed')); }, intervalMs);
}
