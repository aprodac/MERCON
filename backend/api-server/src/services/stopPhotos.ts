/**
 * Keeps the driver's screenshots and photos on the trip's stops when those stops are replaced.
 *
 * "Edit stops" deletes every stop not reached yet and makes it again with a new id. After an
 * office "Go back" even the first stop counts as not reached, so the screenshots already on it
 * kept pointing at a stop that no longer exists: the driver's app asked for that stop again and put
 * his next screenshot on it, and the office's check showed the screenshot on no stop however often
 * it was saved (TRP-0661, 23 Dec).
 */
import { DocStatus, type Prisma, type PrismaClient, TripStatus } from '@prisma/client';
import { TRIP_LOG_OPERATION, isStopScreenshot, sameStop, tripLogEntryId } from '@mercon/shared-types';

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * Every photo on a stop that was deleted goes to the live stop that took its place (same place, same
 * leg, same load / offload first). A driver's send never lands on a stop another send is on: it goes
 * back to the stop a "Go back" moved it from, else it comes off (when `unplace`) and is "to check"
 * again. A photo with no matching stop is left as it is. Safe to run again.
 */
export async function rehomeStopPhotos(tx: Db, tripId: string, { unplace = true }: { unplace?: boolean } = {}): Promise<number> {
  const stops = await tx.tripStop.findMany({
    where: { tripId }, orderBy: { stop_sequence: 'asc' },
    select: { id: true, stop_sequence: true, leg_index: true, stop_type: true, location_name: true, locationId: true, deletedAt: true },
  });
  const byId = new Map(stops.map((s) => [s.id, s]));
  const live = stops.filter((s) => !s.deletedAt);
  if (!live.length || live.length === stops.length) return 0;

  const docs = await tx.document.findMany({
    where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, file_url: true, mime_type: true, createdAt: true, ai_extracted_json: true },
  });
  const metaOf = (d: { ai_extracted_json: unknown }) => (d.ai_extracted_json ?? {}) as Record<string, unknown>;
  /** The send a document belongs to; a stop screenshot is a send of its own (shared-types asCheckDocs). */
  const sendOf = (d: (typeof docs)[number]) => tripLogEntryId(d) ?? (isStopScreenshot(d) ? d.id : null);
  const sendsOn = new Map<string, string>();
  for (const d of docs) {
    const send = sendOf(d);
    const stopId = metaOf(d).stop_id;
    if (send && typeof stopId === 'string' && byId.get(stopId)?.deletedAt === null) sendsOn.set(stopId, send);
  }
  /** The live stop that took a deleted one's place; `send`: only one no other send is on. */
  const homeOf = (stopId: unknown, send: string | null) => {
    const old = typeof stopId === 'string' ? byId.get(stopId) : undefined;
    if (!old) return null;
    const free = (id: string) => !send || !sendsOn.has(id) || sendsOn.get(id) === send;
    if (!old.deletedAt) return free(old.id) ? old : null;
    const far = (s: (typeof live)[number]) => (s.stop_type === old.stop_type ? 0 : 1000) + Math.abs(s.stop_sequence - old.stop_sequence);
    return live.filter((s) => free(s.id) && sameStop(s, old)).sort((a, b) => far(a) - far(b))[0] ?? null;
  };

  let changed = 0;
  for (const d of docs) {
    const meta = metaOf(d);
    if (typeof meta.stop_id !== 'string' || !byId.get(meta.stop_id)?.deletedAt) continue;
    const send = sendOf(d);
    const movedFrom = (meta.moved_by_step_back as { from_stop_id?: unknown } | undefined)?.from_stop_id;
    const same = homeOf(meta.stop_id, send);
    const home = same ?? (send ? homeOf(movedFrom, send) : null);
    if (home) {
      if (send) sendsOn.set(home.id, send);
      const placed = meta.log_placed as { stop_id?: unknown } | undefined;
      await tx.document.update({
        where: { id: d.id },
        data: {
          ai_extracted_json: {
            ...meta, stop_id: home.id, leg_index: home.leg_index,
            // Undo works on the new stop. It never had the old one's times or kind, so nothing to give back.
            ...(placed && placed.stop_id === meta.stop_id
              ? { log_placed: { action: 'attach', stop_id: home.id, prev_arrival: null, prev_departure: null, placed_at: new Date().toISOString() } } : {}),
          } as Prisma.InputJsonValue,
          // Back from where a "Go back" had put it: the office looks at its time once more.
          ...(same ? {} : { status: DocStatus.PendingReview, verified_by: null }),
        },
      });
      changed += 1;
    } else if (send && unplace) {
      const { stop_id: _s, log_placed: _p, placed_by: _b, added_by_driver: _a, ...rest } = meta;
      await tx.document.update({
        where: { id: d.id },
        data: {
          ai_extracted_json: { ...rest, operation: TRIP_LOG_OPERATION, log_entry: send } as Prisma.InputJsonValue,
          status: DocStatus.PendingReview, verified_by: null,
        },
      });
      changed += 1;
    }
  }
  return changed;
}

/** The repair looks this far back. */
const REPAIR_DAYS = 30;

/**
 * Runs every time the API starts (index.ts): trips on the road whose photos were already left on
 * a deleted stop before "Edit stops" took them along. Idempotent: a repaired trip no longer matches.
 */
export async function repairStopPhotos(db: PrismaClient, now = Date.now()): Promise<string[]> {
  const trips = await db.trip.findMany({
    where: {
      deletedAt: null,
      status: { in: [TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed] },
      createdAt: { gte: new Date(now - REPAIR_DAYS * 86_400_000) },
      stops: { some: { deletedAt: { not: null } } },
    },
    select: { id: true, ref_id: true },
  });
  const fixed: string[] = [];
  for (const t of trips) {
    if (await db.$transaction((tx) => rehomeStopPhotos(tx, t.id))) fixed.push(t.ref_id ?? t.id);
  }
  return fixed;
}
