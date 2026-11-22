/**
 * Home's "Starting soon": trucks whose next trip loads within the next 2 hours and hasn't
 * started (owner, 22 Nov). Late-to-start ones are excluded — Needs you → Not started has them.
 * Built from the live units (they carry the driver's photo, the customer's logo and the stops). Pure.
 */
import type { LiveUnit } from '../../../lib/operator';

export const SOON_MS = 2 * 60 * 60_000;

export interface SoonTrip {
  unit: LiveUnit;
  tripId: string;
  at: number;
  /** Minutes until loading (0 = due now). */
  inMin: number;
}

export function startingSoon(units: LiveUnit[], now: number, windowMs = SOON_MS): SoonTrip[] {
  const out: SoonTrip[] = [];
  for (const u of units) {
    const t = u.trip;
    if (!t || t.phase !== 'upcoming' || !t.planned_start) continue;
    const at = new Date(t.planned_start).getTime();
    if (!Number.isFinite(at) || at < now || at - now > windowMs) continue;
    out.push({ unit: u, tripId: t.id, at, inMin: Math.round((at - now) / 60_000) });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** "now" · "in 25 min" · "in 1 h 40". */
export const inText = (min: number) => (min <= 0 ? 'now' : min < 60 ? `in ${min} min` : `in ${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);
