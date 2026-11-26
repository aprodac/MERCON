/**
 * Supplier credits (debit notes / purchase returns) and supplier refunds — the payables mirror of
 * credit notes (creditNoteEngine).
 *
 * Issuing posts  Dr payable (total) · Cr each line's cost account (before VAT) · Cr VAT input (VAT).
 * It comes off its bill up to what that bill still owes; the rest is supplier credit
 * (remaining_amount): use it on another bill of the same supplier (application, no journal entry),
 * or record the money the supplier paid back (refund: Dr bank/cash · Cr payable).
 * A bill can't be credited for more than its total less earlier supplier credits on it.
 * Voiding a credit needs its refunds voided first; its applications are removed.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError, postJournalEntryTx, voidJournalEntryTx } from './accountingEngine';
import { creditableLeft, splitCredit } from './creditNoteEngine';
import { billStatusFor } from './paymentReversal';
import { generateRefId, nextJournalEntryRefId } from './refId';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toUuidOrNull = (id?: string | null): string | null => (id && UUID_REGEX.test(id) ? id : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface SupplierCreditLineInput {
  description: string;
  accountId: string;
  amount: number;
  tax_rate: number;
}

export function supplierCreditFigures(lines: SupplierCreditLineInput[]) {
  if (!lines.length) throw new AccountingError('Add at least one line to credit', 'NO_LINES', 400);
  const out = lines.map((l) => {
    if (!l.description?.trim()) throw new AccountingError('Every line needs a description', 'INVALID_LINE', 400);
    if (!l.accountId) throw new AccountingError('Every line needs the cost account it reduces', 'INVALID_LINE', 400);
    if (!(l.amount > 0)) throw new AccountingError('Line amounts must be above zero', 'INVALID_AMOUNT', 400);
    if (!(l.tax_rate >= 0 && l.tax_rate <= 100)) throw new AccountingError('VAT rate must be between 0 and 100', 'INVALID_TAX_RATE', 400);
    const amount = r2(l.amount);
    return { description: l.description.trim(), accountId: l.accountId, amount, tax_rate: l.tax_rate, tax_amount: r2((amount * l.tax_rate) / 100) };
  });
  const subtotal = r2(out.reduce((t, l) => t + l.amount, 0));
  const tax = r2(out.reduce((t, l) => t + l.tax_amount, 0));
  return { lines: out, subtotal, tax, total: r2(subtotal + tax) };
}

/** Same supplier: the same provider, or (no provider on either) the same payee name. */
export function sameSupplier(a: { providerId: string | null; payee_name: string | null }, b: { providerId: string | null; payee_name: string | null }) {
  if (a.providerId || b.providerId) return a.providerId === b.providerId;
  return (a.payee_name ?? '').trim().toLowerCase() === (b.payee_name ?? '').trim().toLowerCase() && Boolean(a.payee_name?.trim());
}

const OPEN_BILL = ['Approved', 'PartiallyPaid'];

async function openPeriodFor(tx: Prisma.TransactionClient, date: Date, label: string) {
  const period = await tx.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: date }, end_date: { gte: date } } });
  if (!period) throw new AccountingError(`No open accounting period covers ${label}`, 'NO_OPEN_PERIOD', 400);
  return period;
}

