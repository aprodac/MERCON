import { api, ApiResponse } from '@/lib/api';
import type { RecentError } from '@/lib/feedback/recentErrors';

export type FeedbackStatus = 'Open' | 'Acknowledged' | 'Fixed';
/** The first three are Linaul's; the sender answers "is it fixed?" with the last two. */
export type FeedbackEvent = FeedbackStatus | 'Confirmed' | 'Reopened';

export interface FeedbackMessage {
  id: string;
  message: string;
  screenshots: string[];
  event: FeedbackEvent | null;
  from_team: boolean;
  created_by_id: string | null;
  created_by: string;
  createdAt: string;
}

export interface FeedbackItem {
  id: string;
  number: number;
  message: string;
  screenshots: string[];
  page_path: string | null;
  page_title: string | null;
  browser: string | null;
  screen_size: string | null;
  created_by_id: string | null;
  created_by: string;
  status: FeedbackStatus;
  status_by: string | null;
  acknowledged_at: string | null;
  fixed_at: string | null;
  confirmed_at: string | null;
  /** "testflight:…" when it came from TestFlight. */
  external_id: string | null;
  /** Superadmins only; null for everyone else. */
  errors: RecentError[] | null;
  createdAt: string;
}

export interface FeedbackListItem extends FeedbackItem {
  last_message: FeedbackMessage | null;
  message_count: number;
  /** Something new to read, or waiting for this person's answer. */
  needs_me: boolean;
}

export interface FeedbackThread extends FeedbackItem {
  messages: FeedbackMessage[];
}

export interface FeedbackList {
  items: FeedbackListItem[];
  counts: Record<FeedbackStatus, number>;
}

export const feedbackService = {
  send: async (input: { message: string; page_path: string; page_title: string; screenshots: Blob[]; errors: RecentError[] }) => {
    const form = new FormData();
    form.append('message', input.message);
    form.append('page_path', input.page_path);
    form.append('page_title', input.page_title);
    form.append('browser', navigator.userAgent.slice(0, 300));
    form.append('screen_size', `${window.innerWidth} × ${window.innerHeight}`);
    if (input.errors.length) form.append('errors', JSON.stringify(input.errors));
    input.screenshots.forEach((b, i) => form.append('screenshots', b, `screenshot-${i + 1}.jpg`));
    const res = await api.post<ApiResponse<FeedbackItem>>('/feedback', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    return res.data.data;
  },

  list: async (params: { page?: number; per_page?: number; status?: FeedbackStatus }) =>
    (await api.get<ApiResponse<FeedbackList>>('/feedback', { params })).data,

  /** How many need this person: the number on the menu item. */
  count: async () => (await api.get<ApiResponse<{ count: number }>>('/feedback/count')).data.data.count,

  get: async (id: string) => (await api.get<ApiResponse<FeedbackThread>>(`/feedback/${id}`)).data.data,

  /** A reply, a status step, or both at once. */
  reply: async (id: string, input: { message: string; event?: FeedbackEvent; screenshots: Blob[] }) => {
    const form = new FormData();
    form.append('message', input.message);
    if (input.event) form.append('event', input.event);
    input.screenshots.forEach((b, i) => form.append('screenshots', b, `screenshot-${i + 1}.jpg`));
    const res = await api.post<ApiResponse<FeedbackThread>>(`/feedback/${id}/messages`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    return res.data.data;
  },
};
