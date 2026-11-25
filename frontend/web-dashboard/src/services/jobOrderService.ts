import { api, ApiResponse } from '@/lib/api';

/** Job orders (module `job-orders`): one customer order, several service lines, each fulfilled by trips. */

export type JobOrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';
export type JobOrderFulfilment = 'OwnFleet' | 'ThirdParty';

export interface JobOrderMoney {
  price: number;
  driver_pay: number;
  subcontract: number;
  expenses: number;
  cost: number;
  margin: number;
  margin_pct: number | null;
}

export interface JobOrderProgress {
  wanted: number;
  active: number;
  started: number;
  done: number;
  missing: number;
}

export interface JobOrderStop {
  stop_type: 'Pickup' | 'Dropoff' | 'Rest';
  leg_index: number;
  location_id: string | null;
  location_name: string | null;
  lat: number | null;
  lng: number | null;
}

export interface JobOrderTrip {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  driver: { id: string; name: string } | null;
  vehicle: { id: string; plate: string } | null;
  is_third_party: boolean;
  partner: { name: string | null; driver: string | null; plate: string | null } | null;
  arrived_at: string | null;
  unloaded_at: string | null;
  loaded_at: string | null;
  price: number;
  cost: number;
}

export interface JobOrderLine {
  id: string;
  line_no: number;
  service: 'Transport';
  quotation: { id: string; number: number | null; name: string } | null;
  vehicle_type: string | null;
  line_type: string | null;
  billing_type: string | null;
  quantity: number;
  unit_price: number | null;
  driver_payout: number | null;
  fulfilment: JobOrderFulfilment;
  provider: { id: string; name: string } | null;
  unit_cost: number | null;
  planned_start: string | null;
  interval_hours: number;
  duration_hours: number | null;
  stops: JobOrderStop[];
  route: string | null;
  notes: string | null;
  progress: JobOrderProgress;
  planned: JobOrderMoney;
  actual: JobOrderMoney;
  trips?: JobOrderTrip[];
}

export interface JobOrder {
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
  status: JobOrderStatus;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  createdAt: string;
  updatedAt: string;
  lines: JobOrderLine[];
  progress: JobOrderProgress;
  planned: JobOrderMoney;
  actual: JobOrderMoney;
  /** The trips' real figures once confirmed, the plan before. */
  money: JobOrderMoney;
}

export interface JobOrderListSummary {
  counts: Record<JobOrderStatus, number>;
  open: number;
  money: JobOrderMoney;
}

export interface JobOrderLinePayload {
  quotation_id?: string | null;
  origin_location_id?: string | null;
  destination_location_id?: string | null;
  vehicle_type?: string | null;
  line_type?: string | null;
  quantity: number;
  unit_price?: number | null;
  driver_payout?: number | null;
  fulfilment: JobOrderFulfilment;
  provider_id?: string | null;
  unit_cost?: number | null;
  planned_start: string;
  interval_hours: number;
  duration_hours?: number | null;
  notes?: string | null;
}

export interface JobOrderPayload {
  customer_id: string;
  requested_by?: string | null;
  division?: string | null;
  customer_reference?: string | null;
  order_date?: string | null;
  needed_by?: string | null;
  notes?: string | null;
  lines: JobOrderLinePayload[];
  confirm?: boolean;
}

export interface TripSyncResult {
  created: { line_no: number; trip_id: string; ref_id: string | null }[];
  failed: { line_no: number; trip_number: number; message: string }[];
}

export interface JobOrderListParams {
  status?: JobOrderStatus | 'Open';
  customer_id?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  per_page?: number;
}

type WithTrips<T> = ApiResponse<T> & { trips?: TripSyncResult };

export const JOB_ORDER_STATUS_LABEL: Record<JobOrderStatus, string> = {
  Draft: 'Draft',
  Confirmed: 'Confirmed',
  InProgress: 'In progress',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
};

export const jobOrderService = {
  async list(params: JobOrderListParams = {}) {
    const res = await api.get<ApiResponse<JobOrder[]> & { summary: JobOrderListSummary; meta: { page: number; per_page: number; total: number } }>('/job-orders', { params });
    return res.data;
  },
  async get(id: string) {
    const res = await api.get<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}`);
    return res.data.data;
  },
  async create(payload: JobOrderPayload) {
    const res = await api.post<WithTrips<JobOrder>>('/job-orders', payload);
    return res.data;
  },
  async update(id: string, payload: Partial<Omit<JobOrderPayload, 'customer_id' | 'confirm'>>) {
    const res = await api.patch<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async confirm(id: string) {
    const res = await api.post<WithTrips<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/confirm`);
    return res.data;
  },
  async cancel(id: string, reason?: string) {
    const res = await api.post<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/cancel`, { reason: reason || null });
    return res.data.data;
  },
  async setLineQuantity(id: string, lineId: string, quantity: number) {
    const res = await api.patch<WithTrips<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/lines/${lineId}`, { quantity });
    return res.data;
  },
};
