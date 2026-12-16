import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Clock, FileClock, ImageUp, Inbox, Send, ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { timeCheckService } from '@/services/timeCheckService';
import { needsSending, operatorInboxService } from '@/services/operatorInboxService';
import { fleetLiveService } from '@/services/fleetLiveService';
import { driverPhoneService } from '@/services/driverPhoneService';
import type { Trip } from '@/services/tripService';
import { buildAlerts, type InboxTab } from './inbox/OperatorInbox';

/** Each card's colour, the same four the operator app's Home uses (sky, green, red, amber). */
export const TONE = {
  sky: { solid: 'bg-sky-500', glow: 'bg-sky-400', ring: 'hover:ring-sky-400/40', selected: 'ring-sky-400' },
  green: { solid: 'bg-emerald-500', glow: 'bg-emerald-400', ring: 'hover:ring-emerald-400/40', selected: 'ring-emerald-400' },
  red: { solid: 'bg-rose-500', glow: 'bg-rose-500', ring: 'hover:ring-rose-400/40', selected: 'ring-rose-400' },
  amber: { solid: 'bg-amber-500', glow: 'bg-amber-400', ring: 'hover:ring-amber-400/40', selected: 'ring-amber-400' },
} as const;

export type KpiId = 'check' | 'photos' | 'delayed' | 'documents';

export interface Card {
  id: KpiId;
  label: string;
  icon: LucideIcon;
  tone: keyof typeof TONE;
  count: number;
  loading: boolean;
  /** Small red pill when some of them are urgent. */
  urgent?: { n: number; label: string } | null;
  /** Where the card goes: Check timestamp has its own page, the rest open /home/:id. */
  to: string;
}

/**
 * The four KPI counts, the same queries (and cache) as the inbox, the live map and Check timestamp.
 * Used by Home and by each card's page (/home/:id), whose header repeats the cards as a switcher.
 */
export function useHomeKpis(trips: Trip[] = []) {
  const tripsOn = useModuleEnabled('trips');

  const checksQ = useQuery({ queryKey: ['times-to-check'], queryFn: () => timeCheckService.timesToCheck(), refetchInterval: 30_000, enabled: tripsOn });
  const updatesQ = useQuery({ queryKey: ['operator-inbox', 'driver-updates'], queryFn: operatorInboxService.getDriverUpdates, refetchInterval: 30_000 });
  const expiriesQ = useQuery({ queryKey: ['operator-inbox', 'document-expiries'], queryFn: operatorInboxService.getDocumentExpiries, refetchInterval: 5 * 60_000 });
  const liveQ = useQuery({ queryKey: ['fleet-live-map'], queryFn: fleetLiveService.getLiveMap, refetchInterval: 15_000 });
  const attentionQ = useQuery({ queryKey: ['operator-inbox', 'attention'], queryFn: driverPhoneService.attention, refetchInterval: 60_000 });

  const units = useMemo(() => liveQ.data?.units ?? [], [liveQ.data]);
  const delayed = units.filter((u) => u.trip?.phase === 'delayed').length;
  const expiries = expiriesQ.data ?? [];
  const expired = expiries.filter((e) => e.days < 0).length;
  const thisWeek = expiries.filter((e) => e.days <= 7).length;
  const photos = new Set((updatesQ.data?.updates ?? []).filter(needsSending).map((u) => u.trip.id)).size;
  const alerts = useMemo(() => buildAlerts(units, trips), [units, trips]);
  const phones = (attentionQ.data ?? []).length;

  const cards: Card[] = [
    ...(tripsOn
      ? [{ id: 'check' as const, label: 'Check timestamp', icon: ImageUp, tone: 'sky' as const, count: checksQ.data?.length ?? 0, loading: checksQ.isLoading, to: '/trips/check-timestamp' }]
      : []),
    { id: 'photos', label: 'Photos to send', icon: Send, tone: 'green', count: photos, loading: updatesQ.isLoading, to: '/home/photos' },
    { id: 'delayed', label: 'Delayed', icon: Clock, tone: 'red', count: delayed, loading: liveQ.isLoading, to: '/home/delayed' },
    {
      id: 'documents', label: 'Expiring documents', icon: FileClock, tone: 'amber', count: expiries.length, loading: expiriesQ.isLoading,
      urgent: expired ? { n: expired, label: 'expired' } : thisWeek ? { n: thisWeek, label: 'this week' } : null,
      to: '/home/documents',
    },
  ];
  return { cards, alerts: alerts.length, phones };
}

interface Props {
  /** The dashboard's trip list — for the inbox's "no driver or truck" alerts count. */
  trips: Trip[];
  /** Open the inbox panel on a tab. */
  onOpenInbox: (tab: InboxTab) => void;
}

