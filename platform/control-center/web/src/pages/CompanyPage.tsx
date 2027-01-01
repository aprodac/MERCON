import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, ExternalLink, LifeBuoy, Lock, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react';
import {
  BUSINESS_PACKS, COMPANY_REGIONS, MODULES, MODULE_GROUPS, checkModules, dependentsOf, packSelection, requirementsOf, type FeatureKey, type ModuleKey,
} from '@mercon/shared-types';
import { api, logoSrc, type Activity, type ClientStatus, type Company, type CompanyStatus, type SupportSession } from '../api';
import { AccountsTab, AddAccountDialog, type Made } from '../accounts';
import { PlanTab } from './PlanTab';
import { DemoTab } from './DemoTab';
import { Page, can, useMe } from '../App';
import { BrandForm, BrandPreview, numbersOk, type BrandDraft } from '../brand';
import { ActivityList } from './ActivityPage';
import { Button, Card, CompanyLogo, Dialog, Field, Pill, STATUS_TONE, Tabs, ago, cn, health, inputCls, useToast, when } from '../ui';

type Tab = 'overview' | 'accounts' | 'demo' | 'plan' | 'modules' | 'branding' | 'support' | 'settings' | 'activity';

export default function CompanyPage() {
  const { id } = useParams();
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const q = useQuery({ queryKey: ['company', id], queryFn: () => api<Company>(`/clients/${id}`) });
  const refresh = useMutation({
    mutationFn: () => api<Company>(`/clients/${id}/refresh`, { body: {} }),
    onSuccess: (c) => { qc.setQueryData(['company', id], c); qc.invalidateQueries({ queryKey: ['companies'] }); toast(c.last_check?.ok ? 'Checked: the system answers.' : 'Could not reach the system.', c.last_check?.ok ? 'ok' : 'bad'); },
  });
  const [supportOpen, setSupportOpen] = useState(false);
  // The New company wizard hands over the first admin's sign-in details to show once.
  const loc = useLocation();
  const [firstAdmin, setFirstAdmin] = useState<{ r: Made; password: string | null } | null>(() => (loc.state as { firstAdmin?: { r: Made; password: string | null } } | null)?.firstAdmin ?? null);
  const [addOpen, setAddOpen] = useState(!!firstAdmin);
  useEffect(() => { if (firstAdmin) window.history.replaceState({}, ''); }, [firstAdmin]);
  const c = q.data;
  if (q.isLoading) return <Page title="…"><div className="h-64 animate-pulse rounded-xl bg-sunk" /></Page>;
  if (!c) return <Page title="Company not found"><Link to="/companies" className="text-accent-ink">Back to companies</Link></Page>;
  const st = c.last_check?.status ?? null;
  const h = health(c);
  const brandName = st?.branding?.app_name || c.name;

  return (
    <Page
      back={<Link to="/companies" className="mb-2 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Companies</Link>}
      title={<span className="flex items-center gap-3"><CompanyLogo name={brandName} src={logoSrc(c, st?.branding?.logo_url)} color={st?.branding?.primary_color} size={44} /><span className="min-w-0 truncate">{c.name}</span></span>}
      description={<span className="flex flex-wrap items-center gap-2"><Pill tone={STATUS_TONE[c.status]}>{c.archived ? 'Archived' : c.status}</Pill><Pill tone={h.tone}>{h.label}</Pill>
        <a href={c.web_base} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink hover:text-accent-ink">{c.web_base.replace(/^https?:\/\//, '')} <ExternalLink className="h-3 w-3" /></a>
        <span>· checked {c.last_check ? ago(c.last_check.at) : 'never'}</span></span>}
      actions={
        <>
          <Button kind="outline" onClick={() => refresh.mutate()} busy={refresh.isPending}><RefreshCw className="h-4 w-4" /> Check now</Button>
          {can.invite(me) && <Button kind="outline" onClick={() => setAddOpen(true)} disabled={c.status === 'Suspended' || !c.last_check?.ok}><UserPlus className="h-4 w-4" /> Add account</Button>}
          {can.support(me) && <Button onClick={() => setSupportOpen(true)} disabled={c.status === 'Suspended' || !c.last_check?.ok}><LifeBuoy className="h-4 w-4" /> Open as support</Button>}
        </>
      }
    >
      {c.last_check && !c.last_check.ok && (
        <div className="flex items-start gap-2 rounded-xl border border-bad-soft bg-bad-soft/60 px-4 py-3 text-sm text-bad"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span><b>Can’t reach this company’s system.</b> {c.last_check.error} Its modules, brand and support can’t be changed until it answers.</span></div>
      )}
      <Tabs<Tab> value={tab} onChange={setTab} items={[
        { key: 'overview', label: 'Overview' }, { key: 'accounts', label: 'Accounts' }, ...(c.status === 'Demo' ? [{ key: 'demo' as Tab, label: 'Demo data' }] : []), { key: 'plan', label: 'Plan' }, { key: 'modules', label: 'Modules' }, { key: 'branding', label: 'Branding' },
        { key: 'support', label: 'Support', badge: st?.active_support_sessions || undefined }, { key: 'settings', label: 'Settings' }, { key: 'activity', label: 'Activity' },
      ]} />
      {tab === 'overview' && <Overview c={c} />}
      {tab === 'accounts' && <AccountsTab c={c} canAdd={can.invite(me) && c.status !== 'Suspended'} onAdd={() => setAddOpen(true)} />}
      {tab === 'demo' && <DemoTab c={c} canRun={can.support(me)} />}
      {tab === 'plan' && <PlanTab c={c} />}
      {tab === 'modules' && <ModulesTab c={c} />}
      {tab === 'branding' && <BrandingTab c={c} />}
      {tab === 'support' && <SupportTab c={c} onOpen={() => setSupportOpen(true)} />}
      {tab === 'settings' && <SettingsTab c={c} />}
      {tab === 'activity' && <CompanyActivity c={c} />}
      <SupportDialog c={c} open={supportOpen} onClose={() => setSupportOpen(false)} />
      <AddAccountDialog c={c} open={addOpen} initial={firstAdmin} onClose={() => { setAddOpen(false); setFirstAdmin(null); }} />
    </Page>
  );
}

// ─── Overview ─────────────────────────────────────────────────────────────────

function Overview({ c }: { c: Company }) {
  const st = c.last_check?.status;
  const pack = BUSINESS_PACKS.find((p) => p.key === c.pack);
  const modulesOn = st ? MODULES.filter((m) => !m.internal && st.modules.enabled.includes(m.key)) : [];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-4">
        {[['Drivers', st?.counts.drivers], ['Trucks', st?.counts.trucks], ['Staff users', st?.counts.users], ['Trips this month', st?.counts.trips_this_month]].map(([l, v]) => (
          <Card key={l as string} className="px-4 py-3"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">{l}</p><p className="text-2xl font-extrabold tabular">{v ?? '—'}</p></Card>
        ))}
        <Card className="col-span-2 p-4 lg:col-span-4">
          <p className="text-sm font-bold">Modules on · {modulesOn.length}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {modulesOn.map((m) => <span key={m.key} className={cn('rounded-md px-2 py-0.5 text-[12px] font-semibold', m.tier === 'core' ? 'bg-ink text-white' : m.tier === 'add-on' ? 'bg-info-soft text-info' : 'border border-line bg-surface')}>{m.label}</span>)}
            {!st && <span className="text-sm text-muted">Not known until the system answers.</span>}
          </div>
          {st && st.modules.disabled_features.length > 0 && <p className="mt-2 text-[12.5px] text-muted">Switched off inside modules: {st.modules.disabled_features.map((f) => MODULES.flatMap((m) => m.features ?? []).find((x) => x.key === f)?.label ?? f).join(', ')}</p>}
        </Card>
      </div>
      <Card className="p-4">
        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-muted">Short name</dt><dd className="font-mono">{c.key}</dd>
          <dt className="text-muted">Kind</dt><dd>{pack?.label ?? '—'}</dd>
          <dt className="text-muted">Version</dt><dd className="font-mono">{st?.version || 'not reported'}</dd>
          <dt className="text-muted">App code</dt><dd>{c.app_code ? <span className="font-mono font-bold">{c.app_code}</span> : <span className="text-muted">Not in the Linaul apps</span>}</dd>
          <dt className="text-muted">Release ring</dt><dd>{c.ring === 'pilot' ? <Pill tone="accent">Pilot</Pill> : 'Everyone'}</dd>
          <dt className="text-muted">Database</dt><dd>{st ? `${st.database_ms} ms` : '—'}</dd>
          <dt className="text-muted">Region</dt><dd>{regionLine(st)}</dd>
          <dt className="text-muted">Maintenance</dt><dd>{st?.maintenance.on ? <Pill tone="warn">On</Pill> : 'Off'}</dd>
          <dt className="text-muted">API</dt><dd className="break-all">{c.api_base}</dd>
          <dt className="text-muted">Added</dt><dd>{when(c.created_at)}</dd>
        </dl>
        {c.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-sunk px-3 py-2 text-[13px]">{c.notes}</p>}
      </Card>
    </div>
  );
}

// ─── Modules ──────────────────────────────────────────────────────────────────

type ModState = 'on' | 'soon' | 'hidden';

function ModulesTab({ c }: { c: Company }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const st = c.last_check?.status;
  const editable = can.editCompanySettings(me) && !!st;
  const saved = useMemo(() => ({ enabled: st?.modules.enabled ?? [], hidden: st?.modules.hidden ?? [], off: st?.modules.disabled_features ?? [] }), [st]);
  const [enabled, setEnabled] = useState<ModuleKey[]>(saved.enabled);
  const [hidden, setHidden] = useState<ModuleKey[]>(saved.hidden);
  const [off, setOff] = useState<FeatureKey[]>(saved.off);
  const [pack, setPack] = useState<string | null>(null);
  const [packOpen, setPackOpen] = useState(false);
  useEffect(() => { setEnabled(saved.enabled); setHidden(saved.hidden); setOff(saved.off); setPack(null); }, [saved]);

  const save = useMutation({
    mutationFn: () => api<Company>(`/clients/${c.id}/config`, { method: 'PUT', body: { enabledModules: enabled, hiddenModules: hidden, disabledFeatures: off, ...(pack ? { pack } : {}) } }),
    onSuccess: (x) => { qc.setQueryData(['company', c.id], x); qc.invalidateQueries({ queryKey: ['companies'] }); toast(`Modules saved for ${c.name}.`); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  if (!st) return <Card className="p-6 text-sm text-muted">Modules show once the system answers.</Card>;

  const stateOf = (k: ModuleKey): ModState => (enabled.includes(k) ? 'on' : hidden.includes(k) ? 'hidden' : 'soon');
  const setState = (k: ModuleKey, s: ModState) => {
    let en = enabled.filter((x) => x !== k), hi = hidden.filter((x) => x !== k);
    if (s === 'on') { en = [...en, k]; for (const r of requirementsOf(k)) if (!en.includes(r)) { en.push(r); hi = hi.filter((x) => x !== r); } }
    else {
      if (s === 'hidden') hi = [...hi, k];
      for (const d of dependentsOf(k, enabled)) { en = en.filter((x) => x !== d); if (s === 'hidden') hi.push(d); }
    }
    setEnabled(en); setHidden(hi);
  };
  const changes = MODULES.filter((m) => !m.internal && (enabled.includes(m.key) !== saved.enabled.includes(m.key) || hidden.includes(m.key) !== saved.hidden.includes(m.key))).length
    + off.filter((f) => !saved.off.includes(f)).length + saved.off.filter((f) => !off.includes(f)).length;
  const problems = checkModules(enabled);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{editable ? 'Switching a module on also switches on what it needs; switching it off takes what needs it along. Nothing is deleted.' : 'Only an Owner or Support can change modules.'}</p>
        {editable && <Button kind="outline" size="sm" onClick={() => setPackOpen(true)}>Apply a business pack</Button>}
      </div>
      {MODULE_GROUPS.map((g) => (
        <Card key={g} className="overflow-hidden">
          <p className="border-b border-line bg-sunk/50 px-4 py-2 text-[11.5px] font-bold uppercase tracking-wider text-muted">{g}</p>
          <ul className="divide-y divide-line">
            {MODULES.filter((m) => m.group === g && !m.internal).map((m) => {
              const s = stateOf(m.key);
              return (
                <li key={m.key} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className={cn('min-w-0 flex-1', s === 'hidden' && 'opacity-60')}>
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold">{m.label}
                        {m.tier === 'core' && <span className="inline-flex items-center gap-0.5 rounded bg-sunk px-1.5 text-[10px] font-bold uppercase text-muted"><Lock className="h-2.5 w-2.5" />Core</span>}
                        {m.tier === 'add-on' && <span className="rounded bg-info-soft px-1.5 text-[10px] font-bold uppercase text-info">Add-on</span>}
                      </p>
                      <p className="text-[12.5px] text-muted">{m.description}{m.requires?.length ? ` Needs ${m.requires.map((r) => MODULES.find((x) => x.key === r)?.label).join(', ')}.` : ''}</p>
                    </div>
                    {m.tier === 'core' ? <span className="text-[12.5px] font-bold text-ok">Always on</span> : (
                      <div role="radiogroup" aria-label={`${m.label}`} className="inline-flex self-start rounded-lg bg-sunk p-0.5">
                        {(['on', 'soon', 'hidden'] as const).map((v) => (
                          <button key={v} role="radio" aria-checked={s === v} disabled={!editable} onClick={() => setState(m.key, v)}
                            className={cn('rounded-md px-3 py-1 text-[12.5px] font-bold disabled:cursor-not-allowed', s === v ? cn('bg-surface shadow-sm', v === 'on' && 'text-ok') : 'text-muted')}>{v === 'on' ? 'On' : v === 'soon' ? 'Coming soon' : 'Hidden'}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  {(m.features ?? []).map((f) => {
                    const fOn = s === 'on' && !off.includes(f.key);
                    return (
                      <label key={f.key} className={cn('ml-0 flex items-start gap-3 border-l-2 border-line pl-3 sm:ml-4', s !== 'on' && 'opacity-50')}>
                        <input type="checkbox" className="mt-1" checked={fOn} disabled={!editable || s !== 'on'} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== f.key) : [...off, f.key])} />
                        <span><span className="block text-[13px] font-semibold">{f.label}</span><span className="block text-[12px] text-muted">{f.description}</span></span>
                      </label>
                    );
                  })}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      {changes > 0 && (
        <div className="sticky bottom-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-3 shadow-lg">
          <span className="text-sm font-bold">{changes} change{changes === 1 ? '' : 's'} not applied{pack ? ` · ${BUSINESS_PACKS.find((p) => p.key === pack)?.label} pack` : ''}</span>
          {problems.length > 0 && <span className="text-[12.5px] font-semibold text-bad">{problems[0].message}</span>}
          <span className="ml-auto flex gap-2">
            <Button kind="ghost" size="sm" onClick={() => { setEnabled(saved.enabled); setHidden(saved.hidden); setOff(saved.off); setPack(null); }}>Discard</Button>
            <Button size="sm" onClick={() => save.mutate()} busy={save.isPending} disabled={problems.length > 0}>Apply to {c.name}</Button>
          </span>
        </div>
      )}
      <Dialog open={packOpen} onClose={() => setPackOpen(false)} title="Apply a business pack" description="Sets the modules for a kind of company. You check the changes, then apply.">
        <div className="flex flex-col gap-2">
          {BUSINESS_PACKS.map((p) => (
            <button key={p.key} type="button" onClick={() => { const s = packSelection(p); setEnabled(s.enabledModules); setHidden(hidden.filter((k) => !s.enabledModules.includes(k))); setOff(s.disabledFeatures); setPack(p.key); setPackOpen(false); }}
              className="rounded-xl border border-line p-3 text-left hover:border-accent">
              <span className="block font-bold">{p.label}</span><span className="block text-[13px] text-muted">{p.description}</span>
            </button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

// ─── Branding ─────────────────────────────────────────────────────────────────

function BrandingTab({ c }: { c: Company }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const st = c.last_check?.status;
  const editable = can.editCompanySettings(me) && !!st;
  const current: BrandDraft = useMemo(() => ({
    appName: st?.branding?.app_name ?? st?.company.name ?? '', legalName: st?.branding?.legal_name ?? st?.company.legal_name ?? '',
    vat: st?.branding?.vat_number ?? '', cr: st?.branding?.cr_number ?? '',
    color: (st?.branding?.primary_color ?? '#FD4D03').toUpperCase(), logo: logoSrc(c, st?.branding?.logo_url),
  }), [st, c]);
  const [brand, setBrand] = useState<BrandDraft>(current);
  const [banner, setBanner] = useState({ on: st?.maintenance.on ?? false, text: st?.maintenance.banner ?? '' });
  useEffect(() => { setBrand(current); setBanner({ on: st?.maintenance.on ?? false, text: st?.maintenance.banner ?? '' }); }, [current, st]);
  const dirtyBrand = JSON.stringify(brand) !== JSON.stringify(current);
  const dirtyBanner = banner.on !== (st?.maintenance.on ?? false) || banner.text !== (st?.maintenance.banner ?? '');

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Company>(`/clients/${c.id}/config`, { method: 'PUT', body }),
    onSuccess: (x) => { qc.setQueryData(['company', c.id], x); qc.invalidateQueries({ queryKey: ['companies'] }); toast('Saved. Their apps show it on the next page load.'); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  if (!st) return <Card className="p-6 text-sm text-muted">Branding shows once the system answers.</Card>;
  const saveBrand = () => save.mutate({
    appName: brand.appName.trim(), primaryColor: brand.color.toUpperCase(),
    ...(brand.legalName.trim() ? { companyLegalName: brand.legalName.trim() } : {}),
    ...(brand.vat.trim() !== current.vat ? { vatNumber: brand.vat.trim() || null } : {}),
    ...(brand.cr.trim() !== current.cr ? { crNumber: brand.cr.trim() || null } : {}),
    // Only send the logo when it changed (an unchanged one comes back as a link to their server).
    ...(brand.logo !== current.logo ? { logoUrl: brand.logo } : {}),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <div><h2 className="text-base font-extrabold">Brand</h2><p className="text-[13px] text-muted">Name, colour and logo across {c.name}’s dashboard and sign-in page. Phone app icons are set per app build.</p></div>
          <BrandForm value={brand} onChange={setBrand} disabled={!editable} />
          {editable && (
            <div className="flex gap-2">
              <Button onClick={saveBrand} busy={save.isPending} disabled={!dirtyBrand || !brand.appName.trim() || !/^#[0-9a-fA-F]{6}$/.test(brand.color) || !numbersOk(brand)}>Save brand</Button>
              {dirtyBrand && <Button kind="ghost" onClick={() => setBrand(current)}>Discard</Button>}
            </div>
          )}
        </div>
        <BrandPreview value={brand} />
      </Card>
      <Card className="flex flex-col gap-3 p-5">
        <div><h2 className="text-base font-extrabold">Maintenance banner</h2><p className="text-[13px] text-muted">A message across the top of their dashboard, e.g. before a planned update.</p></div>
        <label className="inline-flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={banner.on} disabled={!editable} onChange={(e) => setBanner({ ...banner, on: e.target.checked })} /> Show the banner</label>
        <Field label="Message"><input id="banner-text" className={inputCls} value={banner.text} disabled={!editable} maxLength={300} onChange={(e) => setBanner({ ...banner, text: e.target.value })} placeholder="e.g. Linaul is updating tonight from 23:00 to 23:30." /></Field>
        {editable && <Button className="self-start" onClick={() => save.mutate({ maintenanceMode: banner.on, maintenanceBanner: banner.text.trim() || null })} busy={save.isPending} disabled={!dirtyBanner}>Save banner</Button>}
      </Card>
    </div>
  );
}

// ─── Support ──────────────────────────────────────────────────────────────────

const SESSION_TONE = { active: 'warn', waiting: 'info', ended: 'grey', expired: 'grey', unused: 'grey' } as const;
const SESSION_LABEL = { active: 'Signed in now', waiting: 'Link not used yet', ended: 'Ended', expired: 'Time ran out', unused: 'Link not used' } as const;

function SupportTab({ c, onOpen }: { c: Company; onOpen: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['sessions', c.id], queryFn: () => api<SupportSession[]>(`/clients/${c.id}/support-sessions`), enabled: !!c.last_check?.ok });
  const end = useMutation({
    mutationFn: (sid: string) => api(`/clients/${c.id}/support-sessions/${sid}/end`, { body: {} }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sessions', c.id] }); toast('Session ended.'); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <LifeBuoy className="h-5 w-5 text-accent" />
        <p className="min-w-0 flex-1 text-sm">Open {c.name}’s system as yourself, for a stated reason and a limited time. They see the session and everything done in it, and can end it.</p>
        {can.support(me) && <Button onClick={onOpen} disabled={!c.last_check?.ok}>Open as support</Button>}
      </Card>
      <Card className="overflow-hidden">
        <p className="border-b border-line px-4 py-2.5 text-sm font-bold">Sessions</p>
        {q.isLoading ? <div className="h-24 animate-pulse" /> : !q.data?.length ? <p className="px-4 py-8 text-center text-sm text-muted">No support sessions yet.</p> : (
          <ul className="divide-y divide-line">
            {q.data.map((s) => (
              <li key={s.id} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold">{s.staff_name}<Pill tone={SESSION_TONE[s.state]}>{SESSION_LABEL[s.state]}</Pill></p>
                  <p className="text-[13px]">“{s.reason}”</p>
                  <p className="text-[12px] text-muted tabular">{s.signed_in_at ? `Signed in ${when(s.signed_in_at)}` : `Link made ${when(s.created_at)}`}{s.ended_at ? ` · ended ${when(s.ended_at)}` : ` · until ${when(s.ends_at)}`} · {s.actions} change{s.actions === 1 ? '' : 's'}</p>
                </div>
                {can.support(me) && (s.state === 'active' || s.state === 'waiting') && <Button kind="outline" size="sm" onClick={() => end.mutate(s.id)} busy={end.isPending}>End now</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function SupportDialog({ c, open, onClose }: { c: Company; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [link, setLink] = useState<{ url: string; ends: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (open) { setReason(''); setMinutes(60); setLink(null); setError(null); } }, [open]);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      const s = await api<{ sign_in_url: string; ends_at: string }>(`/clients/${c.id}/support-sessions`, { body: { reason, minutes } });
      setLink({ url: s.sign_in_url, ends: s.ends_at });
      qc.invalidateQueries({ queryKey: ['sessions', c.id] });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={`Open ${c.name} as support`}
      description="You sign in as “Linaul support (your name)”. Their admins see who, why and everything you change."
      footer={link ? <Button onClick={onClose}>Done</Button> : <><Button kind="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} busy={busy} disabled={reason.trim().length < 3}>Get sign-in link</Button></>}>
      {link ? (
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-ok"><Check className="h-4 w-4" /> Ready. The link works once, within 10 minutes; the session ends {when(link.ends)}.</p>
          <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-bold text-white hover:bg-accent-ink"><ExternalLink className="h-4 w-4" /> Open {c.name} in a new tab</a>
          <button type="button" className="inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
            onClick={() => navigator.clipboard.writeText(link.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy the link instead
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Why do you need to open their system?" hint="They see this."><input id="support-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Invoice layout question from their accountant" /></Field>
          <Field label="For how long">
            <div className="flex flex-wrap gap-1.5">
              {[15, 30, 60, 120, 240].map((m) => <button key={m} type="button" onClick={() => setMinutes(m)} className={cn('rounded-lg border px-3 py-1.5 text-[13px] font-semibold', minutes === m ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line')}>{m < 60 ? `${m} min` : `${m / 60} h`}</button>)}
            </div>
          </Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}

// ─── Region ───────────────────────────────────────────────────────────────────

function regionLine(st: ClientStatus | null | undefined) {
  const co = st?.company;
  if (!co) return '—';
  const r = COMPANY_REGIONS.find((x) => x.key === co.country_code);
  return [r?.label ?? co.country_code, co.currency, co.dial_code, co.timezone].filter(Boolean).join(' · ') || '—';
}

/** Country (time zone, phone code, currency) and the company's bata and diesel price, on their system. */
function RegionCard({ c }: { c: Company }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const co = c.last_check?.status?.company;
  const editable = can.editCompanySettings(me) && !!co;
  const known = !!co && co.currency !== undefined;
  const saved = useMemo(() => ({
    region: COMPANY_REGIONS.find((x) => x.key === co?.country_code)?.key ?? '',
    bata: co?.bata_per_day != null ? String(co.bata_per_day) : '',
    fuel: co?.fuel_price_per_litre != null ? String(co.fuel_price_per_litre) : '',
  }), [co]);
  const [form, setForm] = useState(saved);
  useEffect(() => setForm(saved), [saved]);
  const r = COMPANY_REGIONS.find((x) => x.key === form.region);
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const bad = [form.bata, form.fuel].some((v) => v.trim() !== '' && !(Number(v) >= 0));
  const save = useMutation({
    mutationFn: () => api<Company>(`/clients/${c.id}/config`, {
      method: 'PUT',
      body: {
        ...(form.region && form.region !== saved.region ? { region: form.region } : {}),
        ...(form.bata !== saved.bata ? { defaultBataPerDay: num(form.bata) } : {}),
        ...(form.fuel !== saved.fuel ? { fuelPricePerLitre: num(form.fuel) } : {}),
      },
    }),
    onSuccess: (x) => { qc.setQueryData(['company', c.id], x); qc.invalidateQueries({ queryKey: ['activity', c.id] }); toast('Region saved on their system.', 'ok'); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  const changed = form.region !== saved.region || form.bata !== saved.bata || form.fuel !== saved.fuel;
  const cur = r?.baseCurrency ?? co?.currency ?? '';
  return (
    <Card className="grid gap-4 p-5 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <p className="text-sm font-bold">Region</p>
        <p className="text-[12.5px] text-muted">Where the company works. The country sets the time zone, phone code and currency the whole system shows (₹ for India, SAR for Saudi Arabia).</p>
      </div>
      {!co && <p className="text-[13px] text-muted sm:col-span-3">Not known until the system answers.</p>}
      {co && !known && <p className="text-[13px] text-muted sm:col-span-3">This system is on an older version that doesn't report its region yet. Saving still works.</p>}
      <Field label="Country">
        <select id="region-country" className={inputCls} value={form.region} disabled={!editable} onChange={(e) => setForm({ ...form, region: e.target.value })}>
          {!form.region && <option value="">Choose…</option>}
          {COMPANY_REGIONS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
      </Field>
      <Field label={`Bata per day${cur ? ` (${cur})` : ''}`} hint="For drivers without their own rate. Empty = none.">
        <input id="region-bata" inputMode="decimal" className={inputCls} value={form.bata} disabled={!editable} onChange={(e) => setForm({ ...form, bata: e.target.value })} />
      </Field>
      <Field label={`Diesel price per litre${cur ? ` (${cur})` : ''}`} hint="Prefilled on fuel entries. Empty = not set.">
        <input id="region-fuel" inputMode="decimal" className={inputCls} value={form.fuel} disabled={!editable} onChange={(e) => setForm({ ...form, fuel: e.target.value })} />
      </Field>
      {r && <p className="text-[12.5px] text-muted sm:col-span-3">{r.label}: currency {r.baseCurrency} · phone {r.defaultCountryDialCode} · time {r.timezone}</p>}
      {editable
        ? <Button className="self-start" disabled={!changed || bad} onClick={() => save.mutate()} busy={save.isPending}>Save region</Button>
        : <p className="text-[13px] text-muted sm:col-span-3">Only an Owner or Support can change these.</p>}
    </Card>
  );
}

// ─── Settings (connection) ────────────────────────────────────────────────────

function SettingsTab({ c }: { c: Company }) {
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const editable = can.connect(me);
  const [form, setForm] = useState({ name: c.name, status: c.status as CompanyStatus, ring: c.ring, app_code: c.app_code ?? '', notes: c.notes ?? '', web_base: c.web_base, api_base: c.api_base, platform_key: '' });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => api<Company>(`/clients/${c.id}`, { method: 'PATCH', body: { name: form.name, status: form.status, ring: form.ring, app_code: form.app_code.trim(), notes: form.notes, web_base: form.web_base, api_base: form.api_base, ...(form.platform_key.trim() ? { platform_key: form.platform_key.trim() } : {}) } }),
    onSuccess: (x) => { qc.setQueryData(['company', c.id], x); qc.invalidateQueries({ queryKey: ['companies'] }); setForm((f) => ({ ...f, platform_key: '' })); toast('Saved.'); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  const archive = useMutation({
    mutationFn: () => api(`/clients/${c.id}/archive`, { body: { archive: !c.archived } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['companies'] }); qc.invalidateQueries({ queryKey: ['company', c.id] }); toast(c.archived ? 'Restored.' : 'Archived.'); setArchiveOpen(false); if (!c.archived) nav('/companies'); },
  });
  return (
    <div className="flex flex-col gap-4">
      <RegionCard c={c} />
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Company name"><input id="set-name" className={inputCls} value={form.name} disabled={!editable} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Status">
          <select id="set-status" className={inputCls} value={form.status} disabled={!editable} onChange={(e) => setForm({ ...form, status: e.target.value as CompanyStatus })}>
            {(['Live', 'Trial', 'Demo', 'Suspended'] as const).map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Company code (Linaul apps)" hint="Drivers and operators type it in the Linaul app to reach this company. 3–12 letters or digits; empty = not in the apps.">
          <input id="set-app-code" className={cn(inputCls, 'font-mono uppercase')} value={form.app_code} disabled={!editable} maxLength={12} onChange={(e) => setForm({ ...form, app_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
        </Field>
        <Field label="Release ring" hint="Pilot companies get each release first; everyone else after it has run there.">
          <select id="set-ring" className={inputCls} value={form.ring} disabled={!editable} onChange={(e) => setForm({ ...form, ring: e.target.value as Company['ring'] })}>
            <option value="general">Everyone (gets releases after the pilot)</option><option value="pilot">Pilot (gets releases first)</option>
          </select>
        </Field>
        <Field label="Web address"><input id="set-web" className={inputCls} value={form.web_base} disabled={!editable} onChange={(e) => setForm({ ...form, web_base: e.target.value })} /></Field>
        <Field label="API address"><input id="set-api" className={inputCls} value={form.api_base} disabled={!editable} onChange={(e) => setForm({ ...form, api_base: e.target.value })} /></Field>
        <Field label="Replace platform key" hint="Only when it was changed on their server. Checked before saving." className="sm:col-span-2">
          <input id="set-key" type="password" autoComplete="off" className={cn(inputCls, 'font-mono')} value={form.platform_key} disabled={!editable} onChange={(e) => setForm({ ...form, platform_key: e.target.value })} placeholder="Leave empty to keep the current key" />
        </Field>
        <Field label="Notes" className="sm:col-span-2"><textarea id="set-notes" className={cn(inputCls, 'h-24 py-2')} value={form.notes} disabled={!editable} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        {editable ? <Button className="self-start" onClick={() => save.mutate()} busy={save.isPending}>Save</Button> : <p className="text-[13px] text-muted sm:col-span-2">Only an Owner or Engineer can change these.</p>}
      </Card>
      {can.archive(me) && (
        <Card className="flex flex-wrap items-center gap-3 border-bad-soft p-5">
          <div className="min-w-0 flex-1"><p className="font-bold">{c.archived ? 'Restore this company' : 'Archive this company'}</p><p className="text-[13px] text-muted">{c.archived ? 'Show it in the list again.' : 'Hides it from the list. Their system is not touched; nothing is deleted.'}</p></div>
          <Button kind={c.archived ? 'outline' : 'danger'} onClick={() => setArchiveOpen(true)}>{c.archived ? 'Restore' : 'Archive'}</Button>
        </Card>
      )}
      <Dialog open={archiveOpen} onClose={() => setArchiveOpen(false)} title={c.archived ? `Restore ${c.name}?` : `Archive ${c.name}?`}
        footer={<><Button kind="ghost" onClick={() => setArchiveOpen(false)}>Cancel</Button><Button kind={c.archived ? 'primary' : 'danger'} busy={archive.isPending} onClick={() => archive.mutate()}>{c.archived ? 'Restore' : 'Archive'}</Button></>}>
        <p className="text-sm text-muted">{c.archived ? 'It comes back in the companies list.' : 'It leaves the companies list. Their system keeps running.'}</p>
      </Dialog>
    </div>
  );
}

function CompanyActivity({ c }: { c: Company }) {
  const q = useQuery({ queryKey: ['activity', c.id], queryFn: () => api<Activity[]>(`/activity?client=${c.id}`) });
  return <ActivityList rows={q.data} loading={q.isLoading} hideCompany />;
}
