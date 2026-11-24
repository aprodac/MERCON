/**
 * The web's financial reports, read on the phone (Finance → Financial reports). Same endpoints
 * and figures as the web pages (financeService.ts there); Admin and Operator may read them
 * (financeReportsRoutes: authorizeRoles('Admin', 'Operator') + the finance module switched on).
 * Read-only: nothing here posts or changes the books.
 */
import { api } from '@mercon/mobile-shared/lib/api';

const num = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);

export interface LineItem {
  account_id?: string | null;
  account_code?: string | null;
  name: string;
  parent_name?: string | null;
  is_bank_or_cash?: boolean;
  amount: number;
}
const lines = (rows: any[] | undefined): LineItem[] => (rows ?? []).map((r) => ({ ...r, amount: num(r.amount) }));

export interface ProfitAndLoss { revenues: LineItem[]; expenses: LineItem[]; total_revenue: number; total_expense: number; net_profit: number }
export interface BalanceSheet {
  as_of: string; assets: LineItem[]; liabilities: LineItem[]; equity: LineItem[];
  total_assets: number; total_liabilities: number; total_equity: number; is_balanced: boolean;
}
export interface CashFlow {
  operating: { net_income: number; adjustments: LineItem[]; total: number };
  investing: { items: LineItem[]; total: number };
  financing: { items: LineItem[]; total: number };
  net_change_in_cash: number; opening_cash: number; closing_cash: number;
}
export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense' | string;
export interface TrialRow { account_id: string; account_code: string; name: string; account_type: AccountType; debit: number; credit: number; balance: number }
export interface TrialBalance { period_name?: string; items: TrialRow[]; total_debit: number; total_credit: number; is_balanced: boolean }

export type Bucket = 'current' | '1-30' | '31-60' | '61-90' | '90+';
export interface AgeingDoc { id: string; ref_id: string | null; bill_date: string; due_date: string | null; days_overdue: number; balance: number; bucket: Bucket }
export interface AgeingRow {
  party_id: string; party_name: string;
  party?: { type: string; id: string; name: string; phone: string | null; email: string | null };
  current: number; days_1_30: number; days_31_60: number; days_61_90: number; days_90_plus: number; total: number;
  docs: AgeingDoc[];
}
export interface Ageing {
  as_of: string;
  summary: { total_current: number; total_1_30: number; total_31_60: number; total_61_90: number; total_90_plus: number; total_outstanding: number };
  rows: AgeingRow[];
}

export type VatBox = 'standard_sales' | 'zero_sales' | 'standard_purchases' | 'no_vat_purchases';
export interface VatDoc { box: VatBox; kind: 'invoice' | 'credit_note' | 'bill' | 'expense'; id: string; ref: string | null; date: string; party: string; amount: number; adjustment: number; vat: number }
export interface VatReturn {
  from: string; to: string;
  boxes: Record<VatBox, { amount: number; adjustment: number; vat: number; docs: number }>;
  sales: { amount: number; adjustment: number; vat: number };
  purchases: { amount: number; vat: number };
  net_vat: number;
  documents: VatDoc[];
}

export interface ProfitTotals { trips: number; revenue: number; driverPay: number; subcontract: number; expenses: number; cost: number; margin: number; marginPct: number | null; lossTrips: number; unpricedTrips: number }
export interface ProfitTrip {
  id: string; refId: string | null; day: string; customer: string; lane: string; vehicle: string | null; driver: string | null; thirdParty: boolean;
  revenue: number; driverPay: number; subcontract: number; expenses: number; cost: number; margin: number; marginPct: number | null;
}
export interface TripProfit { summary: ProfitTotals; filtered: ProfitTotals; rows: ProfitTrip[]; meta: { total: number; truncated: boolean } }

const get = async (path: string, params: Record<string, unknown>) => (await api.get(path, { params, timeout: 60_000 })).data?.data;

export const finReportsApi = {
  async profitAndLoss(from: string, to: string): Promise<ProfitAndLoss> {
    const d = await get('/finance/reports/profit-and-loss', { date_from: from, date_to: to });
    return { revenues: lines(d.revenues), expenses: lines(d.expenses), total_revenue: num(d.total_revenue), total_expense: num(d.total_expense), net_profit: num(d.net_profit) };
  },
  async balanceSheet(asOf: string): Promise<BalanceSheet> {
    const d = await get('/finance/reports/balance-sheet', { as_of: asOf });
    return {
      as_of: d.as_of, assets: lines(d.assets), liabilities: lines(d.liabilities), equity: lines(d.equity),
      total_assets: num(d.total_assets), total_liabilities: num(d.total_liabilities), total_equity: num(d.total_equity), is_balanced: !!d.is_balanced,
    };
  },
  async cashFlow(from: string, to: string): Promise<CashFlow> {
    const d = await get('/finance/reports/cash-flow', { date_from: from, date_to: to });
    return {
      operating: { net_income: num(d.operating?.net_income), adjustments: lines(d.operating?.adjustments), total: num(d.operating?.total) },
      investing: { items: lines(d.investing?.items), total: num(d.investing?.total) },
      financing: { items: lines(d.financing?.items), total: num(d.financing?.total) },
      net_change_in_cash: num(d.net_change_in_cash), opening_cash: num(d.opening_cash), closing_cash: num(d.closing_cash),
    };
  },
  async trialBalance(): Promise<TrialBalance> {
    const d = await get('/finance/reports/trial-balance', {});
    return {
      period_name: d.period_name,
      items: (d.items ?? []).map((r: any) => ({ ...r, debit: num(r.debit), credit: num(r.credit), balance: num(r.balance) })),
      total_debit: num(d.total_debit), total_credit: num(d.total_credit), is_balanced: !!d.is_balanced,
    };
  },
  /** side "ar" = customers who owe us (invoices); "ap" = suppliers we owe (bills). */
  async ageing(side: 'ar' | 'ap', asOf: string): Promise<Ageing> {
    const d = await get(`/finance/reports/${side}-ageing`, side === 'ar' ? { as_of: asOf, include_invoices: true } : { as_of: asOf, include_bills: true });
    const s = d.summary ?? {};
    return {
      as_of: d.as_of,
      summary: {
        total_current: num(s.total_current), total_1_30: num(s.total_1_30), total_31_60: num(s.total_31_60),
        total_61_90: num(s.total_61_90), total_90_plus: num(s.total_90_plus), total_outstanding: num(s.total_outstanding),
      },
      rows: (d.rows ?? []).map((r: any) => ({
        ...r,
        current: num(r.current), days_1_30: num(r.days_1_30), days_31_60: num(r.days_31_60), days_61_90: num(r.days_61_90), days_90_plus: num(r.days_90_plus), total: num(r.total),
        docs: ((side === 'ar' ? r.invoices : r.bills) ?? []).map((x: any) => ({ ...x, balance: num(x.balance), days_overdue: num(x.days_overdue) })),
      })),
    };
  },
  async vatReturn(from: string, to: string): Promise<VatReturn> {
    return get('/finance/reports/vat-return', { from, to });
  },
  async tripProfit(p: { from: string; to: string; only?: 'loss' | 'unpriced'; sort?: 'margin' | 'margin_pct' | 'revenue' | 'date'; dir?: 'asc' | 'desc' }): Promise<TripProfit> {
    const d = await get('/finance/reports/trip-profitability', { ...p, group: 'trip', per_page: 100 });
    return { summary: d.summary, filtered: d.filtered, rows: d.rows ?? [], meta: { total: d.meta?.total ?? 0, truncated: !!d.meta?.truncated } };
  },
};
