/**
 * GET /reports/profit/customers | trucks | routes ?startDate&endDate — the operator app's profit
 * reports; /reports/profit/:kind/export — the same as .xlsx. Admin and Operator, finance module on
 * (same as the web's finance reports).
 */
import { workbookPreview } from '../services/reports/workbookPreview';
import { Request, Response } from 'express';
import { logger } from '../utils/logger';
import { customerProfit, routeProfit, truckProfit, type ProfitQuery } from '../services/reports/profitReports';
import { profitWorkbook } from '../services/reports/profitExcel';

const KINDS = { customers: customerProfit, trucks: truckProfit, routes: routeProfit } as const;
type Kind = keyof typeof KINDS;
const asQuery = (req: Request): ProfitQuery => {
  const s = (k: string) => (typeof req.query[k] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query[k])) ? String(req.query[k]) : undefined);
  return { startDate: s('startDate'), endDate: s('endDate') };
};

export const getProfitReport = async (req: Request, res: Response) => {
  const kind = req.params.kind as Kind;
  if (!(kind in KINDS)) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such report' } });
  try {
    res.json({ success: true, data: await KINDS[kind](asQuery(req)) });
  } catch (error) {
    logger.error({ err: error, kind }, 'Failed to build profit report');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the profit report' } });
  }
};

export const exportProfitReport = async (req: Request, res: Response) => {
  const kind = req.params.kind as Kind;
  if (!(kind in KINDS)) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such report' } });
  try {
    const q = asQuery(req);
    const buffer = await profitWorkbook(kind, await KINDS[kind](q));
    const range = q.startDate && q.endDate ? `_${q.startDate}_${q.endDate}` : '';
    // ?preview=1: the same file's sheets as JSON, shown in the app before downloading.
    if (req.query.preview === '1') return res.json({ success: true, data: { filename: `profit-by-${kind}${range}.xlsx`, sheets: await workbookPreview(buffer) } });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="profit-by-${kind}${range}.xlsx"`);
    res.send(buffer);
  } catch (error) {
    logger.error({ err: error, kind }, 'Failed to export profit report');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to export the profit report' } });
  }
};
