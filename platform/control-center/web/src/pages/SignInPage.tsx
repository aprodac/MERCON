import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, token, type Staff } from '../api';
import { Button, Field, inputCls } from '../ui';

/** Email + password (owner, 30 Nov: no two-step code). */
export default function SignInPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const r = await api<{ token: string; staff: Staff }>('/auth/login', { body: { email, password } });
      token.set(r.token);
      qc.setQueryData(['me'], r.staff);
      nav('/companies', { replace: true });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-ink p-4">
      <div className="w-full max-w-md rounded-2xl bg-surface p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-xl font-black text-white">L</span>
          <div><p className="text-lg font-extrabold leading-tight">Linaul Control Center</p><p className="text-[13px] text-muted">For Linaul platform staff only</p></div>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Email"><input id="email" type="email" autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          <Field label="Password"><input id="password" type="password" autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
          <Button type="submit" busy={busy}>Sign in</Button>
        </form>
      </div>
    </div>
  );
}
