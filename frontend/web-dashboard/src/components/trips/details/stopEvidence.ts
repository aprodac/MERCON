import { resolveFileUrl } from '@/lib/documents';
import { routeStops, stopVerdict, transitLegs, transitPlan, type TransitTrip } from '@mercon/shared-types';
import type { LiveMediaItem, LiveMediaStage } from '@/services/fleetLiveService';
import type { LightboxPhotoItem } from '@/components/trips/EvidenceLightboxModal';

export const STAGE_LABEL: Record<LiveMediaStage, string> = {
  loaded: 'Loaded',
  arrived: 'Arrived',
  stop: 'Stop',
  delivered: 'Delivered',
  delay: 'Delay',
  log: 'Trip update',
  other: 'Photos',
};

interface StopLike {
  id: string;
  actual_arrival: string | null;
  actual_departure: string | null;
}

/** Only a real position from the driver's phone — never a guess. */
export function realGeotag(doc: any): LightboxPhotoItem['geotag'] | undefined {
  const gps = doc?.ai_extracted_json?.gps;
  let lat = Number(gps?.latitude);
  let lng = Number(gps?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    const m = typeof doc?.ocr_raw_text === 'string' ? doc.ocr_raw_text.match(/GPS:\s*([0-9.-]+),\s*([0-9.-]+)/i) : null;
    lat = m ? parseFloat(m[1]) : NaN;
    lng = m ? parseFloat(m[2]) : NaN;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return undefined;
  return { latitude: lat, longitude: lng, timestamp: gps?.captured_at ?? doc?.createdAt ?? null };
}

/** What the AI read from an external-app screenshot, so the operator sees why it was accepted or not. */
export function aiVerificationOf(doc: any): LightboxPhotoItem['aiVerification'] | undefined {
  const x = doc?.ai_extracted_json;
  if (!x?.detected_event_type) return undefined;
  return {
    eventType: x.detected_event_type,
    confidence: typeof x.confidence === 'number' ? x.confidence : null,
    isWrongTrip: Boolean(x.is_wrong_trip),
    validationReason: x.validation_reason || null,
    docStatus: doc?.status || null,
  };
}

/**
 * A pending external-app screenshot: the driver's tap advanced the trip with
 * "now" as a provisional time, and the operator confirms or corrects it.
 */
export function timeReviewOf(doc: any, stop: StopLike | undefined): LightboxPhotoItem['timeReview'] | undefined {
  if (doc?.ai_extracted_json?.source !== 'external_app_screenshot' || doc?.status !== 'PendingReview') return undefined;
  return {
    documentId: doc.id,
    stopId: stop?.id || doc?.ai_extracted_json?.stop_id || null,
    recordedArrival: stop?.actual_arrival || null,
    recordedDeparture: stop?.actual_departure || null,
  };
}

/** Turns a stop's media into the evidence viewer's items, enriched from the trip's documents. */
export function toLightboxItems(
  items: LiveMediaItem[],
  docsById: Map<string, any>,
  stop: StopLike | undefined,
  stopName: string,
  formatTime: (iso: string) => string,
): LightboxPhotoItem[] {
  return items.map((m) => {
    const doc = docsById.get(m.id);
    return {
      id: m.id,
      url: resolveFileUrl(m.url),
      title: m.kind === 'video' ? (m.stage === 'delay' ? 'Delay video' : `${STAGE_LABEL[m.stage]} video`) : `${STAGE_LABEL[m.stage]} photo`,
      time: formatTime(m.captured_at),
      location: stopName,
      status: 'Received',
      isVideo: m.kind === 'video',
      isDelayEvidence: m.stage === 'delay',
      aiVerification: aiVerificationOf(doc),
      timeReview: timeReviewOf(doc, stop),
      geotag: realGeotag(doc),
    };
  });
}

/** Minutes late against the plan (negative = early); null when either time is missing. */
export function minutesLate(planned: string | null, actual: string | null): number | null {
  if (!planned || !actual) return null;
  return Math.round((new Date(actual).getTime() - new Date(planned).getTime()) / 60000);
}

/**
 * A stop against the transit time (shared-types tripTransit): minutes late at a deadline (the
 * loading, a leg's last stop — negative = early) and minutes behind pace at a stop in between,
 * which is never "late" on its own. Both null when there is nothing to judge by or it isn't reached.
 */
export function stopTransitTiming(trip: TransitTrip, stopId: string): { late: number | null; behind: number | null; due: string | null; pace: boolean } {
  const all = routeStops(trip.stops);
  const i = all.findIndex((x) => (x as { id?: string }).id === stopId);
  if (i < 0) return { late: null, behind: null, due: null, pace: false };
  const plan = transitPlan(trip);
  const v = stopVerdict(trip, i, Date.now(), plan);
  const pace = plan[i].role === 'pace';
  const minutes = all[i].actual_arrival && v.due ? v.minutes : null;
  return { late: pace ? null : minutes, behind: pace ? minutes : null, due: plan[i].due?.toISOString() ?? null, pace };
}

export interface StopTT {
  /** The leg's transit time, minutes, and where it came from (shared-types tripTransit). */
  ttMin: number;
  ttFrom: 'planned' | 'saved' | 'way_out' | null;
  /** The place the leg loaded at, and when the truck left it (null: not left yet). */
  from: string;
  leftAt: string | null;
  /** Left + TT; before the truck leaves, its booked start + TT. */
  due: string;
  reachedAt: string | null;
  /** Minutes past due (negative = early): at arrival, or now once overdue; null while there is still time. */
  late: number | null;
}

/**
 * The sum behind a leg's last stop: TT, left, due, reached, late (owner 22 Dec: "Show TT .. TT 5 hours,
 * left 19:56, due 00:56, reached 1:14, late 18 mins"). Null at any other stop, or with no TT.
 */
export function stopTT(trip: TransitTrip, stopId: string, now: number = Date.now()): StopTT | null {
  const all = routeStops(trip.stops);
  const i = all.findIndex((x) => x.id === stopId);
  const leg = i < 0 ? undefined : transitLegs(trip).find((L) => L.indexes[L.indexes.length - 1] === i);
  if (!leg || leg.ttMin == null) return null;
  const plan = transitPlan(trip);
  const due = plan[i].due;
  if (!due) return null;
  const load = all[leg.indexes[0]];
  const place = (load.location as { name?: string | null } | null | undefined)?.name || load.location_name || 'loading';
  // Only a real "Left" (or the arrival / start the rule falls back to) counts as left.
  return {
    ttMin: leg.ttMin,
    ttFrom: leg.ttFrom,
    from: place.replace(/\[RETURN:.*?\]/gi, '').trim(),
    leftAt: load.actual_departure ? leg.startedAt?.toISOString() ?? null : null,
    due: due.toISOString(),
    reachedAt: all[i].actual_arrival ? new Date(all[i].actual_arrival!).toISOString() : null,
    late: stopVerdict(trip, i, now, plan).minutes,
  };
}
