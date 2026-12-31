import { Router } from 'express';
import { getModuleHistory, getPublicSettings, getSettings, updateSettings, updateTimezone, updateInvoiceLetterhead, updateSupportWhatsapp, updateBataSettings, updateAdvanceAccounts, getSystemHealth, getAuditLogs, updateAssistantConfig } from '../controllers/settingsController';
import { validate } from '../middlewares/validate';
import { advanceAccountsBody, assistantConfigBody } from '../schemas';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireSuperAdmin } from '../middlewares/rbac';
import { updateDriverAppMinVersion } from '../controllers/driverPhoneController';
import { getDataCleanupPreview, runDataCleanup } from '../controllers/dataCleanupController';
import { getServerSnapshot, createServerSnapshot } from '../controllers/serverSnapshotController';
import { createBackup, getBackupImpact, getBackups, restoreBackup, undoRestore } from '../controllers/backupController';
import { getEtaAccuracy } from '../controllers/etaAccuracyController';
import { planSummary } from '../services/plan/access';

const router = Router();

// Unauthenticated: the login page needs branding before anyone is signed in.
router.get('/public', getPublicSettings);

router.use(authenticateJWT);
router.get('/', getSettings);

// Linaul plan, limits with usage, trial and access: the web shows a banner from it (Admin, Operator).
router.get('/plan', authorizeRoles('Admin', 'Operator'), async (_req, res) => {
  try { res.json({ success: true, data: await planSummary() }); }
  catch { res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not read the plan' } }); }
});

// Superadmin diagnostics & audit logs
router.get('/health', requireSuperAdmin, getSystemHealth);
router.get('/audit-logs', requireSuperAdmin, getAuditLogs);
// Settings → Modules change history; Admins see the page read-only, so they may read it too.
router.get('/module-history', authorizeRoles('Admin'), getModuleHistory);
// Clear test / demo data from a dev deployment (refused on non-dev databases)
router.get('/data-cleanup', requireSuperAdmin, getDataCleanupPreview);
router.post('/data-cleanup', requireSuperAdmin, runDataCleanup);
// This server's Hostinger snapshot (one per VPS; a new one replaces it). Restore stays in hPanel.
router.get('/server-snapshot', requireSuperAdmin, getServerSnapshot);
router.post('/server-snapshot', requireSuperAdmin, createServerSnapshot);
// Database backups and going back to one (scripts/backup/worker.sh does the work)
router.get('/backups', requireSuperAdmin, getBackups);
router.post('/backups', requireSuperAdmin, createBackup);
router.post('/backups/undo', requireSuperAdmin, undoRestore);
router.get('/backups/impact', requireSuperAdmin, getBackupImpact);
router.post('/backups/:file/restore', requireSuperAdmin, restoreBackup);
// How far ETAs were off, once trucks arrived (EtaPrediction vs actual arrival)
router.get('/eta-accuracy', authorizeRoles('Admin', 'Operator'), getEtaAccuracy);

// Timezone is operational config the client's own Admin owns
router.put('/timezone', authorizeRoles('Admin'), updateTimezone);
// The printed tax invoice's letterhead, stamp and contact lines
router.put('/invoice-letterhead', authorizeRoles('Admin'), updateInvoiceLetterhead);
router.put('/support-whatsapp', authorizeRoles('Admin'), updateSupportWhatsapp);
router.put('/bata', authorizeRoles('Admin'), updateBataSettings);
router.put('/advance-accounts', authorizeRoles('Admin'), validate({ body: advanceAccountsBody }), updateAdvanceAccounts);
router.put('/assistant', authorizeRoles('Admin'), validate({ body: assistantConfigBody }), updateAssistantConfig);
router.put('/driver-app-version', authorizeRoles('Admin'), updateDriverAppMinVersion);

router.put('/', requireSuperAdmin, updateSettings);

export default router;
