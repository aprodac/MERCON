/**
 * Sales return → customer credit → use on another invoice / refund, against a real database.
 * Run locally: npm run test:sales-return-db (needs DATABASE_URL; leaves its rows behind with a
 * timestamped name, like the other *-db tests).
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { applyCreditNote, issueCreditNote, refundCreditNote, removeCreditApplication, voidCreditNote, voidRefund } from '../utils/creditNoteEngine';
import { buildCustomerStatement } from '../controllers/customerStatementController';

const n = (v: unknown) => Number(v);

test('sales return and refund flow', async (t) => {
  const ts = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  let customerId = '';
  let otherCustomerId = '';
  let arId = '';
  let bankGl = '';
  let paidInvoice = '';
  let openInvoice = '';

  t.before(async () => {
    const acc = (code: string, name: string, type: 'Asset' | 'Revenue' | 'Liability') =>
      prisma.account.create({ data: { account_code: `T-${code}-${ts}`, name, account_type: type, is_postable: true } });
    const [ar, rev, vat, bank] = await Promise.all([acc('AR', 'AR (test)', 'Asset'), acc('REV', 'Revenue (test)', 'Revenue'), acc('VAT', 'VAT out (test)', 'Liability'), acc('BANK', 'Bank (test)', 'Asset')]);
    arId = ar.id;
    bankGl = bank.id;
    await prisma.bankAccount.create({ data: { accountId: bank.id, bank_name: 'Test bank' } });
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
      update: { defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
    });
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) await prisma.accountingPeriod.create({ data: { name: `Test ${ts}`, start_date: start, end_date: end, status: 'Open' } });
    else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });

    customerId = (await prisma.customer.create({ data: { name: `Return Customer ${ts}`, contact_phone: '+966500000009' } })).id;
    otherCustomerId = (await prisma.customer.create({ data: { name: `Other Customer ${ts}`, contact_phone: '+966500000010' } })).id;
    const inv = (status: 'Paid' | 'Issued', paid: number, ref: string, customer = customerId) =>
      prisma.invoice.create({
        data: { ref_id: `${ref}-${ts}`, customerId: customer, invoice_date: now, status, subtotal: 1000, tax_rate: 15, tax_amount: 150, total_amount: 1150, paid_amount: paid, balance_due: 1150 - paid },
      });
    paidInvoice = (await inv('Paid', 1150, 'INV-PAID')).id;
    openInvoice = (await inv('Issued', 0, 'INV-OPEN')).id;
  });

  let noteId = '';
  await t.test('a credit note on a paid invoice becomes customer credit', async () => {
    const note = await issueCreditNote({ invoiceId: paidInvoice, creditDate: today, reason: 'Trip cancelled', lines: [{ description: 'Return', amount: 400, tax_rate: 15 }] });
    noteId = note.id;
    assert.equal(n(note.total_amount), 460);
    assert.equal(n(note.applied_amount), 0);
    assert.equal(n(note.remaining_amount), 460);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: paidInvoice } });
    assert.equal(inv.status, 'Paid');
    assert.equal(n(inv.balance_due), 0);
  });

  await t.test("can't credit more than was invoiced", async () => {
    await assert.rejects(issueCreditNote({ invoiceId: paidInvoice, creditDate: today, reason: 'x', lines: [{ description: 'Too much', amount: 700, tax_rate: 15 }] }), /more than is left to credit/);
  });

  let appId = '';
  await t.test('credit is used on another invoice of the same customer', async () => {
    await assert.rejects(applyCreditNote({ noteId, invoiceId: paidInvoice, amount: 10, appliedDate: today }), /nothing left to pay/);
    await assert.rejects(applyCreditNote({ noteId, invoiceId: openInvoice, amount: 500, appliedDate: today }), /left to use/);
    const app = await applyCreditNote({ noteId, invoiceId: openInvoice, amount: 160, appliedDate: today });
    appId = app.id;
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: openInvoice } });
    assert.equal(n(inv.balance_due), 990);
    assert.equal(n(inv.credited_amount), 160);
    assert.equal(inv.status, 'PartiallyPaid');
    const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: noteId } });
    assert.equal(n(note.remaining_amount), 300);
  });

  await t.test("another customer's invoice can't take the credit", async () => {
    const other = await prisma.invoice.create({ data: { ref_id: `INV-OTHER-${ts}`, customerId: otherCustomerId, invoice_date: new Date(), status: 'Issued', total_amount: 100, balance_due: 100 } });
    await assert.rejects(applyCreditNote({ noteId, invoiceId: other.id, amount: 10, appliedDate: today }), /same customer/);
  });

  let refundId = '';
  await t.test('the rest is refunded from the bank: Dr receivable, Cr bank', async () => {
    await assert.rejects(refundCreditNote({ noteId, amount: 301, refundDate: today, accountId: bankGl }), /left to use/);
    await assert.rejects(refundCreditNote({ noteId, amount: 10, refundDate: today, accountId: arId }), /bank or cash/);
    const refund = await refundCreditNote({ noteId, amount: 300, refundDate: today, accountId: bankGl, paymentMethod: 'Bank transfer', reference: 'UTR-1' });
    refundId = refund.id;
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: refund.journalEntryId! }, include: { lines: true } });
    assert.equal(je.status, 'Posted');
    assert.equal(n(je.lines.find((l) => l.accountId === arId)?.debit), 300);
    assert.equal(n(je.lines.find((l) => l.accountId === bankGl)?.credit), 300);
    const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: noteId } });
    assert.equal(n(note.remaining_amount), 0);
    assert.equal(n(note.refunded_amount), 300);
  });

  await t.test('the customer statement nets to what they owe', async () => {
    const st = await buildCustomerStatement(customerId);
    assert.ok(st);
    const types = st!.lines.map((l) => l.type);
    assert.ok(types.includes('CreditNote'));
    assert.ok(types.includes('Refund'));
    // Invoiced 2,300 (no payment rows in this fixture) − 460 credit + 300 refund = 2,140
    assert.equal(st!.closing_balance, 2140);
  });

  await t.test("a refunded credit note can't be voided until the refund is", async () => {
    await assert.rejects(voidCreditNote(noteId), /Void the refund first/);
    await voidRefund(refundId);
    const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: noteId } });
    assert.equal(n(note.remaining_amount), 300);
  });

  await t.test('removing a use puts the credit back', async () => {
    await removeCreditApplication(appId);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: openInvoice } });
    assert.equal(n(inv.balance_due), 1150);
    assert.equal(inv.status, 'Issued');
    const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: noteId } });
    assert.equal(n(note.remaining_amount), 460);
  });

  await t.test('voiding the note gives every invoice its balance back', async () => {
    await applyCreditNote({ noteId, invoiceId: openInvoice, amount: 100, appliedDate: today });
    await voidCreditNote(noteId);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: openInvoice } });
    assert.equal(n(inv.balance_due), 1150);
    assert.equal(n(inv.credited_amount), 0);
    assert.equal(await prisma.creditNoteApplication.count({ where: { creditNoteId: noteId } }), 0);
  });

  await t.test('a part-paid invoice: credit comes off the balance first', async () => {
    const inv = await prisma.invoice.create({ data: { ref_id: `INV-PART-${ts}`, customerId, invoice_date: new Date(), status: 'PartiallyPaid', total_amount: 1150, paid_amount: 850, balance_due: 300 } });
    const note = await issueCreditNote({ invoiceId: inv.id, creditDate: today, reason: 'Discount agreed', lines: [{ description: 'Discount', amount: 500, tax_rate: 0 }] });
    assert.equal(n(note.applied_amount), 300);
    assert.equal(n(note.remaining_amount), 200);
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    assert.equal(after.status, 'Paid');
    assert.equal(n(after.balance_due), 0);
  });

  t.after(async () => {
    await prisma.$disconnect();
  });
});
