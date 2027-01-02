import { loadCompanyLetterhead, pdfHeaders } from '../services/companyLetterhead';
import { dropExpenseCharge } from '../services/payroll/charges';
import { dashDay, num } from '../services/letterheadKit';
import { renderVoucherPdf } from '../services/voucherPdf';
import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { generateRefId } from '../utils/refId';
import { logger } from '../utils/logger';
import { salaryExpenseProblem } from '../services/payroll/runs';
import { expenseLinkProblem, FIXED_COST_EXPENSE_CATEGORIES, TRANSFER_PRICE_KEYS, TRANSFER_WAYS } from '@mercon/shared-types';
import { buildExpenseWhere, expenseOrderBy, filterDate, previousRange, summarizeExpenses } from '../utils/expenseSummary';
import { expenseLedgerStatus, inLedgerExpenseIds, syncExpenseLedger } from '../utils/expenseLedger';
import { moveAdvanceSpend, resolveDriverPay } from '../utils/driverAdvanceSpend';
import { AccountingError } from '../utils/accountingEngine';


/** What an expense shows of its trip. */
const TRIP_SELECT = { id: true, ref_id: true, status: true, is_third_party: true, vehicleId: true, driverId: true, deletedAt: true } as const;

/** Expenses are numbered EXP-001, EXP-002, … and gaps are refilled on delete. */
const EXPENSE_REF_PREFIX = 'EXP';
const EXPENSE_REF_PAD = 3;

export const nextExpenseRefId = () =>
  generateRefId(
    EXPENSE_REF_PREFIX,
    () => prisma.expense.findMany({ where: { deletedAt: null }, select: { ref_id: true } }),
    { padLength: EXPENSE_REF_PAD },
  );

/**
 * Dates arrive as `''`, `null`, `undefined` or an ISO/`YYYY-MM-DD` string. Anything
 * that is not a real date must become `null` — handing Prisma an empty string or an
 * Invalid Date throws and surfaces as a bare 500.
 */
