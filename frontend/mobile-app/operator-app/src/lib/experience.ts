/**
 * The company's layout for its kind of business (Settings.businessPack → packExperience in
 * shared-types): what + creates, the bottom-nav work tab and what leads the side menu.
 * Shares the module-state query with the side menu, so it costs no extra request.
 *
 * Staying current: a pack or module change made in the Linaul Control Center (or Settings → Modules
 * on the web) reaches an open app within two minutes (refetchInterval below), at once when the app
 * comes back to the foreground (useLiveCompanySettings, mounted once in app/_layout.tsx) and on
 * Home's pull-to-refresh.
 */
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { packExperience, type PackExperience } from '@mercon/shared-types';
import { MODULE_STATE_KEY, fetchModuleState, resetModuleCache } from '@mercon/mobile-shared/lib/modules';

export function usePackExperience(): PackExperience {
  // The bottom bar is always mounted, so this keeps the shared settings fresh for every screen.
  const q = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 60_000, refetchInterval: 2 * 60_000 });
  return packExperience(q.data?.businessPack, q.data?.enabledModules ?? null);
}

/** Re-reads the company's pack and modules whenever the app comes back to the foreground. */
export function useLiveCompanySettings() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      resetModuleCache();
      void queryClient.invalidateQueries({ queryKey: MODULE_STATE_KEY });
    });
    return () => sub.remove();
  }, [queryClient]);
}

/** Where the company's + goes: New trip, or New job order for an orders-first company. */
export const CREATE_ROUTE = { trip: '/create-trip', order: '/order-new' } as const;

/** Opens what the company's + creates. */
export function useCreatePrimary(): { label: string; create: () => void } {
  const router = useRouter();
  const exp = usePackExperience();
  // Equipment rental: the new order opens with an Equipment service already added.
  const create = useCallback(() => router.push((exp.create === 'order' && exp.firstService
    ? { pathname: CREATE_ROUTE.order, params: { service: exp.firstService } }
    : CREATE_ROUTE[exp.create]) as any), [exp.create, exp.firstService, router]);
  return { label: exp.createLabel, create };
}
