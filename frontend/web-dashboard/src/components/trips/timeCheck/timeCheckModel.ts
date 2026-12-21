/**
 * Check timestamp on the web, pure parts — the same rules as the operator app's Check timestamp
 * (operator-app features/dashboard/timeChecks/timeChecksModel.ts, trips/details/components/DutyTimeline.tsx)
 * so a send checked on either screen reads the same on the other.
 */
import {
  TRIP_LOG_READ_SURE, dutyHours, isoToWall, readForStop, renumberDutyStops, suggestForEntry,
  asCheckDocs, tripLogEntries, type TripLogEntry, type TripLogSuggestion, tripDutyCategory } from '@mercon/shared-types';
import type { Kind, TimeToCheck } from '@/services/timeCheckService';

// ── The queue: sends to check, one group per trip ────────────────────────────

export interface Group {
  tripId: string;
  trip: TimeToCheck['trip'];
  count: number;
  screenshots: boolean;
  thumbs: string[];
  /** When the oldest one still to check came in (ms). */
  oldest: number;
  /** When the newest one still to check came in (ms). */
  newest: number;
}

/** Sends within this long count as "waiting now"; older trips fold away under "Older". */
export const FRESH_MS = 3 * 86_400_000;

export function groupsOf(rows: TimeToCheck[]): Group[] {
  const by = new Map<string, Group>();
  for (const r of rows) {
    const g = by.get(r.entity_id) ?? { tripId: r.entity_id, trip: r.trip, count: 0, screenshots: false, thumbs: [], oldest: Infinity, newest: -Infinity };
    const at = Date.parse(r.created_at);
    g.count += 1;
    g.screenshots ||= r.kind === 'screenshot';
    if (r.thumb && g.thumbs.length < 4) g.thumbs.push(r.thumb);
    if (Number.isFinite(at)) {
      g.oldest = Math.min(g.oldest, at);
      g.newest = Math.max(g.newest, at);
    }
    by.set(r.entity_id, g);
  }
  // Longest waiting first: those are the ones the customer is waiting on.
  return [...by.values()].sort((a, b) => a.oldest - b.oldest);
}

export const isFresh = (g: Pick<Group, 'newest'>, now: number) => !Number.isFinite(g.newest) || now - g.newest <= FRESH_MS;

export type WaitTone = 'blue' | 'amber' | 'red';

/** How long it has waited: blue under 3 h, amber under 12 h, red after. */
export function waitOf(oldest: number, now: number): { text: string; tone: WaitTone } {
  const min = Math.max(0, (now - oldest) / 60000);
  const text = min < 60 ? `${Math.round(min)}m` : min < 48 * 60 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
  return { text, tone: min >= 12 * 60 ? 'red' : min >= 3 * 60 ? 'amber' : 'blue' };
}

/** The next trip to offer after one is done: fresh ones first, longest waiting first. */
export function nextTripAfter(groups: Group[], doneTripId: string, now: number): Group | null {
  const rest = groups.filter((g) => g.tripId !== doneTripId);
  return rest.find((g) => isFresh(g, now)) ?? rest[0] ?? null;
}

/** Text match for the queue's search box: trip, customer, driver, truck, route. */
export function matchesSearch(g: Group, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const t = g.trip;
  return [t.ref_id, t.customer, t.driver, t.plate, t.from, t.to].some((x) => (x ?? '').toLowerCase().includes(s));
}

// ── One trip: its sends as rows ──────────────────────────────────────────────

export interface CheckDoc {
  id: string;
  file_url: string;
  mime_type?: string | null;
  createdAt?: string | null;
  status?: string | null;
  ai_extracted_json?: unknown;
}

export interface CheckStop {
  id: string;
  stop_sequence: number;
  stop_type: string;
  leg_index?: number | null;
  location_name: string | null;
  location_address?: string | null;
  location?: { name?: string | null } | null;
  location_lat?: number | null;
  location_lng?: number | null;
  actual_arrival: string | null;
  actual_departure: string | null;
}

export interface CheckTrip {
  id: string;
  ref_id: string;
  driver_workflow?: string | null;
  rate_category?: string | null;
  quotation_line_type?: string | null;
  rateCard?: { rate_category?: string | null } | null;
  stops?: CheckStop[];
  documents?: CheckDoc[];
}

export type LogEntry = TripLogEntry<CheckDoc>;