/**
 * Home's four KPI cards, the web twin of the operator app's NeedsCard (2 × 2, charcoal):
 *   Check timestamp (images to check — /trips/check-timestamp) · Photos to send (trips with driver
 *   photos not yet sent — /home/photos) · Delayed (trucks the live map marks delayed — /home/delayed)
 *   · Expiring documents (expired or within 30 days — /home/documents).
 * Each has its own colour: a solid icon and a soft glow while it has work, dimmed at 0 — 0 is an
 * answer too, so all four always show. Below them, one line opens the rest of the inbox
 * (alerts and phones) in the side panel.
 */
export default function HomeKpiCards({ trips, onOpenInbox }: Props) {
  const navigate = useNavigate();
  const { cards, alerts, phones } = useHomeKpis(trips);
  const rest = alerts + phones;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
        {cards.map((c) => <KpiTile key={c.id} card={c} onClick={() => navigate(c.to)} />)}
      </div>

      {/* The rest of the inbox: alerts and phones, one line. */}
      <button
        type="button"
        onClick={() => onOpenInbox(alerts || !phones ? 'alerts' : 'phones')}
        className="group flex h-11 shrink-0 items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-white px-3 text-left text-[13px] shadow-sm transition-colors hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:hover:bg-slate-800"
      >
        <span className="flex size-7 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300">
          <Inbox className="size-4" strokeWidth={2.3} />
        </span>
        <span className="font-semibold text-slate-900 dark:text-slate-100">Inbox</span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-slate-500 dark:text-slate-400">
          <Pill n={alerts} tone="bg-amber-500" /> alerts
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <Pill n={phones} tone="bg-rose-600" /> phones
        </span>
        <span className="hidden text-xs text-slate-400 sm:inline">{rest ? 'Review' : 'All clear'}</span>
        <ChevronRight className="size-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
      </button>
    </div>
  );
}

function Pill({ n, tone }: { n: number; tone: string }) {
  return (
    <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-bold tabular-nums', n ? `${tone} text-white` : 'bg-slate-100 text-slate-400 dark:bg-slate-800')}>
      {n}
    </span>
  );
}

/**
 * One KPI card. `compact`: the shorter strip version on each card's page, where `selected` marks
 * the page you are on (a coloured ring, never dimmed).
 */
export function KpiTile({ card: c, onClick, compact, selected }: { card: Card; onClick: () => void; compact?: boolean; selected?: boolean }) {
  const t = TONE[c.tone];
  const busy = c.count > 0 || !!selected;
  const Icon = c.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'page' : undefined}
      aria-label={`${c.count} ${c.label}${c.urgent ? `, ${c.urgent.n} ${c.urgent.label}` : ''}`}
      className={cn(
        'group relative flex flex-col justify-between overflow-hidden bg-charcoal text-left ring-1 ring-transparent transition-all duration-200',
        'hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98] focus-visible:ring-2 focus-visible:outline-none dark:bg-slate-800',
        compact ? 'min-h-[92px] gap-3 rounded-[18px] p-3.5' : 'min-h-[112px] rounded-[22px] p-4',
        busy && t.ring,
        selected && cn('ring-[3px] ring-offset-2 ring-offset-slate-50 shadow-lg dark:ring-offset-slate-950', t.selected),
        compact && !selected && 'opacity-75 saturate-50 hover:opacity-100 hover:saturate-100',
      )}
    >
      {/* A soft glow of the card's colour in its corner — only while it has work. */}
      {busy && <span aria-hidden className={cn('pointer-events-none absolute rounded-full blur-2xl transition-opacity', compact ? '-top-10 -right-6 size-28 opacity-30 group-hover:opacity-45' : '-top-14 -right-14 size-40 opacity-30 group-hover:opacity-45', t.glow)} />}

      <div className="relative flex items-start justify-between gap-2">
        <span className={cn('flex items-center justify-center rounded-[13px]', compact ? 'size-8 rounded-[10px]' : 'size-10', busy ? t.solid : 'bg-white/[0.08]')}>
          <Icon className={cn('size-[18px]', busy ? 'text-white' : 'text-white/55')} strokeWidth={2.4} />
        </span>
        <span className={cn('leading-none font-extrabold tracking-tight tabular-nums', compact ? 'text-[26px]' : 'text-[34px]', busy ? 'text-white' : 'text-white/40')}>
          {c.loading ? '–' : c.count}
        </span>
      </div>

      <div className="relative flex items-end gap-2">
        <span className={cn('line-clamp-2 min-w-0 flex-1 leading-tight font-extrabold', compact ? 'text-[13.5px]' : 'text-[15px]', busy ? 'text-white' : 'text-white/60')}>{c.label}</span>
        {c.urgent ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-rose-600/30 px-2 py-0.5 text-[11px] font-bold text-rose-100">
            <span className="size-1.5 rounded-full bg-rose-300" />
            {c.urgent.n} {c.urgent.label}
          </span>
        ) : (
          <ArrowUpRight className="size-4 shrink-0 text-white/0 transition-colors group-hover:text-white/60" />
        )}
      </div>
    </button>
  );
}
