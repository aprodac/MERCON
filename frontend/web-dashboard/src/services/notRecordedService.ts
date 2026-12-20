/**
 * Not recorded — trips from past days the driver never started in the app (usually done on the
 * road without opening it). The driver app no longer offers them; the office completes them here,
 * or opens one to cancel / reassign it. Same endpoints as the operator app (backend
 * notRecordedTripsController). Admin + Operator.
 */
import { api } from '@/lib/api';

export interface NotRecordedTrip {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: string | null;
  planned_end: string | null;
  driver: { id: string; name: string; phone: string | null; avatar_url: string | null } | null;
  plate: string | null;
  customer: string | null;
  from: string | null;
  to: string | null;
}

export const notRecordedService = {
  async list(): Promise<NotRecordedTrip[]> {
    const { data } = await api.get('/trips/not-recorded');
    return (data?.data ?? []) as NotRecordedTrip[];
  },
  /** Marks trips completed at their planned times. */
  async complete(tripIds: string[]): Promise<{ completed: string[]; skipped: number; message: string }> {
    const { data } = await api.post('/trips/not-recorded/complete', { trip_ids: tripIds });
    return data.data;
  },
};
