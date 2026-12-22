/**
 * Keeps a trip's saved stop order right (rules: shared-types stopOrder). No import of ../db: the
 * seed runs the repair too, with its own client.
 */
import { DocStatus, type Prisma, type PrismaClient } from '@prisma/client';
import { dutyStopName, dutyStopOrder, futureDays, renumberDutyStops } from '@mercon/shared-types';

type Tx = Prisma.TransactionClient;

/**
 * Puts a duty's stops in the order they happened and recounts their "<place> load N" / "offload N"
 * names (shared-types stopOrder, dutyStopNames). Run after EVERY change to a trip's stops or their
 * times: the order used to be set only when a stop was made, so a corrected time left it wrong
 * (TRP-0586, 22 Dec). Planned stops keep their place.
 */
export async function settleStopOrder(tx: Tx, tripId: string) {
  const stops = await tx.tripStop.findMany({
    where: { tripId, deletedAt: null }, orderBy: { stop_sequence: 'asc' },
    select: { id: true, stop_sequence: true, location_name: true, actual_arrival: true, actual_departure: true },
  });
  const byId = new Map(stops.map((s) => [s.id, s]));
  const order = dutyStopOrder(stops).map((id) => byId.get(id)!);
  const names = renumberDutyStops(order);
  for (const [i, s] of order.entries()) {
    const stop_sequence = i + 1;
    const location_name = names.get(s.id);
    if (s.stop_sequence !== stop_sequence || location_name) {
      await tx.tripStop.update({ where: { id: s.id }, data: { stop_sequence, ...(location_name ? { location_name } : {}) } });
    }
  }
}

const DAY = 86_400_000;
/** The repair looks this far back; older trips are closed and billed. */
const REPAIR_DAYS = 60;

/**
 * Runs at every start (seed). Two leftovers of the same bug on trips already saved:
 *  - a stop whose checked time was still in the future when the row was last written: it can't have
 *    happened, only the day is wrong, so Arrived and Left go back whole days together;
 *  - a duty whose stops are not in the order they happened: re-ordered and recounted.
 * Idempotent: a repaired trip no longer matches.
 */
export async function repairStopOrder(db: PrismaClient, now = Date.now()): Promise<{ times: number; trips: string[] }> {
  const since = new Date(now - REPAIR_DAYS * DAY);
  const wrongDay = await db.tripStop.findMany({
    where: { deletedAt: null, createdAt: { gte: since }, actual_arrival: { gt: db.tripStop.fields.updatedAt } },
    select: { id: true, location_name: true, actual_arrival: true, actual_departure: true, updatedAt: true },
  });
  let times = 0;
  for (const s of wrongDay) {
    const days = futureDays(s.actual_arrival, s.updatedAt.getTime());
    if (!days) continue;
    // Only times the office checked: a duty's stop is made by a check; any other needs its checked send.
    const checked = !!dutyStopName(s.location_name) || !!(await db.document.count({
      where: { deletedAt: null, status: DocStatus.Verified, ai_extracted_json: { path: ['stop_id'], equals: s.id } },
    }));
    if (!checked) continue;
    const left = s.actual_departure ? new Date(s.actual_departure.getTime() - days * DAY) : null;
    await db.tripStop.update({
      where: { id: s.id },
      data: { actual_arrival: new Date(s.actual_arrival!.getTime() - days * DAY), ...(left && left >= new Date(s.actual_arrival!.getTime() - days * DAY) ? { actual_departure: left } : {}) },
    });
    times += 1;
  }

  const stops = await db.tripStop.findMany({
    where: {
      deletedAt: null,
      trip: { deletedAt: null, stops: { some: { deletedAt: null, createdAt: { gte: since }, location_name: { contains: 'load ', mode: 'insensitive' } } } },
    },
    orderBy: [{ tripId: 'asc' }, { stop_sequence: 'asc' }],
    select: { id: true, tripId: true, location_name: true, actual_arrival: true, actual_departure: true, trip: { select: { ref_id: true } } },
  });
  const byTrip = new Map<string, typeof stops>();
  for (const s of stops) byTrip.set(s.tripId, [...(byTrip.get(s.tripId) ?? []), s]);
  const trips: string[] = [];
  for (const [tripId, list] of byTrip) {
    if (dutyStopOrder(list).every((id, i) => id === list[i].id)) continue;
    await db.$transaction((tx) => settleStopOrder(tx, tripId));
    trips.push(list[0].trip.ref_id ?? tripId);
  }
  return { times, trips };
}
