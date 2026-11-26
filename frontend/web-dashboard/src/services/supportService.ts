import { api, ApiResponse } from '@/lib/api';
import type { User } from '@mercon/shared-types';

/** Linaul support sessions (docs/linaul-platform/LINAUL_PLATFORM_PLAN.html, Phase 2). */
export interface SupportSession {
  id: string;
  staff_name: string;
  staff_email: string | null;
  reason: string;
  /** waiting = link sent, not used yet · active · ended / expired · unused = link never used. */
  state: 'waiting' | 'active' | 'ended' | 'expired' | 'unused';
  created_at: string;
  signed_in_at: string | null;
  ends_at: string;
  ended_at: string | null;
  ended_by: 'staff' | 'client' | 'platform' | null;
  /** Changes recorded in the audit log during the session. */
  actions: number;
}

export const supportService = {
  /** One-time link → a sign-in that ends with the session. */
  login: async (token: string) => (await api.post<ApiResponse<{ token: string; expires_at: string; user: User }>>('/auth/support-login', { token })).data.data,
  /** Support staff end their own session. */
  endOwn: async () => { await api.post('/auth/support-session/end'); },
  /** Settings → Support access (Admins). */
  list: async () => (await api.get<ApiResponse<SupportSession[]>>('/support-sessions')).data.data,
  end: async (id: string) => (await api.post<ApiResponse<SupportSession>>(`/support-sessions/${id}/end`)).data.data,
};
