import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { tripService } from '@mercon/mobile-shared/lib/trips';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { queryClient } from '@mercon/mobile-shared/lib/query-client';
import { driverKeys } from './query-keys';

/** What the driver earned, month by month. The server adds it up, so it matches the office and has no trip limit. */
export function useDriverCharges() {
  const query = useQuery({ queryKey: driverKeys.charges, queryFn: () => tripService.getCharges() });
  const refetchIfStale = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: driverKeys.charges, stale: true });
  }, []);
  return {
    months: query.data ?? [],
    loading: query.isPending,
    refreshing: query.isRefetching,
    error: query.error ? getApiErrorMessage(query.error) : null,
    refetch: query.refetch,
    refetchIfStale,
  };
}
