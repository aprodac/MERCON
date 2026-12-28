/**
 * Times to check — the office confirms (or fixes) every stop time a driver sends, then shares it to
 * the customer's WhatsApp from the same sheet (Lazin #9344 / #9848, 17 Nov: "now the timestamp checks
 * come only for JD and iMile — let them come for Shipa and Horizon too, so no trip is missed").
 *
 *  - Customer-app trips (JD, iMile): the driver's screenshots, as before.
 *  - Our own customers' trips (Shipa, Horizon, …): the photos the driver sends on the trip log
 *    (operation 'log'), since every trip runs as a trip log (30 Oct).
 *
 * Photos were never asked to be checked before, so every one since 30 Oct is still "to check". Only
 * those on trips still running or finished in the last two days join the queue — the older ones
 * stay out of the way instead of filling the office's list with weeks of trips.
 */
import { DocStatus, Prisma, type PrismaClient } from '@prisma/client';
import { TRIP_LOG_OPERATION } from '@mercon/shared-types';

export const PHOTO_CHECK_WINDOW_MS = 2 * 86_400_000;

/** A document that is a driver send whose time the office checks (screenshot or trip-log photo). */
export const DRIVER_SEND_WHERE: Prisma.DocumentWhereInput = {
  OR: [
    { ai_extracted_json: { path: ['source'], equals: 'external_app_screenshot' } },
    { ai_extracted_json: { path: ['operation'], equals: TRIP_LOG_OPERATION } },
  ],
};

export const isScreenshot = (meta: unknown) => (meta as { source?: string } | null)?.source === 'external_app_screenshot';

/** Trips whose photos (not screenshots) are recent enough to check: running, or finished lately. */
export function recentTripWhere(now = Date.now()): Prisma.TripWhereInput {
  return {
    deletedAt: null,
    status: { not: 'Cancelled' },
    OR: [{ actual_end: null }, { actual_end: { gte: new Date(now - PHOTO_CHECK_WINDOW_MS) } }],
  };
}

export const PENDING_SEND_WHERE: Prisma.DocumentWhereInput = {
  entity_type: 'Trip',
  deletedAt: null,
  status: DocStatus.PendingReview,
  ...DRIVER_SEND_WHERE,
};

/** A driver's "Report delay" photo or video: it shows no stop time, so it is never a time to check. */
export const isDelayReport = (operation: unknown) => typeof operation === 'string' && /^delay$/i.test(operation);

/**
 * Runs every time the API starts (index.ts), idempotent. Two kinds of driver uploads on customer-app
 * trips sat in Check timestamp and no save could clear them, because they are on no stop
 * (27 Dec, TRP-0719: "even after several times checked, it's not going"):
 *  - a delay report's video: it stops counting as a screenshot, and stays on the trip as it is;
 *  - a screenshot sent without a stop outside the trip log: it becomes a send, so the check can put
 *    it on a stop like any other.
 */
export async function repairStuckChecks(db: PrismaClient): Promise<{ delays: number; sends: number }> {
  const docs = await db.document.findMany({
    where: { entity_type: 'Trip', deletedAt: null, status: DocStatus.PendingReview, ai_extracted_json: { path: ['source'], equals: 'external_app_screenshot' } },
    select: { id: true, ai_extracted_json: true },
  });
  const out = { delays: 0, sends: 0 };
  for (const d of docs) {
    const { source, ...rest } = (d.ai_extracted_json ?? {}) as Record<string, unknown>;
    if (rest.log_entry) continue;
    if (isDelayReport(rest.operation)) {
      await db.document.update({ where: { id: d.id }, data: { ai_extracted_json: rest as Prisma.InputJsonValue } });
      out.delays += 1;
    } else if (!rest.stop_id) {
      await db.document.update({ where: { id: d.id }, data: { ai_extracted_json: { ...rest, source, operation: TRIP_LOG_OPERATION, log_entry: d.id } as Prisma.InputJsonValue } });
      out.sends += 1;
    }
  }
  return out;
}
