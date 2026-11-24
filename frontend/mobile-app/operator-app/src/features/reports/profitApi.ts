import { api } from '@mercon/mobile-shared/lib/api';

export interface CustomerProfit {
  id: string; name: string; logo: string | null; trips: number; revenue: number; driver_pay: number; subcontract: number; expenses: number;
  cost: number; margin: number; margin_pct: number | null; share_pct: number | null; loss_trips: number; unpriced_trips: number;
}
export interface TruckProfit {
  id: string; plate: string; image: string | null; type: string; driver: string | null; trips: number; km: number; revenue: number; driver_pay: number;
  fuel: number; maintenance: number; tolls: number; other: number; salary: number; depreciation: number; fixed_costs: number; total_costs: number;
  contribution: number; net_profit: number; margin_pct: number | null; profit_per_km: number | null; cost_per_km: number | null; monthly: number[];
  flags: { no_fuel: boolean; no_cost_profile: boolean; missing_billing: number; drivers_without_salary: number };
}
export interface RouteProfit {
  route: string; trips: number; revenue: number; cost: number; margin: number; margin_pct: number | null; avg_margin: number | null;
  measured: number; late: number; on_time_pct: number | null; avg_late_min: number | null; verdict: 'star' | 'late' | 'thin' | 'fix' | 'unknown';
  customers: { name: string; logo: string | null }[];
}
type Range = { startDate: string; endDate: string };

export const profitApi = {
  async customers(r: Range) {
    const { data } = await api.get('/reports/profit/customers', { params: r, timeout: 60_000 });
    return data.data as { summary: { trips: number; revenue: number; cost: number; margin: number; margin_pct: number | null; driver_pay: number; subcontract: number; expenses: number; loss_trips: number; unpriced_trips: number; customers: number }; customers: CustomerProfit[] };
  },
  async trucks(r: Range) {
    const { data } = await api.get('/reports/profit/trucks', { params: r, timeout: 60_000 });
    return data.data as { summary: { revenue: number; total_costs: number; net_profit: number; margin_pct: number | null; fuel: number; maintenance: number; driver_pay: number; overhead: number; trucks: number; profitable: number; losing: number; idle: number; km: number; flags: { missing_billing_trips: number; missing_driver_pay_trips: number; trucks_without_fuel: number; trucks_without_cost_profile: number; drivers_without_salary: number } }; trucks: TruckProfit[] };
  },
  async routes(r: Range) {
    const { data } = await api.get('/reports/profit/routes', { params: r, timeout: 60_000 });
    return data.data as { summary: { routes: number; trips: number; revenue: number; margin: number; margin_pct: number | null; on_time_pct: number | null; unpriced_trips: number; verdicts: Record<'star' | 'late' | 'thin' | 'fix', number> }; routes: RouteProfit[] };
  },
};