const toDate = (value?: string | Date | null): Date | null => {
  if (value === undefined || value === null || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d;
};

import { deleteMaintenanceWithExpense, maintenanceLinks, syncAllMaintenanceRecordsToExpenses, syncSingleMaintenanceExpense } from '../utils/syncMaintenanceExpense';

export const getExpenses = async (req: Request, res: Response) => {
  try {
    // Ensure all active vehicle maintenance records are mirrored in the Expenses ledger
    await syncAllMaintenanceRecordsToExpenses();

    const { page = '1', per_page = '50', sort } = req.query;

    const pageNumber = parseInt(page as string);
    const limit = parseInt(per_page as string);
    const skip = (pageNumber - 1) * limit;

    const whereClause = buildExpenseWhere(req.query);

    const [records, total, kpiTotals] = await Promise.all([
      prisma.expense.findMany({
        where: whereClause,
        skip,
        take: limit,
        orderBy: expenseOrderBy(sort),
        include: {
          driver: { select: { id: true, first_name: true, last_name: true, ref_id: true, deletedAt: true } },
          vehicle: { select: { id: true, plate_number: true, ref_id: true, deletedAt: true } },
          trip: { select: TRIP_SELECT },
        },
      }),
      prisma.expense.count({ where: whereClause }),
      // KPI totals across every expense, summed in the database. This used to
      // read every non-deleted expense row into Node and reduce over it — on
      // EVERY page of EVERY expense list request, including each keystroke of a
      // search — so the whole table was scanned and shipped just to produce
      // four numbers.
      prisma.expense.groupBy({
        by: ['status', 'category'],
        where: { deletedAt: null },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const SALARY_CATEGORIES = new Set(['Salary', 'Salary Advance']);
    let totalAmount = 0;
    let paidAmount = 0;
    let pendingAmount = 0;
    let salaryAmount = 0;
    let kpiCount = 0;
    for (const row of kpiTotals) {
      const sum = Number(row._sum.amount ?? 0);
      totalAmount += sum;
      kpiCount += row._count._all;
      if (row.status === 'Paid') paidAmount += sum;
      if (row.status === 'Pending') pendingAmount += sum;
      if (row.category && SALARY_CATEGORIES.has(row.category)) salaryAmount += sum;
    }

    const [posted, links] = await Promise.all([inLedgerExpenseIds(records.map((r) => r.id)), maintenanceLinks(records)]);
    res.json({
      success: true,
      // maintenance: the service order an expense mirrors (edit and delete go through it)
      data: records.map((r) => ({ ...r, ledger_posted: posted.has(r.id), maintenance: links.get(r.id) ?? null })),
      kpis: {
        total_amount: totalAmount,
        paid_amount: paidAmount,
        pending_amount: pendingAmount,
        salary_amount: salaryAmount,
        total_count: kpiCount,
      },
      meta: {
        page: pageNumber,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to fetch expenses');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to fetch expenses' },
    });
  }
};

const findExpenseByIdOrRef = async (idOrRef: string) => {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrRef);
  return prisma.expense.findFirst({
    where: {
      OR: isUuid ? [{ id: idOrRef }, { ref_id: idOrRef }] : [{ ref_id: idOrRef }],
      deletedAt: null,
    },
    include: {
      driver: { select: { id: true, first_name: true, last_name: true, ref_id: true, deletedAt: true } },
      vehicle: { select: { id: true, plate_number: true, ref_id: true, deletedAt: true } },
      trip: { select: TRIP_SELECT },
    },
  });
};

/**
 * Totals for the expenses page header, over the same filters as the list: spend, paid and
 * pending, by category, by month, truck / driver / overhead split, top payees, and the spend of
 * the previous equal-length period when a date range is given.
 */
export const getExpenseSummary = async (req: Request, res: Response) => {
  try {
    const where = buildExpenseWhere(req.query);
    const from = filterDate(req.query.date_from);
    const to = filterDate(req.query.date_to, true);
    const [rows, previous] = await Promise.all([
      prisma.expense.findMany({
        where,
        select: { amount: true, status: true, category: true, expense_date: true, vehicleId: true, driverId: true, tripId: true, payee: true },
      }),
      from && to
        ? (() => {
            const p = previousRange(from, to);
            return prisma.expense.aggregate({
              where: { ...buildExpenseWhere(req.query, { withDates: false }), expense_date: { gte: p.from, lte: p.to } },
              _sum: { amount: true },
            });
          })()
        : Promise.resolve(null),
    ]);
    res.json({ success: true, data: summarizeExpenses(rows, { from, to }, previous ? Number(previous._sum.amount ?? 0) : null) });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to summarise expenses');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

export const getExpenseById = async (req: Request, res: Response) => {
  try {
    const record = await findExpenseByIdOrRef(req.params.id as string);
    if (!record) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Expense not found' },
      });
    }
    const links = await maintenanceLinks([record]);
    res.json({ success: true, data: { ...record, maintenance: links.get(record.id) ?? null } });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to fetch expense details' },
    });
  }
};

type LinkResult = { ok: true; tripId: string | null; vehicleId: string | null; driverId: string | null } | { ok: false; message: string };

/**
 * The links an expense will carry, checked against the category rules. A trip brings its own truck
 * and driver (they are copied, so truck P&L keeps counting the cost). A truck's recurring cost of the
 * same kind (e.g. insurance set up in Vehicle cost setup) can't also be recorded as an expense.
 */
async function resolveExpenseLinks(input: {
  category: string;
  status: string;
  tripId: string | null;
  vehicleId: string | null;
  driverId: string | null;
  expenseDate: Date;
}): Promise<LinkResult> {
  let { vehicleId, driverId } = input;
  let tripIsThirdParty = false;
  if (input.tripId) {
    const trip = await prisma.trip.findFirst({ where: { id: input.tripId, deletedAt: null }, select: { is_third_party: true, vehicleId: true, driverId: true } });
    if (!trip) return { ok: false, message: 'Selected trip does not exist.' };
    tripIsThirdParty = trip.is_third_party;
    vehicleId = trip.vehicleId;
    driverId = trip.driverId;
  }
  const problem = expenseLinkProblem({ category: input.category, status: input.status, tripId: input.tripId, vehicleId, driverId, tripIsThirdParty });
  if (problem) return { ok: false, message: problem };

  if (driverId && !input.tripId) {
    const driver = await prisma.driver.findFirst({ where: { id: driverId, deletedAt: null }, select: { id: true } });
    if (!driver) return { ok: false, message: 'Selected driver does not exist.' };
  }
  if (vehicleId) {
    const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, deletedAt: null }, select: { id: true, plate_number: true } });
    if (!vehicle && !input.tripId) return { ok: false, message: 'Selected vehicle does not exist.' };
    const category = input.category.trim();
    if (vehicle && FIXED_COST_EXPENSE_CATEGORIES.includes(category)) {
      const fixed = await prisma.vehicleFixedCost.findFirst({
        where: {
          vehicleId,
          deletedAt: null,
          category: { equals: category, mode: 'insensitive' },
          start_date: { lte: input.expenseDate },
          OR: [{ end_date: null }, { end_date: { gte: input.expenseDate } }],
        },
        select: { id: true },
      });
      if (fixed) {
        return {
          ok: false,
          message: `${vehicle.plate_number} already has ${category.toLowerCase()} set up as a recurring cost in Vehicle cost setup, so its P&L counts it there. Record it without the truck, or change the cost setup.`,
        };
      }
    }
  }
  return { ok: true, tripId: input.tripId, vehicleId, driverId };
}

/** VAT input is a balance the tax authority owes back: an Asset, or a Liability used as its contra. */
export async function vatInputAccountProblem(id: string): Promise<string | null> {
  const a = await prisma.account.findUnique({ where: { id } });
  if (!a || !['Asset', 'Liability'].includes(a.account_type) || !a.is_postable || !a.isActive || a.deletedAt) {
    return 'VAT input must be an active, postable Asset or Liability account.';
  }
  return null;
}

