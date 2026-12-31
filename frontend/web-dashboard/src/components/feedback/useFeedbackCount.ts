import { useQuery } from '@tanstack/react-query';
import { feedbackService } from '@/services/feedbackService';

/** Feedback with something new, or waiting for this person's answer. */
export function useFeedbackCount(enabled = true): number {
  const { data } = useQuery({
    queryKey: ['feedback', 'count'],
    queryFn: feedbackService.count,
    enabled,
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
  return data ?? 0;
}
