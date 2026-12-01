/**
 * Job order work by day (Multi-service round 2): every machine and crew booked on a range of days,
 * for the operator Home's "Working today" and the planning board. GET /job-orders/work.
 */
import type { IqamaStatus } from './workers';

export interface WorkBoardCrewMember {
  id: string;
  name: string;
  is_lead: boolean;
  iqama_status: IqamaStatus;
  /** Booked on another work entry on one of the same days. */
  clash: boolean;
}

export interface WorkBoardItem {
  id: string;
  work_no: number;
  status: 'Planned' | 'InProgress' | 'Done' | 'Cancelled';
  /** Planned to start more than 30 minutes ago and not started. */
  late: boolean;
  service: 'Equipment' | 'Manpower';
  /** "Crane 50 TON", "Riggers" — the line's type, else the service. */
  what: string;
  fulfilment: 'Own' | 'ThirdParty';
  partner: string | null;
  site_name: string | null;
  rate_unit: string;
  resource_label: string | null;
  operator_name: string | null;
  headcount: number;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  /** Calendar days (YYYY-MM-DD, deployment time zone) the work takes up, within the range asked. */
  days: string[];
  order: { id: string; ref_id: string | null; customer: string | null };
  crew: WorkBoardCrewMember[];
  /** Timesheet days filled and waiting for the client's signature. */
  days_to_sign: number;
}

export interface WorkBoard {
  from: string;
  to: string;
  /** Today in the deployment time zone. */
  today: string;
  data: WorkBoardItem[];
}

/* ─── The planning board (Multi-service round 2, phase 4): GET /job-orders/board ─── */

export interface BoardBlock {
  id: string;
  kind: 'trip' | 'work';
  /** "TRP-0102" / "ORD-0031 · Crane 50 TON 1" */
  ref: string;
  title: string;
  status: string;
  start: string | null;
  end: string | null;
  /** Days (YYYY-MM-DD) in the range the booking takes up. */
  days: string[];
  order_id: string | null;
  trip_id: string | null;
  /** Days on this row where it clashes with another booking. */
  clash_days: string[];
}

export interface BoardRow {
  id: string;
  label: string;
  sub: string | null;
  partner: string | null;
  iqama_status?: IqamaStatus;
  blocks: BoardBlock[];
  /** Days in the range with nothing booked. */
  free_days: string[];
}

export interface BoardGroup { key: 'trucks' | 'drivers' | 'workers' | 'machines' | 'crews'; title: string; rows: BoardRow[] }

export interface PlanningBoard {
  from: string;
  to: string;
  today: string;
  /** The company's time zone (IANA), for the booking times. */
  tz: string;
  days: string[];
  /** Trips (trucks, drivers) are on the board only while the Trips module is on. */
  trips_on: boolean;
  groups: BoardGroup[];
  summary: { clashes: number; free_on: string; free_trucks: number; free_drivers: number; free_workers: number; crews_to_name: number };
}
