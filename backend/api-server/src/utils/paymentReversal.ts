/**
 * Reversing a recorded payment (roadmap 1.2): the payment was entered by mistake (wrong invoice,
 * wrong amount, bounced transfer). Its journal entry is reversed (voidJournalEntryTx posts the
 * mirror entry, so the ledger keeps both), the payment row is removed, and the document's paid
 * amount, balance and status go back. The caller writes the audit log with the removed payment's
 * details and the reason, so nothing is lost.
 *
 * Blocked when the payment's bank line is already reconciled: the bank statement says the money
 * moved, so the reconciliation has to be undone first.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError, voidJournalEntryTx } from './accountingEngine';
import { statusForBalance } from './creditNoteEngine';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toUuidOrNull = (id?: string | null): string | null => (id && UUID_REGEX.test(id) ? id : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A bill's status from its figures: back to Approved when nothing is paid or credited. */
export function billStatusFor(balance: number, paid: number, credited: number): 'Approved' | 'PartiallyPaid' | 'Paid' {
  if (balance <= 0.005) return 'Paid';
  return paid > 0.005 || credited > 0.005 ? 'PartiallyPaid' : 'Approved';
}

/** @deprecated kept for callers/tests: status when only payments exist. */
export function billStatusAfterReversal(total: number, balance: number): 'Approved' | 'PartiallyPaid' | 'Paid' {
  return billStatusFor(balance, total - balance, 0);
}

export function checkReason(reason?: string | null): string {
  const r = reason?.trim() ?? '';
  if (r.length < 3) throw new AccountingError('Say why the payment is reversed', 'REASON_REQUIRED', 400);
  return r.slice(0, 500);
}

async function reverseEntry(tx: Prisma.TransactionClient, journalEntryId: string | null, userId: string | null | undefined, memo: string) {
  if (!journalEntryId) return null;
  const je = await tx.journalEntry.findUnique({ where: { id: journalEntryId }, include: { lines: true } });
  if (!je) return null;
  if (je.lines.some((l) => l.reconciled)) {
    throw new AccountingError(
      'This payment is already reconciled with the bank statement. Undo that reconciliation first, then reverse the payment.',
      'PAYMENT_RECONCILED',
      400,
    );
  }
  if (je.status !== 'Posted') return null;
  const res = await voidJournalEntryTx(tx, je.id, userId, memo);
  return { original: je.ref_id, reversal: res.reversal.ref_id };
}

export async function reverseInvoicePayment(paymentId: string, reason: string, userId?: string | null) {
  const why = checkReason(reason);
  return prisma.$transaction(async (tx) => {
    const p = await tx.invoicePayment.findUnique({ where: { id: paymentId }, include: { invoice: true, account: { select: { name: true } } } });
    if (!p) throw new AccountingError('Payment not found', 'NOT_FOUND', 404);
    const inv = p.invoice;
    if (inv.status === 'Void') throw new AccountingError('Its invoice is void', 'INVOICE_VOID', 400);
    const amount = Number(p.amount);
    const entries = await reverseEntry(tx, p.journalEntryId, userId, `Reversal of payment ${amount.toFixed(2)} on ${inv.ref_id ?? 'invoice'}: ${why}`);

    const paid = r2(Number(inv.paid_amount) - amount);
    const balance = r2(Number(inv.balance_due) + amount);
    if (paid < -0.005) throw new AccountingError('The invoice figures do not add up; contact support', 'INCONSISTENT', 409);
    const updated = await tx.invoice.updateMany({
      where: { id: inv.id, paid_amount: inv.paid_amount, balance_due: inv.balance_due },
      data: { paid_amount: Math.max(0, paid), balance_due: balance, status: statusForBalance(balance, Math.max(0, paid), Number(inv.credited_amount)), updated_by: toUuidOrNull(userId) },
    });
    if (updated.count === 0) throw new AccountingError('The invoice changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
    await tx.invoicePayment.delete({ where: { id: p.id } });
    return {
      invoiceId: inv.id,
      invoiceRef: inv.ref_id,
      payment: { id: p.id, amount, payment_date: p.payment_date, method: p.payment_method, reference: p.reference, account: p.account?.name ?? null },
      entries,
      reason: why,
    };
  });
}

export async function reverseBillPayment(paymentId: string, reason: string, userId?: string | null) {
  const why = checkReason(reason);
  return prisma.$transaction(async (tx) => {
    const p = await tx.billPayment.findUnique({ where: { id: paymentId }, include: { bill: true, account: { select: { name: true } } } });
    if (!p) throw new AccountingError('Payment not found', 'NOT_FOUND', 404);
    const bill = p.bill;
    if (bill.status === 'Void') throw new AccountingError('Its bill is void', 'BILL_VOID', 400);
    const amount = Number(p.amount);
    const entries = await reverseEntry(tx, p.journalEntryId, userId, `Reversal of payment ${amount.toFixed(2)} on ${bill.ref_id ?? 'bill'}: ${why}`);

    const paid = r2(Number(bill.paid_amount) - amount);
    const balance = r2(Number(bill.balance_due) + amount);
    if (paid < -0.005) throw new AccountingError('The bill figures do not add up; contact support', 'INCONSISTENT', 409);
    const updated = await tx.bill.updateMany({
      where: { id: bill.id, paid_amount: bill.paid_amount, balance_due: bill.balance_due },
      data: { paid_amount: Math.max(0, paid), balance_due: balance, status: billStatusFor(balance, Math.max(0, paid), Number(bill.credited_amount ?? 0)), updated_by: toUuidOrNull(userId) },
    });
    if (updated.count === 0) throw new AccountingError('The bill changed at the same time; try again', 'CONCURRENCY_ERROR', 409);
    await tx.billPayment.delete({ where: { id: p.id } });
    return {
      billId: bill.id,
      billRef: bill.ref_id,
      payment: { id: p.id, amount, payment_date: p.payment_date, method: p.payment_method, reference: p.reference, account: p.account?.name ?? null },
      entries,
      reason: why,
    };
  });
}
