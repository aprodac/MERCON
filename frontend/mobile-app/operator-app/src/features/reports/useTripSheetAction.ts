/** The "Trip sheet" button of the trips screens: opens /report-sheets on the overall sheet for that day. */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { FileSpreadsheet } from 'lucide-react-native';
import { MODULE_STATE_KEY, allows, fetchModuleState } from '@mercon/mobile-shared/lib/modules';
import type { TopBarAction } from '@/components/AppTopBar';

/** Empty while the sheets are off for this company (Settings → Modules on the web). No day = today. */
export function useTripSheetAction(day?: string): TopBarAction[] {
  const router = useRouter();
  const modules = useQuery({ queryKey: MODULE_STATE_KEY, queryFn: fetchModuleState, staleTime: 5 * 60_000 });
  if (!allows(modules.data, { module: 'company-reports' })) return [];
  return [{
    icon: FileSpreadsheet,
    label: 'Trip sheet',
    onPress: () => router.push({ pathname: '/report-sheets', params: day ? { period: 'day', day } : { period: 'today' } }),
  }];
}
