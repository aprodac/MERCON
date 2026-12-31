/** The operator app's training videos: the same ones as on the dashboard's Learning page. */
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LearningVideo } from '@mercon/shared-types';
import { api } from '@mercon/mobile-shared/lib/api';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { PAGE_GUIDES, type PageGuide } from './guides';

const KEY = ['learning'];

export function useHelpVideos() {
  const { isLoggedIn } = useAuth();
  const q = useQuery({
    queryKey: KEY,
    queryFn: async () => ((await api.get('/learning')).data?.data ?? []) as LearningVideo[],
    enabled: isLoggedIn,
    staleTime: 10 * 60_000,
    retry: false, // refused while the Learning module is off: the guides work without it
  });
  const videos = useMemo(() => (q.data ?? []).filter((v) => v.app === 'operator'), [q.data]);
  return { videos, isLoading: q.isLoading, isError: q.isError, refetch: q.refetch, isRefetching: q.isRefetching };
}

const AREA_OF = new Map(Object.values(PAGE_GUIDES).flatMap((g) => (g.videos ? [[g.videos, g.area] as const] : [])));

/** Videos about this page, then others from the same part of the app. */
export function videosFor(guide: PageGuide | undefined, videos: LearningVideo[]) {
  const page = guide?.videos;
  const own = page ? videos.filter((v) => v.pages.includes(page)) : [];
  const related = guide ? videos.filter((v) => !own.includes(v) && v.pages.some((p) => AREA_OF.get(p) === guide.area)) : [];
  return { own, related };
}

export function useMarkWatched() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.put(`/learning/${id}/watch`, { watched: true }),
    onSuccess: (_r, id) => qc.setQueryData<LearningVideo[]>(KEY, (all) => all?.map((v) => (v.id === id ? { ...v, watched: true } : v))),
  });
}

/** 83 → "1:23" */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
