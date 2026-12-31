import { Router } from 'express';
import {
  getTrialBalance,
  getProfitAndLoss,
  getBalanceSheet,
  getCashFlow,
  getGeneralLedger,
  getGeneralLedgerSummary,
  getGeneralLedgerMonthly,
} from '../controllers/financeReportsController';
import { getARAgeing, getAPAgeing } from '../controllers/ageingReportsController';
import { getCustomerStatementLedger, getCustomerStatementPdf } from '../controllers/customerStatementController';
import { getTripProfitability } from '../controllers/tripProfitabilityController';
import { getVatReturn } from '../controllers/vatReturnController';
import { getFinanceDashboard } from '../controllers/financeDashboardController';
import { getProfitOverview } from '../controllers/profitReportsController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('finance'));

router.get('/dashboard', getFinanceDashboard);
// The Profit page's overview, for companies with Finance on and Reports off too
router.get('/dashboard/profit', getProfitOverview);
router.get('/reports/trial-balance', getTrialBalance);
router.get('/reports/profit-and-loss', getProfitAndLoss);
router.get('/reports/balance-sheet', getBalanceSheet);
router.get('/reports/ar-ageing', getARAgeing);
router.get('/reports/ap-ageing', getAPAgeing);
router.get('/reports/customer-statement', getCustomerStatementLedger);
router.get('/reports/customer-statement/pdf', getCustomerStatementPdf);
router.get('/reports/cash-flow', getCashFlow);
router.get('/reports/trip-profitability', getTripProfitability);
router.get('/reports/vat-return', getVatReturn);
router.get('/reports/general-ledger/summary', getGeneralLedgerSummary);
router.get('/reports/general-ledger/monthly', getGeneralLedgerMonthly);
router.get('/reports/general-ledger', getGeneralLedger);

export default router;

