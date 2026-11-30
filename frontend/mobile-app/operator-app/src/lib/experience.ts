/**
 * The company's layout for its kind of business (Settings.businessPack → packExperience in
 * shared-types): what + creates, the bottom-nav work tab and what leads the side menu.
 * Shares the module-state query with the side menu, so it costs no extra request.
 */
import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { packExperience, type PackExperience } from '@mercon/shared-types';
import { MODULE_STATE_KEY, fetchModuleState } from '@mercon/mobile-shared/lib/modules';

export function usePackExperience(): PackExperience {
  const q = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 5 * 60_000 });
  return packExperience(q.data?.businessPack, q.data?.enabledModules ?? null);
}

/** Where the company's + goes: New trip, or New job order for an orders-first company. */
export const CREATE_ROUTE = { trip: '/create-trip', order: '/order-new' } as const;

/** Opens what the company's + creates. */
export function useCreatePrimary(): { label: string; create: () => void } {
  const router = useRouter();
  const exp = usePackExperience();
  const create = useCallback(() => router.push(CREATE_ROUTE[exp.create] as any), [exp.create, router]);
  return { label: exp.createLabel, create };
}
