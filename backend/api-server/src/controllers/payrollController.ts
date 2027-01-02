/**
 * HR & Payroll (module `payroll`, Admin only): employees, salary setup, the monthly payroll,
 * payslips and payroll settings. The rules are in services/payroll and shared-types payroll.ts.
 */
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { GOSI_TYPES, daysInMonth, monthEnd, payR2 } from '@mercon/shared-types';
import { prisma } from '../db';
import { getUploadDir } from '../middlewares/upload';
import { logAuditEvent } from '../services/auditService';
import { clearPrivateFileCache } from '../services/fileLinks';
import { compressUploadedImage } from '../services/imageCompressor';
import { addSalary, companyTz, salariesOf, salaryOwner, serializePackage } from '../services/payroll/salaries';
import {
  approveRun, createRun, deleteRun, employeeName, employeeSelect, openAdvances, payRun, refreshRun, reopenRun, runDetail, undoPayment, updateItem,
} from '../services/payroll/runs';
import { lostDays } from '../services/payroll/attendanceFacts';
import { PAYROLL_ACCOUNTS, PAYROLL_ACCOUNT_KEYS, checkPayrollAccounts, getPayrollSettings, ratesOf, setUpPayrollAccounts } from '../services/payroll/settings';
import { renderPayslips } from '../services/payroll/payslipPdf';
import { dayNumber, dayString, localDay } from '../services/vehicleFinancials/engine';
import { AccountingError } from '../utils/accountingEngine';
import { withLetterhead } from '../utils/merconLetterhead';
import { generateRefId } from '../utils/refId';
import { logger } from '../utils/logger';

