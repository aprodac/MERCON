/**
 * Supplier credits (debit notes / purchase returns) and supplier refunds, against a real database.
 * Run locally: npm run test:supplier-credit-db (needs DATABASE_URL).
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { recordBillPayment, voidBill } from '../utils/billEngine';
import { loadVatReturn } from '../services/vatReturn';
import {
  applySupplierCredit,
  issueSupplierCredit,
  recordSupplierRefund,
  removeSupplierCreditApplication,
  sameSupplier,
  supplierCreditFigures,
  voidSupplierCredit,
  voidSupplierRefund,
} from '../utils/supplierCreditEngine';

const n = (v: unknown) => Number(v);

test('figures and same-supplier rule', () => {
  const f = supplierCreditFigures([{ description: 'Returned tyres', accountId: 'x', amount: 1000, tax_rate: 15 }]);
  assert.equal(f.total, 1150);
  assert.throws(() => supplierCreditFigures([{ description: 'x', accountId: '', amount: 10, tax_rate: 15 }]), /cost account/);
  assert.ok(sameSupplier({ providerId: 'p1', payee_name: null }, { providerId: 'p1', payee_name: 'x' }));
  assert.ok(!sameSupplier({ providerId: 'p1', payee_name: null }, { providerId: null, payee_name: 'p1' }));
  assert.ok(sameSupplier({ providerId: null, payee_name: 'Al Wefaq ' }, { providerId: null, payee_name: 'al wefaq' }));
  assert.ok(!sameSupplier({ providerId: null, payee_name: '' }, { providerId: null, payee_name: '' }));
});

test('supplier credit flow', async (t) => {
  const ts = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  let ap = '';
  let cost = '';
  let vatIn = '';
  let bank = '';
  let paidBill = '';
  let openBill = '';

  t.before(async () => {
    const acc = (code: string, name: string, type: 'Asset' | 'Liability' | 'Expense') => prisma.account.create({ data: { account_code: `SC-${code}-${ts}`, name, account_type: type, is_postable: true } });
    const [a, c, v, b] = await Promise.all([acc('AP', 'Payables', 'Liability'), acc('COST', 'Repairs', 'Expense'), acc('VATIN', 'VAT input', 'Asset'), acc('BANK', 'Bank', 'Asset')]);
    ap = a.id; cost = c.id; vatIn = v.id; bank = b.id;
    await prisma.bankAccount.create({ data: { accountId: b.id, bank_name: 'SC bank' } });
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultPayableAccountId: ap, defaultVatInputAccountId: vatIn },
      update: { defaultPayableAccountId: ap, defaultVatInputAccountId: vatIn },
    });
    const now = new Date();
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) await prisma.accountingPeriod.create({ data: { name: `SC ${ts}`, start_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)), status: 'Open' } });
    else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });
    const payee = `Workshop ${ts}`;
    paidBill = (await prisma.bill.create({ data: { ref_id: `B-PAID-${ts}`, payee_name: payee, bill_date: now, status: 'Approved', subtotal: 2000, tax_amount: 300, total_amount: 2300, balance_due: 2300 } })).id;
    await recordBillPayment(paidBill, '', { amount: 2300, payment_date: today, accountId: bank });
    openBill = (await prisma.bill.create({ data: { ref_id: `B-OPEN-${ts}`, payee_name: payee, bill_date: now, status: 'Approved', subtotal: 1000, tax_amount: 150, total_amount: 1150, balance_due: 1150 } })).id;
  });

  let creditId = '';
  await t.test('a return on a paid bill posts Dr payable / Cr cost / Cr VAT and becomes supplier credit', async () => {
    const c = await issueSupplierCredit({ billId: paidBill, creditDate: today, reason: 'Parts returned', lines: [{ description: 'Brake pads returned', accountId: cost, amount: 600, tax_rate: 15 }] });
    creditId = c.id;
    assert.equal(n(c.total_amount), 690);
    assert.equal(n(c.remaining_amount), 690);
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: c.journalEntryId! }, include: { lines: true } });
    assert.equal(n(je.lines.find((l) => l.accountId === ap)?.debit), 690);
    assert.equal(n(je.lines.find((l) => l.accountId === cost)?.credit), 600);
    assert.equal(n(je.lines.find((l) => l.accountId === vatIn)?.credit), 90);
    await assert.rejects(issueSupplierCredit({ billId: paidBill, creditDate: today, reason: 'x', lines: [{ description: 'Too much', accountId: cost, amount: 1500, tax_rate: 15 }] }), /more than is left/);
  });

  await t.test('used on another bill of the same supplier; payment then settles the rest', async () => {
    await applySupplierCredit({ creditId, billId: openBill, amount: 400, appliedDate: today });
    let b = await prisma.bill.findUniqueOrThrow({ where: { id: openBill } });
    assert.equal(n(b.balance_due), 750);
    assert.equal(b.status, 'PartiallyPaid');
    await recordBillPayment(openBill, '', { amount: 750, payment_date: today, accountId: bank });
    b = await prisma.bill.findUniqueOrThrow({ where: { id: openBill } });
    assert.equal(n(b.balance_due), 0);
    assert.equal(b.status, 'Paid');
  });

  await t.test('the rest comes back as money: Dr bank / Cr payable', async () => {
    const r = await recordSupplierRefund({ creditId, amount: 290, refundDate: today, accountId: bank, reference: 'TRX-1' });
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: r.journalEntryId! }, include: { lines: true } });
    assert.equal(n(je.lines.find((l) => l.accountId === bank)?.debit), 290);
    assert.equal(n(je.lines.find((l) => l.accountId === ap)?.credit), 290);
    const c = await prisma.supplierCredit.findUniqueOrThrow({ where: { id: creditId } });
    assert.equal(n(c.remaining_amount), 0);
    await assert.rejects(voidSupplierCredit(creditId), /Void the refund first/);
    await voidSupplierRefund(r.id);
  });

  await t.test('input VAT on the return comes off the VAT return', async () => {
    const v = await loadVatReturn(today, today);
    const doc = v.documents.find((d) => d.id === creditId);
    assert.ok(doc);
    assert.equal(doc!.vat, -90);
    assert.equal(doc!.adjustment, -600);
  });

  await t.test('a bill with credit on it cannot be voided until the credit is taken back', async () => {
    const b3 = await prisma.bill.create({ data: { ref_id: `B-3-${ts}`, payee_name: `Workshop ${ts}`, bill_date: new Date(), status: 'Approved', subtotal: 100, total_amount: 100, balance_due: 100 } });
    const a = await applySupplierCredit({ creditId, billId: b3.id, amount: 50, appliedDate: today });
    await assert.rejects(voidBill(b3.id, ''), /supplier credit/);
    await removeSupplierCreditApplication(a.id);
    const after = await prisma.bill.findUniqueOrThrow({ where: { id: b3.id } });
    assert.equal(after.status, 'Approved');
    assert.equal(n(after.balance_due), 100);
  });

  await t.test('voiding the credit gives the bills their balance back', async () => {
    await voidSupplierCredit(creditId);
    const b = await prisma.bill.findUniqueOrThrow({ where: { id: openBill } });
    assert.equal(n(b.credited_amount), 0);
    assert.equal(n(b.balance_due), 400);
    assert.equal(b.status, 'PartiallyPaid');
  });

  t.after(async () => {
    await prisma.$disconnect();
  });
});