/** VAT must be a number from 0 up to (not including) the amount it's part of. */
export function checkVat(amount: number, vat: number): string | null {
  if (!Number.isFinite(vat) || vat < 0) return 'VAT must be zero or more.';
  if (vat > 0 && vat >= amount) return 'The VAT must be less than the amount (the amount includes the VAT).';
  return null;
}

/**
 * The bank fee an expense keeps: only one paid from a bank account has any. A fee sent for
 * anything else is refused rather than dropped; one left over from before is cleared.
 */
async function resolveBankFee(
  sent: { bank_fee?: number | null; transfer_way?: string | null },
  before: { bank_fee: number; transfer_way: string | null },
  paid: { status: string; paymentAccountId: string | null; advanceId: string | null },
): Promise<{ ok: true; bank_fee: number; transfer_way: string | null } | { ok: false; message: string }> {
  const fee = sent.bank_fee === undefined ? before.bank_fee : sent.bank_fee ?? 0;
  if (!Number.isFinite(fee) || fee < 0) return { ok: false, message: 'The bank fee must be zero or more.' };
  const bank = paid.status === 'Paid' && paid.paymentAccountId && !paid.advanceId
    ? await prisma.bankAccount.findFirst({ where: { accountId: paid.paymentAccountId, is_cash: false }, select: { id: true } })
    : null;
  if (!bank) {
    if (sent.bank_fee) return { ok: false, message: 'A bank fee needs a paid expense and the bank account it was paid from.' };
    return { ok: true, bank_fee: 0, transfer_way: null };
  }
  return { ok: true, bank_fee: Math.round((fee + Number.EPSILON) * 100) / 100, transfer_way: sent.transfer_way === undefined ? before.transfer_way : sent.transfer_way };
}

const bankFeeFields = {
  /** What the bank took on top of `amount`. */
  bank_fee: z.union([z.string(), z.number()]).transform((v) => (v === '' ? 0 : Number(v))).optional().nullable(),
  transfer_way: z.enum(TRANSFER_WAYS).optional().nullable(),
};

const expenseSchema = z.object({
  ...bankFeeFields,
  category: z.string().min(1, 'Category is required'),
  status: z.enum(['Paid', 'Pending']).default('Paid'),
  driver_id: z.string().uuid().optional().nullable(),
  vehicle_id: z.string().uuid().optional().nullable(),
  trip_id: z.string().uuid().optional().nullable(),
  /** Bank or cash GL account a paid expense came out of. */
  payment_account_id: z.string().uuid().optional().nullable(),
  payee: z.string().optional().nullable(),
  amount: z.union([z.string(), z.number()]).transform((v) => parseFloat(v as string)),
  /** Reclaimable VAT inside `amount` (from the supplier's tax invoice). */
  vat_amount: z.union([z.string(), z.number()]).transform((v) => (v === '' ? 0 : parseFloat(v as string))).optional().nullable(),
  currency: z.string().optional(),
  expense_date: z.string().or(z.date()).optional(),
  payment_method: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  bill_issued_date: z.string().or(z.date()).optional().nullable(),
  bill_paid_date: z.string().or(z.date()).optional().nullable(),
  // Fuel log (category Fuel) — copied in from the Petro app.
  fuel_litres: z.union([z.string(), z.number()]).transform((v) => (v === '' ? null : parseFloat(v as string))).optional().nullable(),
  fuel_price_per_litre: z.union([z.string(), z.number()]).transform((v) => (v === '' ? null : parseFloat(v as string))).optional().nullable(),
  odometer_km: z.union([z.string(), z.number()]).transform((v) => (v === '' ? null : parseFloat(v as string))).optional().nullable(),
  station: z.string().max(120).optional().nullable(),
  receipt_url: z.string().max(500).optional().nullable(),
  /** The driver paid it on the road (driver's trip kanakku). */
  paid_by_driver: z.boolean().optional(),
  /** Paid out of this cash advance given to the driver (makes it Paid, from the advance). */
  advance_id: z.string().uuid().optional().nullable(),
});

/** An advance problem (not enough left, …) as a 400 the form can show. */
const advanceErrorResponse = (res: Response, err: unknown) =>
  err instanceof AccountingError ? res.status(err.statusCode).json({ success: false, error: { code: err.code, message: err.message } }) : null;

