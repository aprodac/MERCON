/**
 * Salary history, one table for everyone (`DriverSalary`): a driver's rows hang on the driver — so
 * Vehicle P&L and Cost setup read the same figures — and anyone else's on their employee record.
 */
import type { Prisma } from '@prisma/client';
import type { PayPackage } from '@mercon/shared-types';
import { AccountingError } from '../../utils/accountingEngine';
import { localDateToUtc } from '../../controllers/financeReportsController';
import { dayNumber, dayString, localDay } from '../vehicleFinancials/engine';
import { prisma } from '../../db';

export type SalaryOwner = { driverId: string } | { employeeId: string };
export const salaryOwner = (e: { id: string; driverId: string | null }): SalaryOwner => (e.driverId ? { driverId: e.driverId } : { employeeId: e.id });

export async function companyTz(): Promise<string> {
  const s = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { timezone: true } });
  return s?.timezone || 'Asia/Riyadh';
}
const instant = (day: string, tz: string) => localDateToUtc(day, tz, false);

export interface SalaryInput {
  base_salary: number;
  allowances: number;
  housing_allowance?: number;
  transport_allowance?: number;
  food_allowance?: number;
  fixed_deduction?: number;
  /** Company costs per month for truck profit; left out = kept from the salary before. */
  employer_costs?: number;
  effective_from: string;
  effective_to?: string | null;
  notes?: string | null;
}

/**
 * Adds a pay package from a day. The one before it ends the day before, and it ends before one
 * already planned after it, so the history never overlaps.
 */
export async function addSalary(tx: Prisma.TransactionClient, owner: SalaryOwner, b: SalaryInput, tz: string, userId?: string | null) {
  const from = instant(b.effective_from, tz);
  const clash = await tx.driverSalary.findFirst({ where: { ...owner, deletedAt: null, effective_from: from } });
  if (clash) throw new AccountingError('A salary already starts on that date — edit it instead.', 'CONFLICT', 409);
  const before = await tx.driverSalary.findMany({
    where: { ...owner, deletedAt: null, effective_from: { lt: from }, OR: [{ effective_to: null }, { effective_to: { gte: from } }] },
    orderBy: { effective_from: 'desc' },
  });
  const dayBefore = instant(dayString(dayNumber(b.effective_from) - 1), tz);
  for (const o of before) await tx.driverSalary.update({ where: { id: o.id }, data: { effective_to: dayBefore, updated_by: userId } });
  const later = await tx.driverSalary.findFirst({ where: { ...owner, deletedAt: null, effective_from: { gt: from } }, orderBy: { effective_from: 'asc' } });
  const latestEnd = later ? instant(dayString(dayNumber(localDay(later.effective_from, tz)) - 1), tz) : null;
  let to = b.effective_to ? instant(b.effective_to, tz) : null;
  if (latestEnd && (!to || to > latestEnd)) to = latestEnd;
  return tx.driverSalary.create({
    data: {
      ...owner,
      base_salary: b.base_salary,
      allowances: b.allowances,
      housing_allowance: b.housing_allowance ?? 0,
      transport_allowance: b.transport_allowance ?? 0,
      food_allowance: b.food_allowance ?? 0,
      fixed_deduction: b.fixed_deduction ?? (before[0] ? before[0].fixed_deduction : 0),
      employer_costs: b.employer_costs ?? (before[0] ? before[0].employer_costs : 0),
      effective_from: from,
      effective_to: to,
      notes: b.notes || null,
      created_by: userId,
    },
  });
}

type SalaryRow = Prisma.DriverSalaryGetPayload<object>;
const n = (v: unknown) => Number(v ?? 0);

export const toPackage = (s: SalaryRow, tz: string): PayPackage => ({
  base_salary: n(s.base_salary),
  allowances: n(s.allowances),
  housing_allowance: n(s.housing_allowance),
  transport_allowance: n(s.transport_allowance),
  food_allowance: n(s.food_allowance),
  fixed_deduction: n(s.fixed_deduction),
  effective_from: localDay(s.effective_from, tz),
  effective_to: s.effective_to ? localDay(s.effective_to, tz) : null,
});

export function serializePackage(s: SalaryRow, tz: string) {
  const p = toPackage(s, tz);
  const named = p.housing_allowance + p.transport_allowance + p.food_allowance;
  return {
    id: s.id, ...p,
    other_allowance: Math.max(0, Math.round((p.allowances - named) * 100) / 100),
    monthly_total: Math.round((p.base_salary + p.allowances) * 100) / 100,
    employer_costs: n(s.employer_costs),
    notes: s.notes,
  };
}

/** Salary rows of these employees, by employee id. */
export async function salariesOf(db: Prisma.TransactionClient | typeof prisma, employees: { id: string; driverId: string | null }[]): Promise<Map<string, SalaryRow[]>> {
  const drivers = employees.map((e) => e.driverId).filter((d): d is string => !!d);
  const rows = await db.driverSalary.findMany({
    where: { deletedAt: null, OR: [{ driverId: { in: drivers } }, { employeeId: { in: employees.map((e) => e.id) } }] },
    orderBy: { effective_from: 'desc' },
  });
  return new Map(employees.map((e) => [e.id, rows.filter((r) => (e.driverId ? r.driverId === e.driverId : r.employeeId === e.id))]));
}
