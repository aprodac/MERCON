/**
 * Daily delay report (per trip leg, TT vs actual): GET /reports/delays/transit returns the rows,
 * the summary and the roll-ups; GET /reports/delays/transit/export returns the same as .xlsx.
 * Both take startDate, endDate (yyyy-mm-dd, deployment zone), customer_id, driver_id,
 * vehicle_id, route (text), only_late, third_party ('own' | 'hired').
 */
import { workbookPreview } from '../services/reports/workbookPreview';
import { Request, Response } from 'express';
import { logger } from '../utils/logger';
import { loadTransitDelayReport, type TransitQuery } from '../services/reports/transitDelayReport';
import { transitDelayFilename, transitDelayWorkbook } from '../services/reports/transitDelayExcel';

const asQuery = (q: Request['query']): TransitQuery => {
  const s = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
  return {
    startDate: s('startDate'),
    endDate: s('endDate'),
    customer_id: s('customer_id'),
    driver_id: s('driver_id'),
    vehicle_id: s('vehicle_id'),
    route: s('route'),
    only_late: s('only_late'),
    third_party: s('third_party'),
  };
};

export const getTransitDelayReport = async (req: Request, res: Response) => {
  try {
    const report = await loadTransitDelayReport(asQuery(req.query));
    res.json({ success: true, data: report });
  } catch (error) {
    logger.error({ err: error }, 'Failed to build daily delay report');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the delay report' } });
  }
};

export const exportTransitDelayReport = async (req: Request, res: Response) => {
  try {
    const report = await loadTransitDelayReport(asQuery(req.query));
    const buffer = await transitDelayWorkbook(report);
    // ?preview=1: the same file's sheets as JSON, shown in the app before downloading.
    if (req.query.preview === '1') return res.json({ success: true, data: { filename: transitDelayFilename(report), sheets: await workbookPreview(buffer) } });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${transitDelayFilename(report)}"`);
    res.send(buffer);
  } catch (error) {
    logger.error({ err: error }, 'Failed to export daily delay report');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to export the delay report' } });
  }
};

/**
 * GET /reports/unpriced-trips?startDate&endDate — finished trips with no price: they show as
 * zero revenue in every profit report until someone sets the price.
 */
export const getUnpricedTrips = async (req: Request, res: Response) => {
  try {
    const { loadTripProfitability } = await import('../services/tripProfitability/loader');
    const s = (k: string) => (typeof req.query[k] === 'string' && req.query[k] ? String(req.query[k]) : undefined);
    const data = await loadTripProfitability({ from: s('startDate'), to: s('endDate'), only: 'unpriced', group: 'trip', sort: 'date', dir: 'desc', per_page: '200' });
    res.json({ success: true, data: { range: data.range, total: data.meta.total, rows: data.rows } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to load unpriced trips');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load trips with no price' } });
  }
};
