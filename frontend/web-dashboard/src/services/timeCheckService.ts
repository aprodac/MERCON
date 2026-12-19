/**
 * Check timestamp — the office confirms (or fixes) the stop time of every driver send:
 * customer-app screenshots (JD, iMile) and our own customers' trip-log photos (Shipa, Horizon, …).
 * The same endpoints the operator app's Check timestamp uses (backend tripLogController,
 * documentController.getTimesToCheck, tripController.confirmEvidenceTime). Admin + Operator.
 */
import { api } from '@/lib/api';

/** One send still to check, with its trip (GET /trips/times-to-check). */
export interface TimeToCheck {
  id: string;
  entity_id: string;
  kind: 'screenshot' | 'photo';
  created_at: string;
  thumb: string | null;
  trip: {
    ref_id: string;
    customer: string | null;
    plate: string | null;
    driver: string | null;
    from: string | null;
    to: string | null;
    round: boolean;
    planned_start: string | null;
    customer_app: boolean;
  };
}

export type Kind = 'Pickup' | 'Dropoff';

export type LogEntryToStopBody =
  ({ action: 'new'; name: string; stop_type: Kind; after_stop_id?: string } | { action: 'attach'; stop_id: string; stop_type?: Kind })
  & { arrive_at?: string; depart_at?: string; needs_check?: boolean };

export interface AutoCheckResult {
  read: number;
  checked: number;
  left: number;
  reader: boolean;
  failed?: number;
  error?: string | null;
  unsure?: number;
  no_times?: number;
}

const enc = encodeURIComponent;

export const timeCheckService = {
  async timesToCheck(): Promise<TimeToCheck[]> {
    const { data } = await api.get('/trips/times-to-check');
    return (data?.data ?? []) as TimeToCheck[];
  },

  /** Make a send a stop, or put it on one (POST /trips/:id/log/:entry/stop). */
  async logEntryToStop(tripId: string, entry: string, body: LogEntryToStopBody): Promise<{ stop_id: string }> {
    const { data } = await api.post(`/trips/${tripId}/log/${enc(entry)}/stop`, body);
    return data.data;
  },

  /** Take a send off its stop. `keepStop`: the screenshot is being removed, the stop stays. */
  async logEntryOffStop(tripId: string, entry: string, opts: { keepStop?: boolean } = {}): Promise<void> {
    await api.delete(`/trips/${tripId}/log/${enc(entry)}/stop`, opts.keepStop ? { params: { keep_stop: 1 } } : undefined);
  },

  /** One screenshot checked: the stop's times saved and that screenshot marked checked. */
  async confirmStopTime(tripId: string, stopId: string, documentId: string, times: { actual_arrival?: string; actual_departure?: string } = {}): Promise<void> {
    await api.patch(`/trips/${tripId}/stops/${stopId}/confirm-time`, { document_id: documentId, ...times });
  },

  /** A send by mistake → Recently deleted (restorable). */
  async deleteTripPhoto(tripId: string, docId: string): Promise<void> {
    await api.delete(`/trips/${tripId}/photos/${docId}`);
  },

  /**
   * The office adds pictures: to send `entry`, or `'new'` for a send of its own (on no stop yet,
   * to check like the driver's). One document per picture, so each shows on its own. Returns the
   * send's id.
   */
  async addPictures(tripId: string, files: File[], entry: string | 'new'): Promise<string> {
    let into = entry;
    for (const f of files) {
      const form = new FormData();
      form.append('file', f);
      form.append('entity_type', 'Trip');
      form.append('entity_id', tripId);
      form.append('doc_type', 'Waybill');
      form.append('log_entry', into);
      const { data } = await api.post('/documents', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 });
      const id = (data?.data?.ai_extracted_json as { log_entry?: string } | null)?.log_entry;
      if (id) into = id;
    }
    return into;
  },

  /** "Fill with AI": read the screenshots and save every sure time. */
  async autoCheck(tripId: string): Promise<AutoCheckResult> {
    const { data } = await api.post(`/trips/${tripId}/log/auto-check`, {}, { timeout: 120_000 });
    return data.data;
  },

  /** Read one send's screenshots with AI now; nothing is saved. */
  async readEntry(tripId: string, entry: string): Promise<{ docs: { id: string; read: unknown }[] }> {
    const { data } = await api.post(`/trips/${tripId}/log/${enc(entry)}/read`, {}, { timeout: 60_000 });
    return data.data;
  },

  /** Admin only: mark every send still to check on the trip as checked, without times. */
  async dismissTrip(tripId: string): Promise<number> {
    const { data } = await api.post(`/trips/${tripId}/screenshots/dismiss`);
    return Number(data?.data?.dismissed ?? 0);
  },
};
