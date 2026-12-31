/** Leave, loans, provisions and final settlements in the ledger. Needs a database. Run: npm run test:payroll-people-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { payR2 } from '@mercon/shared-types';
import { prisma } from '../db';
import { attachPartyNames } from '../controllers/advanceController';
import { recordAdvance } from '../utils/advanceEngine';
import { leaveOverview, removeLeave, saveLeave } from '../services/payroll/leave';
import { cancelLoan, giveLoan, listLoans, savePlan } from '../services/payroll/loans';
import { payrollReport } from '../services/payroll/reports';
import { approveRun, createRun, refreshRun, reopenRun, runDetail, updateItem } from '../services/payroll/runs';
import { addSalary } from '../services/payroll/salaries';
import { bookProvision, paySettlement, settle, settlementFigures, undoSettlement } from '../services/payroll/service';
import { getPayrollSettings, setUpPayrollAccounts } from '../services/payroll/settings';

const MONTH = '2018-03'; // no other data that far back
const tz = 'Asia/Riyadh';
const ts = Date.now();

test('leave, loans and leaving, in the ledger', async (t) => {
  let bank = ''; let held = ''; let emp = ''; let driverId = ''; let driverEmp = ''; let periodId = ''; let runId = ''; let loanId = ''; let settlementId = ''; let settingsBefore: string | null = null;
  const since = new Date(Date.now() - 1000);
  const balance = async (accountId: string) => {
    const r = await prisma.journalLine.aggregate({ where: { accountId, journalEntry: { status: { in: ['Posted', 'Voided'] }, createdAt: { gte: since } } }, _sum: { debit: true, credit: true } });
    return payR2(Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0));
  };
  const item = async (id = emp) => (await runDetail(runId)).items.find((i) => i.employee_id === id)!;
  const net = async () => payR2((await runDetail(runId)).items.filter((i) => i.included).reduce((s, i) => s + i.net, 0));
  const leave = (b: Partial<Parameters<typeof saveLeave>[2]>) => saveLeave(emp, null, { type: 'Unpaid', start_date: '2018-03-05', end_date: '2018-03-07', pay_percent: 0, note: null, ...b });

  t.before(async () => {
    const s = await prisma.settings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} });
    settingsBefore = s.defaultEmployeeAdvanceAccountId;
    const acc = (code: string, name: string) => prisma.account.create({ data: { account_code: `PP-${code}-${ts}`, name, account_type: 'Asset' } });
    bank = (await acc('B', 'People test bank')).id; held = (await acc('A', 'People test advances')).id;
    await prisma.bankAccount.create({ data: { accountId: bank, bank_name: 'PP bank' } });
    await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultEmployeeAdvanceAccountId: held } });
    periodId = (await prisma.accountingPeriod.create({ data: { name: `PP ${ts}`, start_date: new Date('2018-03-01'), end_date: new Date('2018-06-30T23:59:59Z'), status: 'Open' } })).id;
    const now = new Date();
    if (!(await prisma.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: now }, end_date: { gte: now } } }))) {
      await prisma.accountingPeriod.create({ data: { name: `PP now ${ts}`, start_date: new Date(now.getTime() - 86400000), end_date: new Date(now.getTime() + 86400000), status: 'Open' } });
    }
    await setUpPayrollAccounts(null);
    emp = (await prisma.employee.create({ data: { ref_id: `EMP-P1-${ts}`, full_name: `People Office ${ts}`, joining_date: new Date('2014-04-01'), leave_opening_days: 10, leave_opening_date: new Date('2018-02-28') } })).id;
    driverId = (await prisma.driver.create({ data: { first_name: 'People', last_name: `Driver ${ts}`, license_number: `PP${ts}`, license_expiry: new Date('2030-01-01') } })).id;
    driverEmp = (await prisma.employee.create({ data: { ref_id: `EMP-P2-${ts}`, driverId, full_name: 'x' } })).id;
    await prisma.$transaction(async (tx) => {
      await addSalary(tx, { employeeId: emp }, { base_salary: 5000, allowances: 1000, housing_allowance: 1000, effective_from: '2017-01-01' }, tz);
      await addSalary(tx, { driverId }, { base_salary: 3000, allowances: 0, effective_from: '2017-01-01' }, tz);
    });
  });
  t.after(async () => {
    const parties = [emp, driverId].filter(Boolean);
    const runs = (await prisma.payrollRun.findMany({ where: { month: MONTH }, select: { id: true } })).map((r) => r.id);
    const advances = (await prisma.advance.findMany({ where: { party_id: { in: parties } }, select: { id: true } })).map((a) => a.id);
    await prisma.advanceApplication.deleteMany({ where: { advanceId: { in: advances } } });
    await prisma.advance.deleteMany({ where: { id: { in: advances } } });
    await prisma.employeeSettlement.deleteMany({ where: { employeeId: { in: [emp, driverEmp] } } });
    await prisma.payrollItem.deleteMany({ where: { runId: { in: runs } } });
    await prisma.payrollRun.deleteMany({ where: { id: { in: runs } } });
    const own = (await prisma.journalEntry.findMany({ where: { periodId }, select: { id: true } })).map((e) => e.id);
    const ids = (await prisma.journalEntry.findMany({ where: { OR: [{ id: { in: own } }, { reversalOfId: { in: own } }] }, select: { id: true } })).map((e) => e.id);
    await prisma.journalEntry.updateMany({ where: { id: { in: ids } }, data: { reversalOfId: null } });
    await prisma.journalLine.deleteMany({ where: { journalEntryId: { in: ids } } });
    await prisma.journalEntry.deleteMany({ where: { id: { in: ids } } });
    await prisma.driverSalary.deleteMany({ where: { OR: [{ driverId }, { employeeId: emp }] } });
    await prisma.employee.deleteMany({ where: { id: { in: [emp, driverEmp] } } });
    await prisma.driver.deleteMany({ where: { id: driverId } });
    await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultEmployeeAdvanceAccountId: settingsBefore } });
    await prisma.accountingPeriod.delete({ where: { id: periodId } });
    await prisma.$disconnect();
  });

  await t.test('a loan leaves the bank, sits in employee advances, and its plan fills the draft', async () => {
    loanId = (await giveLoan({ employee_id: emp, amount: 1000, date: '2018-03-02', payment_account_id: bank, installment: 300, start_month: MONTH, memo: null })).id;
    assert.deepEqual([await balance(bank), await balance(held)], [-1000, 1000]);
    const l = (await listLoans()).loans.find((x) => x.id === loanId)!;
    assert.deepEqual([l.remaining, l.plan!.installment], [1000, 300]);
    const [seen] = await attachPartyNames([{ party_type: 'Employee', party_id: emp }]);
    assert.equal(seen.party.name, `Employee EMP-P1-${ts}`, 'Operators see the number, not the name');
    runId = (await createRun(MONTH)).id;
    const i = await item();
    assert.deepEqual([i.advance_recovery, i.planned_recovery, i.net], [300, 300, 5700]);
  });

  await t.test('a changed plan reaches the draft, but not over a typed figure', async () => {
    await savePlan(loanId, { installment: 250, start_month: MONTH });
    await refreshRun(runId);
    assert.equal((await item()).advance_recovery, 250);
    await updateItem(runId, (await item()).id, { advance_recovery: 100 });
    await savePlan(loanId, { installment: 400, start_month: MONTH });
    await refreshRun(runId);
    assert.equal((await item()).advance_recovery, 100);
  });

  await t.test('unpaid leave comes off the draft; overlaps are refused', async () => {
    const l = await leave({});
    await assert.rejects(leave({ start_date: '2018-03-07', end_date: '2018-03-09' }), /already away/);
    await assert.rejects(leave({ start_date: '2014-01-01', end_date: '2014-01-02' }), /not joined yet/);
    await assert.rejects(leave({ start_date: '2018-03-20', end_date: '2018-03-19' }), /before the first day/);
    await refreshRun(runId);
    const i = await item();
    assert.deepEqual([i.leave_days, i.absence_amount, i.net], [3, 600, 5300]);
    await saveLeave(emp, l.id, { type: 'Unpaid', start_date: '2018-03-05', end_date: '2018-03-06', pay_percent: 0, note: null });
    await refreshRun(runId);
    assert.equal((await item()).absence_amount, 400);
    assert.equal((await leaveOverview(MONTH)).people.find((p) => p.employee_id === emp)!.leaves.length, 1);
  });

  await t.test('approving takes the loan out of employee advances, not out of the bank', async () => {
    await recordAdvance({ party_type: 'Employee', party_id: driverId, direction: 'Paid', amount: 500, advance_date: '2018-03-03', accountId: bank });
    await updateItem(runId, (await item(driverEmp)).id, { advance_recovery: 200 });
    const before = await balance(bank);
    await approveRun(runId, await net());
    assert.equal(await balance(bank), before, 'no money moved');
    assert.equal(await balance(held), 1500 - 100 - 200);
    const l = (await listLoans()).loans.find((x) => x.id === loanId)!;
    assert.deepEqual([l.paid_back, l.history.map((h) => h.from)], [100, ['salary']]);
    await assert.rejects(leave({ start_date: '2018-03-30', end_date: '2018-04-02' }), /March 2018 payroll is approved/);
    await assert.rejects(removeLeave(emp, (await prisma.employeeLeave.findFirstOrThrow({ where: { employeeId: emp } })).id), /approved/);
    await leave({ type: 'Annual', pay_percent: 100, start_date: '2018-03-28', end_date: '2018-03-31' }); // paid leave changes nobody's pay
    await assert.rejects(cancelLoan(loanId), /already been used/);
    const r = await payrollReport(MONTH, MONTH);
    assert.equal(payR2(r.rows.reduce((s, x) => s + x.net, 0)), await net());
    await reopenRun(runId);
    assert.equal(await balance(held), 1500);
    await approveRun(runId, await net());
  });

  await t.test('setting aside books only the difference', async () => {
    const s = await getPayrollSettings();
    const first = await bookProvision(MONTH);
    assert.ok(first.amount > 0);
    const f = await settlementFigures(emp, '2018-03-31', 'Ended');
    assert.deepEqual([f.service.years, f.service.amount], [4, 12000]);
    assert.ok(-(await balance(s.serviceProvisionAccountId!)) >= 12000);
    await assert.rejects(bookProvision(MONTH), /already hold/);
    const more = await bookProvision('2018-04');
    assert.ok(more.amount > 0 && more.amount < first.amount);
  });

  await t.test('a final settlement uses what was set aside, takes the loan back, and can be undone', async () => {
    const s = await getPayrollSettings();
    const f = await settlementFigures(emp, '2018-05-31', 'Resigned');
    assert.equal(f.owes, 900);
    assert.equal(f.service.share, 1 / 3);
    const accounts = [s.serviceProvisionAccountId!, s.leaveProvisionAccountId!, s.serviceExpenseAccountId!, s.salaryPayableAccountId!, held, bank];
    const before = await Promise.all(accounts.map(balance));
    const input = { employee_id: emp, last_day: '2018-05-31', reason: 'Resigned' as const, service_amount: f.service.amount, leave_days: 5, other_amount: 200, deduction_amount: 50, loan_amount: 900, note: null };
    await assert.rejects(settle({ ...input, loan_amount: 901 }), /no longer has enough/);
    await assert.rejects(settle({ ...input, service_amount: 0, leave_days: 0 }), /More is taken off/);
    const x = await settle(input);
    settlementId = x.id;
    const total = payR2(f.service.amount + 1000 + 200 - 50 - 900);
    assert.equal(Number(x.total), total);
    const after = await Promise.all(accounts.map(balance));
    assert.deepEqual(after.map((v, i) => payR2(v - before[i])), [f.service.amount, 1000, 0, -total, -900, 0]);
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { id: (await prisma.employeeSettlement.findUniqueOrThrow({ where: { id: x.id } })).journalEntryId! }, include: { lines: true } });
    assert.ok(![entry.memo, ...entry.lines.map((l) => l.description)].some((v) => /People Office/.test(v ?? '')), 'no names in the ledger');
    await assert.rejects(settle(input), /already settled/);
    await paySettlement(settlementId, { payment_account_id: bank, paid_date: '2018-06-02', reference: null });
    assert.equal(payR2((await balance(bank)) - before[5]), -total);
    await assert.rejects(paySettlement(settlementId, { payment_account_id: bank, paid_date: '2018-06-02', reference: null }), /already paid/);
    assert.equal(await undoSettlement(settlementId), 'payment');
    assert.equal(await undoSettlement(settlementId), 'settlement');
    assert.deepEqual(await Promise.all(accounts.map(balance)), before);
    assert.equal((await listLoans()).loans.find((l) => l.id === loanId)!.remaining, 900);
  });
});
