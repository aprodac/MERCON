import { api } from '@/lib/api';
import type { QuotationTransitLeg, SavedTransitTime, TransitBand, TransitLeg } from '@mercon/shared-types';

export interface CustomerRouteTransits {
  customerId: string;
  name: string;
  quotations: { quotationId: string; number: number | null; name: string; legs: QuotationTransitLeg[] }[];
}

/** One route and truck size in detail (GET /customers/:id/transit-times/route). */
export interface TransitRouteDetail {
  key: string;
  leg: TransitLeg;
  size: string;
  days: number;
  trips: number;
  plannedMin: number | null;
  plannedSaved: boolean;
  actualAvgMin: number | null;
  /** The slowest 1 in 10 trips. */
  p90Min: number | null;
  tone: TransitBand | null;
  time: { loadingMin: number | null; roadMin: number | null; offloadMin: number | null; biggest: 'loading' | 'road' | 'offload' | null };
  recent: { tripId: string; ref: string | null; departedAt: string; actualMin: number; plannedMin: number | null }[];
}

export const transitService = {
  /** Every customer's quotation routes with the TT given, the actual average (90 days) and map points. */
  async overview(): Promise<CustomerRouteTransits[]> {
    const { data } = await api.get('/customers/transit-overview');
    return data.data ?? [];
  },
  /** Null when nobody drove the route in that size and no TT is set. */
  async route(customerId: string, key: string, days: number): Promise<TransitRouteDetail | null> {
    try {
      const { data } = await api.get(`/customers/${customerId}/transit-times/route`, { params: { key, days } });
      return data.data;
    } catch (err: any) {
      if (err?.response?.status === 404) return null;
      throw err;
    }
  },
  /** The TTs Create trip plans this customer's new trips with. */
  async saved(customerId: string): Promise<SavedTransitTime[]> {
    const { data } = await api.get(`/customers/${customerId}/transit-times/saved`);
    return data.data ?? [];
  },
  async set(customerId: string, key: string, minutes: number): Promise<void> {
    await api.put(`/customers/${customerId}/transit-times/planned`, { key, planned_minutes: minutes });
  },
  async clear(customerId: string, key: string): Promise<void> {
    await api.delete(`/customers/${customerId}/transit-times/planned`, { params: { key } });
  },
};
