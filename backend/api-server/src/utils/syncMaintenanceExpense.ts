import { prisma } from '../db';
import { logger } from './logger';
import { syncExpenseLedger } from './expenseLedger';
import { syncVehicleMaintenanceStatus } from './vehicleMaintenanceStatus';

/**
 * A service order's expense carries its key twice: ref_id `EXP-MNT-<key>` and a `[MNT-<key>]`
 * tag at the start of the description, where key is the order's ref_id (MNT-003), or the first
 * six characters of its id for an order without one.
 */
const mirrorKey = (record: { ref_id: string | null; id: string }) => record.ref_id || record.id.slice(0, 6);
const mirrorWhere = (key: string) => ({
  category: 'Maintenance',
  OR: [{ ref_id: `EXP-MNT-${key}` }, { description: { contains: `[MNT-${key}]` } }],
});

/** The key of the service order an expense mirrors, or null for an expense entered by hand. */
export function maintenanceKeyOfExpense(e: { category: string; ref_id: string | null; description: string | null }): string | null {
  if (e.category !== 'Maintenance') return null;
  if (e.ref_id?.startsWith('EXP-MNT-')) return e.ref_id.slice('EXP-MNT-'.length) || null;
  const tag = e.description?.match(/^\[MNT-([^\]]+)\]/);
  return tag ? tag[1] : null;
}

export type MaintenanceLink = { id: string; ref_id: string | null; status: string; payment_status: string | null };

/**
 * The service orders a page of expenses mirrors, keyed by expense id. An expense whose order is
 * gone maps to nothing.
 */
export async function maintenanceLinks(
  expenses: { id: string; category: string; ref_id: string | null; description: string | null }[],
): Promise<Map<string, MaintenanceLink>> {
  const keyed = expenses.map((e) => ({ id: e.id, key: maintenanceKeyOfExpense(e) })).filter((x): x is { id: string; key: string } => !!x.key);
  const out = new Map<string, MaintenanceLink>();
  if (keyed.length === 0) return out;
  const records = await prisma.maintenanceRecord.findMany({
    where: { deletedAt: null, ref_id: { in: [...new Set(keyed.map((k) => k.key))] } },
    select: { id: true, ref_id: true, status: true, payment_status: true },
  });
  const byKey = new Map(records.map((r) => [r.ref_id as string, r]));
  for (const k of keyed) {
    const r = byKey.get(k.key);
    if (r) out.set(k.id, r);
  }
  return out;
}

/**
 * Deletes a service order together with its cost lines and the expense that mirrors it, takes
 * that expense back out of the ledger (reversed today, so closed periods keep their figures) and
 * lets the truck out of the workshop if this was its open order.
 */
