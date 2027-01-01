/** Driver pay with an advance taken back: bank, advance and expense in the ledger. Run: npm run test:driver-settlement-db */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db';

import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { recordAdvance } from '../utils/advanceEngine';
import { settleDriver, voidSettlement } from '../utils/driverSettlementEngine';

test('an advance taken back clears the advance, not the bank', async (t) => {
  t.after(() => prisma.$disconnect());
  const ts = Date.now();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const acc = (c: string, account_type: 'Asset' | 'Expense') => prisma.account.create({ data: { account_code: `DS-${c}-${ts}`, name: c, account_type, is_postable: true } });
  const [bank, held, pay] = await Promise.all([acc('BANK', 'Asset'), acc('EADV', 'Asset'), acc('PAY', 'Expense')]);
  await prisma.bankAccount.create({ data: { accountId: bank.id, bank_name: 'DS bank' } });
  await prisma.settings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', defaultEmployeeAdvanceAccountId: held.id }, update: { defaultEmployeeAdvanceAccountId: held.id } });
  const open = await prisma.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: now }, end_date: { gte: now } } });
  if (!open) await prisma.accountingPeriod.create({ data: { name: `DS ${ts}`, status: 'Open', start_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end_date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)) } });
  const customer = await prisma.customer.create({ data: { name: `DS ${ts}`, contact_phone: '+966500000078' } });
  const driver = await prisma.driver.create({ data: { first_name: 'Pay', last_name: 'Test', phone_primary: `+9665${String(ts).slice(-8)}`, license_number: `DS${ts}`, license_expiry: new Date('2030-01-01') } });
  const trip = await prisma.trip.create({ data: { ref_id: `TRP-DS-${ts}`, customerId: customer.id, driverId: driver.id, status: 'Completed', driver_payout: 1500, planned_start: now, actual_end: now } });
  const balance = async (accountId: string) => {
    const s = await prisma.journalLine.aggregate({ where: { accountId }, _sum: { debit: true, credit: true } });
    return Number(s._sum.debit ?? 0) - Number(s._sum.credit ?? 0);
  };

  const adv = await recordAdvance({ party_type: 'Employee', party_id: driver.id, direction: 'Paid', amount: 500, advance_date: today, accountId: bank.id });
  // The setting may change later: the advance stays on the account it was booked to
  const other = await acc('OTHER', 'Asset');
  await prisma.settings.update({ where: { id: 'singleton' }, data: { defaultEmployeeAdvanceAccountId: other.id } });
  const s = await settleDriver({ driverId: driver.id, lines: [{ tripId: trip.id, role: 'driver' }], advances: [{ advanceId: adv.id, amount: 500 }], paidDate: today, paymentAccountId: bank.id, driverPayAccountId: pay.id });
  assert.equal(Number(s.net_amount), 1000);
  // 500 left the bank as the advance and 1,000 as pay; the driver owes nothing
  assert.deepEqual([await balance(bank.id), await balance(held.id), await balance(other.id)], [-1500, 0, 0]);

  await voidSettlement(s.id);
  assert.deepEqual([await balance(bank.id), await balance(held.id)], [-500, 500]);
});
