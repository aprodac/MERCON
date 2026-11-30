/** Advances: undo a use, and pay back / receive back unused money. Run: npm run test:advance-settle-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { applyAdvance, recordAdvance, voidAdvance } from '../utils/advanceEngine';
import { advanceStatusFor, returnAdvance, reverseAdvanceApplication } from '../utils/advanceSettle';

const n = (v: unknown) => Number(v);

test('advance status follows what is used', () => {
  assert.equal(advanceStatusFor(1000, 0), 'Open');
  assert.equal(advanceStatusFor(1000, 400), 'PartiallyApplied');
  assert.equal(advanceStatusFor(1000, 1000), 'FullyApplied');
});

test('advance reversal and money back', async (t) => {
  const ts = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  let bank = '';
  let custAdv = '';
  let provAdv = '';
  let customerId = '';
  let invoiceId = '';

  t.before(async () => {
    const acc = (c: string, name: string, type: 'Asset' | 'Liability' | 'Revenue') => prisma.account.create({ data: { account_code: `AS-${c}-${ts}`, name, account_type: type, is_postable: true } });
    const [b, ca, pa, ar, ap] = await Promise.all([acc('BANK', 'Bank', 'Asset'), acc('CADV', 'Customer advances', 'Liability'), acc('PADV', 'Provider advances', 'Asset'), acc('AR', 'AR', 'Asset'), acc('AP', 'AP', 'Liability')]);
    bank = b.id; custAdv = ca.id; provAdv = pa.id;
    await prisma.bankAccount.create({ data: { accountId: bank, bank_name: 'AS bank' } });
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultCustomerAdvanceAccountId: custAdv, defaultProviderAdvanceAccountId: provAdv, defaultReceivableAccountId: ar.id, defaultPayableAccountId: ap.id },
      update: { defaultCustomerAdvanceAccountId: custAdv, defaultProviderAdvanceAccountId: provAdv, defaultReceivableAccountId: ar.id, defaultPayableAccountId: ap.id },
    });
    const now = new Date();
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) await prisma.accountingPeriod.create({ data: { name: `AS ${ts}`, start_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)), status: 'Open' } });
    else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });
    customerId = (await prisma.customer.create({ data: { name: `Adv Customer ${ts}`, contact_phone: '+966500000077' } })).id;
    invoiceId = (await prisma.invoice.create({ data: { ref_id: `INV-AS-${ts}`, customerId, invoice_date: now, status: 'Issued', total_amount: 600, balance_due: 600 } })).id;
  });

  await t.test('a use on an invoice is undone: invoice owes again, advance is open again', async () => {
    const adv = await recordAdvance({ party_type: 'Customer', party_id: customerId, direction: 'Received', amount: 1000, advance_date: today, accountId: bank });
    const r = await applyAdvance(adv.id, invoiceId, 'Invoice', 600);
    await assert.rejects(voidAdvance(adv.id), /Reverse its uses first/);
    await assert.rejects(reverseAdvanceApplication(r.application.id, ''), /Say why/);
    await reverseAdvanceApplication(r.application.id, 'Wrong invoice');
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    assert.equal(n(inv.balance_due), 600);
    assert.equal(inv.status, 'Issued');
    const a = await prisma.advance.findUniqueOrThrow({ where: { id: adv.id } });
    assert.equal(a.status, 'Open');
    assert.equal(n(a.remaining_amount), 1000);

    // Refund part of the customer's money: Dr customer advances / Cr bank
    const back = await returnAdvance({ advanceId: adv.id, amount: 400, returnDate: today, accountId: bank, reference: 'TRX-9' });
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: back.journalEntryId }, include: { lines: true } });
    assert.equal(n(je.lines.find((l) => l.accountId === custAdv)?.debit), 400);
    assert.equal(n(je.lines.find((l) => l.accountId === bank)?.credit), 400);
    let after = await prisma.advance.findUniqueOrThrow({ where: { id: adv.id } });
    assert.equal(after.status, 'PartiallyApplied');
    assert.equal(n(after.remaining_amount), 600);
    await assert.rejects(returnAdvance({ advanceId: adv.id, amount: 700, returnDate: today, accountId: bank }), /left/);
    // The refund can be undone the same way
    await reverseAdvanceApplication(back.application.id, 'Transfer bounced');
    after = await prisma.advance.findUniqueOrThrow({ where: { id: adv.id } });
    assert.equal(n(after.remaining_amount), 1000);
    await voidAdvance(adv.id);
  });

  await t.test('a provider gives an advance back: Dr bank / Cr provider advances', async () => {
    const adv = await recordAdvance({ party_type: 'Provider', direction: 'Paid', amount: 500, advance_date: today, accountId: bank });
    const back = await returnAdvance({ advanceId: adv.id, amount: 500, returnDate: today, accountId: bank });
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: back.journalEntryId }, include: { lines: true } });
    assert.equal(n(je.lines.find((l) => l.accountId === bank)?.debit), 500);
    assert.equal(n(je.lines.find((l) => l.accountId === provAdv)?.credit), 500);
    const a = await prisma.advance.findUniqueOrThrow({ where: { id: adv.id } });
    assert.equal(a.status, 'FullyApplied');
  });

  t.after(async () => {
    await prisma.$disconnect();
  });
});
