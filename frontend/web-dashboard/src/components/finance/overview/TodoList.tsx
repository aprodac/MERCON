import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CheckCircle2, ChevronRight, FileClock, FilePenLine, HandCoins, ReceiptText, Route, Scale, Siren, Tag, TrendingDown, Truck, UserMinus, type LucideIcon } from 'lucide-react';
import { financeTodo, type FinanceDashboard, type FinanceTodo, type ProfitAction, type ProfitOverview } from '@mercon/shared-types';

import type { ChipTone } from '@/components/ui/chip';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { todoText, whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';

const LOOK: Record<FinanceTodo['kind'] | ProfitAction['kind'], [LucideIcon, ChipTone]> = {
  cash_short: [Siren, 'negative'], collect: [HandCoins, 'negative'], pay_bills: [ReceiptText, 'negative'], loss_trips: [TrendingDown, 'negative'], truck_losing: [Truck, 'negative'],
  to_bill: [FilePenLine, 'brand'], bills_soon: [FileClock, 'warning'], missing_price: [Tag, 'warning'], unpriced: [Tag, 'warning'], pay_drivers: [Banknote, 'warning'],
  approve_invoices: [FilePenLine, 'violet'], approve_bills: [ReceiptText, 'violet'], customer_drop: [UserMinus, 'warning'], route_price: [Route, 'info'], reconcile: [Scale, 'info'],
};
const SHOWN = 8;

/** Everything about money that waits for somebody, the most pressing first; each opens the page that settles it. */
export function TodoList({ today, profit }: { today: FinanceDashboard; profit: ProfitOverview | undefined }) {
  const [all, setAll] = useState(false);
  const list = financeTodo(today.todo, profit?.actions ?? []);
  const period = profit?.range ?? { from: today.today, to: today.today };
  if (!list.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
        <CheckCircle2 className={cn('size-8', TONE_CLASSES.positive.fg)} />
        <p className="text-sm font-semibold text-foreground">Nothing is waiting</p>
        <p className="text-xs text-muted-foreground">No late money, no unbilled trips, no losses.</p>
      </div>
    );
  }
  return (
    <>
      <ul className="-mx-2 divide-y divide-border/60">
        {(all ? list : list.slice(0, SHOWN)).map((t) => {
          const [Icon, tone] = LOOK[t.kind];
          const text = todoText(t, period);
          const c = TONE_CLASSES[tone];
          return (
            <li key={`${t.kind}${'id' in t ? t.id : ''}`}>
              <Link to={text.to} className="group flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg border', c.bg, c.fg, c.border)}><Icon className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground">{text.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{text.sub}</span>
                </span>
                {text.amount ? <span className={cn('fin-num shrink-0 text-[13px] font-semibold', tone === 'negative' ? c.fg : 'text-foreground')}>{whole(text.amount)}</span> : null}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
      {list.length > SHOWN && (
        <button type="button" onClick={() => setAll((x) => !x)} className="mt-1 self-start rounded px-0 py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {all ? 'Show less' : `Show ${list.length - SHOWN} more`}
        </button>
      )}
    </>
  );
}
