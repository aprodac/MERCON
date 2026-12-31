import { Link } from 'react-router-dom';
import { Building2, Route, Truck, UserRound, type LucideIcon } from 'lucide-react';
import { outlookSteps, type FinanceDashboard, type FinanceParty, type ProfitGroup, type ProfitOverview } from '@mercon/shared-types';

import { PartyAvatar } from '@/components/finance/ageing/PartyAvatar';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { VatLine } from '@/components/finance/overview/MoneyTiles';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';

/** From the bank balance today to what is left in 30 days, one step per line. */
export function Outlook({ d }: { d: FinanceDashboard }) {
  const o = d.outlook;
  if (!o) return <><p className="py-6 text-center text-xs text-muted-foreground">Add a bank or cash account to see this.</p><VatLine vat={d.vat} /></>;
  return (
    <>
      <div className="space-y-3">
        {outlookSteps(o).map((s) => {
          const end = s.key === 'end';
          const edge = end || s.key === 'cash';
          const fill = edge ? (s.value < 0 ? 'bg-chip-negative-dot' : 'bg-chip-teal-dot') : s.value >= 0 ? 'bg-chip-positive-dot' : 'bg-chip-orange-dot';
          return (
            <div key={s.key} className={cn(end && 'border-t pt-3')}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                <span className={edge ? 'font-semibold text-foreground' : 'text-muted-foreground'}>{s.label}</span>
                <span className={cn('fin-num font-semibold', end ? cn('text-base', TONE_CLASSES[s.value < 0 ? 'negative' : 'positive'].fg) : 'text-foreground')}>{!edge && s.value > 0 ? '+' : ''}{whole(s.value)}</span>
              </div>
              <div className="relative h-2.5 rounded-full bg-muted"><span className={cn('absolute inset-y-0 rounded-full', fill)} style={{ left: `${s.left}%`, width: `${Math.max(s.width, s.value ? 0.8 : 0)}%` }} /></div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 mb-4 text-[11px] text-muted-foreground">
        {o.late_customers > 0 ? <>Another <span className="fin-num font-semibold text-foreground">{whole(o.late_customers)}</span> is already late from customers. It is not counted, as it may not come.</> : 'If customers pay on their due date.'}
        {' '}Salaries, fuel, rent and VAT not yet entered as bills are not counted, so expect less.
      </p>
      <div className="mt-auto"><VatLine vat={d.vat} /></div>
    </>
  );
}

export function Debtors({ rows, max }: { rows: FinanceParty[]; max: number }) {
  if (!rows.length) return <p className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">Nobody owes you anything.</p>;
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={`/finance/invoices?tab=unpaid&customer=${r.id}`} className="group flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <PartyAvatar name={r.name} logo={r.logo_url} className="size-9" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[13px] font-medium text-foreground group-hover:underline">{r.name}</span>
                <span className="fin-num text-[13px] font-semibold text-foreground">{whole(r.total)}</span>
              </span>
              <span className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-muted">
                <span className="bg-chip-negative-dot" style={{ width: `${(r.overdue / max) * 100}%` }} />
                <span className="bg-chip-info-dot" style={{ width: `${((r.total - r.overdue) / max) * 100}%` }} />
              </span>
              <span className="mt-1 block text-[11px] text-muted-foreground">
                {r.overdue > 0 ? <><span className={cn('font-semibold', TONE_CLASSES.negative.fg)}>{whole(r.overdue)} late</span>, oldest {r.days_late} day{r.days_late === 1 ? '' : 's'}</> : 'Not due yet'}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const GROUPS: { key: ProfitGroup; label: string; icon: LucideIcon; to: (range: string) => string }[] = [
  { key: 'customers', label: 'Customers', icon: Building2, to: (r) => `/finance/trip-profitability?${r}&group=customer` },
  { key: 'trucks', label: 'Trucks', icon: Truck, to: () => '/vehicles/financials' },
  { key: 'routes', label: 'Routes', icon: Route, to: (r) => `/finance/trip-profitability?${r}&group=lane` },
  { key: 'drivers', label: 'Drivers', icon: UserRound, to: (r) => `/finance/trip-profitability?${r}` },
];

/** Who brings the money and who costs it: counts, the best and the worst. */
export function Earners({ d }: { d: ProfitOverview }) {
  const range = `preset=custom&from=${d.range.from}&to=${d.range.to}`;
  return (
    <div className="grid flex-1 gap-3 sm:grid-cols-2">
      {GROUPS.map(({ key, label, icon: Icon, to }) => {
        const g = d.groups[key];
        const n = g.earning + g.losing;
        return (
          <Link key={key} to={to(range)} className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 outline-none transition hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground"><Icon className="size-4 text-muted-foreground" />{label}</span>
            {n === 0 ? <span className="text-[11px] text-muted-foreground">Nothing in this period</span> : (
              <>
                <span className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted">
                  {g.earning > 0 && <span className="bg-chip-positive-dot" style={{ width: `${(g.earning / n) * 100}%` }} />}
                  {g.losing > 0 && <span className="bg-chip-negative-dot" style={{ width: `${(g.losing / n) * 100}%` }} />}
                </span>
                <span className="flex justify-between text-[11px]">
                  <span className={cn('font-medium', TONE_CLASSES.positive.fg)}>{g.earning} earning</span>
                  <span className={g.losing ? cn('font-medium', TONE_CLASSES.negative.fg) : 'text-muted-foreground'}>{g.losing} losing</span>
                </span>
                {g.best && <Line label="Earns most" name={g.best.name} value={g.best.profit} />}
                {g.worst && <Line label={g.worst.profit < 0 ? 'Loses most' : 'Earns least'} name={g.worst.name} value={g.worst.profit} />}
              </>
            )}
          </Link>
        );
      })}
    </div>
  );
}

function Line({ label, name, value }: { label: string; name: string; value: number }) {
  return (
    <span className="block text-xs">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <span className={cn('fin-num font-semibold', TONE_CLASSES[value < 0 ? 'negative' : 'positive'].fg)}>{whole(value)}</span>
      </span>
      <span className="block truncate text-foreground" title={name}>{name}</span>
    </span>
  );
}
