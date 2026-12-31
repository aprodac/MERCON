/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { ALL_MONTHS, tripKind, tripMonth, type BillKind } from '@/lib/finance/billPeriod';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { tripAmount, tripBillable, tripDestination, tripOrigin, tripRef } from '@/lib/finance/tripBilling';
import { cn } from '@/lib/utils';

const SEARCH_FROM = 9;
const startOf = (t: any): string | null => t.actual_start ?? t.planned_start ?? null;

/** One customer's trips under its row in "Bill a month": untick the ones to leave off the draft. */
export function ReadyToBillTrips({
  trips,
  isError,
  onRetry,
  tripIds,
  month,
  kind,
  ticked,
  onTick,
}: {
  /** The customer's unbilled trips; undefined while loading. */
  trips: any[] | undefined;
  isError: boolean;
  onRetry: () => void;
  /** The trips that can be billed for the chosen month and kind. */
  tripIds: string[];
  month: string;
  kind: BillKind;
  ticked: ReadonlySet<string>;
  onTick: (tripIds: string[], on: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const rows = useMemo(() => {
    const ids = new Set(tripIds);
    const time = (t: any) => new Date(startOf(t) ?? 0).getTime();
    return (trips ?? [])
      .filter((t) => ids.has(t.id) || (tripAmount(t) <= 0 && (month === ALL_MONTHS || tripMonth(t) === month) && (kind === 'all' || tripKind(t) === kind)))
      .sort((a, b) => time(a) - time(b));
  }, [trips, tripIds, month, kind]);

  const words = search.trim().toLowerCase().split(/\s+/);
  const shown = rows.filter((t) => {
    const hay = `${tripRef(t)} ${tripOrigin(t)} ${tripDestination(t)} ${startOf(t) ? formatDate(startOf(t) as string) : ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  if (!trips) {
    return (
      <div className="space-y-2 border-t bg-muted/20 p-3">
        {isError ? (
          <p className="flex items-center justify-between text-xs text-muted-foreground">
            Could not load the trips. <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>Try again</Button>
          </p>
        ) : (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)
        )}
      </div>
    );
  }

  return (
    <div className="border-t bg-muted/20">
      {rows.length >= SEARCH_FROM && (
        <div className="px-3 pt-2">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Trip, route, date…" aria-label="Search trips" className="h-8 bg-background text-xs" />
        </div>
      )}
      <div className="max-h-80 overflow-y-auto py-1">
        {shown.length === 0 && <p className="p-4 text-center text-xs text-muted-foreground">No trip matches.</p>}
        {shown.map((t) => {
          const canBill = tripAmount(t) > 0;
          const start = startOf(t);
          const extra = tripBillable(t) - tripAmount(t);
          return (
            <label key={t.id} className={cn('flex items-center gap-3 py-1.5 pl-6 pr-4 text-xs', canBill ? 'cursor-pointer hover:bg-muted/50' : 'text-muted-foreground')}>
              <Checkbox checked={ticked.has(t.id) && canBill} disabled={!canBill} onCheckedChange={(v) => onTick([t.id], v === true)} aria-label={`Bill ${tripRef(t)}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  <span className="font-medium tabular-nums">{tripRef(t)}</span>
                  <span className="text-muted-foreground">{start ? ` · ${formatDate(start)}` : ''}{kind === 'all' ? ` · ${tripKind(t)}` : ''}</span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">{tripOrigin(t)} → {tripDestination(t)}</span>
              </span>
              {canBill ? (
                <span className="shrink-0 text-right">
                  <span className="fin-num block">{formatMoney(tripBillable(t))}</span>
                  {extra > 0 && <span className="block text-[11px] text-muted-foreground">incl. {formatMoney(extra)} charges</span>}
                </span>
              ) : (
                <Link to={`/trips/${t.id}`} className={cn('shrink-0 text-[11px] underline-offset-2 hover:underline', TONE_CLASSES.warning.fg)}>Set amount</Link>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
