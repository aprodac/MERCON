/**
 * Pure helpers behind the dashboard's live fleet map — naming, filtering,
 * ETA maths and the WhatsApp ETA message. Kept out of the component so they
 * can be tested without a map.
 *
 * The rules themselves (on trip / delayed / free, the ETA and its estimate,
 * truck speed, what counts as late) are the shared ones in
 * @mercon/shared-types fleetRules — the operator app and the API's late
 * alerts use the very same code. Only the web's own shapes are added here.
 */
import {
  bearingBetween,
  liveStopLabel as stopLabel,
  computeEta as sharedComputeEta,
  formatDriveTime,
  formatKm,
  haversineKm,
  isDelayed,
  isFree,
  liveStopDue,
  nextStop as sharedNextStop,
  onTrip,
  trackerDoubtText,
  type EtaInfo,
} from '@mercon/shared-types';
import type { LiveStop, LiveUnit } from '@/services/fleetLiveService';

export { bearingBetween, formatKm, haversineKm, LATE_GRACE_MIN, MOTION_LABEL, phoneMissing, punctuality, trackerMissing, truckDriveSeconds, TRUCK_MAX_KPH as TRUCK_MAX_AVG_KMH, type EtaInfo } from '@mercon/shared-types';

export type LiveFilter = 'all' | 'on_trip' | 'delayed' | 'free' | 'offline';

export const LIVE_FILTERS: { id: LiveFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'on_trip', label: 'On trip' },
  { id: 'delayed', label: 'Delayed' },
  { id: 'free', label: 'Free' },
  { id: 'offline', label: 'Offline' },
];

/** Offline means no live feed — a stale fix or none at all. */
export function isOffline(u: LiveUnit): boolean {
  return u.motion === 'stale' || u.motion === 'no_signal';
}

export function matchesFilter(u: LiveUnit, f: LiveFilter): boolean {
  switch (f) {
    case 'all': return true;
    case 'on_trip': return onTrip(u);
    case 'delayed': return isDelayed(u);
    case 'free': return isFree(u);
    case 'offline': return isOffline(u);
  }
}

export function matchesQuery(u: LiveUnit, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [u.vehicle?.plate_number, u.vehicle?.ref_id, u.driver?.name, u.driver?.ref_id, u.trip?.ref_id, u.trip?.customer_name, ...(u.also_on ?? []).flatMap((o) => [o.driver, o.ref_id])]
    .some((v) => v?.toLowerCase().includes(s));
}

/** Plate first — it is what operators say out loud — then the driver. */
export function unitTitle(u: LiveUnit): string {
  return u.vehicle?.plate_number ?? u.driver?.name ?? 'Unknown';
}

/** A truck out with two drivers, or free while its usual driver is out in another truck; null when all is as booked. */
export function unitNote(u: LiveUnit): string | null {
  if (u.also_on?.length) {
    return `Also on ${u.also_on.map((o) => `${o.ref_id ?? 'a trip'} (${o.driver})`).join(', ')}. One of these trips has the wrong truck.`;
  }
  if (u.tracker_doubt) return trackerDoubtText(u.tracker_doubt);
  const away = u.driver_away;
  return away ? `${away.driver} is out on ${away.ref_id ?? 'a trip'}${away.plate ? ` in ${away.plate}` : ''}, not in this truck.` : null;
}

export const nextStop = (u: LiveUnit): LiveStop | null => sharedNextStop(u);

export { stopLabel };

