import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, ShieldCheck, ShieldOff, Users } from 'lucide-react';
import { api, type Role, type Staff } from '../api';
import { Page, useMe } from '../App';
import { Button, Card, Dialog, Empty, Field, Pill, ago, cn, inputCls, useToast } from '../ui';

const ROLE_HELP: Record<Role, string> = {
  Owner: 'Everything, including staff and archiving companies',
  Support: 'Change modules and brand, open companies as support',
  Engineer: 'Add and connect companies, check their systems',
};
const ROLE_TONE = { Owner: 'accent', Support: 'info', Engineer: 'grey' } as const;
const tempPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(r, (n) => a[n % a.length]).join('');
};

/** Platform staff (Owner only): who can use the Control Center and what they may do. */
export default function StaffPage() {
  const me = useMe();
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api<Staff[]>('/staff') });
  const [editing, setEditing] = useState<Staff | 'new' | null>(null);
  const placeholders = (q.data ?? []).filter((s) => s.placeholder && s.is_active).length;
  return (
    <Page title="Platform staff" description="Aprodac people who use the Control Center. Everyone signs in with a password and an authenticator app. These are not company users: each company manages its own Admins, Operators and Drivers."
      actions={<Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Add staff</Button>}>
      {placeholders > 0 && (
        <div className="rounded-xl border border-warn-soft bg-warn-soft/70 px-4 py-3 text-sm text-warn">
          <b>{placeholders} placeholder account{placeholders === 1 ? '' : 's'}.</b> They stand in until the real platform staff are named: give each the person’s name and email (or switch it off).
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
          <Card key={r} className="px-4 py-3"><p className="flex items-center justify-between text-sm font-bold">{r}<span className="tabular text-muted">{(q.data ?? []).filter((s) => s.role === r && s.is_active).length}</span></p><p className="text-[12.5px] text-muted">{ROLE_HELP[r]}</p></Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        {q.isLoading ? <div className="h-40 animate-pulse" /> : !q.data?.length ? <Empty icon={<Users className="h-6 w-6" />} title="No staff" /> : (
          <ul className="divide-y divide-line">
            {q.data.map((s) => (
              <li key={s.id} className={cn('flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center', !s.is_active && 'opacity-55')}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold">{s.name}{s.id === me.id && <span className="rounded border border-line px-1 text-[10px] font-semibold text-muted">You</span>}
                    <Pill tone={ROLE_TONE[s.role]}>{s.role}</Pill>{s.placeholder && <Pill tone="warn">Placeholder</Pill>}{!s.is_active && <Pill tone="grey">Switched off</Pill>}</p>
                  <p className="text-[12.5px] text-muted">{s.email} · signed in {ago(s.last_login_at)}</p>
                </div>
                <span className={cn('inline-flex items-center gap-1 text-[12.5px] font-semibold', s.totp_enabled ? 'text-ok' : 'text-warn')}>
                  {s.totp_enabled ? <ShieldCheck className="h-4 w-4" /> : <ShieldOff className="h-4 w-4" />}{s.totp_enabled ? 'Two-step on' : 'Sets it up at first sign-in'}
                </span>
                <Button kind="outline" size="sm" onClick={() => setEditing(s)}>Edit</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <StaffDialog value={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}

function StaffDialog({ value, onClose }: { value: Staff | 'new' | null; onClose: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const isNew = value === 'new';
  const s = value && value !== 'new' ? value : null;
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [role, setRole] = useState<Role>('Support');
  const [active, setActive] = useState(true); const [temp, setTemp] = useState(''); const [reset2, setReset2] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const k = value === null ? null : isNew ? 'new' : s!.id;
  if (k !== key) {
    setKey(k); setShown(null); setReset2(false);
    setName(s?.name ?? ''); setEmail(s?.email ?? ''); setRole(s?.role ?? 'Support'); setActive(s?.is_active ?? true); setTemp(isNew ? tempPassword() : '');
  }
  const save = useMutation({
    mutationFn: () => isNew
      ? api<Staff>('/staff', { body: { name, email, role, temp_password: temp } })
      : api<Staff>(`/staff/${s!.id}`, { method: 'PATCH', body: { ...(name !== s!.name ? { name } : {}), ...(email !== s!.email ? { email } : {}), ...(role !== s!.role ? { role } : {}), ...(active !== s!.is_active ? { is_active: active } : {}), ...(reset2 ? { reset_two_step: true } : {}), ...(temp ? { temp_password: temp } : {}) } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff'] });
      if (temp) setShown(temp); else { toast('Saved.'); onClose(); }
    },
    onError: (e) => toast((e as Error).message, 'bad'),
  });
  const self = s?.id === me.id;
  return (
    <Dialog open={value !== null} onClose={onClose} title={shown ? 'Give them this password' : isNew ? 'Add platform staff' : `Edit ${s?.name}`}
      description={shown ? 'Send it privately. It works for their first sign-in only; they then choose their own and set up an authenticator app.' : undefined}
      footer={shown ? <Button onClick={() => { setShown(null); onClose(); }}>Done</Button> : <><Button kind="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => save.mutate()} busy={save.isPending} disabled={name.trim().length < 2 || !email.includes('@') || (isNew && temp.length < 10)}>{isNew ? 'Add' : 'Save'}</Button></>}>
      {shown ? (
        <code className="block rounded-lg bg-ink px-4 py-3 text-center font-mono text-lg tracking-wider text-white">{shown}</code>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Name"><input id="staff-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email" hint="They sign in with it."><input id="staff-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role">
            <div className="flex flex-col gap-1.5">
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                <label key={r} className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5', role === r ? 'border-accent bg-accent-soft' : 'border-line', self && 'cursor-not-allowed opacity-60')}>
                  <input type="radio" name="role" className="mt-1" checked={role === r} disabled={self} onChange={() => setRole(r)} />
                  <span><b className="block text-sm">{r}</b><span className="text-[12.5px] text-muted">{ROLE_HELP[r]}</span></span>
                </label>
              ))}
            </div>
          </Field>
          {isNew ? (
            <Field label="First-sign-in password" hint="Made for you; shown once after saving.">
              <div className="flex gap-2"><input id="staff-temp" className={cn(inputCls, 'font-mono')} value={temp} onChange={(e) => setTemp(e.target.value)} /><Button type="button" kind="outline" onClick={() => setTemp(tempPassword())} aria-label="New password"><RefreshCw className="h-4 w-4" /></Button></div>
            </Field>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg bg-sunk/60 p-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} /> Can sign in</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={reset2} onChange={(e) => setReset2(e.target.checked)} /> Reset two-step sign-in (lost phone)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!temp} onChange={(e) => setTemp(e.target.checked ? tempPassword() : '')} /> Give a new first-sign-in password</label>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
