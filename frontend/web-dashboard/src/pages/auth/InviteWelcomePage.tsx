import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { authStore } from '@/store/authStore';

/**
 * /welcome#<token> — where a staff invite lands (made in the Linaul Control Center). The person sets
 * their own password; the link works once, for 72 hours. The token sits after "#", out of server logs.
 */
export default function InviteWelcomePage() {
  const navigate = useNavigate();
  const tokenRef = useRef<string>('');
  const [who, setWho] = useState<{ name: string | null; username: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (tokenRef.current) return;
    tokenRef.current = window.location.hash.replace(/^#/, '').trim();
    window.history.replaceState(null, '', '/welcome');
    if (!tokenRef.current) { setError('This link is not complete. Open the whole link you were sent.'); return; }
    api.post('/auth/invite/check', { token: tokenRef.current })
      .then((r) => setWho(r.data.data))
      .catch((e) => setError(e?.response?.data?.error?.message || 'This link does not work.'));
  }, []);

  const mismatch = again.length > 0 && again !== password;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post('/auth/invite/accept', { token: tokenRef.current, password });
      authStore.setRememberedUser?.(null);
      navigate('/login', { replace: true, state: { welcome: who?.username } });
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Could not save your password.');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-sm border border-black/[0.06] p-8 flex flex-col gap-4">
        <span className={error && !who ? 'grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600' : 'grid h-12 w-12 place-items-center rounded-2xl bg-orange-50 text-[#E8450F]'}>
          {error && !who ? <ShieldAlert className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
        </span>
        {!who ? (
          <>
            <h1 className="text-lg font-bold text-slate-900">{error ? 'Invite link not working' : 'Checking your invite…'}</h1>
            {error && <p className="text-sm text-slate-600">{error}</p>}
            {error && <Link to="/login" className="text-sm font-semibold text-[#E8450F] hover:underline">Go to sign in</Link>}
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Welcome{who.name ? `, ${who.name}` : ''}</h1>
              <p className="text-sm text-slate-600">Choose your password. You will sign in as <b className="font-semibold text-slate-900">{who.username}</b>.</p>
            </div>
            <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Password
              <input id="invite-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)}
                className="h-11 rounded-lg border border-slate-200 px-3 font-normal focus:outline-none focus:ring-2 focus:ring-[#E8450F]/30" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Password again
              <input id="invite-password-again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)}
                className="h-11 rounded-lg border border-slate-200 px-3 font-normal focus:outline-none focus:ring-2 focus:ring-[#E8450F]/30" />
              {mismatch && <span className="text-xs font-semibold text-rose-600">The two passwords differ.</span>}
            </label>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
            <button type="submit" disabled={busy || mismatch || password.length < 8}
              className="h-11 rounded-lg bg-[#E8450F] text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
