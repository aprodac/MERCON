/**
 * Job orders (module `job-orders`, Admin + Operator) — the web's Orders pages on the phone.
 * One customer order with several services: transport (run as ordinary trips), equipment and
 * manpower (work entries started and finished on site — from here or the web). New orders:
 * create/CreateOrderScreen.tsx (the web's New order, without catalogue fields and driver picking).
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { CrewClash, CrewMember, CrewOptions, CrewPayload, TimesheetDayPayload, TimesheetSignPayload, TimesheetView, WorkBoard, WorkTimesheetState, AgreedPrice, AgreedRate, AgreedRatePayload } from '@mercon/shared-types';
import { ApiProblem } from '../costs/costsApi';

const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(err?.code ?? 'ERROR', err?.message ?? e?.message ?? 'Something went wrong. Try again.');
};

export type OrderStatus = 'Draft' | 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';
export type OrderService = 'Transport' | 'Equipment' | 'Manpower';
export type RateUnit = 'Trip' | 'Hour' | 'Day' | 'Job';
export type WorkStatus = 'Planned' | 'InProgress' | 'Done' | 'Cancelled';

export interface OrderMoney { price: number; driver_pay: number; subcontract: number; operating: number; expenses: number; cost: number; margin: number; margin_pct: number | null }
export interface OrderProgress { wanted: number; active: number; started: number; done: number; missing: number }

export interface OrderTrip {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: string | null;
  planned_end: string | null;
  driver: { id: string; name: string } | null;
  vehicle: { id: string; plate: string } | null;
  is_third_party: boolean;
  partner: { name: string | null; driver: string | null; plate: string | null } | null;
  arrived_at: string | null;
  unloaded_at: string | null;
  price: number;
  cost: number;
}

export interface OrderWork {
  id: string;
  work_no: number;
  status: WorkStatus;
  headcount: number;
  planned_start: string | null;
  actual_start: string | null;
  actual_end: string | null;
  billed_units: number;
  resource_label: string | null;
  operator_name: string | null;
  reference: string | null;
  late: boolean;
  price: number;
  cost: number;
  /** The invoice it is on, if any — billed work can't be reopened. */
  invoice?: { id: string; ref_id: string | null; status: string } | null;
  /** Named crew from the workers register (a machine's operator); lead first. */
  members?: CrewMember[];
  /** Members also booked on another work entry the same day. */
  crew_clashes?: number;
  /** Signed daily timesheets: when `units` is set it is the whole entry's billed units. */
  timesheet?: WorkTimesheetState;
  /** The partner's supplier bill this work is on (partner lines). */
  partner_bill?: { id: string; ref_id: string | null; status: string } | null;
}

/** What we owe partners for their equipment / manpower on the order (order page only). */
export interface OrderPartnerBilling {
  to_bill_count: number;
  /** Before VAT. */
  to_bill_amount: number;
  no_cost_count: number;
  bills: { id: string; ref_id: string | null; status: string; provider: string | null }[];
}

export interface OrderInvoiceRef { id: string; ref_id: string | null; status: string; total_amount: number; balance_due: number; invoice_date: string }

export interface OrderBilling {
  to_bill_count: number;
  /** Before VAT. */
  to_bill_amount: number;
  no_price_count: number;
  invoiced_amount: number;
  outstanding: number;
  draft_invoice: OrderInvoiceRef | null;
  invoices: OrderInvoiceRef[];
}

export interface OrderLine {
  id: string;
  line_no: number;
  service: OrderService;
  resource_type: string | null;
  rate_unit: RateUnit;
  planned_units: number | null;
  site_name: string | null;
  needs_driver: number;
  /** Catalogue type the line was made from, and its answers ("Crates: 12 · Fragile: Yes"). */
  catalogue: { type: string; service: string } | null;
  specs_text: string;
  /** Transport: the lane, for ranking drivers who know it. */
  stops: { stop_type: string; location_id: string | null; location_name: string | null }[];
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
  works?: OrderWork[];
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
  services: OrderService[];
  billing: OrderBilling;
  lines: OrderLine[];
  progress: OrderProgress;
  attention: { needs_driver: number; missing: number; overdue: boolean; crew_clashes?: number; unsigned_days?: number };
  partner_billing?: OrderPartnerBilling | null;
  needs_attention: boolean;
  money: OrderMoney;
  planned: OrderMoney;
}

export interface OrdersSummary { counts: Record<OrderStatus, number>; open: number; attention: number; money: OrderMoney }

export const WORK_TEXT: Record<WorkStatus, string> = { Planned: 'Planned', InProgress: 'On site', Done: 'Done', Cancelled: 'Cancelled' };
export const WORK_TONE: Record<WorkStatus, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = { Planned: 'muted', InProgress: 'info', Done: 'good', Cancelled: 'bad' };

