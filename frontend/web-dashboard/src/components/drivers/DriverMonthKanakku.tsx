/**
 * A driver's month on their profile: every trip that started in the month with its days, advance,
 * bata, other road costs and balance, plus the month's bata total (trip bata and bata put on the
 * driver outside trips). From GET /drivers/:id/kanakku?month=YYYY-MM.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDriverMonthKanakku } from '@/services/driverService';
import { kanakkuMoney } from '@/services/kanakkuService';
import { cn } from '@/lib/utils';
import { appCurrency } from '@/lib/currency';

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function DriverMonthKanakku({ driverId }: { driverId: string }) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const { data: k, isLoading } = useQuery({ queryKey: ['driver-kanakku', driverId, month], queryFn: () => getDriverMonthKanakku(driverId, month) });
  const m = (v: number) => kanakkuMoney(v, k?.currency ?? appCurrency());
  const balance = (b: number) => (b > 0.005 ? <span className="text-amber-700 dark:text-amber-400">Collect {m(b)}</span> : b < -0.005 ? <span className="text-rose-600">Pay {m(-b)}</span> : <span className="text-emerald-700 dark:text-emerald-400">Settled</span>);

  return (
    <div className="rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-4 py-3 dark:border-white/10">
        <div className="flex items-center gap-2">
          <Wallet className="size-4 text-violet-600" />
          <h3 className="text-sm font-semibold">Bata &amp; kanakku</h3>
          {k?.driver.bata_per_day != null && <span className="text-xs text-muted-foreground">· {m(k.driver.bata_per_day)} per day</span>}
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" className="size-7" aria-label="Previous month" onClick={() => setMonth((x) => shiftMonth(x, -1))}><ChevronLeft className="size-4" /></Button>
          <span className="min-w-28 text-center text-xs font-medium">{monthLabel(month)}</span>
          <Button size="icon" variant="ghost" className="size-7" aria-label="Next month" onClick={() => setMonth((x) => shiftMonth(x, 1))}><ChevronRight className="size-4" /></Button>
        </div>
      </div>
      {isLoading || !k ? (
        <div className="h-24 animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-px bg-black/[0.04] sm:grid-cols-5 dark:bg-white/5">
            {[
              ['Trips', `${k.totals.trips} · ${k.totals.days} days`],
              ['Bata', m(k.totals.bata)],
              ['Advance given', m(k.totals.advance_given)],
              ['Other road costs', m(k.totals.other_spend)],
            ].map(([label, value]) => (
              <div key={label} className="bg-white px-4 py-2.5 dark:bg-slate-900">
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
                <div className="text-sm font-semibold tabular-nums">{value}</div>
              </div>
            ))}
            <div className="bg-white px-4 py-2.5 dark:bg-slate-900">
              <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Balance</div>
              <div className="text-sm font-semibold tabular-nums">{balance(k.totals.balance)}</div>
            </div>
          </div>
          {k.rows.length === 0 ? (
            <p className="px-4 py-3 text-xs text-muted-foreground">No trips this month.</p>
          ) : (
            <div className="overflow-x-auto px-4 py-2">
              <table className="w-full text-xs">
                <thead className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium">Trip</th>
                    <th className="py-1.5 pr-2 font-medium">Start</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Days</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Advance</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Bata</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Other costs</th>
                    <th className="py-1.5 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {k.rows.map((r) => (
                    <tr key={r.trip_id} className="border-t border-black/[0.04] dark:border-white/5">
                      <td className="py-1.5 pr-2"><Link to={`/trips/${r.trip_id}`} className="font-medium hover:underline">{r.ref_id ?? 'Trip'}</Link></td>
                      <td className="py-1.5 pr-2 text-muted-foreground">{r.start ? new Date(r.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—'}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{r.days}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m(r.advance_given)}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m(r.bata)}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m(r.other_spend)}</td>
                      <td className={cn('py-1.5 text-right font-medium tabular-nums')}>{balance(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {k.totals.bata_off_trip > 0 && <p className="pt-2 text-[11px] text-muted-foreground">Includes {m(k.totals.bata_off_trip)} bata recorded on the driver outside trips.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
