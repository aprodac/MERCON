import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LifeBuoy, ShieldAlert } from 'lucide-react';
import { authStore } from '@/store/authStore';
import { supportService } from '@/services/supportService';

/**
 * /support-login#<token> — where a Linaul support link lands. The token sits after "#", so it never
 * reaches server logs; it works once, and the sign-in ends when the support session ends.
 */
export default function SupportLoginPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);

  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    const token = window.location.hash.replace(/^#/, '').trim();
    // Drop the token from the address bar and history straight away.
    window.history.replaceState(null, '', '/support-login');
    if (!token) { setError('This sign-in link is not complete. Open the whole link you were given.'); return; }
    supportService.login(token)
      .then(({ token: jwt, user }) => {
        authStore.setSession(jwt, user, false);
        navigate('/', { replace: true });
      })
      .catch((err) => setError(err?.response?.data?.error?.message || 'Could not sign in with this link.'));
  }, [navigate]);

  return (
    <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-sm border border-black/[0.06] p-8 flex flex-col items-center gap-3 text-center">
        <span className={error ? 'grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600' : 'grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-700'}>
          {error ? <ShieldAlert className="h-6 w-6" /> : <LifeBuoy className="h-6 w-6" />}
        </span>
        <h1 className="text-lg font-bold text-slate-900">{error ? 'Support link not working' : 'Opening support session…'}</h1>
        <p className="text-sm text-slate-600">
          {error ?? 'Signing you in as Linaul support. Everything you do is recorded and shown to this company’s admins.'}
        </p>
        {error && <Link to="/login" className="text-sm font-semibold text-brand hover:underline">Go to sign in</Link>}
      </div>
    </div>
  );
}