export const createExpense = async (req: Request, res: Response) => {
  try {
    const parseResult = expenseSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.issues[0].message,
          details: parseResult.error.format(),
        },
      });
    }

    const {
      category, status, driver_id, vehicle_id, trip_id, payee, amount, currency, expense_date,
      payment_method, description, bill_issued_date, bill_paid_date, payment_account_id, vat_amount,
      fuel_litres, fuel_price_per_litre, odometer_km, station, receipt_url, paid_by_driver, advance_id,
      bank_fee, transfer_way,
    } = parseResult.data;

    const paymentProblem = await checkPaymentAccount(payment_account_id);
    if (paymentProblem) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: paymentProblem } });
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Amount must be a positive number.' },
      });
    }
    const vat = vat_amount ?? 0;
    const vatProblem = checkVat(amount, vat);
    if (vatProblem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: vatProblem } });

    const expenseDate = toDate(expense_date) ?? new Date();
    const salaryProblem = await salaryExpenseProblem(category, expenseDate);
    if (salaryProblem) return res.status(409).json({ success: false, error: { code: 'IN_PAYROLL', message: salaryProblem } });
    const links = await resolveExpenseLinks({
      category,
      status: status || 'Paid',
      tripId: trip_id || null,
      vehicleId: vehicle_id || null,
      driverId: driver_id || null,
      expenseDate,
    });
    if (!links.ok) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: links.message } });
    }
    const driverPay = await resolveDriverPay({ paid_by_driver, advance_id }, links.driverId);
    if (!driverPay.ok) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: driverPay.message } });
    const finalStatus = driverPay.forceStatus ?? (status || 'Paid');
    const bankFee = await resolveBankFee(
      { bank_fee, transfer_way },
      { bank_fee: 0, transfer_way: null },
      { status: finalStatus, paymentAccountId: payment_account_id || null, advanceId: driverPay.advanceId },
    );
    if (!bankFee.ok) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: bankFee.message } });
    const baseCurrency = (await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { baseCurrency: true } }))?.baseCurrency || 'SAR';

    // ref_id is unique; two operators saving at the same instant can pick the same
    // number, so retry on collision rather than failing the save.
    let record;
    for (let attempt = 0; ; attempt++) {
      try {
        const refId = await nextExpenseRefId();
        record = await prisma.$transaction(async (tx) => {
          const created = await tx.expense.create({
          data: {
            ref_id: refId,
            category,
            status: finalStatus,
            driverId: links.driverId,
            vehicleId: links.vehicleId,
            tripId: links.tripId,
            // Paid out of a driver advance: the advance is where it came from, not a bank account
            paymentAccountId: driverPay.advanceId ? null : payment_account_id || null,
            paid_by_driver: driverPay.paid_by_driver,
            advanceId: driverPay.advanceId,
            payee: payee || null,
            amount,
            vat_amount: vat,
            bank_fee: bankFee.bank_fee,
            transfer_way: bankFee.transfer_way,
            currency: currency || baseCurrency,
            expense_date: expenseDate,
            payment_method: payment_method || null,
            description: description || null,
            bill_issued_date: toDate(bill_issued_date),
            bill_paid_date: toDate(bill_paid_date),
            fuel_litres: fuel_litres ?? null,
            fuel_price_per_litre: fuel_price_per_litre ?? null,
            odometer_km: odometer_km ?? null,
            station: station || null,
            receipt_url: receipt_url || null,
            entered_via: req.get('X-Client') === 'operator-app' ? 'operator_app' : 'web',
            created_by: (req as any).user?.id,
          },
          include: {
            driver: { select: { id: true, first_name: true, last_name: true, ref_id: true, deletedAt: true } },
            vehicle: { select: { id: true, plate_number: true, ref_id: true, deletedAt: true } },
            trip: { select: TRIP_SELECT },
          },
          });
          await moveAdvanceSpend(tx, null, { advanceId: created.advanceId, amount: created.amount, status: created.status });
          return created;
        });
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 4) {
          logger.warn({ err }, `Expense ref_id collision. Retrying attempt ${attempt + 1}...`);
          continue;
        }
        throw err;
      }
    }

    // Post to the ledger; the expense is saved either way, the result says if it didn't post
    const ledger = await syncExpenseLedger(record!.id, (req as any).user?.id);
    res.status(201).json({ success: true, data: { ...record, ledger_posted: ledger.entries.length > 0 }, ledger });
  } catch (error) {
    if (advanceErrorResponse(res, error)) return;
    logger.error({ err: error }, 'Failed to create expense');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to create expense' },
    });
  }
};

