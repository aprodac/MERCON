/** Fines and charges from a salary, driver leave on the sheet, work on a day off. Needs a database. Run: npm run test:salary-charges-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { getEnabledModules } from '../controllers/settingsController';
import { findLeaveClash } from '../services/driverLeave';
import { setAttendance } from '../services/payroll/attendance';
import { addCharge, changeCharge, chargeOfExpense, dropExpenseCharge, listCharges, openCharges, stopCharge } from '../services/payroll/charges';
import { syncDriverLeave } from '../services/payroll/driverLeaveSync';
import { createRun, runDetail } from '../services/payroll/runs';
import { addSalary } from '../services/payroll/salaries';

const ts = Date.now();
const M1 = '2016-03'; const M2 = '2016-04'; // no other data that far back; 4 March 2016 is a Friday
const d = (n: number) => `${M1}-${String(n).padStart(2, '0')}`;

test('fines and charges, driver leave and days off', async (t) => {
  let emp = ''; let drv = ''; let driverId = ''; let run1 = ''; let run2 = ''; let expense = '';
  const item = async (run: string, id = emp) => (await runDetail(run)).items.find((i) => i.employee_id === id)!;
  const base = { reason: 'Traffic fine', date: d(2), start_month: M1 };
  const leaves = async () => (await prisma.employeeLeave.findMany({ where: { employeeId: drv }, orderBy: { start_date: 'asc' } })).map((l) => `${l.type} ${l.start_date.toISOString().slice(5, 10)}..${l.end_date.toISOString().slice(5, 10)} ${l.pay_percent}`);
  /** What approving does to a charge, without the ledger setup approval needs. */
  const approve = async (run: string) => {
    const i = await item(run);
    await prisma.salaryChargeTake.createMany({ data: i.charges.map((c) => ({ chargeId: c.id, payrollItemId: i.id, amount: c.amount })) });
    await prisma.payrollRun.update({ where: { id: run }, data: { status: 'Approved' } });
  };

  t.before(async () => {
    assert.ok((await getEnabledModules()).has('payroll'), 'payroll module is on');
    emp = (await prisma.employee.create({ data: { ref_id: `EMP-C1-${ts}`, full_name: `Charge Office ${ts}`, joining_date: new Date('2015-01-01') } })).id;
    driverId = (await prisma.driver.create({ data: { first_name: 'Charge', last_name: `Driver ${ts}`, license_number: `CH${ts}`, license_expiry: new Date('2030-01-01') } })).id;
    drv = (await prisma.employee.create({ data: { ref_id: `EMP-C2-${ts}`, driverId, full_name: 'x', joining_date: new Date('2015-01-01') } })).id;
    await prisma.$transaction(async (tx) => {
      await addSalary(tx, { employeeId: emp }, { base_salary: 3000, allowances: 0, effective_from: '2015-01-01' }, 'Asia/Riyadh');
      await addSalary(tx, { driverId }, { base_salary: 3000, allowances: 0, effective_from: '2015-01-01' }, 'Asia/Riyadh');
    });
    expense = (await prisma.expense.create({ data: { ref_id: `EXP-C-${ts}`, category: 'Fines', amount: 500, expense_date: new Date(d(2)), driverId } })).id;
    run1 = (await createRun(M1)).id; run2 = (await createRun(M2)).id;
  });
  t.after(async () => {
    const people = { in: [emp, drv] };
    await prisma.salaryChargeTake.deleteMany({ where: { charge: { employeeId: people } } });
    await prisma.salaryCharge.deleteMany({ where: { employeeId: people } });
    await prisma.payrollItem.deleteMany({ where: { runId: { in: [run1, run2] } } });
    await prisma.payrollRun.deleteMany({ where: { id: { in: [run1, run2] } } });
    await prisma.driverLeave.deleteMany({ where: { driverId } });
    await prisma.expense.deleteMany({ where: { id: expense } });
    await prisma.driverSalary.deleteMany({ where: { OR: [{ employeeId: people }, { driverId }] } });
    await prisma.employee.deleteMany({ where: { id: people } });
    await prisma.driver.deleteMany({ where: { id: driverId } });
    await prisma.$disconnect();
  });

  let charge = '';
  await t.test('a fine shows in the open drafts, a part each month', async () => {
    charge = (await addCharge({ ...base, employee_id: emp, amount: 500, installment: 300 })).id;
    const i = await item(run1);
    assert.deepEqual([i.charge_deduction, i.net, i.charges[0].reason], [300, 2700, 'Traffic fine']);
  });
  await t.test('once a month is approved, the next one takes only the rest', async () => {
    await approve(run1);
    await changeCharge(charge, { reason: 'Traffic fine 2 Mar', installment: 300, start_month: M1 });
    const i = await item(run2);
    assert.deepEqual([i.charge_deduction, i.net], [200, 2800]);
    assert.equal((await item(run1)).net, 2700);
    const row = (await listCharges()).charges.find((c) => c.id === charge)!;
    assert.deepEqual([row.taken, row.remaining, row.history[0].month], [300, 200, M1]);
  });
  await t.test('nothing new starts in an approved month', async () => {
    await assert.rejects(addCharge({ ...base, employee_id: emp, amount: 50, installment: 50 }), /already approved/);
  });
  await t.test('a final settlement would take the rest, and stopping takes nothing more', async () => {
    assert.deepEqual((await openCharges(prisma, emp)).map((c) => c.remaining), [200]);
    assert.deepEqual(await stopCharge(charge), { removed: false });
    assert.equal((await item(run2)).net, 3000);
    assert.deepEqual(await openCharges(prisma, emp), []);
  });
  await t.test('from an expense: suggests its driver, once only, never more than it cost, and goes with it', async () => {
    assert.equal((await chargeOfExpense(expense)).suggested_employee_id, drv);
    await assert.rejects(addCharge({ ...base, start_month: M2, employee_id: drv, expense_id: expense, amount: 501, installment: 501 }), /more than the expense/);
    await addCharge({ ...base, start_month: M2, employee_id: drv, expense_id: expense, amount: 500, installment: 500 });
    await assert.rejects(addCharge({ ...base, start_month: M2, employee_id: drv, expense_id: expense, amount: 100, installment: 100 }), /already taken/);
    assert.equal((await item(run2, drv)).net, 2500);
    await dropExpenseCharge(expense);
    assert.equal((await item(run2, drv)).net, 3000);
  });
  await t.test('an expense already taken from pay can’t be deleted', async () => {
    const c = await addCharge({ ...base, start_month: M2, employee_id: emp, expense_id: expense, amount: 500, installment: 500 });
    await prisma.salaryChargeTake.create({ data: { chargeId: c.id, payrollItemId: (await item(run2)).id, amount: 100 } });
    await assert.rejects(dropExpenseCharge(expense), /can’t be deleted/);
    await prisma.salaryChargeTake.deleteMany({ where: { chargeId: c.id } });
    await stopCharge(c.id);
  });

  await t.test('approved driver leave goes on the sheet and into the draft; what is marked already wins', async () => {
    await prisma.payrollRun.update({ where: { id: run1 }, data: { status: 'Draft' } });
    await setAttendance([{ employee_id: drv, from: d(30), to: d(30), type: 'Sick', pay_percent: 100 }]);
    const l = await prisma.driverLeave.create({ data: { driverId, type: 'Unpaid', start_date: new Date(d(28)), end_date: new Date(`${M2}-02`), status: 'Approved' } });
    await syncDriverLeave(l.id);
    assert.deepEqual(await leaves(), ['Unpaid 03-28..03-29 0', 'Sick 03-30..03-30 100', 'Unpaid 03-31..04-02 0']);
    assert.deepEqual([(await item(run1, drv)).leave_days, (await item(run2, drv)).leave_days], [3, 2]);
    await syncDriverLeave(l.id); // twice changes nothing
    assert.equal((await leaves()).length, 3);
    // Shorter now
    await prisma.driverLeave.update({ where: { id: l.id }, data: { end_date: new Date(d(28)) } });
    await syncDriverLeave(l.id);
    assert.deepEqual(await leaves(), ['Unpaid 03-28..03-28 0', 'Sick 03-30..03-30 100']);
    // Cleared by hand, undone, then cancelled: it still goes
    const r = await setAttendance([{ employee_id: drv, from: d(28), to: d(28), type: null }]);
    await setAttendance(r.undo);
    await prisma.driverLeave.update({ where: { id: l.id }, data: { status: 'Cancelled' } });
    await syncDriverLeave(l.id);
    assert.deepEqual(await leaves(), ['Sick 03-30..03-30 100']);
  });
  await t.test('an approved month keeps its pay', async () => {
    await prisma.payrollRun.update({ where: { id: run1 }, data: { status: 'Approved' } });
    const l = await prisma.driverLeave.create({ data: { driverId, type: 'Unpaid', start_date: new Date(d(31)), end_date: new Date(`${M2}-01`), status: 'Approved' } });
    await syncDriverLeave(l.id);
    assert.deepEqual(await leaves(), ['Sick 03-30..03-30 100', 'Unpaid 04-01..04-01 0']);
    await prisma.driverLeave.update({ where: { id: l.id }, data: { status: 'Cancelled' } });
    await syncDriverLeave(l.id);
    await prisma.payrollRun.update({ where: { id: run1 }, data: { status: 'Draft' } });
  });
  await t.test('a driver marked away can’t be booked; half a day absent can', async () => {
    const at = (n: number) => ({ driverIds: [driverId], start: new Date(`${d(n)}T08:00:00+03:00`), end: new Date(`${d(n)}T12:00:00+03:00`), tz: 'Asia/Riyadh' });
    assert.match((await findLeaveClash(at(30)))!.message, /is away 30 Mar/);
    assert.equal(await findLeaveClash(at(29)), null);
    await setAttendance([{ employee_id: drv, from: d(29), to: d(29), type: 'Absent', pay_percent: 50 }]);
    assert.equal(await findLeaveClash(at(29)), null);
  });
  await t.test('work on a day off is kept, costs nothing, and can be undone', async () => {
    const worked = async () => (await prisma.employeeDayWorked.findMany({ where: { employeeId: emp } })).map((w) => w.day.toISOString().slice(0, 10));
    const r = await setAttendance([{ employee_id: emp, from: d(4), to: d(4), type: null, worked: true }]);
    assert.deepEqual(await worked(), [d(4)]);
    assert.equal((await item(run1)).days_off_worked, 1);
    await setAttendance([{ employee_id: emp, from: d(7), to: d(7), type: null, worked: true }]); // a working day: nothing to keep
    assert.deepEqual(await worked(), [d(4)]);
    const gone = await setAttendance([{ employee_id: emp, from: d(4), to: d(4), type: null }]);
    assert.deepEqual(await worked(), []);
    await setAttendance(gone.undo);
    assert.deepEqual(await worked(), [d(4)]);
    await setAttendance(r.undo);
    assert.deepEqual(await worked(), []);
  });
});
