/**
 * The company's layout for its kind of business (Settings.businessPack → packExperience in
 * shared-types): what "New" creates by default, and which pages lead the sidebar. Same rules as the
 * operator app (operator-app/src/lib/experience.ts). Shares the ['settings'] query with useNavAccess.
 */
import { useQuery } from '@tanstack/react-query';
import { packExperience, type PackExperience } from '@mercon/shared-types';
import { settingsService } from '@/services/settingsService';

/** Where each create action goes on the web. */
export const CREATE_PATH = { trip: '/trips/new', order: '/orders/new' } as const;
/** Short label for tight spots (the sidebar's split button). */
export const CREATE_SHORT = { trip: 'Trip', order: 'Order' } as const;

export function usePackExperience(): PackExperience & { createPath: string; createShort: string } {
  // The sidebar always mounts this, so it keeps ['settings'] (pack and modules) current for every page:
  // a change made in the Linaul Control Center shows within two minutes, or when the tab is focused again.
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsService.get, staleTime: 60000, refetchInterval: 2 * 60_000, refetchOnWindowFocus: true });
  const exp = packExperience(settings?.businessPack, settings?.enabledModules ?? null);
  // Equipment rental: New job order starts with an Equipment service.
  const createPath = exp.create === 'order' && exp.firstService ? `${CREATE_PATH.order}?service=${exp.firstService}` : CREATE_PATH[exp.create];
  return { ...exp, createPath, createShort: CREATE_SHORT[exp.create] };
}
