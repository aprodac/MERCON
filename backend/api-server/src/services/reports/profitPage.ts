/**
 * The operator app's Profit page (owner, 29 Dec 2026: "super visual cues … easily understand"):
 *   overview — are we making money, against the period before, what to do, how complete the costs are
 *   ranking  — customers, trucks, routes, drivers: who earns, who loses, up or down
 *   detail   — one of them: 6 months, where the money goes, who / where, its worst and best trips
 *
 * Trip money is Trip profitability's (billing − driver pay − hired truck − costs on the trip); truck
 * money is Truck P&L's (that, plus fuel and workshop not on a trip, salary, depreciation, fixed costs).
 */
import { prisma } from '../../db';
import { fetchProfitTrips } from '../tripProfitability/loader';
import { marginPct, totals, tripCost, tripMargin, type ProfitTrip } from '../tripProfitability/engine';
import { buildFleetFinancials, buildVehicleFinancials, resolveRange } from '../vehicleFinancials/loader';
import { loadTransitDelayReport } from './transitDelayReport';
import { inlineImageLink } from '../inlineImages';
import { inRange, keyOf, monthlyProfit, monthsUpTo, previousPeriod, priceNeeded, profitActions, rankRows, type RankBy } from './profitInsights';

export interface PageQuery { startDate?: string; endDate?: string }
export type ProfitBy = RankBy | 'trucks';
export const PROFIT_BY: ProfitBy[] = ['customers', 'trucks', 'routes', 'drivers'];

const MONTHS = 6;
/** Enough for two years of trips; the 5,000 of the web list would cut a yearly comparison short. */
const TRIP_LIMIT = 25_000;
const LOSING_MONTHS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const r2 = (n: number) => Math.round(n * 100) / 100;

async function period(q: PageQuery) {
  const { today } = await resolveRange(prisma, {});
  const from = q.startDate ?? `${today.slice(0, 7)}-01`;
  const to = q.endDate && q.endDate >= from ? q.endDate : today > from ? today : from;
  return { now: { from, to }, before: previousPeriod(from, to), today };
}

const slim = (t: ProfitTrip) => ({
  id: t.id, ref: t.refId, day: t.day, customer: t.customer, lane: t.lane, vehicle: t.vehicle, driver: t.driver, hired: t.thirdParty,
  revenue: t.revenue, cost: r2(tripCost(t)), profit: tripMargin(t), margin_pct: marginPct(tripMargin(t), t.revenue),
});

/** Pictures for the rows: customer logo, truck photo, driver photo. */
async function images(by: ProfitBy, ids: string[]): Promise<Map<string, string | null>> {
  const where = { id: { in: ids.filter((i) => UUID.test(i)) } };
  if (by === 'customers') return new Map((await prisma.customer.findMany({ where, select: { id: true, logo_url: true } })).map((c) => [c.id, inlineImageLink('customer', c.id, c.logo_url)]));
  if (by === 'drivers') return new Map((await prisma.driver.findMany({ where, select: { id: true, avatar_url: true } })).map((d) => [d.id, inlineImageLink('driver', d.id, d.avatar_url)]));
  if (by === 'trucks') return new Map((await prisma.vehicle.findMany({ where, select: { id: true, image_url: true } })).map((v) => [v.id, inlineImageLink('vehicle', v.id, v.image_url)]));
  return new Map();
}

/** On time or late per trip in the period, from the daily delay report. */
async function lateByTrip(range: { from: string; to: string }): Promise<Map<string, boolean>> {
  // A trip that finished on the 1st may have left a few days before.
  const start = new Date(Date.parse(range.from) - 3 * 86_400_000).toISOString().slice(0, 10);
  const report = await loadTransitDelayReport({ startDate: start, endDate: range.to });
  const out = new Map<string, boolean>();
  for (const l of report.rows) if (l.status === 'late' || l.status === 'on_time') out.set(l.trip_id, (out.get(l.trip_id) ?? false) || l.status === 'late');
  return out;
}
const onTimePct = (trips: ProfitTrip[], late: Map<string, boolean>) => {
  const known = trips.filter((t) => late.has(t.id));
  return known.length ? Math.round((known.filter((t) => !late.get(t.id)).length / known.length) * 100) : null;
};

type Fleet = Awaited<ReturnType<typeof buildFleetFinancials>>;
/**
 * What is really kept: everything the trucks cost (Truck P&L), not only what sits on a trip. Trips
 * Truck P&L doesn't cover (hired, or no truck of ours) add their trip margin; salaries of drivers
 * with no truck and no trips come off too.
 */
