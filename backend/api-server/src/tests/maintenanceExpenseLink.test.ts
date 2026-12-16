import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { prisma } from '../db';
import { syncSingleMaintenanceExpense, syncAllMaintenanceRecordsToExpenses } from '../utils/syncMaintenanceExpense';
import { deleteExpense, bulkDeleteExpenses, updateExpense, getExpenses } from '../controllers/expenseController';
import { deleteMaintenanceRecord, bulkDeleteMaintenanceRecords } from '../controllers/maintenanceController';

// A service order and the expense that mirrors it are deleted together, from either side, and
// a deleted one doesn't come back on the next sync. Needs a database (DATABASE_URL).

function call(handler: (req: Request, res: Response) => unknown, req: Partial<Request>) {
  return new Promise<{ status: number; body: any }>((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(body: any) { resolve({ status, body }); return res; },
    };
    Promise.resolve(handler({ params: {}, query: {}, body: {}, ...req } as Request, res)).catch((e) => resolve({ status: 599, body: e }));
  });
}

let n = 0;
async function order(over: Record<string, unknown> = {}) {
  n += 1;
  const v = await prisma.vehicle.create({ data: { plate_number: `TST-${Date.now()}-${n}`, asset_type: 'Flatbed', capacity_kg: 1000 } as any });
  const r = await prisma.maintenanceRecord.create({
    data: { ref_id: `MNT-T${Date.now()}${n}`, vehicleId: v.id, workshop_name: 'Test Workshop', maintenance_type: 'Repair', service_date: new Date(), start_date: new Date(), odometer_reading: 1, cost: 500, status: 'Completed', payment_status: 'Pending', ...over } as any,
  });
  await syncSingleMaintenanceExpense(r.id);
  const e = await prisma.expense.findFirst({ where: { ref_id: `EXP-MNT-${r.ref_id}` } });
  assert.ok(e, 'the order got its expense');
  return { r, e: e!, v };
}

test('deleting the expense deletes its service order, and the next sync does not bring it back', async () => {
  const { r, e } = await order();
  const out = await call(deleteExpense, { params: { id: e.id } as any });
  assert.equal(out.status, 200);
  assert.equal(out.body.data.maintenance_deleted, r.ref_id);
  assert.equal(await prisma.maintenanceRecord.count({ where: { id: r.id } }), 0);
  await syncAllMaintenanceRecordsToExpenses();
  assert.equal(await prisma.expense.count({ where: { ref_id: e.ref_id } }), 0);
});

test('deleting the service order deletes its expense', async () => {
  const { r, e } = await order();
  const out = await call(deleteMaintenanceRecord, { params: { id: r.id } as any });
  assert.equal(out.status, 200);
  assert.equal(await prisma.expense.count({ where: { id: e.id } }), 0);
});

test('bulk delete, both lists; an id already gone is skipped', async () => {
  const a = await order();
  const b = await order();
  const plain = await prisma.expense.create({ data: { ref_id: `EXP-T${Date.now()}`, category: 'Fuel', status: 'Paid', amount: 10, expense_date: new Date() } as any });
  const out = await call(bulkDeleteExpenses, { body: { ids: [a.e.id, plain.id, a.e.id] } });
  assert.equal(out.body.data.deleted, 2);
  assert.deepEqual(out.body.data.maintenance_deleted, [a.r.ref_id]);
  assert.equal(await prisma.maintenanceRecord.count({ where: { id: a.r.id } }), 0);

  const m = await call(bulkDeleteMaintenanceRecords, { body: { ids: [b.r.id, a.r.id] } });
  assert.equal(m.body.data.deleted, 1);
  assert.equal(m.body.data.expenses_deleted, 1);
  assert.equal(await prisma.expense.count({ where: { id: b.e.id } }), 0);
});

test('a deleted open order lets its truck out of the workshop', async () => {
  const { r, v } = await order({ status: 'In_Progress' });
  await prisma.vehicle.update({ where: { id: v.id }, data: { status: 'Maintenance' } as any });
  await call(deleteMaintenanceRecord, { params: { id: r.id } as any });
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } }))!.status, 'Available');
});

test("a service order's expense: payment is set on the order, other edits are refused", async () => {
  const { r, e } = await order();
  const edit = await call(updateExpense, { params: { id: e.id } as any, body: { amount: 1 } });
  assert.equal(edit.status, 409);
  assert.equal(edit.body.error.code, 'MAINTENANCE_LINKED');

  const paid = await call(updateExpense, { params: { id: e.id } as any, body: { status: 'Paid' } });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal((await prisma.maintenanceRecord.findUnique({ where: { id: r.id } }))!.payment_status, 'Paid');
  // The list's sync keeps it paid now (it used to flip back to To pay)
  await syncAllMaintenanceRecordsToExpenses();
  assert.equal((await prisma.expense.findUnique({ where: { id: e.id } }))!.status, 'Paid');

  const open = await order({ status: 'In_Progress' });
  const early = await call(updateExpense, { params: { id: open.e.id } as any, body: { status: 'Paid' } });
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, 'MAINTENANCE_OPEN');
});

test('a reused order number takes over the deleted expense row instead of getting none', async () => {
  const { r, e } = await order();
  // As the old code left it: the order gone, its expense soft-deleted
  await prisma.expense.update({ where: { id: e.id }, data: { deletedAt: new Date() } });
  await prisma.maintenanceRecord.delete({ where: { id: r.id } });
  const again = await prisma.maintenanceRecord.create({
    data: { ref_id: r.ref_id, vehicleId: r.vehicleId, workshop_name: 'New Workshop', maintenance_type: 'Routine', service_date: new Date(), odometer_reading: 1, cost: 75, status: 'Completed' } as any,
  });
  await syncSingleMaintenanceExpense(again.id);
  const row = await prisma.expense.findUnique({ where: { id: e.id } });
  assert.equal(row!.deletedAt, null);
  assert.equal(Number(row!.amount), 75);
  assert.equal(row!.payee, 'New Workshop');
});

test('the list says which service order an expense comes from', async () => {
  const { r, e } = await order();
  const out = await call(getExpenses, { query: { per_page: '500' } as any });
  const row = out.body.data.find((x: any) => x.id === e.id);
  assert.equal(row.maintenance.id, r.id);
  assert.equal(out.body.data.find((x: any) => !x.ref_id?.startsWith('EXP-MNT-'))?.maintenance ?? null, null);
});

test.after(() => prisma.$disconnect());
