/**
 * The next invoice number setting, against a real database (use an empty one: it reads every
 * invoice number). Run: npm run test:invoice-numbering-db (needs DATABASE_URL).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { createDraftInvoice, getInvoiceNumbering, updateInvoiceNumbering } from '../controllers/invoiceController';

async function call(handler: any, body: any = {}): Promise<{ status: number; body: any }> {
  let status = 200;
  let out: any;
  const res: any = { json: (b: any) => { out = b; return res; }, status: (s: number) => { status = s; return res; } };
  await handler({ body, query: {}, params: {}, headers: {} } as any, res);
  return { status, body: out };
}

test('next invoice number', async (t) => {
  const made: string[] = [];
  let customerId = '';
  const add = async (ref_id: string, status: 'Draft' | 'Issued') => {
    made.push((await prisma.invoice.create({ data: { ref_id, status, customerId, invoice_date: new Date() } })).id);
  };
  const create = async () => {
    const r = await call(createDraftInvoice, { customerId, invoice_date: '2027-01-01', lines: [{ description: 'Transport', quantity: 1, rate: 100, tax_rate: 15 }] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    made.push(r.body.data.id);
    return r.body.data.ref_id;
  };
  t.before(async () => {
    assert.equal(await prisma.invoice.count(), 0, 'use an empty database');
    await prisma.settings.upsert({ where: { id: 'singleton' }, update: { invoiceNumberStart: null }, create: { id: 'singleton' } });
    customerId = (await prisma.customer.create({ data: { name: 'Numbering Co', contact_phone: '+966500000013' } })).id;
    await add('INV-0001', 'Draft');
    await add('INV-0002', 'Draft');
  });
  t.after(async () => {
    await prisma.invoice.deleteMany({ where: { id: { in: made } } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.settings.update({ where: { id: 'singleton' }, data: { invoiceNumberStart: null } });
    await prisma.$disconnect();
  });

  await t.test('not set: goes on from the numbers there are', async () => {
    assert.equal((await call(getInvoiceNumbering)).body.data.next_ref, 'INV-0003');
  });
  await t.test('209 after the old software: the next invoices are 209 and 210, the drafts are named', async () => {
    const r = await call(updateInvoiceNumbering, { next_number: 209 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.data, { next_ref: 'INV-0209', next_number: 209, prefix: 'INV-', lower_drafts: ['INV-0001', 'INV-0002'] });
    assert.equal(await create(), 'INV-0209');
    assert.equal(await create(), 'INV-0210');
  });
  await t.test('a wrong number can still be corrected while nothing is issued', async () => {
    assert.equal((await call(updateInvoiceNumbering, { next_number: 2090 })).body.data.next_ref, 'INV-2090');
    assert.equal((await call(updateInvoiceNumbering, { next_number: 211 })).body.data.next_ref, 'INV-0211');
  });
  await t.test('refused: a number in use, one below an issued invoice, and nonsense', async () => {
    const used = await call(updateInvoiceNumbering, { next_number: 210 });
    assert.equal(used.status, 409);
    assert.match(used.body.error.message, /INV-0210 already exists/);
    await add('INV-0215', 'Issued');
    const back = await call(updateInvoiceNumbering, { next_number: 212 });
    assert.equal(back.status, 409);
    assert.match(back.body.error.message, /INV-0215 is already issued/);
    for (const bad of [0, -5, 1.5, 12345678, '209']) assert.equal((await call(updateInvoiceNumbering, { next_number: bad })).status, 400);
    assert.equal((await call(getInvoiceNumbering)).body.data.next_ref, 'INV-0211');
  });
});
