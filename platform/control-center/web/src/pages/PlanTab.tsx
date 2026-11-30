import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Lock, PauseCircle, PlayCircle } from 'lucide-react';
import { PLANS, TRIAL_DAYS, TRIAL_GRACE_DAYS, TRIAL_PLAN, planDef, type LimitLevel } from '@mercon/shared-types';
import { api, type Company } from '../api';
import { can, useMe } from '../App';
import { Button, Card, Dialog, Field, Pill, cn, inputCls, useToast, when, type Tone } from '../ui';

const DAY = 86_400_000;
const LEVEL_TONE: Record<LimitLevel, Tone> = { ok: 'ok', near: 'warn', full: 'warn', over: 'bad' };
const STATE: Record<string, { tone: Tone; label: string }> = {
  full: { tone: 'ok', label: 'Normal' }, trial: { tone: 'info', label: 'On trial' }, trial_ending: { tone: 'warn', label: 'Trial ending' },
  grace: { tone: 'warn', label: 'Trial ended (grace)' }, read_only: { tone: 'bad', label: 'Read-only' }, suspended: { tone: 'grey', label: 'Paused' },
};
const toInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
const limitText = (n: number | null) => (n == null ? 'No limit' : String(n));

/** Company → Plan: which plan, its limits and usage, the trial, and read-only / paused. */
export function PlanTab({ c }: { c: Company }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const p = c.last_check?.status?.plan;
  const editable = can.editCompanySettings(me) && !!p;
  const [plan, setPlan] = useState<string>(p?.plan ?? '');
  const [drivers, setDrivers] = useState<string>(p?.limits.drivers == null ? '' : String(p.limits.drivers));
  const [users, setUsers] = useState<string>(p?.limits.users == null ? '' : String(p.limits.users));
  const [trialEnd, setTrialEnd] = useState<string>(toInput(p?.trial_ends_at ?? null));
  const [confirm, setConfirm] = useState<null | 'read_only' | 'suspended' | 'full'>(null);
  useEffect(() => {
    setPlan(p?.plan ?? ''); setDrivers(p?.limits.drivers == null ? '' : String(p.limits.drivers));
    setUsers(p?.limits.users == null ? '' : String(p.limits.users)); setTrialEnd(toInput(p?.trial_ends_at ?? null));
  }, [p?.plan, p?.limits.drivers, p?.limits.users, p?.trial_ends_at]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Company>(`/clients/${c.id}/plan`, { method: 'PUT', body }),
    onSuccess: (x) => { qc.setQueryData(['company', c.id], x); qc.invalidateQueries({ queryKey: ['companies'] }); toast('Saved in their system.'); setConfirm(null); },
    onError: (e) => toast((e as Error).message, 'bad'),
  });

  if (!p) {
    return <Card className="p-5 text-sm text-muted">{c.last_check?.ok ? 'This company’s system is older and doesn’t report a plan yet. It will after its next release.' : 'Not known until the system answers.'}</Card>;
  }

  const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))));
  const def = planDef(plan);
  const pickPlan = (k: string) => {
    setPlan(k);
    const d = planDef(k);
    if (d) { setDrivers(d.limits.drivers == null ? '' : String(d.limits.drivers)); setUsers(d.limits.users == null ? '' : String(d.limits.users)); }
  };
  const endIso = (d: string) => (d ? new Date(`${d}T23:59:59Z`).toISOString() : null);
  const changed = plan !== (p.plan ?? '') || num(drivers) !== p.limits.drivers || num(users) !== p.limits.users || toInput(p.trial_ends_at) !== trialEnd;
  const st = STATE[p.access.state] ?? STATE.full;
  const trialOver = p.access.trialOver;
  const extend = (days: number) => {
    const from = Math.max(Date.now(), p.trial_ends_at ? new Date(p.trial_ends_at).getTime() : 0);
    save.mutate({ trial_ends_at: new Date(from + days * DAY).toISOString(), ...(p.access_setting === 'read_only' ? { access: 'full' } : {}) });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-4">
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          {(['drivers', 'users'] as const).map((k) => {
            const lim = p.limits[k]; const used = p.usage[k];
            const pct = lim ? Math.min(100, Math.round((used / Math.max(lim, 1)) * 100)) : 0;
            return (
              <div key={k}>
                <div className="flex items-baseline justify-between"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">{k === 'drivers' ? 'Active drivers' : 'Office users'}</p><Pill tone={LEVEL_TONE[p.levels[k]]}>{p.levels[k] === 'ok' ? 'OK' : p.levels[k] === 'near' ? 'Nearly full' : p.levels[k] === 'full' ? 'Full' : 'Over'}</Pill></div>
                <p className="mt-1 text-2xl font-extrabold tabular">{used}<span className="text-base font-semibold text-muted"> / {limitText(lim)}</span></p>
                {lim != null && <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunk"><div className={cn('h-full rounded-full', p.levels[k] === 'ok' ? 'bg-ok' : p.levels[k] === 'over' ? 'bg-bad' : 'bg-warn')} style={{ width: `${pct}%` }} /></div>}
              </div>
            );
          })}
          <p className="text-[12.5px] text-muted sm:col-span-2">At the limit their team can’t add more drivers or office users; everything already there keeps working. Linaul’s own accounts don’t count.</p>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Plan" className="sm:col-span-2">
            <div role="radiogroup" aria-label="Plan" className="grid gap-2 sm:grid-cols-3">
              {PLANS.map((x) => (
                <button key={x.key} type="button" role="radio" aria-checked={plan === x.key} disabled={!editable} onClick={() => pickPlan(x.key)}
                  className={cn('rounded-xl border p-3 text-left disabled:opacity-60', plan === x.key ? 'border-accent bg-accent-soft ring-2 ring-accent/15' : 'border-line hover:border-ink/25')}>
                  <b className="block">{x.label}</b>
                  <span className="block text-[12.5px] text-muted">{limitText(x.limits.drivers)} drivers · {limitText(x.limits.users)} office users</span>
                  <span className="mt-1 block text-[12px] text-muted">{x.addOnsIncluded ? 'Add-on modules included' : 'Add-ons priced separately'}</span>
                </button>
              ))}
            </div>
          </Field>
          <Field label="Driver limit" hint={def ? `${def.label}: ${limitText(def.limits.drivers)}. Empty = no limit.` : 'Empty = no limit.'}>
            <input id="plan-drivers" type="number" min={0} className={inputCls} value={drivers} disabled={!editable} onChange={(e) => setDrivers(e.target.value)} />
          </Field>
          <Field label="Office user limit" hint={def ? `${def.label}: ${limitText(def.limits.users)}. Empty = no limit.` : 'Empty = no limit.'}>
            <input id="plan-users" type="number" min={0} className={inputCls} value={users} disabled={!editable} onChange={(e) => setUsers(e.target.value)} />
          </Field>
          <Field label="Trial ends" hint={`Empty = not on trial. After it ends: ${TRIAL_GRACE_DAYS} days of grace, then read-only.`} className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              <input id="plan-trial-end" type="date" className={cn(inputCls, 'w-auto')} value={trialEnd} disabled={!editable} onChange={(e) => setTrialEnd(e.target.value)} />
              {trialEnd && editable && <Button kind="ghost" onClick={() => setTrialEnd('')}>No trial</Button>}
              {!trialEnd && editable && <Button kind="ghost" onClick={() => { setTrialEnd(toInput(new Date(Date.now() + TRIAL_DAYS * DAY).toISOString())); if (!plan) pickPlan(TRIAL_PLAN); }}>Start a {TRIAL_DAYS}-day trial</Button>}
            </div>
          </Field>
          {editable
            ? <Button className="self-start" disabled={!changed} busy={save.isPending && !confirm} onClick={() => save.mutate({ plan: plan || null, limits: { drivers: num(drivers), users: num(users) }, trial_ends_at: endIso(trialEnd) })}>Save plan</Button>
            : <p className="text-[13px] text-muted sm:col-span-2">Only an Owner or Support can change the plan.</p>}
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card className="p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Access now</p>
          <div className="mt-1.5"><Pill tone={st.tone}>{st.label}</Pill></div>
          <dl className="mt-3 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
            <dt className="text-muted">Plan</dt><dd>{p.plan_label ?? 'None set'}</dd>
            <dt className="text-muted">Trial ends</dt><dd>{p.trial_ends_at ? when(p.trial_ends_at) : '—'}</dd>
            {p.access.readOnlyFrom && <><dt className="text-muted">Read-only from</dt><dd>{when(p.access.readOnlyFrom)}</dd></>}
            {p.access.daysLeft != null && <><dt className="text-muted">Days left</dt><dd className="tabular">{p.access.daysLeft}</dd></>}
          </dl>
          {editable && p.trial_ends_at && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button kind="outline" size="sm" onClick={() => extend(14)} busy={save.isPending}><CalendarPlus className="h-4 w-4" /> Extend 14 days</Button>
            </div>
          )}
        </Card>
        {editable && (
          <Card className="flex flex-col gap-2 p-5">
            <p className="font-bold">Read-only and pause</p>
            <p className="text-[13px] text-muted">Read-only: they sign in, view and export, but can’t change anything. Paused: nobody signs in. Nothing is deleted. Linaul support still gets in.</p>
            <div className="flex flex-wrap gap-2">
              {(p.access_setting !== 'full' || p.access.state === 'read_only') && <Button kind="outline" size="sm" onClick={() => setConfirm('full')}><PlayCircle className="h-4 w-4" /> Back to normal</Button>}
              {p.access_setting !== 'read_only' && <Button kind="outline" size="sm" onClick={() => setConfirm('read_only')}><Lock className="h-4 w-4" /> Make read-only</Button>}
              {p.access_setting !== 'suspended' && <Button kind="danger" size="sm" onClick={() => setConfirm('suspended')}><PauseCircle className="h-4 w-4" /> Pause</Button>}
            </div>
          </Card>
        )}
      </div>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)}
        title={confirm === 'suspended' ? `Pause ${c.name}?` : confirm === 'read_only' ? `Make ${c.name} read-only?` : `Switch ${c.name} back to normal?`}
        footer={<><Button kind="ghost" onClick={() => setConfirm(null)}>Cancel</Button><Button kind={confirm === 'suspended' ? 'danger' : 'primary'} busy={save.isPending} onClick={() => save.mutate({ access: confirm, ...(confirm === 'full' && trialOver ? { trial_ends_at: null } : {}) })}>{confirm === 'suspended' ? 'Pause' : confirm === 'read_only' ? 'Make read-only' : 'Back to normal'}</Button></>}>
        <p className="text-sm text-muted">
          {confirm === 'suspended' ? 'Everyone in the company is signed out within a minute and can’t sign in — web and both apps. Their status here becomes Suspended.'
            : confirm === 'read_only' ? 'They keep signing in and can view, print and export, but adding and changing is refused. Drivers can’t update trips.'
            : trialOver ? 'Everything works again within a minute. Their trial is over, so the trial date is cleared too: choose their plan above.' : 'Everything works again within a minute.'}
        </p>
      </Dialog>
    </div>
  );
}