function afterAllCosts(trips: ProfitTrip[], fleet: Fleet, fleetNet: number, idleSalary: number): number {
  const ours = new Set(fleet.vehicles.map((v) => v.vehicle_id));
  const outside = trips.filter((x) => x.thirdParty || !x.vehicleId || !ours.has(x.vehicleId)).reduce((s, x) => s + tripMargin(x), 0);
  return r2(fleetNet + outside - idleSalary);
}

export async function profitOverview(q: PageQuery) {
  const { now, before } = await period(q);
  const months = monthsUpTo(now.to, MONTHS);
  const since = [`${months[0]}-01`, before.from, now.from].sort()[0];
  // The last full months, for "this truck lost money three months running".
  const fullMonths = monthsUpTo(`${months[MONTHS - 1]}-01`, LOSING_MONTHS + 1).slice(0, LOSING_MONTHS);
  const lastFull = new Date(Date.parse(`${months[MONTHS - 1]}-01`) - 86_400_000).toISOString().slice(0, 10);
  const [{ trips, truncated }, fleet, fleetBefore, half, streak] = await Promise.all([
    fetchProfitTrips({ from: since, to: now.to }, prisma, TRIP_LIMIT),
    buildFleetFinancials({ from: now.from, to: now.to }, prisma, false),
    buildFleetFinancials({ from: before.from, to: before.to }, prisma, false),
    buildFleetFinancials({ from: `${months[0]}-01`, to: now.to }, prisma, false),
    buildFleetFinancials({ from: `${fullMonths[0]}-01`, to: lastFull }, prisma, false),
  ]);
  const cur = trips.filter((t) => inRange(t, now));
  const prev = trips.filter((t) => inRange(t, before));
  const t = totals(cur);
  const p = totals(prev);

  const afterAll = afterAllCosts(cur, fleet, fleet.summary.net_profit, fleet.summary.unallocated_salary);

  const losingTrucks = streak.vehicles
    .filter((v) => v.active && v.monthly.length === LOSING_MONTHS && v.monthly.every((m) => m < 0))
    .map((v) => ({ id: v.vehicle_id, plate: v.plate_number, months: LOSING_MONTHS, lost: -v.net_profit }));

  const own = cur.filter((x) => !x.thirdParty);
  const worked = fleet.vehicles.filter((v) => v.trips_count > 0);
  const drivers = new Set(own.map((x) => x.driverId).filter(Boolean));
  const tally = (rows: { id: string; name: string; margin: number }[]) => ({
    earning: rows.filter((r) => r.margin > 0).length, losing: rows.filter((r) => r.margin < 0).length,
    best: rows[0] && rows[0].margin > 0 ? { id: rows[0].id, name: rows[0].name, profit: rows[0].margin } : null,
    worst: rows.length > 1 ? { id: rows[rows.length - 1].id, name: rows[rows.length - 1].name, profit: rows[rows.length - 1].margin } : null,
  });
  const trucks = fleet.vehicles.filter((v) => v.active).map((v) => ({ id: v.vehicle_id, name: v.plate_number, margin: v.net_profit })).sort((a, b) => b.margin - a.margin);
  const priced = cur.filter((x) => x.revenue > 0.005);

  return {
    range: now, compared_with: before, truncated,
    summary: { ...snake(t), after_all_costs: afterAll, other_costs: r2(t.margin - afterAll) },
    previous: prev.length ? { profit: p.margin, revenue: p.revenue, margin_pct: p.marginPct, trips: p.trips, after_all_costs: afterAllCosts(prev, fleetBefore, fleetBefore.summary.net_profit, fleetBefore.summary.unallocated_salary) } : null,
    months: monthlyProfit(trips, months).map((m) => ({
      ...m,
      revenue: r2(trips.filter((x) => x.day.startsWith(m.month)).reduce((s, x) => s + x.revenue, 0)),
      after_all_costs: afterAllCosts(trips.filter((x) => x.day.startsWith(m.month)), half, half.monthly.find((x) => x.month === m.month)?.net_profit ?? 0,
        half.unallocated_salary.filter((u) => u.month === m.month).reduce((s, u) => s + u.amount, 0)),
    })),
    actions: profitActions({ now: cur, before: prev, losingTrucks }),
    groups: {
      customers: tally(rankRows(cur, [], 'customers')), trucks: tally(trucks), routes: tally(rankRows(cur, [], 'routes')), drivers: tally(rankRows(cur, [], 'drivers')),
      trips: { earning: priced.filter((x) => tripMargin(x) >= -0.005).length, losing: t.lossTrips },
    },
    // How complete the entries are: done of total. A gap here makes profit look better than it is.
    entered: [
      { key: 'price', done: priced.length, total: cur.length },
      { key: 'driver_pay', done: own.filter((x) => x.driverPay > 0).length, total: own.length },
      { key: 'fuel', done: worked.filter((v) => !v.flags.no_fuel).length, total: worked.length },
      { key: 'salary', done: Math.max(0, drivers.size - fleet.summary.flags.drivers_without_salary), total: drivers.size },
      { key: 'truck_costs', done: worked.filter((v) => !v.flags.no_cost_profile).length, total: worked.length },
    ],
  };
}

