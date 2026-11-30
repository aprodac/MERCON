/**
 * Credit notes (sales returns) and customer refunds.
 *
 * Issuing posts   Dr revenue (before VAT) · Dr VAT output (the VAT) · Cr receivable (total).
 * The note comes off its own invoice up to what that invoice still owes; the rest is customer
 * credit (remaining_amount), which can be used on another invoice of the same customer (an
 * application, no journal entry: receivable against receivable) or paid back as a refund
 * (Dr receivable · Cr bank/cash). A note can't take back more than its invoice's total less
 * earlier credit notes on it. Voiding a note needs its refunds voided first; its applications
 * are removed and each invoice gets its balance back.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError, postJournalEntryTx, voidJournalEntryTx } from './accountingEngine';
import { generateRefId, nextJournalEntryRefId } from './refId';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toUuidOrNull = (id?: string | null): string | null => (id && UUID_REGEX.test(id) ? id : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface CreditLineInput {
  description: string;
  amount: number;
  tax_rate: number;
}

/** Each line's VAT (rounded per line, like invoices) and the totals. */
export function creditNoteFigures(lines: CreditLineInput[]) {
  if (!lines.length) throw new AccountingError('Add at least one line to credit', 'NO_LINES', 400);
  const out = lines.map((l) => {
    if (!l.description?.trim()) throw new AccountingError('Every line needs a description', 'INVALID_LINE', 400);
    if (!(l.amount > 0)) throw new AccountingError('Line amounts must be above zero', 'INVALID_AMOUNT', 400);
    if (!(l.tax_rate >= 0 && l.tax_rate <= 100)) throw new AccountingError('VAT rate must be between 0 and 100', 'INVALID_TAX_RATE', 400);
    const amount = r2(l.amount);
    return { description: l.description.trim(), amount, tax_rate: l.tax_rate, tax_amount: r2((amount * l.tax_rate) / 100) };
  });
  const subtotal = r2(out.reduce((t, l) => t + l.amount, 0));
  const tax = r2(out.reduce((t, l) => t + l.tax_amount, 0));
  return { lines: out, subtotal, tax, total: r2(subtotal + tax) };
}

/** How a new credit splits: what comes off its own invoice now, and what is left as customer credit. */
export function splitCredit(total: number, invoiceBalance: number) {
  const applied = r2(Math.max(0, Math.min(total, invoiceBalance)));
  return { applied, remaining: r2(total - applied) };
}

/** What an invoice can still be credited: its total less the credit notes already issued on it. */
export function creditableLeft(invoiceTotal: number, earlierCredits: number) {
  return r2(Math.max(0, invoiceTotal - earlierCredits));
}

/** The invoice's status once its balance changes: settled, part-settled, or still issued. */
export function statusForBalance(balance: number, paid: number, credited: number): 'Paid' | 'PartiallyPaid' | 'Issued' {
  if (balance <= 0.005) return 'Paid';
  return paid > 0.005 || credited > 0.005 ? 'PartiallyPaid' : 'Issued';
}


const CREDITABLE = ['Issued', 'PartiallyPaid', 'Paid'];
const OPEN_INVOICE = ['Issued', 'PartiallyPaid'];

async function openPeriodFor(tx: Prisma.TransactionClient, date: Date, label: string) {
  const period = await tx.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: date }, end_date: { gte: date } } });
  if (!period) throw new AccountingError(`No open accounting period covers ${label}`, 'NO_OPEN_PERIOD', 400);
  return period;
}

/** Takes `amount` of credit off an invoice (or puts it back with a negative amount), keeping its status right. */
async function moveInvoiceCredit(tx: Prisma.TransactionClient, invoiceId: string, amount: number, userId?: string | null) {
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!inv) throw new AccountingError('Invoice not found', 'NOT_FOUND', 404);
  const credited = r2(Number(inv.credited_amount) + amount);
  const balance = r2(Number(inv.balance_due) - amount);
  if (balance < -0.005) throw new AccountingError(`That is more than ${inv.ref_id ?? 'the invoice'} still owes (${Number(inv.balance_due).toFixed(2)})`, 'EXCEEDS_BALANCE_DUE', 400);
  const updated = await tx.invoice.updateMany({
    where: { id: inv.id, balance_due: inv.balance_due, credited_amount: inv.credited_amount },
    data: { credited_amount: credited, balance_due: balance, status: statusForBalance(balance, Number(inv.paid_amount), credited), updated_by: toUuidOrNull(userId) },
  });
  if (updated.count === 0) throw new AccountingError('The invoice changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
  return inv;
}

