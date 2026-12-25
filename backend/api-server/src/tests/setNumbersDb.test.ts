/**
 * Needs a database (DATABASE_URL). TestFlight 25 Dec: a set of 6 trucks showed one as number 7,
 * because a cancelled trip kept its number; and the trip page says who made the trip.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { setNumbersOf } from '../services/setNumbers';
import { getTripById } from '../controllers/tripController';

const tag = `sn${Date.now()}`;
let customerId = '';
let officeId = '';
const trips: string[] = [];
const mk = async (minute: number, over: Record<string, unknown> = {}) => {
  const t = await prisma.trip.create({
    data: {
      customerId, operation_type: 'Monthly', status: 'Scheduled', ref_id: `${tag}-${minute}`,
      planned_start: new Date('2026-12-24T12:00:00Z'), createdAt: new Date(Date.UTC(2026, 11, 23, 8, minute)), ...over,
    } as never,
  });
  trips.push(t.id);
  return t.id;
};
const read = async (id: string) => {
  let body: any;
  const res: any = { status: () => res, json: (b: unknown) => { body = b; return res; } };
  await getTripById({ params: { id }, query: {}, user: { id: officeId, role: 'Operator' } } as never, res);
  return body;
};

describe('set numbers and who made the trip (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    officeId = (await prisma.user.create({ data: { username: `${tag}-o`, name: 'Thej', role: 'Operator' } })).id;
  });
  after(async () => {
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.user.deleteMany({ where: { id: officeId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('a cancelled or deleted trip leaves no gap', async () => {
    const [a, cancelled, b, deleted, c] = [await mk(1), await mk(2, { status: 'Cancelled' }), await mk(3), await mk(4, { deletedAt: new Date() }), await mk(5)];
    const n = await setNumbersOf([a, cancelled, b, deleted, c]);
    assert.deepEqual([a, cancelled, b, deleted, c].map((id) => n.get(id) ?? null), [1, null, 2, null, 3]);
  });

  it('the trip says who made it, and stays quiet when nobody is known', async () => {
    const mine = await read(await mk(6, { created_by: officeId }));
    assert.equal(mine.data?.created_by_name, 'Thej', JSON.stringify(mine).slice(0, 300));
    assert.equal((await read(await mk(7))).data.created_by_name, null);
  });
});
