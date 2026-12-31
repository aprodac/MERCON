import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NAV_PAGES } from '@/config/navigation';
import { useNavAccess } from '@/hooks/useNavAccess';
import { learningService } from '@/services/learningService';
import { pagesOf } from './learning';

export const LEARNING_KEY = ['learning'];
const LEARNING_PAGE = NAV_PAGES.find((p) => p.id === 'learning')!;

/** The training videos this user can use: none about pages they cannot open. */
export function useLearningVideos() {
  const access = useNavAccess();
  const enabled = access(LEARNING_PAGE) === 'visible';
  const query = useQuery({ queryKey: LEARNING_KEY, queryFn: learningService.list, staleTime: 10 * 60_000, enabled });
  const videos = useMemo(
    () => (query.data ?? []).filter((v) => {
      const pages = pagesOf(v);
      return pages.length === 0 || pages.some((p) => access(p) === 'visible');
    }),
    [query.data, access],
  );
  return { ...query, videos, enabled, access };
}
