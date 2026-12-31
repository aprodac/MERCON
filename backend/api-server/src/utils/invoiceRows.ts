/**
 * The rows an invoice prints for its trips, in the company's own wording and taken from the
 * quotation (owner, 31 Dec: "10 TON RIYADH TO AL BAHA (MONTHLY)", never the driver's
 * "Riyadh load 1 & offload 1 & load 2…"). Three styles:
 *  - TRIPS   (iMile): one row per quotation line, price per trip × trips done;
 *  - MONTHLY (JDL):   one row per truck, the quotation's full monthly price × 1, with its plate;
 *  - EACH:            one row per trip.
 * Every trip keeps its own stored line (that is what marks it billed); lines with the same row
 * print together. Pure functions; loading is in services/invoiceRows.ts.
 */
import { dutyStopName, tripDutyCategory, tripsPerTruckMonth } from '@mercon/shared-types';

export const INVOICE_STYLES = ['TRIPS', 'MONTHLY', 'EACH'] as const;
export type InvoiceStyle = (typeof INVOICE_STYLES)[number];
export const asInvoiceStyle = (v: unknown): InvoiceStyle | null => (INVOICE_STYLES.includes(v as InvoiceStyle) ? (v as InvoiceStyle) : null);

export interface RowStop { type: string; code: string | null; name: string | null }
export interface RowTrip {
  id: string;
  ref: string;
  awb: string | null;
  /** Loading day, YYYY-MM-DD in the company's timezone. */
  day: string | null;
  plate: string | null;
  size: string | null;
  operation: string | null;
  category: string | null;
  stops: RowStop[];
  /** The details a job-order line carries: such a trip always has a row of its own. */
  ownText?: string | null;
  quotation: {
    id: string; rate: number; basis: string | null; operation: string | null; category: string | null;
    size: string | null; trucks: number | null; tripsPerTruck: number | null; stops: RowStop[];
  } | null;
}
export interface RowItem { trip: RowTrip; rate: number; discount_pct: number; tax_rate: number }

/** Trucks and monthly price typed for one quotation's month, by group key. */
export type RowOptions = Record<string, { trucks?: number; price?: number }>;
/** What other invoices already bill of a quotation's month, by group key. */
export type Billed = Map<string, { amount: number; trips: number }>;