export const updateExpense = async (req: Request, res: Response) => {
  try {
    const updateSchema = expenseSchema.partial();
    const parseResult = updateSchema.safeParse(req.body);

    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.issues[0].message,
          details: parseResult.error.format(),
        },
      });
    }

    const existing = await findExpenseByIdOrRef(req.params.id as string);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Expense not found' },
      });
    }

    // A service order's expense follows the order: only its payment can be set from here, and
    // that is written to the order, so the next sync can't undo it.
    const link = (await maintenanceLinks([existing])).get(existing.id);
    if (link) return updateMaintenanceExpensePayment(req, res, existing, link);

    const data: any = { ...parseResult.data };

    // Check the links as they will be after the update, not just the fields sent
    const nextDate = 'expense_date' in data ? toDate(data.expense_date) ?? existing.expense_date : existing.expense_date;
    // Only when it becomes a salary of an already paid month: old ones stay editable
    const nextCategory = data.category ?? existing.category;
    if (nextCategory !== existing.category || nextDate.getTime() !== existing.expense_date.getTime()) {
      const salaryProblem = await salaryExpenseProblem(nextCategory, nextDate);
      if (salaryProblem) return res.status(409).json({ success: false, error: { code: 'IN_PAYROLL', message: salaryProblem } });
    }
    const links = await resolveExpenseLinks({
      category: data.category ?? existing.category,
      status: data.status ?? existing.status,
      tripId: 'trip_id' in data ? data.trip_id || null : existing.tripId,
      vehicleId: 'vehicle_id' in data ? data.vehicle_id || null : existing.vehicleId,
      driverId: 'driver_id' in data ? data.driver_id || null : existing.driverId,
      expenseDate: nextDate,
    });
    if (!links.ok) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: links.message } });
    }
    if ('payment_account_id' in data) {
      const paymentProblem = await checkPaymentAccount(data.payment_account_id);
      if (paymentProblem) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: paymentProblem } });
      }
      data.paymentAccountId = data.payment_account_id || null;
      delete data.payment_account_id;
    }
    delete data.trip_id;
    delete data.driver_id;
    delete data.vehicle_id;
    data.tripId = links.tripId;
    data.vehicleId = links.vehicleId;
    data.driverId = links.driverId;

    // Who paid: re-check the advance against the driver as it will be after the update
    const advanceSent = 'advance_id' in data;
    const driverPay = await resolveDriverPay(
      {
        paid_by_driver: 'paid_by_driver' in data ? data.paid_by_driver : existing.paid_by_driver,
        advance_id: advanceSent ? data.advance_id : existing.advanceId,
      },
      links.driverId,
    );
    if (!driverPay.ok) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: driverPay.message } });
    delete data.advance_id;
    data.advanceId = driverPay.advanceId;
    data.paid_by_driver = driverPay.paid_by_driver;
    if (driverPay.forceStatus) {
      data.status = driverPay.forceStatus;
      data.paymentAccountId = null;
    }

    if ('amount' in data && (!Number.isFinite(data.amount) || data.amount <= 0)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Amount must be a positive number.' },
      });
    }
    // Check the VAT against the amount as it will be after the update
    if ('vat_amount' in data || 'amount' in data) {
      if ('vat_amount' in data) data.vat_amount = data.vat_amount ?? 0;
      const vatProblem = checkVat('amount' in data ? data.amount : Number(existing.amount), 'vat_amount' in data ? data.vat_amount : Number(existing.vat_amount));
      if (vatProblem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: vatProblem } });
    }

    const bankFee = await resolveBankFee(
      { bank_fee: data.bank_fee, transfer_way: data.transfer_way },
      { bank_fee: Number(existing.bank_fee), transfer_way: existing.transfer_way },
      {
        status: data.status ?? existing.status,
        paymentAccountId: 'paymentAccountId' in data ? data.paymentAccountId : existing.paymentAccountId,
        advanceId: data.advanceId,
      },
    );
    if (!bankFee.ok) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: bankFee.message } });
    data.bank_fee = bankFee.bank_fee;
    data.transfer_way = bankFee.transfer_way;

    if ('expense_date' in data) {
      const parsed = toDate(data.expense_date);
      if (parsed) data.expense_date = parsed;
      else delete data.expense_date;
    }

    // Both nullable, unlike expense_date — an empty value here means "clear
    // it", not "leave the existing one alone".
    if ('bill_issued_date' in data) data.bill_issued_date = toDate(data.bill_issued_date);
    if ('bill_paid_date' in data) data.bill_paid_date = toDate(data.bill_paid_date);

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...data,
          updated_by: (req as any).user?.id,
        },
        include: {
          driver: { select: { id: true, first_name: true, last_name: true, ref_id: true, deletedAt: true } },
          vehicle: { select: { id: true, plate_number: true, ref_id: true, deletedAt: true } },
          trip: { select: TRIP_SELECT },
        },
      });
      await moveAdvanceSpend(
        tx,
        { advanceId: existing.advanceId, amount: existing.amount, status: existing.status },
        u.deletedAt ? null : { advanceId: u.advanceId, amount: u.amount, status: u.status },
      );
      return u;
    });

    const ledger = await syncExpenseLedger(updated.id, (req as any).user?.id);
    res.json({ success: true, data: { ...updated, ledger_posted: ledger.entries.length > 0 }, ledger });
  } catch (error) {
    if (advanceErrorResponse(res, error)) return;
    logger.error({ err: error }, 'Failed to update expense');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to update expense' },
    });
  }
};

type FoundExpense = NonNullable<Awaited<ReturnType<typeof findExpenseByIdOrRef>>>;

/**
 * Sets the payment of a service order's expense by setting it on the order. Anything else is
 * edited on the order itself.
 */