/** Each send with what it stands for: Load / Offload and its times (its stop's, once on one). */
export interface Row {
  e: LogEntry;
  n: number;
  stop: CheckStop | null;
  checked: boolean;
  kind: Kind | null;
  arrive: string | null;
  depart: string | null;
  place: string | null;
  /** The driver sent the same thing again: the number of the earlier send on the same stop. */
  sameAs: number | null;
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const kindOfStop = (st: { stop_type?: string | null }): Kind => (/pick|load/i.test(st.stop_type ?? '') ? 'Pickup' : 'Dropoff');
export const kindWord = (k: Kind) => (k === 'Pickup' ? 'Load' : 'Offload');

/** Customer-app trips send screenshots; our own customers' trips send photos. */
export const nounOf = (t: { driver_workflow?: string | null }) => (t.driver_workflow === 'EXTERNAL_APP' ? 'screenshot' : 'photo');
export const capital = (w: string) => w[0].toUpperCase() + w.slice(1);

/** 10 / 12 hours duty: Load / Offload instead of a stop list. */
export function dutyOf(trip: CheckTrip): 10 | 12 | null {
  const c = tripDutyCategory(trip.rate_category, trip.quotation_line_type, trip.rateCard?.rate_category);
  return c ? dutyHours(c) ?? 12 : null;
}

export function stopName(s: CheckStop | undefined, i: number): string {
  const raw = s?.location_name && !isUuid(s.location_name) ? s.location_name : (s?.location?.name ?? '');
  const clean = raw.replace(/\[RETURN:.*?\]/gi, '').replace(/🔁\s*/g, '').trim();
  if (clean) return clean;
  if (s && Number.isFinite(s.location_lat) && Number.isFinite(s.location_lng) && (s.location_lat || s.location_lng)) {
    return `${Number(s.location_lat).toFixed(3)}, ${Number(s.location_lng).toFixed(3)}`;
  }
  return `Stop ${i + 1}`;
}

/** The stops in order; a duty's "<place> load N" names recounted in that order. */
export function sortedStops(t: CheckTrip): CheckStop[] {
  const stops = [...(t.stops ?? [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const names = renumberDutyStops(stops);
  return names.size ? stops.map((st) => (names.has(st.id) ? { ...st, location_name: names.get(st.id)! } : st)) : stops;
}

const isChecked = (e: LogEntry) => !!e.stop_id && e.docs.every((d) => d.status === 'Verified');

export function rowsOf(trip: CheckTrip, stops: CheckStop[]): Row[] {
  const firstOnStop = new Map<string, number>();
  return tripLogEntries(asCheckDocs(trip.documents ?? [])).map((e, i) => {
    const stop = e.stop_id ? stops.find((s) => s.id === e.stop_id) ?? null : null;
    const earlier = stop ? firstOnStop.get(stop.id) ?? null : null;
    if (stop && earlier == null) firstOnStop.set(stop.id, i + 1);
    const pickup = stop ? kindOfStop(stop) === 'Pickup' : false;
    return {
      e, n: i + 1, stop, checked: isChecked(e),
      kind: stop ? kindOfStop(stop) : null,
      arrive: stop?.actual_arrival ?? null,
      depart: pickup ? stop?.actual_departure ?? null : null,
      sameAs: earlier,
      place: stop ? stopName(stop, stops.indexOf(stop)) : null,
    };
  });
}

/** What the reads say each open send is. Two sends never claim one stop. */
export function logSuggestions(entries: LogEntry[], stops: CheckStop[]): Map<string, TripLogSuggestion> {
  const out = new Map<string, TripLogSuggestion>();
  const taken = new Set(entries.map((e) => e.stop_id).filter((x): x is string => !!x));
  let openIndex = 0;
  for (const e of entries) {
    if (e.stop_id) continue;
    const sg = suggestForEntry(e, stops, { taken, openIndex });
    openIndex += 1;
    if (!sg) continue;
    if (sg.stop_id) taken.add(sg.stop_id);
    out.set(e.id, sg);
  }
  return out;
}

/** The next send to check after `fromId`: the first unchecked after it, then earlier ones. */
export function nextOpen(rows: Row[], fromId: string | null): Row | null {
  const at = fromId ? rows.findIndex((r) => r.e.id === fromId) : -1;
  const open = (r: Row) => !r.checked && r.e.id !== fromId;
  return rows.slice(at + 1).find(open) ?? rows.slice(0, Math.max(0, at)).find(open) ?? null;
}

/** Two sends whose screenshots read the same stops and times (the driver sent one again). */
export function sameRead(a: LogEntry, b: LogEntry): boolean {
  const key = (e: LogEntry) => {
    const r = (e.docs[0]?.ai_extracted_json as { read?: { stops?: { name?: string; arrive_at?: string | null; depart_at?: string | null }[] } } | undefined)?.read;
    return r?.stops?.length ? JSON.stringify(r.stops.map((x) => [x.name, x.arrive_at, x.depart_at])) : null;
  };
  const ka = key(a);
  return !!ka && ka === key(b);
}

// ── The form: what a send opens with ─────────────────────────────────────────

export interface Draft {
  kind: Kind;
  /** The stop this send is for, or 'new' (a stop the plan didn't have). Always 'new' on a duty. */
  target: string;
  arrive: string | null;
  depart: string | null;
}

/**
 * What the check opens with for one send. Load / offload: its stop's, else the read's, else the
 * opposite of the one before. The stop: its own, else the read's match, else the first stop no
 * other send is on. Times: a checked send keeps its stop's; else a sure read, else the driver's
 * tapped time, else when it was sent.
 */
export function draftFor(row: Row, rows: Row[], stops: CheckStop[], duty: boolean, sg: TripLogSuggestion | undefined): Draft {
  const before = rows.slice(0, rows.indexOf(row)).reverse().find((r) => r.kind);
  let kind: Kind = row.kind ?? sg?.stop_type ?? (before?.kind === 'Pickup' ? 'Dropoff' : 'Pickup');
  const onOther = new Set(rows.filter((r) => r.stop && r.e.id !== row.e.id).map((r) => r.stop!.id));
  const target = duty ? 'new' : row.stop?.id ?? sg?.stop_id ?? stops.find((st) => !onOther.has(st.id))?.id ?? 'new';
  const tStop = !duty && target !== 'new' ? stops.find((st) => st.id === target) : undefined;
  if (tStop) kind = kindOfStop(tStop);
  const r = tStop ? readForStop(row.e.docs, tStop) : null;
  const sure = !!r && r.confidence >= TRIP_LOG_READ_SURE;
  const arrive = row.checked ? row.arrive : (sure && (r!.arrive_at ?? r!.depart_at)) || (row.arrive ?? sg?.arrive_at ?? row.e.at);
  const depart = row.checked ? row.depart : (sure && r!.depart_at) || (row.depart ?? sg?.depart_at ?? null);
  return { kind, target, arrive: arrive || null, depart: depart || null };
}

/** "Riyadh load 3" on a duty (the place, the kind, how many of that kind came before); the place otherwise. */
export function newStopName(row: Row, stops: CheckStop[], kind: Kind, duty: boolean): string {
  const city = row.e.place ?? (stops[0] ? stopName(stops[0], 0).replace(/\s+(load|offload)\s+\d+$/i, '') : 'Stop');
  if (!duty) return city;
  const word = kind === 'Pickup' ? 'load' : 'offload';
  const same = stops.filter((st) => st.id !== row.stop?.id && st.stop_type === kind && new RegExp(`\\b${word}\\b`, 'i').test(st.location_name ?? '')).length;
  return `${city} ${word} ${same + 1}`;
}

// ── Times in the deployment zone ─────────────────────────────────────────────

const MIN = 60_000;
const DAY_MIN = 24 * 60;
const secsOf = (c: string) => { const [h = 0, m = 0, sec = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + sec; };

/** "HH:mm" of an instant in `tz`. */
export const clockOf = (iso: string | null | undefined, tz: string) => (iso ? isoToWall(iso, tz).clock.slice(0, 5) : '');
/** "YYYY-MM-DD" of an instant in `tz`. */
export const dateOf = (iso: string | null | undefined, tz: string) => (iso ? isoToWall(iso, tz).date : '');

/** The instant whose wall date and clock in `tz` are these. */
export function wallToIso(date: string, clock: string, tz: string): string {
  // Start from the clock read as UTC, then step by the zone's offset (twice: offset can change across DST).
  const guess = Date.parse(`${date}T${clock.length === 5 ? `${clock}:00` : clock}Z`);
  let ms = guess;
  for (let i = 0; i < 2; i += 1) {
    const w = isoToWall(new Date(ms).toISOString(), tz);
    const shown = Date.parse(`${w.date}T${w.clock}Z`);
    ms += guess - shown;
  }
  return new Date(ms).toISOString();
}

/** Same day, another clock. */
export function withClock(iso: string, clock: string, tz: string): string {
  return wallToIso(dateOf(iso, tz), clock, tz);
}

/**
 * Left, from a clock: the first time at or after Arrived that shows it — the same day, or the next
 * day when the clock is earlier than Arrived's (past midnight). Whole days already added stay.
 */
export function leftOnClock(arrive: string, clock: string, tz: string, current?: string | null): string {
  const aMin = Math.floor(Date.parse(arrive) / MIN);
  const aClock = Math.floor(secsOf(isoToWall(arrive, tz).clock) / 60);
  const secs = secsOf(clock);
  const delta = (((Math.floor(secs / 60) - aClock) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const extraDays = current ? Math.max(0, Math.floor((Math.floor(Date.parse(current) / MIN) - aMin) / DAY_MIN)) : 0;
  return new Date((aMin + delta + extraDays * DAY_MIN) * MIN + (secs % 60) * 1000).toISOString();
}

/** Minutes at the stop when Left is many hours after Arrived — worth a second look. */
export function longStayMin(arrive: string | null, depart: string | null): number | null {
  if (!arrive || !depart) return null;
  const m = Math.round((Date.parse(depart) - Date.parse(arrive)) / MIN);
  return m >= 12 * 60 ? m : null;
}

export const stayText = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;

/** Left before Arrived, to the minute (seconds don't count). */
export const departBefore = (arrive: string | null, depart: string | null) =>
  !!(arrive && depart && Math.floor(Date.parse(depart) / MIN) < Math.floor(Date.parse(arrive) / MIN));
