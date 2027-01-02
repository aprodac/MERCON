/**
 * Trip pay beside the salary: what each driver earned on trips in a payroll's month, and how much of
 * it is paid. Read only. The figures and dating are Driver pay's own; it is still paid there.
 */
import { prisma } from '../../db';
import { getEnabledModules } from '../../controllers/settingsController';
import { loadPayoutItems, summarisePayouts, type DriverMonth } from '../driverPayouts';

export type TripPay = Pick<DriverMonth, 'trips' | 'earned' | 'paid' | 'owed'>;

/** Trip pay per driver in the month, or null when Driver pay (finance) is switched off. */
export async function tripPayIn(month: string): Promise<Map<string, TripPay> | null> {
  if (!(await getEnabledModules()).has('finance')) return null;
  const { drivers } = summarisePayouts(await loadPayoutItems(month, month), [month]);
  return new Map(drivers.map(({ driverId, trips, earned, paid, owed }) => [driverId, { trips, earned, paid, owed }]));
}

/** The salary after cuts of each driver in the month's payroll, for the Driver pay page. */
export async function driverSalariesIn(month: string) {
  const run = await prisma.payrollRun.findUnique({
    where: { month },
    select: { id: true, status: true, items: { where: { included: true, employee: { driverId: { not: null } } }, select: { net: true, paymentId: true, employee: { select: { driverId: true } } } } },
  });
  return {
    run: run && { id: run.id, status: run.status },
    drivers: (run?.items ?? []).map((i) => ({ driver_id: i.employee.driverId!, net: Number(i.net), paid: !!i.paymentId })),
  };
}
