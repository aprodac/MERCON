/**
 * The logic of the Quotations price table (owner, 22 Dec: adding quotations was "too complicated"):
 * a customer's quotations as routes × truck sizes, what was typed into it, and what saving that
 * creates or updates. Pure — the screen is QuotationPriceEditor.tsx.
 */
import type { CreateQuotationPayload, Quotation } from '@/services/quotationService';
import { parseTT } from '@/components/transit/transitUi';
import { normalizeCode, resolveTaxonomyOption } from '@/utils/taxonomyRegistry';

/** Usual truck order; classes not listed here follow alphabetically. */
const CLASS_ORDER = ['3-4 TON', '5 TON', '8 TON', '10 TON', '20 TON', '40 FEET'];

const norm = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
const tidy = (v: string) => (v === v.toLowerCase() ? v.replace(/\b\w/g, (c) => c.toUpperCase()) : v);
type AnyStop = NonNullable<Quotation['stops']>[number];
const stopsOf = (q: Quotation): AnyStop[] => [...(q.stops || [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
const stopName = (s: AnyStop) => tidy(s.location?.name || s.source_label || 'Place');

/** Place names of a quotation's stops in order, falling back to its origin/destination. */
export function quotationStopNames(q: Quotation): string[] {
  // The going leg; a round trip's return set by hand is quotationReturnNames.
  const stops = stopsOf(q).filter((s) => (s.leg_index ?? 0) === 0);
  if (stops.length > 0) return stops.map(stopName);
  return [q.route_origin || 'Origin', q.route_destination || 'Destination'].map((n) => tidy(String(n)));
}

/** A round trip's return leg, when it was set stop by stop (empty: the way out backwards). */
export function quotationReturnNames(q: Quotation): string[] {
  const stops = stopsOf(q).filter((s) => s.leg_index === 1);
  return stops.length >= 2 ? stops.map(stopName) : [];
}

/** Trips one truck does a month, when the quotations agree; null = not said (30), 'mixed' = they differ. */
export function tripsOf(quotes: Quotation[]): number | null | 'mixed' {
  const all = new Set(quotes.map((q) => (q.trips_per_truck_month ? Number(q.trips_per_truck_month) : null)));
  return all.size > 1 ? 'mixed' : [...all][0] ?? null;
}

/** Trips a month as typed: blank → null (30), a whole number 1–1000, anything else NaN. */
export function parseTrips(raw: string | undefined | null): number | null {
  const v = parseAmount(raw);
  return v == null ? null : Number.isInteger(v) && v >= 1 && v <= 1000 ? v : NaN;
}
const TRIPS_ERROR = 'Trips a month: a whole number from 1 to 1000';

export const isMonthlyQuotation = (q: Quotation) => {
  const basis = norm(q.pricing_basis);
  if (basis === 'per month') return true;
  if (basis === 'per trip') return false;
  return norm(q.operation_type || q.billing_type).includes('monthly');
};

/** Not bookable today: switched off, expired, or not started yet. */
export function quotationOffLabel(q: Quotation): string | null {
  const now = new Date();
  if (!q.is_active) return 'Off';
  if (q.valid_to && new Date(q.valid_to) < now) return 'Expired';
  if (q.valid_from && new Date(q.valid_from) > now) return 'Future';
  return null;
}

const lineCode = (q: Pick<Quotation, 'line_type' | 'rate_category'>) => normalizeCode(q.line_type || q.rate_category) || 'SINGLE_TRIP';
export const lineTypeLabel = (v?: string | null) => resolveTaxonomyOption('LINE_TYPE', normalizeCode(v) || 'SINGLE_TRIP')?.label ?? 'Single Trip';
export const classOf = (q: Pick<Quotation, 'vehicle_class'>) => normalizeCode(q.vehicle_class) || 'Other';

/** How the route rows are ordered. */
export type QuotationSort = 'route' | 'latest';

/**
 * One route as the customer knows it: its stops, line type and per trip / monthly — every
 * truck class on it is the same route (owner, 22 Dec: 4 routes in 3 truck sizes, not "12 routes").
 */
export function quotationRouteKey(q: Quotation): string {
  const stops = stopsOf(q);
  const stopKey = stops.length
    ? stops.map((s) => s.locationId || norm(s.source_label)).join('>')
    : quotationStopNames(q).map(norm).join('>');
  return `${stopKey}|${lineCode(q)}|${isMonthlyQuotation(q) ? 'm' : 't'}`;
}

export const rateOf = (q: Quotation) => Number(q.rate ?? q.base_price ?? 0);
export const payOf = (q: Quotation) => (q.driver_payout != null && !isNaN(Number(q.driver_payout)) ? Number(q.driver_payout) : null);
const addedAt = (q: Quotation) => Date.parse(q.createdAt || '') || 0;

export interface PriceRow {
  key: string;
  names: string[];
  lineType: string;
  monthly: boolean;
  /** Truck class → its quotations, lowest rate first. More than one is a double price. */
  cells: Map<string, Quotation[]>;
  latest: number;
}

export const sortClasses = (classes: Iterable<string>) => [...new Set(classes)].sort((a, b) => {
  const ia = CLASS_ORDER.indexOf(a.toUpperCase());
  const ib = CLASS_ORDER.indexOf(b.toUpperCase());
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
});

export function buildPriceRows(quotations: Quotation[], sort: QuotationSort = 'route'): { rows: PriceRow[]; classes: string[] } {
  const byKey = new Map<string, PriceRow>();
  for (const q of quotations) {
    const key = quotationRouteKey(q);
    let row = byKey.get(key);
    if (!row) byKey.set(key, (row = { key, names: quotationStopNames(q), lineType: lineTypeLabel(q.line_type || q.rate_category), monthly: isMonthlyQuotation(q), cells: new Map(), latest: 0 }));
    const vc = classOf(q);
    row.cells.set(vc, [...(row.cells.get(vc) || []), q]);
    row.latest = Math.max(row.latest, addedAt(q));
  }
  const rows = [...byKey.values()].sort((a, b) =>
    sort === 'latest'
      ? b.latest - a.latest
      : Number(a.monthly) - Number(b.monthly) || a.names.join(' ').localeCompare(b.names.join(' ')) || a.lineType.localeCompare(b.lineType));
  for (const r of rows) for (const list of r.cells.values()) list.sort((x, y) => rateOf(x) - rateOf(y));
  return { rows, classes: sortClasses(quotations.map(classOf)) };
}

/* ── The same truck on the same route ───────────────────────────────────── */

export interface Place { id?: string | null; name?: string | null }

const samePlace = (a: Place, b: Place) => (!!a.id && a.id === b.id) || (!!norm(a.name) && norm(a.name) === norm(b.name));
const samePlaces = (a: Place[], b: Place[]) => a.length === b.length && a.every((p, i) => samePlace(p, b[i]));

/** The bookable prices a customer already has for this truck on this route, newest first. */
export function findSameRates(all: Quotation[], want: { going: Place[]; back?: Place[]; lineType: string; monthly: boolean; vehicleClass: string }): Quotation[] {
  const leg = (q: Quotation, n: number): Place[] => stopsOf(q).filter((s) => (s.leg_index ?? 0) === n).map((s) => ({ id: s.locationId, name: s.location?.name || s.source_label }));
  return all
    .filter((q) => {
      const off = quotationOffLabel(q);
      if (off === 'Off' || off === 'Expired') return false;
      if (classOf(q) !== normalizeCode(want.vehicleClass) || lineCode(q) !== (normalizeCode(want.lineType) || 'SINGLE_TRIP') || isMonthlyQuotation(q) !== want.monthly) return false;
      const going = leg(q, 0);
      return samePlaces(going.length ? going : quotationStopNames(q).map((name) => ({ name })), want.going) && samePlaces(leg(q, 1), want.back ?? []);
    })
    .sort((a, b) => addedAt(b) - addedAt(a));
}

/* ── What was typed ─────────────────────────────────────────────────────── */

/** A place taken over from another customer: saved for this one, pin included, when the prices are saved. */
export interface PlaceCopy { lat: number | null; lng: number | null }

export interface NewRoute {
  id: string;
  /** `text`: how a pasted place was written, shown until a saved place is picked. */
  places: Array<{ id: string; name: string; text?: string; copy?: PlaceCopy }>;
  lineType: string;
  monthly: boolean;
  /** Truck class → what was typed. */
  prices: Record<string, { rate?: string; pay?: string }>;
  /** Transit time typed for the route (and the way back of a round trip), one for every truck size. */
  tt?: string;
  backTt?: string;
  /** Monthly: trips one truck does a month, as typed (blank = 30), for every truck size. */
  trips?: string;
}

/** The names a new route's TT is kept under. */
export const ttPlaces = (r: NewRoute) => {
  const from = r.places[0]?.name;
  const to = r.places[r.places.length - 1]?.name;
  return { from, to, back: normalizeCode(r.lineType) === 'ROUND_TRIP' ? { from: to, to: from } : null };
};

export interface Draft {
  /** `cellId` → what was typed. */
  cells: Record<string, string>;
  routes: NewRoute[];
}

export const emptyDraft = (): Draft => ({ cells: {}, routes: [] });
export type Field = 'rate' | 'pay';
/** An existing quotation's price / driver pay. */
export const editId = (f: Field, quotationId: string) => `${f}:${quotationId}`;
/** An empty box: a truck class this route has no price for yet. */
export const newId = (f: Field, rowKey: string, vc: string) => `${f}+${rowKey}+${vc}`;
/** The trip type of an existing route (Single / Round trip…), for every price on it. */
export const typeId = (rowKey: string) => `type:${rowKey}`;
/** Trips a month of an existing monthly route, for every price on it. */
export const tripsId = (rowKey: string) => `trips:${rowKey}`;
export const routeCellId = (f: Field, routeId: string, vc: string) => `${f}@${routeId}@${vc}`;

/** "1,200" / "SAR 1200" / "١٢٠٠" → 1200; blank → null; anything else → NaN. */
export function parseAmount(raw: string | undefined | null): number | null {
  const s = String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٬/g, '').replace(/٫/g, '.')
    .replace(/sar|sr|ريال|ر\.س|﷼|₹|inr/gi, '')
    .replace(/[\s,\u00a0]/g, '');
  if (s === '' || s === '-' || s === '—') return null;
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : NaN;
}

const MAX = 999_999_999.99;
const amountError = (v: number | null, what: string) =>
  v == null ? null : Number.isNaN(v) ? `${what} must be a number` : v > MAX ? `${what} is too big` : null;

export interface PlanItem {
  kind: 'update' | 'create';
  /** Draft boxes this item came from: cleared once it is saved, marked when it fails. */
  boxes: string[];
  label: string;
  quotationId?: string;
  payload: Partial<CreateQuotationPayload>;
  routeId?: string;
  rowKey?: string;
  vehicleClass: string;
  /** Creating would leave this truck with a second price on the route. */
  clash?: Quotation[];
}

export interface Plan { items: PlanItem[]; errors: Record<string, string> }

/** The terms a new truck size on an existing route takes over from the route's other prices. */
function payloadLike(like: Quotation, customerId: string): Partial<CreateQuotationPayload> {
  const now = new Date();
  const stops = stopsOf(like);
  const basis = isMonthlyQuotation(like);
  return {
    customerId,
    line_type: like.line_type || like.rate_category || 'SINGLE_TRIP',
    operation_type: like.operation_type || like.billing_type || (basis ? 'MONTHLY' : 'EXTRA'),
    billing_type: like.operation_type || like.billing_type || (basis ? 'MONTHLY' : 'EXTRA'),
    pricing_basis: basis ? 'PER_MONTH' : 'PER_TRIP',
    // A truck size added to a 15-trips route runs 15 trips too, not the default 30.
    ...(basis && like.trips_per_truck_month ? { trips_per_truck_month: Number(like.trips_per_truck_month) } : {}),
    currency: like.currency,
    ...(like.valid_from && new Date(like.valid_from) > now ? { valid_from: like.valid_from } : {}),
    ...(like.valid_to && new Date(like.valid_to) > now ? { valid_to: like.valid_to } : {}),
    ...(stops.length
      ? { stops: stops.map(stopPayload) }
      : { origin_name: like.route_origin, destination_name: like.route_destination }),
  };
}

const stopPayload = (s: AnyStop, i: number) => ({ sequence: i + 1, leg_index: s.leg_index ?? 0, locationId: s.locationId ?? null, source_label: s.location?.name || s.source_label || null, stop_type: s.stop_type });
const goingOnly = (q: Quotation) => stopsOf(q).filter((s) => (s.leg_index ?? 0) === 0).map(stopPayload);

/** What saving the draft does, and which boxes stop it. */
export function planSave({ rows, draft, all, customerId, currency }: {
  rows: PriceRow[]; draft: Draft; all: Quotation[]; customerId: string; currency: string;
}): Plan {
  const items: PlanItem[] = [];
  const errors: Record<string, string> = {};

  for (const row of rows) {
    const quotes = [...row.cells.values()].flat();
    // Another trip type moves the whole route: every price on it, and the ones typed now.
    const tId = typeId(row.key);
    const wantType = normalizeCode(draft.cells[tId]);
    const newType = wantType && wantType !== lineCode(quotes[0]) ? wantType : null;
    if (newType) {
      const same = rows.find((r) => r !== row && r.monthly === row.monthly && r.lineType === lineTypeLabel(newType)
        && r.names.length === row.names.length && r.names.every((n, i) => norm(n) === norm(row.names[i]))
        && [...row.cells.keys()].some((vc) => r.cells.has(vc)));
      if (same) errors[tId] = `This route already has ${lineTypeLabel(newType)} prices. Change them there.`;
    }
    const mId = tripsId(row.key);
    const trips = row.monthly && mId in draft.cells ? parseTrips(draft.cells[mId]) : undefined;
    if (Number.isNaN(trips)) errors[mId] = TRIPS_ERROR;
    for (const q of quotes) {
      const rId = editId('rate', q.id);
      const pId = editId('pay', q.id);
      const payload: Partial<CreateQuotationPayload> = {};
      const boxes: string[] = [];
      if (rId in draft.cells) {
        const v = parseAmount(draft.cells[rId]);
        const bad = amountError(v, 'The price');
        if (bad) errors[rId] = bad;
        else if (!v) errors[rId] = 'Type a price, or press Esc to keep the old one';
        else if (v !== rateOf(q)) { payload.rate = v; boxes.push(rId); }
      }
      if (pId in draft.cells) {
        const v = parseAmount(draft.cells[pId]);
        const bad = amountError(v, 'Driver pay');
        if (bad) errors[pId] = bad;
        // '' clears it: the API reads null as "not sent".
        else if (v !== payOf(q)) { payload.driver_payout = v ?? ('' as unknown as null); boxes.push(pId); }
      }
      if (trips !== undefined && !errors[mId] && trips !== tripsOf([q])) { payload.trips_per_truck_month = trips; boxes.push(mId); }
      if (newType && !errors[tId]) {
        payload.line_type = newType;
        boxes.push(tId);
        // Only a round trip has a way back.
        if (newType !== 'ROUND_TRIP' && stopsOf(q).some((s) => s.leg_index === 1)) payload.stops = goingOnly(q);
      }
      if (boxes.length) items.push({ kind: 'update', rowKey: row.key, boxes, quotationId: q.id, vehicleClass: classOf(q), label: `${row.names.join(' → ')} · ${classOf(q)}`, payload });
    }

    // Empty boxes typed into: same route and terms, another truck.
    const like = [...quotes].sort((a, b) => Number(!!quotationOffLabel(a)) - Number(!!quotationOffLabel(b)) || addedAt(b) - addedAt(a))[0];
    const prefix = `rate+${row.key}+`;
    const payPrefix = `pay+${row.key}+`;
    const classes = new Set(Object.keys(draft.cells).flatMap((k) => (k.startsWith(prefix) ? [k.slice(prefix.length)] : k.startsWith(payPrefix) ? [k.slice(payPrefix.length)] : [])));
    for (const vc of classes) {
      const rId = newId('rate', row.key, vc);
      const pId = newId('pay', row.key, vc);
      const rate = parseAmount(draft.cells[rId]);
      const pay = parseAmount(draft.cells[pId]);
      const badRate = amountError(rate, 'The price');
      const badPay = amountError(pay, 'Driver pay');
      if (badRate) errors[rId] = badRate;
      if (badPay) errors[pId] = badPay;
      if (badRate || badPay || (rate == null && pay == null)) continue;
      if (!rate) { errors[rId] = 'Type the price too'; continue; }
      const stops = stopsOf(like);
      const place = (s: AnyStop): Place => ({ id: s.locationId, name: s.location?.name || s.source_label });
      const clash = findSameRates(all, {
        going: stops.length ? stops.filter((s) => (s.leg_index ?? 0) === 0).map(place) : row.names.map((name) => ({ name })),
        back: newType && newType !== 'ROUND_TRIP' ? [] : stops.filter((s) => s.leg_index === 1).map(place), lineType: newType ?? lineCode(like), monthly: row.monthly, vehicleClass: vc,
      });
      items.push({
        kind: 'create', rowKey: row.key, boxes: [rId, pId], vehicleClass: vc, label: `${row.names.join(' → ')} · ${vc}`,
        payload: {
          ...payloadLike(like, customerId),
          ...(newType ? { line_type: newType, ...(newType !== 'ROUND_TRIP' && stops.length ? { stops: goingOnly(like) } : {}) } : {}),
          ...(trips !== undefined && !errors[mId] ? { trips_per_truck_month: trips } : {}),
          vehicle_class: vc, source_vehicle_label: vc, rate, driver_payout: pay,
        },
        ...(clash.length ? { clash } : {}),
      });
    }
  }

  const seen = new Set<string>();
  for (const r of draft.routes) {
    const typed = Object.entries(r.prices).filter(([, p]) => (p.rate ?? '').trim() || (p.pay ?? '').trim());
    if (!routeTouched(r)) continue;
    const missing = (p: NewRoute['places'][number]) => !p.id && !p.copy;
    if (r.places.some(missing)) errors[`places@${r.id}`] = r.places.some((p) => missing(p) && p.text) ? 'Pick the saved place for the ones in red' : 'Pick every place on the route';
    if (Number.isNaN(parseTT(r.tt)) || (ttPlaces(r).back && Number.isNaN(parseTT(r.backTt)))) errors[`tt@${r.id}`] = 'Type the TT as hours: 1.75 or 1:45';
    const trips = r.monthly ? parseTrips(r.trips) : null;
    if (Number.isNaN(trips)) errors[tripsId(r.id)] = TRIPS_ERROR;
    if (!typed.length) { errors[`prices@${r.id}`] = 'Type at least one price'; continue; }
    const names = r.places.map((p) => p.name || p.text || '?');
    for (const [vc, p] of typed) {
      const rId = routeCellId('rate', r.id, vc);
      const pId = routeCellId('pay', r.id, vc);
      const rate = parseAmount(p.rate);
      const pay = parseAmount(p.pay);
      const badRate = amountError(rate, 'The price') ?? (!rate ? 'Type the price too' : null);
      const badPay = amountError(pay, 'Driver pay');
      if (badRate) errors[rId] = badRate;
      if (badPay) errors[pId] = badPay;
      if (badRate || badPay || errors[`places@${r.id}`] || errors[tripsId(r.id)]) continue;
      const lane = `${r.places.map((x) => x.id || norm(x.name)).join('>')}|${normalizeCode(r.lineType)}|${r.monthly}|${vc}`;
      if (seen.has(lane)) { errors[rId] = `This route has ${vc} twice`; continue; }
      seen.add(lane);
      const clash = findSameRates(all, { going: r.places, lineType: r.lineType, monthly: r.monthly, vehicleClass: vc });
      items.push({
        kind: 'create', boxes: [rId, pId], routeId: r.id, vehicleClass: vc, label: `${names.join(' → ')} · ${vc}`,
        payload: {
          customerId, vehicle_class: vc, source_vehicle_label: vc, rate: rate!, driver_payout: pay, currency,
          line_type: r.lineType, operation_type: r.monthly ? 'MONTHLY' : 'EXTRA', billing_type: r.monthly ? 'MONTHLY' : 'EXTRA',
          pricing_basis: r.monthly ? 'PER_MONTH' : 'PER_TRIP',
          ...(trips != null ? { trips_per_truck_month: trips } : {}),
          stops: r.places.map((x, i) => ({ sequence: i + 1, leg_index: 0, locationId: x.id || null, source_label: x.name || null, stop_type: i === 0 ? 'Pickup' : 'Dropoff' })),
        },
        ...(clash.length ? { clash } : {}),
      });
    }
  }
  return { items, errors };
}

/** "Replace the old price": change the newest existing quotation instead of adding a second one. */
export function replaceInstead(item: PlanItem): PlanItem {
  if (!item.clash?.length) return item;
  const { rate, driver_payout, trips_per_truck_month } = item.payload;
  return { ...item, kind: 'update', quotationId: item.clash[0].id, payload: { rate, ...(driver_payout != null ? { driver_payout } : {}), ...(trips_per_truck_month !== undefined ? { trips_per_truck_month } : {}) }, clash: undefined };
}

/** The draft without the boxes that were saved; a new route goes once all its prices are in. */
export function dropSaved(draft: Draft, saved: PlanItem[], unsaved: PlanItem[] = []): Draft {
  // A trip type belongs to every price on the route: it stays until all of them are saved.
  const still = new Set(unsaved.flatMap((i) => i.boxes));
  const gone = new Set(saved.flatMap((i) => i.boxes).filter((b) => !still.has(b)));
  return {
    cells: Object.fromEntries(Object.entries(draft.cells).filter(([k]) => !gone.has(k))),
    routes: draft.routes.flatMap((r) => {
      const mine = saved.filter((i) => i.routeId === r.id).map((i) => i.vehicleClass);
      if (!mine.length) return [r];
      const prices = Object.fromEntries(Object.entries(r.prices).filter(([vc, p]) => !mine.includes(vc) && ((p.rate ?? '').trim() || (p.pay ?? '').trim())));
      return Object.keys(prices).length ? [{ ...r, prices }] : [];
    }),
  };
}

/* ── Paste from Excel ───────────────────────────────────────────────────── */

export interface PastedRoute {
  places: string[];
  prices: Record<string, string>;
  /** Copied from another customer: its trip type, billing and the places' pins. */
  lineType?: string;
  monthly?: boolean;
  copies?: PlaceCopy[];
}

const squash = (v: string) => v.toLowerCase().replace(/[–—]/g, '-').replace(/tonnes?|tons|ton\b/g, 'ton').replace(/foot|feet|ft\b/g, 'feet').replace(/(\d)\s*t\b/g, '$1ton').replace(/[\s_.]/g, '').replace(/-(ton|feet)/, '$1');

/** A heading as a truck class ("10T", "40 ft", "3–4 Ton"), or null when it isn't one. */
export function truckClassOf(heading: string, known: string[]): string | null {
  const h = squash(heading);
  if (!h) return null;
  const hit = known.find((k) => squash(k) === h);
  if (hit) return hit;
  return /^\d+(-\d+)?(ton|feet)$/.test(h) ? normalizeCode(heading.trim().replace(/[–—]/g, '-').replace(/\s+/g, ' ')) : null;
}

const splitGrid = (text: string) => text.replace(/\r/g, '').split('\n').map((l) => l.split('\t').map((c) => c.replace(/^"|"$/g, '').trim()));

/** Only amounts (copied price cells): fill from the box that was clicked. Null when it holds words. */
export function pastedAmounts(text: string): string[][] | null {
  const grid = splitGrid(text);
  while (grid.length && grid[grid.length - 1].every((c) => !c)) grid.pop();
  return grid.length && grid.every((r) => r.every((c) => !Number.isNaN(parseAmount(c)))) ? grid : null;
}

/**
 * A rate sheet copied with its heading row: the truck sizes across, a route per row —
 * in one column ("Riyadh → Dammam") or one column per place (From, To).
 */
export function pastedRoutes(text: string, known: string[]): { routes: PastedRoute[]; classes: string[]; skipped: number } | { error: string } {
  const grid = splitGrid(text).filter((r) => r.some(Boolean));
  const headAt = grid.findIndex((r) => r.some((c) => truckClassOf(c, known)));
  if (headAt < 0) return { error: 'Copy the heading row too — the one with the truck sizes (5 TON, 10 TON…).' };
  const head = grid[headAt].map((c) => truckClassOf(c, known));
  const first = head.findIndex(Boolean);
  const ignore = /^(#|no\.?|s\.?\s*no\.?|sr\.?\s*no\.?|sl\.?\s*no\.?|km|distance|type|line type|remarks?|notes?|customer)$/i;
  const placeCols = grid[headAt].map((_, i) => i).filter((i) => i < first && !ignore.test(grid[headAt][i]));
  if (!placeCols.length) return { error: 'No route column found to the left of the truck sizes.' };
  const routes: PastedRoute[] = [];
  let skipped = 0;
  for (const r of grid.slice(headAt + 1)) {
    let places = placeCols.map((i) => r[i] ?? '').filter(Boolean);
    if (places.length === 1) places = places[0].split(/\s*(?:→|⇒|>+|-+>|\s[-–—]\s|\s+to\s+)\s*/i).map((p) => p.trim()).filter(Boolean);
    const prices: Record<string, string> = {};
    head.forEach((vc, i) => { if (vc && parseAmount(r[i]) != null) prices[vc] = r[i]; });
    if (places.length < 2 || !Object.keys(prices).length) { skipped++; continue; }
    routes.push({ places, prices });
  }
  if (!routes.length) return { error: 'No routes with prices found in what was pasted.' };
  return { routes, classes: head.filter((c): c is string => !!c), skipped };
}

let routeSeq = 0;
/** What a new route starts as: the operation and trip type picked in the filters above the table. */
export type RouteStart = Pick<NewRoute, 'lineType' | 'monthly'>;
export const routeTouched = (r: NewRoute) => r.places.some((p) => p.id || p.text || p.copy) || !!(r.tt ?? '').trim()
  || Object.values(r.prices).some((p) => (p.rate ?? '').trim() || (p.pay ?? '').trim());

export const blankRoute = (start?: RouteStart): NewRoute => ({ id: `new${Date.now().toString(36)}${++routeSeq}`, places: [{ id: '', name: '' }, { id: '', name: '' }], lineType: 'SINGLE_TRIP', monthly: false, prices: {}, ...start });

/**
 * Pasted routes into the draft: a route the customer already has gets its prices changed in place,
 * the others become new rows. Per trip, single trip unless the pasted route says otherwise.
 */
export function mergePasted(draft: Draft, pasted: PastedRoute[], rows: PriceRow[], places: Array<{ id: string; name: string; code?: string | null }>, onlyMissing = false) {
  const cells = { ...draft.cells };
  const routes = draft.routes.filter((r) => r.places.some((p) => p.id || p.text || p.copy) || Object.keys(r.prices).length);
  let changed = 0;
  let added = 0;
  let twoRates = 0;
  const find = (text: string) => places.find((p) => norm(p.name) === norm(text) || (!!p.code && norm(p.code) === norm(text)) || (!!p.code && norm(`${p.code} - ${p.name}`) === norm(text)));
  for (const p of pasted) {
    const found = p.places.map((text) => ({ text, place: find(text) }));
    const names = found.map((f) => norm(f.place?.name ?? f.text));
    const row = rows.find((r) => r.monthly === !!p.monthly && r.lineType === lineTypeLabel(p.lineType) && r.names.length === names.length && r.names.every((n, i) => norm(n) === names[i]));
    if (row) {
      for (const [vc, price] of Object.entries(p.prices)) {
        const list = row.cells.get(vc) ?? [];
        if (list.length && onlyMissing) continue;
        if (list.length > 1) { twoRates++; continue; }
        if (list.length === 1 && rateOf(list[0]) === parseAmount(price)) continue;
        cells[list.length ? editId('rate', list[0].id) : newId('rate', row.key, vc)] = price;
        changed++;
      }
      continue;
    }
    routes.push({
      ...blankRoute(),
      ...(p.lineType ? { lineType: p.lineType } : {}),
      monthly: !!p.monthly,
      places: found.map((f, i) => (f.place ? { id: f.place.id, name: f.place.name } : p.copies ? { id: '', name: f.text, copy: p.copies[i] } : { id: '', name: '', text: f.text })),
      prices: Object.fromEntries(Object.entries(p.prices).map(([vc, rate]) => [vc, { rate }])),
    });
    added++;
  }
  return { draft: { cells, routes }, changed, added, twoRates };
}

/** Something is typed in this route's boxes and not saved yet. */
export const rowInDraft = (row: PriceRow, cells: Draft['cells']) => {
  const own = new Set([typeId(row.key), tripsId(row.key), ...[...row.cells.values()].flat().flatMap((q) => [editId('rate', q.id), editId('pay', q.id)])]);
  return Object.keys(cells).some((k) => own.has(k) || k.startsWith(`rate+${row.key}+`) || k.startsWith(`pay+${row.key}+`));
};

/* ── Whole-customer helpers ─────────────────────────────────────────────── */

const bookable = (q: Quotation) => !['Off', 'Expired'].includes(quotationOffLabel(q) ?? '');

/** Every price up (or down) by a percentage, rounded, typed into the table to check before saving. */
export function changeAllPrices(draft: Draft, rows: PriceRow[], percent: number, roundTo: number): { draft: Draft; changed: number } {
  const cells = { ...draft.cells };
  let changed = 0;
  for (const q of rows.flatMap((r) => [...r.cells.values()].flat()).filter(bookable)) {
    const next = Math.round((rateOf(q) * (1 + percent / 100)) / roundTo) * roundTo;
    if (next <= 0 || next === rateOf(q)) continue;
    cells[editId('rate', q.id)] = String(Math.round(next * 100) / 100);
    changed++;
  }
  return { draft: { ...draft, cells }, changed };
}

/** Another customer's bookable prices as routes to put in this table. A return set stop by stop can't be shown here and is left out. */
export function routesOf(quotations: Quotation[]): { routes: PastedRoute[]; skipped: number } {
  const { rows } = buildPriceRows(quotations.filter(bookable));
  const routes: PastedRoute[] = [];
  let skipped = 0;
  for (const r of rows) {
    const q = [...r.cells.values()][0][0];
    const going = stopsOf(q).filter((s) => (s.leg_index ?? 0) === 0);
    if (going.length < 2 || quotationReturnNames(q).length) { skipped++; continue; }
    routes.push({
      places: going.map((s) => s.location?.name || s.source_label || ''),
      copies: going.map((s) => ({ lat: s.location?.lat ?? null, lng: s.location?.lng ?? null })),
      lineType: lineCode(q), monthly: r.monthly,
      // The newest price where a truck has two.
      prices: Object.fromEntries([...r.cells].filter(([vc]) => vc !== 'Other').map(([vc, list]) => [vc, String(rateOf([...list].sort((a, b) => addedAt(b) - addedAt(a))[0]))])),
    });
  }
  return { routes, skipped };
}