const snake = (t: ReturnType<typeof totals>) => ({
  trips: t.trips, revenue: t.revenue, driver_pay: t.driverPay, subcontract: t.subcontract, expenses: t.expenses, cost: t.cost,
  profit: t.margin, margin_pct: t.marginPct, loss_trips: t.lossTrips, unpriced_trips: t.unpricedTrips,
});

export interface RankedRow {
  id: string; name: string; image: string | null; trips: number; revenue: number; cost: number; profit: number; margin_pct: number | null;
  prev_profit: number | null; loss_trips: number; unpriced_trips: number; on_time_pct: number | null; sub: string | null;
  /** Costs nobody entered for this truck, so its profit reads too high. */
  missing: MissingCost[];
}
export type MissingCost = 'fuel' | 'truck_costs';
const missingOf = (f: { no_fuel: boolean; no_cost_profile: boolean }): MissingCost[] => [...(f.no_fuel ? ['fuel' as const] : []), ...(f.no_cost_profile ? ['truck_costs' as const] : [])];

export async function profitRanking(by: ProfitBy, q: PageQuery) {
  const { now, before } = await period(q);
  let rows: RankedRow[];
  if (by === 'trucks') {
    const [cur, prev] = await Promise.all([
      buildFleetFinancials({ from: now.from, to: now.to }, prisma, false),
      buildFleetFinancials({ from: before.from, to: before.to }, prisma, false),
    ]);
    const was = new Map(prev.vehicles.filter((v) => v.active).map((v) => [v.vehicle_id, v.net_profit]));
    rows = cur.vehicles.filter((v) => v.active).map((v) => ({
      id: v.vehicle_id, name: v.plate_number, image: null, trips: v.trips_count, revenue: v.revenue, cost: v.total_costs, profit: v.net_profit, margin_pct: v.margin_percent,
      prev_profit: was.get(v.vehicle_id) ?? null, loss_trips: 0, unpriced_trips: v.flags.missing_billing, on_time_pct: null, sub: v.driver?.name ?? null, missing: missingOf(v.flags),
    })).sort((a, b) => b.profit - a.profit);
  } else {
    const [{ trips }, late] = await Promise.all([
      fetchProfitTrips({ from: before.from < now.from ? before.from : now.from, to: now.to }, prisma, TRIP_LIMIT),
      by === 'customers' ? new Map<string, boolean>() : lateByTrip(now),
    ]);
    const cur = trips.filter((t) => inRange(t, now));
    const mine = new Map<string, ProfitTrip[]>();
    for (const t of cur) { const k = keyOf(t, by)?.[0]; if (k) mine.set(k, [...(mine.get(k) ?? []), t]); }
    rows = rankRows(cur, trips.filter((t) => inRange(t, before)), by).map((r) => ({
      id: r.id, name: r.name, image: null, trips: r.trips, revenue: r.revenue, cost: r.cost, profit: r.margin, margin_pct: r.marginPct,
      prev_profit: r.prevMargin, loss_trips: r.lossTrips, unpriced_trips: r.unpricedTrips, on_time_pct: onTimePct(mine.get(r.id) ?? [], late), sub: null, missing: [],
    }));
  }
  const pics = await images(by, rows.map((r) => r.id));
  for (const r of rows) r.image = pics.get(r.id) ?? null;
  return { by, range: now, compared_with: before, rows };
}

