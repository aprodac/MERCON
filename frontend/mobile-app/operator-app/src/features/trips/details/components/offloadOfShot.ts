/**
 * One screenshot often shows the load and the offload of a trip. On the load's check, the offload
 * stop it goes with, so its time is there to check too — as a 10 / 12 hours duty already did
 * (TestFlight 25 Dec, TRP-0703: "option where it tells time of offload also in this").
 */
import { entryRead, placeSimilarity, type TripLogDoc } from '@mercon/shared-types';

interface StopLike { id: string; stop_type?: string | null }
const isLoad = (st: StopLike) => /pick|load/i.test(st.stop_type ?? '') && !/off|drop/i.test(st.stop_type ?? '');

/** The first offload after this load; none when that one has a screenshot of its own (it is checked there). */
export function offloadAfter<T extends StopLike>(load: T | null, stops: readonly T[], withShot: ReadonlySet<string>): T | null {
  if (!load || !isLoad(load)) return null;
  const at = stops.findIndex((x) => x.id === load.id);
  const off = at < 0 ? undefined : stops.slice(at + 1).find((x) => !isLoad(x));
  return off && !withShot.has(off.id) ? off : null;
}

/** The offload's arrival as read off the screenshot: only a line that names that stop and not the load. */
export function readOffload(docs: readonly TripLogDoc[], load: { location_name?: string | null }, off: { location_name?: string | null }): { at: string; confidence: number } | null {
  const read = entryRead(docs);
  const name = off.location_name ?? '';
  if (!read || !name) return null;
  let best: { at: string; score: number } | null = null;
  for (const line of read.stops) {
    const at = line.arrive_at ?? line.depart_at;
    const score = placeSimilarity(line.name, name);
    if (!at || score < 0.5 || (load.location_name && placeSimilarity(line.name, load.location_name) >= score)) continue;
    if (!best || score > best.score) best = { at, score };
  }
  return best ? { at: best.at, confidence: read.confidence } : null;
}
