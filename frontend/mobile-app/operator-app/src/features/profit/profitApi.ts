/** The Profit page's reads: GET /reports/profit/overview · rank/:by · detail/:by (server: services/reports/profitPage.ts). */
import { api } from '@mercon/mobile-shared/lib/api';

export type ProfitBy = 'customers' | 'trucks' | 'routes' | 'drivers';
export type Period = { from: string; to: string };
export type MissingCost = 'fuel' | 'truck_costs';

export interface ProfitAction {
  kind: 'loss_trips' | 'unpriced' | 'route_price' | 'truck_losing' | 'customer_drop';
  id?: string; name?: string; count?: number; amount?: number; pct?: number | null; fleet_pct?: number | null;
}
interface Tally { earning: number; losing: number; best?: { id: string; name: string; profit: number } | null; worst?: { id: string; name: string; profit: number } | null }
export interface ProfitOverview {
  range: Period; compared_with: Period; truncated: boolean;
  summary: {
    trips: number; revenue: number; driver_pay: number; subcontract: number; expenses: number; cost: number; profit: number; margin_pct: number | null;
    loss_trips: number; unpriced_trips: number; after_all_costs: number; other_costs: number;
  };
  previous: { profit: number; revenue: number; margin_pct: number | null; trips: number; after_all_costs: number } | null;
  /** profit = from trips; after_all_costs = the headline figure. */
  months: { month: string; profit: number; trips: number; after_all_costs: number }[];
  actions: ProfitAction[];
  groups: Record<ProfitBy | 'trips', Tally>;
  entered: { key: 'price' | 'driver_pay' | 'fuel' | 'salary' | 'truck_costs'; done: number; total: number }[];
}
export interface RankedRow {
  id: string; name: string; image: string | null; trips: number; revenue: number; cost: number; profit: number; margin_pct: number | null;
  prev_profit: number | null; loss_trips: number; unpriced_trips: number; on_time_pct: number | null; sub: string | null; missing: MissingCost[];
}
export interface ProfitRanking { by: ProfitBy; range: Period; compared_with: Period; rows: RankedRow[] }
export interface DetailTrip {
  id: string; ref: string | null; day: string; customer: string; lane: string; vehicle: string | null; driver: string | null; hired: boolean;
  revenue: number; cost: number; profit: number; margin_pct: number | null;
}
export interface ProfitDetail {
  by: ProfitBy; id: string; name: string; sub: string | null; image: string | null; range: Period; compared_with: Period;
  summary: { trips: number; revenue: number; cost: number; profit: number; margin_pct: number | null };
  prev_profit: number | null; fleet_pct: number | null; loss_trips: number; unpriced_trips: number; on_time_pct: number | null;
  months: { month: string; profit: number }[];
  costs: { key: string; label: string; value: number }[];
  truck: { km: number; cost_per_km: number | null; profit_per_km: number | null; on_road: number } | null;
  missing: MissingCost[];
  price: { target_pct: number; now: number; needed: number; raise: number; trips: number } | null;
  split: { by: ProfitBy; rows: { id: string; name: string; trips: number; profit: number; margin_pct: number | null }[] };
  worst_trips: DetailTrip[]; best_trips: DetailTrip[];
}

const get = async (path: string, p: Period, extra?: Record<string, string>) =>
  (await api.get(`/reports/profit/${path}`, { params: { startDate: p.from, endDate: p.to, ...extra }, timeout: 60_000 })).data.data;

export const profitApi = {
  overview: (p: Period): Promise<ProfitOverview> => get('overview', p),
  rank: (by: ProfitBy, p: Period): Promise<ProfitRanking> => get(`rank/${by}`, p),
  detail: (by: ProfitBy, id: string, p: Period): Promise<ProfitDetail> => get(`detail/${by}`, p, { id }),
};
