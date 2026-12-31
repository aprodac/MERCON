import { useState, type ReactNode } from 'react';
import { ArrowRight, Check, Search, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import DriverAvatar from '@/components/ui/DriverAvatar';
import type { ChipTone } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { PAY_PARTS } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import type { PayPackageFields } from '@/services/payrollService';

/** A headline figure with a picture of it under it. Clickable ones filter the page or open another. */
export function Tile({ icon: Icon, tone, label, value, unit, foot, children, onClick, active, to, loading }: {
  icon: LucideIcon; tone: ChipTone; label: string; value: ReactNode; unit?: ReactNode; foot?: ReactNode; children?: ReactNode; onClick?: () => void; active?: boolean; to?: string; loading?: boolean;
}) {
  const t = TONE_CLASSES[tone];
  const cls = cn('group flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left shadow-xs outline-none transition', (onClick || to) && 'hover:border-ring/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring', active && 'border-ring ring-1 ring-ring');
  const body = (
    <>
      <span className="flex items-center gap-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg border', t.bg, t.fg, t.border)}><Icon className="size-4" /></span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{label}</span>
        {to && <ArrowRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />}
      </span>
      {loading ? <Skeleton className="h-8 w-28" /> : (
        <span className="truncate text-2xl font-semibold leading-8 tracking-tight text-foreground">
          {unit && <span className="mr-1 text-xs font-medium text-muted-foreground">{unit}</span>}<span className="fin-num">{value}</span>
        </span>
      )}
      {children !== undefined && <span className="flex min-h-4 items-center">{loading ? <Skeleton className="h-2 w-full" /> : children}</span>}
      {foot !== undefined && <span className="flex min-h-4 flex-wrap items-center gap-x-3 text-[11px] leading-4 text-muted-foreground">{!loading && foot}</span>}
    </>
  );
  if (to) return <Link to={to} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={active} className={cls}>{body}</button>;
  return <div className={cls}>{body}</div>;
}
export const Tiles = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('grid shrink-0 grid-cols-2 gap-3 xl:grid-cols-4', className)}>{children}</div>;

