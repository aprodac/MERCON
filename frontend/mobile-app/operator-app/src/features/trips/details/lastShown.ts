/**
 * The latest time the driver showed something, which Confirm delivery suggests as the trip's end
 * (TestFlight 4 Nov, TRP-0136). It is the time ON the last screenshot, not the time it was sent:
 * a driver sends it, or the office adds it, long after (TestFlight 26 Dec, TRP-0673: the
 * screenshot said 00:25, the trip was offered to end at 01:06, when it was uploaded).
 */
import { TRIP_LOG_READ_SURE, entryRead, tripLogEntries, type TripLogDoc, type TripLogEntry } from '@mercon/shared-types';

interface Stop { id: string; stop_type?: string | null; actual_arrival?: string | null; actual_departure?: string | null }
type Doc = TripLogDoc & { status?: string | null };

/** checked: the office checked it · read: read off the screenshot, not checked yet · sent: only when it was sent is known. */
export type ShownBy = 'checked' | 'read' | 'sent';
export interface LastShown { at: string; kind: 'screenshot' | 'stop'; what: string | null; by: ShownBy | null }

const msOf = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const latest = (times: (string | null | undefined)[], now: number) => {
  const ok = times.map(msOf).filter((x) => Number.isFinite(x) && x <= now);
  return ok.length ? Math.max(...ok) : null;
};

/**
 * Is that last time a believable end of the trip? Not when it is only from the way there:
 * TRP-0728 (Hail to Qurayyat, 27 Dec) had one stop time, leaving Hail at 14:11, and was
 * confirmed as ended 14:11, before the 1,300 km drive. A duty has no fixed last stop.
 */
export function endsAtLastShown(last: LastShown | null, stops: readonly Stop[], duty: boolean): boolean {
  if (!last) return false;
  const final = stops[stops.length - 1];
  if (duty || stops.length < 2 || final.actual_arrival || final.actual_departure) return true;
  return !(last.kind === 'stop' || last.what === 'Load');
}

export function lastShown(stops: readonly Stop[], docs: readonly Doc[], now: number, nameOf: (s: any, i: number) => string): LastShown | null {
  type Found = { ms: number; kind: 'screenshot' | 'stop'; what: string | null; by: ShownBy | null };
  const shots: Found[] = [];
  let sent: Found | null = null;
  /** Unchecked stops whose time is only the moment the screenshot came in. */
  const sentAt = new Map<string, number>();
  for (const e of tripLogEntries(docs) as TripLogEntry<Doc>[]) {
    const st = e.stop_id ? stops.find((s) => s.id === e.stop_id) : undefined;
    const what = st ? (/drop|deliver/i.test(st.stop_type ?? '') ? 'Offload' : 'Load') : e.place ? `near ${e.place}` : null;
    const checked = st && e.docs.every((d) => d.status === 'Verified') ? latest([st.actual_arrival, st.actual_departure], now) : null;
    if (checked != null) { shots.push({ ms: checked, kind: 'screenshot', what, by: 'checked' }); sent = null; continue; }
    const read = entryRead(e.docs);
    const shown = read && read.confidence >= TRIP_LOG_READ_SURE ? latest(read.stops.flatMap((s) => [s.arrive_at, s.depart_at]), now) : null;
    if (shown != null) {
      shots.push({ ms: shown, kind: 'screenshot', what, by: 'read' });
      if (st) sentAt.set(st.id, Date.parse(e.at));
      sent = null;
      continue;
    }
    // Nothing known from it: when the driver sent it, but only while no later one says more.
    // The office adding a photo says nothing about when the truck was there.
    const ms = Date.parse(e.at);
    if (!e.id.startsWith('office-') && ms <= now) sent = { ms, kind: 'screenshot', what, by: 'sent' };
  }
  let best: Found | null = sent;
  for (const x of shots) if (!best || x.ms >= best.ms) best = x;
  stops.forEach((s, i) => {
    const cameIn = sentAt.get(s.id);
    for (const iso of [s.actual_departure, s.actual_arrival]) {
      const ms = msOf(iso);
      if (!Number.isFinite(ms) || ms > now || (cameIn != null && Math.abs(ms - cameIn) <= 120_000)) continue;
      // A screenshot and its own stop time a minute apart: call it the screenshot.
      if (!best || ms > best.ms + (best.kind === 'screenshot' ? 60_000 : 0)) best = { ms, kind: 'stop', what: nameOf(s, i), by: null };
    }
  });
  const b = best as Found | null;
  return b ? { at: new Date(b.ms).toISOString(), kind: b.kind, what: b.what, by: b.by } : null;
}
