import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ShieldCheck, Smartphone } from 'lucide-react';
import { api, token, type Staff } from '../api';
import { Button, Field, inputCls } from '../ui';

type Step = { kind: 'password' } | { kind: 'code'; challenge: string } | { kind: 'setup'; challenge: string; secret: string; otpauth: string };

/** Email + password, then the authenticator code (set up here at the first sign-in). */
export default function SignInPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (step.kind === 'setup') QRCode.toDataURL(step.otpauth, { margin: 1, width: 200 }).then(setQr).catch(() => setQr(null));
  }, [step]);

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const r = await api<{ step: 'code' | 'setup'; challenge: string; secret?: string; otpauth_url?: string }>('/auth/login', { body: { email, password } });
      setStep(r.step === 'setup' ? { kind: 'setup', challenge: r.challenge, secret: r.secret!, otpauth: r.otpauth_url! } : { kind: 'code', challenge: r.challenge });
      setCode('');
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault(); if (step.kind === 'password') return;
    setError(null); setBusy(true);
    try {
      const r = await api<{ token: string; staff: Staff }>('/auth/verify', { body: { challenge: step.challenge, code } });
      token.set(r.token);
      qc.setQueryData(['me'], r.staff);
      nav(r.staff.must_change_password ? '/welcome' : '/companies', { replace: true });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-ink p-4">
      <div className="w-full max-w-md rounded-2xl bg-surface p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-xl font-black text-white">L</span>
          <div><p className="text-lg font-extrabold leading-tight">Linaul Control Center</p><p className="text-[13px] text-muted">For Linaul platform staff only</p></div>
        </div>
        {step.kind === 'password' ? (
          <form onSubmit={submitPassword} className="flex flex-col gap-4">
            <Field label="Email"><input id="email" type="email" autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Password"><input id="password" type="password" autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
            {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
            <Button type="submit" busy={busy}>Continue</Button>
          </form>
        ) : (
          <form onSubmit={submitCode} className="flex flex-col gap-4">
            {step.kind === 'setup' ? (
              <div className="flex flex-col gap-3">
                <p className="flex items-center gap-2 text-sm font-bold"><Smartphone className="h-4 w-4 text-accent" /> Set up two-step sign-in</p>
                <p className="text-sm text-muted">Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), then type the 6-digit code it shows.</p>
                <div className="flex items-center gap-4">
                  {qr ? <img src={qr} alt="QR code for your authenticator app" className="h-36 w-36 rounded-lg border border-line" /> : <div className="h-36 w-36 rounded-lg bg-sunk" />}
                  <div className="min-w-0 text-xs text-muted">Can’t scan? Type this key:<code className="mt-1 block break-all rounded bg-sunk px-2 py-1 font-mono text-[12px] text-ink">{step.secret.match(/.{1,4}/g)?.join(' ')}</code></div>
                </div>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 text-accent" /> Type the 6-digit code from your authenticator app.</p>
            )}
            <Field label="Code"><input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} className={`${inputCls} text-center font-mono text-lg tracking-[0.4em]`} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ''))} autoFocus required /></Field>
            {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
            <Button type="submit" busy={busy} disabled={code.length !== 6}>Sign in</Button>
            <button type="button" className="text-sm font-semibold text-muted hover:text-ink" onClick={() => { setStep({ kind: 'password' }); setError(null); }}>Back</button>
          </form>
        )}
      </div>
    </div>
  );
}
