import { Router } from 'express';
import { getSummary, getFleetPerformance, getDriverPerformance, getRevenueReport, getCustomReport } from '../controllers/reportsController';
import { getDelayLog, getDelayGrid, getDelayAnalysis } from '../controllers/delayReportsController';
import { getTransitDelayReport, exportTransitDelayReport, getUnpricedTrips } from '../controllers/transitDelayController';
import { getProfitReport, exportProfitReport, getProfitOverview, getProfitRanking, getProfitDetail } from '../controllers/profitReportsController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));

// Dashboard summary KPIs + trip distribution + monthly revenue chart
router.get('/summary', getSummary);

// Gated Reports module sub-routes
router.use(requireModuleEnabled('reports'));

// Fleet utilization per vehicle
router.get('/fleet', getFleetPerformance);

// Driver performance metrics
router.get('/drivers', getDriverPerformance);

// Revenue breakdown by month — this *is* the invoice report, so it needs
// invoices on top of the router-level 'reports' gate.
router.get('/revenue', requireModuleEnabled('invoices'), getRevenueReport);

// Instant Custom Reports
router.get('/custom', getCustomReport);

// Delay reporting. All three take the same filters (date range, customer,
// driver, vehicle, reason) so one filter bar on the page drives every view.
router.get('/delays', getDelayLog);
router.get('/delays/grid', getDelayGrid);
router.get('/delays/analysis', getDelayAnalysis);

// Daily delay report: one row per trip leg, transit time planned vs taken (like the JDL
// report), filterable per driver / vehicle / route, and the same as an Excel file.
router.get('/delays/transit', getTransitDelayReport);
router.get('/delays/transit/export', exportTransitDelayReport);

// Finished trips with no price (zero revenue in every profit report until fixed).
router.get('/unpriced-trips', getUnpricedTrips);

// Profit per customer / truck / route (+ on-time) / driver / trip — the finance figures, so the finance
// module too. The Profit page's three reads come first: '/profit/:kind' would swallow 'overview'.
router.get('/profit/overview', requireModuleEnabled('finance'), getProfitOverview);
router.get('/profit/rank/:by', requireModuleEnabled('finance'), getProfitRanking);
router.get('/profit/detail/:by', requireModuleEnabled('finance'), getProfitDetail);
router.get('/profit/:kind', requireModuleEnabled('finance'), getProfitReport);
router.get('/profit/:kind/export', requireModuleEnabled('finance'), exportProfitReport);

export default router;
