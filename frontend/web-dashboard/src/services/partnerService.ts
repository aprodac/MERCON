import { api, ApiResponse } from '@/lib/api';

/** Mirrors backend/api-server/src/services/partnerLink.ts (PartnerTripView). */
export interface PartnerStop {
  id: string;
  sequence: number;
  leg: number;
  type: 'Pickup' | 'Dropoff' | 'Rest' | 'Refuel';
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  planned_at: string | null;
  arrived_at: string | null;
  left_at: string | null;
  photos: number;
}

export interface PartnerTrip {
  ref_id: string | null;
  customer: string | null;
  partner: string | null;
  driver_name: string | null;
  plate: string | null;
  status: string;
  stops: PartnerStop[];
  next_stop_id: string | null;
}

export interface PartnerStepResult {
  stop_id: string;
  step: 'arrived' | 'left';
  time_set: boolean;
  status: string;
  status_changed: boolean;
  document_id: string | null;
  all_done: boolean;
}

const base = (token: string) => `/public/partner/${encodeURIComponent(token)}`;

/** A third-party driver's one-trip page (/p/:token). No login: the token is the permission. */
export const partnerService = {
  async get(token: string, open = false): Promise<PartnerTrip> {
    const res = await api.get<ApiResponse<PartnerTrip>>(base(token), { params: open ? { open: 1 } : undefined });
    return res.data.data;
  },

  async step(
    token: string,
    body: { stop_id: string; step: 'arrived' | 'left'; file?: File | null; lat?: number; lng?: number },
    onProgress?: (fraction: number) => void,
  ): Promise<{ result: PartnerStepResult; trip: PartnerTrip | null }> {
    const form = new FormData();
    form.append('stop_id', body.stop_id);
    form.append('step', body.step);
    if (body.lat != null && body.lng != null) {
      form.append('lat', String(body.lat));
      form.append('lng', String(body.lng));
    }
    if (body.file) form.append('file', body.file);
    const res = await api.post<ApiResponse<{ result: PartnerStepResult; trip: PartnerTrip | null }>>(`${base(token)}/step`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180_000,
      onUploadProgress: (e) => (e.total && onProgress ? onProgress(e.loaded / e.total) : undefined),
    });
    return res.data.data;
  },

  async location(token: string, p: { lat: number; lng: number; accuracy_m?: number; speed_kph?: number; heading?: number }): Promise<void> {
    await api.post(`${base(token)}/location`, p);
  },
};
