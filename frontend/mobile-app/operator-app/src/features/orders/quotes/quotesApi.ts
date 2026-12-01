/** Service quotes on the phone (Multi-service round 2, phase 3): /job-orders/quotes. */
import { api } from '@mercon/mobile-shared/lib/api';
import type { ServiceQuote, ServiceQuotePayload, ServiceQuoteState } from '@mercon/shared-types';
import { shareApiPdf } from '@/features/quotations/services/quotationPdf';

export const QUOTES_KEY = ['job-orders', 'quotes'] as const;

export interface QuotesSummary {
  counts: Record<ServiceQuoteState, number>;
  waiting_value: number;
  won_this_month: { count: number; value: number };
  win_rate: number | null;
  to_order: number;
}

const problem = (e: any): never => {
  const msg = e?.response?.data?.error?.details?.[0]?.message ?? e?.response?.data?.error?.message ?? e?.message ?? 'Something went wrong';
  throw new Error(msg);
};

export const quotesApi = {
  async list(): Promise<{ data: ServiceQuote[]; summary: QuotesSummary }> {
    try { const { data } = await api.get('/job-orders/quotes'); return { data: data.data ?? [], summary: data.summary }; } catch (e) { return problem(e); }
  },
  async get(id: string): Promise<ServiceQuote> {
    try { return (await api.get(`/job-orders/quotes/${encodeURIComponent(id)}`)).data.data; } catch (e) { return problem(e); }
  },
  async save(id: string | null, body: ServiceQuotePayload): Promise<ServiceQuote> {
    try { return (id ? await api.put(`/job-orders/quotes/${id}`, body) : await api.post('/job-orders/quotes', body)).data.data; } catch (e) { return problem(e); }
  },
  async move(id: string, action: 'send' | 'accept' | 'reopen'): Promise<ServiceQuote> {
    try { return (await api.post(`/job-orders/quotes/${id}/${action}`)).data.data; } catch (e) { return problem(e); }
  },
  async reject(id: string, reason: string): Promise<ServiceQuote> {
    try { return (await api.post(`/job-orders/quotes/${id}/reject`, { reason })).data.data; } catch (e) { return problem(e); }
  },
  async order(id: string): Promise<{ data: ServiceQuote; order: { id: string; ref_id: string } }> {
    try { return (await api.post(`/job-orders/quotes/${id}/order`)).data; } catch (e) { return problem(e); }
  },
  async remove(id: string): Promise<void> {
    try { await api.delete(`/job-orders/quotes/${id}`); } catch (e) { return problem(e); }
  },
  share: (q: { id: string; ref_id: string }) => shareApiPdf(`/job-orders/quotes/${q.id}/pdf`, q.ref_id, `Send ${q.ref_id}`),
};
