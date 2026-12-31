/**
 * Deleting a bank account, against a real database (npm run test:bank-account-delete-db).
 * Leaves its rows behind with a timestamped name, like the other *-db tests.
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { createBankAccount, deleteBankAccount, getBankAccountById, listBankAccounts, updateBankAccount } from '../controllers/bankAccountController';

async function call(handler: any, req: any): Promise<{ status: number; body: any }> {
  let status = 200; let body: any;
  const res: any = { status: (s: number) => { status = s; return res; }, json: (b: any) => { body = b; return res; } };
  await handler({ params: {}, body: {}, query: {}, ...req }, res);
  return { status, body };
}

test('deleting a bank account', async (t) => {
  const ts = Date.now();
  const gl = await prisma.account.create({ data: { account_code: `T-BANK-${ts}`, name: 'Bank (test)', account_type: 'Asset', is_postable: true } });
  const other = await prisma.account.create({ data: { account_code: `T-EQ-${ts}`, name: 'Other (test)', account_type: 'Equity', is_postable: true } });
  const { body } = await call(createBankAccount, { body: { accountId: gl.id, bank_name: 'Demo Bank' } });
  const id = body.data.id as string;
  const now = new Date();
  const period = await prisma.accountingPeriod.create({ data: { name: `T-${ts}`, start_date: now, end_date: now, status: 'Open' } });
  const entry = await prisma.journalEntry.create({ data: { ref_id: `T-JE-${ts}`, entry_date: now, periodId: period.id, status: 'Posted', source_type: 'Manual', lines: { create: [{ accountId: gl.id, debit: 100, credit: 0 }, { accountId: other.id, debit: 0, credit: 100 }] } } as any });
  const listed = async () => (await call(listBankAccounts, {})).body.data.some((a: any) => a.id === id);

  await t.test('an active account is refused', async () => {
    assert.equal((await call(deleteBankAccount, { params: { id } })).status, 409);
    assert.equal(await listed(), true);
  });
  await t.test('a deactivated one goes, its entries stay', async () => {
    await call(updateBankAccount, { params: { id }, body: { isActive: false } });
    assert.equal((await call(deleteBankAccount, { params: { id } })).status, 200);
    assert.equal(await listed(), false);
    assert.equal((await call(getBankAccountById, { params: { id } })).status, 404);
    assert.equal(await prisma.journalLine.count({ where: { journalEntryId: entry.id } }), 2);
    assert.equal((await call(deleteBankAccount, { params: { id } })).status, 404);
  });
  await t.test('it can be added again on the same ledger account', async () => {
    const r = await call(createBankAccount, { body: { accountId: gl.id, bank_name: 'Real Bank' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.bank_name, 'Real Bank');
    assert.equal(r.body.data.isActive, true);
    assert.equal(r.body.data.book_balance, 100);
    assert.equal(await listed(), true);
  });
  t.after(() => prisma.$disconnect());
});
