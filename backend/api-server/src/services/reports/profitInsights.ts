/**
 * The operator app's Profit page — the pure part: which period to compare with, ranking rows with
 * what they earned before, the price a customer or route would need, and the "what to do" list.
 * No database here (see ./profitPage.ts) and no new arithmetic for a trip: that stays in
 * services/tripProfitability/engine.
 */
import { totals, tripMargin, type ProfitTrip, type Totals } from '../tripProfitability/engine';

const DAY_MS = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dayOf = (s: string) => new Date(`${s}T00:00:00Z`);
const lastOfMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** The same day n months earlier, on that month's last day when it is shorter. */
function backMonths(day: string, n: number): string {
  const d = dayOf(day);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() - n;
  const target = new Date(Date.UTC(y, m, 1));
  target.setUTCDate(Math.min(d.getUTCDate(), lastOfMonth(target.getUTCFullYear(), target.getUTCMonth())));
  return ymd(target);
}

/**
 * The period a report is compared with. From the 1st of a month: the same days of the month(s)
 * before (1–20 Dec → 1–20 Nov; all of Feb → all of Jan; 1 Oct–20 Dec → 1 Jul–20 Sep). Any other
 * range: the same number of days just before it.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  if (from.endsWith('-01')) {
    const a = dayOf(from);
    const b = dayOf(to);
    const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1;
    const wholeMonth = b.getUTCDate() === lastOfMonth(b.getUTCFullYear(), b.getUTCMonth());
    // A whole month compares with a whole month, whatever their lengths.
    const prevTo = wholeMonth ? ymd(new Date(a.getTime() - DAY_MS)) : backMonths(to, months);
    return { from: backMonths(from, months), to: prevTo };
  }
  const len = Math.round((dayOf(to).getTime() - dayOf(from).getTime()) / DAY_MS) + 1;
  const prevTo = new Date(dayOf(from).getTime() - DAY_MS);
  return { from: ymd(new Date(prevTo.getTime() - (len - 1) * DAY_MS)), to: ymd(prevTo) };
}

/** The n calendar months ending with `to`'s, oldest first ("2026-07" … "2026-12"). */
export function monthsUpTo(to: string, n: number): string[] {
  const d = dayOf(to);
  return Array.from({ length: n }, (_, i) => ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (n - 1 - i), 1))).slice(0, 7));
}

export const inRange = (t: ProfitTrip, r: { from: string; to: string }) => t.day >= r.from && t.day <= r.to;

export function monthlyProfit(trips: ProfitTrip[], months: string[]): { month: string; profit: number; trips: number }[] {
  const by = new Map(months.map((m) => [m, { profit: 0, trips: 0 }]));
  for (const t of trips) {
    const b = by.get(t.day.slice(0, 7));
    if (b) { b.profit += tripMargin(t); b.trips += 1; }
  }
  return months.map((month) => ({ month, profit: r2(by.get(month)!.profit), trips: by.get(month)!.trips }));
}

export type RankBy = 'customers' | 'routes' | 'drivers';
export interface RankRow extends Totals { id: string; name: string; prevMargin: number | null }

/** null = the trip does not belong in this list (a hired truck's driver is not ours). */
export const keyOf = (t: ProfitTrip, by: RankBy | 'trucks'): [string, string] | null =>
  by === 'customers' ? [t.customerId, t.customer]
    : by === 'routes' ? [t.lane, t.lane]
      : by === 'drivers' ? (t.thirdParty || !t.driverId ? null : [t.driverId, t.driver ?? 'Driver'])
        : t.thirdParty || !t.vehicleId ? null : [t.vehicleId, t.vehicle ?? 'Truck'];

function group(trips: ProfitTrip[], by: RankBy) {
  const m = new Map<string, { name: string; trips: ProfitTrip[] }>();
  for (const t of trips) {
    const k = keyOf(t, by);
    if (!k) continue;
    const g = m.get(k[0]) ?? { name: k[1], trips: [] };
    g.trips.push(t);
    m.set(k[0], g);
  }
  return m;
}

/** Most profit first, each with what it made in the period before (null = it had no trips then). */
export function rankRows(now: ProfitTrip[], before: ProfitTrip[], by: RankBy): RankRow[] {
  const prev = group(before, by);
  return [...group(now, by).entries()]
    .map(([id, g]) => ({ id, name: g.name, ...totals(g.trips), prevMargin: prev.has(id) ? totals(prev.get(id)!.trips).margin : null }))
    .sort((a, b) => b.margin - a.margin);
}

