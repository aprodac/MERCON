import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, ChevronRight, Plus, RefreshCw, Search } from 'lucide-react';
import { BUSINESS_PACKS } from '@mercon/shared-types';
import { api, logoSrc, type Company, type CompanyStatus } from '../api';
import { Page, can, useMe } from '../App';
import { Button, Card, CompanyLogo, Empty, Pill, STATUS_TONE, ago, cn, health, inputCls, useToast } from '../ui';

type Filter = 'all' | CompanyStatus | 'attention';

/** Every Linaul company: health, version and usage at a glance; whatever needs a look first. */
export default function CompaniesPage() {
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [archived, setArchived] = useState(false);
  const list = useQuery({ queryKey: ['companies', archived], queryFn: () => api<Company[]>(`/clients${archived ? '?archived=true' : ''}`) });
  const refresh = useMutation({
    mutationFn: () => api<Company[]>('/clients/refresh-all', { body: {} }),
    onSuccess: (rows) => { qc.setQueryData(['companies', false], rows); toast('Checked every company.'); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });

  const rows = list.data ?? [];
  const needsLook = (c: Company) => !c.last_check?.ok || !!c.last_check?.status?.maintenance.on || (c.last_check && Date.now() - new Date(c.last_check.at).getTime() > 24 * 3600_000);
  const latest = useMemo(() => {
    const v = rows.map((c) => c.last_check?.status?.version).filter(Boolean) as string[];
    return v.sort().at(-1) ?? null;
  }, [rows]);
  const shown = rows.filter((c) => {
    if (filter === 'attention' && !needsLook(c)) return false;
    if (filter !== 'all' && filter !== 'attention' && c.status !== filter) return false;
    const s = q.trim().toLowerCase();
    return !s || `${c.name} ${c.key} ${c.web_base}`.toLowerCase().includes(s);
  });
  const live = rows.filter((c) => c.status === 'Live' && !c.archived).length;
  const drivers = rows.reduce((a, c) => a + (c.last_check?.status?.counts.drivers ?? 0), 0);
  const attention = rows.filter(needsLook).length;

  return (
    <Page
      title="Companies"
      description="Every transport company on Linaul: whether its system answers, which version it runs, and how much it is used. Open one to change its modules, brand or to help it as support."
      actions={
        <>
          <Button kind="outline" onClick={() => refresh.mutate()} busy={refresh.isPending}><RefreshCw className="h-4 w-4" /> Check all</Button>
          {can.connect(me) && <Button onClick={() => nav('/companies/new')}><Plus className="h-4 w-4" /> New company</Button>}
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Companies" value={rows.filter((c) => !c.archived).length} sub={`${live} live`} />
        <Kpi label="Drivers" value={drivers} sub="across all companies" />
        <Kpi label="On the newest version" value={latest ? `${rows.filter((c) => c.last_check?.status?.version === latest).length} / ${rows.length}` : '—'} sub={latest ? `newest: ${latest}` : 'versions not reported yet'} />
        <Kpi label="Need a look" value={attention} sub={attention ? 'can’t reach, maintenance or not checked today' : 'all fine'} tone={attention ? 'text-warn' : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input id="company-search" className={cn(inputCls, 'pl-9')} placeholder="Find a company" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div role="radiogroup" aria-label="Show" className="inline-flex flex-wrap rounded-lg bg-sunk p-1">
          {([['all', 'All'], ['Live', 'Live'], ['Trial', 'Trial'], ['Demo', 'Demo'], ['Suspended', 'Suspended'], ['attention', 'Need a look']] as const).map(([v, l]) => (
            <button key={v} role="radio" aria-checked={filter === v} onClick={() => setFilter(v)}
              className={cn('rounded-md px-3 py-1.5 text-[13px] font-semibold', filter === v ? 'bg-surface shadow-sm' : 'text-muted hover:text-ink')}>{l}</button>
          ))}
        </div>
        <label className="ml-auto inline-flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived</label>
      </div>

      <Card className="overflow-hidden">
        {list.isLoading ? <div className="h-48 animate-pulse bg-sunk/50" /> : rows.length === 0 ? (
          <Empty icon={<Building2 className="h-6 w-6" />} title="No companies yet">
            Add the first one: its web address and the platform key from its server. {can.connect(me) && <Link to="/companies/new" className="font-semibold text-accent-ink">New company</Link>}
          </Empty>
        ) : shown.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">Nothing matches.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-sunk/60 text-left text-[11.5px] font-bold uppercase tracking-wider text-muted">
                  <th className="px-4 py-2.5">Company</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Health</th>
                  <th className="px-4 py-2.5">Version</th><th className="px-4 py-2.5 text-right">Drivers</th><th className="px-4 py-2.5 text-right">Trips this month</th>
                  <th className="px-4 py-2.5">Checked</th><th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const h = health(c);
                  const st = c.last_check?.status;
                  const pack = BUSINESS_PACKS.find((p) => p.key === c.pack)?.label;
                  return (
                    <tr key={c.id} onClick={() => nav(`/companies/${c.id}`)} className={cn('cursor-pointer border-b border-line last:border-0 hover:bg-sunk/40', c.archived && 'opacity-60')}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <CompanyLogo name={st?.branding?.app_name || c.name} src={logoSrc(c, st?.branding?.logo_url)} color={st?.branding?.primary_color} />
                          <div className="min-w-0">
                            <Link to={`/companies/${c.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-bold hover:text-accent-ink">{c.name}</Link>
                            <span className="block truncate text-[12px] text-muted">{c.web_base.replace(/^https?:\/\//, '')}{pack ? ` · ${pack}` : ''}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3"><Pill tone={STATUS_TONE[c.status]}>{c.archived ? 'Archived' : c.status}</Pill></td>
                      <td className="px-4 py-3">
                        <span title={c.last_check?.error ?? undefined}><Pill tone={h.tone}>{h.label}</Pill></span>
                        {!!st?.active_support_sessions && <span className="ml-1"><Pill tone="warn">Support signed in</Pill></span>}
                      </td>
                      <td className="px-4 py-3 font-mono text-[12.5px]">{st?.version ?? '—'}</td>
                      <td className="px-4 py-3 text-right tabular">{st?.counts.drivers ?? '—'}</td>
                      <td className="px-4 py-3 text-right tabular">{st?.counts.trips_this_month ?? '—'}</td>
                      <td className="px-4 py-3 text-[12.5px] text-muted">{c.last_check ? ago(c.last_check.at) : 'never'}{c.last_check && !c.last_check.ok && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-bad" />}</td>
                      <td className="px-2"><ChevronRight className="h-4 w-4 text-muted" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Page>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number | string; sub: string; tone?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</p>
      <p className={cn('text-2xl font-extrabold tabular', tone)}>{value}</p>
      <p className="truncate text-[12px] text-muted">{sub}</p>
    </Card>
  );
}
