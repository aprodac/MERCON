/**
 * Cash flow report signs (indirect method). Money spent on a truck is cash OUT (investing
 * negative); owner money or a loan coming in is cash IN (financing positive); and the report's
 * net change must equal what actually moved through the bank accounts.
 *
 * Integration test: needs a database (DATABASE_URL). Everything it creates is dated March 2031,
 * so no other entry falls in the report window, and it is all removed afterwards.
 */
import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/mercon_db?schema=public';
}

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { getCashFlow } from '../controllers/financeReportsController';

const FROM = '2031-03-01';
const TO = '2031-03-31';
const tag = `CFS${Date.now().toString().slice(-6)}`;

describe('Cash flow report: cash in is positive, cash out is negative', () => {
  const ids = { period: '', bankAcc: '', bank: '', truck: '', capital: '', loan: '', entries: [] as string[] };

  before(async () => {
    const period = await prisma.accountingPeriod.create({
      data: { name: `${tag} March 2031`, start_date: new Date(`${FROM}T00:00:00Z`), end_date: new Date(`${TO}T23:59:59Z`) },
    });
    ids.period = period.id;
    const acc = (code: string, name: string, type: 'Asset' | 'Liability' | 'Equity', cf: 'Investing' | 'Financing' | null) =>
      prisma.account.create({ data: { account_code: `${code}-${tag}`, name: `${name} ${tag}`, account_type: type, cash_flow_category: cf } });
    const bankAcc = await acc('1010', 'Bank', 'Asset', null);
    ids.bankAcc = bankAcc.id;
    ids.bank = (await prisma.bankAccount.create({ data: { accountId: bankAcc.id, bank_name: `Bank ${tag}`, opening_balance: 0 } })).id;
    ids.truck = (await acc('1500', 'Trucks', 'Asset', 'Investing')).id;
    ids.capital = (await acc('3000', 'Owner capital', 'Equity', 'Financing')).id;
    ids.loan = (await acc('2500', 'Bank loan', 'Liability', 'Financing')).id;

    const post = async (day: string, memo: string, lines: [string, number, number][]) => {
      const e = await prisma.journalEntry.create({
        data: {
          entry_date: new Date(`${day}T10:00:00Z`), memo: `${tag} ${memo}`, status: 'Posted', periodId: ids.period,
          lines: { create: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })) },
        },
      });
      ids.entries.push(e.id);
    };
    await post('2031-03-02', 'owner money in', [[ids.bankAcc, 100000, 0], [ids.capital, 0, 100000]]);
    await post('2031-03-03', 'loan in', [[ids.bankAcc, 50000, 0], [ids.loan, 0, 50000]]);
    await post('2031-03-10', 'bought a truck', [[ids.truck, 80000, 0], [ids.bankAcc, 0, 80000]]);
  });

  after(async () => {
    await prisma.journalLine.deleteMany({ where: { journalEntryId: { in: ids.entries } } });
    await prisma.journalEntry.deleteMany({ where: { id: { in: ids.entries } } });
    await prisma.bankAccount.deleteMany({ where: { id: ids.bank } });
    await prisma.account.deleteMany({ where: { id: { in: [ids.bankAcc, ids.truck, ids.capital, ids.loan] } } });
    await prisma.accountingPeriod.deleteMany({ where: { id: ids.period } });
    await prisma.$disconnect();
  });

  it('buying a truck is cash out, owner money and a loan are cash in, and the change matches the bank', async () => {
    let body: any = null;
    await getCashFlow({ query: { date_from: FROM, date_to: TO } } as any, { json: (d: any) => { body = d; }, status: () => ({ json: (d: any) => { body = d; } }) } as any);
    assert.ok(body?.success, `cash flow failed: ${JSON.stringify(body)}`);
    const d = body.data;
    const line = (items: any[], id: string) => items.find((x) => x.account_id === id)?.amount;

    assert.equal(line(d.investing.items, ids.truck), -80000, 'a truck bought for 80,000 is 80,000 cash out');
    assert.equal(d.investing.total, -80000);
    assert.equal(line(d.financing.items, ids.capital), 100000, 'owner capital of 100,000 is cash in');
    assert.equal(line(d.financing.items, ids.loan), 50000, 'a 50,000 loan is cash in');
    assert.equal(d.financing.total, 150000);
    // Bank moved +100,000 +50,000 −80,000 = +70,000 in March.
    assert.equal(d.net_change_in_cash, 70000, 'net change equals what moved through the bank');
  });
});
