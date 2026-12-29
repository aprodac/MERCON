/**
 * Profit reports for the operator app (owner, 17 Nov): per customer, per truck, and per route with
 * its on-time %. No new arithmetic — each reuses the figure the web already shows:
 *
 *  - Customer and route: Trip profitability (services/tripProfitability) — earned trips, billing
 *    minus driver pay, subcontractor and the expenses charged to them (fuel, tolls…).
 *  - Truck: Truck P&L (services/vehicleFinancials) — the same plus maintenance, salary share,
 *    depreciation and fixed costs; km from the trips' GPS paths.
 *  - Route on-time: the daily delay report's legs (services/reports/transitDelayReport), matched to
 *    the profit trips by trip id.
 */
import { prisma } from '../../db';
import { fetchProfitTrips, loadTripProfitability } from '../tripProfitability/loader';
import { tripCost, tripMargin, marginPct } from '../tripProfitability/engine';
import { rankRows } from './profitInsights';
import { buildFleetFinancials } from '../vehicleFinancials/loader';
import { loadTransitDelayReport } from './transitDelayReport';
import { inlineImageLink } from '../inlineImages';

export interface ProfitQuery { startDate?: string; endDate?: string }

const r2 = (n: number) => Math.round(n * 100) / 100;
const pctOf = (part: number, whole: number) => (whole > 0.005 ? Math.round((part / whole) * 1000) / 10 : null);

async function allTrips(q: ProfitQuery) {
  const first = await loadTripProfitability({ from: q.startDate, to: q.endDate, group: 'trip', per_page: '200', page: '1', sort: 'date', dir: 'desc' });
  const rows = [...first.rows] as any[];
  const pages = Math.ceil(first.meta.total / 200);
  for (let p = 2; p <= pages && p <= 25; p++) {
    const next = await loadTripProfitability({ from: q.startDate, to: q.endDate, group: 'trip', per_page: '200', page: String(p), sort: 'date', dir: 'desc' });
    rows.push(...(next.rows as any[]));
  }
  return { summary: first.summary, rows };
}

export interface CustomerProfit {
  id: string; name: string; logo: string | null;
  trips: number; revenue: number; driver_pay: number; subcontract: number; expenses: number; cost: number; margin: number;
  margin_pct: number | null; share_pct: number | null; loss_trips: number; unpriced_trips: number;
}

export async function customerProfit(q: ProfitQuery) {
  const data = await loadTripProfitability({ from: q.startDate, to: q.endDate, group: 'customer', per_page: '200', sort: 'margin', dir: 'desc' });
  const ids = (data.rows as any[]).map((r) => r.key).filter(Boolean);
  const logos = new Map((await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, logo_url: true } })).map((c) => [c.id, inlineImageLink('customer', c.id, c.logo_url)]));
  const total = data.summary;
  const customers: CustomerProfit[] = (data.rows as any[]).map((g) => ({
    id: g.key, name: g.label, logo: logos.get(g.key) ?? null,
    trips: g.trips, revenue: g.revenue, driver_pay: g.driverPay, subcontract: g.subcontract, expenses: g.expenses, cost: g.cost, margin: g.margin,
    margin_pct: g.marginPct, share_pct: pctOf(g.margin, total.margin > 0 ? total.margin : 0), loss_trips: g.lossTrips, unpriced_trips: g.unpricedTrips,
  }));
  return {
    range: data.range,
    summary: {
      trips: total.trips, revenue: total.revenue, cost: total.cost, margin: total.margin, margin_pct: total.marginPct,
      driver_pay: total.driverPay, subcontract: total.subcontract, expenses: total.expenses, loss_trips: total.lossTrips, unpriced_trips: total.unpricedTrips,
      customers: customers.length,
    },
    customers,
  };
}

export async function truckProfit(q: ProfitQuery) {
  const fleet = await buildFleetFinancials({ from: q.startDate, to: q.endDate });
  const images = new Map((await prisma.vehicle.findMany({ where: { id: { in: fleet.vehicles.map((v) => v.vehicle_id) } }, select: { id: true, image_url: true } })).map((v) => [v.id, inlineImageLink('vehicle', v.id, v.image_url)]));
  const trucks = fleet.vehicles
    .filter((v) => v.active)
    .map((v) => ({
      id: v.vehicle_id, plate: v.plate_number, image: images.get(v.vehicle_id) ?? null, type: v.asset_type, driver: v.driver?.name ?? null,
      trips: v.trips_count, km: Math.round(v.distance_km), revenue: v.revenue, driver_pay: v.driver_pay, fuel: v.fuel, maintenance: v.maintenance,
      tolls: v.tolls, other: v.other, salary: v.salary, depreciation: v.depreciation, fixed_costs: v.fixed_costs, total_costs: v.total_costs,
      contribution: v.contribution, net_profit: v.net_profit, margin_pct: v.margin_percent,
      profit_per_km: v.distance_km > 0 ? r2(v.net_profit / v.distance_km) : null, cost_per_km: v.cost_per_km,
      monthly: v.monthly,
      flags: { no_fuel: v.flags.no_fuel, no_cost_profile: v.flags.no_cost_profile, missing_billing: v.flags.missing_billing, drivers_without_salary: v.flags.drivers_without_salary.length },
    }))
    .sort((a, b) => b.net_profit - a.net_profit);
  const s = fleet.summary;
  return {
    range: { from: fleet.range.from, to: fleet.range.to },
    summary: {
      revenue: s.revenue, total_costs: s.total_costs, net_profit: s.net_profit, margin_pct: s.margin_percent, fuel: s.fuel, maintenance: s.maintenance,
      driver_pay: s.driver_pay, overhead: s.overhead, trucks: trucks.length, profitable: s.profitable_count, losing: s.loss_count, idle: s.idle_count,
      km: Math.round(s.distance_km), flags: s.flags,
    },
    trucks,
  };
}