/** "8 h", "2 days", "whole job". */
export function unitsText(unit: RateUnit, n: number | null | undefined): string {
  if (unit === 'Job') return 'whole job';
  const v = n ?? 0;
  if (unit === 'Trip') return `${v} trip${v === 1 ? '' : 's'}`;
  return unit === 'Hour' ? `${v} h` : `${v} day${v === 1 ? '' : 's'}`;
}

/** "2 × Crane 50 TON · 8 h" / "3 × 10 TON". */
export function lineWhat(l: OrderLine): string {
  if (l.service === 'Transport') return `${l.quantity} × ${l.vehicle_type || 'truck'}`;
  return `${l.quantity} × ${l.resource_type ?? l.service} · ${unitsText(l.rate_unit, l.planned_units)}`;
}

export const STATUS_TEXT: Record<OrderStatus, string> = {
  Draft: 'Draft', Confirmed: 'Confirmed', InProgress: 'In progress', Completed: 'Completed', Cancelled: 'Cancelled',
};
export const STATUS_TONE: Record<OrderStatus, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  Draft: 'muted', Confirmed: 'warn', InProgress: 'info', Completed: 'good', Cancelled: 'bad',
};

/** A question a catalogue type asks on an order line (server: services/jobOrders/catalogue.ts FieldDef). */
export interface CatalogueField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'yesno' | 'date';
  options?: string[];
  unit?: string | null;
  required: boolean;
  hint?: string | null;
  on_invoice?: boolean;
}
export interface CatalogueType {
  id: string;
  serviceId: string;
  name: string;
  rate_unit: 'Trip' | 'Hour' | 'Day' | 'Job' | null;
  planned_units: number | null;
  unit_price: number | null;
  unit_cost: number | null;
  fields: CatalogueField[];
  /** Asked with a customer: their agreed rate in force (null = none). */
  agreed?: AgreedPrice | null;
}
export interface CatalogueService {
  id: string;
  name: string;
  kind: OrderService;
  own_allowed: boolean;
  partner_allowed: boolean;
  types: CatalogueType[];
}

/** One service of a new order — POST /job-orders `lines[]` (server: createJobOrderBody). */
export interface NewOrderLine {
  service: OrderService;
  /** Catalogue type and its answers (dates "YYYY-MM-DD", yes/no as booleans). */
  service_type_id?: string | null;
  spec_values?: Record<string, string | boolean> | null;
  /** Equipment / manpower: the customer's agreed rate the price came from. */
  service_rate_id?: string | null;
  /** Own fleet transport: who drives each trip, by trip number (null = later). */
  assignments?: ({ driver_id: string | null; vehicle_id: string | null } | null)[] | null;
  quotation_id?: string | null;
  origin_location_id?: string | null;
  destination_location_id?: string | null;
  driver_payout?: number | null;
  resource_type?: string | null;
  rate_unit?: 'Hour' | 'Day' | 'Job' | null;
  planned_units?: number | null;
  site_name?: string | null;
  quantity: number;
  unit_price?: number | null;
  fulfilment: 'OwnFleet' | 'ThirdParty';
  provider_id?: string | null;
  unit_cost?: number | null;
  planned_start: string;
  interval_hours?: number;
  notes?: string | null;
}

export interface NewOrder {
  customer_id: string;
  requested_by?: string | null;
  customer_reference?: string | null;
  needed_by?: string | null;
  notes?: string | null;
  lines: NewOrderLine[];
  /** true: confirm now and create the trips and work. */
  confirm: boolean;
}

export interface OrderSuggestions { requested_by: string[]; division: string[]; equipment: string[]; manpower: string[]; sites: string[] }

/** Confirmed or in progress. */
export const isOpenOrder = (o: Order) => o.status === 'Confirmed' || o.status === 'InProgress';

/** The numbers the Orders screen and the Home strip show, from one list (same query, same rules). */
export function summarize(all: Order[]) {
  const open = all.filter(isOpenOrder);
  const price = open.reduce((a, o) => a + o.money.price, 0);
  const margin = open.reduce((a, o) => a + o.money.margin, 0);
  return {
    open: open.length,
    attention: open.filter((o) => o.needs_attention).length,
    drafts: all.filter((o) => o.status === 'Draft').length,
    done: all.filter((o) => o.status === 'Completed').length,
    openValue: price,
    openMargin: margin,
    marginPct: price > 0 ? Math.round((margin / price) * 100) : null,
    tripsLeft: open.reduce((a, o) => a + (o.progress.wanted - o.progress.done), 0),
  };
}

