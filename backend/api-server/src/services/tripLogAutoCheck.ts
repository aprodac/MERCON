/**
 * "Fill from screenshots" (operator app): one tap sets every customer-app
 * screenshot's stop and times from what the screenshots say, instead of the
 * office rolling a time wheel per screenshot (owner, 4 Nov).
 *
 * 1. Screenshots not read yet are read now with Gemini (most already are: the
 *    upload queues a read, tripLogRead). Capped per tap to keep the cost known.
 * 2. planAutoCheck (shared-types) decides, send by send, which stop and times.
 * 3. Only the sure ones are saved as checked; the rest stay "to check" for the
 *    office, which sees them in the same one-by-one check as always.
 */
import { DocStatus } from '@prisma/client';
import { checkedStopTimes, dutyHours, onLiveStops, planAutoCheck, tripLogEntries, type AutoCheckStep, tripDutyCategory } from '@mercon/shared-types';
import { prisma } from '../db';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { readTripLogDocument } from './tripLogRead';
import { pastTimes, placeLogEntry, refuseWrongOrder } from './tripLogPlace';
import { settleStopOrder } from './stopOrder';

/** Most screenshots one tap reads with Gemini (each is one small image request). */
export const AUTO_CHECK_MAX_READS = 30;

export interface AutoCheckResult {
  /** Screenshots read with Gemini on this tap. */
  read: number;
  /** Sends saved as checked. */
  checked: number;
  /** Sends left for the office: unsure or unreadable. */
  left: number;
  /** Whether reading was possible at all (no Gemini key → only earlier reads are used). */
  reader: boolean;
  /** Reads that failed on this tap, and Google's first error (bad key, quota, model…). */
  failed: number;
  error: string | null;
  /** Sends with a read that wasn't sure enough to save — their times are pre-filled for the office. */
  unsure: number;
  /** Sends whose screenshots show no time at all. */
  no_times: number;
  steps: Pick<AutoCheckStep, 'entry' | 'action' | 'name' | 'arrive_at' | 'depart_at' | 'sure'>[];
}

const loadDocs = (tripId: string) => prisma.document.findMany({
  where: { entity_type: 'Trip', entity_id: tripId, deletedAt: null, ai_extracted_json: { path: ['operation'], equals: 'log' } },
  select: { id: true, file_url: true, mime_type: true, createdAt: true, status: true, ai_extracted_json: true },
});

export async function autoCheckTrip(tripId: string, userId: string | null): Promise<AutoCheckResult | null> {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, deletedAt: null },
    select: { id: true, rate_category: true, financials: { select: { quotation_line_type: true } } },
  });
  if (!trip) return null;

  // 1 · read what isn't read yet (only screenshots of sends still to check)
  let docs = await loadDocs(tripId);
  const reader = !!env.GEMINI_API_KEY;
  let read = 0;
  let failed = 0;
  let error: string | null = null;
  if (reader) {
    const open = tripLogEntries(docs.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })))
      .filter((e) => !e.docs.every((d) => (d as { status?: string }).status === DocStatus.Verified));
    const unread = open.flatMap((e) => e.docs).filter((d) => d.mime_type?.startsWith('image/') && !(d.ai_extracted_json as { read?: unknown } | null)?.read);
    for (const d of unread.slice(0, AUTO_CHECK_MAX_READS)) {
      try {
        await readTripLogDocument(d.id, { source: 'auto_fill', userId });
        read += 1;
      } catch (err) {
        failed += 1;
        error ??= String((err as Error)?.message ?? 'Unknown error').replace(/^All AI Vision model endpoints failed\. Last error: /, '').slice(0, 300);
        logger.warn({ err: (err as Error)?.message, documentId: d.id }, 'auto-check read failed');
      }
    }
    if (read) docs = await loadDocs(tripId);
  }

  // 2 · plan
  const stops = await prisma.tripStop.findMany({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'asc' },
    select: { id: true, stop_type: true, location_name: true, actual_arrival: true, actual_departure: true },
  });
  const entries = onLiveStops(tripLogEntries(docs.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }))), stops)
    .map((e) => ({ ...e, checked: !!e.stop_id && e.docs.every((d) => (d as { status?: string }).status === DocStatus.Verified) }));
  const category = tripDutyCategory(trip.rate_category, trip.financials?.quotation_line_type);
  const duty = !!category && dutyHours(category) !== null;
  const place = stops[0]?.location_name?.replace(/\s+(load|offload)\s+\d+$/i, '') ?? null;
  const plan = planAutoCheck(
    entries,
    stops.map((s) => ({ ...s, actual_arrival: s.actual_arrival?.toISOString() ?? null, actual_departure: s.actual_departure?.toISOString() ?? null })),
    { duty, place },
  );

  // 3 · save the sure ones
  let checked = 0;
  for (const step of plan.filter((p) => p.sure)) {
    try {
      if (step.action === 'confirm' && step.stop_id) {
        const e = entries.find((x) => x.id === step.entry)!;
        const read = pastTimes(new Date(step.arrive_at), step.depart_at ? new Date(step.depart_at) : null);
        const saved = stops.find((s) => s.id === step.stop_id);
        const { bad, arrival, departure } = checkedStopTimes(saved ?? { actual_arrival: null, actual_departure: null }, read);
        if (bad) throw new Error('Left is before arrived');
        await refuseWrongOrder(prisma, tripId, [{ id: step.stop_id, data: { actual_arrival: arrival, ...(departure ? { actual_departure: departure } : {}) } }]);
        await prisma.$transaction(async (tx) => {
          await tx.tripStop.update({ where: { id: step.stop_id! }, data: { actual_arrival: arrival, ...(departure ? { actual_departure: departure } : {}) } });
          await tx.document.updateMany({ where: { id: { in: e.docs.map((d) => d.id) } }, data: { status: DocStatus.Verified, verified_by: userId } });
          await settleStopOrder(tx, tripId);
        });
      } else {
        await placeLogEntry(tripId, step.entry, {
          action: step.action === 'attach' ? 'attach' : 'new',
          ...(step.stop_id ? { stop_id: step.stop_id } : {}),
          stop_type: step.stop_type,
          name: step.name,
          arrive_at: step.arrive_at,
          ...(step.depart_at ? { depart_at: step.depart_at } : {}),
          needs_check: false,
          verifiedBy: userId,
        });
      }
      checked += 1;
    } catch (err) {
      logger.warn({ err: (err as Error)?.message, tripId, entry: step.entry }, 'auto-check step failed');
    }
  }

  const open = entries.filter((e) => !e.checked).length;
  const unsure = plan.filter((p) => !p.sure).length;
  return {
    read,
    checked,
    left: Math.max(0, open - checked),
    reader,
    failed,
    error,
    unsure,
    no_times: Math.max(0, open - plan.length - failed),
    steps: plan.map(({ entry, action, name, arrive_at, depart_at, sure }) => ({ entry, action, name, arrive_at, depart_at, sure })),
  };
}
