/**
 * Advances: undo a use, and give the money back (roadmap 2.5).
 *
 * - reverseAdvanceApplication: an advance used on an invoice / bill by mistake. Its contra entry is
 *   reversed, the document owes again, the advance gets the amount back. (Uses on a driver pay
 *   settlement are undone by voiding that settlement.)
 * - returnAdvance: unused advance money paid back (customer: Dr customer advances · Cr bank) or
 *   received back (provider / employee: Dr bank · Cr provider / employee advance). Stored as an
 *   AdvanceApplication with no document — its journal entry carries the bank side — so it counts as
 *   used, can be reversed the same way, and needs no new table.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError, postJournalEntryTx, voidJournalEntryTx } from './accountingEngine';
import { statusForBalance } from './creditNoteEngine';
import { billStatusFor, checkReason } from './paymentReversal';
import { nextJournalEntryRefId } from './refId';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toUuidOrNull = (id?: string | null): string | null => (id && UUID_REGEX.test(id) ? id : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

export function advanceStatusFor(amount: number, applied: number): 'Open' | 'PartiallyApplied' | 'FullyApplied' {
  if (applied <= 0.005) return 'Open';
  return applied >= amount - 0.005 ? 'FullyApplied' : 'PartiallyApplied';
}

export async function moveAdvance(tx: Prisma.TransactionClient, advanceId: string, delta: number) {
  const a = await tx.advance.findUnique({ where: { id: advanceId } });
  if (!a) throw new AccountingError('Advance not found', 'NOT_FOUND', 404);
  const applied = r2(Number(a.applied_amount) + delta);
  const remaining = r2(Number(a.amount) - applied);
  if (applied < -0.005 || remaining < -0.005) throw new AccountingError(`Only ${Number(a.remaining_amount).toFixed(2)} of the advance is left`, 'EXCEEDS_REMAINING_AMOUNT', 400);
  const u = await tx.advance.updateMany({
    where: { id: a.id, applied_amount: a.applied_amount },
    data: { applied_amount: applied, remaining_amount: remaining, status: advanceStatusFor(Number(a.amount), applied) },
  });
  if (u.count === 0) throw new AccountingError('The advance changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
  return a;
}

export async function reverseAdvanceApplication(applicationId: string, reason: string, userId?: string | null) {
  const why = checkReason(reason);
  return prisma.$transaction(async (tx) => {
    const app = await tx.advanceApplication.findUnique({ where: { id: applicationId }, include: { advance: true, invoice: true, bill: true } });
    if (!app) throw new AccountingError('That use of the advance was not found', 'NOT_FOUND', 404);
    if (app.payrollItemId) throw new AccountingError('This was taken back from a salary in HR & Payroll. Reopen that payroll instead.', 'IN_PAYROLL', 400);
    if (app.driverSettlementId) throw new AccountingError('This was recovered in a driver pay settlement. Void that settlement instead.', 'IN_SETTLEMENT', 400);
    if (app.advance.status === 'Void') throw new AccountingError('The advance is void', 'ADVANCE_VOID', 400);
    const amount = Number(app.amount);
    if (app.journalEntryId) {
      const je = await tx.journalEntry.findUnique({ where: { id: app.journalEntryId }, include: { lines: true } });
      if (je?.lines.some((l) => l.reconciled)) throw new AccountingError('Its bank line is already reconciled. Undo that reconciliation first.', 'RECONCILED', 400);
      if (je?.status === 'Posted') await voidJournalEntryTx(tx, je.id, userId, `Reversal of advance ${app.advance.ref_id ?? ''} use: ${why}`);
    }
    if (app.invoice) {
      const inv = app.invoice;
      if (inv.status === 'Void') throw new AccountingError('Its invoice is void', 'INVOICE_VOID', 400);
      const paid = r2(Number(inv.paid_amount) - amount);
      const balance = r2(Number(inv.balance_due) + amount);
      await tx.invoice.update({ where: { id: inv.id }, data: { paid_amount: Math.max(0, paid), balance_due: balance, status: statusForBalance(balance, Math.max(0, paid), Number(inv.credited_amount)), updated_by: toUuidOrNull(userId) } });
    }
    if (app.bill) {
      const b = app.bill;
      if (b.status === 'Void') throw new AccountingError('Its bill is void', 'BILL_VOID', 400);
      const paid = r2(Number(b.paid_amount) - amount);
      const balance = r2(Number(b.balance_due) + amount);
      await tx.bill.update({ where: { id: b.id }, data: { paid_amount: Math.max(0, paid), balance_due: balance, status: billStatusFor(balance, Math.max(0, paid), Number(b.credited_amount)), updated_by: toUuidOrNull(userId) } });
    }
    await moveAdvance(tx, app.advanceId, -amount);
    await tx.advanceApplication.delete({ where: { id: app.id } });
    return { advanceId: app.advanceId, advanceRef: app.advance.ref_id, invoiceId: app.invoiceId, billId: app.billId, amount, reason: why, kind: app.invoiceId ? 'invoice' : app.billId ? 'bill' : 'return' };
  });
}

export async function returnAdvance(input: { advanceId: string; amount: number; returnDate: string; accountId: string; paymentMethod?: string | null; reference?: string | null; userId?: string | null }) {
  const amount = r2(input.amount);
  if (!(amount > 0)) throw new AccountingError('The amount must be above zero', 'INVALID_AMOUNT', 400);
  return prisma.$transaction(async (tx) => {
    const a = await tx.advance.findUnique({ where: { id: input.advanceId }, include: { journalEntry: { include: { lines: true } } } });
    if (!a) throw new AccountingError('Advance not found', 'NOT_FOUND', 404);
    if (a.status === 'Void') throw new AccountingError('The advance is void', 'ADVANCE_VOID', 400);
    const bank = await tx.bankAccount.findFirst({ where: { accountId: input.accountId, deletedAt: null }, include: { account: true } });
    if (!bank || !bank.account.isActive || bank.account.deletedAt) throw new AccountingError('Pick a bank or cash account', 'INVALID_ACCOUNT', 400);
    // The advance's own holding account: the non-bank line of the entry that recorded it
    const holding = a.journalEntry?.lines.find((l) => l.accountId !== a.accountId)?.accountId;
    if (!holding) throw new AccountingError("Can't find the account this advance is held in (its entry is missing)", 'NO_ADVANCE_ACCOUNT', 400);
    const date = new Date(input.returnDate);
    const period = await tx.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: date }, end_date: { gte: date } } });
    if (!period) throw new AccountingError(`No open accounting period covers ${input.returnDate}`, 'NO_OPEN_PERIOD', 400);
    await moveAdvance(tx, a.id, amount);

    const out = a.direction === 'Received'; // we hold the customer's money → it goes back out
    const what = `${out ? 'Refund' : 'Return'} of advance ${a.ref_id ?? ''}`.replace(/\s+/g, ' ').trim();
    const draft = await tx.journalEntry.create({
      data: {
        ref_id: await nextJournalEntryRefId(tx),
        entry_date: date,
        memo: `${what}${input.reference ? ` · ${input.reference}` : ''}`,
        status: 'Draft',
        periodId: period.id,
        source_type: 'AdvanceApplication',
        source_id: a.id,
        reference: input.reference?.trim() || null,
        created_by: toUuidOrNull(input.userId),
        lines: {
          create: out
            ? [
                { account: { connect: { id: holding } }, debit: amount, credit: 0, description: what },
                { account: { connect: { id: input.accountId } }, debit: 0, credit: amount, description: `${what}${input.paymentMethod ? ` (${input.paymentMethod})` : ''}` },
              ]
            : [
                { account: { connect: { id: input.accountId } }, debit: amount, credit: 0, description: `${what}${input.paymentMethod ? ` (${input.paymentMethod})` : ''}` },
                { account: { connect: { id: holding } }, debit: 0, credit: amount, description: what },
              ],
        },
      },
    });
    const je = await postJournalEntryTx(tx, draft.id, input.userId);
    const app = await tx.advanceApplication.create({ data: { advanceId: a.id, amount, applied_date: date, journalEntryId: je.id, created_by: toUuidOrNull(input.userId) } });
    return { application: app, advanceRef: a.ref_id, direction: a.direction, journalEntryId: je.id };
  });
}
