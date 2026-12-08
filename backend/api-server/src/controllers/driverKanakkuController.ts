import { Request, Response } from 'express';
import { logger } from '../utils/logger';
import { getDriverMonthKanakku, getTripKanakku, offsetTripKanakku } from '../services/driverKanakku';
import { logAuditEvent } from '../services/auditService';

/** GET /trips/:id/kanakku: the driver's trip account (advance, bata, spends, balance). */
export const getTripKanakkuHandler = async (req: Request, res: Response) => {
  try {
    const k = await getTripKanakku(String(req.params.id));
    if (!k) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    res.json({ success: true, data: k });
  } catch (error) {
    logger.error({ err: error }, 'Failed to load trip kanakku');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load the driver account for this trip' } });
  }
};

/** POST /trips/:id/kanakku/offset: pay what the driver spent from their own money out of the trip's advance. */
export const offsetTripKanakkuHandler = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const r = await offsetTripKanakku(String(req.params.id), userId);
    if (r.offset > 0) await logAuditEvent({ req, action: 'TRIP_KANAKKU_OFFSET', entityType: 'Trip', entityId: String(req.params.id), metadata: r });
    const k = await getTripKanakku(String(req.params.id));
    res.json({ success: true, data: { result: r, kanakku: k } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to offset trip kanakku');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to settle the driver account' } });
  }
};

/** GET /drivers/:id/kanakku?month=YYYY-MM: a driver's trips, bata and balances for a month. */
export const getDriverMonthKanakkuHandler = async (req: Request, res: Response) => {
  try {
    const month = typeof req.query.month === 'string' ? req.query.month : new Date().toISOString().slice(0, 7);
    const k = await getDriverMonthKanakku(String(req.params.id), month);
    if (!k) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Unknown driver, or month is not YYYY-MM' } });
    res.json({ success: true, data: k });
  } catch (error) {
    logger.error({ err: error }, 'Failed to load driver month kanakku');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: "Failed to load the driver's month" } });
  }
};