export async function deleteMaintenanceWithExpense(recordId: string, userId?: string): Promise<{ expenseIds: string[] } | null> {
  const record = await prisma.maintenanceRecord.findUnique({ where: { id: recordId }, select: { id: true, ref_id: true, vehicleId: true } });
  if (!record) return null;
  const mirrored = await prisma.expense.findMany({ where: mirrorWhere(mirrorKey(record)), select: { id: true } });
  const expenseIds = mirrored.map((m) => m.id);
  await prisma.$transaction([
    prisma.expense.deleteMany({ where: { id: { in: expenseIds } } }),
    prisma.maintenanceRecord.delete({ where: { id: record.id } }),
  ]);
  for (const id of expenseIds) await syncExpenseLedger(id, userId);
  await syncVehicleMaintenanceStatus(record.vehicleId);
  return { expenseIds };
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * MAINTENANCE -> EXPENSE AUTOMATIC REFLECTION SYSTEM (3 R's Implementation)
 * Synchronizes Vehicle Maintenance records directly into the Expenses ledger.
 * 
 *  - Readability: Clean, explicit mapping between Maintenance and Expense models.
 *  - Reusability: Callable on maintenance create, update, delete, and list queries.
 *  - Refactoring & Robustness: Prevents duplicate expenses and guarantees financial integrity.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function syncSingleMaintenanceExpense(maintenanceId: string): Promise<void> {
  try {
    const record = await prisma.maintenanceRecord.findUnique({
      where: { id: maintenanceId },
      include: { vehicle: true },
    });

    if (!record) return;

    const key = mirrorKey(record);
    const expRefId = `EXP-MNT-${key}`;
    const mntTag = `[MNT-${key}]`;

    // If maintenance record is deleted, delete corresponding expense
    if (record.deletedAt) {
      await prisma.expense.updateMany({
        where: {
          category: 'Maintenance',
          OR: [{ ref_id: expRefId }, { description: { contains: mntTag } }],
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });
      const gone = await prisma.expense.findMany({ where: { category: 'Maintenance', OR: [{ ref_id: expRefId }, { description: { contains: mntTag } }] }, select: { id: true } });
      for (const g of gone) await syncExpenseLedger(g.id);
      return;
    }

    const amount = Number(record.cost) || 0;
    const vatAmount = Number(record.vat_amount) || 0;
    // Paid only once the work is done and the workshop is marked paid; otherwise it's owed
    const status = record.status === 'Completed' && record.payment_status !== 'Pending' ? 'Paid' : 'Pending';
    const paymentAccountId = status === 'Paid' ? record.paymentAccountId : null;
    const payee = record.workshop_name?.trim() || 'Maintenance Workshop';
    const expenseDate = record.start_date || record.service_date || record.createdAt || new Date();
    const vehiclePlate = record.vehicle?.plate_number ? ` (${record.vehicle.plate_number})` : '';
    const description = `${mntTag} ${record.maintenance_type || 'Repair'}: ${record.work_done || record.remarks || 'Vehicle Maintenance'}${vehiclePlate}`;

    // Find existing matching expense record (active or soft-deleted)
    const existingExpense = await prisma.expense.findFirst({
      where: {
        category: 'Maintenance',
        OR: [{ ref_id: expRefId }, { description: { contains: mntTag } }],
      },
      // A live row before a deleted one
      orderBy: { deletedAt: { sort: 'asc', nulls: 'first' } },
    });

    if (existingExpense) {
      // Order numbers are reused after a delete, so a soft-deleted expense of an older order with
      // this number can be left behind. Its ref_id is unique, which blocked the new order from ever
      // getting an expense: take the row over instead.
      const revived = !!existingExpense.deletedAt;
      // Runs on every expenses list load: only touch the row (and the ledger) when something changed
      const changed =
        revived ||
        Number(existingExpense.amount) !== amount ||
        Number(existingExpense.vat_amount) !== vatAmount ||
        existingExpense.paymentAccountId !== paymentAccountId ||
        existingExpense.status !== status ||
        existingExpense.payee !== payee ||
        existingExpense.vehicleId !== record.vehicleId ||
        existingExpense.expense_date.getTime() !== new Date(expenseDate).getTime() ||
        existingExpense.description !== description;
      if (!changed) return;
      await prisma.expense.update({
        where: { id: existingExpense.id },
        data: {
          amount,
          vat_amount: vatAmount,
          paymentAccountId,
          status,
          ...(status === 'Pending' ? { bank_fee: 0, transfer_way: null } : {}),
          payee,
          vehicleId: record.vehicleId,
          expense_date: expenseDate,
          description,
          ...(revived ? { deletedAt: null, deleted_by: null, isActive: true, created_by: record.created_by } : {}),
        },
      });
      await syncExpenseLedger(existingExpense.id);
    } else {
      const created = await prisma.expense.create({
        data: {
          ref_id: expRefId,
          category: 'Maintenance',
          status,
          vehicleId: record.vehicleId,
          payee,
          amount,
          vat_amount: vatAmount,
          paymentAccountId,
          currency: 'SAR',
          expense_date: expenseDate,
          description,
          created_by: record.created_by,
        },
      });
      await syncExpenseLedger(created.id);
    }
  } catch (error) {
    logger.error({ err: error, maintenanceId }, 'Failed to sync maintenance record to expenses');
  }
}

/**
 * Sweeps all active Maintenance Records and ensures every record is present in the Expenses table.
 */
export async function syncAllMaintenanceRecordsToExpenses(): Promise<void> {
  try {
    const allRecords = await prisma.maintenanceRecord.findMany({
      where: { deletedAt: null },
      select: { id: true },
    });

    for (const rec of allRecords) {
      await syncSingleMaintenanceExpense(rec.id);
    }
  } catch (error) {
    logger.error({ err: error }, 'Failed to sweep and sync maintenance records to expenses');
  }
}
