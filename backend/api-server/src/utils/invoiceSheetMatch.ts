/**
 * Matches the rows of a customer's confirmed Excel sheet to trips, so an invoice can be filled from
 * the sheet instead of typed. A row is found by its trip number, then its AWB, then by the day and
 * truck. Pure: the controller loads the candidate trips.
 */
export interface SheetRow {
  /** Row number in the Excel file, to point the operator back at it. */
  row: number;
  ref?: string | null;
  awb?: string | null;
  /** YYYY-MM-DD */
  date?: string | null;
  plate?: string | null;
  /** Price before VAT. */
  amount?: number | null;
  /** True when `amount` already includes the trip's extra charges (a "Total" column). */
  amount_is_total?: boolean;
}

export interface SheetTrip {
  id: string;
  ref_id: string | null;
  awb: string | null;
  /** The trip's day in the company's time zone. */
  date: string | null;
  plates: string[];
  route: string;
  status: string;
  customerId: string;
  /** Price without extra charges; 0 when none is set. */
  billing: number;
  charges: number;
  /** The issued invoice it is on. */
  invoiced_on: string | null;
  /** Another draft it is a line of. */
  draft_on: string | null;
  /** That draft's id, to open it. */
  draft_id?: string | null;
}

export type SheetMatchStatus =
  | 'ready' // on this customer, completed, same price
  | 'price' // billable, but the sheet's price is not the trip's (or the trip has none)
  | 'choose' // several trips fit
  | 'not_found'
  | 'repeated' // the same trip is on an earlier row
  | 'invoiced'
  | 'on_draft'
  | 'not_completed'
  | 'no_price' // no price on the trip or the sheet
  | 'other_customer';

