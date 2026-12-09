/**
 * Trips a driver never recorded in the app must be settled before anything else (owner, 9 Dec:
 * "without doing these, they should not be able to do anything else"). While any exist, every
 * screen but the Not recorded screen and a trip's own pages (to cancel or reassign one) sends the
 * operator back to Not recorded. Drivers are never blocked by this.
 */
import { useEffect } from 'react';
import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { operatorService } from '../../../lib/operator';

/** Screens still allowed while trips wait: the list itself, and a trip's page to cancel / reassign it. */
const ALLOWED = ['/login', '/trip-details', '/trip-edit'];

/** Same cache as To do and the Not recorded screen, so all three agree. */
export const NOT_RECORDED_KEY = ['dashboard', 'actions', 'not-recorded'] as const;

export function useNotRecordedGate(enabled: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const { kind } = useGlobalSearchParams<{ kind?: string }>();
  const query = useQuery({
    queryKey: NOT_RECORDED_KEY,
    queryFn: () => operatorService.notRecordedTrips(),
    enabled,
    refetchInterval: 60_000,
    // A failed check never locks anyone out: only a real list blocks.
    retry: 2,
  });
  const count = enabled ? query.data?.length ?? 0 : 0;
  const onList = pathname === '/needs-action' && kind === 'not-recorded';
  const blocked = count > 0 && !onList && !ALLOWED.some((p) => pathname === p || pathname.startsWith(p + '/'));

  useEffect(() => {
    if (blocked) router.replace({ pathname: '/needs-action', params: { kind: 'not-recorded' } });
  }, [blocked, router]);

  return { count, blocked };
}