export interface RouteProfit {
  route: string; trips: number; revenue: number; cost: number; margin: number; margin_pct: number | null; avg_margin: number | null;
  measured: number; late: number; on_time_pct: number | null; avg_late_min: number | null;
  /** Quadrant: earns and on time / earns but late / on time but thin / thin and late. */
  verdict: 'star' | 'late' | 'thin' | 'fix' | 'unknown';
  customers: { name: string; logo: string | null }[];
}

export async function routeProfit(q: ProfitQuery) {
  const { summary, rows } = await allTrips(q);
  // Legs a little before the window too: a trip finished on the 1st may have left on the 30th.
  const start = q.startDate ? new Date(Date.parse(q.startDate) - 3 * 86_400_000).toISOString().slice(0, 10) : undefined;
  const transit = await loadTransitDelayReport({ startDate: start, endDate: q.endDate });
  const legsByTrip = new Map<string, typeof transit.rows>();
  for (const l of transit.rows) legsByTrip.set(l.trip_id, [...(legsByTrip.get(l.trip_id) ?? []), l]);

  const logos = new Map<string, string | null>();
  const ids = [...new Set(rows.map((t) => t.customerId).filter(Boolean))] as string[];
  for (const c of await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, logo_url: true } })) logos.set(c.name, inlineImageLink('customer', c.id, c.logo_url));

  const byRoute = new Map<string, any[]>();
  for (const t of rows) byRoute.set(t.lane, [...(byRoute.get(t.lane) ?? []), t]);
  const fleetMarginPct = summary.marginPct ?? 0;

  const routes: RouteProfit[] = [...byRoute.entries()].map(([route, trips]) => {
    const revenue = r2(trips.reduce((s, t) => s + t.revenue, 0));
    const cost = r2(trips.reduce((s, t) => s + t.cost, 0));
    const margin = r2(revenue - cost);
    const legs = trips.flatMap((t) => legsByTrip.get(t.id) ?? []).filter((l) => l.status === 'late' || l.status === 'on_time');
    const late = legs.filter((l) => l.status === 'late');
    const onTime = pctOf(legs.length - late.length, legs.length);
    const mPct = pctOf(margin, revenue);
    const goodMargin = mPct != null && mPct >= Math.max(0, fleetMarginPct);
    const goodTime = onTime != null && onTime >= 85;
    const verdict: RouteProfit['verdict'] = mPct == null || onTime == null ? 'unknown' : goodMargin && goodTime ? 'star' : goodMargin ? 'late' : goodTime ? 'thin' : 'fix';
    const names = [...new Set(trips.map((t) => t.customer))].slice(0, 3);
    return {
      route, trips: trips.length, revenue, cost, margin, margin_pct: mPct, avg_margin: trips.length ? r2(margin / trips.length) : null,
      measured: legs.length, late: late.length, on_time_pct: onTime,
      avg_late_min: late.length ? Math.round(late.reduce((s, l) => s + (l.delay_min ?? 0), 0) / late.length) : null,
      verdict, customers: names.map((n) => ({ name: n, logo: logos.get(n) ?? null })),
    };
  }).sort((a, b) => b.margin - a.margin);

  const measured = routes.reduce((s, r) => s + r.measured, 0);
  const lateAll = routes.reduce((s, r) => s + r.late, 0);
  return {
    range: { from: q.startDate ?? null, to: q.endDate ?? null },
    summary: {
      routes: routes.length, trips: summary.trips, revenue: summary.revenue, margin: summary.margin, margin_pct: summary.marginPct,
      on_time_pct: pctOf(measured - lateAll, measured), unpriced_trips: summary.unpricedTrips,
      verdicts: { star: routes.filter((r) => r.verdict === 'star').length, late: routes.filter((r) => r.verdict === 'late').length, thin: routes.filter((r) => r.verdict === 'thin').length, fix: routes.filter((r) => r.verdict === 'fix').length },
    },
    routes,
  };
}

/** Own drivers: what their trips billed, cost and left (trip pay taken off; monthly salary is not a trip cost). */
export async function driverProfit(q: ProfitQuery) {
  const { trips } = await fetchProfitTrips({ from: q.startDate, to: q.endDate });
  return { drivers: rankRows(trips, [], 'drivers') };
}

/** Every finished trip, newest first. */
export async function tripProfit(q: ProfitQuery) {
  const { trips } = await fetchProfitTrips({ from: q.startDate, to: q.endDate });
  return { trips: trips.sort((a, b) => b.day.localeCompare(a.day)).map((t) => ({ ...t, cost: r2(tripCost(t)), margin: tripMargin(t), margin_pct: marginPct(tripMargin(t), t.revenue) })) };
}
