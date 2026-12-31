import { Response } from 'express';
import { prisma } from '../db';
import { AuthenticatedRequest } from '../middlewares/auth';
import { logAuditEvent } from '../services/auditService';
import {
  BackupError, decodeNote, findBackup, isLate, isOnline, jobActive, queuedRequests, readState, sendRequest,
} from '../services/backups/backupControl';
import { logger } from '../utils/logger';

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof BackupError) {
    return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
  }
  logger.error({ err: error }, fallback);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: fallback } });
};

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** Work entered since `since`, which going back would take away. ZATCA: invoices the tax authority already has. */
async function countSince(since: Date) {
  const createdAt = { gt: since };
  const [trips, invoices, payments, expenses, customers, drivers, quotations, documents, zatcaInvoices, zatcaCredits, zatca] = await Promise.all([
    prisma.trip.count({ where: { createdAt } }),
    prisma.invoice.count({ where: { createdAt } }),
    prisma.invoicePayment.count({ where: { createdAt } }),
    prisma.expense.count({ where: { createdAt } }),
    prisma.customer.count({ where: { createdAt } }),
    prisma.driver.count({ where: { createdAt } }),
    prisma.quotation.count({ where: { createdAt } }),
    prisma.document.count({ where: { createdAt } }),
    prisma.invoice.count({ where: { zatca_submitted_at: { gt: since } } }),
    prisma.creditNote.count({ where: { zatca_submitted_at: { gt: since } } }),
    prisma.zatcaConfig.findFirst({ select: { environment: true } }),
  ]);
  return {
    added: { trips, invoices, payments, expenses, customers, drivers, quotations, documents },
    /** Live e-invoices sent since: their numbering and hash chain can't be rolled back, so the restore is refused. */
    zatca_sent: zatca?.environment === 'Production' ? zatcaInvoices + zatcaCredits : 0,
  };
}

/** GET /settings/backups — the list, what is running and whether backups are on time. Superadmin. */
export const getBackups = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const state = await readState();
    if (!state) return res.json({ success: true, data: { configured: false } });

    const ids = [...new Set([...state.backups.map((b) => b.by), state.job?.by].filter(Boolean) as string[])];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? null;
    const job = state.job;

    res.json({
      success: true,
      data: {
        configured: true,
        online: isOnline(state),
        late: isLate(state),
        every_hours: state.every_hours,
        undo_days: state.undo_days,
        free_mb: state.free_mb,
        queued: (await queuedRequests()) > 0,
        backups: state.backups.map((b) => ({
          file: b.file, kind: b.kind, created_at: iso(b.created), bytes: b.bytes, checked: b.checked, by: nameOf(b.by), note: b.note ? decodeNote(b.note) : null,
        })),
        undo: state.undo ? { switched_at: iso(state.undo.switched), until: iso(state.undo.until) } : null,
        job: job
          ? {
              id: job.id, type: job.type, phase: job.phase, active: jobActive(job), error: job.error || null, by: nameOf(job.by),
              started_at: iso(job.started), finished_at: job.finished ? iso(job.finished) : null,
              backup_at: job.file ? (findBackup(state, job.file) ? iso(findBackup(state, job.file)!.created) : null) : null,
            }
          : null,
      },
    });
  } catch (error) {
    fail(res, error, "Couldn't load the backups.");
  }
};

/** Where a restore or undo would go back to. */
async function pointInTime(file: unknown): Promise<Date> {
  const state = await readState();
  if (!state) throw new BackupError('Backups are not set up on this server.', 503, 'BACKUP_OFFLINE');
  if (file === 'undo') {
    if (!state.undo) throw new BackupError('There is nothing to undo.', 409, 'NOTHING_TO_UNDO');
    return new Date(state.undo.switched * 1000);
  }
  const backup = findBackup(state, file);
  if (!backup) throw new BackupError('That backup is no longer on the server.', 404, 'BACKUP_NOT_FOUND');
  return new Date(backup.created * 1000);
}

/** GET /settings/backups/impact?file=<name>|undo — what was added since then and would go. Superadmin. */
export const getBackupImpact = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const since = await pointInTime(req.query.file);
    res.json({ success: true, data: { since: since.toISOString(), ...(await countSince(since)) } });
  } catch (error) {
    fail(res, error, "Couldn't work out what would change.");
  }
};

/** POST /settings/backups { note? } — back up now. Superadmin. */
export const createBackup = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const id = await sendRequest('backup', { by: req.user?.id, note });
    await logAuditEvent({ req, action: 'BACKUP_REQUESTED', entityType: 'Settings', entityId: id, metadata: { note: note || null } });
    res.status(202).json({ success: true, data: { id } });
  } catch (error) {
    fail(res, error, "Couldn't start the backup.");
  }
};

async function goBack(req: AuthenticatedRequest, res: Response, file: string | null) {
  if (req.body?.confirm !== 'GO BACK') {
    return res.status(400).json({ success: false, error: { code: 'CONFIRM_REQUIRED', message: 'Type GO BACK to confirm.' } });
  }
  const since = await pointInTime(file ?? 'undo');
  const { zatca_sent } = await countSince(since);
  if (zatca_sent > 0) {
    throw new BackupError(
      `${zatca_sent} e-invoice(s) were sent to ZATCA after this time. Going back would lose them here while ZATCA still has them, so it is not possible.`,
      409, 'ZATCA_SENT',
    );
  }
  const id = await sendRequest(file ? 'restore' : 'undo', { file: file ?? undefined, by: req.user?.id });
  await logAuditEvent({ req, action: file ? 'BACKUP_RESTORE_REQUESTED' : 'BACKUP_UNDO_REQUESTED', entityType: 'Settings', entityId: file ?? 'undo' });
  return res.status(202).json({ success: true, data: { id } });
}

/** POST /settings/backups/:file/restore { confirm: 'GO BACK' } — the whole system goes back to that backup. Superadmin. */
export const restoreBackup = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await goBack(req, res, String(req.params.file));
  } catch (error) {
    fail(res, error, "Couldn't start going back.");
  }
};

/** POST /settings/backups/undo { confirm: 'GO BACK' } — return to the data from before the last restore. Superadmin. */
export const undoRestore = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await goBack(req, res, null);
  } catch (error) {
    fail(res, error, "Couldn't start the undo.");
  }
};