/**
 * What a priced trip would have to bill, on average, to keep `targetPct` of its price. Trips with no
 * price are left out: their cost would push the answer up and they are already asked for by name.
 */
export function priceNeeded(trips: ProfitTrip[], targetPct: number | null) {
  const priced = totals(trips.filter((t) => t.revenue > 0.005));
  if (!priced.trips || targetPct == null || targetPct <= 0 || targetPct >= 95 || priced.cost <= 0) return null;
  const now = priced.revenue / priced.trips;
  const needed = priced.cost / priced.trips / (1 - targetPct / 100);
  if (needed <= now * 1.01) return null;
  return { target_pct: targetPct, now: r2(now), needed: r2(needed), raise: r2(needed - now), trips: priced.trips };
}

export type ActionKind = 'loss_trips' | 'unpriced' | 'route_price' | 'truck_losing' | 'customer_drop';
export interface ProfitAction {
  kind: ActionKind;
  /** The row to open (route, truck or customer). */
  id?: string;
  name?: string;
  count?: number;
  /** SAR lost, dropped, or to add per trip. */
  amount?: number;
  pct?: number | null;
  fleet_pct?: number | null;
}

/** Under this many trips a route's margin says little. */
const MIN_ROUTE_TRIPS = 3;

export function profitActions(input: {
  now: ProfitTrip[];
  before: ProfitTrip[];
  /** Trucks with a net loss in every one of the last full months. */
  losingTrucks: { id: string; plate: string; months: number; lost: number }[];
}): ProfitAction[] {
  const { now, before, losingTrucks } = input;
  const all = totals(now);
  const out: ProfitAction[] = [];
  // With no costs entered every margin is 100%: comparing them would be noise.
  const costsKnown = all.cost > 0;

  if (all.lossTrips) {
    const lost = now.filter((t) => t.revenue > 0.005 && tripMargin(t) < -0.005).reduce((s, t) => s - tripMargin(t), 0);
    out.push({ kind: 'loss_trips', count: all.lossTrips, amount: r2(lost) });
  }
  if (costsKnown && all.marginPct != null) {
    const weak = [...group(now, 'routes').entries()]
      .map(([id, g]) => ({ id, g, t: totals(g.trips), price: priceNeeded(g.trips, all.marginPct) }))
      .filter((r) => r.price && r.t.trips >= MIN_ROUTE_TRIPS && r.t.marginPct != null && r.t.marginPct <= all.marginPct! - 8)
      .sort((a, b) => b.price!.raise * b.price!.trips - a.price!.raise * a.price!.trips)
      .slice(0, 2);
    for (const r of weak) out.push({ kind: 'route_price', id: r.id, name: r.g.name, amount: r.price!.raise, pct: r.t.marginPct, fleet_pct: all.marginPct, count: r.t.trips });
  }
  for (const t of [...losingTrucks].sort((a, b) => b.lost - a.lost).slice(0, 2)) {
    out.push({ kind: 'truck_losing', id: t.id, name: t.plate, count: t.months, amount: r2(t.lost) });
  }
  // Customers who used to bring profit and now bring much less, or stopped altogether.
  const nowBy = group(now, 'customers');
  const drops = [...group(before, 'customers').entries()]
    .map(([id, g]) => {
      const was = totals(g.trips).margin;
      const is = nowBy.has(id) ? totals(nowBy.get(id)!.trips).margin : 0;
      return { id, name: g.name, was, drop: was - is };
    })
    .filter((d) => d.was > 0 && d.drop / d.was >= 0.3 && d.drop >= Math.max(500, Math.abs(totals(before).margin) * 0.03))
    .sort((a, b) => b.drop - a.drop);
  if (drops[0]) out.push({ kind: 'customer_drop', id: drops[0].id, name: drops[0].name, amount: r2(drops[0].drop), pct: Math.round((drops[0].drop / drops[0].was) * 100) });
  // Most riyals first (a route's are per trip): the page shows the top three.
  const riyals = (a: ProfitAction) => (a.amount ?? 0) * (a.kind === 'route_price' ? a.count ?? 1 : 1);
  out.sort((a, b) => riyals(b) - riyals(a));
  if (all.unpricedTrips) out.push({ kind: 'unpriced', count: all.unpricedTrips });
  return out;
}
