/**
 * Customers' agreed rates for equipment and manpower types (Multi-service round 2, phase 2).
 * GET /job-orders/rates lists them; GET /job-orders/catalogue?customer_id= adds each type's rate in
 * force as `agreed`, and a job order line priced from it carries `service_rate_id`.
 */
export type AgreedRateUnit = 'Hour' | 'Day' | 'Job';
export type AgreedRateState = 'in_force' | 'upcoming' | 'expired' | 'off';

export interface AgreedRate {
  id: string;
  customer: { id: string; name: string };
  type: { id: string; name: string };
  service: { id: string; name: string; kind: 'Equipment' | 'Manpower' | 'Transport' };
  rate_unit: AgreedRateUnit;
  unit_price: number;
  unit_cost: number | null;
  /** YYYY-MM-DD, inclusive; null = open. */
  valid_from: string | null;
  valid_to: string | null;
  notes: string | null;
  is_active: boolean;
  state: AgreedRateState;
  /** Order lines priced from it. */
  used_on: number;
  updatedAt: string;
}

/** A catalogue type's agreed rate for the customer on the order (catalogue `agreed`). */
export interface AgreedPrice {
  id: string;
  rate_unit: AgreedRateUnit;
  unit_price: number;
  unit_cost: number | null;
  valid_to: string | null;
  notes: string | null;
}

export interface AgreedRatePayload {
  customer_id: string;
  type_id: string;
  rate_unit: AgreedRateUnit;
  unit_price: number;
  unit_cost?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  notes?: string | null;
  is_active?: boolean;
}

/** "SAR 450 / hour", "SAR 300 / day", "SAR 12,000 / job". */
export function agreedRateText(r: { unit_price: number; rate_unit: AgreedRateUnit }): string {
  return `SAR ${r.unit_price.toLocaleString('en-US', { maximumFractionDigits: 2 })} / ${r.rate_unit === 'Hour' ? 'hour' : r.rate_unit === 'Day' ? 'day' : 'job'}`;
}