async function moveBillCredit(tx: Prisma.TransactionClient, billId: string, amount: number, userId?: string | null) {
  const bill = await tx.bill.findUnique({ where: { id: billId } });
  if (!bill) throw new AccountingError('Bill not found', 'NOT_FOUND', 404);
  const credited = r2(Number(bill.credited_amount) + amount);
  const balance = r2(Number(bill.balance_due) - amount);
  if (balance < -0.005) throw new AccountingError(`That is more than ${bill.ref_id ?? 'the bill'} still owes (${Number(bill.balance_due).toFixed(2)})`, 'EXCEEDS_BALANCE_DUE', 400);
  const updated = await tx.bill.updateMany({
    where: { id: bill.id, balance_due: bill.balance_due, credited_amount: bill.credited_amount },
    data: { credited_amount: credited, balance_due: balance, status: billStatusFor(balance, Number(bill.paid_amount), credited), updated_by: toUuidOrNull(userId) },
  });
  if (updated.count === 0) throw new AccountingError('The bill changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
  return bill;
}

async function moveCreditFigures(tx: Prisma.TransactionClient, creditId: string, d: { applied?: number; refunded?: number }) {
  const c = await tx.supplierCredit.findUnique({ where: { id: creditId } });
  if (!c) throw new AccountingError('Supplier credit not found', 'NOT_FOUND', 404);
  const applied = r2(Number(c.applied_amount) + (d.applied ?? 0));
  const refunded = r2(Number(c.refunded_amount) + (d.refunded ?? 0));
  const remaining = r2(Number(c.total_amount) - applied - refunded);
  if (remaining < -0.005 || applied < -0.005 || refunded < -0.005) {
    throw new AccountingError(`Only ${Number(c.remaining_amount).toFixed(2)} of ${c.ref_id ?? 'the supplier credit'} is left to use`, 'EXCEEDS_REMAINING_CREDIT', 400);
  }
  const updated = await tx.supplierCredit.updateMany({
    where: { id: c.id, applied_amount: c.applied_amount, refunded_amount: c.refunded_amount },
    data: { applied_amount: applied, refunded_amount: refunded, remaining_amount: remaining },
  });
  if (updated.count === 0) throw new AccountingError('The supplier credit changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
  return c;
}

export async function issueSupplierCredit(input: { billId: string; creditDate: string; reason: string; lines: SupplierCreditLineInput[]; userId?: string | null }) {
  const reason = input.reason?.trim();
  if (!reason) throw new AccountingError('Say why the supplier credit is issued', 'REASON_REQUIRED', 400);
  const figures = supplierCreditFigures(input.lines);

  return prisma.$transaction(async (tx) => {
    const bill = await tx.bill.findUnique({ where: { id: input.billId } });
    if (!bill) throw new AccountingError('Bill not found', 'NOT_FOUND', 404);
    if (!['Approved', 'PartiallyPaid', 'Paid'].includes(bill.status)) {
      throw new AccountingError(`A ${bill.status.toLowerCase()} bill can't take a supplier credit — approve it first`, 'CANNOT_CREDIT', 400);
    }
    const earlier = await tx.supplierCredit.aggregate({ where: { billId: bill.id, status: 'Issued' }, _sum: { total_amount: true } });
    const left = creditableLeft(Number(bill.total_amount), Number(earlier._sum.total_amount ?? 0));
    if (figures.total - left > 0.005) {
      throw new AccountingError(`The credit (${figures.total.toFixed(2)}) is more than is left to credit on ${bill.ref_id ?? 'the bill'} (${left.toFixed(2)})`, 'EXCEEDS_CREDITABLE', 400);
    }

    const settings = await tx.settings.findUnique({ where: { id: 'singleton' } });
    const ap = settings?.defaultPayableAccountId;
    const vat = settings?.defaultVatInputAccountId;
    if (!ap) throw new AccountingError('The payables account is not set in Settings.', 'SETTINGS_NOT_CONFIGURED', 400);
    if (figures.tax > 0 && !vat) throw new AccountingError('The VAT input account is not set. An Admin can choose it in Invoices → Ledger setup.', 'SETTINGS_NOT_CONFIGURED', 400);
    const accounts = await tx.account.findMany({ where: { id: { in: [...new Set(figures.lines.map((l) => l.accountId))] } } });
    for (const l of figures.lines) {
      const a = accounts.find((x) => x.id === l.accountId);
      if (!a || !a.isActive || a.deletedAt || !a.is_postable) throw new AccountingError(`The account on "${l.description}" can't take postings`, 'ACCOUNT_INACTIVE', 400);
    }

    const date = new Date(input.creditDate);
    const period = await openPeriodFor(tx, date, input.creditDate);
    const split = splitCredit(figures.total, Number(bill.balance_due));
    const refId = await generateRefId('DN', () => tx.supplierCredit.findMany({ select: { ref_id: true } }));
    const credit = await tx.supplierCredit.create({
      data: {
        ref_id: refId,
        billId: bill.id,
        providerId: bill.providerId,
        payee_name: bill.payee_name,
        credit_date: date,
        reason,
        status: 'Issued',
        subtotal: figures.subtotal,
        tax_amount: figures.tax,
        total_amount: figures.total,
        applied_amount: split.applied,
        remaining_amount: split.remaining,
        created_by: toUuidOrNull(input.userId),
        lines: { create: figures.lines },
      },
    });

    const what = `Supplier credit ${refId} on ${bill.ref_id ?? 'bill'}`;
    const lines: Prisma.JournalLineCreateWithoutJournalEntryInput[] = [
      { account: { connect: { id: ap } }, debit: figures.total, credit: 0, description: what },
      ...figures.lines.map((l) => ({ account: { connect: { id: l.accountId } }, debit: 0, credit: l.amount, description: `${what}: ${l.description}` })),
      ...(figures.tax > 0 ? [{ account: { connect: { id: vat as string } }, debit: 0, credit: figures.tax, description: `VAT on ${what}` }] : []),
    ];
    const draft = await tx.journalEntry.create({
      data: {
        ref_id: await nextJournalEntryRefId(tx),
        entry_date: date,
        memo: `${what}: ${reason}`,
        status: 'Draft',
        periodId: period.id,
        source_type: 'SupplierCredit',
        source_id: credit.id,
        created_by: toUuidOrNull(input.userId),
        lines: { create: lines },
      },
    });
    const entry = await postJournalEntryTx(tx, draft.id, input.userId);

    if (split.applied > 0) {
      await tx.supplierCreditApplication.create({ data: { creditId: credit.id, billId: bill.id, amount: split.applied, applied_date: date, created_by: toUuidOrNull(input.userId) } });
      await moveBillCredit(tx, bill.id, split.applied, input.userId);
    }
    return tx.supplierCredit.update({ where: { id: credit.id }, data: { journalEntryId: entry.id }, include: { lines: true } });
  });
}

export async function applySupplierCredit(input: { creditId: string; billId: string; amount: number; appliedDate: string; userId?: string | null }) {
  const amount = r2(input.amount);
  if (!(amount > 0)) throw new AccountingError('The amount must be above zero', 'INVALID_AMOUNT', 400);
  return prisma.$transaction(async (tx) => {
    const credit = await tx.supplierCredit.findUnique({ where: { id: input.creditId } });
    if (!credit) throw new AccountingError('Supplier credit not found', 'NOT_FOUND', 404);
    if (credit.status !== 'Issued') throw new AccountingError('Only an issued supplier credit can be used', 'CANNOT_APPLY', 400);
    const bill = await tx.bill.findUnique({ where: { id: input.billId } });
    if (!bill) throw new AccountingError('Bill not found', 'NOT_FOUND', 404);
    if (!sameSupplier(credit, bill)) throw new AccountingError('A supplier credit can only be used on a bill of the same supplier', 'OTHER_SUPPLIER', 400);
    if (!OPEN_BILL.includes(bill.status)) throw new AccountingError(`${bill.ref_id ?? 'The bill'} has nothing left to pay`, 'BILL_NOT_OPEN', 400);
    await moveCreditFigures(tx, credit.id, { applied: amount });
    await moveBillCredit(tx, bill.id, amount, input.userId);
    return tx.supplierCreditApplication.create({ data: { creditId: credit.id, billId: bill.id, amount, applied_date: new Date(input.appliedDate), created_by: toUuidOrNull(input.userId) } });
  });
}

export async function removeSupplierCreditApplication(applicationId: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const app = await tx.supplierCreditApplication.findUnique({ where: { id: applicationId }, include: { credit: true, bill: true } });
    if (!app) throw new AccountingError('That credit use was not found', 'NOT_FOUND', 404);
    if (app.credit.status !== 'Issued') throw new AccountingError('Its supplier credit is void', 'CANNOT_REMOVE', 400);
    if (app.bill.status === 'Void') throw new AccountingError('Its bill is void', 'CANNOT_REMOVE', 400);
    await moveCreditFigures(tx, app.creditId, { applied: -Number(app.amount) });
    await moveBillCredit(tx, app.billId, -Number(app.amount), userId);
    await tx.supplierCreditApplication.delete({ where: { id: app.id } });
    return app;
  });
}

