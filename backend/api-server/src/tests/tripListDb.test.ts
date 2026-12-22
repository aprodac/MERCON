/**
 * Needs a database (DATABASE_URL). Trips page video, 22 Dec: Today, Yesterday, This week and
 * 3 days all showed the same 10 trips and the same numbers.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TripStatus } from '@prisma/client';
import { prisma } from '../db';
import { getTrips } from '../controllers/tripController';

const DAY = 86_400_000;
const tag = `TL${Date.now().toString().slice(-6)}`;
let customerId = '';

const list = async (query: object) => {
  let out: any;
  const res: any = { json: (p: any) => { out = p; return res; }, status: () => res };
  await getTrips({ query: { customer_id: customerId, day_summary: 'true', sort: 'day', per_page: '10', ...query } } as any, res);
  assert.equal(out.success, true);
  return { refs: out.data.map((t: any) => t.ref_id.split('-')[1]).sort(), meta: out.meta };
};

describe('Trips list by date (db)', () => {
  const at = (n: number, time: string) => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(Date.now() + n * DAY));
    return new Date(`${day}T${time}:00+03:00`);
  };
  const mk = (name: string, start: Date, status: TripStatus, hours = 10_000) => prisma.trip.create({
    data: { ref_id: `${tag}-${name}`, customerId, status, planned_start: start, planned_end: new Date(start.getTime() + hours * 3_600_000) },
  });

  before(async () => {
    await prisma.settings.upsert({ where: { id: 'singleton' }, update: { timezone: 'Asia/Riyadh' }, create: { id: 'singleton', timezone: 'Asia/Riyadh' } as any });
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
    await mk('old', at(-9, '12:00'), 'InTransit', 5);
    await mk('oldDone', at(-9, '12:00'), 'Completed');
    await mk('ydDone', at(-1, '12:00'), 'Completed');
    await mk('ydRoad', at(-1, '09:00'), 'InTransit');
    await mk('ydEarly', at(-1, '00:30'), 'InTransit', 5); // before 03:00: the day before by the server's clock
    await mk('tdEarly', at(0, '00:30'), 'InTransit');
    for (let i = 0; i < 12; i++) await mk(`td${i}`, at(0, '14:00'), 'Scheduled');
  });
  after(async () => {
    await prisma.trip.deleteMany({ where: { customerId } });
    await prisma.customer.delete({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('yesterday is yesterday only, with its own numbers', async () => {
    const { refs, meta } = await list({ date_filter: 'Yesterday' });
    assert.deepEqual(refs, ['ydDone', 'ydEarly', 'ydRoad']);
    assert.deepEqual(meta.by_status, { InTransit: 2, Completed: 1 });
    assert.equal(meta.earlier_open, 1);
  });
  it('the numbers count every trip, not the 10 on the page', async () => {
    const { refs, meta } = await list({ date_filter: 'Today' });
    assert.equal(refs.length, 10);
    assert.deepEqual(meta.by_status, { InTransit: 1, Scheduled: 12 });
    assert.equal(meta.earlier_open, 3);
  });
  it('picking a status filters the list and leaves the numbers', async () => {
    const { refs, meta } = await list({ date_filter: 'Yesterday', status: 'InTransit' });
    assert.deepEqual(refs, ['ydEarly', 'ydRoad']);
    assert.equal(meta.total, meta.by_status.InTransit);
    assert.equal(meta.by_status.Completed, 1);
  });
  it('earlier unfinished trips are listed on their own', async () => {
    const { refs, meta } = await list({ date_filter: 'Yesterday', earlier_open: 'true' });
    assert.deepEqual(refs, ['old']);
    assert.equal(meta.total, meta.earlier_open);
    assert.deepEqual(meta.by_status, { InTransit: 2, Completed: 1 });
    assert.deepEqual(meta.days.map((d: any) => [d.total, d.on_road, d.delivered]), [[2, 1, 1]]); // that whole day
  });
  it('all dates lists everything; include_open still works for the operator app', async () => {
    const all = await list({});
    assert.equal(all.meta.total, 18);
    assert.equal(all.meta.earlier_open, 0);
    const open = await list({ start_date: at(-1, '00:00').toISOString(), end_date: at(-1, '23:59').toISOString(), include_open: 'true', per_page: '50' });
    assert.equal(open.meta.total, 17);
  });
});
