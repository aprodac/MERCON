/**
 *   GET  /quotations/:id/other-price-trips  this quotation's trips with another price or driver pay
 *   POST /quotations/:id/apply-to-trips     { trip_ids } gives those trips the quotation's
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { getValidUuid } from '../utils/uuid';
import { logAuditEvent } from '../services/auditService';
import { applyQuotationPrice, tripsToReprice } from '../services/quotationReprice';

export const applyToTripsBody = z.object({ trip_ids: z.array(z.string().uuid('Invalid trip')).min(1, 'Choose at least one trip').max(2000) });

const notFound = (res: Response) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Quotation not found' } });

export const getOtherPriceTrips = async (req: Request, res: Response) => {
  try {
    const id = getValidUuid(req.params.id as string);
    const list = id ? await tripsToReprice(id) : null;
    return list ? res.json({ success: true, data: list }) : notFound(res);
  } catch (err) {
    logger.error({ err }, 'getOtherPriceTrips failed');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load the trips of this quotation' } });
  }
};

export const applyToTrips = async (req: Request, res: Response) => {
  try {
    const id = getValidUuid(req.params.id as string);
    const userId = getValidUuid((req as any).user?.id);
    const out = id ? await applyQuotationPrice(id, (req.body as z.infer<typeof applyToTripsBody>).trip_ids, userId) : null;
    if (!out) return notFound(res);
    if (out.changed.length) {
      void logAuditEvent({
        req, action: 'QUOTATION_PRICE_APPLIED_TO_TRIPS', entityType: 'Quotation', entityId: id!,
        metadata: { skipped: out.skipped, trips: out.changed.map((t) => ({ trip_id: t.id, ref_id: t.ref_id, price: t.price, pay: t.pay })) },
      });
    }
    return res.json({ success: true, data: { changed: out.changed.length, skipped: out.skipped } });
  } catch (err) {
    logger.error({ err }, 'applyToTrips failed');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not change the trips' } });
  }
};