export async function recordSupplierRefund(input: { creditId: string; amount: number; refundDate: string; accountId: string; paymentMethod?: string | null; reference?: string | null; notes?: string | null; userId?: string | null }) {
  const amount = r2(input.amount);
  if (!(amount > 0)) throw new AccountingError('The amount must be above zero', 'INVALID_AMOUNT', 400);
  return prisma.$transaction(async (tx) => {
    const credit = await tx.supplierCredit.findUnique({ where: { id: input.creditId }, include: { bill: { select: { ref_id: true } } } });
    if (!credit) throw new AccountingError('Supplier credit not found', 'NOT_FOUND', 404);
    if (credit.status !== 'Issued') throw new AccountingError('Only an issued supplier credit can be refunded', 'CANNOT_REFUND', 400);
    const bank = await tx.bankAccount.findFirst({ where: { accountId: input.accountId, deletedAt: null }, include: { account: true } });
    if (!bank || !bank.account.isActive || bank.account.deletedAt) throw new AccountingError('Pick the bank or cash account the money came into', 'INVALID_ACCOUNT', 400);
    const settings = await tx.settings.findUnique({ where: { id: 'singleton' } });
    const ap = settings?.defaultPayableAccountId;
    if (!ap) throw new AccountingError('The payables account is not set in Settings.', 'SETTINGS_NOT_CONFIGURED', 400);

    const date = new Date(input.refundDate);
    const period = await openPeriodFor(tx, date, input.refundDate);
    await moveCreditFigures(tx, credit.id, { refunded: amount });
    const refId = await generateRefId('SR', () => tx.supplierRefund.findMany({ select: { ref_id: true } }));
    const refund = await tx.supplierRefund.create({
      data: {
        ref_id: refId,
        creditId: credit.id,
        amount,
        refund_date: date,
        accountId: input.accountId,
        payment_method: input.paymentMethod?.trim() || null,
        reference: input.reference?.trim() || null,
        notes: input.notes?.trim() || null,
        created_by: toUuidOrNull(input.userId),
      },
    });
    const what = `Supplier refund ${refId} of ${credit.ref_id ?? 'supplier credit'}`;
    const draft = await tx.journalEntry.create({
      data: {
        ref_id: await nextJournalEntryRefId(tx),
        entry_date: date,
        memo: `${what} (${credit.bill?.ref_id ?? 'bill'})`,
        status: 'Draft',
        periodId: period.id,
        source_type: 'SupplierRefund',
        source_id: refund.id,
        reference: input.reference?.trim() || null,
        created_by: toUuidOrNull(input.userId),
        lines: {
          create: [
            { account: { connect: { id: input.accountId } }, debit: amount, credit: 0, description: what },
            { account: { connect: { id: ap } }, debit: 0, credit: amount, description: what },
          ],
        },
      },
    });
    const entry = await postJournalEntryTx(tx, draft.id, input.userId);
    return tx.supplierRefund.update({ where: { id: refund.id }, data: { journalEntryId: entry.id } });
  });
}

