/**
 * A company's accounts, made straight from the Control Center (owner, 30 Nov: "create operators,
 * admins or drivers accounts, not invite"). Admins and Operators get a username + password for the
 * web dashboard and the operator app; drivers get their phone + licence (and an optional password)
 * for the driver app. The company's own system checks every account (plan limits, duplicates,
 * phone and licence formats); passwords are never kept here.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Power, RefreshCw, Settings2, Smartphone, Truck, UserPlus, Users } from 'lucide-react';
import { isValidDriverLicence, isValidDriverPhone } from '@mercon/shared-types';
import { api, type Company } from './api';
import { slugUser } from './invite';
import { Button, Card, Dialog, Empty, Field, Pill, cn, inputCls, when } from './ui';

type AccountRole = 'Admin' | 'Operator' | 'Driver';

interface OfficeAccount { id: string; name: string; username: string; role: 'Admin' | 'Operator'; phone: string | null; email: string | null; active: boolean; can_sign_in: boolean; created_at: string }
interface DriverAccount { id: string; ref_id: string | null; name: string; phone: string | null; status: string; active: boolean; has_password: boolean; created_at: string }
interface Accounts { users: OfficeAccount[]; drivers: DriverAccount[] }
export interface Made { kind: 'office' | 'driver'; name: string; username?: string; role?: string; ref_id?: string; phone?: string; has_password?: boolean }

const ROLE_HELP: Record<AccountRole, string> = {
  Admin: 'Everything in the company, including users and settings.',
  Operator: 'Day-to-day work: trips, drivers, trucks, customers.',
  Driver: 'The driver app only: their trips, photos and documents.',
};

export const randomPassword = () => {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = new Uint32Array(10);
  crypto.getRandomValues(r);
  return Array.from(r, (n) => a[n % a.length]).join('');
};

function CopyLine({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-sunk px-3 py-2">
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <code className="truncate font-mono text-[13px] font-semibold text-ink">{value}</code>
        <button type="button" aria-label={`Copy ${label}`} className="text-muted hover:text-ink"
          onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {})}>
          {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </button>
      </span>
    </div>
  );
}

/** `initial`: an account made elsewhere (the New company wizard's first admin), shown as "Account ready". */
export function AddAccountDialog({ c, open, onClose, initial }: { c: Company; open: boolean; onClose: () => void; initial?: { r: Made; password: string | null } | null }) {
  const qc = useQueryClient();
  const [role, setRole] = useState<AccountRole>('Operator');
  const [name, setName] = useState(''); const [username, setUsername] = useState(''); const [password, setPassword] = useState('');
  const [phone, setPhone] = useState(''); const [email, setEmail] = useState('');
  const [first, setFirst] = useState(''); const [last, setLast] = useState(''); const [licence, setLicence] = useState(''); const [expiry, setExpiry] = useState('');
  const [driverPw, setDriverPw] = useState(true);
  const [made, setMade] = useState<{ r: Made; password: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMade(initial ?? null); setError(null); setRole('Operator'); setName(''); setUsername(''); setPassword(randomPassword()); setPhone(''); setEmail('');
    setFirst(''); setLast(''); setLicence(''); setExpiry(''); setDriverPw(true);
  }, [open, initial]);

  const office = role !== 'Driver';
  const ok = office
    ? name.trim().length >= 2 && /^[a-z0-9._-]{3,40}$/.test(username) && password.length >= 8
    : first.trim() && last.trim() && isValidDriverPhone(phone) && isValidDriverLicence(licence.trim()) && !!expiry && (!driverPw || password.trim().length >= 4);

  const go = async () => {
    setBusy(true); setError(null);
    try {
      const body = office
        ? { kind: 'office', role, name, username, password, phone: phone || null, email: email || null }
        : { kind: 'driver', first_name: first, last_name: last, phone_primary: phone, license_number: licence.trim(), license_expiry: expiry, password: driverPw ? password : null };
      const r = await api<Made>(`/clients/${c.id}/accounts`, { body });
      setMade({ r, password: office || driverPw ? password : null });
      qc.invalidateQueries({ queryKey: ['accounts', c.id] });
      qc.invalidateQueries({ queryKey: ['activity', c.id] });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const web = c.web_base.replace(/\/+$/, '');
  return (
    <Dialog open={open} onClose={onClose} title={made ? 'Account ready' : `Add an account to ${c.name}`}
      description={made ? undefined : 'They can sign in straight away. Send them the details privately.'}
      footer={made
        ? <><Button kind="ghost" onClick={() => setMade(null)}><UserPlus className="h-4 w-4" /> Add another</Button><Button onClick={onClose}>Done</Button></>
        : <><Button kind="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} busy={busy} disabled={!ok}><UserPlus className="h-4 w-4" /> Create account</Button></>}>
      {made ? (
        <div className="flex flex-col gap-2">
          <p className="mb-1 text-sm"><b>{made.r.name}</b> can now sign in to {c.name} as {made.r.kind === 'office' ? made.r.role : 'a driver'}.</p>
          {made.r.kind === 'office' ? (
            <>
              <CopyLine label="Web dashboard" value={web} />
              <CopyLine label="Username" value={made.r.username!} />
              {made.password && <CopyLine label="Password" value={made.password} />}
              <p className="mt-1 text-[12.5px] text-muted">Same username and password in the Linaul Operator app{c.app_code ? <> (company code <b className="font-mono">{c.app_code}</b>)</> : null}. They can change the password inside {c.name}.</p>
            </>
          ) : (
            <>
              <CopyLine label="Phone" value={made.r.phone!} />
              {made.password ? <CopyLine label="Password" value={made.password} /> : <CopyLine label="Licence number (signs in with it)" value={licence.trim()} />}
              <p className="mt-1 text-[12.5px] text-muted">In the Linaul Driver app{c.app_code ? <> (company code <b className="font-mono">{c.app_code}</b>)</> : null}: phone + {made.password ? 'password' : 'licence number'}. Driver ID {made.r.ref_id}.</p>
            </>
          )}
          <p className="text-[12px] text-muted">This password is shown only now; it isn’t kept in the Control Center.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div role="radiogroup" className="grid grid-cols-3 gap-2">
            {(Object.keys(ROLE_HELP) as AccountRole[]).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)}
                className={cn('rounded-xl border p-3 text-left transition', role === r ? 'border-accent bg-accent-soft' : 'border-line hover:bg-sunk/60')}>
                <span className="flex items-center gap-1.5 text-sm font-bold">{r === 'Driver' ? <Truck className="h-4 w-4" /> : r === 'Admin' ? <KeyRound className="h-4 w-4" /> : <Users className="h-4 w-4" />}{r}</span>
                <span className="mt-1 block text-[11.5px] leading-snug text-muted">{ROLE_HELP[r]}</span>
              </button>
            ))}
          </div>
          {office ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" className="sm:col-span-2"><input id="acc-name" className={inputCls} value={name} onChange={(e) => { setName(e.target.value); if (!username || username === slugUser(name)) setUsername(slugUser(e.target.value)); }} /></Field>
              <Field label="Username" hint="They sign in with it."><input id="acc-username" className={`${inputCls} font-mono`} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} /></Field>
              <Field label="Password" hint="At least 8 characters.">
                <div className="flex gap-2"><input id="acc-password" className={cn(inputCls, 'font-mono')} value={password} onChange={(e) => setPassword(e.target.value)} />
                  <Button type="button" kind="outline" onClick={() => setPassword(randomPassword())} aria-label="New password"><RefreshCw className="h-4 w-4" /></Button></div>
              </Field>
              <Field label="Phone (optional)"><input id="acc-phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+9665…" /></Field>
              <Field label="Email (optional)"><input id="acc-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name"><input id="acc-first" className={inputCls} value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
              <Field label="Last name"><input id="acc-last" className={inputCls} value={last} onChange={(e) => setLast(e.target.value)} /></Field>
              <Field label="Phone" hint="Saudi (05XXXXXXXX) or Indian (+91 98765 43210). They sign in with it."><input id="acc-dphone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05… or +91…" /></Field>
              <Field label="Licence / Iqama number" hint="Saudi: 10 digits starting 1 or 2. India: driving licence like TN01 20110012345."><input id="acc-licence" className={`${inputCls} font-mono`} value={licence} onChange={(e) => setLicence(e.target.value.toUpperCase().slice(0, 20))} /></Field>
              <Field label="Licence expiry"><input id="acc-expiry" type="date" className={inputCls} value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={driverPw} onChange={(e) => setDriverPw(e.target.checked)} /> Give an app password <span className="text-muted">(without one they sign in with phone + licence number)</span></label>
                {driverPw && (
                  <div className="flex gap-2 sm:w-1/2"><input id="acc-dpassword" aria-label="Driver password" className={cn(inputCls, 'font-mono')} value={password} onChange={(e) => setPassword(e.target.value)} />
                    <Button type="button" kind="outline" onClick={() => setPassword(randomPassword())} aria-label="New password"><RefreshCw className="h-4 w-4" /></Button></div>
                )}
              </div>
            </div>
          )}
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}

