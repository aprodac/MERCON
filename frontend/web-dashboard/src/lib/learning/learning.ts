/** Which training videos belong to which page, and opening the Help panel. */
import { GraduationCap, type LucideIcon } from 'lucide-react';
import type { LearningApp, LearningLanguage, LearningStep, LearningVideo } from '@mercon/shared-types';
import {
  FINANCE_GROUPS, NAV_PAGES, NAV_SECTIONS, SETTINGS_PAGES, findActiveEntry, iconToneOnLight, type NavPage, type SettingsNavPage,
} from '@/config/navigation';
import { PAGE_GUIDES } from './guides';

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

export const LANGUAGE_LABELS: Record<LearningLanguage, string> = { en: 'English', ar: 'العربية', hi: 'हिन्दी', ml: 'മലയാളം' };

/** One video in the language shown, with the same video in every language it exists in, the original first. */
export interface HelpVideo extends LearningVideo { versions: LearningVideo[] }

/** Each video once, in this language when it exists. Its pages are those of the original, and watching it in any language counts. */
export function inLanguage(all: LearningVideo[], language: LearningLanguage): HelpVideo[] {
  const originals = new Set(all.filter((v) => !v.translation_of).map((v) => v.id));
  return all.filter((v) => !v.translation_of || !originals.has(v.translation_of)).map((original) => {
    const versions = [original, ...all.filter((v) => v.translation_of === original.id)];
    const shown = versions.find((v) => v.language === language) ?? original;
    return { ...shown, app: original.app, pages: original.pages, watched: versions.some((v) => v.watched), versions };
  });
}

/** Not about any one page: the way in for new people. */
export const GENERAL_AREA = 'Getting started';

/** Help on the dashboard shows the dashboard: phone app videos are on the Learning page and in the app itself. */
export const dashboardVideos = <V extends LearningVideo>(videos: V[]) => videos.filter((v) => v.app === 'web');

/** Dashboard videos about this page, the one that shows most of its buttons first. Videos from the same part of the software only when it has none: they are about other pages. */
export function videosFor<V extends LearningVideo>(page: HelpPage | undefined, all: V[]): { own: V[]; related: V[] } {
  const videos = dashboardVideos(all);
  if (!page) return { own: [], related: videos.filter((v) => pagesOf(v).length === 0) };
  const links = (v: LearningVideo) => new Set(v.steps.flatMap((s) => (s.part && hasPart(page, s.part) ? s.part : []))).size;
  const own = videos.filter((v) => v.pages.includes(page.id)).sort((a, b) => links(b) - links(a));
  const area = pageArea(page);
  return { own, related: own.length > 0 ? [] : videos.filter((v) => !own.includes(v) && pagesOf(v).some((p) => pageArea(p) === area)) };
}

/** Under one heading each, in menu order; general videos first. */
export function videosByArea<V extends LearningVideo>(videos: V[]): { area: string; videos: V[] }[] {
  const areas = [GENERAL_AREA, ...new Set(HELP_PAGES.map(pageArea))];
  return areas
    .map((area) => ({ area, videos: videos.filter((v) => (pagesOf(v)[0] ? pageArea(pagesOf(v)[0]) : GENERAL_AREA) === area) }))
    .filter((g) => g.videos.length > 0);
}

/** 83 → "1:23" */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** One step per line, "1:23 Pick the truck", with the button it is about at the end: "[New trip]". Null when a line can't be read. */
export function parseSteps(text: string): LearningStep[] | null {
  const steps: LearningStep[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d{1,3}):([0-5]\d)\s+(?:[-–]\s*)?(.+)$/.exec(line);
    if (!m) return null;
    const link = /^(.+?)\s*\[([^[\]]+)\]$/.exec(m[3]);
    steps.push({ at: Number(m[1]) * 60 + Number(m[2]), title: link ? link[1] : m[3], ...(link && { part: link[2].trim() }) });
  }
  return steps.sort((a, b) => a.at - b.at);
}

export const stepsToText = (steps: LearningStep[]) => steps.map((s) => `${clock(s.at)} ${s.title}${s.part ? ` [${s.part}]` : ''}`).join('\n');

const hasPart = (page: HelpPage, part: string) => !!PAGE_GUIDES[page.id]?.parts?.some((p) => p.find === part);

/** The page where a step's button is: the open page when it has it, else the first of the video's pages that does. */
export function pageOfStep(video: LearningVideo, step: LearningStep, here?: HelpPage): HelpPage | undefined {
  const { part } = step;
  if (!part) return undefined;
  const pages = pagesOf(video).filter((p) => hasPart(p, part));
  return pages.find((p) => p.id === here?.id) ?? pages[0];
}

/** Linked buttons that no ticked page has: a typing mistake, or the page changed. */
export const unknownParts = (steps: LearningStep[], pages: string[]) =>
  [...new Set(steps.flatMap((s) => s.part ?? []))].filter((part) => !pages.some((id) => PAGE_BY_ID.has(id) && hasPart(PAGE_BY_ID.get(id)!, part)));

export interface Clip { video: LearningVideo; from: number; to: number }

/** The piece of a dashboard video that shows this button: from its step until the next one. */
export function clipFor(pageId: string, part: string, videos: LearningVideo[]): Clip | undefined {
  for (const video of videosFor(PAGE_BY_ID.get(pageId), videos).own) {
    const i = video.steps.findIndex((s) => s.part === part);
    if (i >= 0) return { video, from: video.steps[i].at, to: video.steps[i + 1]?.at ?? (video.duration_seconds || Infinity) };
  }
  return undefined;
}

/** The colour and icon of an area, as in the sidebar. */
export function areaLook(area: string): { icon: LucideIcon; tone: string } {
  const page = HELP_PAGES.find((p) => pageArea(p) === area);
  const group = FINANCE_GROUPS.find((g) => area === `Finance: ${g.label}`);
  return { icon: group?.icon ?? page?.icon ?? GraduationCap, tone: page ? iconToneOnLight(page) : 'text-brand' };
}
