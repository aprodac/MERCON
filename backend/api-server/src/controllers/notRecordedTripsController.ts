import { Request, Response } from 'express';
import { z } from 'zod';
import { StopType, TripStatus } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { deploymentTimezone } from '../services/sameDayTrips';
import { NOT_RECORDED_AFTER_H, NOT_RECORDED_STATUSES, isNotRecorded, recordedTimes } from '../services/notRecordedTrips';
import { completeTripAndInvoice } from '../services/tripLifecycle';
import { logAuditEvent } from '../services/auditService';

/**
 * Trips the driver never recorded in the app (services/notRecordedTrips): the
 * driver app stops offering them, so the office settles them here.
 *
 *   GET  /trips/not-recorded            — the list, oldest first
 *   POST /trips/not-recorded/complete   — mark some completed at their planned times
 *
 * Cancelling or reassigning one goes through the trip page as usual.
 */

export const completeNotRecordedBody = z.object({
  trip_ids: z.array(z.string().uuid()).min(1, 'Pick at least one trip').max(200),
});

const tripSelect = {
  id: true,
  ref_id: true,
  status: true,
  planned_start: true,
  planned_end: true,
  actual_start: true,
  driver_workflow_state: true,
  driver: { select: { id: true, first_name: true, last_name: true, phone_primary: true, avatar_url: true } },
  vehicle: { select: { plate_number: true } },
  customer: { select: { name: true } },
  stops: {
    where: { deletedAt: null },
    orderBy: { stop_sequence: 'asc' as const },
    select: { id: true, stop_type: true, location_name: true, planned_arrival: true, actual_arrival: true, actual_departure: true, leg_index: true },
  },
};

/** Never-started trips from before today, for drivers on the driver app (not third-party). */
async function findNotRecorded(where: Record<string, unknown> = {}) {
  const tz = await deploymentTimezone();
  const now = new Date();
  const rows = await prisma.trip.findMany({
    where: {
      ...where,
      deletedAt: null,
      driverId: { not: null },
      is_third_party: false,
      status: { in: NOT_RECORDED_STATUSES },
      actual_start: null,
      // isNotRecorded makes the exact check (a day past the planned end).
      planned_start: { lt: new Date(now.getTime() - NOT_RECORDED_AFTER_H * 3_600_000) },
    },
    select: tripSelect,
    orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }],
    take: 500,
  });
  const late = rows.filter((t) => isNotRecorded(t, tz, now));
  if (!late.length) return late;
  // Anything from the driver on it (a screenshot, a photo) means it was recorded (owner, 21 Dec).
  const sent = await prisma.document.findMany({
    where: { entity_type: 'Trip', entity_id: { in: late.map((t) => t.id) }, deletedAt: null },
    select: { entity_id: true },
    distinct: ['entity_id'],
  });
  const withDocs = new Set(sent.map((d) => d.entity_id));
  return late.filter((t) => !withDocs.has(t.id));
}

const shortPlace = (s?: string | null) => (s ? s.split(',')[0].trim() : null);

export const getNotRecordedTrips = async (_req: Request, res: Response) => {
  try {
    const trips = await findNotRecorded();
    res.json({
      success: true,
      data: trips.map((t) => ({
        id: t.id,
        ref_id: t.ref_id,
        status: t.status,
        planned_start: t.planned_start,
        planned_end: t.planned_end,
        driver: t.driver
          ? { id: t.driver.id, name: `${t.driver.first_name} ${t.driver.last_name}`.trim(), phone: t.driver.phone_primary, avatar_url: t.driver.avatar_url }
          : null,
        plate: t.vehicle?.plate_number ?? null,
        customer: t.customer?.name ?? null,
        from: shortPlace(t.stops[0]?.location_name),
        to: shortPlace(t.stops[t.stops.length - 1]?.location_name),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'getNotRecordedTrips error');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load trips not recorded' } });
  }
};

export const completeNotRecordedTrips = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  const { trip_ids } = req.body as z.infer<typeof completeNotRecordedBody>;
  try {
    // Only trips that are still not recorded: one the driver started meanwhile is left alone.
    const trips = await findNotRecorded({ id: { in: trip_ids } });
    const now = new Date();
    const done: string[] = [];

    for (const t of trips) {
      const times = recordedTimes(t, now);
      if (!times) continue;
      await prisma.$transaction(async (tx) => {
        // The pickup is stamped at the planned start, as if the driver had started on time.
        const pickup = t.stops.find((s) => s.stop_type === StopType.Pickup && s.leg_index === 0)
          ?? t.stops.find((s) => s.stop_type === StopType.Pickup);
        if (pickup) {
          await tx.tripStop.update({
            where: { id: pickup.id },
            data: {
              actual_arrival: pickup.actual_arrival ?? times.start,
              actual_departure: pickup.actual_departure ?? times.start,
            },
          });
        }
        await tx.trip.update({
          where: { id: t.id },
          data: {
            status: TripStatus.InTransit,
            actual_start: times.start,
            driver_workflow_state: 'COMPLETED',
            updated_by: userId,
          },
        });
        // The same completion every other path uses: final stop stamped, driver and truck freed.
        await completeTripAndInvoice(tx, t.id, userId, times.end);
      });
      done.push(t.id);
      await logAuditEvent({
        req,
        action: 'TRIP_COMPLETED_NOT_RECORDED',
        entityType: 'Trip',
        entityId: t.id,
        metadata: { ref_id: t.ref_id, started: times.start, ended: times.end },
      });
    }

    const skipped = trip_ids.length - done.length;
    res.json({
      success: true,
      data: {
        completed: done,
        skipped,
        message: skipped > 0
          ? `Completed ${done.length} trip(s); ${skipped} skipped (already started, finished or not found)`
          : `Completed ${done.length} trip(s)`,
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'completeNotRecordedTrips error');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to complete trips' } });
  }
};
