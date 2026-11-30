import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { api, type Activity } from '../api';
import { Page } from '../App';
import { Card, Empty, when } from '../ui';

/** Everything platform staff did in the Control Center, newest first. */
export default function ActivityPage() {
  const q = useQuery({ queryKey: ['activity'], queryFn: () => api<Activity[]>('/activity') });
  return (
    <Page title="Activity" description="Everything Linaul staff did here: sign-ins, companies added, modules and brands changed, support sessions. Each company also keeps its own record of what support did inside its system.">
      <ActivityList rows={q.data} loading={q.isLoading} />
    </Page>
  );
}

const detailText = (a: Activity) => {
  const d = a.detail ?? {};
  const bits: string[] = [];
  if (typeof d.reason === 'string') bits.push(`“${d.reason}”`);
  if (typeof d.minutes === 'number') bits.push(`${d.minutes} min`);
  if (Array.isArray(d.changed)) bits.push(`changed: ${(d.changed as string[]).join(', ')}`);
  if (typeof d.name === 'string' && !a.client) bits.push(String(d.name));
  if (typeof d.role === 'string') bits.push(String(d.role));
  return bits.join(' · ');
};

export function ActivityList({ rows, loading, hideCompany }: { rows?: Activity[]; loading: boolean; hideCompany?: boolean }) {
  if (loading) return <div className="h-40 animate-pulse rounded-xl bg-sunk" />;
  if (!rows?.length) return <Card><Empty icon={<History className="h-6 w-6" />} title="Nothing recorded yet" /></Card>;
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-line">
        {rows.map((a) => (
          <li key={a.id} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
            <span className="w-36 shrink-0 text-[12.5px] text-muted tabular">{when(a.at)}</span>
            <span className="min-w-0 flex-1 text-sm">
              <b>{a.staff?.name ?? 'Someone'}</b> {a.action}
              {!hideCompany && a.client && <> · <Link to={`/companies/${a.client.id}`} className="font-semibold text-accent-ink hover:underline">{a.client.name}</Link></>}
              {detailText(a) && <span className="block truncate text-[12.5px] text-muted">{detailText(a)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
