/**
 * Check timestamp's list, pure: the sends still to check grouped per trip, how long they have
 * waited, and whether they are recent enough to come first (TimeChecksScreen).
 */
import type { TimeToCheck } from '../../../lib/operator';
import type { PillTone } from '../../notifications/components/RowCard';

export interface Group {
  tripId: string;
  trip: TimeToCheck['trip'];
  count: number;
  screenshots: boolean;
  thumbs: string[];
  /** When the oldest one still to check came in. */
  oldest: number;
  /** When the newest one still to check came in. */
  newest: number;
}

/** Screenshots sent within this long count as "waiting now"; older ones fold away. */
export const FRESH_MS = 3 * 86_400_000;

export function groupsOf(rows: TimeToCheck[]): Group[] {
  const by = new Map<string, Group>();
  for (const r of rows) {
    const g = by.get(r.entity_id) ?? { tripId: r.entity_id, trip: r.trip, count: 0, screenshots: false, thumbs: [], oldest: Infinity, newest: -Infinity };
    const at = Date.parse(r.created_at);
    g.count += 1;
    g.screenshots ||= r.kind === 'screenshot';
    if (r.thumb && g.thumbs.length < 5) g.thumbs.push(r.thumb);
    if (Number.isFinite(at)) {
      g.oldest = Math.min(g.oldest, at);
      g.newest = Math.max(g.newest, at);
    }
    by.set(r.entity_id, g);
  }
  // Longest waiting first: those are the ones the customer is waiting on.
  return [...by.values()].sort((a, b) => a.oldest - b.oldest);
}

/** A trip whose latest send came in the last 3 days (a trip with no date stays in view). */
export const isFresh = (g: Pick<Group, 'newest'>, now: number) => !Number.isFinite(g.newest) || now - g.newest <= FRESH_MS;

/** How long it has waited, and how worried to be: blue under 3 h, amber under 12 h, red after. */
export function waitOf(oldest: number, now: number): { text: string; tone: PillTone } {
  const min = Math.max(0, (now - oldest) / 60000);
  const text = min < 60 ? `${Math.round(min)}m` : min < 48 * 60 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
  return { text, tone: min >= 12 * 60 ? 'red' : min >= 3 * 60 ? 'amber' : 'blue' };
}

/**
 * After a trip is done: the next one to offer, from the same list — the fresh ones first, longest
 * waiting first, never the trip just checked.
 */
export function nextTripAfter(groups: Group[], doneTripId: string, now: number): Group | null {
  const rest = groups.filter((g) => g.tripId !== doneTripId);
  return rest.find((g) => isFresh(g, now)) ?? rest[0] ?? null;
}
