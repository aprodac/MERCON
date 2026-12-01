/**
 * Pull-to-refresh: invalidates every query under the ['dashboard', ...] namespace,
 * plus the notifications feed behind the header's unread badge and the company's pack / modules
 * (so a change made in the Linaul Control Center shows at once).
 */
import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notificationsKey } from '@/features/notifications/hooks/useNotifications';
import { MODULE_STATE_KEY, resetModuleCache } from '@mercon/mobile-shared/lib/modules';

export function useDashboardRefresh() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      resetModuleCache();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: MODULE_STATE_KEY }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: notificationsKey }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  return { refreshing, refresh };
}
