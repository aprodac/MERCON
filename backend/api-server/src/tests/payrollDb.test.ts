/** Payroll from draft to paid and back, in the ledger. Needs a database. Run: npm run test:payroll-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { recordAdvance } from '../utils/advanceEngine';
import { reverseAdvanceApplication } from '../utils/advanceSettle';
import { addSalary, salariesOf } from '../services/payroll/salaries';
import { getPayrollSettings, setUpPayrollAccounts } from '../services/payroll/settings';
import { approveRun, createRun, deleteRun, payRun, reopenRun, runDetail, salaryExpenseProblem, undoPayment, updateItem } from '../services/payroll/runs';

const MONTH = '2019-03'; // no other data that far back
const tz = 'Asia/Riyadh';
const ts = Date.now();

test('payroll in the ledger', async (t) => {
  let bank = ''; let driverId = ''; let driverEmp = ''; let officeEmp = ''; let advanceId = ''; let runId = ''; let periodId = ''; let sinceId = new Date();
  const balance = async (accountId: string) => {
    const r = await prisma.journalLine.aggregate({ where: { accountId, journalEntry: { status: { in: ['Posted', 'Voided'] }, createdAt: { gte: sinceId } } }, _sum: { debit: true, credit: true } });
    return Math.round((Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0)) * 100) / 100;
  };
  const pick = async (id: string) => (await runDetail(runId)).items.find((i) => i.employee_id === id)!;

  t.before(async () => {
    await prisma.settings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} });
    const acc = (code: string, name: string, type: 'Asset') => prisma.account.create({ data: { account_code: `PR-${code}-${ts}`, name, account_type: type } });
    const [b, adv] = await Promise.all([acc('B', 'Payroll test bank', 'Asset'), acc('A', 'Payroll test advances', 'Asset')]);
    bank = b.id;
    await prisma.bankAccount.create({ data: { accountId: bank, bank_name: 'PR bank' } });
    await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultEmployeeAdvanceAccountId: adv.id } });
    periodId = (await prisma.accountingPeriod.create({ data: { name: `PR ${ts}`, start_date: new Date('2019-03-01'), end_date: new Date('2019-04-30T23:59:59Z'), status: 'Open' } })).id;
    const now = new Date();
    if (!(await prisma.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: now }, end_date: { gte: now } } }))) {
      await prisma.accountingPeriod.create({ data: { name: `PR now ${ts}`, start_date: new Date(now.getTime() - 86400000), end_date: new Date(now.getTime() + 86400000), status: 'Open' } });
    }
    sinceId = new Date(Date.now() - 1000);
    driverId = (await prisma.driver.create({ data: { first_name: 'Payroll', last_name: `Driver ${ts}`, license_number: `PR${ts}`, license_expiry: new Date('2030-01-01') } })).id;
    driverEmp = (await prisma.employee.create({ data: { ref_id: `EMP-T1-${ts}`, driverId, full_name: 'x' } })).id;
    officeEmp = (await prisma.employee.create({ data: { ref_id: `EMP-T2-${ts}`, full_name: `Office ${ts}`, gosi_type: 'SaudiOld' } })).id;
    await prisma.$transaction(async (tx) => {
      await addSalary(tx, { driverId }, { base_salary: 2400, allowances: 600, housing_allowance: 400, effective_from: '2019-01-01' }, tz);
      await addSalary(tx, { employeeId: officeEmp }, { base_salary: 6000, allowances: 2000, housing_allowance: 1500, effective_from: '2019-01-01' }, tz);
    });
    advanceId = (await recordAdvance({ party_type: 'Employee', party_id: driverId, direction: 'Paid', amount: 700, advance_date: '2019-03-05', accountId: bank })).id;
  });
  t.after(async () => {
    const runs = await prisma.payrollRun.findMany({ where: { month: MONTH } });
    const src = [...runs.map((r) => r.id), runId, advanceId].filter(Boolean);
    const advances = [advanceId].filter(Boolean);
    await prisma.advanceApplication.deleteMany({ where: { advanceId: { in: advances } } });
    await prisma.advance.deleteMany({ where: { id: { in: advances } } });
    await prisma.payrollItem.deleteMany({ where: { runId: { in: runs.map((r) => r.id) } } });
    await prisma.payrollPayment.deleteMany({ where: { runId: { in: runs.map((r) => r.id) } } });
    await prisma.payrollRun.deleteMany({ where: { month: MONTH } });
    const own = await prisma.journalEntry.findMany({ where: { OR: [{ source_id: { in: src } }, { periodId }] }, select: { id: true } });
    const entries = await prisma.journalEntry.findMany({ where: { OR: [{ id: { in: own.map((e) => e.id) } }, { reversalOfId: { in: own.map((e) => e.id) } }] }, select: { id: true } });
    const ids = entries.map((e) => e.id);
    await prisma.journalEntry.updateMany({ where: { id: { in: ids } }, data: { reversalOfId: null } });
    await prisma.journalLine.deleteMany({ where: { journalEntryId: { in: ids } } });
    await prisma.journalEntry.deleteMany({ where: { id: { in: ids } } });
    await prisma.driverSalary.deleteMany({ where: { OR: [{ driverId }, { employeeId: officeEmp }] } });
    await prisma.employee.deleteMany({ where: { id: { in: [driverEmp, officeEmp] } } });
    await prisma.driver.deleteMany({ where: { id: driverId } });
    await prisma.accountingPeriod.delete({ where: { id: periodId } });
    await prisma.$disconnect();
  });

  await t.test('a raise ends the salary before it, and one put in front of a planned raise stops there', async () => {
    await prisma.$transaction((tx) => addSalary(tx, { employeeId: officeEmp }, { base_salary: 7000, allowances: 2000, effective_from: '2019-06-01' }, tz));
    await prisma.$transaction((tx) => addSalary(tx, { employeeId: officeEmp }, { base_salary: 6500, allowances: 2000, effective_from: '2019-05-01' }, tz));
    const rows = (await salariesOf(prisma, [{ id: officeEmp, driverId: null }])).get(officeEmp)!;
    const shown = rows.map((r) => [Number(r.base_salary), r.effective_to && new Date(r.effective_to.getTime() + 3 * 3600_000).toISOString().slice(0, 10)]);
    assert.deepEqual(shown, [[7000, null], [6500, '2019-05-31'], [6000, '2019-04-30']]);
    await assert.rejects(prisma.$transaction((tx) => addSalary(tx, { employeeId: officeEmp }, { base_salary: 1, allowances: 0, effective_from: '2019-05-01' }, tz)), /already starts/);
  });

  await t.test('accounts are found or added once', async () => {
    await setUpPayrollAccounts();
    const s = await getPayrollSettings();
    assert.ok(s.salaryExpenseAccountId && s.salaryPayableAccountId && s.gosiExpenseAccountId && s.gosiPayableAccountId);
    assert.equal(new Set([s.salaryExpenseAccountId, s.salaryPayableAccountId, s.gosiExpenseAccountId, s.gosiPayableAccountId]).size, 4);
    assert.deepEqual(await setUpPayrollAccounts(), []);
    const tag = async (id: string | null) => (await prisma.account.findUniqueOrThrow({ where: { id: id! } })).cash_flow_category;
    assert.deepEqual([await tag(s.salaryPayableAccountId), await tag(s.gosiPayableAccountId)], ['Operating', 'Operating']);
    assert.deepEqual([await tag(s.salaryExpenseAccountId), await tag(s.gosiExpenseAccountId)], [null, null], 'a cost counts once in the cash flow')
  });

  await t.test('a draft posts nothing; one a month', async () => {
    runId = (await createRun(MONTH)).id;
    assert.deepEqual([(await pick(driverEmp)).net, (await pick(officeEmp)).net], [3000, 7268.75]);
    await assert.rejects(createRun(MONTH), /already has a payroll/);
    assert.equal(await prisma.journalEntry.count({ where: { source_id: runId } }), 0);
    assert.equal(await salaryExpenseProblem('Salary', new Date('2019-03-10')), null);
  });

  await t.test('advances are limited to what is owed, and typed figures survive a refresh', async () => {
    const d = await pick(driverEmp);
    assert.equal(d.open_advances, 700);
    await assert.rejects(updateItem(runId, d.id, { advance_recovery: 701 }), /700.00 in open advances/);
    await updateItem(runId, d.id, { advance_recovery: 500, overtime_hours: 10 });
    assert.equal((await pick(driverEmp)).net, 2675);
  });

  await t.test('a salary changed after the page was opened is not approved unseen', async () => {
    const before = (await runDetail(runId)).items.reduce((s, i) => s + i.net, 0);
    await prisma.driverSalary.updateMany({ where: { driverId }, data: { base_salary: 2520 } });
    await assert.rejects(approveRun(runId, before), /changed since this page was opened/);
    assert.equal((await runDetail(runId)).status, 'Draft');
  });

  const total = async () => Math.round((await runDetail(runId)).items.reduce((s, i) => s + i.net, 0) * 100) / 100;
  await t.test('approving posts a balanced entry on the last day of the month and uses the advance', async () => {
    await approveRun(runId, await total());
    const run = await prisma.payrollRun.findUniqueOrThrow({ where: { id: runId } });
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { id: run.journalEntryId! }, include: { lines: true } });
    assert.equal(entry.entry_date.toISOString().slice(0, 10), '2019-03-31');
    assert.equal(entry.status, 'Posted');
    assert.ok(entry.lines.every((l) => !/Payroll Driver|Office/.test(l.description ?? '')), 'no names in the ledger');
    const s = await getPayrollSettings();
    assert.equal(-(await balance(s.salaryPayableAccountId!)), await total());
    const d = await pick(driverEmp); const o = await pick(officeEmp);
    assert.equal(-(await balance(s.gosiPayableAccountId!)), Math.round((d.gosi_employer + o.gosi_employer + o.gosi_employee) * 100) / 100);
    const adv = await prisma.advance.findUniqueOrThrow({ where: { id: advanceId }, include: { applications: true } });
    assert.deepEqual([Number(adv.remaining_amount), adv.status], [200, 'PartiallyApplied']);
    await assert.rejects(reverseAdvanceApplication(adv.applications[0].id, 'Entered by mistake'), /Reopen that payroll/);
    await assert.rejects(updateItem(runId, d.id, { bonus: 1 }), /approved/);
    await assert.rejects(deleteRun(runId), /approved/);
    assert.match((await salaryExpenseProblem('Salary', new Date('2019-03-10')))!, /already in HR/);
    assert.equal(await salaryExpenseProblem('Fuel', new Date('2019-03-10')), null);
  });

  await t.test('two approvals or payments at once: one wins', async () => {
    const d = await pick(driverEmp);
    const body = { kind: 'Salary' as const, item_ids: [d.id], payment_account_id: bank, paid_date: '2019-04-01' };
    const r = await Promise.allSettled([payRun(runId, body), payRun(runId, body)]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  });

  await t.test('paying everyone and GOSI clears both payables; undo and reopen put everything back', async () => {
    const s = await getPayrollSettings();
    assert.equal((await runDetail(runId)).status, 'Approved');
    await payRun(runId, { kind: 'Salary', item_ids: [(await pick(officeEmp)).id], payment_account_id: bank, paid_date: '2019-04-02' });
    await payRun(runId, { kind: 'GOSI', payment_account_id: bank, paid_date: '2019-04-10' });
    await assert.rejects(payRun(runId, { kind: 'GOSI', payment_account_id: bank, paid_date: '2019-04-10' }), /already paid/);
    assert.equal((await runDetail(runId)).status, 'Paid');
    assert.equal(await balance(s.salaryPayableAccountId!), 0);
    assert.equal(await balance(s.gosiPayableAccountId!), 0);
    await assert.rejects(reopenRun(runId), /Undo its payments first/);
    for (const p of (await runDetail(runId)).payments) await undoPayment(p.id);
    await assert.rejects(undoPayment((await runDetail(runId)).payments[0].id), /already undone/);
    assert.equal(-(await balance(s.salaryPayableAccountId!)), await total());
    await reopenRun(runId);
    for (const id of [s.salaryExpenseAccountId!, s.salaryPayableAccountId!, s.gosiExpenseAccountId!, s.gosiPayableAccountId!]) assert.equal(await balance(id), 0);
    const adv = await prisma.advance.findUniqueOrThrow({ where: { id: advanceId } });
    assert.deepEqual([Number(adv.remaining_amount), adv.status], [700, 'Open']);
    assert.equal((await pick(driverEmp)).advance_recovery, 500, 'what was typed is kept');
  });

  await t.test('more taken off than earned can’t be approved; leaving the person out works', async () => {
    await updateItem(runId, (await pick(officeEmp)).id, { other_deduction: 99999 });
    await assert.rejects(approveRun(runId, await total()), /Deductions are more than the pay for Office/);
    await updateItem(runId, (await pick(officeEmp)).id, { included: false });
    const net = (await pick(driverEmp)).net;
    await approveRun(runId, net);
    await reopenRun(runId);
    await deleteRun(runId);
    assert.equal(await prisma.payrollRun.count({ where: { month: MONTH } }), 0);
  });
});
