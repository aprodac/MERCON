/**
 * Driver leave (server module `driver-leave`, opt-in). Driver app: GET/POST /mobile/leave and
 * POST /mobile/leave/:id/cancel. Operator app: /driver-leave (list, approve, reject, cancel).
 * A 403 MODULE_DISABLED means the deployment doesn't use leave: hide the screens.
 */
import { api } from './api';

export const LEAVE_TYPES = ['Annual', 'Sick', 'Emergency', 'Unpaid', 'Other'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export type LeaveStatus = 'Requested' | 'Approved' | 'Rejected' | 'Cancelled';

export interface LeaveTrip { id: string; ref: string | null; status: string; start: string }
export interface Leave {
  id: string;
  driver: { id: string; ref: string | null; name: string; phone: string | null; avatar_url: string | null; status: string };
  type: LeaveType;
  type_label: string;
  start_date: string;
  end_date: string;
  range_text: string;
  days: number;
  status: LeaveStatus;
  reason: string | null;
  from_driver: boolean;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  trips?: LeaveTrip[];
  state?: 'past' | 'now' | 'ahead' | null;
}

/** Colour per kind of leave — same hues as the web calendar. */
export const LEAVE_COLOR: Record<LeaveType, { fg: string; bg: string }> = {
  Annual: { fg: '#7C3AED', bg: '#F3E8FF' },
  Sick: { fg: '#E11D48', bg: '#FFE4E6' },
  Emergency: { fg: '#D97706', bg: '#FEF3C7' },
  Unpaid: { fg: '#475569', bg: '#F1F5F9' },
  Other: { fg: '#0D9488', bg: '#CCFBF1' },
};

/** Translation keys (shared/lib/translations.ts) for the kinds and states. */
export const LEAVE_TYPE_KEY: Record<LeaveType, string> = {
  Annual: 'leave_type_annual', Sick: 'leave_type_sick', Emergency: 'leave_type_emergency', Unpaid: 'leave_type_unpaid', Other: 'leave_type_other',
};
export const LEAVE_STATUS_KEY: Record<LeaveStatus, string> = {
  Requested: 'leave_status_waiting', Approved: 'leave_status_approved', Rejected: 'leave_status_rejected', Cancelled: 'leave_status_cancelled',
};

export const isModuleOff = (e: unknown) => (e as any)?.response?.status === 403 && (e as any)?.response?.data?.error?.code === 'MODULE_DISABLED';

/** "YYYY-MM-DD" ↔ the DD/MM/YYYY the shared date picker uses. */
export const toPickerDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const fromPickerDate = (s: string) => { const [dd, mm, yy] = s.split('/'); return `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`; };
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const daySpan = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
export const localToday = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

const data = <T,>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

/** Driver app: own leave. */
export const myLeaveApi = {
  list: () => data<{ items: Leave[]; today: string }>(api.get('/mobile/leave')),
  request: (p: { type: LeaveType; start_date: string; end_date: string; reason?: string | null }) => data<Leave>(api.post('/mobile/leave', p)),
  takeBack: (id: string) => data<Leave>(api.post(`/mobile/leave/${id}/cancel`)),
};

/** Operator app: everyone's leave. */
export const leaveApi = {
  list: (status: 'Requested' | 'Upcoming' | 'All') =>
    data<{ items: Leave[]; counts: { requested: number; on_leave_today: number; upcoming: number }; today: string }>(api.get('/driver-leave', { params: { status } })),
  approve: (id: string, note?: string) => data<Leave>(api.post(`/driver-leave/${id}/approve`, { note: note || null })),
  reject: (id: string, note?: string) => data<Leave>(api.post(`/driver-leave/${id}/reject`, { note: note || null })),
  cancel: (id: string, note?: string) => data<Leave>(api.post(`/driver-leave/${id}/cancel`, { note: note || null })),
};
