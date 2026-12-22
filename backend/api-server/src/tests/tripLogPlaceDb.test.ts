/**
 * Needs a database (DATABASE_URL). Taking a screenshot off a stop, and placing a
 * second stop at a planned one (Lazin, 14 Nov #9579 / #9581), Load / Offload changed on a planned
 * stop without a duplicate (Lazin, 21 Nov #10059).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { PlaceLogError, placeLogEntry, unplaceLogEntry } from '../services/tripLogPlace';
import { repairStopOrder } from '../services/stopOrder';
import { logEntryToStopBody } from '../schemas';
import { asCheckDocs, tripLogEntries } from '@mercon/shared-types';

const tag = `tlp${Date.now()}`;
const H = 3_600_000;
const t0 = new Date('2026-11-14T06:00:00Z');
let customerId = '';
const trips: string[] = [];

async function mkTrip(names: [string, 'Pickup' | 'Dropoff'][]) {
  const t = await prisma.trip.create({
    data: {
      customerId, status: 'InTransit', planned_start: t0, driver_workflow_state: 'TRIP_LOG',
      stops: { create: names.map(([location_name, stop_type], i) => ({ stop_sequence: i + 1, leg_index: 0, stop_type, location_name })) },
    },
    include: { stops: { orderBy: { stop_sequence: 'asc' } } },
  });
  trips.push(t.id);
  return t;
}

/** One driver send (a trip-log entry with one screenshot). */
async function send(tripId: string, entry: string, at: Date) {
  await prisma.document.create({
    data: {
      entity_type: 'Trip', entity_id: tripId, file_url: `/uploads/${tag}-${entry}.jpg`, createdAt: at,
      ai_extracted_json: { operation: 'log', log_entry: entry, source: 'external_app_screenshot', gps: { captured_at: at.toISOString() } },
    },
  });
}

