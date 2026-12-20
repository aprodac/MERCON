import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { resolveTripId } from './tripController';

/** Up to a week: no Gulf leg takes longer. */
export const setTripTransitTimeBody = z.object({
  minutes: z.number().int().min(1).max(7 * 24 * 60),
  /** 0 the way out, 1 the way back of a round trip. */
  leg: z.union([z.literal(0), z.literal(1)]).default(0),
});

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/**
 * PATCH /trips/:id/transit-time — correct a leg's transit time (TT), also once the trip is
 * delivered or invoiced (TestFlight 20 Dec, TRP-0608: "Delivered trip should be able to edit TT").
 * Body: { minutes, leg? }.
 *
 * The TT is the leg's last stop's planned arrival minus its loading's planned time (shared-types
 * tripTransit), so only that planned arrival moves, plus the trip's planned end when that stop
 * ends the trip. The driver's real times, the stops' places, the price and the status are not
 * touched, so "on time / late" and the reports are judged again by the corrected TT.
 */
export const setTripTransitTime = async (req: Request, res: Response) => {
  try {
    const raw = String(req.params.id || '').trim();
    const tripId = isUuid(raw) ? raw : await resolveTripId(raw);
    const trip = tripId
      ? await prisma.trip.findFirst({
        where: { id: tripId, deletedAt: null },
        select: {
          id: true, status: true, planned_start: true, planned_end: true,
          stops: { where: { deletedAt: null }, select: { id: true, stop_sequence: true, leg_index: true, planned_arrival: true }, orderBy: { stop_sequence: 'asc' } },
        },
      })
      : null;
    if (!trip) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    if (trip.status === 'Cancelled') {
      return res.status(409).json({ success: false, error: { code: 'TRIP_CANCELLED', message: 'This trip is cancelled' } });
    }

    const { minutes, leg } = req.body as z.infer<typeof setTripTransitTimeBody>;
    const legStops = trip.stops.filter((s) => (s.leg_index ?? 0) === leg);
    if (legStops.length < 2) {
      return res.status(400).json({ success: false, error: { code: 'NO_LEG', message: leg ? 'This trip has no way back' : 'This trip has no drop-off' } });
    }
    const loading = legStops[0];
    const last = legStops[legStops.length - 1];
    const base = loading.planned_arrival ?? (leg === 0 ? trip.planned_start : null);
    if (!base) {
      return res.status(400).json({ success: false, error: { code: 'NO_PICKUP_TIME', message: leg ? 'The way back has no planned pickup time, so its transit time cannot be set' : 'Set the pickup time first' } });
    }
    const arrival = new Date(base.getTime() + minutes * 60_000);
    const endsTrip = trip.stops[trip.stops.length - 1]?.id === last.id;

    await prisma.$transaction(async (tx) => {
      await tx.tripStop.update({ where: { id: last.id }, data: { planned_arrival: arrival } });
      if (endsTrip) await tx.trip.update({ where: { id: trip.id }, data: { planned_end: arrival, updated_by: (req as any).user?.id } });
    });

    const before = last.planned_arrival ? Math.round((last.planned_arrival.getTime() - base.getTime()) / 60_000) : null;
    void logAuditEvent({
      req,
      action: 'TRIP_TRANSIT_TIME_CHANGED',
      entityType: 'Trip',
      entityId: trip.id,
      metadata: { leg, status: trip.status, from_min: before, to_min: minutes, stop_id: last.id, planned_arrival: arrival.toISOString() },
    });
    return res.json({ success: true, data: { id: trip.id, leg, minutes, planned_arrival: arrival.toISOString(), planned_end: endsTrip ? arrival.toISOString() : trip.planned_end?.toISOString() ?? null } });
  } catch (err) {
    logger.error({ err }, 'setTripTransitTime failed');
    return res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Could not change the transit time' } });
  }
};
