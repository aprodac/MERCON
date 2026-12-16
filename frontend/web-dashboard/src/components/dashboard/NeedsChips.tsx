import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ImageUp, Send } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { timeCheckService } from '@/services/timeCheckService';
import { needsSending, operatorInboxService } from '@/services/operatorInboxService';

interface Props {
  /** "Photos to send": open the inbox's Driver updates tab. */
  onPhotos: () => void;
}

/**
 * Home's two daily-work cards, the same as the operator app's Home (NeedsCard):
 *  - Check timestamp — driver screenshots / photos whose stop times still need a check
 *    (counts the images, like the app); opens /trips/check-timestamp.
 *  - Photos to send — driver photo sets none of which has gone to the customer yet
 *    (counts trips, like the app); opens the inbox's Driver updates.
 * Both share their queries' cache with the page they open, so no extra requests.
 */
export default function NeedsChips({ onPhotos }: Props) {
  const navigate = useNavigate();
  const tripsOn = useModuleEnabled('trips');

  const checksQ = useQuery({
    queryKey: ['times-to-check'],
    queryFn: () => timeCheckService.timesToCheck(),
    refetchInterval: 30_000,
    enabled: tripsOn,
  });
  const updatesQ = useQuery({
    queryKey: ['operator-inbox', 'driver-updates'],
    queryFn: operatorInboxService.getDriverUpdates,
    refetchInterval: 30_000,
  });

  const checks = checksQ.data?.length ?? 0;
  const photos = new Set((updatesQ.data?.updates ?? []).filter(needsSending).map((u) => u.trip.id)).size;

  const cards = [
    ...(tripsOn
      ? [{ id: 'check', label: 'Check timestamp', icon: ImageUp, count: checks, loading: checksQ.isLoading, busy: 'bg-sky-600', onClick: () => navigate('/trips/check-timestamp') }]
      : []),
    { id: 'photos', label: 'Photos to send', icon: Send, count: photos, loading: updatesQ.isLoading, busy: 'bg-emerald-600', onClick: onPhotos },
  ];

  return (
    <div className="flex items-center gap-2">
      {cards.map((c) => {
        const active = c.count > 0;
        const Icon = c.icon;
        return (
          <button
            key={c.id}
            type="button"
            onClick={c.onClick}
            aria-label={`${c.count} ${c.label}`}
            className={cn(
              'flex h-8 items-center gap-2 rounded-lg border pr-3 pl-1 text-xs font-bold shadow-2xs transition-all active:scale-[0.97]',
              active
                ? 'border-charcoal bg-charcoal text-white hover:opacity-90 dark:border-white/10'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400',
            )}
          >
            <span className={cn('flex size-6 items-center justify-center rounded-md', active ? c.busy : 'bg-slate-100 dark:bg-slate-800')}>
              <Icon className={cn('size-3.5', active ? 'text-white' : 'text-slate-400')} strokeWidth={2.4} />
            </span>
            <span className="tabular-nums">{c.loading ? '–' : c.count}</span>
            <span className={cn('font-semibold', active ? 'text-white/85' : '')}>{c.label}</span>
          </button>
        );
      })}
    </div>
  );
}
