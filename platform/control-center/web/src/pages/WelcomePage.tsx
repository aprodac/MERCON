import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, token, type Staff } from '../api';
import { useMe } from '../App';
import { Button, Field, inputCls, useToast } from '../ui';

/** First sign-in (choose your own password) and My account (change it). */
export default function WelcomePage({ account }: { account?: boolean }) {
  const me = useMe();
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = again.length > 0 && again !== next;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const saved = await api<Staff>('/auth/password', { body: { current, next } });
      qc.setQueryData(['me'], saved);
      toast('Password changed.');
      setCurrent(''); setNext(''); setAgain('');
      if (!account) nav('/companies', { replace: true });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className={account ? 'mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6' : 'flex min-h-full items-center justify-center bg-ink p-4'}>
      <div className={account ? 'max-w-md' : 'w-full max-w-md rounded-2xl bg-surface p-7 shadow-2xl'}>
        <h1 className="text-2xl font-extrabold tracking-tight">{account ? 'My account' : `Welcome, ${me.name}`}</h1>
        <p className="mt-1 mb-5 text-sm text-muted">
          {account ? `${me.role} · ${me.email} · two-step sign-in on` : 'Choose your own password. The one you were given only works for this first sign-in.'}
        </p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label={account ? 'Current password' : 'Password you were given'}><input id="current" type="password" autoComplete="current-password" className={inputCls} value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
          <Field label="New password" hint="At least 10 characters."><input id="next" type="password" autoComplete="new-password" className={inputCls} value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} /></Field>
          <Field label="New password again" error={mismatch ? 'The two passwords differ.' : null}><input id="again" type="password" autoComplete="new-password" className={inputCls} value={again} onChange={(e) => setAgain(e.target.value)} required /></Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" busy={busy} disabled={mismatch || next.length < 10}>{account ? 'Change password' : 'Save and continue'}</Button>
            {!account && <Button type="button" kind="ghost" onClick={() => { token.set(null); qc.clear(); nav('/sign-in'); }}>Sign out</Button>}
          </div>
        </form>
      </div>
    </div>
  );
}
