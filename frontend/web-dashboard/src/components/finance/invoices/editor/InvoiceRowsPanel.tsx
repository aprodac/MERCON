import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { formatMoney } from '@/lib/finance/format';
import type { DraftLine } from '@/lib/finance/invoiceDraft';
import type { InvoiceLayout, LayoutOptions } from '@/services/financeService';
import { cn } from '@/lib/utils';
import { lineFigures } from '@/lib/finance/invoiceDraft';

const th = 'border-b px-3 py-2 text-[11px] font-medium text-muted-foreground';
const td = 'border-b border-border/60 px-3 py-2 align-middle text-xs';
const input = 'fin-num ml-auto h-7 px-2 text-right text-xs';
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * The invoice as it will print: one row per quotation (or truck), in the quotation's words. With
 * the monthly price, the trucks and the price of each quotation can be changed here.
 */
export function InvoiceRowsPanel({ layout, loading, failed, onRetry, options, onOptions, others, defaultTaxRate }: {
  layout: InvoiceLayout | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  options: LayoutOptions;
  onOptions: (o: LayoutOptions) => void;
  /** Billed extra charges and typed charges: they print after the trips. */
  others: DraftLine[];
  defaultTaxRate: number;
}) {
  if (failed) {
    return (
      <div role="alert" className="m-4 flex items-center gap-2 text-xs">
        <AlertCircle className={cn('size-4', TONE_CLASSES.negative.fg)} /> The invoice rows could not be worked out.
        <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={onRetry}><RefreshCw className="size-3" /> Try again</Button>
      </div>
    );
  }
  if (!layout) return <p role="status" className="flex items-center gap-2 p-4 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Working out the rows…</p>;

  const set = (key: string, patch: { trucks?: number; price?: number }) => onOptions({ ...options, [key]: { ...options[key], ...patch } });
  const monthly = layout.style === 'MONTHLY' && layout.groups.length > 0;
  return (
    <div className={cn('table-container min-h-0 flex-1 overflow-auto transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      {monthly && (
        <table className="w-full border-separate border-spacing-0 bg-muted/20 text-left">
          <thead>
            <tr>
              <th className={th}>Monthly quotation</th>
              <th className={cn(th, 'w-20 text-right')}>Trips</th>
              <th className={cn(th, 'w-24 text-right')}>Trucks</th>
              <th className={cn(th, 'w-36 text-right')}>Price a truck</th>
            </tr>
          </thead>
          <tbody>
            {layout.groups.map((g) => (
              <tr key={g.key}>
                <td className={td}>
                  <p className="font-medium text-foreground">{g.label} <span className="font-normal text-muted-foreground">· {monthName(g.month)}</span></p>
                  {g.billed > 0 && (
                    <p className={cn('text-[11px]', TONE_CLASSES.warning.fg)}>{formatMoney(g.billed)} of this month is on another invoice, so this one bills the rest: {formatMoney(g.amount)}</p>
                  )}
                </td>
                <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{g.trips}</td>
                <td className={td}>
                  <Input type="number" min={1} max={200} step={1} className={cn(input, 'w-16')} aria-label={`Trucks for ${g.label}`} key={`t${g.trucks}`} defaultValue={g.trucks}
                    onBlur={(e) => { const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 200) { if (v !== g.trucks) set(g.key, { trucks: v }); } else e.target.value = String(g.trucks); }} />
                </td>
                <td className={td}>
                  <Input type="number" min={0} step="0.01" className={cn(input, 'w-28')} aria-label={`Monthly price a truck for ${g.label}`} key={`p${g.price}`} defaultValue={g.price}
                    onBlur={(e) => { const v = Math.round(Number(e.target.value) * 100) / 100; if (e.target.value !== '' && v >= 0) { if (v !== g.price) set(g.key, { price: v }); } else e.target.value = String(g.price); }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table className="w-full border-separate border-spacing-0 text-left">
        <thead className="sticky top-0 z-10 bg-background shadow-xs">
          <tr>
            <th className={cn(th, 'w-8 pl-4')}>#</th>
            <th className={th}>Description on the invoice</th>
            <th className={cn(th, 'w-16 text-right')}>Qty</th>
            <th className={cn(th, 'w-28 text-right')}>Rate</th>
            <th className={cn(th, 'w-32 text-right')}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {layout.rows.map((r, i) => (
            <tr key={i}>
              <td className={cn(td, 'pl-4 tabular-nums text-muted-foreground')}>{i + 1}</td>
              <td className={td}><span className="font-medium text-foreground">{r.description}</span></td>
              <td className={cn(td, 'text-right tabular-nums')}>{r.quantity}</td>
              <td className={cn(td, 'fin-num text-right')}>{formatMoney(r.rate)}</td>
              <td className={cn(td, 'fin-num text-right font-medium text-foreground')}>{formatMoney(r.amount)}</td>
            </tr>
          ))}
          {others.map((l, i) => {
            const f = lineFigures(l, defaultTaxRate);
            return (
              <tr key={l.key}>
                <td className={cn(td, 'pl-4 tabular-nums text-muted-foreground')}>{layout.rows.length + i + 1}</td>
                <td className={td}>{l.description}</td>
                <td className={cn(td, 'text-right tabular-nums')}>{l.quantity}</td>
                <td className={cn(td, 'fin-num text-right')}>{formatMoney(l.rate)}</td>
                <td className={cn(td, 'fin-num text-right font-medium text-foreground')}>{formatMoney(f.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
