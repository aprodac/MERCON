/** Settings → Advance accounts. Run: npm run test:advance-accounts-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { saveAdvanceAccounts } from '../services/advanceAccounts';

test('advance accounts', async (t) => {
  const ts = Date.now();
  const acc = (c: string, account_type: 'Asset' | 'Liability', extra = {}) =>
    prisma.account.create({ data: { account_code: `AA-${c}-${ts}`, name: c, account_type, is_postable: true, ...extra } });
  const [liab, liab2, asset, group, bank] = await Promise.all([acc('L1', 'Liability'), acc('L2', 'Liability'), acc('A1', 'Asset'), acc('G', 'Liability', { is_postable: false }), acc('B', 'Asset')]);
  await prisma.bankAccount.create({ data: { accountId: bank.id, bank_name: 'AA bank' } });
  const before = await prisma.settings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} });
  await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultCustomerAdvanceAccountId: null, defaultProviderAdvanceAccountId: null } });
  let advanceId = '';
  t.after(async () => {
    if (advanceId) await prisma.advance.deleteMany({ where: { id: advanceId } });
    await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultCustomerAdvanceAccountId: before.defaultCustomerAdvanceAccountId, defaultProviderAdvanceAccountId: before.defaultProviderAdvanceAccountId } });
    await prisma.bankAccount.deleteMany({ where: { accountId: bank.id } });
    await prisma.account.deleteMany({ where: { id: { in: [liab, liab2, asset, group, bank].map((a) => a.id) } } });
    await prisma.$disconnect();
  });

  await t.test('takes only the right kind of account', async () => {
    await assert.rejects(saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: asset.id }), /Liability account/);
    await assert.rejects(saveAdvanceAccounts({ defaultProviderAdvanceAccountId: liab.id }), /Asset account/);
    await assert.rejects(saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: group.id }), /postable/);
    await assert.rejects(saveAdvanceAccounts({ defaultProviderAdvanceAccountId: bank.id }), /bank or cash/);
  });

  await t.test('saves, and keeps a field left out', async () => {
    await saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: liab.id });
    const s = await saveAdvanceAccounts({ defaultProviderAdvanceAccountId: asset.id });
    assert.equal(s.defaultCustomerAdvanceAccountId, liab.id);
    assert.equal(s.defaultProviderAdvanceAccountId, asset.id);
  });

  await t.test('cannot be changed or cleared while an advance has money left', async () => {
    advanceId = (await prisma.advance.create({ data: { party_type: 'Customer', direction: 'Received', amount: 100, remaining_amount: 40, applied_amount: 60, status: 'PartiallyApplied', advance_date: new Date(), accountId: bank.id } })).id;
    await assert.rejects(saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: liab2.id }), /money left/);
    await assert.rejects(saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: null }), /money left/);
    await saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: liab.id }); // unchanged is fine
    await prisma.advance.update({ where: { id: advanceId }, data: { remaining_amount: 0, applied_amount: 100, status: 'FullyApplied' } });
    assert.equal((await saveAdvanceAccounts({ defaultCustomerAdvanceAccountId: liab2.id })).defaultCustomerAdvanceAccountId, liab2.id);
  });
});