export interface RowGroup {
  key: string; label: string; month: string; trips: number;
  trucks: number; price: number;
  /** Already on other invoices for this month; taken off the monthly price. */
  billed: number;
  /** What this invoice bills for the group, before VAT and discount. */
  amount: number;
}
export interface PlannedLine {
  tripId: string; row_no: number; row_label: string; row_qty: number;
  rate: number; discount_pct: number; amount: number; tax_rate: number; tax_amount: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/* ───────── Wording ───────── */

const ARABIC = /[\u0600-\u06FF]/;

/** A stop's place, by code or by name; null for the driver's "Riyadh load 2" stops. */
export function placeOf(s: RowStop, by: 'code' | 'name'): string | null {
  if (s.type === 'Rest' || s.type === 'Refuel' || dutyStopName(s.name) || dutyStopName(s.code)) return null;
  const code = (s.code ?? '').trim();
  const name = (s.name ?? '').trim();
  // "RUH-2" is a second record of the same city
  const pick = by === 'code' ? code.replace(/-\d+$/, '') || name : name || code.replace(/-\d+$/, '');
  return pick || null;
}

function places(stops: RowStop[], by: 'code' | 'name'): string[] {
  const out = stops.map((s) => placeOf(s, by)).filter((p): p is string => !!p);
  if (out.length) return out;
  // Only the driver's stops: their city, in Latin letters when one is
  const cities = stops.map((s) => dutyStopName(s.name)?.place ?? dutyStopName(s.code)?.place).filter((p): p is string => !!p);
  const city = cities.find((c) => !ARABIC.test(c)) ?? cities[0];
  return city ? [city] : [];
}

/** Only when it says so: a trip with no billing type is not called monthly on an invoice. */
export const isMonthly = (t: Pick<RowTrip, 'operation' | 'quotation'>) => /month/i.test(t.operation?.trim() || t.quotation?.operation || '');

/** "10 TON RIYADH TO AL BAHAH (MONTHLY)", "10 TON RUH TO RUH LOCAL 10HRS (MONTHLY)"; null when no place is known. */
export function rowLabel(t: RowTrip, by: 'code' | 'name' = 'code'): string | null {
  const booked = t.quotation ? places(t.quotation.stops, by) : [];
  const list = booked.length >= 2 ? booked : places(t.stops, by);
  const duty = tripDutyCategory(t.category, t.quotation?.category);
  if (!list.length || (list.length < 2 && !duty)) return null;
  const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();
  const from = list[0];
  const between = list.slice(1).filter((p, i, all) => !same(p, from) && all.findIndex((x) => same(x, p)) === i);
  const plain = (t.quotation?.size || t.size || '').trim();
  // Their monthly sheet writes "03 TON"
  const size = by === 'code' ? plain.replace(/^(\d)(?= ?TON)/i, '0$1') : plain;
  const monthly = isMonthly(t);
  const local = !between.length && duty ? ` LOCAL ${/12/.test(duty) ? '12' : '10'}HRS` : '';
  const back = (list.length > 2 && same(list[list.length - 1], from)) || !between.length || /round/i.test(t.category || t.quotation?.category || '');
  const round = !monthly && !local && back ? ' (ROUND TRIP)' : '';
  return `${size ? `${size} ` : ''}${from} TO ${between.length ? between.join(' & ') : from}${local}${round}${monthly ? ' (MONTHLY)' : ''}`.toUpperCase();
}

/** Several rows of one lane, as on their sheets: "(MONTHLY-2)" by trip, "(MONTHLY) 2" by month. */
const numbered = (label: string, n: number, of: number, style: InvoiceStyle) =>
  of < 2 ? label : style === 'TRIPS' && label.endsWith('(MONTHLY)') ? label.replace(/\(MONTHLY\)$/, `(MONTHLY-${n})`) : `${label} ${n}`;

/** Their sheets list rows by route, not by truck size. */
const route = (label: string) => label.replace(/^[\d\s-]+TON\s+/i, '');

/* ───────── Pricing ───────── */

/** The quotation's price for one truck for a month. */
export function monthlyPrice(q: NonNullable<RowTrip['quotation']>, perTrip: number): number {
  const perMonth = String(q.basis ?? '').toUpperCase().replace(/\s+/g, '_') === 'PER_MONTH';
  // Some monthly quotations were saved as "per trip" with the month's price (11,610 billed at 387 a trip)
  if (perMonth || q.rate >= perTrip * 5) return round2(q.rate);
  return round2(perTrip * tripsPerTruckMonth({ trips_per_truck_month: q.tripsPerTruck }));
}

/** Splits `total` over `n` parts that add up exactly. */
export function split(total: number, n: number): number[] {
  let done = 0;
  return Array.from({ length: n }, (_, i) => {
    const upTo = round2((total * (i + 1)) / n);
    const part = round2(upTo - done);
    done = upTo;
    return part;
  });
}

/**
 * The trips of one lane over its trucks. A truck is a plate; a replacement plate's trips join the
 * truck with the fewest, so lending a truck for a day never adds a truck to the bill.
 */
function overTrucks(items: RowItem[], trucks: number): RowItem[][] {
  const n = Math.min(Math.max(1, trucks), items.length);
  if (n === 1) return [items];
  const byPlate = new Map<string, RowItem[]>();
  items.forEach((i) => byPlate.set(i.trip.plate ?? '', [...(byPlate.get(i.trip.plate ?? '') ?? []), i]));
  const lists = [...byPlate.entries()].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([, l]) => l);
  const rows = lists.slice(0, n);
  const smallest = () => rows.reduce((a, b) => (b.length < a.length ? b : a));
  lists.slice(n).forEach((l) => l.forEach((i) => smallest().push(i)));
  while (rows.length < n) {
    const big = rows.reduce((a, b) => (b.length > a.length ? b : a));
    rows.push(big.splice(Math.ceil(big.length / 2)));
  }
  return rows;
}

