import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatQuotationRef } from '@mercon/shared-types';
import { ArrowRight, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Quotation } from '@/services/quotationService';
import { buildPriceRows, payOf, quotationOffLabel, rateOf, type QuotationSort } from './priceTable';

export { quotationRouteKey, quotationStopNames, quotationReturnNames, quotationOffLabel, isMonthlyQuotation, type QuotationSort } from './priceTable';

const PAGE = 25;

const money = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });

export const quotationRef = (q: Quotation) => {
  const no = (q as any).quotation_number;
  return formatQuotationRef(no) ?? ((q as any).agreement_ref || `QT-${q.id.substring(0, 8).toUpperCase()}`);
};

/**
 * A customer's quotations as one row per route (+ line type, per trip / monthly)
 * and one price column per truck class — AKS's 36 quotations fit in 12 rows and
 * the prices for each truck sit side by side. Each price opens its quotation.
 */
export function QuotationRouteMatrix({ quotations, onOpen, onDelete, onFill, renderTT, sort = 'route' }: {
  quotations: Quotation[];
  onOpen: (q: Quotation) => void;
  /** Shown when one truck class on a route has more than one rate, to remove the extra one. */
  onDelete?: (q: Quotation) => void;
  /** An empty box was clicked: start typing a price for that truck on that route. */
  onFill?: (rowKey: string, vehicleClass: string) => void;
  /** The route's transit time, under its name. */
  renderTT?: (quotations: Quotation[]) => ReactNode;
  sort?: QuotationSort;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [quotations]);

  const { rows, classes } = useMemo(() => buildPriceRows(quotations, sort), [quotations, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/50 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/20">
              <th className="px-4 py-2.5">Route</th>
              {classes.map((c) => (
                <th key={c} className="whitespace-nowrap px-3 py-2.5 text-right">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {shown.map((r) => (
              <tr key={r.key} className="align-top hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1 font-semibold text-[#3E3C3D] dark:text-slate-100">
                    {r.names.map((n, i) => (
                      <span key={i} className="inline-flex items-center gap-1">
                        {i > 0 && <ArrowRight className="h-3 w-3 text-slate-400" />}
                        {n}
                      </span>
                    ))}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    {r.monthly && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />}
                    <span>{r.monthly ? 'Monthly' : 'Per trip'} · {r.lineType}{r.names.length > 2 ? ` · ${r.names.length} stops` : ''}</span>
                  </div>
                  {renderTT?.([...r.cells.values()].flat())}
                </td>
                {classes.map((c) => {
                  const list = r.cells.get(c) || [];
                  return (
                    <td key={c} className="px-3 py-2 text-right">
                      {list.length === 0 ? (
                        onFill ? (
                          <button type="button" onClick={() => onFill(r.key, c)} aria-label={`Add a ${c} price for ${r.names.join(' to ')}`}
                            className="rounded-md border border-dashed border-transparent px-2 py-1 text-slate-300 transition-colors hover:border-[#FA634E]/50 hover:text-[#C43D29] dark:text-slate-600">
                            <span aria-hidden>+ price</span>
                          </button>
                        ) : <span className="text-slate-300 dark:text-slate-600">—</span>
                      ) : (
                        <div className="flex flex-col items-end gap-1">
                          {list.length > 1 && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" title="This truck has more than one rate on this route — delete the one that's wrong">
                              {list.length} rates
                            </span>
                          )}
                          {list.map((q) => {
                            const off = quotationOffLabel(q);
                            const pay = payOf(q);
                            return (
                              <div key={q.id} className="group/rate flex items-center justify-end gap-1">
                              {list.length > 1 && onDelete && (
                                <button
                                  type="button"
                                  onClick={() => onDelete(q)}
                                  title={`Delete ${quotationRef(q)} (${money(rateOf(q))})`}
                                  aria-label={`Delete rate ${money(rateOf(q))}`}
                                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpen(q)}
                                title={`${quotationRef(q)} · open`}
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 text-right transition-colors hover:bg-[#FA634E]/10',
                                  off && 'opacity-50'
                                )}
                              >
                                <div className="whitespace-nowrap font-mono font-bold text-[#3E3C3D] dark:text-slate-100">
                                  {money(rateOf(q))}
                                  {r.monthly && <span className="ml-0.5 text-[10px] font-medium text-slate-500">/mo</span>}
                                </div>
                                <div className={cn('whitespace-nowrap text-[11px]', pay != null ? 'font-semibold text-slate-700 dark:text-slate-300' : 'text-slate-500')}>
                                  {off ? `${off} · ` : ''}{pay != null ? `Driver pay ${money(pay)}` : 'Driver pay —'}
                                </div>
                              </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 p-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/20">
        <span>
          {quotations.length} quotation{quotations.length === 1 ? '' : 's'} on {rows.length} route{rows.length === 1 ? '' : 's'} · Driver pay "—" means it's asked when the trip is booked{renderTT && ' · "TT" is the transit time, for every truck size'}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="px-1.5 tabular-nums">{page} / {pages}</span>
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
