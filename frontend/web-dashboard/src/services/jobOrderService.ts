import { api, ApiResponse } from '@/lib/api';
import type { CrewMember, CrewOptions, CrewPayload, TimesheetDayPayload, TimesheetSignPayload, TimesheetView, WorkBoard, WorkTimesheetState } from '@mercon/shared-types';

/** Job orders (module `job-orders`): one customer order, several service lines, each fulfilled by trips. */

export type JobOrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';
export type JobOrderFulfilment = 'OwnFleet' | 'ThirdParty';
export type JobOrderService = 'Transport' | 'Equipment' | 'Manpower';
export type JobOrderRateUnit = 'Trip' | 'Hour' | 'Day' | 'Job';
export type JobOrderWorkStatus = 'Planned' | 'InProgress' | 'Done' | 'Cancelled';

export interface JobOrderMoney {
  price: number;
  driver_pay: number;
  subcontract: number;
  /** Own equipment / manpower running cost. */
  operating: number;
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

/** An invoice holding this order's work (not void). */
export interface JobOrderInvoiceRef {
  id: string;
  ref_id: string | null;
  status: 'Draft' | 'Issued' | 'PartiallyPaid' | 'Paid' | 'Void' | string;
  total_amount: number;
  balance_due: number;
  invoice_date: string;
}

export interface JobOrderBilling {
  /** Done (trips completed, machines / crews finished) and on no invoice yet. */
  to_bill_count: number;
  /** Before VAT: trips at their base price, work at units × price × headcount. */
  to_bill_amount: number;
  /** Completed trips with no price — can't be billed until one is set. */
  no_price_count: number;
  invoiced_amount: number;
  outstanding: number;
  draft_invoice: JobOrderInvoiceRef | null;
  invoices: JobOrderInvoiceRef[];
}

export interface JobOrderTrip {
  invoice?: JobOrderInvoiceRef | null;
  billable?: boolean;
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

/** One machine (equipment line) or one crew (manpower line). */
export interface JobOrderWork {
  id: string;
  invoice?: JobOrderInvoiceRef | null;
  billable?: boolean;
  work_no: number;
  status: JobOrderWorkStatus;
  headcount: number;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  actual_units: number | null;
  billed_units: number;
  resource_label: string | null;
  operator_name: string | null;
  reference: string | null;
  notes: string | null;
  late: boolean;
  price: number;
  cost: number;
  /** Named crew from the workers register (or a machine's operator); lead first. */
  members?: CrewMember[];
  /** Members also booked on another work entry the same day. */
  crew_clashes?: number;
  /** Signed daily timesheets: when `units` is set it is the whole entry's billed units. */
  timesheet?: WorkTimesheetState;
  /** The partner's supplier bill this work is on (partner lines). */
  partner_bill?: { id: string; ref_id: string | null; status: string } | null;
}

/** What we owe partners for their equipment / manpower on the order (Multi-service phase 4). */
export interface JobOrderPartnerBilling {
  to_bill_count: number;
  /** Before VAT. */
  to_bill_amount: number;
  no_cost_count: number;
  bills: { id: string; ref_id: string | null; status: string; provider: string | null }[];
}

/** Who drives trip n of a transport line (own fleet); nulls = left for dispatch. */
export interface JobOrderAssignment {
  driver_id: string | null;
  vehicle_id: string | null;
  co_driver_id: string | null;
  driver_name?: string | null;
  vehicle_plate?: string | null;
  co_driver_name?: string | null;
}

/** One answered custom field on an order line, as asked at the time. */
export interface JobOrderSpec { key: string; label: string; type: 'text' | 'number' | 'select' | 'yesno' | 'date'; unit?: string; value: string | number | boolean | null }

export interface JobOrderLine {
  id: string;
  catalogue: { type_id: string; type: string; service_id: string; service: string } | null;
  /** Priced from the customer's agreed rate (equipment / manpower). */
  service_rate_id?: string | null;
  specs: JobOrderSpec[];
  /** "Weight: 1,200 kg · Fragile: Yes" */
  specs_text: string;
  assignments: JobOrderAssignment[];
  line_no: number;
  service: JobOrderService;
  resource_type: string | null;
  rate_unit: JobOrderRateUnit;
  planned_units: number | null;
  site_name: string | null;
  needs_driver: number;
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
  works?: JobOrderWork[];
}

export interface JobOrderTimelineEvent { at: string; kind: string; text: string; ref?: string | null }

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
  services: JobOrderService[];
  billing: JobOrderBilling;
  lines: JobOrderLine[];
  progress: JobOrderProgress;
  attention: { needs_driver: number; missing: number; overdue: boolean; crew_clashes?: number; unsigned_days?: number };
  /** Order page only; null in lists. */
  partner_billing?: JobOrderPartnerBilling | null;
  needs_attention: boolean;
  timeline?: JobOrderTimelineEvent[];
  planned: JobOrderMoney;
  actual: JobOrderMoney;
  /** The trips' real figures once confirmed, the plan before. */
  money: JobOrderMoney;
}

export interface JobOrderListSummary {
  counts: Record<JobOrderStatus, number>;
  open: number;
  attention: number;
  money: JobOrderMoney;
}

export interface JobOrderLinePayload {
  service: JobOrderService;
  service_type_id?: string | null;
  /** Equipment / manpower: the customer's agreed rate the price came from. */
  service_rate_id?: string | null;
  spec_values?: Record<string, string | number | boolean | null> | null;
  resource_type?: string | null;
  rate_unit?: Exclude<JobOrderRateUnit, 'Trip'> | null;
  planned_units?: number | null;
  site_name?: string | null;
  quotation_id?: string | null;
  origin_location_id?: string | null;
  destination_location_id?: string | null;
  vehicle_type?: string | null;
  line_type?: string | null;
  quantity: number;
  unit_price?: number | null;
  driver_payout?: number | null;
  /** Own-fleet transport: who drives each trip, by trip number. */
  assignments?: Pick<JobOrderAssignment, 'driver_id' | 'vehicle_id' | 'co_driver_id'>[] | null;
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
  work_created?: { line_no: number; work_id: string }[];
  /** Trips made without the picked driver / truck, and why (clash, workshop…). */
  unassigned?: { line_no: number; trip_number: number; ref_id: string | null; message: string }[];
  failed: { line_no: number; trip_number: number; message: string }[];
}

export interface JobOrderListParams {
  status?: JobOrderStatus | 'Open' | 'Attention';
  service?: JobOrderService;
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
  /** Machines and crews by day (Home's Working today, the planning board). Dates YYYY-MM-DD; default today and tomorrow. */
  async workBoard(params: { from?: string; to?: string } = {}): Promise<WorkBoard> {
    const res = await api.get('/job-orders/work', { params });
    return { from: res.data.from, to: res.data.to, today: res.data.today, data: res.data.data ?? [] };
  },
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
  /** Bill what's done and not billed: a new draft invoice, or added to the order's draft. */
  async invoice(id: string, payload: { tax_rate?: number; invoice_date?: string | null; due_date?: string | null; notes?: string | null } = {}) {
    const res = await api.post<ApiResponse<JobOrder> & {
      invoice: { id: string; ref_id: string | null; total_amount: number; lines: number; updated: boolean };
      added: { trips: number; work: number };
      no_price: (string | null)[];
    }>(`/job-orders/${encodeURIComponent(id)}/invoice`, payload);
    return res.data;
  },
  /** Give confirmed trips of the order a driver / truck; clashes come back in `skipped` unless allowed. */
  async assignTrips(id: string, payload: { trip_ids: string[]; driver_id?: string | null; vehicle_id?: string | null; allow_clash?: boolean }) {
    const res = await api.post<ApiResponse<JobOrder> & { assigned: { trip_id: string; ref_id: string | null }[]; skipped: AssignSkip[] }>(`/job-orders/${encodeURIComponent(id)}/assign`, payload);
    return res.data;
  },
  /** Would any picked driver or truck be double-booked? Checked before confirming. */
  async checkAssignments(lines: AssignmentCheckLine[]) {
    const res = await api.post<ApiResponse<AssignmentProblem[]>>('/job-orders/check-assignments', { lines });
    return res.data.data;
  },
  async suggestions(customerId?: string) {
    const res = await api.get<ApiResponse<JobOrderSuggestions>>('/job-orders/suggestions', { params: customerId ? { customer_id: customerId } : {} });
    return res.data.data;
  },
  async duplicate(id: string) {
    const res = await api.post<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/duplicate`);
    return res.data.data;
  },
  async addWork(id: string, lineId: string, payload: { planned_start?: string | null; headcount?: number } = {}) {
    const res = await api.post<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/lines/${lineId}/work`, payload);
    return res.data.data;
  },
  async updateWork(id: string, workId: string, payload: WorkUpdatePayload) {
    const res = await api.patch<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}`, payload);
    return res.data.data;
  },
  /** Workers that can be named on this work entry, with same-day bookings elsewhere. */
  async crewOptions(id: string, workId: string) {
    const res = await api.get<ApiResponse<CrewOptions>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/crew-options`);
    return res.data.data;
  },
  /** Replace the work's crew; refused with CREW_CLASH (details.clashes) unless allow_clash. */
  async setCrew(id: string, workId: string, payload: CrewPayload) {
    const res = await api.put<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/crew`, payload);
    return res.data.data;
  },
  /** Draft a supplier bill per partner for their finished equipment / manpower not billed yet. */
  async billPartners(id: string, payload: { provider_id?: string | null; tax_rate?: number } = {}) {
    const res = await api.post<ApiResponse<JobOrder> & {
      bills: { id: string; ref_id: string | null; provider: string; added: number; amount: number; total_amount: number; updated: boolean }[];
      no_cost: string[];
      needs_account: boolean;
    }>(`/job-orders/${encodeURIComponent(id)}/bill-partners`, payload);
    return res.data;
  },
  /** Every timesheet day of a work entry, its crew and the signed summary. */
  async timesheets(id: string, workId: string) {
    const res = await api.get<ApiResponse<TimesheetView>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/timesheets`);
    return res.data.data;
  },
  async saveTimesheetDay(id: string, workId: string, day: string, payload: TimesheetDayPayload) {
    const res = await api.put<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/timesheets/${day}`, payload);
    return res.data.data;
  },
  async signTimesheetDay(id: string, workId: string, day: string, payload: TimesheetSignPayload) {
    const res = await api.post<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/timesheets/${day}/sign`, payload);
    return res.data.data;
  },
  async unsignTimesheetDay(id: string, workId: string, day: string, reason: string) {
    const res = await api.delete<ApiResponse<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/work/${workId}/timesheets/${day}/sign`, { data: { reason } });
    return res.data.data;
  },
  async setLineQuantity(id: string, lineId: string, quantity: number) {
    const res = await api.patch<WithTrips<JobOrder>>(`/job-orders/${encodeURIComponent(id)}/lines/${lineId}`, { quantity });
    return res.data;
  },
};

export interface JobOrderSuggestions {
  requested_by: string[];
  division: string[];
  equipment: string[];
  manpower: string[];
  sites: string[];
}

export interface WorkUpdatePayload {
  action?: 'start' | 'finish' | 'cancel' | 'reopen';
  actual_start?: string | null;
  actual_end?: string | null;
  actual_units?: number | null;
  headcount?: number;
  planned_start?: string | null;
  resource_label?: string | null;
  operator_name?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export const SERVICE_LABEL: Record<JobOrderService, string> = { Transport: 'Transport', Equipment: 'Equipment', Manpower: 'Manpower' };
export const RATE_UNIT_LABEL: Record<JobOrderRateUnit, string> = { Trip: 'trip', Hour: 'hour', Day: 'day', Job: 'job' };
export const WORK_STATUS_LABEL: Record<JobOrderWorkStatus, string> = { Planned: 'Planned', InProgress: 'On site', Done: 'Done', Cancelled: 'Cancelled' };

/** "8 h", "2 days", "whole job". */
export function unitsText(unit: JobOrderRateUnit, n: number | null | undefined): string {
  if (unit === 'Job') return 'whole job';
  if (unit === 'Trip') return `${n ?? 0} trip${n === 1 ? '' : 's'}`;
  const v = n ?? 0;
  return unit === 'Hour' ? `${v} h` : `${v} day${v === 1 ? '' : 's'}`;
}

export interface AssignmentCheckLine {
  line_no: number;
  planned_start: string;
  interval_hours: number;
  duration_hours?: number | null;
  quantity: number;
  assignments: Pick<JobOrderAssignment, 'driver_id' | 'vehicle_id' | 'co_driver_id'>[];
}

export interface AssignmentProblem { line_no: number; trip_number: number; by: 'driver' | 'truck'; message: string }

export interface AssignSkip { trip_id: string; ref_id: string | null; code: string; message: string }