/** A card with a title row, the same as on the finance overview. */
export function Panel({ title, note, action, className, bodyClassName, children }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; className?: string; bodyClassName?: string; children: ReactNode }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border bg-card shadow-xs', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3.5 pb-2">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {note && <span className="text-[11px] text-muted-foreground">{note}</span>}
          <span className="flex-1" />
          {action}
        </div>
      )}
      <div className={cn('flex min-h-0 flex-1 flex-col px-4 pb-4', !title && !action && 'pt-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export interface Part { label: string; value: number; color: string }
/** One bar split into parts, each with its figure on hover. `max` keeps bars in a list comparable; `plain` is for long lists. */
export function PartsBar({ parts, max, className, height = 'h-2', plain }: { parts: Part[]; max?: number; className?: string; height?: string; plain?: boolean }) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((t, p) => t + p.value, 0);
  const scale = Math.max(max ?? total, total, 1);
  if (plain) {
    return (
      <span className={cn('flex w-full gap-0.5 overflow-hidden rounded-full bg-muted', height, className)}>
        {shown.map((p) => <span key={p.label} title={`${p.label} ${whole(p.value)}`} className="h-full min-w-[3px]" style={{ width: `${(p.value / scale) * 100}%`, background: p.color }} />)}
      </span>
    );
  }
  return (
    <TooltipProvider delay={100}>
      <span className={cn('flex w-full gap-0.5 overflow-hidden rounded-full bg-muted', height, className)}>
        {shown.map((p) => (
          <Tooltip key={p.label}>
            <TooltipTrigger render={<span className="h-full min-w-[3px] transition-opacity hover:opacity-80" style={{ width: `${(p.value / scale) * 100}%`, background: p.color }} aria-label={`${p.label} ${whole(p.value)}`} />} />
            <TooltipContent><span className="text-xs">{p.label} <span className="fin-num font-semibold">{whole(p.value)}</span></span></TooltipContent>
          </Tooltip>
        ))}
      </span>
    </TooltipProvider>
  );
}
export const Dot = ({ color, className }: { color: string; className?: string }) => <span className={cn('inline-block size-2 shrink-0 rounded-full', className)} style={{ background: color }} />;
export function Legend({ parts, values, className }: { parts: { label: string; color: string; value?: number }[]; values?: boolean; className?: string }) {
  return (
    <span className={cn('flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-muted-foreground', className)}>
      {parts.map((p) => <span key={p.label} className="inline-flex items-center gap-1.5"><Dot color={p.color} />{p.label}{values && <span className="fin-num font-medium text-foreground">{whole(p.value ?? 0)}</span>}</span>)}
    </span>
  );
}
export const payParts = (p: PayPackageFields): Part[] => PAY_PARTS.map((x) => ({ label: x.label, color: x.color, value: p[x.key] }));

/** A share of a whole as a ring, with the figure inside. */
export function Ring({ value, color = 'var(--chip-positive-dot)', size = 44, children, label }: { value: number; color?: string; size?: number; children?: ReactNode; label: string }) {
  const v = Math.max(0, Math.min(1, value || 0));
  const r = (size - 6) / 2;
  const len = 2 * Math.PI * r;
  return (
    <span role="img" aria-label={label} className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={5} />
        {v > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" strokeDasharray={`${len * v} ${len}`} />}
      </svg>
      <span className="fin-num absolute text-[11px] font-semibold text-foreground">{children ?? `${Math.round(v * 100)}%`}</span>
    </span>
  );
}

const names = (name: string) => { const w = name.trim().split(/\s+/); return { firstName: w[0] ?? '', lastName: w.length > 1 ? w[w.length - 1] : '' }; };
export const Face = ({ name, photo, size = 'sm' }: { name: string; photo?: string | null; size?: 'xs' | 'sm' | 'md' | 'lg' }) => <DriverAvatar src={photo} {...names(name)} size={size} />;
/** Photo or initials, name, and what they do. */
export function Person({ name, photo, sub, size, className }: { name: string; photo?: string | null; sub?: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <Face name={name} photo={photo} size={size} />
      <span className="min-w-0"><span className="block truncate font-medium text-foreground">{name}</span>{sub && <span className="block truncate text-[11px] text-muted-foreground">{sub}</span>}</span>
    </span>
  );
}
/** The first few faces and how many more. */
export function Faces({ people, max = 6 }: { people: { name: string; photo?: string | null }[]; max?: number }) {
  return (
    <span className="flex items-center -space-x-1">
      {people.slice(0, max).map((p, i) => <span key={i} title={p.name} className="rounded-full ring-2 ring-card"><Face name={p.name} photo={p.photo} size="xs" /></span>)}
      {people.length > max && <span className="pl-3 text-[11px] font-medium text-muted-foreground">+{people.length - max}</span>}
    </span>
  );
}

/** Where a month stands: done steps ticked, the current one lit. */
export function Steps({ steps, at, className }: { steps: { label: string; sub?: ReactNode }[]; at: number; className?: string }) {
  return (
    <ol className={cn('flex w-full', className)}>
      {steps.map((s, i) => {
        const done = i < at; const now = i === at;
        return (
          <li key={s.label} aria-current={now ? 'step' : undefined} className="relative flex flex-1 flex-col items-center gap-1 text-center">
            {i > 0 && <span className={cn('absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2', done || now ? 'bg-chip-positive-dot' : 'bg-border')} />}
            <span className={cn('relative z-10 flex size-6 items-center justify-center rounded-full border-2 text-[11px] font-bold', done ? 'border-chip-positive-dot bg-chip-positive-dot text-white' : now ? 'border-brand bg-card text-brand ring-4 ring-brand/15' : 'border-border bg-card text-muted-foreground')}>
              {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn('text-xs font-medium', now || done ? 'text-foreground' : 'text-muted-foreground')}>{s.label}</span>
            {s.sub && <span className="px-1 text-[11px] leading-tight text-muted-foreground">{s.sub}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <span className={cn('relative block w-60 max-w-full', className)}>
      <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder.replace('…', '')} className="h-8 bg-card pl-8 text-xs" />
    </span>
  );
}

/** What an empty page is for, and the one thing to do about it. */
export function Empty({ icon: Icon, title, text, children, tone = 'neutral' }: { icon: LucideIcon; title: string; text?: ReactNode; children?: ReactNode; tone?: ChipTone }) {
  const t = TONE_CLASSES[tone];
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <span className={cn('mb-3 flex size-12 items-center justify-center rounded-2xl border', t.bg, t.fg, t.border)}><Icon className="size-6" /></span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {text && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{text}</p>}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export interface Column { key: string; label: string; parts: Part[]; active?: boolean; onClick?: () => void }
/** Monthly columns, stacked. One scale; the figures are on hover and in the list beside or below. */
export function Columns({ data, height = 150, className }: { data: Column[]; height?: number; className?: string }) {
  const [over, setOver] = useState<string | null>(null);
  const total = (c: Column) => c.parts.reduce((t, p) => t + p.value, 0);
  const max = Math.max(1, ...data.map(total));
  return (
    <div className={cn('flex w-full items-end gap-1.5', className)} style={{ height: height + 34 }}>
      {data.map((c) => {
        const t = total(c);
        const lit = over ? over === c.key : c.active;
        return (
          <button key={c.key} type="button" disabled={!c.onClick} onClick={c.onClick} onMouseEnter={() => setOver(c.key)} onMouseLeave={() => setOver(null)} onFocus={() => setOver(c.key)} onBlur={() => setOver(null)}
            aria-label={`${c.label}: ${cur()} ${whole(t)}`} className={cn('relative flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', c.onClick && 'cursor-pointer')}>
            {(lit || data.length <= 4) && t > 0 && <span className="fin-num mb-1 whitespace-nowrap text-[11px] font-semibold text-foreground">{whole(t)}</span>}
            <span className={cn('flex w-full max-w-9 flex-col gap-0.5 overflow-hidden rounded-t transition-opacity', !lit && (over || data.some((d) => d.active)) && 'opacity-45')} style={{ height: t > 0 ? Math.max(3, (t / max) * height) : 2 }}>
              {t > 0 ? [...c.parts].reverse().filter((p) => p.value > 0).map((p) => <span key={p.label} style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} />) : <span className="h-0.5 bg-border" />}
            </span>
            <span className={cn('mt-1.5 truncate text-[11px]', lit ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{c.label}</span>
            {over === c.key && c.parts.length > 1 && t > 0 && (
              <span className="pointer-events-none absolute bottom-full z-30 mb-1 block w-max space-y-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-left text-[11px] shadow-lg">
                {c.parts.map((p) => <span key={p.label} className="flex items-center gap-1.5 text-muted-foreground"><Dot color={p.color} />{p.label}<span className="fin-num ml-auto pl-3 font-medium text-foreground">{whole(p.value)}</span></span>)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