/** The query both screens share. */
export const ORDERS_LIST_KEY = ['job-orders', 'list'] as const;

export const ordersApi = {
  /** Saves a draft, or confirms it straight away (trips and work are created; some may fail). */
  async create(body: NewOrder): Promise<{ order: Order; created: number; failed: { line_no: number; trip_number: number; message: string }[] }> {
    try {
      const { data } = await api.post('/job-orders', body);
      return { order: data.data, created: (data.trips?.created?.length ?? 0) + (data.trips?.work_created?.length ?? 0), failed: data.trips?.failed ?? [] };
    } catch (e) { return problem(e); }
  },
  /**
   * Before saving: would a picked driver or truck be double-booked (other trips, leave, or this
   * order's own trips)? Same rule as Create trip. One entry per clash.
   */
  async checkAssignments(lines: { line_no: number; planned_start: string; interval_hours: number; quantity: number; assignments: ({ driver_id: string | null; vehicle_id: string | null } | null)[] }[]): Promise<{ line_no: number; trip_number: number; by: 'driver' | 'truck'; message: string }[]> {
    try {
      const { data } = await api.post('/job-orders/check-assignments', { lines });
      return data.data ?? [];
    } catch (e) { return problem(e); }
  },
  /** Active services and types of the company's catalogue (Orders → Service catalogue on the web). */
  /** With a customer: each type carries their agreed rate in force (`agreed`). */
  async catalogue(customerId?: string | null): Promise<CatalogueService[]> {
    try {
      const { data } = await api.get('/job-orders/catalogue', { params: customerId ? { customer_id: customerId } : {} });
      return data.data ?? [];
    } catch (e) { return problem(e); }
  },
  /** Names used on earlier orders (requested by, equipment, workers, sites), for quick picks. */
  async suggestions(customerId?: string): Promise<OrderSuggestions> {
    try {
      const { data } = await api.get('/job-orders/suggestions', { params: customerId ? { customer_id: customerId } : {} });
      return data.data;
    } catch (e) { return problem(e); }
  },
  /** Machines and crews by day (Home's Working today, the planning board). Dates YYYY-MM-DD; default today and tomorrow. */
  async workBoard(from?: string, to?: string): Promise<WorkBoard> {
    try {
      const { data } = await api.get('/job-orders/work', { params: { ...(from ? { from } : {}), ...(to ? { to } : {}) } });
      return { from: data.from, to: data.to, today: data.today, data: data.data ?? [] };
    } catch (e) { return problem(e); }
  },
  /** Customers' agreed rates for equipment and manpower types. */
  async rates(params: { customer_id?: string; search?: string; all?: boolean } = {}): Promise<{ data: AgreedRate[]; summary: { in_force: number; customers: number; ending_soon: number } }> {
    try {
      const { data } = await api.get('/job-orders/rates', { params: { ...params, all: params.all ? 'true' : undefined } });
      return { data: data.data ?? [], summary: data.summary };
    } catch (e) { return problem(e); }
  },
  async saveRate(id: string | null, body: AgreedRatePayload): Promise<AgreedRate> {
    try {
      const { customer_id, type_id, ...rest } = body;
      const { data } = id ? await api.patch(`/job-orders/rates/${id}`, rest) : await api.post('/job-orders/rates', { customer_id, type_id, ...rest });
      return data.data;
    } catch (e) { return problem(e); }
  },
  async deleteRate(id: string): Promise<void> {
    try { await api.delete(`/job-orders/rates/${id}`); } catch (e) { return problem(e); }
  },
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
      return { order: data.data, created: (data.trips?.created?.length ?? 0) + (data.trips?.work_created?.length ?? 0), failed: data.trips?.failed ?? [] };
    } catch (e) { return problem(e); }
  },
  /**
   * Give trips of a confirmed order a driver and/or truck (not started, own fleet). A double
   * booking comes back in `skipped` with the reason unless `allow_clash`.
   */
  async assign(orderId: string, body: { trip_ids: string[]; driver_id?: string | null; vehicle_id?: string | null; allow_clash?: boolean }): Promise<{ order: Order; assigned: { trip_id: string; ref_id: string | null }[]; skipped: AssignSkip[] }> {
    try {
      const { data } = await api.post(`/job-orders/${encodeURIComponent(orderId)}/assign`, body);
      return { order: data.data, assigned: data.assigned ?? [], skipped: data.skipped ?? [] };
    } catch (e) { return problem(e); }
  },
  /** Bill what's done and not billed: a new draft invoice (VAT %), or added to the order's draft. */
  async invoice(orderId: string, taxRate?: number): Promise<{ order: Order; invoice: { id: string; ref_id: string | null; total_amount: number; updated: boolean }; added: number; noPrice: (string | null)[] }> {
    try {
      const { data } = await api.post(`/job-orders/${encodeURIComponent(orderId)}/invoice`, taxRate === undefined ? {} : { tax_rate: taxRate });
      return { order: data.data, invoice: data.invoice, added: (data.added?.trips ?? 0) + (data.added?.work ?? 0), noPrice: data.no_price ?? [] };
    } catch (e) { return problem(e); }
  },
  /** Workers that can be named on a work entry (own / the line's partner), with same-day bookings. */
  async crewOptions(orderId: string, workId: string): Promise<CrewOptions> {
    try {
      const { data } = await api.get(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/crew-options`);
      return data.data;
    } catch (e) { return problem(e); }
  },
  /**
   * Name the crew (replaces it). Someone on another work entry the same day comes back as
   * `clashes` (nothing saved) unless `allow_clash`.
   */
  async setCrew(orderId: string, workId: string, body: CrewPayload): Promise<{ order: Order; clashes?: undefined } | { order?: undefined; clashes: { worker_id: string; name: string; with: CrewClash[] }[] }> {
    try {
      const { data } = await api.put(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/crew`, body);
      return { order: data.data };
    } catch (e: any) {
      const err = e?.response?.data?.error;
      if (err?.code === 'CREW_CLASH') return { clashes: err.details?.clashes ?? [] };
      return problem(e);
    }
  },
  /** Draft a supplier bill per partner for their finished equipment / manpower not billed yet. */
  async billPartners(orderId: string, taxRate: number): Promise<{ order: Order; bills: { id: string; ref_id: string | null; provider: string; added: number; total_amount: number; updated: boolean }[]; noCost: string[]; needsAccount: boolean }> {
    try {
      const { data } = await api.post(`/job-orders/${encodeURIComponent(orderId)}/bill-partners`, { tax_rate: taxRate });
      return { order: data.data, bills: data.bills ?? [], noCost: data.no_cost ?? [], needsAccount: !!data.needs_account };
    } catch (e) { return problem(e); }
  },
  /** A work entry's daily timesheets, its crew and the signed summary. */
  async timesheets(orderId: string, workId: string): Promise<TimesheetView> {
    try { return (await api.get(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/timesheets`)).data.data; } catch (e) { return problem(e); }
  },
  async saveTimesheetDay(orderId: string, workId: string, day: string, body: TimesheetDayPayload): Promise<Order> {
    try { return (await api.put(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/timesheets/${day}`, body)).data.data; } catch (e) { return problem(e); }
  },
  async signTimesheetDay(orderId: string, workId: string, day: string, body: TimesheetSignPayload): Promise<Order> {
    try { return (await api.post(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/timesheets/${day}/sign`, body)).data.data; } catch (e) { return problem(e); }
  },
  async unsignTimesheetDay(orderId: string, workId: string, day: string, reason: string): Promise<Order> {
    try { return (await api.delete(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}/timesheets/${day}/sign`, { data: { reason } })).data.data; } catch (e) { return problem(e); }
  },
  /** Start / finish / cancel / reopen a machine's or crew's work. Finish without units bills the times. */
  async work(orderId: string, workId: string, body: { action: 'start' | 'finish' | 'cancel' | 'reopen'; resource_label?: string | null; reference?: string | null }): Promise<Order> {
    try {
      const { data } = await api.patch(`/job-orders/${encodeURIComponent(orderId)}/work/${workId}`, body);
      return data.data;
    } catch (e) { return problem(e); }
  },
};

/** Whether invoices are switched on (the billing card hides otherwise). */
export async function invoicesEnabled(): Promise<boolean> {
  try {
    const { data } = await api.get('/settings');
    const mods: unknown = data?.data?.enabledModules;
    return !Array.isArray(mods) || mods.includes('invoices');
  } catch {
    return false;
  }
}

/** Whether Finance (supplier bills) is switched on — partners' bills on the order hide otherwise. */
export async function financeEnabled(): Promise<boolean> {
  try {
    const { data } = await api.get('/settings');
    const mods: unknown = data?.data?.enabledModules;
    return !Array.isArray(mods) || mods.includes('finance');
  } catch {
    return false;
  }
}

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

export interface AssignSkip { trip_id: string; ref_id: string | null; code: string; message: string }

/** Trips the order screen may (re)assign: not started yet, own fleet. */
export const canAssignTrip = (t: OrderTrip, orderConfirmed: boolean) =>
  orderConfirmed && !t.is_third_party && (t.status === 'Draft' || t.status === 'Scheduled');
