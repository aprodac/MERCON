import { Navigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { notRecordedService } from '@/services/notRecordedService';

/** Still open while trips wait: the list itself, and a trip's own pages (to cancel or reassign one). */
const ALLOWED = [/^\/trips\/not-recorded\/?$/, /^\/trips\/[0-9a-f-]{36}(\/(edit|completion))?\/?$/i];

/**
 * Trips a driver never recorded in the app must be settled before anything else (owner, 9 Dec:
 * "without doing these, they should not be able to do anything else"). While any exist, every
 * other page sends the operator to Not recorded. Same query (and cache) as the page and the
 * sidebar badge. A failed check never locks anyone out — only a real list does.
 */
export default function NotRecordedGate({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const { data } = useQuery({
    queryKey: ['trips', 'not-recorded'],
    queryFn: notRecordedService.list,
    refetchInterval: 60_000,
    retry: 2,
  });
  if ((data?.length ?? 0) > 0 && !ALLOWED.some((re) => re.test(pathname))) {
    return <Navigate to="/trips/not-recorded" replace />;
  }
  return <>{children}</>;
}