type Handler = (req: Request, res: Response) => Promise<unknown>;
/** Returned by a handler that is already writing its own answer (a PDF). */
const STREAMING = Symbol('streaming');
/** Sends what the handler returns; turns known problems into their own message. */
export const payroll = (what: string, fn: Handler) => async (req: Request, res: Response, _next: NextFunction) => {
  try {
    const data = await fn(req, res);
    if (data !== STREAMING) res.json({ success: true, data: data ?? null });
  } catch (e: any) {
    if (res.headersSent) return res.end();
    if (e instanceof AccountingError) return res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
    if (e instanceof z.ZodError) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: e.issues[0].message } });
    logger.error({ err: e }, `Payroll: failed to ${what}`);
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}. Try again.` } });
  }
};
const UUID = /^[0-9a-f-]{36}$/i;
export const userOf = (req: Request): string | null => { const id = (req as any).user?.id; return typeof id === 'string' && UUID.test(id) ? id : null; };
export const idOf = (req: Request, key = 'id') => {
  const id = String(req.params[key]);
  if (!UUID.test(id)) throw new AccountingError('Not found', 'NOT_FOUND', 404);
  return id;
};
export const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be real days').refine((d) => { const t = new Date(d); return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; }, 'Dates must be real days');
export const money = z.coerce.number().min(0, 'Amounts can’t be negative').max(10_000_000, 'This amount is too large');
export const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

/** Weekly days off, 0 = Sunday. One day of the week is always a working day. */
export const daysOff = z.array(z.number().int().min(0).max(6)).max(6, 'Leave at least one working day').transform((v) => [...new Set(v)].sort());

/* ── Employees ─────────────────────────────────────────────────────────── */

const employeeBody = z.object({
  full_name: z.string().trim().min(1, 'Enter the name').max(150),
  full_name_ar: text(150), phone: text(30), email: text(150), job_title: text(100), department: text(100), nationality: text(80),
  joining_date: isoDay.nullish(), leaving_date: isoDay.nullish(),
  gosi_type: z.enum(GOSI_TYPES),
  id_number: text(30), id_expiry: isoDay.nullish(), passport_number: text(30), passport_expiry: isoDay.nullish(),
  pay_method: z.enum(['Bank', 'Cash']), bank_name: text(100),
  iban: z.string().transform((v) => v.replace(/\s+/g, '').toUpperCase()).refine((v) => !v || /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v), 'This IBAN doesn’t look right').nullish().transform((v) => v || null),
  notes: text(2000),
}).refine((b) => !b.joining_date || !b.leaving_date || b.leaving_date >= b.joining_date, 'The last day is before the joining date');

const DAY_FIELDS = ['joining_date', 'leaving_date', 'id_expiry', 'passport_expiry'] as const;
function employeeData(b: z.infer<typeof employeeBody>) {
  const days = Object.fromEntries(DAY_FIELDS.map((k) => [k, b[k] ? new Date(b[k]!) : null]));
  return { ...b, ...days } as Prisma.EmployeeUncheckedCreateInput;
}

const include = { driver: { select: { first_name: true, last_name: true, phone_primary: true, ref_id: true, avatar_url: true, deletedAt: true } }, files: { orderBy: { createdAt: 'desc' as const } } };
type EmployeeFull = Prisma.EmployeeGetPayload<{ include: typeof include }>;

async function serializeEmployees(rows: EmployeeFull[]) {
  const tz = await companyTz();
  const today = localDay(new Date(), tz);
  const salaries = await salariesOf(prisma, rows);
  return rows
    .map((e) => {
      const history = (salaries.get(e.id) ?? []).map((s) => serializePackage(s, tz));
      const current = history.find((s) => s.effective_from <= today && (!s.effective_to || s.effective_to >= today)) ?? null;
      const { driver, files, driverId, deletedAt: _d, created_by: _c, updated_by: _u, deleted_by: _x, annual_leave_days: _al, leave_opening_days: _ld, leave_opening_date: _lo, ...rest } = e;
      const days = Object.fromEntries(DAY_FIELDS.map((k) => [k, e[k] ? e[k]!.toISOString().slice(0, 10) : null])) as Record<(typeof DAY_FIELDS)[number], string | null>;
      return {
        ...rest, ...days,
        name: employeeName(e), phone: driver?.phone_primary ?? e.phone,
        driver_id: driverId, driver_ref: driver?.ref_id ?? null, driver_removed: !!driver?.deletedAt, photo: driver?.avatar_url ?? null,
        has_left: !!days.leaving_date && days.leaving_date < today,
        files: files.map((f) => ({ id: f.id, name: f.name, file_url: f.file_url, added: f.createdAt })),
        salary: current,
        next_salary: [...history].reverse().find((s) => s.effective_from > today) ?? null,
        salaries: history,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const findEmployee = async (id: string) => {
  const e = await prisma.employee.findFirst({ where: { id, deletedAt: null }, include });
  if (!e) throw new AccountingError('Employee not found', 'NOT_FOUND', 404);
  return e;
};
const oneEmployee = async (id: string) => (await serializeEmployees([await findEmployee(id)]))[0];

/** GET /payroll/employees — everyone, with their salary, and how many drivers are not on the list. */
export const listEmployees = payroll('load the employees', async () => {
  const [rows, drivers] = await Promise.all([
    prisma.employee.findMany({ where: { deletedAt: null }, include }),
    prisma.driver.findMany({ where: { deletedAt: null, employee: null }, select: { id: true, ref_id: true, first_name: true, last_name: true }, orderBy: { first_name: 'asc' } }),
  ]);
  return {
    employees: await serializeEmployees(rows),
    drivers_to_add: drivers.map((d) => ({ id: d.id, ref_id: d.ref_id, name: `${d.first_name} ${d.last_name}`.trim() })),
    today: localDay(new Date(), await companyTz()),
  };
});
export const getEmployee = payroll('load the employee', async (req) => oneEmployee(idOf(req)));

const nextRef = (tx: Prisma.TransactionClient) => generateRefId('EMP', () => tx.employee.findMany({ select: { ref_id: true } }));

export const createEmployee = payroll('add the employee', async (req, res) => {
  const b = employeeBody.parse(req.body);
  const e = await prisma.$transaction(async (tx) => tx.employee.create({ data: { ...employeeData(b), ref_id: await nextRef(tx), created_by: userOf(req) } }));
  await logAuditEvent({ req, action: 'EMPLOYEE_ADDED', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id } });
  res.status(201);
  return oneEmployee(e.id);
});

/** POST /payroll/employees/from-drivers { driver_ids } — puts drivers on the list, linked to their driver record. */
export const addDrivers = payroll('add the drivers', async (req) => {
  const { driver_ids } = z.object({ driver_ids: z.array(z.string().uuid()).min(1, 'Choose at least one driver').max(1000) }).parse(req.body);
  const added = await prisma.$transaction(async (tx) => {
    const drivers = await tx.driver.findMany({ where: { id: { in: driver_ids }, deletedAt: null, employee: null }, select: { id: true, first_name: true, last_name: true }, orderBy: { first_name: 'asc' } });
    for (const d of drivers) {
      await tx.employee.create({ data: { ref_id: await nextRef(tx), driverId: d.id, full_name: `${d.first_name} ${d.last_name}`.trim(), job_title: 'Driver', department: 'Drivers', created_by: userOf(req) } });
    }
    return drivers.length;
  }, { timeout: 60_000 });
  await logAuditEvent({ req, action: 'EMPLOYEES_ADDED_FROM_DRIVERS', entityType: 'Employee', metadata: { count: added } });
  return { added };
});

export const updateEmployee = payroll('save the employee', async (req) => {
  const e = await findEmployee(idOf(req));
  const b = employeeBody.parse(req.body);
  // A driver's name and phone are changed on the driver
  const { full_name, phone, ...rest } = employeeData(b);
  await prisma.employee.update({ where: { id: e.id }, data: { ...rest, ...(e.driverId ? {} : { full_name, phone }), updated_by: userOf(req) } });
  await logAuditEvent({ req, action: 'EMPLOYEE_UPDATED', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id } });
  return oneEmployee(e.id);
});

/** DELETE — only someone who was never paid through payroll; otherwise their last day is set instead. */
export const deleteEmployee = payroll('remove the employee', async (req) => {
  const e = await findEmployee(idOf(req));
  await prisma.$transaction(async (tx) => {
    const paid = await tx.payrollItem.count({ where: { employeeId: e.id, run: { status: { not: 'Draft' } } } });
    if (paid) throw new AccountingError('This person is in past payrolls. Set their last day instead of removing them.', 'IN_PAYROLL', 409);
    if (await tx.employeeSettlement.count({ where: { employeeId: e.id } })) throw new AccountingError('This person has a final settlement. Undo it first.', 'IN_USE', 409);
    if (!e.driverId && (await openAdvances(tx, [e.id])).length) throw new AccountingError('This person still owes a loan. It has to be paid back or cancelled first.', 'IN_USE', 409);
    await tx.payrollItem.deleteMany({ where: { employeeId: e.id } });
    // The driver keeps the salary history and can be added again
    await tx.employee.update({ where: { id: e.id }, data: { deletedAt: new Date(), deleted_by: userOf(req), driverId: null } });
  });
  await logAuditEvent({ req, action: 'EMPLOYEE_REMOVED', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id } });
});

/* ── Files ─────────────────────────────────────────────────────────────── */

export const addEmployeeFile = payroll('save the file', async (req, res) => {
  const drop = () => { if (req.file) fs.rmSync(req.file.path, { force: true }); };
  try {
    const e = await findEmployee(idOf(req));
    if (!req.file) throw new AccountingError('Choose a file', 'VALIDATION_ERROR', 400);
    await compressUploadedImage(req.file.path);
    const name = String(req.body?.name || '').trim().slice(0, 150) || req.file.originalname.slice(0, 150);
    await prisma.employeeFile.create({ data: { employeeId: e.id, name, file_url: `/uploads/${req.file.filename}`, created_by: userOf(req) } });
    clearPrivateFileCache();
    res.status(201);
    return await oneEmployee(e.id);
  } catch (err) {
    if (!(await prisma.employeeFile.findFirst({ where: { file_url: `/uploads/${req.file?.filename}` } }).catch(() => null))) drop();
    throw err;
  }
});

export const deleteEmployeeFile = payroll('remove the file', async (req) => {
  const f = await prisma.employeeFile.findFirst({ where: { id: idOf(req, 'fileId'), employeeId: idOf(req) } });
  if (!f) throw new AccountingError('File not found', 'NOT_FOUND', 404);
  // The file goes first: without its row its plain link would open for anyone
  fs.rmSync(path.join(getUploadDir(), path.basename(f.file_url)), { force: true });
  await prisma.employeeFile.delete({ where: { id: f.id } });
  return oneEmployee(f.employeeId);
});

/* ── Salaries ──────────────────────────────────────────────────────────── */

const packageShape = {
  base_salary: money.refine((v) => v > 0, 'Enter the basic salary'),
  housing_allowance: money.default(0), transport_allowance: money.default(0), food_allowance: money.default(0), other_allowance: money.default(0), fixed_deduction: money.default(0),
};
const salaryBody = z.object({ ...packageShape, employer_costs: money.optional(), effective_from: isoDay, notes: text(500) });
const allowancesOf = (b: { housing_allowance: number; transport_allowance: number; food_allowance: number; other_allowance: number }) =>
  payR2(b.housing_allowance + b.transport_allowance + b.food_allowance + b.other_allowance);

export const addEmployeeSalary = payroll('save the salary', async (req, res) => {
  const e = await findEmployee(idOf(req));
  const { other_allowance: _o, ...b } = salaryBody.parse(req.body);
  const tz = await companyTz();
  await prisma.$transaction((tx) => addSalary(tx, salaryOwner(e), { ...b, allowances: allowancesOf(salaryBody.parse(req.body)) }, tz, userOf(req)));
  await logAuditEvent({ req, action: 'SALARY_SET', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id, from: b.effective_from } });
  res.status(201);
  return oneEmployee(e.id);
});

/** PATCH: corrects a salary's figures. Its dates stay — a raise is a new salary. */
export const updateEmployeeSalary = payroll('save the salary', async (req) => {
  const e = await findEmployee(idOf(req));
  const b = z.object({ ...packageShape, employer_costs: money.optional(), notes: text(500) }).parse(req.body);
  const { other_allowance: _o, ...rest } = b;
  const done = await prisma.driverSalary.updateMany({ where: { id: idOf(req, 'salaryId'), ...salaryOwner(e), deletedAt: null }, data: { ...rest, allowances: allowancesOf(b), updated_by: userOf(req) } });
  if (!done.count) throw new AccountingError('Salary not found', 'NOT_FOUND', 404);
  await logAuditEvent({ req, action: 'SALARY_CORRECTED', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id } });
  return oneEmployee(e.id);
});

/** Removes a salary; the one before it carries on where this one stood. */
export const deleteEmployeeSalary = payroll('remove the salary', async (req) => {
  const e = await findEmployee(idOf(req));
  const owner = salaryOwner(e);
  const tz = await companyTz();
  await prisma.$transaction(async (tx) => {
    const s = await tx.driverSalary.findFirst({ where: { id: idOf(req, 'salaryId'), ...owner, deletedAt: null } });
    if (!s) throw new AccountingError('Salary not found', 'NOT_FOUND', 404);
    await tx.driverSalary.update({ where: { id: s.id }, data: { deletedAt: new Date(), updated_by: userOf(req) } });
    const before = await tx.driverSalary.findFirst({ where: { ...owner, deletedAt: null, effective_from: { lt: s.effective_from } }, orderBy: { effective_from: 'desc' } });
    if (before?.effective_to && localDay(before.effective_to, tz) === dayString(dayNumber(localDay(s.effective_from, tz)) - 1)) {
      await tx.driverSalary.update({ where: { id: before.id }, data: { effective_to: s.effective_to } });
    }
  });
  await logAuditEvent({ req, action: 'SALARY_REMOVED', entityType: 'Employee', entityId: e.id, metadata: { ref_id: e.ref_id } });
  return oneEmployee(e.id);
});

/** POST /payroll/salaries/bulk — the same package for many people from one day. All or nothing. */
export const bulkSalary = payroll('save the salaries', async (req) => {
  const { employee_ids, ...input } = salaryBody.extend({ employee_ids: z.array(z.string().uuid()).min(1, 'Choose at least one person').max(1000) }).parse(req.body);
  const { other_allowance: _o, ...b } = input;
  const tz = await companyTz();
  const people = await prisma.employee.findMany({ where: { id: { in: employee_ids }, deletedAt: null }, select: employeeSelect });
  await prisma.$transaction(async (tx) => {
    for (const e of people) {
      try {
        await addSalary(tx, salaryOwner(e), { ...b, allowances: allowancesOf(input) }, tz, userOf(req));
      } catch (err) {
        if (err instanceof AccountingError) throw new AccountingError(`${employeeName(e)}: ${err.message}`, err.code, err.statusCode);
        throw err;
      }
    }
  }, { timeout: 60_000 });
  await logAuditEvent({ req, action: 'SALARY_SET_BULK', entityType: 'Employee', metadata: { count: people.length, from: b.effective_from } });
  return { saved: people.length };
});

const templateBody = z.object({ name: z.string().trim().min(1, 'Name the preset').max(80), ...packageShape });
const template = (t: Prisma.SalaryTemplateGetPayload<object>) => ({
  id: t.id, name: t.name, base_salary: Number(t.base_salary), housing_allowance: Number(t.housing_allowance), transport_allowance: Number(t.transport_allowance),
  food_allowance: Number(t.food_allowance), other_allowance: Number(t.other_allowance), fixed_deduction: Number(t.fixed_deduction),
});
export const listTemplates = payroll('load the presets', async () => (await prisma.salaryTemplate.findMany({ orderBy: { name: 'asc' } })).map(template));
export const saveTemplate = payroll('save the preset', async (req) => {
  const b = templateBody.parse(req.body);
  const id = req.params.id ? idOf(req) : null;
  const same = await prisma.salaryTemplate.findFirst({ where: { name: { equals: b.name, mode: 'insensitive' }, ...(id ? { id: { not: id } } : {}) } });
  if (same) throw new AccountingError('A preset with this name exists already.', 'CONFLICT', 409);
  const data = { ...b, updated_by: userOf(req) };
  if (id && !(await prisma.salaryTemplate.findUnique({ where: { id } }))) throw new AccountingError('Preset not found', 'NOT_FOUND', 404);
  return template(id ? await prisma.salaryTemplate.update({ where: { id }, data }) : await prisma.salaryTemplate.create({ data }));
});
export const deleteTemplate = payroll('remove the preset', async (req) => { await prisma.salaryTemplate.deleteMany({ where: { id: idOf(req) } }); });

/* ── Settings ──────────────────────────────────────────────────────────── */

async function settingsOut() {
  const s = await getPayrollSettings();
  return {
    ...Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, s[k]])),
    gosi_rates: ratesOf(s), gosi_wage_cap: Number(s.gosi_wage_cap), day_basis: s.day_basis, hours_per_day: Number(s.hours_per_day),
    overtime_percent: Number(s.overtime_percent), pay_day: s.pay_day, weekly_off: s.weekly_off,
    ready: PAYROLL_ACCOUNT_KEYS.every((k) => !PAYROLL_ACCOUNTS[k].required || !!s[k]),
  };
}
export const getSettings = payroll('load the payroll settings', settingsOut);
const percent = z.coerce.number().min(0, 'Percentages are 0 to 100').max(100, 'Percentages are 0 to 100');
const rate = z.object({ employee: percent, employer: percent });
const settingsBody = z.object({
  ...(Object.fromEntries(PAYROLL_ACCOUNT_KEYS.map((k) => [k, z.string().uuid().nullable().optional()])) as Record<(typeof PAYROLL_ACCOUNT_KEYS)[number], z.ZodOptional<z.ZodNullable<z.ZodString>>>),
  gosi_rates: z.object({ Expat: rate, SaudiNew: rate, SaudiOld: rate }).optional(),
  gosi_wage_cap: money.optional(), day_basis: z.enum(['30', 'calendar']).optional(),
  hours_per_day: z.coerce.number().min(1, 'Hours a day are 1 to 24').max(24, 'Hours a day are 1 to 24').optional(),
  overtime_percent: z.coerce.number().min(0).max(300).optional(), pay_day: z.coerce.number().int().min(0).max(31).optional(), weekly_off: daysOff.optional(),
});
export const saveSettings = payroll('save the payroll settings', async (req) => {
  const b = settingsBody.parse(req.body);
  await checkPayrollAccounts(prisma, b);
  await getPayrollSettings();
  await prisma.payrollSettings.update({ where: { id: 'singleton' }, data: { ...b, updated_by: userOf(req) } });
  await logAuditEvent({ req, action: 'PAYROLL_SETTINGS_SAVED', entityType: 'PayrollSettings' });
  return settingsOut();
});
export const setUpAccounts = payroll('set up the accounts', async (req) => {
  const done = await setUpPayrollAccounts(userOf(req));
  if (done.length) await logAuditEvent({ req, action: 'PAYROLL_ACCOUNTS_SET_UP', entityType: 'PayrollSettings', metadata: { accounts: done.map((d) => d.account) } });
  return { done, settings: await settingsOut() };
});

/* ── Payroll runs ──────────────────────────────────────────────────────── */

export const monthField = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month');

export const listRuns = payroll('load the payrolls', async () => {
  const [runs, s, tz] = await Promise.all([
    prisma.payrollRun.findMany({ orderBy: { month: 'desc' }, include: { items: { where: { included: true }, select: { gross: true, net: true, gosi_employee: true, gosi_employer: true, paymentId: true } } } }),
    getPayrollSettings(), companyTz(),
  ]);
  const today = localDay(new Date(), tz);
  const payDay = (month: string) => (s.pay_day && s.pay_day < daysInMonth(month) ? `${month}-${String(s.pay_day).padStart(2, '0')}` : monthEnd(month));
  return {
    today,
    this_month: today.slice(0, 7),
    runs: runs.map((r) => {
      const sum = (f: (i: (typeof r.items)[number]) => number) => payR2(r.items.reduce((t, i) => t + f(i), 0));
      const owed = r.items.filter((i) => Number(i.net) > 0);
      return {
        id: r.id, ref_id: r.ref_id, month: r.month, status: r.status, people: r.items.length, pay_day: payDay(r.month),
        gross: sum((i) => Number(i.gross)), net: sum((i) => Number(i.net)), cost: sum((i) => Number(i.gross) + Number(i.gosi_employer)),
        gosi: sum((i) => Number(i.gosi_employee) + Number(i.gosi_employer)),
        paid: sum((i) => (i.paymentId ? Number(i.net) : 0)), unpaid_people: owed.filter((i) => !i.paymentId).length,
      };
    }),
  };
});

export const startRun = payroll('start the payroll', async (req, res) => {
  const { month } = z.object({ month: monthField }).parse(req.body);
  const now = localDay(new Date(), await companyTz()).slice(0, 7);
  const [y, m] = now.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  if (month > next) throw new AccountingError('Start a payroll for this month or next month at the latest.', 'VALIDATION_ERROR', 400);
  const run = await createRun(month, userOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_STARTED', entityType: 'PayrollRun', entityId: run.id, metadata: { month } });
  res.status(201);
  return { id: run.id };
});
export const getRun = payroll('load the payroll', (req) => runDetail(idOf(req)));
export const refresh = payroll('refresh the payroll', async (req) => { await refreshRun(idOf(req)); return runDetail(idOf(req)); });

const itemBody = z.object({
  included: z.boolean(), overtime_hours: z.coerce.number().min(0, 'Overtime can’t be negative').max(744, 'That is more hours than a month has'),
  absent_days: z.coerce.number().min(0, 'Days can’t be negative').max(31, 'A month has 31 days at most'), bonus: money, other_deduction: money, advance_recovery: money, note: text(300),
}).partial();
export const editItem = payroll('save the change', async (req) => {
  const b = itemBody.parse(req.body);
  if (!('note' in req.body)) delete b.note;
  await updateItem(idOf(req), idOf(req, 'itemId'), b);
  return runDetail(idOf(req));
});

export const approve = payroll('approve the payroll', async (req) => {
  const { net } = z.object({ net: z.coerce.number() }).parse(req.body);
  const run = await approveRun(idOf(req), net, userOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_APPROVED', entityType: 'PayrollRun', entityId: run.id, metadata: { month: run.month } });
  return runDetail(run.id);
});
export const reopen = payroll('reopen the payroll', async (req) => {
  const run = await reopenRun(idOf(req), userOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_REOPENED', entityType: 'PayrollRun', entityId: run.id, metadata: { month: run.month } });
  return runDetail(run.id);
});
export const removeRun = payroll('delete the draft', async (req) => {
  await deleteRun(idOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_DRAFT_DELETED', entityType: 'PayrollRun', entityId: idOf(req) });
});
export const pay = payroll('record the payment', async (req) => {
  const b = z.object({
    kind: z.enum(['Salary', 'GOSI']), item_ids: z.array(z.string().uuid()).optional(), payment_account_id: z.string().uuid('Choose the bank or cash account'),
    paid_date: isoDay, reference: text(80),
  }).parse(req.body);
  await payRun(idOf(req), b, userOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_PAID', entityType: 'PayrollRun', entityId: idOf(req), metadata: { kind: b.kind, people: b.item_ids?.length ?? 0 } });
  return runDetail(idOf(req));
});
export const undoPay = payroll('undo the payment', async (req) => {
  const run = await undoPayment(idOf(req, 'paymentId'), userOf(req));
  await logAuditEvent({ req, action: 'PAYROLL_PAYMENT_UNDONE', entityType: 'PayrollRun', entityId: run.id, metadata: { month: run.month } });
  return runDetail(run.id);
});

/* ── Payslips ──────────────────────────────────────────────────────────── */

/** GET /payroll/payslips?month=&employee_id= — approved months only. */
export const listPayslips = payroll('load the payslips', async (req) => {
  const month = monthField.optional().parse(req.query.month || undefined);
  const employeeId = z.string().uuid().optional().parse(req.query.employee_id || undefined);
  const [rows, months] = await Promise.all([
    prisma.payrollItem.findMany({
      where: { included: true, run: { status: { not: 'Draft' }, ...(month ? { month } : {}) }, ...(employeeId ? { employeeId } : {}) },
      include: { employee: { select: employeeSelect }, run: { select: { id: true, month: true } }, payment: { select: { paid_date: true } } },
      take: 2000, orderBy: { run: { month: 'desc' } },
    }),
    prisma.payrollRun.findMany({ where: { status: { not: 'Draft' } }, select: { month: true }, orderBy: { month: 'desc' } }),
  ]);
  return {
    months: months.map((m) => m.month),
    slips: rows
      .map((i) => ({
        id: i.id, run_id: i.run.id, month: i.run.month, employee_id: i.employeeId, name: employeeName(i.employee), ref_id: i.employee.ref_id, job_title: i.employee.job_title, photo: i.employee.driver?.avatar_url ?? null, is_driver: !!i.employee.driverId,
        base_salary: Number(i.base_salary), allowances: payR2(Number(i.housing_allowance) + Number(i.transport_allowance) + Number(i.food_allowance) + Number(i.other_allowance)), extra: payR2(Number(i.overtime_amount) + Number(i.bonus)), taken_off: payR2(Number(i.absence_amount) + Number(i.gross) - Number(i.net)),
        gross: Number(i.gross), net: Number(i.net), paid_date: i.payment ? i.payment.paid_date.toISOString().slice(0, 10) : null,
      }))
      .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name)),
  };
});

const MONTH_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** GET /payroll/runs/:id/payslips.pdf?items=a,b — one page a person; everyone when `items` is left out. */
export const payslipsPdf = payroll('make the payslips', async (req, res) => {
  const ids = String(req.query.items || '').split(',').filter((x) => UUID.test(x));
  const run = await prisma.payrollRun.findUnique({
    where: { id: idOf(req) },
    include: { items: { where: { included: true, ...(ids.length ? { id: { in: ids } } : {}) }, include: { employee: { select: employeeSelect }, payment: { select: { paid_date: true } }, chargeTakes: { include: { charge: { select: { reason: true } } } } } } },
  });
  if (!run || !run.items.length) throw new AccountingError('Payslip not found', 'NOT_FOUND', 404);
  if (run.status === 'Draft') throw new AccountingError('Approve the payroll first: a draft has no payslips.', 'NOT_APPROVED', 409);
  const s = await prisma.settings.findUnique({ where: { id: 'singleton' } });
  const company = withLetterhead({
    nameEn: s?.companyLegalName ?? 'MERCON', nameAr: s?.companyNameAr ?? null, vatNumber: s?.vatNumber ?? null, crNumber: s?.crNumber ?? null, logoUrl: s?.logoUrl ?? null,
    headerUrl: null, footerUrl: null, stampUrl: null, address: s?.companyAddress ?? null, phone: null, email: null, website: null,
  });
  const [y, m] = run.month.split('-').map(Number);
  const n = (v: unknown) => Number(v);
  const away = await lostDays(run.month, run.items.map((i) => i.employeeId));
  const slips = run.items.map((i) => {
    const e = i.employee;
    return {
      name: employeeName(e), nameAr: e.full_name_ar, code: e.ref_id, job: e.job_title, department: e.department, idNumber: e.id_number, iban: e.iban, bank: e.bank_name,
      payMethod: e.pay_method, daysPaid: n(i.days_paid), gross: n(i.gross), net: n(i.net), note: i.note,
      paidOn: i.payment ? i.payment.paid_date.toISOString().slice(0, 10).split('-').reverse().join('/') : null,
      earnings: [
        ['Basic salary', 'الراتب الأساسي', n(i.base_salary)], ['Housing', 'بدل السكن', n(i.housing_allowance)], ['Transport', 'بدل النقل', n(i.transport_allowance)],
        ['Food', 'بدل الطعام', n(i.food_allowance)], ['Other allowances', 'بدلات أخرى', n(i.other_allowance)],
        [`Overtime (${n(i.overtime_hours)} h)`, 'عمل إضافي', n(i.overtime_amount)], ['Bonus', 'مكافأة', n(i.bonus)],
      ] as [string, string, number][],
      deductions: [
        [`Absence and unpaid leave (${n(i.absent_days) + n(i.leave_days)} days)`, 'غياب', n(i.absence_amount), away.get(i.employeeId)], ['GOSI', 'التأمينات الاجتماعية', n(i.gosi_employee)], ['Monthly deduction', 'خصم شهري', n(i.fixed_deduction)],
        ['Fines and charges', 'غرامات ورسوم', n(i.charge_deduction), i.chargeTakes.map((t) => t.charge.reason).join(' · ') || undefined], ['Other deduction', 'خصم آخر', n(i.other_deduction)], ['Advance taken back', 'سداد سلفة', n(i.advance_recovery)],
      ] as [string, string, number, string?][],
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  res.type('application/pdf').set('Content-Disposition', `inline; filename="payslips-${run.month}.pdf"`);
  renderPayslips({ company, month: { en: `${MONTH_EN[m - 1]} ${y}`, ar: `${MONTH_AR[m - 1]} ${y}` }, ref: run.ref_id, currency: s?.baseCurrency || 'SAR', slips }, res);
  return STREAMING;
});