const stopsOf = async (tripId: string) =>
  (await prisma.tripStop.findMany({ where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' } })).map((s) => `${s.location_name}/${s.stop_type}`);

describe('trip log placement (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
  });
  after(async () => {
    await prisma.document.deleteMany({ where: { entity_id: { in: trips } } });
    await prisma.tripStop.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('removing a screenshot keeps the stop made for it (keepStop); Undo still takes it away', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Najran', 'Dropoff'], ['Qunfudhah', 'Dropoff']]);
    await send(t.id, 'e1', new Date(t0.getTime() + 5 * H));
    await placeLogEntry(t.id, 'e1', { action: 'new', name: 'Muhayil', stop_type: 'Dropoff', byDriver: true });
    assert.ok((await stopsOf(t.id)).includes('Muhayil/Dropoff'));

    const kept = await unplaceLogEntry(t.id, 'e1', { keepStop: true });
    assert.equal(kept.stop_removed, false);
    assert.ok((await stopsOf(t.id)).includes('Muhayil/Dropoff'), 'the stop stays when only the screenshot is removed');

    await send(t.id, 'e2', new Date(t0.getTime() + 6 * H));
    await placeLogEntry(t.id, 'e2', { action: 'new', name: 'Bisha', stop_type: 'Dropoff', byDriver: true });
    const undone = await unplaceLogEntry(t.id, 'e2');
    assert.equal(undone.stop_removed, true);
    assert.ok(!(await stopsOf(t.id)).includes('Bisha/Dropoff'), 'Undo of a made stop still removes it');
  });

  it('a Load at a planned Offload stop goes right after it, not last', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Najran', 'Dropoff'], ['Muhayil', 'Dropoff'], ['Qunfudhah', 'Dropoff'], ['Khamis', 'Dropoff']]);
    const muhayil = t.stops[2];
    await send(t.id, 'e1', new Date(t0.getTime() + 9 * H));
    await placeLogEntry(t.id, 'e1', { action: 'new', name: 'Muhayil', stop_type: 'Pickup', after_stop_id: muhayil.id, arrive_at: new Date(t0.getTime() + 9 * H).toISOString() });
    assert.deepEqual(await stopsOf(t.id), ['Khamis/Pickup', 'Najran/Dropoff', 'Muhayil/Dropoff', 'Muhayil/Pickup', 'Qunfudhah/Dropoff', 'Khamis/Dropoff']);
  });

  it('duty load / offload numbers follow the order after a stop comes off', async () => {
    const t = await mkTrip([]);
    const at = (h: number) => new Date(t0.getTime() + h * H).toISOString();
    const steps: [string, 'Pickup' | 'Dropoff', string, number][] = [
      ['e1', 'Pickup', 'Riyadh load 1', 1], ['e2', 'Dropoff', 'Riyadh offload 1', 2], ['e3', 'Pickup', 'Riyadh load 2', 3], ['e4', 'Dropoff', 'Riyadh offload 2', 4],
    ];
    for (const [e, kind, name, h] of steps) {
      await send(t.id, e, new Date(at(h)));
      await placeLogEntry(t.id, e, { action: 'new', name, stop_type: kind, arrive_at: at(h) });
    }
    // The first load comes off (Undo): the rest are recounted.
    await unplaceLogEntry(t.id, 'e1');
    assert.deepEqual(await stopsOf(t.id), ['Riyadh offload 1/Dropoff', 'Riyadh load 1/Pickup', 'Riyadh offload 2/Dropoff']);
  });
  it('a corrected time re-orders and recounts the duty (TRP-0586)', async () => {
    const t = await mkTrip([]);
    const at = (h: number) => new Date(t0.getTime() + h * H).toISOString();
    for (const [e, kind, name, h] of [['c1', 'Pickup', 'Riyadh load 1', 1], ['c2', 'Dropoff', 'الرياض offload 1', 2], ['c3', 'Pickup', 'Riyadh load 2', 9]] as const) {
      await send(t.id, e, new Date(at(h)));
      await placeLogEntry(t.id, e, { action: 'new', name, stop_type: kind, arrive_at: at(h) });
    }
    const wrong = (await prisma.tripStop.findFirst({ where: { tripId: t.id, stop_sequence: 3, deletedAt: null } }))!;
    await placeLogEntry(t.id, 'c3', { action: 'attach', stop_id: wrong.id, arrive_at: at(1.5) });
    assert.deepEqual(await stopsOf(t.id), ['Riyadh load 1/Pickup', 'Riyadh load 2/Pickup', 'الرياض offload 1/Dropoff']);
  });

  it('a load saved on the wrong day (in the future) goes back to the day before, Left with it', async () => {
    const t = await mkTrip([]);
    const ago = (h: number) => new Date(Date.now() - h * H);
    await send(t.id, 'd2', ago(2));
    await placeLogEntry(t.id, 'd2', { action: 'new', name: 'الرياض offload 1', stop_type: 'Dropoff', arrive_at: ago(5).toISOString() });
    await send(t.id, 'd1', ago(9.5));
    // Really 12 h ago → 9.5 h ago; the app sent both a day later.
    await placeLogEntry(t.id, 'd1', { action: 'new', name: 'Riyadh load 1', stop_type: 'Pickup', arrive_at: ago(12 - 24).toISOString(), depart_at: ago(9.5 - 24).toISOString() });
    assert.deepEqual(await stopsOf(t.id), ['Riyadh load 1/Pickup', 'الرياض offload 1/Dropoff']);
    const load = (await prisma.tripStop.findFirst({ where: { tripId: t.id, stop_sequence: 1, deletedAt: null } }))!;
    assert.ok(load.actual_arrival! < ago(11.9) && load.actual_departure! < ago(9.4) && load.actual_departure! > load.actual_arrival!);
  });

  it('the start-up repair fixes a trip already saved wrong, once; a planned route is left alone', async () => {
    const h = (n: number) => new Date(Date.now() + n * H);
    const t = await mkTrip([['الرياض offload 1', 'Dropoff'], ['Riyadh load 1', 'Pickup']]);
    await prisma.tripStop.update({ where: { id: t.stops[0].id }, data: { actual_arrival: h(-5) } });
    await prisma.tripStop.update({ where: { id: t.stops[1].id }, data: { actual_arrival: h(12), actual_departure: h(14.5) } });
    const plan = await mkTrip([['Khamis', 'Pickup'], ['Najran', 'Dropoff'], ['Muhayil', 'Dropoff']]);
    await prisma.tripStop.update({ where: { id: plan.stops[1].id }, data: { actual_arrival: h(-1) } });
    await prisma.tripStop.update({ where: { id: plan.stops[2].id }, data: { actual_arrival: h(-3) } });
    const ref = (await prisma.trip.findUnique({ where: { id: t.id } }))!.ref_id ?? t.id;
    const r = await repairStopOrder(prisma);
    assert.ok(r.trips.includes(ref));
    assert.deepEqual(await stopsOf(t.id), ['Riyadh load 1/Pickup', 'الرياض offload 1/Dropoff']);
    const load = (await prisma.tripStop.findUnique({ where: { id: t.stops[1].id } }))!;
    assert.ok(load.actual_arrival! < h(-11.9) && load.actual_departure! < h(-9.4));
    assert.deepEqual(await stopsOf(plan.id), ['Khamis/Pickup', 'Najran/Dropoff', 'Muhayil/Dropoff']);
    assert.deepEqual(await repairStopOrder(prisma), { times: 0, trips: [] });
  });

  it('the API body keeps after_stop_id (it was stripped, so new stops landed last — #9778)', () => {
    const id = '7b0f6a3e-4c5d-4e6f-8a9b-0c1d2e3f4a5b';
    const body = logEntryToStopBody.parse({ action: 'new', name: 'Muhayil', stop_type: 'Pickup', after_stop_id: id });
    assert.equal(body.after_stop_id, id);
  });

  it('Load at an unused planned Offload stop changes that stop — no second stop; Undo puts it back', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Muhayil', 'Dropoff'], ['Muhayil', 'Pickup'], ['Khamis', 'Dropoff']]);
    const muhayil = t.stops[1];
    await send(t.id, 'e1', new Date(t0.getTime() + 3 * H));
    await placeLogEntry(t.id, 'e1', { action: 'attach', stop_id: muhayil.id, stop_type: 'Pickup', arrive_at: new Date(t0.getTime() + 3 * H).toISOString() });
    assert.deepEqual(await stopsOf(t.id), ['Khamis/Pickup', 'Muhayil/Pickup', 'Muhayil/Pickup', 'Khamis/Dropoff'], 'same 4 stops, the planned one is now a Load');
    await unplaceLogEntry(t.id, 'e1');
    assert.deepEqual(await stopsOf(t.id), ['Khamis/Pickup', 'Muhayil/Dropoff', 'Muhayil/Pickup', 'Khamis/Dropoff'], 'Undo gives the stop its planned kind back');
  });

  it('changing the kind of a stop another screenshot is on is refused (that one has to be a new stop)', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Najran', 'Dropoff']]);
    const najran = t.stops[1];
    await send(t.id, 'e1', new Date(t0.getTime() + 2 * H));
    await placeLogEntry(t.id, 'e1', { action: 'attach', stop_id: najran.id, arrive_at: new Date(t0.getTime() + 2 * H).toISOString() });
    await send(t.id, 'e2', new Date(t0.getTime() + 3 * H));
    await assert.rejects(
      placeLogEntry(t.id, 'e2', { action: 'attach', stop_id: najran.id, stop_type: 'Pickup', arrive_at: new Date(t0.getTime() + 3 * H).toISOString() }),
      (e: unknown) => e instanceof PlaceLogError && e.code === 'STOP_IN_USE',
    );
    assert.deepEqual(await stopsOf(t.id), ['Khamis/Pickup', 'Najran/Dropoff']);
  });
  it('one duty screenshot with the load and the offload makes both stops; Undo takes both back (TRP-0593)', async () => {
    const t = await mkTrip([['Riyadh load 1', 'Pickup']]);
    await send(t.id, 'e1', new Date(t0.getTime() + 1 * H));
    await send(t.id, 'e2', new Date(t0.getTime() + 5 * H));
    const at = (h: number) => new Date(t0.getTime() + h * H).toISOString();
    await placeLogEntry(t.id, 'e1', { action: 'attach', stop_id: t.stops[0].id, stop_type: 'Pickup', arrive_at: at(1), depart_at: at(1.2) });
    await placeLogEntry(t.id, 'e2', { action: 'new', name: 'Riyadh load 2', stop_type: 'Pickup', arrive_at: at(5), depart_at: at(5.1), offload_at: at(6) });
    assert.deepEqual(await stopsOf(t.id), ['Riyadh load 1/Pickup', 'Riyadh load 2/Pickup', 'Riyadh offload 1/Dropoff']);
    const off = await prisma.tripStop.findFirst({ where: { tripId: t.id, deletedAt: null, stop_type: 'Dropoff' } });
    assert.equal(off?.actual_arrival?.toISOString(), at(6));
    await unplaceLogEntry(t.id, 'e2');
    assert.deepEqual(await stopsOf(t.id), ['Riyadh load 1/Pickup']);
    await assert.rejects(
      placeLogEntry(t.id, 'e2', { action: 'new', name: 'Riyadh load 2', stop_type: 'Pickup', arrive_at: at(5), depart_at: at(5.5), offload_at: at(5.2) }),
      (e: unknown) => e instanceof PlaceLogError && e.code === 'OFFLOAD_BEFORE_LOAD',
    );
    assert.ok(logEntryToStopBody.safeParse({ action: 'new', stop_type: 'Pickup', offload_at: at(6) }).success);
  });
  it('a screenshot the driver put straight on a stop is checked as a send of its own (TRP-0548)', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Muhayil', 'Dropoff'], ['Qunfudhah', 'Dropoff']]);
    const d = await prisma.document.create({
      data: { entity_type: 'Trip', entity_id: t.id, file_url: `/uploads/${tag}-stop.jpg`, mime_type: 'image/jpeg',
        ai_extracted_json: { source: 'external_app_screenshot', stop_id: t.stops[1].id, gps: { captured_at: t0.toISOString() } } },
    });
    const view = asCheckDocs([{ id: d.id, file_url: d.file_url, mime_type: 'image/jpeg', ai_extracted_json: d.ai_extracted_json }]);
    assert.equal(tripLogEntries(view)[0]?.id, d.id);
    // Moved to the next stop from the check: the server adopts it as a send, then places it.
    await placeLogEntry(t.id, d.id, { action: 'attach', stop_id: t.stops[2].id, arrive_at: new Date(t0.getTime() + 3 * H).toISOString() });
    const meta = (await prisma.document.findUnique({ where: { id: d.id } }))!.ai_extracted_json as Record<string, unknown>;
    assert.equal(meta.log_entry, d.id);
    assert.equal(meta.stop_id, t.stops[2].id);
    await unplaceLogEntry(t.id, d.id);
    const after = (await prisma.document.findUnique({ where: { id: d.id } }))!.ai_extracted_json as Record<string, unknown>;
    assert.equal(after.stop_id, undefined);
    assert.equal(after.log_entry, d.id);
  });

  it('a Left before Arrived is refused; an offload checked without a Left takes its old one along', async () => {
    const t = await mkTrip([['Khamis', 'Pickup'], ['Najran', 'Dropoff']]);
    const arrived = new Date(t0.getTime() + 5 * H);
    const early = new Date(arrived.getTime() - 60_000);
    await send(t.id, 'lb1', arrived);
    const stop = t.stops[1].id;
    await assert.rejects(placeLogEntry(t.id, 'lb1', { action: 'attach', stop_id: stop, arrive_at: arrived.toISOString(), depart_at: early.toISOString() }), PlaceLogError);
    await prisma.tripStop.update({ where: { id: stop }, data: { actual_departure: early } });
    await placeLogEntry(t.id, 'lb1', { action: 'attach', stop_id: stop, arrive_at: arrived.toISOString() });
    const saved = await prisma.tripStop.findUniqueOrThrow({ where: { id: stop } });
    assert.equal(+saved.actual_arrival!, +arrived);
    assert.equal(+saved.actual_departure!, +arrived);
  });
});
