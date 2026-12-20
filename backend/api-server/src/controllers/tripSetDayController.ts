import { Request, Response } from 'express';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { resolveTripId } from './tripController';

/**
 * PATCH /trips/:id/set-day — put a monthly trip in another day's set, or back to automatic.
 * Body: { set_day: 'YYYY-MM-DD' | null }. Automatic means loads before 06:00 count to the
 * day before (shared-types monthlySetDay). Voice note 19 Dec: a trip created for after
 * midnight landed in the next day's set — "an option to make it yesterday's set".
 * Only where the trip is grouped changes: times, stops, price and status stay as they are.
 */
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const setTripSetDay = async (req: Request, res: Response) => {
  try {
    const raw = String(req.params.id || '').trim();
    const tripId = isUuid(raw) ? raw : await resolveTripId(raw);
    const trip = tripId
      ? await prisma.trip.findFirst({ where: { id: tripId, deletedAt: null }, select: { id: true } })
      : null;
    if (!trip) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });

    const day: string | null = req.body.set_day ?? null;
    const updated = await prisma.trip.update({
      where: { id: trip.id },
      data: { set_day: day ? new Date(`${day}T00:00:00Z`) : null, updated_by: (req as any).user?.id },
      select: { id: true, ref_id: true, set_day: true },
    });
    return res.json({
      success: true,
      data: { id: updated.id, ref_id: updated.ref_id, set_day: updated.set_day ? updated.set_day.toISOString().slice(0, 10) : null },
    });
  } catch (err) {
    logger.error({ err }, 'setTripSetDay failed');
    return res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Could not change the trip’s set' } });
  }
};
