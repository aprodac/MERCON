/**
 * Home "Working today" for orders-first companies (Multi-service, Equipment — usePackExperience):
 * the machines and crews of job orders, like the operator app's Home section. Groups, most urgent
 * first: Not started · On site now · Starting today · Tomorrow; each row the start time, the
 * service, what and which, order and customer, the crew (lead crowned, double-booked amber, Iqama
 * expired red), a partner tag and the timesheet days to sign. A row opens its order.
 * GET /job-orders/work (today and tomorrow).
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Crown, Handshake, HardHat, PenLine, ShieldAlert } from 'lucide-react';
import { workLook, type WorkBoardItem } from '@mercon/shared-types';
import { Chip } from '@/components/ui/chip';
import { useDeploymentTimezone, formatInDeploymentTz } from '@/lib/datetime';
import { jobOrderService } from '@/services/jobOrderService';
import { CueChip, ServiceIcons } from '@/pages/orders/orderUi';

type Group = 'late' | 'onsite' | 'today' | 'tomorrow';
const GROUPS: { key: Group; title: string }[] = [
  { key: 'late', title: 'Not started' }, { key: 'onsite', title: 'On site now' }, { key: 'today', title: 'Starting today' }, { key: 'tomorrow', title: 'Tomorrow' },
];

function groupOf(w: WorkBoardItem, today: string): Group | null {
  if (w.status === 'InProgress') return 'onsite';
  if (w.status !== 'Planned') return null;
  if (w.late) return 'late';
  if (w.days[0] === today) return 'today';
  if (w.days[0] && w.days[0] > today) return 'tomorrow';
  return null;
}

export default function WorkTodayCard({ title = 'Working today' }: { title?: string }) {
  const tz = useDeploymentTimezone();
  const { data, isLoading, isError } = useQuery({ queryKey: ['job-orders', 'work', 'home'], queryFn: () => jobOrderService.workBoard(), staleTime: 30_000, refetchInterval: 60_000 });
  if (isError) return null;
  const rows = (data?.data ?? []).map((w) => ({ w, g: groupOf(w, data!.today) })).filter((x): x is { w: WorkBoardItem; g: Group } => !!x.g);
  const onSite = rows.filter((r) => r.g === 'onsite').length;

  return (
    <section aria-label={title} className="rounded-2xl bg-white dark:bg-slate-900 shadow-sm p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span className="grid place-items-center h-9 w-9 rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"><HardHat className="h-4 w-4" aria-hidden /></span>
        <h2 className="text-[15px] font-extrabold text-slate-900 dark:text-slate-100">{title}</h2>
        {onSite > 0 && <Chip tone="info" size="sm" dot>{onSite} on site</Chip>}
        <Link to="/orders/board" className="ml-auto text-xs font-semibold text-slate-500 hover:underline">Planning board</Link>
      </div>
      {isLoading ? <div className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        : !rows.length ? <p className="text-sm text-slate-500 px-1">No machines or crews on site today or tomorrow.</p>
          : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {GROUPS.map(({ key, title: gt }) => {
                const list = rows.filter((r) => r.g === key);
                if (!list.length) return null;
                return (
                  <div key={key} className="flex flex-col gap-1.5 min-w-0">
                    <div className={`text-[11px] font-bold uppercase tracking-wider ${key === 'late' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500'}`}>{gt} · {list.length}</div>
                    {list.slice(0, 5).map(({ w }) => {
                      const start = w.actual_start ?? w.planned_start;
                      const missing = w.service === 'Manpower' ? Math.max(0, w.headcount - w.crew.length) : 0;
                      return (
                        <Link key={w.id} to={`/orders/${w.order.id}`} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col gap-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">{start ? formatInDeploymentTz(start, tz, 'HH:mm') : '—'}</span>
                            <ServiceIcons services={[w.service]} />
                            <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{w.what}{w.resource_label ? ` · ${w.resource_label}` : ` ${w.work_no}`}</span>
                            <CueChip look={workLook(w.status, w.late)} className="ml-auto shrink-0" />
                          </div>
                          <div className="truncate text-xs text-slate-500">{[w.order.ref_id, w.order.customer, w.site_name].filter(Boolean).join(' · ')}</div>
                          <div className="flex flex-wrap gap-1">
                            {w.crew.slice(0, 3).map((c) => (
                              <Chip key={c.id} size="sm" tone={c.iqama_status === 'expired' ? 'negative' : c.clash ? 'warning' : w.partner ? 'violet' : 'neutral'}
                                icon={c.iqama_status === 'expired' ? ShieldAlert : c.clash ? AlertTriangle : c.is_lead ? Crown : undefined}>{c.name.split(' ')[0]}</Chip>
                            ))}
                            {w.crew.length > 3 && <Chip size="sm">+{w.crew.length - 3}</Chip>}
                            {missing > 0 && <Chip size="sm" tone="warning">{missing} to name</Chip>}
                            {w.partner && <Chip size="sm" tone="violet" icon={Handshake}>{w.partner}</Chip>}
                            {w.days_to_sign > 0 && <Chip size="sm" tone="warning" icon={PenLine}>{w.days_to_sign} to sign</Chip>}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
    </section>
  );
}
