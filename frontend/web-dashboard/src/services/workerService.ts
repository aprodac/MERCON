import { api, ApiResponse } from '@/lib/api';
import type { WorkerRecord, WorkersSummary } from '@mercon/shared-types';

/** Workers register (job orders manpower): our own staff and partners' people. /api/workers. */

export interface WorkerListParams {
  search?: string;
  /** own · partner · a partner's id */
  provider?: string;
  trade?: string;
  iqama?: 'due' | 'expired' | 'missing' | 'all';
  active?: 'true' | 'false' | 'all';
  /** busy = on a job today · free = not */
  today?: 'busy' | 'free';
}

export interface WorkerPayload {
  name: string;
  trade?: string | null;
  phone?: string | null;
  nationality?: string | null;
  iqama_number?: string | null;
  /** YYYY-MM-DD */
  iqama_expiry?: string | null;
  cost_per_hour?: number | null;
  cost_per_day?: number | null;
  provider_id?: string | null;
  notes?: string | null;
  is_active?: boolean;
}

export const workerService = {
  async list(params: WorkerListParams = {}) {
    const res = await api.get<ApiResponse<WorkerRecord[]> & { summary: WorkersSummary; trades: string[] }>('/workers', { params });
    return res.data;
  },
  async get(id: string) {
    const res = await api.get<ApiResponse<WorkerRecord>>(`/workers/${id}`);
    return res.data.data;
  },
  async create(body: WorkerPayload) {
    const res = await api.post<ApiResponse<WorkerRecord>>('/workers', body);
    return res.data.data;
  },
  async update(id: string, body: Partial<WorkerPayload>) {
    const res = await api.patch<ApiResponse<WorkerRecord>>(`/workers/${id}`, body);
    return res.data.data;
  },
  async remove(id: string) {
    await api.delete(`/workers/${id}`);
  },
};