async function updateMaintenanceExpensePayment(req: Request, res: Response, existing: FoundExpense, link: { id: string; ref_id: string | null; status: string }) {
  const order = link.ref_id ?? 'this service order';
  const sent = Object.keys(req.body ?? {}).filter((k) => req.body[k] !== undefined);
  if (!sent.every((k) => ['status', 'bill_paid_date', 'payment_account_id', 'bank_fee', 'transfer_way'].includes(k))) {
    return res.status(409).json({
      success: false,
      error: { code: 'MAINTENANCE_LINKED', message: `This expense comes from service order ${order}. Edit the order; the expense follows it.`, maintenance_id: link.id },
    });
  }
  const status = req.body.status ?? existing.status;
  if (status === 'Paid' && link.status !== 'Completed') {
    return res.status(409).json({
      success: false,
      error: { code: 'MAINTENANCE_OPEN', message: `Service order ${order} is still open. Close it first; the workshop is paid once the work is done.`, maintenance_id: link.id },
    });
  }
  const account = status === 'Paid' ? ('payment_account_id' in req.body ? req.body.payment_account_id || null : existing.paymentAccountId) : null;
  const problem = await checkPaymentAccount(account);
  if (problem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: problem } });

  const sentFee = z.object(bankFeeFields).safeParse(req.body);
  if (!sentFee.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: sentFee.error.issues[0].message } });
  const bankFee = await resolveBankFee(sentFee.data, { bank_fee: Number(existing.bank_fee), transfer_way: existing.transfer_way }, { status, paymentAccountId: account, advanceId: null });
  if (!bankFee.ok) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: bankFee.message } });

  const userId = (req as any).user?.id;
  // Before the sync below, which posts the payment
  await prisma.expense.update({ where: { id: existing.id }, data: { bank_fee: bankFee.bank_fee, transfer_way: bankFee.transfer_way } });
  await prisma.maintenanceRecord.update({
    where: { id: link.id },
    data: { payment_status: status === 'Paid' ? 'Paid' : 'Pending', paymentAccountId: account, updated_by: userId },
  });
  await syncSingleMaintenanceExpense(link.id);
  const fresh = await findExpenseByIdOrRef(existing.id);
  const ledger = await syncExpenseLedger(existing.id, userId);
  res.json({ success: true, data: { ...fresh, ledger_posted: ledger.entries.length > 0, maintenance: link }, ledger });
}

/**
 * Deletes an expense and reverses what it had posted (dated today, so closed periods keep their
 * figures). A service order's expense goes with its order: deleting the expense alone was undone
 * by the next sync, which made it again from the order.
 */
async function removeExpense(existing: FoundExpense, userId?: string): Promise<{ maintenance: string | null }> {
  await dropExpenseCharge(existing.id, userId);
  const link = (await maintenanceLinks([existing])).get(existing.id);
  if (link) {
    await deleteMaintenanceWithExpense(link.id, userId);
    return { maintenance: link.ref_id };
  }
  await prisma.$transaction(async (tx) => {
    // Gives back to the driver advance anything it had drawn
    await moveAdvanceSpend(tx, existing.deletedAt ? null : { advanceId: existing.advanceId, amount: existing.amount, status: existing.status }, null);
    await tx.expense.delete({ where: { id: existing.id } });
  });
  await syncExpenseLedger(existing.id, userId);
  return { maintenance: null };
}

export const deleteExpense = async (req: Request, res: Response) => {
  try {
    const existing = await findExpenseByIdOrRef(req.params.id as string);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Expense not found' },
      });
    }

    const { maintenance } = await removeExpense(existing, (req as any).user?.id);

    res.json({
      success: true,
      message: maintenance ? `Expense and service order ${maintenance} deleted` : 'Expense permanently deleted successfully',
      data: { maintenance_deleted: maintenance },
    });
  } catch (error) {
    if (advanceErrorResponse(res, error)) return;
    logger.error({ err: error }, 'Failed to delete expense');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to delete expense' },
    });
  }
};

/**
 * Deletes several expenses, each as DELETE /:id would. One that can't be deleted doesn't stop the
 * rest; the answer says which failed and why.
 */
export const bulkDeleteExpenses = async (req: Request, res: Response) => {
  const parsed = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Choose the expenses to delete.' } });
  const userId = (req as any).user?.id;
  let deleted = 0;
  const maintenance: string[] = [];
  const failed: { id: string; message: string }[] = [];
  for (const id of [...new Set(parsed.data.ids)]) {
    try {
      const existing = await findExpenseByIdOrRef(id);
      // Already gone, e.g. it went with a service order deleted a moment ago in this same list
      if (!existing) continue;
      const r = await removeExpense(existing, userId);
      deleted += 1;
      if (r.maintenance) maintenance.push(r.maintenance);
    } catch (error: any) {
      logger.error({ err: error, id }, 'Failed to delete expense in bulk');
      failed.push({ id, message: error instanceof AccountingError ? error.message : 'Could not be deleted' });
    }
  }
  res.json({ success: true, data: { deleted, maintenance_deleted: maintenance, failed } });
};

/** A paid expense's "paid from" must be a bank or cash account (Finance → Bank & cash). */
async function checkPaymentAccount(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const bank = await prisma.bankAccount.findFirst({ where: { accountId: id, deletedAt: null }, include: { account: true } });
  if (!bank || !bank.account.isActive || bank.account.deletedAt || !bank.account.is_postable) return 'Choose a bank or cash account that is active.';
  return null;
}

