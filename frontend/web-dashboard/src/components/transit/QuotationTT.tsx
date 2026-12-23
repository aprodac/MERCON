import { useState } from 'react';
import { Plus, Timer } from 'lucide-react';
import { overviewRoutes, type OverviewRoute } from '@mercon/shared-types';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { CustomerRouteTransits } from '@/services/transitService';
import SetTTForm from './SetTTForm';
import { differsBySize, ttText, wayBackOf } from './transitUi';

/** The Transit times routes these quotations come under, the way there first. Switched-off quotations have none. */
export function routesOfQuotations(data: CustomerRouteTransits[], all: OverviewRoute[], quotationIds: string[]): OverviewRoute[] {
  const ids = new Set(quotationIds);
  const mine = new Set(overviewRoutes(data.map((c) => ({ ...c, quotations: c.quotations.filter((q) => ids.has(q.quotationId)) }))).map((r) => r.uid));
  return all.filter((r) => mine.has(r.uid)).sort((a, b) => Number(a.leg === 'return') - Number(b.leg === 'return'));
}

/**
 * The TT of a quotation's route, set right on the Quotations page. One per direction, not per truck:
 * it is the same saved TT as on Transit times, which holds for every truck size.
 */
export function QuotationTT({ routes, all, onChange }: {
  routes: OverviewRoute[];
  all: OverviewRoute[];
  onChange: (routes: OverviewRoute[], minutes: number | null) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!routes.length) return null;
  // A click inside the popover reaches the table row through React's tree.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1" onClick={stop} onKeyDown={stop}>
      {routes.map((r) => {
        const back = wayBackOf(r, all);
        const name = r.leg === 'return' ? 'Back TT' : 'TT';
        return (
          <Popover key={r.uid} open={open === r.uid} onOpenChange={(o) => setOpen(o ? r.uid : null)}>
            <PopoverTrigger asChild>
              <button type="button"
                aria-label={r.saved ? `Change TT for ${r.from} to ${r.to}, now ${ttText(r.givenMin)}` : `Set TT for ${r.from} to ${r.to}`}
                title={r.saved && differsBySize(r) ? 'Differs by truck size' : 'Transit time, for every truck size'}
                className={cn('inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[11px] font-semibold tabular-nums transition-colors',
                  r.saved ? 'border-slate-200 text-slate-700 hover:border-[#FA634E] dark:border-slate-700 dark:text-slate-200'
                    : 'border-dashed border-slate-300 text-slate-500 hover:border-[#FA634E] hover:text-[#C43D29] dark:border-slate-600')}>
                {r.saved ? <Timer className="h-3 w-3 text-slate-400" /> : <Plus className="h-3 w-3" />}
                {r.saved ? `${name} ${ttText(r.givenMin)}` : name}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-4">
              <SetTTForm route={r} wayBack={back} hasNext={false}
                onSave={(min, o) => { setOpen(null); onChange(o.wayBack && back ? [r, back] : [r], min); }}
                onRemove={() => { setOpen(null); onChange([r], null); }} />
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}