/** Moves the note's own figures: applied / refunded change by the deltas, remaining follows. */
async function moveNoteFigures(tx: Prisma.TransactionClient, noteId: string, d: { applied?: number; refunded?: number }) {
  const n = await tx.creditNote.findUnique({ where: { id: noteId } });
  if (!n) throw new AccountingError('Credit note not found', 'NOT_FOUND', 404);
  const applied = r2(Number(n.applied_amount) + (d.applied ?? 0));
  const refunded = r2(Number(n.refunded_amount) + (d.refunded ?? 0));
  const remaining = r2(Number(n.total_amount) - applied - refunded);
  if (remaining < -0.005 || applied < -0.005 || refunded < -0.005) {
    throw new AccountingError(`Only ${Number(n.remaining_amount).toFixed(2)} of ${n.ref_id ?? 'the credit note'} is left to use`, 'EXCEEDS_REMAINING_CREDIT', 400);
  }
  const updated = await tx.creditNote.updateMany({
    where: { id: n.id, applied_amount: n.applied_amount, refunded_amount: n.refunded_amount },
    data: { applied_amount: applied, refunded_amount: refunded, remaining_amount: remaining },
  });
  if (updated.count === 0) throw new AccountingError('The credit note changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
  return n;
}

export async function issueCreditNote(input: { invoiceId: string; creditDate: string; reason: string; lines: CreditLineInput[]; userId?: string | null }) {
  const reason = input.reason?.trim();
  if (!reason) throw new AccountingError('Say why the credit note is issued', 'REASON_REQUIRED', 400);
  const figures = creditNoteFigures(input.lines);

  return prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new AccountingError('Invoice not found', 'NOT_FOUND', 404);
    if (!CREDITABLE.includes(invoice.status)) {
      throw new AccountingError(`A ${invoice.status.toLowerCase()} invoice can't take a credit note`, 'CANNOT_CREDIT', 400);
    }
    const earlier = await tx.creditNote.aggregate({ where: { invoiceId: invoice.id, status: 'Issued' }, _sum: { total_amount: true } });
    const left = creditableLeft(Number(invoice.total_amount), Number(earlier._sum.total_amount ?? 0));
    if (figures.total - left > 0.005) {
      throw new AccountingError(`The credit (${figures.total.toFixed(2)}) is more than is left to credit on ${invoice.ref_id ?? 'the invoice'} (${left.toFixed(2)})`, 'EXCEEDS_CREDITABLE', 400);
    }

    const settings = await tx.settings.findUnique({ where: { id: 'singleton' } });
    const ar = settings?.defaultReceivableAccountId;
    const revenue = settings?.defaultRevenueAccountId;
    const vat = settings?.defaultVatOutputAccountId;
    if (!ar || !revenue) throw new AccountingError('The receivable or revenue account for invoices is not set. An Admin can choose them in Invoices → Ledger setup.', 'SETTINGS_NOT_CONFIGURED', 400);
    if (figures.tax > 0 && !vat) throw new AccountingError('The VAT output account is not set. An Admin can choose it in Invoices → Ledger setup.', 'SETTINGS_NOT_CONFIGURED', 400);

    const creditDate = new Date(input.creditDate);
    const period = await openPeriodFor(tx, creditDate, input.creditDate);
    const split = splitCredit(figures.total, Number(invoice.balance_due));

    const refId = await generateRefId('CN', () => tx.creditNote.findMany({ select: { ref_id: true } }));
    const note = await tx.creditNote.create({
      data: {
        ref_id: refId,
        invoiceId: invoice.id,
        customerId: invoice.customerId,
        credit_date: creditDate,
        reason,
        status: 'Issued',
        subtotal: figures.subtotal,
        tax_amount: figures.tax,
        total_amount: figures.total,
        applied_amount: split.applied,
        refunded_amount: 0,
        remaining_amount: split.remaining,
        created_by: toUuidOrNull(input.userId),
        lines: { create: figures.lines },
      },
    });

    const lines: Prisma.JournalLineCreateWithoutJournalEntryInput[] = [
      { account: { connect: { id: revenue } }, debit: figures.subtotal, credit: 0, description: `Credit note ${refId} on ${invoice.ref_id ?? 'invoice'}` },
      ...(figures.tax > 0 ? [{ account: { connect: { id: vat as string } }, debit: figures.tax, credit: 0, description: `VAT on credit note ${refId}` }] : []),
      { account: { connect: { id: ar } }, debit: 0, credit: figures.total, description: `Credit note ${refId} on ${invoice.ref_id ?? 'invoice'}` },
    ];
    const draft = await tx.journalEntry.create({
      data: {
        ref_id: await nextJournalEntryRefId(tx),
        entry_date: creditDate,
        memo: `Credit note ${refId} on ${invoice.ref_id ?? 'invoice'}: ${reason}`,
        status: 'Draft',
        periodId: period.id,
        source_type: 'CreditNote',
        source_id: note.id,
        created_by: toUuidOrNull(input.userId),
        lines: { create: lines },
      },
    });
    const entry = await postJournalEntryTx(tx, draft.id, input.userId);

    if (split.applied > 0) {
      await tx.creditNoteApplication.create({ data: { creditNoteId: note.id, invoiceId: invoice.id, amount: split.applied, applied_date: creditDate, created_by: toUuidOrNull(input.userId) } });
      await moveInvoiceCredit(tx, invoice.id, split.applied, input.userId);
    }

    return tx.creditNote.update({ where: { id: note.id }, data: { journalEntryId: entry.id }, include: { lines: true } });
  });
}

