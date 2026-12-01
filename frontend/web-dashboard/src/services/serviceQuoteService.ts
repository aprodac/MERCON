/** Service quotes (Multi-service round 2, phase 3): /job-orders/quotes. */
import { api, ApiResponse } from '@/lib/api';
import type { ServiceQuote, ServiceQuotePayload, ServiceQuoteState } from '@mercon/shared-types';

export interface QuotesSummary {
  counts: Record<ServiceQuoteState, number>;
  waiting_value: number;
  won_this_month: { count: number; value: number };
  win_rate: number | null;
  to_order: number;
}

const data = <T,>(p: Promise<{ data: ApiResponse<T> }>) => p.then((r) => r.data.data);

export const serviceQuoteService = {
  list: (params: { status?: ServiceQuoteState | 'Open'; customer_id?: string; search?: string } = {}) =>
    api.get('/job-orders/quotes', { params }).then((r) => r.data as { data: ServiceQuote[]; summary: QuotesSummary; today: string }),
  get: (id: string) => data<ServiceQuote>(api.get(`/job-orders/quotes/${encodeURIComponent(id)}`)),
  create: (p: ServiceQuotePayload) => data<ServiceQuote>(api.post('/job-orders/quotes', p)),
  update: (id: string, p: ServiceQuotePayload) => data<ServiceQuote>(api.put(`/job-orders/quotes/${id}`, p)),
  send: (id: string) => data<ServiceQuote>(api.post(`/job-orders/quotes/${id}/send`)),
  accept: (id: string) => data<ServiceQuote>(api.post(`/job-orders/quotes/${id}/accept`)),
  reject: (id: string, reason: string) => data<ServiceQuote>(api.post(`/job-orders/quotes/${id}/reject`, { reason })),
  reopen: (id: string) => data<ServiceQuote>(api.post(`/job-orders/quotes/${id}/reopen`)),
  order: (id: string) => api.post(`/job-orders/quotes/${id}/order`).then((r) => r.data as { data: ServiceQuote; order: { id: string; ref_id: string } }),
  remove: (id: string) => api.delete(`/job-orders/quotes/${id}`),
  /** Downloads the customer PDF. */
  async pdf(q: { id: string; ref_id: string }) {
    const res = await api.get(`/job-orders/quotes/${q.id}/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${q.ref_id}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
