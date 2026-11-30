/**
 * Reversing a recorded payment (invoice and bill), against a real database.
 * Run locally: npm run test:payment-reversal-db (needs DATABASE_URL).
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { recordInvoicePayment, voidInvoice } from '../utils/invoiceEngine';
import { recordBillPayment, voidBill } from '../utils/billEngine';
import { billStatusAfterReversal, reverseBillPayment, reverseInvoicePayment } from '../utils/paymentReversal';

const n = (v: unknown) => Number(v);

test('a bill goes back to Approved once nothing is paid', () => {
  assert.equal(billStatusAfterReversal(1000, 1000), 'Approved');
  assert.equal(billStatusAfterReversal(1000, 400), 'PartiallyPaid');
  assert.equal(billStatusAfterReversal(1000, 0), 'Paid');
});

test('reversing payments', async (t) => {
  const ts = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  let bankGl = '';
  let invoiceId = '';
  let billId = '';

  t.before(async () => {
    const acc = (code: string, name: string, type: 'Asset' | 'Revenue' | 'Liability' | 'Expense') =>
      prisma.account.create({ data: { account_code: `PR-${code}-${ts}`, name, account_type: type, is_postable: true } });
    const [ar, rev, ap, bank] = await Promise.all([acc('AR', 'AR', 'Asset'), acc('REV', 'Revenue', 'Revenue'), acc('AP', 'AP', 'Liability'), acc('BANK', 'Bank', 'Asset')]);
    bankGl = bank.id;
    await prisma.bankAccount.create({ data: { accountId: bank.id, bank_name: 'Reversal bank' } });
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultPayableAccountId: ap.id },
      update: { defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultPayableAccountId: ap.id },
    });
    const now = new Date();
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) {
      await prisma.accountingPeriod.create({
        data: { name: `PR ${ts}`, start_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)), status: 'Open' },
      });
    } else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });

    const customer = await prisma.customer.create({ data: { name: `Reversal Customer ${ts}`, contact_phone: '+966500000011' } });
    invoiceId = (await prisma.invoice.create({ data: { ref_id: `INV-PR-${ts}`, customerId: customer.id, invoice_date: now, status: 'Issued', total_amount: 1000, balance_due: 1000 } })).id;
    billId = (await prisma.bill.create({ data: { ref_id: `BILL-PR-${ts}`, payee_name: 'Workshop', bill_date: now, status: 'Approved', total_amount: 800, balance_due: 800 } })).id;
  });

  await t.test('an invoice payment comes off and the invoice can be voided again', async () => {
    const { payment } = await recordInvoicePayment(invoiceId, '', { amount: 1000, payment_date: today, accountId: bankGl, payment_method: 'Bank transfer' });
    await assert.rejects(voidInvoice(invoiceId, ''), /Reverse them first/);
    await assert.rejects(reverseInvoicePayment(payment.id, ' '), /Say why/);
    const r = await reverseInvoicePayment(payment.id, 'Wrong invoice');
    assert.equal(r.payment.amount, 1000);
    assert.ok(r.entries?.reversal);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    assert.equal(inv.status, 'Issued');
    assert.equal(n(inv.paid_amount), 0);
    assert.equal(n(inv.balance_due), 1000);
    assert.equal(await prisma.invoicePayment.count({ where: { id: payment.id } }), 0);
    const original = await prisma.journalEntry.findFirstOrThrow({ where: { source_type: 'InvoicePayment', source_id: payment.id, reversalOfId: null } });
    assert.equal(original.status, 'Voided');
    // Bank and receivable net to zero for this payment
    const lines = await prisma.journalLine.findMany({ where: { journalEntry: { source_id: payment.id }, accountId: bankGl } });
    assert.equal(lines.reduce((t, l) => t + n(l.debit) - n(l.credit), 0), 0);
    await voidInvoice(invoiceId, '');
  });

  await t.test('a part payment: status follows the balance', async () => {
    const inv = await prisma.invoice.create({ data: { ref_id: `INV-PR2-${ts}`, customerId: (await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).customerId, invoice_date: new Date(), status: 'Issued', total_amount: 1000, balance_due: 1000 } });
    const a = await recordInvoicePayment(inv.id, '', { amount: 400, payment_date: today, accountId: bankGl });
    await recordInvoicePayment(inv.id, '', { amount: 600, payment_date: today, accountId: bankGl });
    await reverseInvoicePayment(a.payment.id, 'Bounced cheque');
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    assert.equal(after.status, 'PartiallyPaid');
    assert.equal(n(after.balance_due), 400);
  });

  await t.test('a reconciled payment cannot be reversed', async () => {
    const inv = await prisma.invoice.findFirstOrThrow({ where: { ref_id: `INV-PR2-${ts}` } });
    const p = await prisma.invoicePayment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    await prisma.journalLine.updateMany({ where: { journalEntryId: p.journalEntryId!, accountId: bankGl }, data: { reconciled: true } });
    await assert.rejects(reverseInvoicePayment(p.id, 'Try anyway'), /reconciled/);
  });

  await t.test('a bill payment comes off and the bill goes back to Approved', async () => {
    const { payment } = await recordBillPayment(billId, '', { amount: 800, payment_date: today, accountId: bankGl });
    await assert.rejects(voidBill(billId, ''), /Reverse them first/);
    await reverseBillPayment(payment.id, 'Paid the wrong supplier');
    const bill = await prisma.bill.findUniqueOrThrow({ where: { id: billId } });
    assert.equal(bill.status, 'Approved');
    assert.equal(n(bill.balance_due), 800);
    assert.equal(n(bill.paid_amount), 0);
  });

  t.after(async () => {
    await prisma.$disconnect();
  });
});
