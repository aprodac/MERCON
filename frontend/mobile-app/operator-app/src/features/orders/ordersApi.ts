/**
 * Job orders (module `job-orders`, Admin + Operator) — the web's Orders pages, read on the phone.
 * One customer order with several services; each transport service is fulfilled by ordinary
 * trips. Creating orders stays on the web for now (phase 1).
 */
import { api } from '@mercon/mobile-shared/lib/api';
import { ApiProblem } from '../costs/costsApi';

const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(err?.code ?? 'ERROR', err?.message ?? e?.message ?? 'Something went wrong. Try again.');
};

export type OrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';

export interface OrderMoney { price: number; driver_pay: number; subcontract: number; expenses: number; cost: number; margin: number; margin_pct: number | null }
export interface OrderProgress { wanted: number; active: number; started: number; done: number; missing: number }

export interface OrderTrip {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: string | null;
  driver: { id: string; name: string } | null;
  vehicle: { id: string; plate: string } | null;
  is_third_party: boolean;
  partner: { name: string | null; driver: string | null; plate: string | null } | null;
  arrived_at: string | null;
  unloaded_at: string | null;
  price: number;
  cost: number;
}

export interface OrderLine {
  id: string;
  line_no: number;
  vehicle_type: string | null;
  line_type: string | null;
  quantity: number;
  unit_price: number | null;
  fulfilment: 'OwnFleet' | 'ThirdParty';
  provider: { id: string; name: string } | null;
  route: string | null;
  progress: OrderProgress;
  planned: OrderMoney;
  actual: OrderMoney;
  trips?: OrderTrip[];
}

export interface Order {
  id: string;
  ref_id: string;
  customer: { id: string; name: string; logo_url: string | null };
  requested_by: string | null;
  division: string | null;
  customer_reference: string | null;
  order_date: string;
  needed_by: string | null;
  notes: string | null;
  stored_status: 'Draft' | 'Confirmed' | 'Cancelled';
  status: OrderStatus;
  cancel_reason: string | null;
  lines: OrderLine[];
  progress: OrderProgress;
  money: OrderMoney;
}

export interface OrdersSummary { counts: Record<OrderStatus, number>; open: number; money: OrderMoney }

export const STATUS_TEXT: Record<OrderStatus, string> = {
  Draft: 'Draft', Confirmed: 'Confirmed', InProgress: 'In progress', Completed: 'Completed', Cancelled: 'Cancelled',
};
export const STATUS_TONE: Record<OrderStatus, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  Draft: 'muted', Confirmed: 'warn', InProgress: 'info', Completed: 'good', Cancelled: 'bad',
};

export const ordersApi = {
  async list(): Promise<{ rows: Order[]; summary: OrdersSummary }> {
    try {
      const { data } = await api.get('/job-orders', { params: { per_page: 100 } });
      return { rows: data.data ?? [], summary: data.summary };
    } catch (e) { return problem(e); }
  },
  async get(id: string): Promise<Order> {
    try {
      const { data } = await api.get(`/job-orders/${encodeURIComponent(id)}`);
      return data.data;
    } catch (e) { return problem(e); }
  },
  /** Confirms a draft, or creates the trips a confirmed order is still missing. */
  async confirm(id: string): Promise<{ order: Order; created: number; failed: { line_no: number; trip_number: number; message: string }[] }> {
    try {
      const { data } = await api.post(`/job-orders/${encodeURIComponent(id)}/confirm`);
      return { order: data.data, created: data.trips?.created?.length ?? 0, failed: data.trips?.failed ?? [] };
    } catch (e) { return problem(e); }
  },
};

/** Whether this deployment has job orders switched on (Settings → Modules on the web). */
export async function jobOrdersEnabled(): Promise<boolean> {
  try {
    const { data } = await api.get('/settings');
    const mods: unknown = data?.data?.enabledModules;
    return Array.isArray(mods) && mods.includes('job-orders');
  } catch {
    return false;
  }
}