export interface SheetMatch {
  row: number;
  status: SheetMatchStatus;
  trip: SheetTrip | null;
  /** The trip price the sheet asks for (extra charges taken off a total). */
  sheet_price: number | null;
  /** `choose`: the trips that fit. */
  options: SheetTrip[];
  /** `repeated`: the row that has it already. */
  first_row?: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** "TRP-0012 " and "trp 0012" are the same number. */
export const codeKey = (s: string | null | undefined): string => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const digits = (s: string) => s.replace(/\D/g, '');

/** The same truck: the whole plate, or its number when one side has only that ("3071" / "3071 ABC"). */
export function samePlate(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = codeKey(a), y = codeKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const dx = digits(x), dy = digits(y);
  return dx.length >= 3 && dx === dy && (x === dx || y === dy);
}

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** The trip price a row asks for, or null when it has no amount. */
export function sheetPrice(row: SheetRow, trip: SheetTrip): number | null {
  if (row.amount == null || !(row.amount > 0)) return null;
  return round2(row.amount_is_total ? row.amount - trip.charges : row.amount);
}

function find(row: SheetRow, trips: SheetTrip[]): SheetTrip[] {
  const ref = codeKey(row.ref);
  if (ref) {
    const hit = trips.filter((t) => codeKey(t.ref_id) === ref);
    if (hit.length) return hit;
  }
  /** Fewer of several: same truck, then same day, then same price; a step that leaves none is skipped. */
  const narrow = (list: SheetTrip[]) => {
    const steps: ((t: SheetTrip) => boolean)[] = [
      ...(row.plate ? [(t: SheetTrip) => t.plates.some((p) => samePlate(p, row.plate))] : []),
      ...(row.date ? [(t: SheetTrip) => t.date === row.date] : []),
      ...(row.amount ? [(t: SheetTrip) => Math.abs((sheetPrice(row, t) ?? -1) - t.billing) < 0.005] : []),
    ];
    let out = list;
    for (const keep of steps) {
      if (out.length < 2) break;
      const next = out.filter(keep);
      if (next.length) out = next;
    }
    return out;
  };
  // The customer's own job number is often the AWB, so a "ref" that is no trip number is tried as one
  for (const code of [codeKey(row.awb), ref]) {
    if (!code) continue;
    const hit = trips.filter((t) => codeKey(t.awb) === code);
    if (hit.length) return narrow(hit);
  }
  // A row that names a trip or AWB we don't have is not guessed at from its day and truck
  if (ref || codeKey(row.awb)) return [];
  if (row.date && row.plate) {
    const truck = trips.filter((t) => t.date && t.plates.some((p) => samePlate(p, row.plate)));
    const same = truck.filter((t) => t.date === row.date);
    if (same.length) return narrow(same);
    // Loaded around midnight: the sheet can have the day before or after. Never picked silently.
    return truck.filter((t) => Math.abs(dayNumber(t.date!) - dayNumber(row.date!)) === 1);
  }
  return [];
}

/** What can be done with one trip for this row. */
export function judge(row: SheetRow, trip: SheetTrip, customerId: string | null): { status: SheetMatchStatus; sheet_price: number | null } {
  const sheet_price = sheetPrice(row, trip);
  const status: SheetMatchStatus =
    customerId && trip.customerId !== customerId ? 'other_customer'
      : trip.invoiced_on || trip.status === 'Invoiced' ? 'invoiced'
        : trip.draft_on ? 'on_draft'
          : trip.status !== 'Completed' ? 'not_completed'
            : trip.billing <= 0 && !(sheet_price != null && sheet_price > 0) ? 'no_price'
              : sheet_price != null && sheet_price > 0 && Math.abs(sheet_price - trip.billing) >= 0.005 ? 'price'
                : 'ready';
  return { status, sheet_price };
}

export function matchSheet(rows: SheetRow[], trips: SheetTrip[], customerId: string | null): SheetMatch[] {
  const own = customerId ? trips.filter((t) => t.customerId === customerId) : trips;
  const taken = new Map<string, number>();
  const found = rows.map((row) => {
    const mine = find(row, own);
    return mine.length ? mine : customerId ? find({ ...row, date: null }, trips) : [];
  });
  // Certain rows first, so a day-and-truck row is only offered trips no other row has
  const out: SheetMatch[] = new Array(rows.length);
  const settle = (i: number, list: SheetTrip[]) => {
    const row = rows[i];
    if (list.length === 1 && !uncertain(row, list[0])) {
      const trip = list[0];
      const first_row = taken.get(trip.id);
      if (first_row !== undefined) out[i] = { row: row.row, status: 'repeated', trip, sheet_price: sheetPrice(row, trip), options: [], first_row };
      else {
        taken.set(trip.id, row.row);
        out[i] = { row: row.row, trip, options: [], ...judge(row, trip, customerId) };
      }
    } else out[i] = { row: row.row, status: list.length ? 'choose' : 'not_found', trip: null, sheet_price: null, options: list.slice(0, 6) };
  };
  const uncertain = (row: SheetRow, t: SheetTrip) => !codeKey(row.ref) && !codeKey(row.awb) && row.date !== t.date;
  found.forEach((list, i) => { if (list.length === 1) settle(i, list); });
  found.forEach((list, i) => {
    if (list.length === 1) return;
    const free = list.filter((t) => !taken.has(t.id));
    // The same truck, day and price twice (two local runs), and a row for each: which is which changes nothing
    const row = rows[i];
    const alike = free.length > 1 && !codeKey(row.ref) && !codeKey(row.awb) && row.amount != null
      && free.every((t) => t.date === row.date && t.charges === free[0].charges && Math.abs((sheetPrice(row, t) ?? -1) - t.billing) < 0.005);
    const same = (j: number) => !out[j] && rows[j].date === row.date && samePlate(rows[j].plate, row.plate) && rows[j].amount === row.amount;
    settle(i, alike && rows.filter((_r, j) => same(j)).length >= free.length ? free.slice(0, 1) : free);
  });
  return out;
}

/** Whose sheet it is: the customer most of its trip numbers and AWBs belong to. */
export function sheetCustomer(rows: SheetRow[], trips: SheetTrip[]): string | null {
  const refs = new Set(rows.flatMap((r) => [codeKey(r.ref), codeKey(r.awb)]).filter(Boolean));
  const count = new Map<string, number>();
  for (const t of trips) {
    if (refs.has(codeKey(t.ref_id)) || (t.awb && refs.has(codeKey(t.awb)))) count.set(t.customerId, (count.get(t.customerId) ?? 0) + 1);
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]);
  if (!top.length || (top[1] && top[1][1] === top[0][1])) return null;
  return top[0][0];
}