/* ─── Ledger ─────────────────────────────────────────────────────────────── */

/** GET /expenses/:id/ledger: what is posted for the expense, what it should post, and any problem. */
export const getExpenseLedger = async (req: Request, res: Response) => {
  try {
    const existing = await findExpenseByIdOrRef(req.params.id as string);
    if (!existing) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    const status = await expenseLedgerStatus(existing.id);
    const accountIds = [...new Set(status.planned.flatMap((p) => p.lines.map((l) => l.accountId)))];
    const accounts = await prisma.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, account_code: true, name: true } });
    res.json({ success: true, data: { ...status, accounts } });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to read expense ledger');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** POST /expenses/:id/ledger: post (or repost) now. */
export const postExpenseLedger = async (req: Request, res: Response) => {
  try {
    const existing = await findExpenseByIdOrRef(req.params.id as string);
    if (!existing) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    const result = await syncExpenseLedger(existing.id, (req as any).user?.id);
    res.json({ success: true, data: result });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to post expense');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/**
 * POST /expenses/ledger/post-unposted: post the expenses matching the list filters that have no
 * ledger entry yet (at most 500 per call). Returns how many posted and why the others didn't.
 * `fallback_payment_account_id` fills in "paid from" on paid expenses that were saved without one.
 */
export const postUnpostedExpenses = async (req: Request, res: Response) => {
  try {
    const { fallback_payment_account_id: fallbackRaw, ...filters } = req.body ?? {};
    const fallback = typeof fallbackRaw === 'string' && fallbackRaw ? fallbackRaw : null;
    const fallbackProblem = await checkPaymentAccount(fallback);
    if (fallbackProblem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: fallbackProblem } });
    const where = buildExpenseWhere(filters);
    const candidates = await prisma.expense.findMany({ where, select: { id: true, ref_id: true }, orderBy: { expense_date: 'asc' }, take: 2000 });
    const posted = await inLedgerExpenseIds(candidates.map((c) => c.id));
    const todo = candidates.filter((c) => !posted.has(c.id)).slice(0, 500);
    let done = 0;
    const problems = new Map<string, { message: string; count: number; example: string }>();
    for (const c of todo) {
      if (fallback) await prisma.expense.updateMany({ where: { id: c.id, status: 'Paid', paymentAccountId: null }, data: { paymentAccountId: fallback } });
      const r = await syncExpenseLedger(c.id, (req as any).user?.id);
      if (r.entries.length > 0 && !r.problem) done += 1;
      else if (r.problem) {
        // One line per month for missing periods, not one per day.
        const month = r.problem.match(/^No open accounting period covers (\d{4}-\d{2})-\d{2}/)?.[1];
        const key = month ? `No open accounting period for ${month}. Open it in Finance → Accounting periods.` : r.problem;
        const p = problems.get(key) ?? { message: key, count: 0, example: c.ref_id ?? c.id };
        p.count += 1;
        problems.set(key, p);
      }
    }
    res.json({ success: true, data: { considered: todo.length, posted: done, remaining: candidates.length - posted.size - todo.length, problems: [...problems.values()] } });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to post unposted expenses');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** GET /expenses/ledger/setup: the category → account map, the default, payables, and what isn't posted. */
export const getExpenseLedgerSetup = async (_req: Request, res: Response) => {
  try {
    const s = await prisma.settings.findUnique({ where: { id: 'singleton' } });
    const ids = (await prisma.expense.findMany({ where: { deletedAt: null }, select: { id: true } })).map((e) => e.id);
    const posted = await inLedgerExpenseIds(ids);
    res.json({
      success: true,
      data: {
        enabled: Boolean(s?.defaultExpenseAccountId),
        default_expense_account_id: s?.defaultExpenseAccountId ?? null,
        category_accounts: (s?.expenseAccountMap as Record<string, string> | null) ?? {},
        payable_account_id: s?.defaultPayableAccountId ?? null,
        vat_input_account_id: s?.defaultVatInputAccountId ?? null,
        employee_advance_account_id: s?.defaultEmployeeAdvanceAccountId ?? null,
        bank_charges_account_id: s?.defaultBankChargesAccountId ?? null,
        bank_transfer_prices: s?.bankTransferPrices ?? {},
        unposted_count: ids.length - posted.size,
        // Salaries go through HR & Payroll from the first approved month
        payroll_in_use: (await prisma.payrollRun.count({ where: { status: { not: 'Draft' } } })) > 0,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const priceSchema = z.number().min(0).max(1000);
const setupSchema = z.object({
  /** Expense account the bank fees on paid expenses post to; null = the default account. */
  bank_charges_account_id: z.string().uuid().nullable().optional(),
  /** Per bank GL account: what it takes per kind of transfer, VAT included. */
  bank_transfer_prices: z.record(z.string().uuid(), z.object(Object.fromEntries(TRANSFER_PRICE_KEYS.map((k) => [k, priceSchema])))).optional(),
  default_expense_account_id: z.string().uuid().nullable(),
  category_accounts: z.record(z.string().min(1), z.string().uuid()),
  /** Accounts payable, used by to-pay expenses (the same account bills use). */
  payable_account_id: z.string().uuid().nullable().optional(),
  /** VAT input (reclaimable VAT on purchases); an Asset or Liability account. */
  vat_input_account_id: z.string().uuid().nullable().optional(),
  /** Driver / employee advances (Asset): cash advances to drivers, and expenses paid out of them. */
  employee_advance_account_id: z.string().uuid().nullable().optional(),
});

/** PUT /expenses/ledger/setup (Admin): which accounts expenses post to. */
export const updateExpenseLedgerSetup = async (req: Request, res: Response) => {
  try {
    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
    const { default_expense_account_id, category_accounts, payable_account_id, vat_input_account_id, employee_advance_account_id, bank_charges_account_id, bank_transfer_prices } = parsed.data;
    const expenseIds = [...new Set([default_expense_account_id, bank_charges_account_id, ...Object.values(category_accounts)].filter((x): x is string => Boolean(x)))];
    const accounts = await prisma.account.findMany({ where: { id: { in: expenseIds } } });
    const bad = expenseIds.find((id) => {
      const a = accounts.find((x) => x.id === id);
      return !a || a.account_type !== 'Expense' || !a.is_postable || !a.isActive || a.deletedAt;
    });
    if (bad) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Every expense account must be an active, postable account of type Expense.' } });
    if (vat_input_account_id) {
      const problem = await vatInputAccountProblem(vat_input_account_id);
      if (problem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: problem } });
    }
    if (payable_account_id) {
      const ap = await prisma.account.findUnique({ where: { id: payable_account_id } });
      if (!ap || ap.account_type !== 'Liability' || !ap.is_postable || !ap.isActive || ap.deletedAt) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Accounts payable must be an active, postable Liability account.' } });
      }
    }
    if (employee_advance_account_id) {
      const ea = await prisma.account.findUnique({ where: { id: employee_advance_account_id } });
      if (!ea || ea.account_type !== 'Asset' || !ea.is_postable || !ea.isActive || ea.deletedAt) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Driver / employee advances must be an active, postable Asset account.' } });
      }
    }
    await prisma.settings.update({
      where: { id: 'singleton' },
      data: {
        ...(employee_advance_account_id !== undefined ? { defaultEmployeeAdvanceAccountId: employee_advance_account_id } : {}),
        ...(bank_charges_account_id !== undefined ? { defaultBankChargesAccountId: bank_charges_account_id } : {}),
        ...(bank_transfer_prices !== undefined ? { bankTransferPrices: bank_transfer_prices } : {}),
        defaultExpenseAccountId: default_expense_account_id,
        expenseAccountMap: category_accounts,
        ...(payable_account_id !== undefined ? { defaultPayableAccountId: payable_account_id } : {}),
        ...(vat_input_account_id !== undefined ? { defaultVatInputAccountId: vat_input_account_id } : {}),
        updated_by: (req as any).user?.id,
      },
    });
    res.json({ success: true });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to save expense ledger setup');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** GET /expenses/:id/pdf — payment voucher for one expense. */
export const getExpensePdf = async (req: Request, res: Response) => {
  try {
    const e = await findExpenseByIdOrRef(req.params.id as string);
    if (!e) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    const [{ company, currency, timezone }, account] = await Promise.all([
      loadCompanyLetterhead(),
      e.paymentAccountId ? prisma.account.findUnique({ where: { id: e.paymentAccountId }, select: { name: true } }) : null,
    ]);
    const paid = e.status === 'Paid';
    const cur = e.currency || currency;
    pdfHeaders(res, `expense-voucher-${e.ref_id ?? 'expense'}`);
    renderVoucherPdf(
      {
        titleEn: paid ? 'PAYMENT VOUCHER' : 'EXPENSE VOUCHER',
        titleAr: paid ? 'سند صرف' : 'سند مصروف',
        number: e.ref_id ?? '',
        date: dashDay(e.expense_date, timezone),
        rows: [
          ['Paid to', e.payee],
          ['Expense', e.category],
          ['Status', paid ? null : e.status],
          ['Paid from', account?.name],
          ['Method', e.payment_method],
          ['Truck', e.vehicle?.plate_number],
          ['Driver', e.driver ? `${e.driver.first_name} ${e.driver.last_name ?? ''}`.trim() : null],
          ['Trip', e.trip?.ref_id],
        ],
        amount: Number(e.amount),
        currency: cur,
        amountNote: Number(e.vat_amount) > 0 ? `Includes VAT ${cur} ${num(Number(e.vat_amount))}` : null,
        notes: e.description,
        signatures: ['Prepared by', 'Approved by', 'Receiver signature'],
        unapproved: !paid,
        company,
      },
      res,
    );
  } catch (error) {
    if (!res.headersSent) res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the PDF' } });
    else res.end();
  }
};
