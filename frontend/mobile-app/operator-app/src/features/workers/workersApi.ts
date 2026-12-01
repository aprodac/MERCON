/**
 * Workers register (module job-orders, Admin + Operator): manpower for job orders — our own crew
 * and partners' people (third-party manpower). Same /api/workers as the web's Workers page.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { WorkerRecord, WorkersSummary } from '@mercon/shared-types';
import { ApiProblem } from '../costs/costsApi';

const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(err?.code ?? 'ERROR', err?.message ?? e?.message ?? 'Something went wrong. Try again.');
};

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

export const WORKERS_KEY = ['workers'] as const;

export const workersApi = {
  /** Every worker (active and not) with the counts and the trades in use; the screen filters. */
  async list(): Promise<{ rows: WorkerRecord[]; summary: WorkersSummary; trades: string[] }> {
    try {
      const { data } = await api.get('/workers', { params: { active: 'all' } });
      return { rows: data.data ?? [], summary: data.summary, trades: data.trades ?? [] };
    } catch (e) { return problem(e); }
  },
  async get(id: string): Promise<WorkerRecord> {
    try { return (await api.get(`/workers/${id}`)).data.data; } catch (e) { return problem(e); }
  },
  async create(body: WorkerPayload): Promise<WorkerRecord> {
    try { return (await api.post('/workers', body)).data.data; } catch (e) { return problem(e); }
  },
  async update(id: string, body: Partial<WorkerPayload>): Promise<WorkerRecord> {
    try { return (await api.patch(`/workers/${id}`, body)).data.data; } catch (e) { return problem(e); }
  },
  async remove(id: string): Promise<void> {
    try { await api.delete(`/workers/${id}`); } catch (e) { return problem(e); }
  },
};