/** Drive time as "45 min" · "2 h 5 min" · "3 d 4 h" (shared fleetRules). */
export const formatDuration = formatDriveTime;

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Since when the GPS is off: "14:20" today, "29 Dec 14:20" before. `format` renders in the company's time zone. */
export function offSince(iso: string, format: (d: Date, pattern: string) => string, now = new Date()): string {
  const d = new Date(iso);
  return format(d, format(d, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd') ? 'HH:mm' : 'd MMM HH:mm');
}

/** Search results: every unit that matches, on the map or not — live ones first. */
export function searchUnits(units: LiveUnit[], q: string): LiveUnit[] {
  if (!q.trim()) return [];
  const rank = (u: LiveUnit) => (u.motion === 'no_signal' ? 2 : u.motion === 'stale' ? 1 : 0);
  return units.filter((u) => matchesQuery(u, q)).sort((a, b) => rank(a) - rank(b) || unitPriority(b) - unitPriority(a));
}

/** ETA to the next stop — the shared rule; `now` should be the route's `computedAt`. */
/** The ETA; its on time / late is against the TT's due time (a stop in between is a pace: no verdict). */
export function computeEta(u: LiveUnit, route: { distanceMeters: number; durationSeconds: number } | null, now = Date.now()): EtaInfo | null {
  const stop = sharedNextStop(u);
  const d = u.trip && stop ? liveStopDue(u.trip, stop.id) : null;
  return sharedComputeEta(u, route, now, d && !d.pace ? d.due : null);
}

/** The WhatsApp ETA message, ending with the trip's customer tracking link when there is one. */
export function buildEtaShareText(u: LiveUnit, eta: EtaInfo | null, formatTime: (d: Date) => string, trackingUrl?: string | null): string {
  const stop = nextStop(u);
  const head = [u.trip?.ref_id, u.vehicle?.plate_number].filter(Boolean).join(' · ') || unitTitle(u);
  const lines = [`*${head}*`];
  if (stop) lines.push(`Next stop: ${stopLabel(stop)}`);
  if (eta?.arrival && eta.durationSeconds != null && eta.approx) {
    // No road route: say it's an estimate rather than promise a minute.
    lines.push(`ETA: around ${formatTime(eta.arrival)} (about ${formatDuration(eta.durationSeconds)}, estimate)`);
  } else if (eta?.arrival && eta.durationSeconds != null) {
    const dist = eta.distanceKm != null ? ` · ${formatKm(eta.distanceKm)}` : '';
    lines.push(`ETA: ${formatTime(eta.arrival)} (in ${formatDuration(eta.durationSeconds)})${dist}`);
  } else if (eta?.distanceKm != null) {
    lines.push(`Distance: about ${formatKm(eta.distanceKm)}`);
  }
  if (u.driver?.name) lines.push(`Driver: ${u.driver.name}`);
  if (trackingUrl) lines.push('', `Track live: ${trackingUrl}`);
  return lines.join('\n');
}

/** How much a unit matters on a crowded map — decides which labels survive and a group's colour. */
export function unitPriority(u: LiveUnit): number {
  const phase = u.trip?.phase;
  const base = phase === 'delayed' ? 40 : phase === 'active' ? 30 : phase === 'upcoming' ? 20 : 10;
  return base + (u.motion === 'moving' ? 5 : u.motion === 'idle' ? 3 : 0);
}

export interface LabelCandidate {
  key: string;
  /** Screen position of the marker centre, in px. */
  x: number;
  y: number;
  priority: number;
  /** Approximate label width in px. */
  width: number;
}

/**
 * Greedy label placement: highest priority first, a label is kept only if its
 * box (drawn centred under the marker) overlaps no kept label or marker.
 */
export function pickLabels(items: LabelCandidate[], opts = { markerRadius: 17, labelHeight: 18, gap: 2 }): Set<string> {
  const { markerRadius: r, labelHeight: h, gap } = opts;
  type Box = [number, number, number, number];
  const hits = (a: Box, b: Box) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;
  const markers: Box[] = items.map((i) => [i.x - r, i.y - r, i.x + r, i.y + r]);
  const kept: Box[] = [];
  const out = new Set<string>();
  const order = items.map((it, idx) => ({ it, idx })).sort((a, b) => b.it.priority - a.it.priority);
  for (const { it, idx } of order) {
    const box: Box = [it.x - it.width / 2, it.y + r, it.x + it.width / 2, it.y + r + h];
    if (kept.some((k) => hits(box, k))) continue;
    if (markers.some((m, j) => j !== idx && hits(box, m))) continue;
    kept.push(box);
    out.add(it.key);
  }
  return out;
}

export interface StopGroup {
  lat: number;
  lng: number;
  /** 1-based stop numbers at this spot, in trip order. */
  numbers: number[];
  name: string;
  done: boolean;
  isNext: boolean;
}

/** Stops at the same place (two Riyadh drops) share one pin — "4·5" — instead of hiding each other. */
export function groupStops(u: LiveUnit): StopGroup[] {
  return u.trip ? groupStopsOf(u.trip) : [];
}

/** Same as groupStops, for a trip without a live unit (planned, finished, cancelled). */
export function groupStopsOf(trip: { stops: LiveStop[]; next_stop_index: number | null }): StopGroup[] {
  const groups = new Map<string, StopGroup>();
  trip.stops.forEach((s, i) => {
    if (s.lat == null || s.lng == null) return;
    const k = `${s.lat.toFixed(3)},${s.lng.toFixed(3)}`;
    const isNext = i === trip.next_stop_index;
    const g = groups.get(k);
    if (g) {
      g.numbers.push(i + 1);
      g.done = g.done && s.actual_arrival != null;
      g.isNext = g.isNext || isNext;
    } else {
      groups.set(k, { lat: s.lat, lng: s.lng, numbers: [i + 1], name: stopLabel(s), done: s.actual_arrival != null, isNext });
    }
  });
  return [...groups.values()];
}

/**
 * Pins that would overlap on screen at the current zoom share one pin — e.g.
 * Khamis Mushayt and Muhayil seen from far away become "Khamis Mushayt · Muhayil"
 * with stops 1–4 — and split again as the map zooms in. `project` turns a
 * place into screen pixels; `minPx` is how close two pins may be.
 */
export function mergeNearbyStops(groups: StopGroup[], project: (lat: number, lng: number) => [number, number], minPx = 64): StopGroup[] {
  const placed = groups.map((g) => ({ g, p: project(g.lat, g.lng) }));
  const clusters: { members: typeof placed; x: number; y: number }[] = [];
  for (const item of placed) {
    const c = clusters.find((k) => Math.hypot(k.x - item.p[0], k.y - item.p[1]) < minPx);
    if (c) c.members.push(item);
    else clusters.push({ members: [item], x: item.p[0], y: item.p[1] });
  }
  return clusters.map(({ members }) => {
    if (members.length === 1) return members[0].g;
    const gs = members.map((m) => m.g);
    const names = [...new Set(gs.map((g) => g.name))];
    return {
      lat: gs.reduce((s, g) => s + g.lat, 0) / gs.length,
      lng: gs.reduce((s, g) => s + g.lng, 0) / gs.length,
      numbers: gs.flatMap((g) => g.numbers).sort((a, b) => a - b),
      name: names.join(' · '),
      done: gs.every((g) => g.done),
      isNext: gs.some((g) => g.isNext),
    };
  });
}

/** Stop numbers on a pin: runs become ranges — [1,2,3,4] → "1–4", [1,4] → "1·4". */
export function stopNumbersLabel(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join('·'));
    i = j + 1;
  }
  return parts.join('·');
}

/** "3h" / "12m" — for the small age tag under an offline marker. */
export function shortAgo(iso: string | null | undefined, now = Date.now()): string {
  return timeAgo(iso, now).replace(' ago', '');
}

/**
 * Which way the road leads out of the route's first point — the direction a
 * stopped truck will drive off in, for the driver view when there's no heading.
 * Looks past the first few metres so a GPS wobble at the start doesn't decide it.
 */
export function routeBearing(coords: [number, number][], minMeters = 40): number | null {
  if (coords.length < 2) return null;
  const start = { lng: coords[0][0], lat: coords[0][1] };
  for (const [lng, lat] of coords.slice(1)) {
    if (haversineKm(start, { lat, lng }) * 1000 >= minMeters) return bearingBetween(start, { lat, lng });
  }
  const [lng, lat] = coords[coords.length - 1];
  return haversineKm(start, { lat, lng }) > 0 ? bearingBetween(start, { lat, lng }) : null;
}
