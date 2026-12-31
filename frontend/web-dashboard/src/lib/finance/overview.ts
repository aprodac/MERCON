import type { FinanceTodo, ProfitAction } from '@mercon/shared-types';

/** Whole riyals: an owner reads 43,110, not 43,110.00. */
export const whole = (n: number) => `${Math.round(n) < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
/** 43,110 → "43.1k", for chart axes. */
export const compact = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1_000_000) return `${s}${(a / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  return a >= 1000 ? `${s}${(a / 1000).toFixed(a >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k` : `${s}${Math.round(a)}`;
};
export const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const dayMonth = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const rangeText = ({ from, to }: { from: string; to: string }) =>
  from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${dayMonth(to)}` : `${dayMonth(from)} – ${dayMonth(to)}`;

/** Up or down on the period before: a % between two profits, riyals when either side is a loss. */
export function change(now: number, before: number | null): { up: boolean; flat: boolean; text: string } | null {
  if (before === null) return null;
  const diff = now - before;
  const pct = before > 0 && now >= 0 ? Math.round((diff / before) * 100) : null;
  const flat = pct !== null ? pct === 0 : Math.abs(diff) < 1;
  return { up: diff > 0, flat, text: flat ? 'Same' : pct !== null && Math.abs(pct) <= 300 ? `${Math.abs(pct)}%` : compact(Math.abs(diff)) };
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What a thing to do says, and the page that fixes it. */
export function todoText(t: FinanceTodo | ProfitAction, period: { from: string; to: string }): { title: string; sub: string; to: string; amount?: number } {
  const c = t.count ?? 0;
  const range = `preset=custom&from=${period.from}&to=${period.to}`;
  switch (t.kind) {
    case 'cash_short': return { title: 'Cash may run out in 30 days', sub: 'You owe more than you have and expect', to: '/finance/ap-ageing', amount: t.amount };
    case 'collect': return { title: `Collect ${n(c, 'late invoice')}`, sub: 'Customers are past their due date', to: '/finance/ar-ageing', amount: t.amount };
    case 'pay_bills': return { title: `Pay ${n(c, 'late bill')}`, sub: 'Suppliers are waiting', to: '/finance/ap-ageing', amount: t.amount };
    case 'bills_soon': return { title: `${n(c, 'bill')} due this week`, sub: 'Keep the money ready', to: '/finance/ap-ageing', amount: t.amount };
    case 'to_bill': return { title: `Bill ${n(c, 'finished trip')}`, sub: 'Work done, no invoice yet', to: '/finance/invoices?bill=1', amount: t.amount };
    case 'missing_price': return { title: `${n(c, 'finished trip')} without a price`, sub: 'Cannot be billed until priced', to: `/finance/trip-profitability?${range}&only=unpriced` };
    case 'unpriced': return { title: `${n(c, 'trip')} without a price`, sub: 'Counted as zero billed', to: `/finance/trip-profitability?${range}&only=unpriced` };
    case 'approve_invoices': return { title: `Approve ${n(c, 'draft invoice')}`, sub: 'Not sent to the customer yet', to: '/finance/invoices?tab=Draft', amount: t.amount };
    case 'approve_bills': return { title: `Approve ${n(c, 'draft bill')}`, sub: 'Not in the books yet', to: '/finance/bills', amount: t.amount };
    case 'pay_drivers': return { title: `Pay ${n(c, 'driver')}`, sub: 'Trip pay not settled yet', to: '/finance/driver-pay', amount: t.amount };
    case 'reconcile': return { title: `Check ${n(c, 'bank account')}`, sub: 'Not matched to the last statement', to: '/finance/reconciliation' };
    case 'loss_trips': return { title: `${n(c, 'trip')} lost money`, sub: 'They cost more than you billed', to: `/finance/trip-profitability?${range}&only=loss`, amount: t.amount };
    case 'truck_losing': return { title: `${t.name} lost money`, sub: `${c} months in a row`, to: `/vehicles/financials?q=${encodeURIComponent(t.name ?? '')}`, amount: t.amount };
    case 'route_price': return { title: `Low price: ${t.name}`, sub: `About ${whole(t.amount ?? 0)} more a trip would match your other trips`, to: `/finance/trip-profitability?${range}&group=lane` };
    case 'customer_drop': return { title: `${t.name} brings ${t.pct}% less`, sub: 'Less profit than the period before', to: `/finance/trip-profitability?${range}&group=customer`, amount: t.amount };
  }
}
