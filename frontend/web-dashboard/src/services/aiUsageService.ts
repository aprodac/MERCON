import { api, ApiResponse } from '@/lib/api';

/** Settings → AI usage. Costs are USD as saved per call; the page converts to SAR / INR. */
export interface AiUsageFilters {
  from?: string;
  to?: string;
  group?: 'day' | 'week' | 'month';
  feature?: string;
  source?: string;
  model?: string;
  user?: string;
  trip?: string;
  customer?: string;
}

export interface AiUsageAcc { calls: number; input_tokens: number; output_tokens: number; cost_usd: number }
export interface AiUsageBucket extends AiUsageAcc { key: string }

export interface AiUsageSummary {
  timezone: string;
  group: 'day' | 'week' | 'month';
  totals: AiUsageAcc & { trips: number };
  series: AiUsageBucket[];
  by_feature: AiUsageBucket[];
  by_source: AiUsageBucket[];
  by_model: AiUsageBucket[];
  by_user: (AiUsageBucket & { name: string })[];
  by_trip: (AiUsageBucket & { ref: string | null; customer: string | null })[];
  by_customer: (AiUsageBucket & { name: string })[];
  options: {
    features: string[];
    sources: string[];
    models: string[];
    customers: { id: string; name: string }[];
    users: { id: string; name: string }[];
  };
}

export interface AiUsageCall {
  id: string;
  at: string;
  feature: string;
  source: string | null;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  trip: { id: string; ref: string | null; customer: string | null } | null;
  document_id: string | null;
  user: string | null;
}

const clean = (f: AiUsageFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v != null && v !== '' && v !== 'all'));

export const aiUsageService = {
  async summary(filters: AiUsageFilters): Promise<AiUsageSummary> {
    const res = await api.get<ApiResponse<AiUsageSummary>>('/ai-usage/summary', { params: clean(filters) });
    return res.data.data as AiUsageSummary;
  },
  async calls(filters: AiUsageFilters, page: number, perPage: number): Promise<ApiResponse<AiUsageCall[]>> {
    const res = await api.get<ApiResponse<AiUsageCall[]>>('/ai-usage/calls', { params: { ...clean(filters), page, per_page: perPage } });
    return res.data;
  },
};
