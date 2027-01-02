/** Salary and trip pay side by side: same figures as Driver pay, and never part of the payroll's own net. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { addSalary } from '../services/payroll/salaries';
import { createRun, deleteRun, runDetail } from '../services/payroll/runs';
import { driverSalariesIn } from '../services/payroll/tripPay';
import { loadPayoutItems } from '../services/driverPayouts';

const tag = `TPAY-${Date.now()}`;
const month = '2031-03';
const ids: Record<string, string> = {};
let modules: string[] | null = null;

before(async () => {
  modules = (await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { enabledModules: true } }))?.enabledModules ?? null;
  await prisma.settings.update({ where: { id: 'singleton' }, data: { enabledModules: [...new Set([...(modules ?? []), 'finance', 'payroll'])] } });
  const customer = await prisma.customer.create({ data: { name: tag, contact_phone: '+966500000000' } });
  ids.customer = customer.id;
  for (const k of ['a', 'b', 'noSalary']) {
    const d = await prisma.driver.create({ data: { first_name: tag, last_name: k, license_number: `${tag}-${k}`, license_expiry: new Date('2040-01-01') } });
    ids[k] = d.id;
    if (k === 'noSalary') continue;
    const e = await prisma.employee.create({ data: { ref_id: `${tag}-${k}`, driverId: d.id, full_name: `${tag} ${k}`, joining_date: new Date('2031-01-01') } });
    ids[`e_${k}`] = e.id;
    await prisma.$transaction((tx) => addSalary(tx, { driverId: d.id }, { base_salary: 3000, effective_from: '2031-01-01' } as any, 'Asia/Riyadh'));
  }
  const trip = (n: string, driverId: string, end: string, pay: number, status: any = 'Completed') =>
    prisma.trip.create({ data: { ref_id: `${tag}-${n}`, customerId: customer.id, driverId, status, driver_payout: pay, planned_start: new Date(end), planned_end: new Date(end), actual_start: new Date(end), actual_end: status === 'Completed' ? new Date(end) : null } });
  await trip('1', ids.a, '2031-03-05T10:00:00Z', 400);
  await trip('2', ids.a, '2031-03-20T10:00:00Z', 550);
  await trip('3', ids.a, '2031-04-02T10:00:00Z', 999); // next month
  await trip('4', ids.a, '2031-03-25T10:00:00Z', 999, 'InTransit'); // not finished
  await trip('5', ids.noSalary, '2031-03-09T10:00:00Z', 120);
  ids.run = (await createRun(month)).id;
});

after(async () => {
  if (ids.run) await deleteRun(ids.run).catch(() => {});
  await prisma.trip.deleteMany({ where: { ref_id: { startsWith: tag } } });
  await prisma.driverSalary.deleteMany({ where: { driverId: { in: [ids.a, ids.b] } } }).catch(() => {});
  await prisma.employee.deleteMany({ where: { ref_id: { startsWith: tag } } });
  await prisma.driver.deleteMany({ where: { license_number: { startsWith: tag } } });
  await prisma.customer.deleteMany({ where: { name: tag } });
  if (modules) await prisma.settings.update({ where: { id: 'singleton' }, data: { enabledModules: modules } });
  await prisma.$disconnect();
});

test('each driver shows the month’s finished trips, and the net stays the salary', async () => {
  const r = await runDetail(ids.run);
  const a = r.items.find((i) => i.employee_id === ids.e_a)!;
  assert.deepEqual(a.trip_pay, { trips: 2, earned: 950, paid: 0, owed: 950 });
  assert.equal(a.net, 3000);
  assert.equal(r.items.find((i) => i.employee_id === ids.e_b)!.trip_pay, null);
  assert.deepEqual(r.other_trip_pay, { drivers: 1, earned: 120, owed: 120 });
});

test('the same as Driver pay, and Driver pay sees the same salary', async () => {
  const items = await loadPayoutItems(month, month, { driverId: ids.a });
  assert.equal(items.reduce((t, i) => t + i.amount, 0), 950);
  const s = await driverSalariesIn(month);
  assert.equal(s.run?.id, ids.run);
  assert.deepEqual(s.drivers.find((d) => d.driver_id === ids.a), { driver_id: ids.a, net: 3000, paid: false });
  assert.deepEqual(await driverSalariesIn('2031-09'), { run: null, drivers: [] });
});

test('with Driver pay switched off, payroll shows no trip pay', async () => {
  const s = await prisma.settings.findUniqueOrThrow({ where: { id: 'singleton' }, select: { enabledModules: true } });
  await prisma.settings.update({ where: { id: 'singleton' }, data: { enabledModules: s.enabledModules.filter((m) => m !== 'finance') } });
  const r = await runDetail(ids.run);
  assert.equal(r.has_trip_pay, false);
  assert.ok(r.items.every((i) => i.trip_pay === null));
  await prisma.settings.update({ where: { id: 'singleton' }, data: { enabledModules: s.enabledModules } });
});
