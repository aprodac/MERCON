import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { overviewRoutes, transitAnySizeKey, type OverviewRoute } from '@mercon/shared-types';
import { transitService, type CustomerRouteTransits } from '@/services/transitService';
import { differsBySize, ttText } from './transitUi';

const OVERVIEW = ['transit', 'overview'];
const errorText = (err: any) => err?.response?.data?.error?.message || 'Couldn’t save. Check the connection and try again.';

/** Every customer's routes with their TT, and setting one: the Transit times and Quotations pages share it. */
export function useTransitTT() {
  const queryClient = useQueryClient();
  // Always fresh on opening: a route added on another page has to be here.
  const query = useQuery({ queryKey: OVERVIEW, queryFn: transitService.overview, staleTime: 0 });
  const all = useMemo(() => overviewRoutes(query.data ?? []), [query.data]);

  /** Writes the new TT (null = removed) into the list at once, then to the server. */
  const write = async (changes: { route: OverviewRoute; minutes: number | null }[]) => {
    queryClient.setQueryData<CustomerRouteTransits[]>(OVERVIEW, (old) => old?.map((c) => ({
      ...c,
      quotations: c.quotations.map((quote) => ({
        ...quote,
        legs: quote.legs.map((l) => {
          const change = changes.find((x) => x.route.customerId === c.customerId && x.route.key === transitAnySizeKey(l.key));
          return change ? { ...l, savedMin: change.minutes } : l;
        }),
      })),
    })));
    try {
      for (const { route, minutes } of changes) {
        if (minutes == null) await transitService.clear(route.customerId, route.key);
        else await transitService.set(route.customerId, route.key, minutes);
      }
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    } finally {
      queryClient.invalidateQueries({ queryKey: ['transit'] });
    }
  };

  const change = async (routes: OverviewRoute[], minutes: number | null) => {
    const before = routes.map((route) => ({ route, minutes: route.saved ? route.givenMin : null }));
    if (!(await write(routes.map((route) => ({ route, minutes }))))) return;
    const name = `${routes[0].from} → ${routes[0].to}${routes.length > 1 ? ' and back' : ''}`;
    toast.success(minutes == null ? `${name}: TT removed` : `${name}: TT ${ttText(minutes)}`, {
      description: minutes == null ? 'New trips use the map’s time again.' : 'New trips plan with it. Trips already made keep their times.',
      // Times that differed by truck size can't be put back with one value.
      action: routes.some(differsBySize) ? undefined : { label: 'Undo', onClick: () => { void write(before); } },
    });
  };

  return { query, all, change };
}
