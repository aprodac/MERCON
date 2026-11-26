import { api, ApiResponse } from '@/lib/api';
import type { DriverLeaveStatus, DriverLeaveType } from '@mercon/shared-types';

/** Driver leave (module `driver-leave`): leave records and the drivers × days availability grid. */

export interface LeaveTrip { id: string; ref: string | null; status: string; start: string }

export interface DriverLeave {
  id: string;
  driver: { id: string; ref: string | null; name: string; phone: string | null; avatar_url: string | null; status: string };
  type: DriverLeaveType;
  type_label: string;
  start_date: string;
  end_date: string;
  range_text: string;
  days: number;
  status: DriverLeaveStatus;
  reason: string | null;
  from_driver: boolean;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  /** Open trips of the driver on those days (leave still ahead or running). */
  trips?: LeaveTrip[];
  /** Approved leave: over, running today, or still ahead. */
  state?: 'past' | 'now' | 'ahead' | null;
}

export interface LeaveList {
  items: DriverLeave[];
  counts: { requested: number; on_leave_today: number; upcoming: number };
  today: string;
}

export interface GridTrip { id: string; ref: string | null; status: string; start: string; route: string | null; co: boolean }
export interface GridCell {
  trips: GridTrip[];
  leave: { id: string; type: DriverLeaveType; label: string; status: DriverLeaveStatus; from: string; to: string } | null;
}
export interface Availability {
  from: string;
  to: string;
  today: string;
  days: { day: string; free: number; busy: number; on_leave: number }[];
  drivers: { id: string; ref: string | null; name: string; phone: string | null; avatar_url: string | null; status: string; plate: string | null; cells: Record<string, GridCell> }[];
}

export interface LeavePayload {
  driver_id: string;
  type: DriverLeaveType;
  start_date: string;
  end_date: string;
  reason?: string | null;
  approve?: boolean;
}

export type LeaveTab = 'Requested' | 'Upcoming' | 'All';

const data = <T,>(p: Promise<{ data: ApiResponse<T> }>) => p.then((r) => r.data.data);

export const driverLeaveService = {
  list: (status: LeaveTab, search?: string) => data<LeaveList>(api.get('/driver-leave', { params: { status, ...(search ? { search } : {}) } })),
  availability: (from: string, to: string, search?: string) => data<Availability>(api.get('/driver-leave/availability', { params: { from, to, ...(search ? { search } : {}) } })),
  preview: (driver_id: string, from: string, to: string, except?: string) =>
    data<{ trips: LeaveTrip[]; overlap: { id: string; status: DriverLeaveStatus; range_text: string } | null }>(api.get('/driver-leave/trips', { params: { driver_id, from, to, ...(except ? { except } : {}) } })),
  create: (p: LeavePayload) => data<DriverLeave>(api.post('/driver-leave', p)),
  update: (id: string, p: Partial<Omit<LeavePayload, 'driver_id' | 'approve'>>) => data<DriverLeave>(api.patch(`/driver-leave/${id}`, p)),
  approve: (id: string, note?: string) => data<DriverLeave>(api.post(`/driver-leave/${id}/approve`, { note: note || null })),
  reject: (id: string, note?: string) => data<DriverLeave>(api.post(`/driver-leave/${id}/reject`, { note: note || null })),
  cancel: (id: string, note?: string) => data<DriverLeave>(api.post(`/driver-leave/${id}/cancel`, { note: note || null })),
};

/** One colour per kind of leave, used in the grid, chips and legend. */
export const LEAVE_TONE: Record<DriverLeaveType, { fill: string; chip: string; dot: string }> = {
  Annual: { fill: 'bg-violet-500/90 text-white', chip: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300', dot: 'bg-violet-500' },
  Sick: { fill: 'bg-rose-500/90 text-white', chip: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300', dot: 'bg-rose-500' },
  Emergency: { fill: 'bg-amber-500/90 text-white', chip: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300', dot: 'bg-amber-500' },
  Unpaid: { fill: 'bg-slate-500/90 text-white', chip: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200', dot: 'bg-slate-500' },
  Other: { fill: 'bg-teal-500/90 text-white', chip: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300', dot: 'bg-teal-500' },
};
