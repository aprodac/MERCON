/**
 * Service quotes (Multi-service round 2, phase 3): a quote for a job with several services
 * (transport, equipment, manpower), sent to the customer as a PDF and, once accepted, turned into
 * a job order with the same lines. GET /job-orders/quotes. Line and total sums live here so the
 * server, the web and the phone always agree.
 */
import type { Cue, Look } from './multiServiceLook';

export type ServiceQuoteStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected';
/** What the quote shows as: its status, or `Expired` once a sent quote is past its date. */
export type ServiceQuoteState = ServiceQuoteStatus | 'Expired';
export type QuoteService = 'Transport' | 'Equipment' | 'Manpower';
export type QuoteRateUnit = 'Trip' | 'Hour' | 'Day' | 'Job';

export interface ServiceQuoteLine {
  id?: string;
  line_no: number;
  service: QuoteService;
  service_type_id: string | null;
  /** Answers to the catalogue type's questions, passed to the order. */
  spec_values: Record<string, string | boolean> | null;
  service_rate_id: string | null;
  /** Transport: the customer's lane quotation behind the price. */
  quotation_id: string | null;
  description: string;
  /** Trips, machines or people. */
  quantity: number;
  rate_unit: QuoteRateUnit;
  /** Hours or days each; null for a trip or a whole job. */
  planned_units: number | null;
  unit_price: number;
  unit_cost: number | null;
  amount: number;
  fulfilment: 'OwnFleet' | 'ThirdParty';
  site_name: string | null;
  origin_location_id: string | null;
  destination_location_id: string | null;
  vehicle_type: string | null;
  planned_start: string | null;
  notes: string | null;
}

export interface ServiceQuote {
  id: string;
  ref_id: string;
  customer: { id: string; name: string };
  status: ServiceQuoteStatus;
  state: ServiceQuoteState;
  quote_date: string;
  valid_until: string | null;
  subject: string | null;
  contact_name: string | null;
  notes: string | null;
  terms: string | null;
  tax_rate: number;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  /** Our cost and margin, for the office only (never printed). */
  cost: number;
  margin_pct: number | null;
  sent_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  reject_reason: string | null;
  order: { id: string; ref_id: string; status: string } | null;
  services: QuoteService[];
  lines: ServiceQuoteLine[];
  createdAt: string;
  updatedAt: string;
}

export interface ServiceQuotePayload {
  customer_id: string;
  valid_until?: string | null;
  subject?: string | null;
  contact_name?: string | null;
  notes?: string | null;
  terms?: string | null;
  tax_rate?: number;
  lines: Omit<ServiceQuoteLine, 'id' | 'line_no' | 'amount'>[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** How many units one trip / machine / person is billed for: 1 for a trip or a whole job. */
export const quoteUnits = (l: { rate_unit: QuoteRateUnit; planned_units: number | null }) =>
  l.rate_unit === 'Trip' || l.rate_unit === 'Job' ? 1 : Math.max(0, l.planned_units ?? 0);

/** A line's price: quantity × units × unit price. */
export const quoteLineAmount = (l: { quantity: number; rate_unit: QuoteRateUnit; planned_units: number | null; unit_price: number }) =>
  r2(Math.max(0, l.quantity) * quoteUnits(l) * Math.max(0, l.unit_price));

/** A line's cost, when it has one. */
export const quoteLineCost = (l: { quantity: number; rate_unit: QuoteRateUnit; planned_units: number | null; unit_cost: number | null }) =>
  r2(Math.max(0, l.quantity) * quoteUnits(l) * Math.max(0, l.unit_cost ?? 0));

/** Subtotal, VAT and total of the lines at a VAT rate (%). */
export function quoteTotals(lines: { quantity: number; rate_unit: QuoteRateUnit; planned_units: number | null; unit_price: number; unit_cost: number | null }[], taxRate: number) {
  const subtotal = r2(lines.reduce((a, l) => a + quoteLineAmount(l), 0));
  const tax_amount = r2(subtotal * (taxRate / 100));
  const cost = r2(lines.reduce((a, l) => a + quoteLineCost(l), 0));
  return { subtotal, tax_amount, total_amount: r2(subtotal + tax_amount), cost, margin_pct: subtotal > 0 ? Math.round(((subtotal - cost) / subtotal) * 1000) / 10 : null };
}

/** "8 h × 2 machines", "3 days × 5 people", "4 trips", "whole job". */
export function quoteQtyText(l: { service: QuoteService; quantity: number; rate_unit: QuoteRateUnit; planned_units: number | null }): string {
  const who = l.service === 'Manpower' ? 'person' : l.service === 'Equipment' ? 'machine' : 'trip';
  const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : w === 'person' ? '' : 's'}`.replace(/(\d+) persons?$/, (_, x) => `${x} ${Number(x) === 1 ? 'person' : 'people'}`);
  if (l.rate_unit === 'Trip') return many(l.quantity, 'trip');
  if (l.rate_unit === 'Job') return l.quantity > 1 ? `whole job × ${many(l.quantity, who)}` : 'whole job';
  const u = l.planned_units ?? 0;
  const each = l.rate_unit === 'Hour' ? `${u} h` : `${u} day${u === 1 ? '' : 's'}`;
  return l.quantity > 1 ? `${each} × ${many(l.quantity, who)}` : each;
}

/** The state a quote shows: a sent quote past its valid-until day (YYYY-MM-DD, in the zone) is Expired. */
export function quoteState(q: { status: ServiceQuoteStatus; valid_until: string | null }, today: string): ServiceQuoteState {
  return q.status === 'Sent' && q.valid_until && q.valid_until < today ? 'Expired' : q.status;
}

const STATE_CUE: Record<ServiceQuoteState, Cue> = { Draft: 'quiet', Sent: 'info', Accepted: 'good', Rejected: 'bad', Expired: 'warn' };
const STATE_WORD: Record<ServiceQuoteState, string> = { Draft: 'Draft', Sent: 'Sent', Accepted: 'Accepted', Rejected: 'Rejected', Expired: 'Expired' };

/** The quote's state as a chip, in the Multi-service colours. */
export function quoteLook(state: ServiceQuoteState, hasOrder = false): Look {
  if (state === 'Accepted' && hasOrder) return { cue: 'good', label: 'Ordered', short: 'Ordered' };
  return { cue: STATE_CUE[state], label: STATE_WORD[state], short: STATE_WORD[state] };
}
