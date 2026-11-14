/**
 * Needs a database (DATABASE_URL). Third-party trips: the partner driver's
 * one-trip link and the office's hand entry (Lazin, 13 Nov #9380, #9504).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import {
  PartnerError, ensurePartnerLink, partnerTripView, partnerTripsToWatch, recordPartnerLocation, recordPartnerStep, resolvePartnerToken, revokePartnerLinks,
} from '../services/partnerLink';

const tag = `plk${Date.now()}`;
const H = 3_600_000;
let customerId = '';
const trips: string[] = [];

async function mkTrip(third = true) {
  const t = await prisma.trip.create({
    data: {
      customerId, status: 'Scheduled', planned_start: new Date(Date.now() - 6 * H), is_third_party: third,
      ...(third ? { subcontract: { create: { driverName: 'Rashid', vehiclePlate: 'ABC 123' } } } : {}),
      stops: {
        create: [
          { stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', location_name: 'Riyadh', location_lat: 24.7, location_lng: 46.7 },
          { stop_sequence: 2, leg_index: 0, stop_type: 'Dropoff', location_name: 'Jeddah', location_lat: 21.5, location_lng: 39.2 },
        ],
      },
    },
    include: { stops: { orderBy: { stop_sequence: 'asc' } } },
  });
  trips.push(t.id);
  return t;
}

const photo = { url: `/uploads/${tag}.jpg`, mime: 'image/jpeg' };

describe('partner link (database)', () => {
  before(async () => {
    customerId = (await prisma.customer.create({ data: { name: `${tag} Co`, contact_phone: '0500000000' } })).id;
  });
  after(async () => {
    await prisma.document.deleteMany({ where: { entity_id: { in: trips } } });
    await prisma.tripLocation.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.tripUpdateShare.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.tripSubcontract.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.tripStop.deleteMany({ where: { tripId: { in: trips } } });
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it('only a third-party trip gets a link; it is reused until renewed or turned off', async () => {
    const own = await mkTrip(false);
    await assert.rejects(ensurePartnerLink(prisma, own.id, { userId: null }), (e: unknown) => e instanceof PartnerError && e.code === 'NOT_THIRD_PARTY');

    const t = await mkTrip();
    const a = await ensurePartnerLink(prisma, t.id, { userId: null });
    assert.equal(a.created, true);
    const again = await ensurePartnerLink(prisma, t.id, { userId: null });
    assert.equal(again.token, a.token);
    assert.equal(again.created, false);

    const b = await ensurePartnerLink(prisma, t.id, { userId: null, renew: true });
    assert.notEqual(b.token, a.token);
    assert.equal((await resolvePartnerToken(prisma, a.token)).state, 'expired');
    const open = await resolvePartnerToken(prisma, b.token, { countOpen: true });
    assert.equal(open.state, 'ok');
    assert.equal((await prisma.tripUpdateShare.findUnique({ where: { token: b.token } }))?.open_count, 1);

    await revokePartnerLinks(prisma, t.id, null);
    assert.equal((await resolvePartnerToken(prisma, b.token)).state, 'expired');
    assert.equal((await resolvePartnerToken(prisma, 'x'.repeat(24))).state, 'not_found');
  });

  it('link steps move the trip on, never overwrite a time, and tag photos like the driver app', async () => {
    const t = await mkTrip();
    const [load, drop] = t.stops;

    const r1 = await recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'arrived', source: 'partner_link', file: photo });
    assert.equal(r1.status, 'Loading');
    const arrived1 = (await prisma.tripStop.findUnique({ where: { id: load.id } }))!.actual_arrival;
    assert.ok(arrived1);

    // A second tap only adds its photo.
    const r2 = await recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'arrived', source: 'partner_link', file: photo, at: new Date(Date.now() + 60_000) });
    assert.equal(r2.time_set, false);
    assert.equal((await prisma.tripStop.findUnique({ where: { id: load.id } }))!.actual_arrival?.getTime(), arrived1!.getTime());

    const r3 = await recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'left', source: 'partner_link', file: photo });
    assert.equal(r3.status, 'InTransit');
    const trip = await prisma.trip.findUnique({ where: { id: t.id } });
    assert.ok(trip?.actual_start);

    const doc = await prisma.document.findUnique({ where: { id: r3.document_id! } });
    assert.equal(doc?.doc_type, 'Waybill');
    assert.deepEqual((doc?.ai_extracted_json as any).operation, 'pickup');
    assert.equal((doc?.ai_extracted_json as any).stop_id, load.id);

    const r4 = await recordPartnerStep(prisma, t.id, { stopId: drop.id, step: 'left', source: 'partner_link', file: photo });
    assert.equal(r4.all_done, true);
    const pod = await prisma.document.findUnique({ where: { id: r4.document_id! } });
    assert.equal(pod?.doc_type, 'POD');
    assert.equal((pod?.ai_extracted_json as any).operation, 'delivery');
    // Left without Arrived: arrived at the same moment.
    const d = await prisma.tripStop.findUnique({ where: { id: drop.id } });
    assert.equal(d?.actual_arrival?.getTime(), d?.actual_departure?.getTime());

    const view = await partnerTripView(prisma, (await resolvePartnerToken(prisma, (await ensurePartnerLink(prisma, t.id, { userId: null })).token) as any).trip);
    assert.equal(view.stops[0].photos, 3);
    assert.equal(view.next_stop_id, null);
    assert.equal(view.driver_name, 'Rashid');
  });

  it('the office sets the time it chooses, and an impossible order is refused', async () => {
    const t = await mkTrip();
    const [load] = t.stops;
    const at = new Date(Date.now() - 3 * H);
    await recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'arrived', source: 'office', at });
    await recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'arrived', source: 'office', at: new Date(at.getTime() - H) });
    assert.equal((await prisma.tripStop.findUnique({ where: { id: load.id } }))!.actual_arrival?.getTime(), at.getTime() - H);

    await assert.rejects(
      recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'left', source: 'office', at: new Date(at.getTime() - 2 * H) }),
      (e: unknown) => e instanceof PartnerError && e.code === 'ORDER',
    );
    await assert.rejects(
      recordPartnerStep(prisma, t.id, { stopId: load.id, step: 'left', source: 'office', at: new Date(Date.now() + H) }),
      (e: unknown) => e instanceof PartnerError && e.code === 'FUTURE_TIME',
    );
  });

  it('a link closes 12 h after the trip is finished; positions are kept one a minute', async () => {
    const t = await mkTrip();
    const link = await ensurePartnerLink(prisma, t.id, { userId: null });
    assert.equal(await recordPartnerLocation(prisma, t.id, { lat: 24.1, lng: 46.2 }), true);
    assert.equal(await recordPartnerLocation(prisma, t.id, { lat: 24.2, lng: 46.3 }), false);

    await prisma.trip.update({ where: { id: t.id }, data: { status: 'Completed', actual_end: new Date(Date.now() - 2 * H) } });
    assert.equal((await resolvePartnerToken(prisma, link.token)).state, 'ok', 'a late delivery photo still goes in');
    await prisma.trip.update({ where: { id: t.id }, data: { actual_end: new Date(Date.now() - 13 * H) } });
    assert.equal((await resolvePartnerToken(prisma, link.token)).state, 'closed');
  });

  it('watch list: a running third-party trip shows when the partner was last heard from', async () => {
    const t = await mkTrip();
    const quiet = (await partnerTripsToWatch(prisma)).find((r) => r.id === t.id);
    assert.ok(quiet, 'a due Scheduled trip is watched');
    assert.equal(quiet!.last_heard_at, null);
    assert.equal(quiet!.link_sent, false);

    const at = new Date(Date.now() - 2 * H);
    await recordPartnerStep(prisma, t.id, { stopId: t.stops[0].id, step: 'left', source: 'office', at });
    await ensurePartnerLink(prisma, t.id, { userId: null });
    const heard = (await partnerTripsToWatch(prisma)).find((r) => r.id === t.id)!;
    assert.equal(heard.status, 'InTransit');
    assert.equal(heard.last_heard_at, at.toISOString());
    assert.equal(heard.link_sent, true);
    assert.equal(heard.driver_name, 'Rashid');
  });
});
