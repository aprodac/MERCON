import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, GitBranch, Rocket } from 'lucide-react';
import { api, logoSrc, type Company } from '../api';
import { Page } from '../App';
import { Card, CompanyLogo, Empty, Pill, ago, cn } from '../ui';

/**
 * Releases: which version each company runs, grouped by release ring. Versions are "YYYY.MM.DD-commit"
 * (set by the deploy), so the newest sorts last as text. A company "behind" runs an older one than the newest seen.
 */
const dateOf = (v: string) => v.split('-')[0];

export default function ReleasesPage() {
  const q = useQuery({ queryKey: ['companies', false], queryFn: () => api<Company[]>('/clients') });
  const rows = (q.data ?? []).filter((c) => c.status !== 'Suspended');
  const versions = rows.map((c) => c.last_check?.status?.version).filter((v): v is string => !!v);
  const newest = versions.sort().at(-1) ?? null;
  const pilotNewest = rows.filter((c) => c.ring === 'pilot').map((c) => c.last_check?.status?.version).filter((v): v is string => !!v).sort().at(-1) ?? null;
  const behind = rows.filter((c) => { const v = c.last_check?.status?.version; return !!newest && !!v && v < newest; }).length;
  const unknown = rows.filter((c) => !c.last_check?.status?.version).length;

  return (
    <Page title="Releases" description="Which version every company runs. New releases go to the pilot ring first, then to everyone once they have run cleanly there.">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="px-4 py-3"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">Newest running</p><p className="truncate font-mono text-lg font-extrabold">{newest ?? '—'}</p></Card>
        <Card className="px-4 py-3"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">Behind the newest</p><p className={cn('text-2xl font-extrabold tabular', behind ? 'text-warn' : '')}>{behind}</p></Card>
        <Card className="px-4 py-3"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">Version not reported</p><p className="text-2xl font-extrabold tabular">{unknown}</p></Card>
      </div>

      <Card className="p-5">
        <p className="flex items-center gap-2 font-bold"><GitBranch className="h-4 w-4 text-accent" /> How a release goes out</p>
        <ol className="mt-3 grid gap-3 text-[13px] sm:grid-cols-3">
          {[
            ['1 · Test', 'Merged into dev, it deploys to the dev server. Check it there.'],
            ['2 · Pilot', 'Deploy it to the pilot companies first. Watch them for a day: health, errors, what their team says.'],
            ['3 · Everyone', 'The release PR from dev into main deploys it to the rest. Every deploy backs up the database first.'],
          ].map(([t, d], i) => (
            <li key={t} className="relative rounded-xl bg-sunk/60 p-3.5">
              <b className="block">{t}</b><span className="text-muted">{d}</span>
              {i < 2 && <ArrowRight className="absolute -right-2.5 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-muted sm:block" />}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[12px] text-muted">Each company’s system reports its version when the Control Center checks it (“Check all” on Companies). Steps and rollback: <code className="font-mono">docs/RELEASE_PROCESS.md</code>.</p>
      </Card>

      {q.isLoading ? <div className="h-40 animate-pulse rounded-xl bg-sunk" /> : rows.length === 0 ? (
        <Empty icon={<Rocket className="h-6 w-6" />} title="No companies yet">Add a company and its version shows here.</Empty>
      ) : (
        (['pilot', 'general'] as const).map((ring) => {
          const list = rows.filter((c) => c.ring === ring).sort((a, b) => (a.last_check?.status?.version ?? '').localeCompare(b.last_check?.status?.version ?? ''));
          return (
            <section key={ring} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-[15px] font-extrabold">{ring === 'pilot' ? 'Pilot ring' : 'Everyone'} <span className="text-[13px] font-semibold text-muted">· {list.length}</span></h2>
              {list.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-4 py-3 text-[13px] text-muted">{ring === 'pilot' ? 'No pilot company. Pick one or two friendly companies and set their release ring to Pilot (company → Settings).' : 'Every company is in the pilot ring.'}</p>
              ) : (
                <Card className="divide-y divide-line">
                  {list.map((c) => {
                    const st = c.last_check?.status;
                    const v = st?.version || null;
                    const tone = !v ? 'grey' : v === newest ? 'ok' : ring === 'general' && pilotNewest && v < pilotNewest ? 'info' : 'warn';
                    const label = !v ? 'Not reported' : v === newest ? 'Newest' : tone === 'info' ? 'Waiting for pilot sign-off' : `Behind (${dateOf(v)})`;
                    return (
                      <Link key={c.id} to={`/companies/${c.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-sunk/50">
                        <CompanyLogo name={st?.branding?.app_name || c.name} src={logoSrc(c, st?.branding?.logo_url)} color={st?.branding?.primary_color} size={32} />
                        <span className="min-w-0 flex-1"><b className="block truncate text-sm">{c.name}</b><span className="text-[12px] text-muted">checked {c.last_check ? ago(c.last_check.at) : 'never'}</span></span>
                        <span className="font-mono text-[13px]">{v ?? '—'}</span>
                        <Pill tone={tone}>{label}</Pill>
                      </Link>
                    );
                  })}
                </Card>
              )}
            </section>
          );
        })
      )}
    </Page>
  );
}
