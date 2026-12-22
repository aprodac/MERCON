import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface PriceClash {
  id: string;
  /** "Riyadh → Dammam · 5 TON" */
  label: string;
  oldRates: number[];
  newRate: number;
}

const money = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** "This truck already has a price on this route": replace it (usual) or keep both, per price. */
export function PriceClashDialog({ clashes, onBack, onSave }: {
  clashes: PriceClash[];
  onBack: () => void;
  /** The ids whose old price stays, with the new one added next to it. */
  onSave: (keepBoth: Set<string>) => void;
}) {
  const [keep, setKeep] = useState<Set<string>>(new Set());
  useEffect(() => setKeep(new Set()), [clashes]);
  const many = clashes.length > 1;

  return (
    <Dialog open={clashes.length > 0} onOpenChange={(open) => { if (!open) onBack(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-[#3E3C3D] dark:text-slate-100">
            {many ? `${clashes.length} prices are already there` : 'There is already a price'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            {many ? 'These trucks already have a price on the same route.' : 'This truck already has a price on the same route.'}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {clashes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3E3C3D] dark:text-slate-100">{c.label}</p>
                <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                  Now {c.oldRates.map(money).join(' and ')} · new <span className="font-bold text-[#3E3C3D] dark:text-slate-100">{money(c.newRate)}</span>
                </p>
                {c.oldRates.length > 1 && !keep.has(c.id) && (
                  <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">Replaces {money(c.oldRates[0])}, the latest one. Delete the other in the table if it's wrong.</p>
                )}
              </div>
              <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="group" aria-label={c.label}>
                {([[false, 'Replace old price'], [true, 'Keep both']] as const).map(([both, text]) => (
                  <button key={text} type="button" aria-pressed={keep.has(c.id) === both}
                    onClick={() => setKeep((p) => { const n = new Set(p); if (both) n.add(c.id); else n.delete(c.id); return n; })}
                    className={cn('h-7 rounded-md px-2.5 text-xs font-semibold', keep.has(c.id) === both ? 'bg-[#3E3C3D] text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
                    {text}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onBack}>Go back</Button>
          <Button size="sm" onClick={() => onSave(keep)} className="border-0 bg-[#FA634E] font-bold text-white hover:bg-[#DF4834]">Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
