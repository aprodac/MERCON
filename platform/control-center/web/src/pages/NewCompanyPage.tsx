import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Boxes, Check, CheckCircle2, Copy, PlugZap, RefreshCw, Server, TriangleAlert } from 'lucide-react';
import { BUSINESS_PACKS, COMPANY_REGIONS, MODULES, PLANS, TRIAL_DAYS, TRIAL_PLAN, packSelection, planDef, type CompanyRegionKey } from '@mercon/shared-types';
import { ApiError, api, type Company, type CompanyStatus } from '../api';
import { randomPassword, type Made } from '../accounts';
import { slugUser } from '../invite';
import { Page, can, useMe } from '../App';
import { BrandForm, BrandPreview, numbersOk, type BrandDraft } from '../brand';
import { Button, Card, Field, cn, inputCls, useToast } from '../ui';

const STEPS = ['Company', 'Kind of business', 'Brand', 'Connect', 'First admin', 'Review'] as const;
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const url = (s: string) => /^https?:\/\/[^\s/]+/.test(s.trim());

/** New company: who they are, what they do (business pack), their brand, and how to reach their system. */
export default function NewCompanyPage() {
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [status, setStatus] = useState<CompanyStatus>('Live');
  const [ring, setRing] = useState<Company['ring']>('general');
  const [plan, setPlan] = useState<string>(TRIAL_PLAN);
  const [appCode, setAppCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [pack, setPack] = useState<string>('contract');
  const [region, setRegion] = useState<CompanyRegionKey>('SA');
  const [brand, setBrand] = useState<BrandDraft>({ appName: '', legalName: '', color: '#FD4D03', logo: null, vat: '', cr: '' });
  const [web, setWeb] = useState('');
  const [apiBase, setApiBase] = useState('');
  const [apiTouched, setApiTouched] = useState(false);
  const [platformKey, setPlatformKey] = useState('');
  const [test, setTest] = useState<{ ok: boolean; text: string; web?: string | null } | null>(null);
  const [admin, setAdmin] = useState(() => ({ on: true, name: '', username: '', email: '', phone: '', password: randomPassword() }));
  const [testing, setTesting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!can.connect(me)) return <Page title="New company"><p className="text-sm text-muted">Only an Owner or Engineer can add companies.</p></Page>;

  const effectiveApi = apiTouched ? apiBase : web ? `${web.replace(/\/+$/, '')}/api` : '';
  const packSel = packSelection(BUSINESS_PACKS.find((p) => p.key === pack)!);
  // ZATCA is Saudi e-invoicing: off for companies outside Saudi Arabia
  const sel = region === 'SA' ? packSel : { ...packSel, enabledModules: packSel.enabledModules.filter((m) => m !== 'zatca') };
  const regionDef = COMPANY_REGIONS.find((r) => r.key === region)!;
  const valid = [
    name.trim().length >= 2 && /^[a-z0-9][a-z0-9-]{0,62}$/.test(key) && (!appCode || /^[A-Z0-9]{3,12}$/.test(appCode)),
    !!pack,
    brand.appName.trim().length > 0 && /^#[0-9a-fA-F]{6}$/.test(brand.color) && numbersOk(brand),
    url(web) && url(effectiveApi) && platformKey.trim().length >= 32 && test?.ok === true,
    !admin.on || (admin.name.trim().length >= 2 && /^[a-z0-9._-]{3,40}$/.test(admin.username) && admin.password.length >= 8),
    true,
  ];

  const runTest = async () => {
    setTesting(true); setTest(null);
    try {
      const r = await api<{ client: string | null; company: { name: string | null }; version: string | null; counts: { drivers: number }; web: { ok: boolean; status?: number; error?: string } | null }>('/clients/test', { body: { api_base: effectiveApi, platform_key: platformKey.trim(), web_base: web.replace(/\/+$/, '') } });
      // The web address is only a warning: DNS or the certificate may still be on its way.
      const webNote = r.web && !r.web.ok ? `The web address did not answer (${r.web.error ?? `status ${r.web.status}`}). Their team can't open the dashboard there yet.` : null;
      setTest({ ok: true, text: `Connected to ${r.company.name ?? 'the system'}${r.client ? ` (${r.client})` : ''}${r.version ? `, version ${r.version}` : ''} · ${r.counts.drivers} drivers.`, web: webNote });
    } catch (e) { setTest({ ok: false, text: (e as Error).message }); } finally { setTesting(false); }
  };

  const create = async () => {
    setCreating(true); setError(null);
    try {
      const c = await api<Company>('/clients', { body: { key, name: name.trim(), status, ring, app_code: appCode || null, notes: notes.trim() || null, pack, api_base: effectiveApi, web_base: web.replace(/\/+$/, ''), platform_key: platformKey.trim() } });
      try {
        await api('/clients/' + c.id + '/config', {
          method: 'PUT',
          body: {
            enabledModules: sel.enabledModules, disabledFeatures: sel.disabledFeatures, pack, region,
            appName: brand.appName.trim(), ...(brand.legalName.trim() ? { companyLegalName: brand.legalName.trim() } : {}),
            primaryColor: brand.color.toUpperCase(), logoUrl: brand.logo,
            ...(brand.vat.trim() ? { vatNumber: brand.vat.trim() } : {}), ...(brand.cr.trim() ? { crNumber: brand.cr.trim() } : {}),
          },
        });
        toast(`${name} added, with the ${BUSINESS_PACKS.find((p) => p.key === pack)?.label} modules and its brand.`);
      } catch (e) {
        toast(`${name} added, but its modules and brand were not applied: ${e instanceof ApiError ? e.message : 'try again from its page'}.`, 'bad');
      }
      // Plan, and the trial clock when it starts as a Trial (limits come from the plan).
      try {
        await api(`/clients/${c.id}/plan`, { method: 'PUT', body: { plan, ...(status === 'Trial' ? { trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString() } : {}) } });
      } catch (e) { toast(`The plan was not set: ${(e as Error).message}. Set it on the company’s Plan tab.`, 'bad'); }
      let firstAdmin: { r: Made; password: string } | null = null;
      if (admin.on) {
        try {
          const r = await api<Made>(`/clients/${c.id}/accounts`, { body: { kind: 'office', role: 'Admin', name: admin.name.trim(), username: admin.username, password: admin.password, email: admin.email.trim() || null, phone: admin.phone.trim() || null } });
          firstAdmin = { r, password: admin.password };
        } catch (e) { toast(`The first admin was not made: ${(e as Error).message}. Use “Add account” on its page.`, 'bad'); }
      }
      qc.invalidateQueries({ queryKey: ['companies'] });
      nav(`/companies/${c.id}`, { state: firstAdmin ? { firstAdmin } : null });
    } catch (e) { setError((e as Error).message); } finally { setCreating(false); }
  };

  return (
    <Page title="New company" back={<Link to="/companies" className="mb-1 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Companies</Link>}
      description="Add a transport company to Linaul. Its own system (server, database, address) must already be running; this connects it and sets its modules and brand.">
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button type="button" onClick={() => i < step && setStep(i)} disabled={i > step}
              className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-bold', i === step ? 'border-accent bg-accent-soft text-accent-ink' : i < step ? 'border-ok-soft bg-ok-soft text-ok' : 'border-line text-muted')}>
              {i < step ? <Check className="h-3.5 w-3.5" /> : <span className="tabular">{i + 1}</span>} {s}
            </button>
          </li>
        ))}
      </ol>

      <Card className="p-5 sm:p-6">
        {step === 0 && (
          <div className="grid max-w-2xl gap-4">
            <Field label="Company name"><input id="company-name" className={inputCls} value={name} autoFocus onChange={(e) => { setName(e.target.value); if (!keyTouched) setKey(slug(e.target.value)); if (!codeTouched) setAppCode(slug(e.target.value).replace(/-/g, '').toUpperCase().slice(0, 12)); if (!brand.appName || brand.appName === name) setBrand({ ...brand, appName: e.target.value }); }} placeholder="e.g. MMT – Maal Amal Mudun" /></Field>
            <Field label="Short name" hint="Lowercase, no spaces: the same as CLIENT_NAME on its server (e.g. mmt).">
              <input id="company-key" className={cn(inputCls, 'font-mono')} value={key} onChange={(e) => { setKeyTouched(true); setKey(e.target.value.toLowerCase()); }} />
            </Field>
            <Field label="Company code (Linaul apps)" hint="Drivers and operators type it in the Linaul app to reach this company (e.g. MMT). Leave empty if they use their own-brand apps.">
              <input id="company-app-code" className={cn(inputCls, 'font-mono uppercase')} value={appCode} maxLength={12} onChange={(e) => { setCodeTouched(true); setAppCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); }} />
            </Field>
            <Field label="Country" hint="Sets the company's timezone, phone country code and accounting currency.">
              <div role="radiogroup" aria-label="Country" className="inline-flex flex-wrap gap-1 self-start rounded-lg bg-sunk p-1">
                {COMPANY_REGIONS.map((r) => <button key={r.key} type="button" role="radio" aria-checked={region === r.key} onClick={() => setRegion(r.key)} className={cn('rounded-md px-3 py-1.5 text-[13px] font-semibold', region === r.key ? 'bg-surface shadow-sm' : 'text-muted')}>{r.label}</button>)}
              </div>
            </Field>
            <Field label="Status">
              <div role="radiogroup" aria-label="Status" className="inline-flex flex-wrap gap-1 self-start rounded-lg bg-sunk p-1">
                {(['Live', 'Trial', 'Demo'] as const).map((s) => <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)} className={cn('rounded-md px-3 py-1.5 text-[13px] font-semibold', status === s ? 'bg-surface shadow-sm' : 'text-muted')}>{s}</button>)}
              </div>
            </Field>
            <Field label="Plan" hint={status === 'Trial' ? `Starts a ${TRIAL_DAYS}-day trial with this plan’s limits; you can change it any time.` : 'Sets the driver and office-user limits; change it any time on the Plan tab.'}>
              <div role="radiogroup" aria-label="Plan" className="inline-flex flex-wrap gap-1 self-start rounded-lg bg-sunk p-1">
                {PLANS.map((p) => <button key={p.key} type="button" role="radio" aria-checked={plan === p.key} onClick={() => setPlan(p.key)} className={cn('rounded-md px-3 py-1.5 text-[13px] font-semibold', plan === p.key ? 'bg-surface shadow-sm' : 'text-muted')}>{p.label}</button>)}
              </div>
            </Field>
            <Field label="Release ring" hint="Pilot companies get each new release first, before everyone else.">
              <div role="radiogroup" aria-label="Release ring" className="inline-flex flex-wrap gap-1 self-start rounded-lg bg-sunk p-1">
                {([['general', 'Everyone'], ['pilot', 'Pilot']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={ring === v} onClick={() => setRing(v)} className={cn('rounded-md px-3 py-1.5 text-[13px] font-semibold', ring === v ? 'bg-surface shadow-sm' : 'text-muted')}>{l}</button>)}
              </div>
            </Field>
            <Field label="Notes" hint="Optional: contract, contact person, anything the team should know."><textarea id="company-notes" className={cn(inputCls, 'h-24 py-2')} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} /></Field>
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div role="radiogroup" aria-label="Kind of business" className="flex flex-col gap-2">
              {BUSINESS_PACKS.map((p) => (
                <button key={p.key} type="button" role="radio" aria-checked={pack === p.key} onClick={() => setPack(p.key)}
                  className={cn('flex items-start gap-3 rounded-xl border p-3.5 text-left', pack === p.key ? 'border-accent bg-accent-soft ring-2 ring-accent/15' : 'border-line hover:border-ink/25')}>
                  <Boxes className={cn('mt-0.5 h-5 w-5 shrink-0', pack === p.key ? 'text-accent' : 'text-muted')} />
                  <span><span className="block font-bold">{p.label}</span><span className="block text-[13px] text-muted">{p.example}</span></span>
                </button>
              ))}
            </div>
            <div className="rounded-xl bg-sunk/60 p-4">
              <p className="text-sm">{BUSINESS_PACKS.find((p) => p.key === pack)?.description}</p>
              <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-muted">Switched on · {sel.enabledModules.filter((k) => !MODULES.find((m) => m.key === k)?.internal).length}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {MODULES.filter((m) => !m.internal && sel.enabledModules.includes(m.key)).map((m) => (
                  <span key={m.key} className={cn('rounded-md px-2 py-0.5 text-[12px] font-semibold', m.tier === 'core' ? 'bg-ink text-white' : 'bg-surface border border-line')}>{m.label}</span>
                ))}
              </div>
              {sel.disabledFeatures.length > 0 && <p className="mt-3 text-[12.5px] text-muted">Off: {sel.disabledFeatures.map((f) => MODULES.flatMap((m) => m.features ?? []).find((x) => x.key === f)?.label).join(', ')}</p>}
              <p className="mt-3 text-[12px] text-muted">You can change any of this later on the company’s Modules tab.</p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <BrandForm value={brand} onChange={setBrand} />
            <BrandPreview value={brand} />
          </div>
        )}

        {step === 3 && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
            <div className="flex flex-col gap-4">
              <Field label="Web address" hint="Where their team opens the dashboard."><input id="company-web" className={inputCls} value={web} onChange={(e) => { setWeb(e.target.value.trim()); setTest(null); }} placeholder="https://mmt.linaul.com" /></Field>
              <Field label="API address" hint="Usually the web address + /api.">
                <input id="company-api" className={inputCls} value={effectiveApi} onChange={(e) => { setApiTouched(true); setApiBase(e.target.value.trim()); setTest(null); }} />
              </Field>
              <Field label="Platform key" hint="From their server — see the steps on the right. Kept encrypted here; never shown again.">
                <input id="company-key-secret" type="password" autoComplete="off" className={cn(inputCls, 'font-mono')} value={platformKey} onChange={(e) => { setPlatformKey(e.target.value); setTest(null); }} />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" kind="outline" onClick={runTest} busy={testing} disabled={!url(web) || !url(effectiveApi) || platformKey.trim().length < 32}><PlugZap className="h-4 w-4" /> Test connection</Button>
                {test && <span className={cn('flex items-center gap-1.5 text-[13px] font-semibold', test.ok ? 'text-ok' : 'text-bad')}>{test.ok && <CheckCircle2 className="h-4 w-4" />}{test.text}</span>}
              </div>
              {test?.web && <p className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] font-semibold text-warn"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{test.web}</p>}
            </div>
            <div className="rounded-xl border border-line bg-sunk/50 p-4 text-[13px]">
              <p className="flex items-center gap-2 font-bold"><Server className="h-4 w-4 text-accent" /> Their server, before you connect</p>
              <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-muted">
                <li>The stack is running with <code className="rounded bg-surface px-1 font-mono text-ink">CLIENT_NAME={key || 'short-name'}</code> (<code className="font-mono">scripts/provision/server-setup.sh</code>).</li>
                <li>Its address answers over https.</li>
                <li>On that server, copy the platform key:
                  <Cmd text={`sudo bash scripts/provision/client-secrets.sh show-platform ${key || '<short-name>'}`} />
                </li>
              </ol>
              <p className="mt-3 text-[12px] text-muted">Creating the server from here comes in the next phase.</p>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="grid max-w-2xl gap-4">
            <label className="flex items-start gap-3 rounded-xl border border-line p-3.5">
              <input id="admin-on" type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-accent)]" checked={admin.on} onChange={(e) => setAdmin({ ...admin, on: e.target.checked })} />
              <span><span className="block font-bold">Make the company’s first admin</span><span className="block text-[13px] text-muted">They get the Admin role and can sign in straight away with this username and password. You send them the details (shown again after adding).</span></span>
            </label>
            {admin.on && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" className="sm:col-span-2"><input id="admin-name" className={inputCls} value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value, username: !admin.username || admin.username === slugUser(admin.name) ? slugUser(e.target.value) : admin.username })} /></Field>
                <Field label="Username" hint="They sign in with it."><input id="admin-username" className={cn(inputCls, 'font-mono')} value={admin.username} onChange={(e) => setAdmin({ ...admin, username: e.target.value.toLowerCase() })} /></Field>
                <Field label="Password" hint="At least 8 characters.">
                  <div className="flex gap-2"><input id="admin-password" className={cn(inputCls, 'font-mono')} value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} />
                    <Button type="button" kind="outline" onClick={() => setAdmin({ ...admin, password: randomPassword() })} aria-label="New password"><RefreshCw className="h-4 w-4" /></Button></div>
                </Field>
                <Field label="Phone (optional)"><input id="admin-phone" className={inputCls} value={admin.phone} onChange={(e) => setAdmin({ ...admin, phone: e.target.value })} /></Field>
                <Field label="Email (optional)" className="sm:col-span-2"><input id="admin-email" type="email" className={inputCls} value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} /></Field>
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted">Company</dt><dd className="font-semibold">{name} <span className="font-mono text-[12px] text-muted">({key})</span></dd>
              <dt className="text-muted">App code</dt><dd className="font-mono">{appCode || '— (not in the Linaul apps)'}</dd>
              <dt className="text-muted">Plan</dt><dd>{planDef(plan)?.label}{status === 'Trial' ? ` · ${TRIAL_DAYS}-day trial` : ''} · {planDef(plan)?.limits.drivers ?? 'no limit on'} drivers, {planDef(plan)?.limits.users ?? 'no limit on'} office users</dd>
              <dt className="text-muted">Country</dt><dd>{regionDef.label} · {regionDef.baseCurrency} · {regionDef.defaultCountryDialCode} · {regionDef.timezone}</dd>
              <dt className="text-muted">Status</dt><dd>{status} · {ring === 'pilot' ? 'pilot ring' : 'everyone ring'}</dd>
              <dt className="text-muted">Kind of business</dt><dd>{BUSINESS_PACKS.find((p) => p.key === pack)?.label} · {sel.enabledModules.length} modules</dd>
              <dt className="text-muted">Name in the apps</dt><dd>{brand.appName}</dd>
              {brand.legalName && <><dt className="text-muted">Legal name</dt><dd>{brand.legalName}</dd></>}
              <dt className="text-muted">VAT / CR number</dt><dd className="font-mono">{brand.vat.trim() || 'No VAT number yet'} / {brand.cr.trim() || 'No CR number yet'}</dd>
              <dt className="text-muted">Web address</dt><dd className="break-all">{web}</dd>
              <dt className="text-muted">API address</dt><dd className="break-all">{effectiveApi}</dd>
              <dt className="text-muted">Connection</dt><dd className="text-ok font-semibold">{test?.text}</dd>
              <dt className="text-muted">First admin</dt><dd>{admin.on ? <>{admin.name} <span className="font-mono text-[12px] text-muted">({admin.username})</span> — can sign in straight away; details shown after adding</> : 'None now'}</dd>
            </dl>
            <BrandPreview value={brand} />
            {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad lg:col-span-2">{error}</p>}
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button kind="ghost" onClick={() => (step ? setStep(step - 1) : nav('/companies'))}><ArrowLeft className="h-4 w-4" /> {step ? 'Back' : 'Cancel'}</Button>
        {step < STEPS.length - 1
          ? <Button onClick={() => setStep(step + 1)} disabled={!valid[step]}>Next: {STEPS[step + 1]} <ArrowRight className="h-4 w-4" /></Button>
          : <Button onClick={create} busy={creating}>Add {name || 'company'}</Button>}
      </div>
      {step === 3 && !test?.ok && <p className="-mt-3 text-right text-[12.5px] text-muted">Test the connection to continue.</p>}
    </Page>
  );
}

function Cmd({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="mt-1.5 flex items-center gap-2 rounded-lg bg-ink px-2.5 py-2 font-mono text-[11.5px] text-white">
      <span className="min-w-0 flex-1 break-all">{text}</span>
      <button type="button" aria-label="Copy" className="shrink-0 opacity-70 hover:opacity-100" onClick={() => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </span>
  );
}
