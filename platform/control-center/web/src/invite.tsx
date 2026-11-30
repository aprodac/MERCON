/** Invite an Admin into a company: a one-time "set your password" link to send them. */
import { useEffect, useState } from 'react';
import { Check, Copy, UserPlus } from 'lucide-react';
import { api, type Company, type Invite } from './api';
import { Button, Dialog, Field, inputCls, when } from './ui';

export function InviteLink({ invite, company }: { invite: Invite; company: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">Send this to them privately (WhatsApp, email). They choose their own password and sign in to {company} as <b>{invite.username}</b>.</p>
      <div className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2.5 font-mono text-[12px] text-white">
        <span className="min-w-0 flex-1 break-all">{invite.invite_url}</span>
        <button type="button" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(invite.invite_url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
      <p className="text-[12.5px] text-muted">Works once, until {when(invite.expires_at)}. Lost it? Invite them again with another username, or reset their password inside {company}.</p>
    </div>
  );
}

export function InviteDialog({ c, open, onClose, initial }: { c: Company; open: boolean; onClose: () => void; initial?: Invite | null }) {
  const [name, setName] = useState(''); const [username, setUsername] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState('');
  const [result, setResult] = useState<Invite | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setResult(initial ?? null); setError(null); if (!initial) { setName(''); setUsername(''); setEmail(''); setPhone(''); } } }, [open, initial]);
  const go = async () => {
    setBusy(true); setError(null);
    try { setResult(await api<Invite>(`/clients/${c.id}/admin-invites`, { body: { name, username, email: email || null, phone: phone || null } })); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={result ? 'Invite ready' : `Invite an admin to ${c.name}`}
      description={result ? undefined : 'They get the Admin role in this company and set their own password from the link.'}
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button kind="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} busy={busy} disabled={name.trim().length < 2 || !/^[a-z0-9._-]{3,40}$/.test(username)}><UserPlus className="h-4 w-4" /> Make invite</Button></>}>
      {result ? <InviteLink invite={result} company={c.name} /> : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><input id="inv-name" className={inputCls} value={name} onChange={(e) => { setName(e.target.value); if (!username || username === slugUser(name)) setUsername(slugUser(e.target.value)); }} /></Field>
          <Field label="Username" hint="They sign in with it."><input id="inv-username" className={`${inputCls} font-mono`} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} /></Field>
          <Field label="Phone (optional)"><input id="inv-phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+9665…" /></Field>
          <Field label="Email (optional)" className="sm:col-span-2"><input id="inv-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad sm:col-span-2">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}

export const slugUser = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 40);
