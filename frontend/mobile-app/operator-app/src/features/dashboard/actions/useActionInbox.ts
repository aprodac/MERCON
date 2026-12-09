/**
 * Loads every source behind Notifications → To do (and Home's emergency
 * strip, fleet map and Up next). Each source is its
 * own query under ['dashboard', ...] (so pull-to-refresh reloads them all) and
 * one failing source never hides the others. The live map refreshes every 30 s.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@mercon/mobile-shared/lib/api';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { useNotifications } from '@/features/notifications/hooks/useNotifications';
import { isLateToStart, isOnRoad, operatorService } from '../../../lib/operator';
import { buildActions, type ActionItem, type ActionSources, type PartnerWatch } from './actionModel';

const LIVE_REFRESH_MS = 30_000;
const SLOW_REFRESH_MS = 120_000;

const safe = <T,>(fn: () => Promise<T>, fallback: T) => async () => {
  try {
    return await fn();
  } catch {
    return fallback;
  }
};

export function useActionInbox() {
  const live = useQuery({
    queryKey: ['dashboard', 'actions', 'live-map'],
    queryFn: () => operatorService.liveMap(),
    refetchInterval: LIVE_REFRESH_MS,
    // A network blip (phone waking up, switching to 4G, a deploy restarting the API) used to
    // leave Home on "Couldn't load live trips" with every count at 0 (TestFlight 6 Nov). Try a
    // few more times, a bit apart, before saying so.
    retry: 4,
    retryDelay: (n) => Math.min(1000 * 2 ** n, 15_000),
  });
  const unassigned = useQuery({
    queryKey: ['dashboard', 'actions', 'upcoming-trips'],
    queryFn: safe(async () => {
      const { data } = await api.get('/trips', { params: { status: 'Draft,Scheduled', per_page: 100 } });
      return (data.data ?? []) as ActionSources['unassigned'];
    }, []),
    refetchInterval: SLOW_REFRESH_MS,
  });
  const partners = useQuery({
    queryKey: ['dashboard', 'actions', 'partner-watch'],
    queryFn: safe(async () => {
      const { data } = await api.get('/trips/partner-watch');
      return (data.data ?? []) as PartnerWatch[];
    }, []),
    refetchInterval: SLOW_REFRESH_MS,
  });
  const updates = useQuery({
    queryKey: ['dashboard', 'actions', 'driver-updates'],
    queryFn: safe(async () => (await operatorService.driverUpdates()).updates ?? [], []),
    refetchInterval: LIVE_REFRESH_MS,
  });
  const expiries = useQuery({
    queryKey: ['dashboard', 'actions', 'expiries'],
    queryFn: safe(() => operatorService.documentExpiries(), []),
    staleTime: 5 * 60_000,
  });
  const reviews = useQuery({
    queryKey: ['dashboard', 'actions', 'reviews'],
    queryFn: safe(() => operatorService.timesToCheck(), []),
    refetchInterval: SLOW_REFRESH_MS,
  });
  const invoices = useQuery({
    queryKey: ['dashboard', 'actions', 'invoices'],
    queryFn: safe(() => operatorService.invoices(), []),
    staleTime: 5 * 60_000,
  });
  const notRecorded = useQuery({
    queryKey: ['dashboard', 'actions', 'not-recorded'],
    queryFn: safe(() => operatorService.notRecordedTrips(), []),
    refetchInterval: SLOW_REFRESH_MS,
  });
  const notifications = useNotifications();

  const tzQuery = useQuery({ queryKey: ['dashboard', 'tz'], queryFn: () => operatorService.deploymentTimezone(), staleTime: Infinity });
  const tz = tzQuery.data ?? 'Asia/Riyadh';


  const units = useMemo(() => live.data ?? [], [live.data]);
  const { role } = useAuth();
  const isAdmin = role === 'Admin';

  const items = useMemo<ActionItem[]>(
    () =>
      buildActions({
        units,
        unassigned: unassigned.data ?? [],
        updates: updates.data ?? [],
        partners: partners.data ?? [],
        expiries: expiries.data ?? [],
        reviews: reviews.data ?? [],
        invoices: invoices.data ?? [],
        notRecorded: notRecorded.data ?? [],
        notifications: notifications.data ?? [],
        isAdmin,
      }),
    [isAdmin, units, unassigned.data, updates.data, partners.data, expiries.data, reviews.data, invoices.data, notRecorded.data, notifications.data],
  );


  const running = units.filter(isOnRoad).length;
  const lateToStart = units.filter(isLateToStart).length;
  const delayed = units.filter((u) => u.trip?.phase === 'delayed').length;

  return {
    items,
    /** Not-started trips (Draft / Scheduled), for Home's Up next and today's ring. */
    scheduled: unassigned.data ?? [],
    /** Documents expired or expiring soon (Home's Free trucks shows a truck's). */
    expiries: expiries.data ?? [],
    /** Driver photo sets, newest first on Home's "From drivers" strip. */
    updates: updates.data ?? [],
    units,
    tz,
    counts: {
      running,
      /** Late trips that never started: still to start, not on the road. */
      lateToStart,
      delayed,
      action: items.filter((i) => i.urgency !== 'watch').length,
      now: items.filter((i) => i.urgency === 'now').length,
    },
    loading: live.isLoading,
    /** When the live data last arrived (ms), for "Updated 2 min ago". */
    updatedAt: live.dataUpdatedAt || null,
    // Only when there is nothing to show: a failed refresh keeps the last live data on screen.
    liveError: live.isError && !live.data,
    retry: () => live.refetch(),
  };
}
