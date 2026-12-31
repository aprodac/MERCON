/** Approved payrolls, line by line, for the reports page: the web adds them up by month, department or person. */
import { payR2 } from '@mercon/shared-types';
import { prisma } from '../../db';
import { ITEM_NUMBERS, employeeName, employeeSelect } from './runs';

const num = (v: unknown) => Number(v ?? 0);

export async function payrollReport(from: string, to: string) {
  const [runs, unpaid, settlements, advances] = await Promise.all([
    prisma.payrollRun.findMany({
      where: { status: { not: 'Draft' }, month: { gte: from, lte: to } }, orderBy: { month: 'asc' },
      include: { items: { where: { included: true }, include: { employee: { select: { ...employeeSelect, nationality: true } } } } },
    }),
    // Owed today, whatever the period: people not paid yet and GOSI with no payment
    prisma.payrollRun.findMany({ where: { status: { not: 'Draft' } }, select: { items: { where: { included: true }, select: { net: true, paymentId: true, gosi_employee: true, gosi_employer: true } }, payments: { where: { kind: 'GOSI', undone_at: null }, select: { id: true } } } }),
    prisma.employeeSettlement.aggregate({ where: { status: 'Approved' }, _sum: { total: true } }),
    prisma.employee.findMany({ where: { deletedAt: null }, select: { id: true, driverId: true } }).then((people) =>
      prisma.advance.aggregate({ where: { party_type: 'Employee', direction: 'Paid', tripId: null, party_id: { in: people.map((e) => e.driverId ?? e.id) }, status: { in: ['Open', 'PartiallyApplied'] } }, _sum: { remaining_amount: true } })),
  ]);
  return {
    from, to,
    rows: runs.flatMap((r) => r.items.map((i) => ({
      month: r.month, run_id: r.id, item_id: i.id, employee_id: i.employeeId, name: employeeName(i.employee), ref_id: i.employee.ref_id, job_title: i.employee.job_title, department: i.employee.department,
      photo: i.employee.driver?.avatar_url ?? null, is_driver: !!i.employee.driverId, nationality: i.employee.nationality, id_number: i.employee.id_number, pay_method: i.employee.pay_method,
      bank_name: i.employee.bank_name, iban: i.employee.iban, paid: !!i.paymentId || num(i.net) === 0, note: i.note,
      ...(Object.fromEntries(ITEM_NUMBERS.map((k) => [k, num(i[k])])) as Record<(typeof ITEM_NUMBERS)[number], number>),
    })).sort((a, b) => a.name.localeCompare(b.name))),
    owed: {
      salaries: payR2(unpaid.reduce((t, r) => t + r.items.reduce((n, i) => n + (i.paymentId ? 0 : num(i.net)), 0), 0)),
      gosi: payR2(unpaid.reduce((t, r) => t + (r.payments.length ? 0 : r.items.reduce((n, i) => n + num(i.gosi_employee) + num(i.gosi_employer), 0)), 0)),
      settlements: num(settlements._sum.total), loans: num(advances._sum.remaining_amount),
    },
  };
}
