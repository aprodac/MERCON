/**
 * Issuing an invoice, against a real database:
 * - checkInvoiceIssuable refuses what the books would refuse (no open period, wrong status), so the
 *   issue handler can run it before an invoice is sent to ZATCA;
 * - a voided invoice leaves the chart of accounts' live balance at zero (the original entry and
 *   its reversal both count).
 * Run locally: npm run test:invoice-issue-db (needs DATABASE_URL; leaves its rows behind with a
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
import { checkInvoiceIssuable, issueInvoice, voidInvoice } from '../utils/invoiceEngine';
import { getAccounts } from '../controllers/accountController';

/** The live balance the chart of accounts page shows for one account. */
async function liveBalance(accountId: string): Promise<number> {
  let body: any;
  const res: any = { json: (b: any) => { body = b; return res; }, status: () => res };
  await getAccounts({ query: {} } as any, res);
  const row = body.data.find((a: any) => a.id === accountId);
  return Number(row.current_balance);
}

test('issuing an invoice', async (t) => {
  const ts = Date.now();
  const now = new Date();
  let arId = '';
  let customerId = '';

  t.before(async () => {
    const acc = (code: string, name: string, type: 'Asset' | 'Revenue' | 'Liability') =>
      prisma.account.create({ data: { account_code: `T-${code}-${ts}`, name, account_type: type, is_postable: true } });
    const [ar, rev, vat] = await Promise.all([acc('AR', 'AR (test)', 'Asset'), acc('REV', 'Revenue (test)', 'Revenue'), acc('VAT', 'VAT out (test)', 'Liability')]);
    arId = ar.id;
    await prisma.settings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
      update: { defaultReceivableAccountId: ar.id, defaultRevenueAccountId: rev.id, defaultVatOutputAccountId: vat.id },
    });
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
    const period = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: now }, end_date: { gte: now } } });
    if (!period) await prisma.accountingPeriod.create({ data: { name: `Test ${ts}`, start_date: start, end_date: end, status: 'Open' } });
    else if (period.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: period.id }, data: { status: 'Open' } });
    customerId = (await prisma.customer.create({ data: { name: `Issue Customer ${ts}`, contact_phone: '+966500000011' } })).id;
  });

  const draft = (ref: string, date: Date) =>
    prisma.invoice.create({
      data: {
        ref_id: `${ref}-${ts}`,
        customerId,
        invoice_date: date,
        status: 'Draft',
        lines: { create: [{ description: 'Freight', quantity: 1, rate: 1000, amount: 1000, tax_rate: 15, tax_amount: 150 }] },
      },
    });

  await t.test('no open period on the invoice date: refused before anything is written', async () => {
    const far = new Date(Date.UTC(now.getUTCFullYear() + 50, 0, 15));
    const inv = await draft('INV-FAR', far);
    await assert.rejects(checkInvoiceIssuable(prisma, inv.id), (e: any) => e.code === 'NO_OPEN_PERIOD');
    await assert.rejects(issueInvoice(inv.id, ''), (e: any) => e.code === 'NO_OPEN_PERIOD');
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    assert.equal(after.status, 'Draft');
  });

  await t.test('issue, then void: the receivable is back to zero on the chart of accounts', async () => {
    const inv = await draft('INV-OK', now);
    const check = await checkInvoiceIssuable(prisma, inv.id);
    assert.equal(check.totals.total, 1150);
    await issueInvoice(inv.id, '');
    assert.equal(await liveBalance(arId), 1150);
    await assert.rejects(checkInvoiceIssuable(prisma, inv.id), (e: any) => e.code === 'INVALID_STATUS');
    await voidInvoice(inv.id, '');
    assert.equal(await liveBalance(arId), 0);
  });
});
