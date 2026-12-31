/** What Help shows now (the panel, a video, a walkthrough), and the first pages each user has seen. */
import { useEffect, useSyncExternalStore } from 'react';
import type { LearningVideo } from '@mercon/shared-types';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';

interface HelpState { open: boolean; video: LearningVideo | null; /** Route being walked through. */ tour: string | null }
let state: HelpState = { open: false, video: null, tour: null };

const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const set = (next: Partial<HelpState>) => { state = { ...state, ...next }; emit(); };

export const useHelp = () => useSyncExternalStore(subscribe, () => state, () => state);
export const openHelp = (video: LearningVideo | null = null) => set({ open: true, video, tour: null });
export const showVideo = (video: LearningVideo | null) => set({ video });
export const closeHelp = () => set({ open: false, video: null });
export const startTour = (route: string) => set({ open: false, video: null, tour: route });
export const endTour = () => set({ tour: null });

/* First steps, kept on the phone per user. */
export interface FirstSteps { seen: string[]; hidden: boolean }
let steps: { user: string; value: FirstSteps } | null = null;
let loading: string | null = null;
const keyOf = (user: string) => `mercon_first_steps_${user.replace(/[^\w.-]/g, '')}`;

async function load(user: string) {
  if (steps?.user === user || loading === user) return;
  loading = user;
  const text = await safeSecureStore.getItemAsync(keyOf(user));
  if (loading !== user) return;
  let value: FirstSteps = { seen: [], hidden: false };
  try { if (text) value = { ...value, ...JSON.parse(text) }; } catch { /* unreadable: start again */ }
  steps = { user, value };
  loading = null;
  emit();
}

/** Null until read, so the card doesn't flash for someone who hid it. */
export function useFirstSteps(user: string | undefined): FirstSteps | null {
  const now = useSyncExternalStore(subscribe, () => steps, () => steps);
  useEffect(() => { if (user) void load(user); }, [user]);
  return user && now?.user === user ? now.value : null;
}

function save(change: (v: FirstSteps) => FirstSteps) {
  if (!steps) return;
  steps = { user: steps.user, value: change(steps.value) };
  void safeSecureStore.setItemAsync(keyOf(steps.user), JSON.stringify(steps.value));
  emit();
}
export const markSeen = (route: string) => save((v) => (v.seen.includes(route) ? v : { ...v, seen: [...v.seen, route] }));
export const hideFirstSteps = () => save((v) => ({ ...v, hidden: true }));
