/**
 * The company's layout for its kind of business (Settings.businessPack → packExperience in
 * shared-types): what + creates, the bottom-nav work tab and what leads the side menu.
 * Shares the module-state query with the side menu, so it costs no extra request.
 */
import { useCallback } from 'react';
import { Alert, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { packExperience, type PackExperience } from '@mercon/shared-types';
import { MODULE_STATE_KEY, fetchModuleState } from '@mercon/mobile-shared/lib/modules';
import { getApiUrl } from '@mercon/mobile-shared/lib/api';

export function usePackExperience(): PackExperience {
  const q = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 5 * 60_000 });
  return packExperience(q.data?.businessPack, q.data?.enabledModules ?? null);
}

/**
 * Opens what the company's + creates. Job orders can't be created on the phone yet (the screen
 * comes next), so for now an orders-first company chooses: the web's New order, or a trip.
 */
export function useCreatePrimary(): { label: string; create: () => void } {
  const router = useRouter();
  const exp = usePackExperience();
  const create = useCallback(() => {
    if (exp.create === 'trip') { router.push('/create-trip' as any); return; }
    const web = (getApiUrl() || '').replace(/\/api\/?$/, '');
    Alert.alert('New job order', 'Job orders are made on the web for now — the phone screen is on its way.', [
      ...(web ? [{ text: 'Open on the web', onPress: () => { Linking.openURL(`${web}/orders/new`).catch(() => Alert.alert('Couldn’t open the web dashboard')); } }] : []),
      { text: 'New trip instead', onPress: () => router.push('/create-trip' as any) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }, [exp.create, router]);
  return { label: exp.createLabel, create };
}
