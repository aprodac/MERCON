import { Router } from 'express';
import {
  getExpenses,
  getExpenseSummary,
  getExpenseLedger,
  postExpenseLedger,
  postUnpostedExpenses,
  getExpenseLedgerSetup,
  updateExpenseLedgerSetup,
  getExpenseById,
  getExpensePdf,
  createExpense,
  updateExpense,
  deleteExpense,
  bulkDeleteExpenses,
} from '../controllers/expenseController';
import { scanReceipt } from '../controllers/receiptScanController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';

const router = Router();

router.use(authenticateJWT);
router.use(authorizeRoles('Admin', 'Operator'));
router.use(requireModuleEnabled('expenses'));

router.get('/', getExpenses);
// Before '/:id', which would otherwise match it
router.get('/summary', getExpenseSummary);
// Read a receipt photo (already uploaded via POST /upload) to fill a new expense — reads only, saves nothing.
router.post('/scan-receipt', scanReceipt);
router.get('/ledger/setup', getExpenseLedgerSetup);
// Which accounts expenses post to, and bulk posting: Admin only
router.put('/ledger/setup', authorizeRoles('Admin'), updateExpenseLedgerSetup);
router.post('/ledger/post-unposted', authorizeRoles('Admin'), postUnpostedExpenses);
router.post('/', createExpense);
// Several at once (before '/:id')
router.post('/bulk-delete', bulkDeleteExpenses);
router.get('/:id', getExpenseById);
router.get('/:id/pdf', getExpensePdf);
router.patch('/:id', updateExpense);
router.delete('/:id', deleteExpense);
router.get('/:id/ledger', getExpenseLedger);
router.post('/:id/ledger', postExpenseLedger);

export default router;
