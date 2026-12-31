import { api, ApiResponse } from '@/lib/api';

export type FeedbackStatus = 'Open' | 'Acknowledged' | 'Fixed';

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
  reply: string | null;
  status_by: string | null;
  acknowledged_at: string | null;
  fixed_at: string | null;
  createdAt: string;
}

export interface FeedbackList {
  items: FeedbackItem[];
  counts: Record<FeedbackStatus, number>;
}

export const feedbackService = {
  send: async (input: { message: string; page_path: string; page_title: string; screenshots: Blob[] }) => {
    const form = new FormData();
    form.append('message', input.message);
    form.append('page_path', input.page_path);
    form.append('page_title', input.page_title);
    form.append('browser', navigator.userAgent.slice(0, 300));
    form.append('screen_size', `${window.innerWidth} × ${window.innerHeight}`);
    input.screenshots.forEach((b, i) => form.append('screenshots', b, `screenshot-${i + 1}.jpg`));
    const res = await api.post<ApiResponse<FeedbackItem>>('/feedback', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    return res.data.data;
  },

  list: async (params: { page?: number; per_page?: number; status?: FeedbackStatus }) =>
    (await api.get<ApiResponse<FeedbackList>>('/feedback', { params })).data,

  /** Superadmins (Linaul) only. */
  update: async (id: string, change: { status?: FeedbackStatus; reply?: string }) =>
    (await api.patch<ApiResponse<FeedbackItem>>(`/feedback/${id}`, change)).data.data,
};