const byDay = (a: RowItem, b: RowItem) => (a.trip.day ?? '9').localeCompare(b.trip.day ?? '9') || a.trip.ref.localeCompare(b.trip.ref);
export const mostUsed = (values: (string | null)[]): string | null => {
  const m = new Map<string, number>();
  values.forEach((v) => v && m.set(v, (m.get(v) ?? 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
};

/** A quotation's month: monthly work is priced and split per truck by this key. */
export const contractKey = (t: Pick<RowTrip, 'quotation' | 'day' | 'operation'>): string | null =>
  t.quotation && t.day && isMonthly(t) ? `${t.quotation.id}|${t.day.slice(0, 7)}` : null;

/** The style when nothing was chosen: a row per quotation, or per trip when the trips carry AWB numbers. */
export const autoStyle = (trips: { awb: string | null }[]): InvoiceStyle => (trips.some((t) => t.awb) ? 'EACH' : 'TRIPS');

/** Puts every trip on a row and prices it. */
export function planRows(items: RowItem[], style: InvoiceStyle, options: RowOptions = {}, billed: Billed = new Map()): { lines: PlannedLine[]; groups: RowGroup[] } {
  const lines: PlannedLine[] = [];
  const groups: RowGroup[] = [];
  const by = style === 'TRIPS' ? 'name' : 'code';
  const text = (t: RowTrip) => t.ownText || rowLabel(t, by) || `FREIGHT SERVICE: TRIP ${t.ref}${t.size ? ` (${t.size.toUpperCase()})` : ''}`;
  let row = 0;

  /** One printed row: `gross` replaces the trips' own prices (the monthly price). */
  const put = (list: RowItem[], label: string, qty: number, gross?: number) => {
    row += 1;
    const shares = gross === undefined ? null : split(gross, list.length);
    let net = 0;
    let taxed = 0;
    list.forEach((i, k) => {
      const rate = shares ? shares[k] : i.rate;
      const amount = round2(rate * (1 - i.discount_pct / 100));
      net = round2(net + amount);
      // VAT is worked out on the row, so the printed row is exactly net × rate
      const upTo = round2((net * i.tax_rate) / 100);
      lines.push({ tripId: i.trip.id, row_no: row, row_label: label, row_qty: qty, rate, discount_pct: i.discount_pct, amount, tax_rate: i.tax_rate, tax_amount: round2(upTo - taxed) });
      taxed = upTo;
    });
  };

  const sorted = [...items].sort(byDay);
  if (style === 'EACH') {
    sorted.forEach((i) => put([i], text(i.trip), 1));
    return { lines, groups };
  }

  const lanes = new Map<string, { label: string; month: string; key: string | null; items: RowItem[] }>();
  for (const i of sorted) {
    const label = text(i.trip);
    const month = i.trip.day?.slice(0, 7) ?? '';
    const key = contractKey(i.trip);
    // Rows never mix VAT rates or discounts; per-trip rows never mix prices either
    const money = `${i.tax_rate}|${i.discount_pct}`;
    const id = i.trip.ownText ? `own|${i.trip.id}` : style === 'MONTHLY' && key ? `${key}|${money}` : `${month}|${label}|${i.rate}|${money}`;
    const lane = lanes.get(id) ?? { label, month, key: i.trip.ownText ? null : key, items: [] };
    lane.items.push(i);
    // Trips of the same wording and price with no quotation linked join the ones that have it
    if (!i.trip.ownText) lane.key ??= key;
    lanes.set(id, lane);
  }

  // Month by month, monthly work first, then by lane
  const ordered = [...lanes.values()].sort((a, b) => a.month.localeCompare(b.month) || Number(!a.key) - Number(!b.key) || route(a.label).localeCompare(route(b.label)) || a.label.localeCompare(b.label));
  const usedKeys = new Set<string>();
  for (const lane of ordered) {
    const { key, label } = lane;
    if (!key) { put(lane.items, label, lane.items.length); continue; }
    const q = lane.items.find((i) => contractKey(i.trip) === key)!.trip.quotation!;
    const o = options[key] ?? {};
    const before = billed.get(key) ?? { amount: 0, trips: 0 };
    const perTruck = tripsPerTruckMonth({ trips_per_truck_month: q.tripsPerTruck });
    // By month, all of the quotation's trips count, also those on a row with another VAT rate
    const month = style === 'MONTHLY' ? items.filter((i) => contractKey(i.trip) === key).length : 0;
    const count = Math.max(lane.items.length, month) + (style === 'MONTHLY' ? before.trips : 0);
    const trucks = o.trucks ?? (q.trucks && q.trucks > 0 ? q.trucks : Math.max(1, Math.round(count / perTruck)));
    // Quoted at 15 trips a truck, two trucks take turns on one daily lane: that lane is one row
    // (JDL 200: RUH TO MED & YNB, 2 × 26,055 = 52,110)
    const team = Math.max(1, Math.round(30 / perTruck));
    const rowCount = Math.ceil(trucks / team);
    const rows = overTrucks(lane.items, rowCount);
    if (style === 'TRIPS') {
      rows.forEach((r, n) => put(r, numbered(label, n + 1, rows.length, style), r.length));
      continue;
    }
    const price = o.price ?? monthlyPrice(q, Math.max(...lane.items.map((i) => i.rate)));
    // The month's price is charged once, also when its trips have different VAT rates or discounts
    const first = !usedKeys.has(key);
    usedKeys.add(key);
    const amount = first ? Math.max(0, round2(trucks * price - before.amount)) : 0;
    if (first) groups.push({ key, label, month: lane.month, trips: Math.max(lane.items.length, month), trucks, price, billed: before.amount, amount });
    // Part of the month is billed already, or fewer trips than trucks: one row with what is left
    if (rows.length !== rowCount || before.amount > 0 || !first) put(lane.items, label, 1, amount);
    else rows.forEach((r, n) => put(r, numbered(label, n + 1, rows.length, style), 1, round2(price * Math.min(team, trucks - n * team))));
  }
  return { lines, groups };
}

/* ───────── What is printed ───────── */

export interface StoredRowLine {
  tripId: string | null; tripChargeId?: string | null; description: string; quantity: number; rate: number; discount_pct: number;
  amount: number; tax_rate: number; tax_amount: number;
  row_no: number | null; row_label: string | null; row_qty: number | null; trip: RowTrip | null;
}
export interface PrintedRow {
  /** YYYY-MM-DD */
  day: string | null; description: string; awb: string | null;
  rate: number; quantity: number; amount: number; taxRate: number; taxAmount: number;
  /** An extra charge of a trip, on its own row. */
  charge: boolean;
  trips: { id: string; ref: string; day: string | null }[];
}

const lastOfMonth = (month: string) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

/** Quantity and price that multiply to the net; one unit when they can't (discounts, odd cents). */
export function qtyRate(net: number, qty: number) {
  const rate = round2(net / (qty || 1));
  return qty > 0 && Math.abs(round2(rate * qty) - net) < 0.005 ? { quantity: qty, rate } : { quantity: 1, rate: net };
}

/**
 * The invoice's rows as printed and as sent to ZATCA. Totals are always those of the stored lines.
 * `frozen`: ZATCA already has this invoice line by line, so it stays line by line.
 */
export function printedRows(lines: StoredRowLine[], style: InvoiceStyle | null, frozen = false): { rows: PrintedRow[]; period: { from: string; to: string } | null } {
  let list = lines;
  const freight = (l: StoredRowLine) => !!l.trip && !l.tripChargeId;
  // Older invoices have no rows stored: work them out, keeping their amounts
  if (!frozen && lines.some(freight) && !lines.some((l) => l.row_no != null)) {
    const own = lines.filter(freight);
    const st = style === 'EACH' ? 'EACH' : autoStyle(own.map((l) => l.trip!));
    const plan = new Map(planRows(own.map((l) => ({ trip: l.trip!, rate: l.rate, discount_pct: l.discount_pct, tax_rate: l.tax_rate })), st).lines.map((p) => [p.tripId, p]));
    list = lines.map((l) => { const p = freight(l) ? plan.get(l.tripId!) : undefined; return p ? { ...l, row_no: p.row_no, row_label: p.row_label, row_qty: p.row_qty } : l; });
  }

  // Monthly work billed for a whole month reads "01 … to 31 …", as on their invoices; so does a monthly price
  const monthDays = new Map<string, string[]>();
  list.forEach((l) => { if (l.trip?.day && contractKey(l.trip)) { const m = l.trip.day.slice(0, 7); monthDays.set(m, [...(monthDays.get(m) ?? []), l.trip.day.slice(8)]); } });
  const whole = (l: StoredRowLine) => {
    if (!l.trip?.day || l.tripChargeId || !contractKey(l.trip)) return false;
    if (style === 'MONTHLY') return true;
    const days = [...monthDays.get(l.trip.day.slice(0, 7))!].sort();
    return l.row_no != null && style !== 'EACH' && days[0] <= '03' && days[days.length - 1] >= '28';
  };

  const byRow = new Map<string, StoredRowLine[]>();
  list.forEach((l, i) => {
    const key = l.row_no != null && !l.tripChargeId ? `r${l.row_no}` : `l${i}`;
    byRow.set(key, [...(byRow.get(key) ?? []), l]);
  });
  const rows = [...byRow.values()].map((ls, order) => {
    const l = ls[0];
    const net = round2(ls.reduce((s, x) => s + x.amount, 0));
    const taxAmount = round2(ls.reduce((s, x) => s + x.tax_amount, 0));
    const days = ls.map((x) => x.trip?.day).filter((d): d is string => !!d).sort();
    const grouped = l.row_no != null && !l.tripChargeId;
    const wholeMonth = style === 'MONTHLY' && grouped && !!l.trip && !!contractKey(l.trip);
    const awbs = [...new Set(ls.map((x) => x.trip?.awb).filter((a): a is string => !!a))];
    const row: PrintedRow = {
      day: grouped && ls.every(whole) ? `${days[0].slice(0, 7)}-01` : days[0] ?? null,
      description: grouped ? l.row_label ?? l.description : l.description,
      awb: awbs.length ? (awbs.length === 1 ? awbs[0] : null) : wholeMonth ? mostUsed(ls.map((x) => x.trip!.plate)) : null,
      ...(grouped ? qtyRate(net, l.row_qty ?? ls.length) : l.discount_pct > 0 ? qtyRate(net, l.quantity) : { quantity: l.quantity, rate: l.rate }),
      amount: net, taxRate: l.tax_rate, taxAmount,
      charge: !!l.tripChargeId,
      trips: ls.flatMap((x) => (x.trip ? [{ id: x.trip.id, ref: x.trip.ref, day: x.trip.day }] : [])).sort((a, b) => (a.day ?? '').localeCompare(b.day ?? '')),
    };
    // Trips in row order, their extra charges after the trips, lines typed by hand last
    const rank = grouped ? 0 : l.tripId ? (l.tripChargeId ? 1 : 0) : 2;
    return { row, rank, no: grouped ? l.row_no! : 0, day: grouped ? '' : days[0] ?? '', order };
  });
  rows.sort((a, b) => a.rank - b.rank || a.no - b.no || a.day.localeCompare(b.day) || a.order - b.order);

  const all = list.filter((l) => l.trip?.day);
  const from = all.map((l) => (whole(l) ? `${l.trip!.day!.slice(0, 7)}-01` : l.trip!.day!)).sort()[0];
  const to = all.map((l) => (whole(l) ? lastOfMonth(l.trip!.day!.slice(0, 7)) : l.trip!.day!)).sort().pop();
  return { rows: rows.map((r) => r.row), period: from && to && from !== to ? { from, to } : null };
}
