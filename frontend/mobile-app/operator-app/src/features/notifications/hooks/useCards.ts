/**
 * The trip / driver cards for the rows on screen, in one request per set of
 * ids (GET /operator-inbox/cards). Ids are sorted so the same rows hit the
 * same cache entry; a row whose card hasn't loaded yet just shows its icon.
 */
import { useCallback, useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { notificationsApi, type DriverCard, type TripCard } from '../api/notificationsApi';

export interface CardLookup {
  trip: (id?: string | null) => TripCard | undefined;
  driver: (id?: string | null) => DriverCard | undefined;
}

const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))].sort().slice(0, 100);

export function useCards(tripIds: (string | null | undefined)[], driverIds: (string | null | undefined)[] = []): CardLookup {
  const trips = useMemo(() => uniq(tripIds), [tripIds]);
  const drivers = useMemo(() => uniq(driverIds), [driverIds]);
  const q = useQuery({
    queryKey: ['notifications', 'cards', trips.join(','), drivers.join(',')],
    queryFn: () => notificationsApi.cards(trips, drivers),
    enabled: trips.length + drivers.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const byTrip = useMemo(() => new Map((q.data?.trips ?? []).map((t) => [t.id, t])), [q.data]);
  const byDriver = useMemo(() => new Map((q.data?.drivers ?? []).map((d) => [d.id, d])), [q.data]);
  const trip = useCallback((id?: string | null) => (id ? byTrip.get(id) : undefined), [byTrip]);
  const driver = useCallback((id?: string | null) => (id ? byDriver.get(id) : undefined), [byDriver]);
  return useMemo(() => ({ trip, driver }), [trip, driver]);
}
