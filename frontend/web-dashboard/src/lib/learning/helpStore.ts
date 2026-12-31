/** What Help is showing. Kept outside React so it survives going to the live map, which has its own frame. */
import { useSyncExternalStore } from 'react';
import { LEARNING_LANGUAGES, type LearningLanguage } from '@mercon/shared-types';
import { authStore } from '@/store/authStore';

interface HelpState {
  open: boolean;
  videoId: string | null;
  /** Second to start the open video at. */
  videoAt: number;
  /** Page being walked through; starts once the user is on it. */
  tour: string | null;
  /** Begin the walkthrough at this button, and offer the way back to the video it came from. */
  tourPart: string | null;
  tourFrom: { videoId: string; at: number } | null;
  /** One button lit up beside the open panel. A new object each time, so asking twice lights it twice. */
  spot: { page: string; part: string } | null;
}

let state: HelpState = { open: false, videoId: null, videoAt: 0, tour: null, tourPart: null, tourFrom: null, spot: null };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const set = (next: Partial<HelpState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

export const useHelp = () => useSyncExternalStore(subscribe, () => state);

export const openHelp = (videoId: string | null = null, videoAt = 0) => set({ open: true, videoId, videoAt, spot: null });
export const closeHelp = () => set({ open: false, videoId: null, spot: null });
export const toggleHelp = () => (state.open ? closeHelp() : openHelp());
/** The panel makes the page narrower and covers it on phones, so it closes for the walkthrough. */
export const startTour = (pageId: string, tourPart: string | null = null, tourFrom: HelpState['tourFrom'] = null) =>
  set({ open: false, videoId: null, spot: null, tour: pageId, tourPart, tourFrom });
export const endTour = () => set({ tour: null, tourPart: null, tourFrom: null });
export const showSpot = (page: string, part: string) => set({ spot: { page, part } });
export const hideSpot = () => set({ spot: null });

// ── Language of the videos, on this browser ──
const LANGUAGE_KEY = 'mercon_video_language';
let language: LearningLanguage | null = null;
const readLanguage = (): LearningLanguage => {
  if (language) return language;
  let saved: string | null = null;
  try { saved = localStorage.getItem(LANGUAGE_KEY); } catch { /* private mode */ }
  return (language = LEARNING_LANGUAGES.find((l) => l === saved) ?? 'en');
};
export const useVideoLanguage = () => useSyncExternalStore(subscribe, readLanguage);
export const setVideoLanguage = (next: LearningLanguage) => {
  language = next;
  try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* private mode: kept for this visit */ }
  listeners.forEach((l) => l());
};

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
