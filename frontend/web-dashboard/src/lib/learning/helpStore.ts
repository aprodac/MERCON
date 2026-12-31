/** What Help is showing. Kept outside React so it survives going to the live map, which has its own frame. */
import { useSyncExternalStore } from 'react';
import { authStore } from '@/store/authStore';

interface HelpState {
  open: boolean;
  videoId: string | null;
  /** Page being walked through; starts once the user is on it. */
  tour: string | null;
}

let state: HelpState = { open: false, videoId: null, tour: null };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const set = (next: Partial<HelpState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

export const useHelp = () => useSyncExternalStore(subscribe, () => state);

export const openHelp = (videoId: string | null = null) => set({ open: true, videoId });
export const closeHelp = () => set({ open: false, videoId: null });
export const toggleHelp = () => (state.open ? closeHelp() : openHelp());
/** The panel makes the page narrower and covers it on phones, so it closes for the walkthrough. */
export const startTour = (pageId: string) => set({ open: false, videoId: null, tour: pageId });
export const endTour = () => set({ tour: null });

// ── First steps, per user on this browser (like pins and recent pages) ──
const key = () => `mercon_first_steps_${(authStore.getUser() as { id?: string } | null)?.id ?? 'anon'}`;
const memory: Record<string, string> = {};
const raw = () => {
  try { return localStorage.getItem(key()) ?? memory[key()] ?? '[]'; } catch { return memory[key()] ?? '[]'; }
};
const save = (ids: string[]) => {
  memory[key()] = JSON.stringify(ids);
  try { localStorage.setItem(key(), memory[key()]); } catch { /* private mode: kept for this visit */ }
  listeners.forEach((l) => l());
};
const parse = (text: string): string[] => {
  try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch { return []; }
};

const HIDDEN = '-hidden';
export const markSeen = (pageId: string) => { const ids = parse(raw()); if (!ids.includes(pageId)) save([...ids, pageId]); };
export const hideFirstSteps = () => markSeen(HIDDEN);
export function useFirstSteps() {
  const seen = parse(useSyncExternalStore(subscribe, raw));
  return { seen, hidden: seen.includes(HIDDEN) };
}
