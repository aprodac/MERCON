/** Feedback to Linaul: the same list and conversations as the web dashboard's Feedback page. */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';
import { api } from '@mercon/mobile-shared/lib/api';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';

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

export interface FeedbackError { at: string; route: string; message: string; request?: string; status?: number; ref?: string }

export interface FeedbackItem {
  id: string;
  number: number;
  message: string;
  screenshots: string[];
  page_title: string | null;
  browser: string | null;
  created_by_id: string | null;
  created_by: string;
  status: FeedbackStatus;
  confirmed_at: string | null;
  /** "testflight:…" when it came from TestFlight. */
  external_id?: string | null;
  /** Superadmins only; null for everyone else. */
  errors: FeedbackError[] | null;
  createdAt: string;
}

export interface FeedbackRow extends FeedbackItem {
  last_message: FeedbackMessage | null;
  message_count: number;
  /** Something new to read, or waiting for this person's answer. */
  needs_me?: boolean;
}

export interface FeedbackThread extends FeedbackItem { messages: FeedbackMessage[] }

export interface FeedbackPage { items: FeedbackRow[]; counts: Record<FeedbackStatus, number>; totalPages: number }

function formOf(fields: Record<string, string | undefined>, photos: CapturedPhoto[]) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) form.append(k, v);
  photos.forEach((p, i) => form.append('screenshots', { uri: p.uri, name: p.fileName || `picture-${i + 1}.jpg`, type: p.mimeType || 'image/jpeg' } as any));
  return form;
}
const UPLOAD = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 };

export const feedbackApi = {
  async list(status: FeedbackStatus | 'All', page: number): Promise<FeedbackPage> {
    const { data } = await api.get('/feedback', { params: { page, per_page: 20, ...(status === 'All' ? {} : { status }) } });
    return { ...data.data, totalPages: data.meta?.total_pages ?? 1 };
  },
  async count(): Promise<number> {
    return (await api.get('/feedback/count')).data.data.count;
  },
  async get(id: string): Promise<FeedbackThread> {
    return (await api.get(`/feedback/${id}`)).data.data;
  },
  async send(message: string, photos: CapturedPhoto[]): Promise<FeedbackItem> {
    const device = `Operator app ${Constants.expoConfig?.version ?? ''} on ${Platform.OS} ${Platform.Version ?? ''}`.trim();
    return (await api.post('/feedback', formOf({ message, page_title: 'Operator app', browser: device }, photos), UPLOAD)).data.data;
  },
  /** A reply, a status step, or both at once. */
  async reply(id: string, message: string, photos: CapturedPhoto[], event?: FeedbackEvent): Promise<FeedbackThread> {
    return (await api.post(`/feedback/${id}/messages`, formOf({ message, event }, photos), UPLOAD)).data.data;
  },
};

export const feedbackKey = ['feedback'] as const;
export const feedbackCountKey = ['feedback', 'count'] as const;

/** How many need this person: the number in the menu. 0 on a server that doesn't have it yet. */
export function useFeedbackCount(enabled: boolean): number {
  const q = useQuery({ queryKey: feedbackCountKey, queryFn: () => feedbackApi.count().catch(() => 0), enabled, staleTime: 15_000 });
  return q.data ?? 0;
}

/** Superadmins (Linaul) acknowledge and fix; asked from the server, never guessed from the role. */
export function useIsSuperAdmin(): boolean {
  const q = useQuery({ queryKey: ['feedback', 'is-superadmin'], queryFn: async () => (await api.get('/auth/me')).data.data?.isSuperAdmin === true, staleTime: 5 * 60_000 });
  return q.data === true;
}

/** Came from TestFlight, and the tester has no MERCON login to read replies with. */
export const senderCannotReply = (f: Pick<FeedbackItem, 'external_id' | 'created_by_id'>) => !!f.external_id && !f.created_by_id;

export const waitsForSender = (f: Pick<FeedbackItem, 'status' | 'confirmed_at'>) => f.status === 'Fixed' && !f.confirmed_at;

export const feedbackWhen = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export const statusTag = (f: Pick<FeedbackItem, 'status' | 'confirmed_at'>): { text: string; tone: 'good' | 'warn' | 'info' } =>
  f.status === 'Fixed' ? { text: f.confirmed_at ? 'Fixed, works' : 'Fixed', tone: 'good' } : f.status === 'Acknowledged' ? { text: 'Acknowledged', tone: 'info' } : { text: 'Open', tone: 'warn' };
