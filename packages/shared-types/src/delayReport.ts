/**
 * Daily delay report (one row per trip; a round trip's two legs make one row, transit time planned vs taken) — the shapes the API returns
 * (GET /reports/delays/transit) and the web dashboard and operator app read. Built in
 * backend services/reports/transitDelayReport.ts.
 */

export type TransitStatus = 'late' | 'on_time' | 'no_times' | 'no_plan';
export type TransitGroupBy = 'driver' | 'vehicle' | 'route' | 'customer';

export interface TransitRow {
  trip_id: string;
  trip_ref: string | null;
  shipment_no: string | null;
  /** 'round' when the row is a round trip's two legs together (see legs_detail). */
  leg: 'out' | 'return' | 'round';
  /** A round trip's legs one by one; absent for a one-leg trip. */
  legs_detail?: TransitLegPart[];
  /** Day the trip started (else its planned start), ISO. */
  date: string | null;
  route: string;
  customer_id: string | null;
  customer: string;
  driver_id: string | null;
  driver: string;
  vehicle_id: string | null;
  vehicle: string;
  vehicle_type: string;
  /** Pictures for the report's faces (relative media paths; null = initials). */
  customer_logo?: string | null;
  driver_avatar?: string | null;
  vehicle_image?: string | null;
  vendor: string;
  third_party: boolean;
  departed_at: string | null;
  arrived_at: string | null;
  plan_min: number | null;
  actual_min: number | null;
  /** actual − plan, minutes (negative = faster than planned); null without both. */
  delay_min: number | null;
  status: TransitStatus;
  reason: string | null;
  reason_note: string | null;
}

export interface TransitLegPart {
  leg: 'out' | 'return';
  route: string;
  departed_at: string | null;
  arrived_at: string | null;
  plan_min: number | null;
  actual_min: number | null;
  delay_min: number | null;
  status: TransitStatus;
}

export interface TransitSummary {
  /** Trips in the report (a round trip counts once). The name predates that. */
  legs: number;
  measured: number;
  late: number;
  on_time: number;
  /** Share of measured legs that were late, 0–100, null when none were measured. */
  pct_late: number | null;
  /** Share of measured legs on time, 0–100, null when none were measured. */
  pct_on_time: number | null;
  /** Average delay of the late legs, minutes. */
  avg_late_min: number | null;
  worst: { delay_min: number; trip_ref: string | null; date: string | null; route: string } | null;
  grace_min: number;
}

export interface TransitGroup {
  key: string;
  label: string;
  /** The customer's logo, driver's photo or truck's picture; null for a route or none. */
  image?: string | null;
  legs: number;
  measured: number;
  late: number;
  pct_late: number | null;
  pct_on_time: number | null;
  avg_late_min: number | null;
  worst_min: number | null;
  avg_plan_min: number | null;
  avg_actual_min: number | null;
}

export interface FilterOption { id: string; label: string; count: number; image?: string | null }

export interface TransitQuery {
  startDate?: string;
  endDate?: string;
  customer_id?: string;
  driver_id?: string;
  vehicle_id?: string;
  route?: string;
  only_late?: string | boolean;
  third_party?: string; // 'own' | 'hired'
}

export interface TransitReport {
  rows: TransitRow[];
  summary: TransitSummary;
  groups: Record<TransitGroupBy, TransitGroup[]>;
  options: { customers: FilterOption[]; drivers: FilterOption[]; vehicles: FilterOption[]; routes: FilterOption[] };
  range: { start: string; end: string; timezone: string };
  truncated: boolean;
}
