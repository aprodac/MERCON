import { Request, Response } from 'express';
import { loadFinanceDashboard } from '../services/financeDashboard';
import { logger } from '../utils/logger';

/** GET /finance/dashboard — money today; the profit half is /finance/dashboard/profit?startDate&endDate. */
export const getFinanceDashboard = async (_req: Request, res: Response) => {
  try {
    res.json({ success: true, data: await loadFinanceDashboard() });
  } catch (error) {
    logger.error({ err: error }, 'Failed to build the finance dashboard');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load the finance dashboard' } });
  }
};