/** Accounts tab: who can sign in to this company. */
export function AccountsTab({ c, onAdd, canAdd }: { c: Company; onAdd: () => void; canAdd: boolean }) {
  const [manage, setManage] = useState<Managed | null>(null);
  const q = useQuery({ queryKey: ['accounts', c.id], queryFn: () => api<Accounts>(`/clients/${c.id}/accounts`), enabled: !!c.last_check?.ok });
  if (!c.last_check?.ok) return <Card className="p-6 text-sm text-muted">The accounts show once this company’s system answers.</Card>;
  if (q.isLoading) return <div className="h-48 animate-pulse rounded-xl bg-sunk" />;
  if (q.isError) return <Card className="p-6 text-sm text-bad">{(q.error as Error).message}</Card>;
  const { users, drivers } = q.data!;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{[[users.filter((u) => u.role === 'Admin').length, 'admin'], [users.filter((u) => u.role === 'Operator').length, 'operator'], [drivers.length, 'driver']].map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`).join(' · ')}</p>
        {canAdd && <Button onClick={onAdd}><UserPlus className="h-4 w-4" /> Add account</Button>}
      </div>
      <Card className="overflow-hidden">
        <p className="border-b border-line px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">Office · web dashboard and operator app</p>
        {users.length === 0 ? <Empty icon={<Users className="h-6 w-6" />} title="No admins or operators yet" /> : (
          <ul className="divide-y divide-line">
            {users.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{u.name}</p><p className="truncate font-mono text-[12px] text-muted">{u.username}{u.email ? ` · ${u.email}` : ''}</p></div>
                <Pill tone={u.role === 'Admin' ? 'accent' : 'info'} dot={false}>{u.role}</Pill>
                {!u.active ? <Pill tone="grey">Off</Pill> : !u.can_sign_in ? <Pill tone="warn">No password yet</Pill> : null}
                <span className="hidden w-28 text-right text-[12px] text-muted sm:block">{when(u.created_at)}</span>
                {canAdd && <Button size="sm" kind="outline" onClick={() => setManage({ kind: 'office', id: u.id, name: u.name, username: u.username, role: u.role, active: u.active })}><Settings2 className="h-3.5 w-3.5" /> Manage</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="overflow-hidden">
        <p className="border-b border-line px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">Drivers · driver app</p>
        {drivers.length === 0 ? <Empty icon={<Truck className="h-6 w-6" />} title="No drivers yet" /> : (
          <ul className="divide-y divide-line">
            {drivers.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{d.name}</p><p className="truncate text-[12px] text-muted">{d.ref_id} · {d.phone ?? 'no phone'}</p></div>
                <span className="inline-flex items-center gap-1 text-[12px] text-muted"><Smartphone className="h-3.5 w-3.5" />{d.has_password ? 'Password' : 'Phone + licence'}</span>
                {!d.active && <Pill tone="grey">Off</Pill>}
                <span className="hidden w-28 text-right text-[12px] text-muted sm:block">{when(d.created_at)}</span>
                {canAdd && <Button size="sm" kind="outline" onClick={() => setManage({ kind: 'driver', id: d.id, name: d.name, phone: d.phone, active: d.active })}><Settings2 className="h-3.5 w-3.5" /> Manage</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ManageAccountDialog c={c} account={manage} onClose={() => setManage(null)} />
    </div>
  );
}

type Managed =
  | { kind: 'office'; id: string; name: string; username: string; role: 'Admin' | 'Operator'; active: boolean }
  | { kind: 'driver'; id: string; name: string; phone: string | null; active: boolean };

/** New password, or switch an office account off / on. The password is shown once and not kept here. */
function ManageAccountDialog({ c, account, onClose }: { c: Company; account: Managed | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'password' | 'active' | null>(null);
  useEffect(() => { if (account) { setPassword(randomPassword()); setSaved(null); setError(null); } }, [account]);
  if (!account) return null;
  const office = account.kind === 'office';
  const min = office ? 8 : 4;
  const send = async (body: { password?: string; active?: boolean }, what: 'password' | 'active') => {
    setBusy(what); setError(null);
    try {
      await api(`/clients/${c.id}/accounts/${account.kind}/${account.id}`, { method: 'PUT', body });
      qc.invalidateQueries({ queryKey: ['accounts', c.id] });
      qc.invalidateQueries({ queryKey: ['activity', c.id] });
      if (what === 'password') setSaved(body.password!); else onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <Dialog open onClose={onClose} title={saved ? 'Password changed' : account.name}
      description={saved ? undefined : office ? `${account.role} · ${account.username}` : `Driver · ${account.phone ?? 'no phone'}`}
      footer={saved ? <Button onClick={onClose}>Done</Button> : <Button kind="ghost" onClick={onClose}>Close</Button>}>
      {saved ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm"><b>{account.name}</b> signs in with the new password from now on.</p>
          {office ? <CopyLine label="Username" value={account.username} /> : <CopyLine label="Phone" value={account.phone ?? ''} />}
          <CopyLine label="Password" value={saved} />
          <p className="text-[12px] text-muted">Shown only now; it isn’t kept in the Control Center.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <Field label="New password" hint={`At least ${min} characters. ${office ? 'Web dashboard and operator app.' : 'Driver app (phone + password).'}`}>
            <div className="flex gap-2">
              <input id="manage-password" className={cn(inputCls, 'font-mono')} value={password} onChange={(e) => setPassword(e.target.value)} />
              <Button type="button" kind="outline" onClick={() => setPassword(randomPassword())} aria-label="New password"><RefreshCw className="h-4 w-4" /></Button>
              <Button onClick={() => send({ password }, 'password')} busy={busy === 'password'} disabled={password.length < min}><KeyRound className="h-4 w-4" /> Set</Button>
            </div>
          </Field>
          {office && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <div><p className="text-sm font-semibold">{account.active ? 'Can sign in' : 'Switched off'}</p>
                <p className="text-[12.5px] text-muted">{account.active ? 'Switching off stops them signing in; nothing they did is removed.' : 'Switch back on to let them sign in again.'}</p></div>
              <Button kind="outline" onClick={() => send({ active: !account.active }, 'active')} busy={busy === 'active'}><Power className="h-4 w-4" /> {account.active ? 'Switch off' : 'Switch on'}</Button>
            </div>
          )}
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
