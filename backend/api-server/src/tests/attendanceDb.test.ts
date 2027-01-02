/** Marking attendance and what it does to the payroll. Needs a database. Run: npm run test:attendance-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { setAttendance } from '../services/payroll/attendance';
import { lostDays } from '../services/payroll/attendanceFacts';
import { leaveOverview, removeLeave, saveLeave } from '../services/payroll/leave';
import { createRun, runDetail, updateItem } from '../services/payroll/runs';
import { addSalary } from '../services/payroll/salaries';

const MONTH = '2017-03'; // no other data that far back; the 3rd is a Friday
const d = (n: number) => `${MONTH}-${String(n).padStart(2, '0')}`;
const ts = Date.now();

test('attendance', async (t) => {
  let emp = ''; let drv = ''; let driverId = ''; let runId = ''; let customerId = ''; const trips: string[] = [];
  const leaves = async (id = emp) => (await prisma.employeeLeave.findMany({ where: { employeeId: id }, orderBy: { start_date: 'asc' } })).map((l) => `${l.type} ${l.start_date.getUTCDate()}-${l.end_date.getUTCDate()} ${l.pay_percent}`);
  const item = async (id = emp) => (await runDetail(runId)).items.find((i) => i.employee_id === id)!;
  const mark = (from: number, to: number, type: Parameters<typeof setAttendance>[0][0]['type'], pay_percent?: number, id = emp) => setAttendance([{ employee_id: id, from: d(from), to: d(to), type, pay_percent }]);

  t.before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `Attend ${ts}`, contact_phone: '+966500000079' } })).id;
    emp = (await prisma.employee.create({ data: { ref_id: `EMP-A1-${ts}`, full_name: `Attend Office ${ts}`, joining_date: new Date('2016-01-01') } })).id;
    driverId = (await prisma.driver.create({ data: { first_name: 'Attend', last_name: `Driver ${ts}`, license_number: `AT${ts}`, license_expiry: new Date('2030-01-01') } })).id;
    drv = (await prisma.employee.create({ data: { ref_id: `EMP-A2-${ts}`, driverId, full_name: 'x', joining_date: new Date(d(10)), own_days_off: true, weekly_off: [6] } })).id;
    await prisma.$transaction(async (tx) => {
      await addSalary(tx, { employeeId: emp }, { base_salary: 3000, allowances: 0, effective_from: '2016-01-01' }, 'Asia/Riyadh');
      await addSalary(tx, { driverId }, { base_salary: 3000, allowances: 0, effective_from: '2016-01-01' }, 'Asia/Riyadh');
    });
    runId = (await createRun(MONTH)).id;
  });
  t.after(async () => {
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.payrollItem.deleteMany({ where: { runId } });
    await prisma.payrollRun.deleteMany({ where: { id: runId } });
    await prisma.employeeLeave.deleteMany({ where: { employeeId: { in: [emp, drv] } } });
    await prisma.driverSalary.deleteMany({ where: { OR: [{ employeeId: { in: [emp, drv] } }, { driverId }] } });
    await prisma.employee.deleteMany({ where: { id: { in: [emp, drv] } } });
    await prisma.driver.deleteMany({ where: { id: driverId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  await t.test('an absent day comes off the open draft at once, and undo puts it back', async () => {
    const before = await item();
    const r = await mark(5, 5, 'Absent', 0);
    assert.deepEqual(await leaves(), ['Absent 5-5 0']);
    const after = await item();
    assert.deepEqual([after.leave_days, after.absence_amount, after.net], [1, 100, before.net - 100]);
    await setAttendance(r.undo);
    assert.deepEqual(await leaves(), []);
    assert.equal((await item()).net, before.net);
  });
  await t.test('figures typed in the draft stay', async () => {
    const i = await item();
    await updateItem(runId, i.id, { bonus: 250 });
    await mark(5, 5, 'Absent', 50);
    const x = await item();
    assert.deepEqual([x.bonus, x.leave_days, x.absence_amount], [250, 0.5, 50]);
    await mark(5, 5, null);
  });
  await t.test('days side by side become one leave; a week cuts 7 days', async () => {
    await mark(6, 6, 'Unpaid', 0); await mark(8, 12, 'Unpaid', 0); await mark(7, 7, 'Unpaid', 0);
    assert.deepEqual(await leaves(), ['Unpaid 6-12 0']);
    assert.equal((await item()).leave_days, 7);
    await mark(1, 31, null);
  });
  await t.test('coming back early splits a leave, and undo joins it again', async () => {
    await saveLeave(emp, null, { type: 'Annual', start_date: d(10), end_date: d(20), pay_percent: 100, note: 'Trip home' });
    const r = await mark(13, 14, null);
    assert.deepEqual(await leaves(), ['Annual 10-12 100', 'Annual 15-20 100']);
    assert.ok((await prisma.employeeLeave.findMany({ where: { employeeId: emp } })).every((l) => l.note === 'Trip home'));
    await setAttendance(r.undo);
    assert.deepEqual(await leaves(), ['Annual 10-20 100']);
    await mark(1, 31, null);
  });
  await t.test('everyone at once, leaving out days before someone joined', async () => {
    const r = await setAttendance([emp, drv].map((employee_id) => ({ employee_id, from: d(8), to: d(11), type: 'Absent' as const, pay_percent: 0 })));
    assert.equal(r.people, 2);
    assert.deepEqual(await leaves(drv), ['Absent 10-11 0']);
    await assert.rejects(mark(2, 2, 'Absent', 0, drv), /was not employed on that day/);
    await setAttendance(r.undo);
    assert.deepEqual([await leaves(), await leaves(drv)], [[], []]);
  });
  await t.test('sick pay follows the days already taken', async () => {
    await saveLeave(emp, null, { type: 'Sick', start_date: '2017-01-01', end_date: '2017-01-30', pay_percent: 100, note: null });
    await mark(5, 5, 'Sick');
    assert.deepEqual((await leaves()).at(-1), 'Sick 5-5 75');
    await setAttendance([{ employee_id: emp, from: '2017-01-01', to: d(31), type: null }]);
    assert.deepEqual(await leaves(), []);
  });
  await t.test('adding or removing a leave in the form follows through too', async () => {
    const l = await saveLeave(emp, null, { type: 'Unpaid', start_date: d(20), end_date: d(21), pay_percent: 0, note: null });
    assert.equal((await item()).leave_days, 2);
    await removeLeave(emp, l.id);
    assert.equal((await item()).leave_days, 0);
  });
  await t.test('the sheet: days off, trips and what comes off', async () => {
    for (const [n, status] of [[11, 'Completed'], [12, 'Scheduled']] as const) {
      trips.push((await prisma.trip.create({ data: { ref_id: `AT-${n}-${ts}`, customerId, driverId, status, planned_start: new Date(`${d(n)}T08:00:00Z`), planned_end: new Date(`${d(n)}T12:00:00Z`) } })).id);
    }
    await mark(14, 15, 'Absent', 0, drv);
    const o = await leaveOverview(MONTH);
    const p = o.people.find((x) => x.employee_id === drv)!; const e = o.people.find((x) => x.employee_id === emp)!;
    assert.deepEqual([p.days_off, e.days_off], [[6], o.weekly_off]);
    assert.deepEqual(p.trips.map((x) => [x.day, x.started]), [[d(11), true], [d(12), false]]);
    assert.deepEqual([p.pay!.days, p.pay!.amount], [2, 200]);
    assert.equal(o.run!.status, 'Draft');
    assert.equal((await lostDays(MONTH, [emp, drv])).get(drv), 'No pay: 14–15 Mar');
  });
  await t.test('two people marking at the same time lose nothing', async () => {
    await Promise.all([20, 22, 24, 27].map((n) => mark(n, n, 'Absent', 0)));
    assert.equal((await item()).leave_days, 4);
    await mark(1, 31, null);
  });
  await t.test('an approved month keeps its pay', async () => {
    await prisma.payrollRun.update({ where: { id: runId }, data: { status: 'Approved' } });
    await assert.rejects(mark(5, 5, 'Absent', 0), /March 2017 payroll is approved/);
    await assert.rejects(mark(14, 14, null, undefined, drv), /approved/);
    await mark(5, 5, 'Annual', 100); // paid either way
    assert.deepEqual(await leaves(), ['Annual 5-5 100']);
    await prisma.payrollRun.update({ where: { id: runId }, data: { status: 'Draft' } });
  });
});
