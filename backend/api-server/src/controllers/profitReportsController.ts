/**
 * GET /reports/profit/customers | trucks | routes | drivers | trips ?startDate&endDate — the operator app's profit
 * reports; /reports/profit/:kind/export — the same as .xlsx. Admin and Operator, finance module on
 * (same as the web's finance reports).
 *
 * The Profit page: GET /reports/profit/overview · /reports/profit/rank/:by · /reports/profit/detail/:by?id=
 * (by = customers | trucks | routes | drivers), each against the period before.
 */
import { workbookPreview } from '../services/reports/workbookPreview';
import { Request, Response } from 'express';
import { logger } from '../utils/logger';
import { customerProfit, driverProfit, routeProfit, tripProfit, truckProfit, type ProfitQuery } from '../services/reports/profitReports';
import { PROFIT_BY, profitDetail, profitOverview, profitRanking, type ProfitBy } from '../services/reports/profitPage';
import { profitWorkbook } from '../services/reports/profitExcel';

const KINDS = { customers: customerProfit, trucks: truckProfit, routes: routeProfit, drivers: driverProfit, trips: tripProfit } as const;
type Kind = keyof typeof KINDS;
const asQuery = (req: Request): ProfitQuery => {
  const s = (k: string) => (typeof req.query[k] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query[k])) ? String(req.query[k]) : undefined);
  return { startDate: s('startDate'), endDate: s('endDate') };
};

export const getProfitReport = async (req: Request, res: Response) => {
  const kind = req.params.kind as Kind;
  if (!Object.hasOwn(KINDS, kind)) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such report' } });
  try {
    res.json({ success: true, data: await KINDS[kind](asQuery(req)) });
  } catch (error) {
    logger.error({ err: error, kind }, 'Failed to build profit report');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the profit report' } });
  }
};

export const exportProfitReport = async (req: Request, res: Response) => {
  const kind = req.params.kind as Kind;
  if (!Object.hasOwn(KINDS, kind)) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such report' } });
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

const failed = (res: Response, error: unknown, what: string) => {
  logger.error({ err: error, what }, 'Failed to build the profit page');
  res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the profit report' } });
};
const notFound = (res: Response) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such report' } });

export const getProfitOverview = async (req: Request, res: Response) => {
  try {
    res.json({ success: true, data: await profitOverview(asQuery(req)) });
  } catch (error) { failed(res, error, 'overview'); }
};

export const getProfitRanking = async (req: Request, res: Response) => {
  const by = req.params.by as ProfitBy;
  if (!PROFIT_BY.includes(by)) return notFound(res);
  try {
    res.json({ success: true, data: await profitRanking(by, asQuery(req)) });
  } catch (error) { failed(res, error, `rank ${by}`); }
};

export const getProfitDetail = async (req: Request, res: Response) => {
  const by = req.params.by as ProfitBy;
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  if (!PROFIT_BY.includes(by) || !id) return notFound(res);
  try {
    const data = await profitDetail(by, id, asQuery(req));
    if (!data) return notFound(res);
    res.json({ success: true, data });
  } catch (error) { failed(res, error, `detail ${by}`); }
};