/** Uses part of a note's customer credit on another (or its own) open invoice of the same customer. */
export async function applyCreditNote(input: { noteId: string; invoiceId: string; amount: number; appliedDate: string; userId?: string | null }) {
  const amount = r2(input.amount);
  if (!(amount > 0)) throw new AccountingError('The amount must be above zero', 'INVALID_AMOUNT', 400);
  return prisma.$transaction(async (tx) => {
    const note = await tx.creditNote.findUnique({ where: { id: input.noteId } });
    if (!note) throw new AccountingError('Credit note not found', 'NOT_FOUND', 404);
    if (note.status !== 'Issued') throw new AccountingError('Only an issued credit note can be used', 'CANNOT_APPLY', 400);
    const invoice = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new AccountingError('Invoice not found', 'NOT_FOUND', 404);
    if (invoice.customerId !== note.customerId) throw new AccountingError('A credit can only be used on an invoice of the same customer', 'OTHER_CUSTOMER', 400);
    if (!OPEN_INVOICE.includes(invoice.status)) throw new AccountingError(`${invoice.ref_id ?? 'The invoice'} has nothing left to pay`, 'INVOICE_NOT_OPEN', 400);

    await moveNoteFigures(tx, note.id, { applied: amount });
    await moveInvoiceCredit(tx, invoice.id, amount, input.userId);
    return tx.creditNoteApplication.create({
      data: { creditNoteId: note.id, invoiceId: invoice.id, amount, applied_date: new Date(input.appliedDate), created_by: toUuidOrNull(input.userId) },
    });
  });
}

/** Takes a used credit back off an invoice; the note has that much customer credit again. */
export async function removeCreditApplication(applicationId: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const app = await tx.creditNoteApplication.findUnique({ where: { id: applicationId }, include: { creditNote: true, invoice: true } });
    if (!app) throw new AccountingError('That credit use was not found', 'NOT_FOUND', 404);
    if (app.creditNote.status !== 'Issued') throw new AccountingError('Its credit note is void', 'CANNOT_REMOVE', 400);
    if (app.invoice.status === 'Void') throw new AccountingError('Its invoice is void', 'CANNOT_REMOVE', 400);
    const amount = Number(app.amount);
    await moveNoteFigures(tx, app.creditNoteId, { applied: -amount });
    await moveInvoiceCredit(tx, app.invoiceId, -amount, userId);
    await tx.creditNoteApplication.delete({ where: { id: app.id } });
    return app;
  });
}

export interface RefundInput {
  noteId: string;
  amount: number;
  refundDate: string;
  accountId: string;
  paymentMethod?: string | null;
  reference?: string | null;
  notes?: string | null;
  userId?: string | null;
}

