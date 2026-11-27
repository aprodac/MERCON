/** Small UI kit for the Control Center: buttons, fields, pills, cards, dialog, tabs, toasts. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Company, CompanyStatus } from './api';

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type BtnKind = 'primary' | 'outline' | 'ghost' | 'danger';
export function Button({ kind = 'primary', size = 'md', className, children, busy, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; size?: 'sm' | 'md'; busy?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || busy}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        kind === 'primary' && 'bg-accent text-white hover:bg-accent-ink',
        kind === 'outline' && 'border border-line bg-surface text-ink hover:bg-sunk',
        kind === 'ghost' && 'text-ink hover:bg-sunk',
        kind === 'danger' && 'bg-bad text-white hover:opacity-90',
        className,
      )}>
      {busy ? 'Working…' : children}
    </button>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5 min-w-0', className)}>
      <span className="text-[12px] font-bold text-muted">{label}</span>
      {children}
      {error ? <span className="text-[12px] font-semibold text-bad">{error}</span> : hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </label>
  );
}

export const inputCls = 'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('rounded-xl border border-line bg-surface', className)}>{children}</div>;
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'grey' | 'accent';
const TONE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-info-soft text-info', grey: 'bg-sunk text-muted', accent: 'bg-accent-soft text-accent-ink',
};
export function Pill({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-bold whitespace-nowrap', TONE[tone])}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}

export const STATUS_TONE: Record<CompanyStatus, Tone> = { Live: 'ok', Trial: 'info', Demo: 'accent', Suspended: 'grey' };

/** Healthy / Can't reach / Not checked, from the last status read. */
export function health(c: Company): { tone: Tone; label: string } {
  if (!c.last_check) return { tone: 'grey', label: 'Not checked' };
  if (!c.last_check.ok) return { tone: 'bad', label: 'Can’t reach' };
  if (c.last_check.status?.maintenance.on) return { tone: 'warn', label: 'Maintenance' };
  const p = c.last_check.status?.plan;
  if (p?.access.state === 'suspended') return { tone: 'grey', label: 'Paused' };
  if (p?.access.state === 'read_only') return { tone: 'bad', label: 'Read-only' };
  if (p?.access.state === 'grace') return { tone: 'warn', label: 'Trial ended' };
  if (p?.access.state === 'trial_ending') return { tone: 'warn', label: `Trial: ${p.access.daysLeft} d left` };
  if (p && (p.levels.drivers === 'over' || p.levels.users === 'over')) return { tone: 'warn', label: 'Over its limit' };
  return { tone: 'ok', label: 'Healthy' };
}

export function CompanyLogo({ name, src, color, size = 36 }: { name: string; src?: string | null; color?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initials = name.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  if (src && !broken) {
    return <span className="grid shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-white" style={{ width: size, height: size }}>
      <img src={src} alt="" className="max-h-full max-w-full object-contain p-0.5" onError={() => setBroken(true)} />
    </span>;
  }
  return <span className="grid shrink-0 place-items-center rounded-lg font-extrabold text-white" style={{ width: size, height: size, background: color || '#24211F', fontSize: size * 0.34 }}>{initials}</span>;
}

export function Dialog({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className={cn('w-full rounded-t-2xl sm:rounded-2xl bg-surface shadow-2xl max-h-[92vh] flex flex-col', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-start gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-extrabold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full hover:bg-sunk"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { key: T; label: string; badge?: number }[] }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold', value === t.key ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink')}>
          {t.label}{t.badge ? <span className="ml-1.5 rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">{t.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">{icon}</span>
      <p className="text-base font-bold">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

// ─── Toasts ───────────────────────────────────────────────────────────────────
type Toast = { id: number; text: string; tone: 'ok' | 'bad' };
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'ok' | 'bad' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 right-4 left-4 sm:left-auto z-[60] flex flex-col gap-2 sm:w-96">
        {items.map((t) => (
          <div key={t.id} className={cn('rounded-xl border px-4 py-3 text-sm font-semibold shadow-lg', t.tone === 'ok' ? 'border-ok-soft bg-surface text-ok' : 'border-bad-soft bg-surface text-bad')}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
