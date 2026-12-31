import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, YAxis } from 'recharts';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, HandCoins, Landmark, ReceiptText, Truck, Wallet, type LucideIcon } from 'lucide-react';
import type { AgeBuckets, FinanceDashboard } from '@mercon/shared-types';

import type { ChipTone } from '@/components/ui/chip';
import { ChartContainer } from '@/components/ui/chart';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { whole } from '@/lib/finance/overview';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

const AGE_NAMES = ['Not due yet', '1–30 days late', '31–60 days late', '61–90 days late', 'Over 90 days late'];
const AGE_FILL = ['bg-chip-info-dot', 'bg-chip-warning-dot', 'bg-chip-orange-dot', 'bg-chip-negative-dot', 'bg-chip-negative-fg'];

/** Unpaid money by lateness, one bar. */
export function AgeBar({ buckets, className }: { buckets: AgeBuckets; className?: string }) {
  const total = buckets.reduce((a, b) => a + b, 0);
  return (
    <span className={cn('flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted', className)}>
      {total > 0 && buckets.map((v, i) => v > 0 && <span key={i} className={AGE_FILL[i]} style={{ width: `${(v / total) * 100}%` }} title={`${AGE_NAMES[i]}: ${cur()} ${whole(v)}`} />)}
    </span>
  );
}

function Tile({ icon: Icon, tone, label, value, bad, to, children, foot }: {
  icon: LucideIcon; tone: ChipTone; label: string; value: number | null; bad?: boolean; to: string; children?: ReactNode; foot: ReactNode;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <Link to={to} className="group flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3.5 shadow-xs outline-none transition hover:border-ring/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex items-center gap-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg border', t.bg, t.fg, t.border)}><Icon className="size-4" /></span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{label}</span>
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className={cn('truncate text-2xl font-semibold leading-8 tracking-tight', bad ? TONE_CLASSES.negative.fg : 'text-foreground')}>
        {value === null ? <span className="text-base text-muted-foreground">Not set up</span> : <><span className="mr-1 text-xs font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(value)}</span></>}
      </span>
      <span className="flex h-9 items-end">{children}</span>
      <span className="flex min-h-4 flex-wrap items-center gap-x-3 text-[11px] leading-4 text-muted-foreground">{foot}</span>
    </Link>
  );
}

const Late = ({ amount, none }: { amount: number; none: string }) =>
  amount > 0 ? <span className={cn('font-semibold', TONE_CLASSES.negative.fg)}>{whole(amount)} late</span> : <span className={cn('font-medium', TONE_CLASSES.positive.fg)}>{none}</span>;

/** Money today, in the four questions an owner asks first. */
export function MoneyTiles({ d }: { d: FinanceDashboard }) {
  const { cash, receivable, payable, to_bill } = d;
  const owe = payable.total + payable.driver_pay;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tile
        icon={Wallet} tone="teal" label="Cash and bank" value={cash.total} bad={(cash.total ?? 0) < 0} to="/finance/bank-accounts"
        foot={cash.total === null ? 'Add a bank or cash account' : (
          <>
            <span className={cn('inline-flex items-center gap-0.5 font-medium', TONE_CLASSES.positive.fg)}><ArrowDownLeft className="size-3" />{whole(cash.month_in)} in</span>
            <span className={cn('inline-flex items-center gap-0.5 font-medium', TONE_CLASSES.negative.fg)}><ArrowUpRight className="size-3" />{whole(cash.month_out)} out</span>
            <span>this month</span>
          </>
        )}
      >
        {cash.series.length > 1 && (
          <ChartContainer config={{ balance: { label: 'Cash', color: 'var(--chip-teal-dot)' } }} className="aspect-auto h-9 w-full" aria-label="Cash over the last three months">
            <AreaChart data={cash.series} margin={{ top: 2, bottom: 0, left: 0, right: 0 }}>
              <YAxis hide domain={[(min: number) => Math.min(0, min), 'dataMax']} />
              <Area dataKey="balance" type="monotone" stroke="var(--color-balance)" strokeWidth={2} fill="var(--color-balance)" fillOpacity={0.14} isAnimationActive={false} />
            </AreaChart>
          </ChartContainer>
        )}
      </Tile>
      <Tile
        icon={HandCoins} tone="info" label="Customers owe us" value={receivable.total} to="/finance/ar-ageing"
        foot={<><Late amount={receivable.overdue} none="Nothing late" /><span>{receivable.count} unpaid invoice{receivable.count === 1 ? '' : 's'}</span></>}
      >
        <AgeBar buckets={receivable.buckets} />
      </Tile>
      <Tile
        icon={ReceiptText} tone="orange" label="We owe" value={owe} to="/finance/ap-ageing"
        foot={<><Late amount={payable.overdue} none="Nothing late" /><span>Suppliers {whole(payable.total)}</span><span>Drivers {whole(payable.driver_pay)}</span></>}
      >
        <span className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
          {owe > 0 && [[payable.overdue, 'bg-chip-negative-dot', 'Late bills'], [payable.total - payable.overdue, 'bg-chip-orange-dot', 'Bills not due yet'], [payable.driver_pay, 'bg-chip-violet-dot', 'Driver pay']].map(([v, fill, name]) =>
            Number(v) > 0 && <span key={String(name)} className={String(fill)} style={{ width: `${(Number(v) / owe) * 100}%` }} title={`${name}: ${cur()} ${whole(Number(v))}`} />)}
        </span>
      </Tile>
      <Tile
        icon={Truck} tone="brand" label="Not billed yet" value={to_bill.amount} to="/finance/invoices?bill=1"
        foot={to_bill.trips ? <><span>{to_bill.trips} finished trip{to_bill.trips === 1 ? '' : 's'}</span><span>{to_bill.customers} customer{to_bill.customers === 1 ? '' : 's'}</span></> : 'Every finished trip is billed'}
      >
        {/* Unbilled work next to what is already invoiced and unpaid */}
        {to_bill.amount > 0 && (
          <span className="w-full text-[11px] text-muted-foreground">
            <span className="flex h-2 w-full overflow-hidden rounded-full bg-chip-info-bg"><span className="bg-chip-brand-dot" style={{ width: `${(to_bill.amount / (to_bill.amount + receivable.total)) * 100}%` }} /></span>
            <span className="mt-1 block truncate">{Math.round((to_bill.amount / (to_bill.amount + receivable.total)) * 100)}% of all money still to come in</span>
          </span>
        )}
      </Tile>
    </div>
  );
}

export function VatLine({ vat }: { vat: FinanceDashboard['vat'] }) {
  const pay = vat.net >= 0;
  return (
    <Link to="/finance/vat-return?preset=this_quarter" className="group flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2.5 text-xs outline-none transition hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
      <Landmark className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-foreground">{pay ? 'VAT to pay' : 'VAT to get back'}</span>
        <span className="block text-[11px] text-muted-foreground">This quarter so far, not in the figures above</span>
      </span>
      <span className="fin-num text-sm font-semibold text-foreground">{whole(Math.abs(vat.net))}</span>
      <ArrowRight className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