/** Pays unused credit back to the customer: Dr receivable · Cr the bank / cash account. */
export async function refundCreditNote(input: RefundInput) {
  const amount = r2(input.amount);
  if (!(amount > 0)) throw new AccountingError('The refund must be above zero', 'INVALID_AMOUNT', 400);
  return prisma.$transaction(async (tx) => {
    const note = await tx.creditNote.findUnique({ where: { id: input.noteId }, include: { invoice: { select: { ref_id: true } } } });
    if (!note) throw new AccountingError('Credit note not found', 'NOT_FOUND', 404);
    if (note.status !== 'Issued') throw new AccountingError('Only an issued credit note can be refunded', 'CANNOT_REFUND', 400);

    const bank = await tx.bankAccount.findFirst({ where: { accountId: input.accountId, deletedAt: null }, include: { account: true } });
    if (!bank || !bank.account.isActive || bank.account.deletedAt) throw new AccountingError('Pick the bank or cash account the refund is paid from', 'INVALID_ACCOUNT', 400);

    const settings = await tx.settings.findUnique({ where: { id: 'singleton' } });
    const ar = settings?.defaultReceivableAccountId;
    if (!ar) throw new AccountingError('The receivable account for invoices is not set. An Admin can choose it in Invoices → Ledger setup.', 'SETTINGS_NOT_CONFIGURED', 400);

    const date = new Date(input.refundDate);
    const period = await openPeriodFor(tx, date, input.refundDate);
    await moveNoteFigures(tx, note.id, { refunded: amount });

    const refId = await generateRefId('RF', () => tx.customerRefund.findMany({ select: { ref_id: true } }));
    const refund = await tx.customerRefund.create({
      data: {
        ref_id: refId,
        customerId: note.customerId,
        creditNoteId: note.id,
        amount,
        refund_date: date,
        accountId: input.accountId,
        payment_method: input.paymentMethod?.trim() || null,
        reference: input.reference?.trim() || null,
        notes: input.notes?.trim() || null,
        status: 'Issued',
        created_by: toUuidOrNull(input.userId),
      },
    });
    const what = `Refund ${refId} of credit note ${note.ref_id ?? ''}`.trim();
    const draft = await tx.journalEntry.create({
      data: {
        ref_id: await nextJournalEntryRefId(tx),
        entry_date: date,
        memo: `${what} (${note.invoice?.ref_id ?? 'invoice'})`,
        status: 'Draft',
        periodId: period.id,
        source_type: 'CustomerRefund',
        source_id: refund.id,
        reference: input.reference?.trim() || null,
        created_by: toUuidOrNull(input.userId),
        lines: {
          create: [
            { account: { connect: { id: ar } }, debit: amount, credit: 0, description: what },
            { account: { connect: { id: input.accountId } }, debit: 0, credit: amount, description: what },
          ],
        },
      },
    });
    const entry = await postJournalEntryTx(tx, draft.id, input.userId);
    return tx.customerRefund.update({ where: { id: refund.id }, data: { journalEntryId: entry.id } });
  });
}

/** Reverses a refund's entry; the amount is customer credit on its note again. */
export async function voidRefund(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const refund = await tx.customerRefund.findUnique({ where: { id } });
    if (!refund) throw new AccountingError('Refund not found', 'NOT_FOUND', 404);
    if (refund.status !== 'Issued') throw new AccountingError('This refund is already void', 'CANNOT_VOID', 400);
    if (refund.journalEntryId) await voidJournalEntryTx(tx, refund.journalEntryId, userId, `Void of refund ${refund.ref_id ?? ''}`.trim());
    await moveNoteFigures(tx, refund.creditNoteId, { refunded: -Number(refund.amount) });
    return tx.customerRefund.update({ where: { id: refund.id }, data: { status: 'Void', voidedAt: new Date() } });
  });
}

export async function voidCreditNote(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const note = await tx.creditNote.findUnique({
      where: { id },
      include: { invoice: true, applications: { include: { invoice: { select: { status: true, ref_id: true } } } }, refunds: { where: { status: 'Issued' } } },
    });
    if (!note) throw new AccountingError('Credit note not found', 'NOT_FOUND', 404);
    if (note.status !== 'Issued') throw new AccountingError('Only an issued credit note can be voided', 'CANNOT_VOID', 400);
    if (note.invoice.status === 'Void') throw new AccountingError('Its invoice is void', 'CANNOT_VOID', 400);
    if (note.refunds.length) {
      throw new AccountingError(`${note.ref_id ?? 'This credit note'} has been refunded (${note.refunds.map((r) => r.ref_id).join(', ')}). Void the refund first.`, 'HAS_REFUNDS', 400);
    }
    if (note.journalEntryId) await voidJournalEntryTx(tx, note.journalEntryId, userId, `Void of credit note ${note.ref_id ?? ''}`.trim());
    for (const app of note.applications) {
      if (app.invoice.status === 'Void') continue;
      await moveInvoiceCredit(tx, app.invoiceId, -Number(app.amount), userId);
    }
    await tx.creditNoteApplication.deleteMany({ where: { creditNoteId: note.id } });
    return tx.creditNote.update({ where: { id: note.id }, data: { status: 'Void', voidedAt: new Date(), applied_amount: 0, remaining_amount: 0 } });
  });
}