/** One customer, truck, route (its "A → B") or driver. null = nothing by that id. */
export async function profitDetail(by: ProfitBy, id: string, q: PageQuery) {
  if (by !== 'routes' && !UUID.test(id)) return null;
  const { now, before } = await period(q);
  const months = monthsUpTo(now.to, MONTHS);
  const since = [`${months[0]}-01`, before.from, now.from].sort()[0];
  const [{ trips: all }, pics, late] = await Promise.all([
    fetchProfitTrips({ from: since, to: now.to }, prisma, TRIP_LIMIT),
    images(by, [id]),
    lateByTrip(now),
  ]);
  const fleetPct = totals(all.filter((t) => inRange(t, now))).marginPct;
  const mine = all.filter((t) => keyOf(t, by)?.[0] === id);
  const cur = mine.filter((t) => inRange(t, now));
  const prev = mine.filter((t) => inRange(t, before));
  const t = totals(cur);

  let name = mine[0] ? keyOf(mine[0], by)![1] : null;
  let sub: string | null = null;
  let summary = { trips: t.trips, revenue: t.revenue, cost: t.cost, profit: t.margin, margin_pct: t.marginPct };
  let previous: number | null = prev.length ? totals(prev).margin : null;
  let trend = monthlyProfit(mine, months).map(({ month, profit }) => ({ month, profit }));
  let costs = [
    { key: 'driver_pay', label: 'Driver pay', value: t.driverPay },
    { key: 'hired', label: 'Hired trucks', value: t.subcontract },
    { key: 'trip_costs', label: 'Fuel & trip costs', value: t.expenses },
  ];
  let missing: MissingCost[] = [];
  let truck: { km: number; cost_per_km: number | null; profit_per_km: number | null; on_road: number } | null = null;

  if (by === 'trucks') {
    const [f, was, half] = await Promise.all([
      buildVehicleFinancials(id, { from: now.from, to: now.to }),
      buildVehicleFinancials(id, { from: before.from, to: before.to }, prisma, false),
      buildVehicleFinancials(id, { from: `${months[0]}-01`, to: now.to }, prisma, false),
    ]);
    if (!f) return null;
    const x = f.totals;
    name = f.vehicle.plate_number;
    sub = f.vehicle.driver?.name ?? null;
    summary = { trips: f.trips_count, revenue: x.revenue, cost: x.total_costs, profit: x.net_profit, margin_pct: x.margin_percent };
    previous = was && (was.trips_count > 0 || was.totals.direct_costs > 0) ? was.totals.net_profit : null;
    trend = months.map((month) => ({ month, profit: half?.monthly.find((m) => m.month === month)?.net_profit ?? 0 }));
    costs = [
      { key: 'driver_pay', label: 'Driver pay', value: x.driver_pay },
      { key: 'fuel', label: 'Fuel', value: x.fuel },
      { key: 'workshop', label: 'Workshop', value: x.maintenance },
      { key: 'tolls', label: 'Tolls & other', value: r2(x.tolls + x.other) },
      { key: 'salary', label: 'Salary', value: x.salary },
      { key: 'owning', label: 'Insurance & truck value', value: r2(x.depreciation + x.fixed_costs) },
    ];
    missing = missingOf(f.flags);
    truck = { km: f.distance_km, cost_per_km: f.cost_per_km, profit_per_km: f.distance_km > 0 ? r2(x.net_profit / f.distance_km) : null, on_road: x.contribution };
  }
  if (!name) {
    // Known, but no finished trip in the half year: still a page, not an error.
    if (by === 'customers') name = (await prisma.customer.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
    else if (by === 'drivers') { const d = await prisma.driver.findUnique({ where: { id }, select: { first_name: true, last_name: true } }); name = d ? `${d.first_name} ${d.last_name}`.trim() : null; }
    else if (by === 'routes') name = id;
    if (!name) return null;
  }

  const splitBy: ProfitBy = by === 'customers' || by === 'drivers' ? 'routes' : 'customers';
  const ranked = cur.filter((x) => x.revenue > 0.005).sort((a, b) => tripMargin(a) - tripMargin(b));
  const worst = ranked.slice(0, 5);
  const worstIds = new Set(worst.map((x) => x.id));
  return {
    by, id, name, sub, image: pics.get(id) ?? null, range: now, compared_with: before,
    summary, prev_profit: previous, fleet_pct: fleetPct,
    loss_trips: t.lossTrips, unpriced_trips: t.unpricedTrips, on_time_pct: onTimePct(cur, late),
    months: trend, costs: costs.filter((c) => c.value > 0), truck, missing,
    price: by === 'customers' || by === 'routes' ? priceNeeded(cur, fleetPct) : null,
    split: { by: splitBy, rows: rankRows(cur, [], splitBy as RankBy).slice(0, 8).map((r) => ({ id: r.id, name: r.name, trips: r.trips, profit: r.margin, margin_pct: r.marginPct })) },
    worst_trips: worst.map(slim),
    best_trips: ranked.filter((x) => !worstIds.has(x.id)).slice(-5).reverse().map(slim),
  };
}
