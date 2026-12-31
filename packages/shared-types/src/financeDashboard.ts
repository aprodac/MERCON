/** The finance dashboard (web /finance, operator app /finance): GET /finance/dashboard and /finance/dashboard/profit. */

/** Unpaid money by lateness: not due yet, 1–30, 31–60, 61–90 and over 90 days late. */
export type AgeBuckets = [number, number, number, number, number];

export interface FinanceParty {
  id: string;
  name: string;
  logo_url: string | null;
  total: number;
  overdue: number;
  /** Days late of the oldest unpaid document; 0 = nothing late. */
  days_late: number;
}

export interface FinanceUnpaid {
  total: number;
  overdue: number;
  count: number;
  overdue_count: number;
  buckets: AgeBuckets;
  /** The most overdue first, then the most owed. */
  top: FinanceParty[];
}

export type FinanceTodoKind =
  | 'cash_short' | 'collect' | 'pay_bills' | 'to_bill' | 'bills_soon' | 'missing_price' | 'approve_invoices' | 'approve_bills' | 'pay_drivers' | 'reconcile';

export interface FinanceTodo {
  kind: FinanceTodoKind;
  count: number;
  amount: number;
}

export interface FinanceDashboard {
  /** The company's own day, YYYY-MM-DD. */
  today: string;
  cash: {
    /** null = no bank or cash account set up yet. */
    total: number | null;
    /** This month, without moves between own accounts. */
    month_in: number;
    month_out: number;
    accounts: { id: string; name: string; is_cash: boolean; balance: number }[];
    /** All accounts together, one point a week. */
    series: { date: string; balance: number }[];
  };
  receivable: FinanceUnpaid;
  payable: FinanceUnpaid & { driver_pay: number; drivers: number };
  to_bill: { amount: number; trips: number; customers: number; missing_price: number };
  /** This quarter so far: above 0 = to pay, below 0 = to reclaim. */
  vat: { from: string; to: string; net: number };
  /** The next 30 days if everybody pays on time. Money already late from customers is left out: it may not come. */
  outlook: { cash: number; customers: number; bills: number; drivers: number; end: number; late_customers: number } | null;
  todo: FinanceTodo[];
}

export interface FinancePeriod { from: string; to: string }
export type ProfitGroup = 'customers' | 'trucks' | 'routes' | 'drivers';
export interface ProfitAction {
  kind: 'loss_trips' | 'unpriced' | 'route_price' | 'truck_losing' | 'customer_drop';
  id?: string;
  name?: string;
  count?: number;
  amount?: number;
  pct?: number | null;
  fleet_pct?: number | null;
}
export interface ProfitTally {
  earning: number;
  losing: number;
  best?: { id: string; name: string; profit: number } | null;
  worst?: { id: string; name: string; profit: number } | null;
}
export interface ProfitOverview {
  range: FinancePeriod;
  compared_with: FinancePeriod;
  truncated: boolean;
  summary: {
    trips: number; revenue: number; driver_pay: number; subcontract: number; expenses: number; cost: number; profit: number; margin_pct: number | null;
    loss_trips: number; unpriced_trips: number; after_all_costs: number; other_costs: number;
  };
  previous: { profit: number; revenue: number; margin_pct: number | null; trips: number; after_all_costs: number } | null;
  /** profit = from trips; after_all_costs = the headline figure. */
  months: { month: string; profit: number; revenue: number; trips: number; after_all_costs: number }[];
  actions: ProfitAction[];
  groups: Record<ProfitGroup | 'trips', ProfitTally>;
  entered: { key: 'price' | 'driver_pay' | 'fuel' | 'salary' | 'truck_costs'; done: number; total: number }[];
}

/** One list from both halves of the dashboard, the most pressing first. */
export const FINANCE_TODO_ORDER: (FinanceTodoKind | ProfitAction['kind'])[] = [
  'cash_short', 'collect', 'pay_bills', 'to_bill', 'loss_trips', 'truck_losing', 'bills_soon', 'missing_price', 'unpriced', 'pay_drivers',
  'approve_invoices', 'approve_bills', 'customer_drop', 'route_price', 'reconcile',
];

export function financeTodo(today: FinanceTodo[], profit: ProfitAction[]): (FinanceTodo | ProfitAction)[] {
  // Unpriced finished trips are already in missing_price
  const rest = today.some((t) => t.kind === 'missing_price') ? profit.filter((a) => a.kind !== 'unpriced') : profit;
  return [...today, ...rest].sort((a, b) => FINANCE_TODO_ORDER.indexOf(a.kind) - FINANCE_TODO_ORDER.indexOf(b.kind));
}

/** Where what was billed went. `kept` is null while no cost is entered: 100% profit would be untrue. */
export function profitSplit(s: ProfitOverview['summary']) {
  const spent = s.revenue - s.after_all_costs;
  const noCosts = s.revenue > 0 && spent <= 0.005;
  return {
    noCosts,
    keptPct: !noCosts && s.revenue > 0 ? Math.round((s.after_all_costs / s.revenue) * 100) : null,
    spent,
    parts: [
      { key: 'expenses', label: 'Fuel and trip costs', value: s.expenses },
      { key: 'other', label: 'Trucks and salaries', value: Math.max(0, s.other_costs) },
      { key: 'driver_pay', label: 'Driver trip pay', value: s.driver_pay },
      { key: 'hired', label: 'Hired trucks', value: s.subcontract },
    ].filter((p) => p.value > 0).sort((a, b) => b.value - a.value),
  };
}

/** The 30-day outlook as steps: each starts where the one before ended. */
export function outlookSteps(o: NonNullable<FinanceDashboard['outlook']>) {
  const moves = [
    { key: 'customers', label: 'Customers due to pay', value: o.customers },
    { key: 'bills', label: 'Bills to pay', value: -o.bills },
    { key: 'drivers', label: 'Driver pay owed', value: -o.drivers },
  ];
  let at = o.cash;
  const steps = [{ key: 'cash', label: 'In the bank today', value: o.cash, from: 0, to: o.cash }];
  for (const m of moves) { steps.push({ ...m, from: at, to: at + m.value }); at += m.value; }
  steps.push({ key: 'end', label: 'Left in 30 days', value: o.end, from: 0, to: o.end });
  const lo = Math.min(0, ...steps.map((s) => Math.min(s.from, s.to)));
  const hi = Math.max(1, ...steps.map((s) => Math.max(s.from, s.to)));
  const pct = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return steps.map((s) => ({ ...s, left: pct(Math.min(s.from, s.to)), width: Math.abs(pct(s.to) - pct(s.from)) }));
}