export async function voidSupplierRefund(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.supplierRefund.findUnique({ where: { id } });
    if (!r) throw new AccountingError('Refund not found', 'NOT_FOUND', 404);
    if (r.status !== 'Issued') throw new AccountingError('This refund is already void', 'CANNOT_VOID', 400);
    if (r.journalEntryId) await voidJournalEntryTx(tx, r.journalEntryId, userId, `Void of supplier refund ${r.ref_id ?? ''}`.trim());
    await moveCreditFigures(tx, r.creditId, { refunded: -Number(r.amount) });
    return tx.supplierRefund.update({ where: { id: r.id }, data: { status: 'Void', voidedAt: new Date() } });
  });
}

export async function voidSupplierCredit(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.supplierCredit.findUnique({ where: { id }, include: { applications: { include: { bill: { select: { status: true } } } }, refunds: { where: { status: 'Issued' } } } });
    if (!c) throw new AccountingError('Supplier credit not found', 'NOT_FOUND', 404);
    if (c.status !== 'Issued') throw new AccountingError('Only an issued supplier credit can be voided', 'CANNOT_VOID', 400);
    if (c.refunds.length) throw new AccountingError(`${c.ref_id ?? 'This credit'} has a refund recorded (${c.refunds.map((r) => r.ref_id).join(', ')}). Void the refund first.`, 'HAS_REFUNDS', 400);
    if (c.journalEntryId) await voidJournalEntryTx(tx, c.journalEntryId, userId, `Void of supplier credit ${c.ref_id ?? ''}`.trim());
    for (const app of c.applications) {
      if (app.bill.status === 'Void') continue;
      await moveBillCredit(tx, app.billId, -Number(app.amount), userId);
    }
    await tx.supplierCreditApplication.deleteMany({ where: { creditId: c.id } });
    return tx.supplierCredit.update({ where: { id: c.id }, data: { status: 'Void', voidedAt: new Date(), applied_amount: 0, remaining_amount: 0 } });
  });
}
