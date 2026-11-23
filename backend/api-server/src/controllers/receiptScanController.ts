import { Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { readReceipt, ReceiptReadError } from '../services/receiptRead';

const body = z.object({ receipt_url: z.string().min(1).max(500) });

/** POST /expenses/scan-receipt { receipt_url } → what the receipt says (amount, VAT, payee, date…). Saves nothing. */
export const scanReceipt = async (req: Request, res: Response) => {
  const parsed = body.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'receipt_url is required' } });
  try {
    const data = await readReceipt(parsed.data.receipt_url, (req as any).user?.id ?? null);
    return res.json({ success: true, data });
  } catch (err) {
    if (err instanceof ReceiptReadError) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
    logger.warn({ err: (err as Error)?.message }, 'receipt scan failed');
    return res.status(502).json({ success: false, error: { code: 'AI_FAILED', message: 'Couldn’t read the receipt right now. Type the figures instead.' } });
  }
};
