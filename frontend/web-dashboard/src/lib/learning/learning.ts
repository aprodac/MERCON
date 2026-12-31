/** Which training videos belong to which page, and opening the Help panel. */
import type { LearningApp, LearningStep, LearningVideo } from '@mercon/shared-types';
import {
  FINANCE_GROUPS, NAV_PAGES, NAV_SECTIONS, SETTINGS_PAGES, findActiveEntry, type NavPage, type SettingsNavPage,
} from '@/config/navigation';

export type HelpPage = NavPage | SettingsNavPage;

/** Pages that can have a training video. */
export const HELP_PAGES: HelpPage[] = [...NAV_PAGES, ...SETTINGS_PAGES].filter((p) => p.id !== 'learning');

export const APP_LABELS: Record<LearningApp, string> = { web: 'Dashboard', operator: 'Operator app', driver: 'Driver app' };

export const helpPageFor = (pathname: string): HelpPage | undefined => findActiveEntry(HELP_PAGES, pathname);

/** Where a page sits: the finance group, the sidebar section, or Settings. */
export function pageArea(page: HelpPage): string {
  if (!('section' in page)) return 'Settings';
  const group = FINANCE_GROUPS.find((g) => g.id === page.group);
  if (group) return `Finance: ${group.label}`;
  return NAV_SECTIONS.find((s) => s.id === page.section)?.label ?? 'Home';
}

const PAGE_BY_ID = new Map(HELP_PAGES.map((p) => [p.id, p]));
export const pagesOf = (video: LearningVideo): HelpPage[] => video.pages.flatMap((id) => PAGE_BY_ID.get(id) ?? []);

/** Not about any one page: the way in for new people. */
export const GENERAL_AREA = 'Getting started';

/** Videos about this page, dashboard ones first, and others from the same part of the software. */
export function videosFor(page: HelpPage | undefined, videos: LearningVideo[]): { own: LearningVideo[]; related: LearningVideo[] } {
  if (!page) return { own: [], related: videos.filter((v) => pagesOf(v).length === 0) };
  const own = videos.filter((v) => v.pages.includes(page.id));
  own.sort((a, b) => Number(b.app === 'web') - Number(a.app === 'web'));
  const area = pageArea(page);
  return { own, related: videos.filter((v) => !own.includes(v) && pagesOf(v).some((p) => pageArea(p) === area)) };
}

/** Under one heading each, in menu order; general videos first. */
export function videosByArea(videos: LearningVideo[]): { area: string; videos: LearningVideo[] }[] {
  const areas = [GENERAL_AREA, ...new Set(HELP_PAGES.map(pageArea))];
  return areas
    .map((area) => ({ area, videos: videos.filter((v) => (pagesOf(v)[0] ? pageArea(pagesOf(v)[0]) : GENERAL_AREA) === area) }))
    .filter((g) => g.videos.length > 0);
}

/** 83 → "1:23" */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** One step per line, "1:23 Pick the truck". Null when a line can't be read. */
export function parseSteps(text: string): LearningStep[] | null {
  const steps: LearningStep[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d{1,3}):([0-5]\d)\s+(?:[-–]\s*)?(.+)$/.exec(line);
    if (!m) return null;
    steps.push({ at: Number(m[1]) * 60 + Number(m[2]), title: m[3] });
  }
  return steps.sort((a, b) => a.at - b.at);
}

export const stepsToText = (steps: LearningStep[]) => steps.map((s) => `${clock(s.at)} ${s.title}`).join('\n');

export const HELP_EVENT = 'mercon:help';
/** Opens the Help panel for the current page, or on one video. */
export function openHelp(videoId?: string) {
  window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: videoId }));
}
