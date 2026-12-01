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
