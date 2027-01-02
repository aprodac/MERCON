import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { monthLabel, plural } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { financeService } from '@/services/financeService';
import type { PayrollItem, PayrollRunDetail } from '@/services/payrollService';
import { Person } from './kit';

const TH = 'whitespace-nowrap px-3 py-2 font-medium';

/** One driver's trips that month, opened from their trip pay. */
function Trips({ month, i }: { month: string; i: PayrollItem }) {
  const q = useQuery({ queryKey: ['driver-pay', 'monthly-trips', month, i.driver_id], queryFn: () => financeService.getMonthlyPayoutTrips(month, i.driver_id!) });
  if (!q.data) return <p className="text-muted-foreground">{q.isError ? 'The trips could not be loaded.' : 'Loading…'}</p>;
  return (
    <ul className="max-h-64 space-y-1 overflow-y-auto">
      {q.data.map((t) => (
        <li key={`${t.tripId}:${t.role}`} className="flex items-center gap-2">
          <span className="w-20 shrink-0 whitespace-nowrap text-muted-foreground">{formatDate(t.day)}</span>
          <Link to={`/trips/${t.tripId}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{t.tripRef ?? 'Trip'}</Link>
          <span className={cn('text-[11px]', t.settlement ? TONE_CLASSES.positive.fg : TONE_CLASSES.warning.fg)}>{t.settlement ? 'Paid' : 'Not yet'}</span>
          <span className="fin-num w-16 shrink-0 text-right">{formatMoney(t.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Each driver's salary and trip pay for the month, added up. Each is still paid in its own place. */
export function TripPayTable({ run, onPay }: { run: PayrollRunDetail; onPay: (driver: { id: string; name: string }) => void }) {
  const draft = run.status === 'Draft';
  const rows = run.items.filter((i) => i.is_driver && (i.included || i.trip_pay)).map((i) => {
    const salary = i.included ? i.net : 0;
    const trip = i.trip_pay?.earned ?? 0;
    const paid = (i.included && i.payment_id ? i.net : 0) + (i.trip_pay?.paid ?? 0);
    return { i, salary, trip, total: salary + trip, paid, left: salary + trip - paid };
  });
  const sum = (k: 'salary' | 'trip' | 'total' | 'paid' | 'left') => formatMoney(rows.reduce((t, r) => t + r[k], 0));
  const other = run.other_trip_pay;
  return (
    <table className="w-full min-w-[820px] text-xs">
      <thead className="sticky top-0 z-20 bg-card text-[11px] text-muted-foreground">
        <tr className="border-b text-left">
          <th className={cn(TH, 'sticky left-0 z-10 bg-card')}>Driver</th>
          <th className={cn(TH, 'text-right')} title="Net pay: after days absent, fines, advances and GOSI">Salary{draft && ', draft'}</th>
          <th className={cn(TH, 'text-right')}>Trip pay</th>
          <th className={cn(TH, 'text-right')}>Total</th>
          <th className={cn(TH, 'text-right')}>Paid</th>
          <th className={cn(TH, 'text-right')}>Still to pay</th>
          <th className={TH} />
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-12 text-center text-sm text-muted-foreground">No drivers in this payroll.</td></tr>}
        {rows.map(({ i, salary, trip, total, paid, left }) => (
          <tr key={i.id} className="border-b border-border/60 hover:bg-muted/40">
            <td className="sticky left-0 bg-card px-3 py-1.5"><Person name={i.name} photo={i.photo} sub={i.job_title || i.ref_id || ''} /></td>
            <td className="px-3 py-1.5 text-right"><span className="fin-num">{i.included ? formatMoney(salary) : '—'}</span>{i.included && i.payment_id && <span className={cn('block text-[11px]', TONE_CLASSES.positive.fg)}>Paid</span>}</td>
            <td className="px-3 py-1.5 text-right">
              {i.trip_pay ? (
                <Popover>
                  <PopoverTrigger className="fin-num underline decoration-dotted underline-offset-2 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring">{formatMoney(trip)}</PopoverTrigger>
                  <PopoverContent align="end" className="w-80 space-y-2 p-3 text-xs"><p className="font-semibold">{i.name}, {monthLabel(run.month)}</p><Trips month={run.month} i={i} /></PopoverContent>
                </Popover>
              ) : <span className="text-muted-foreground">—</span>}
              {i.trip_pay && <span className="block text-[11px] text-muted-foreground">{plural(i.trip_pay.trips, 'trip')}</span>}
            </td>
            <td className="fin-num px-3 py-1.5 text-right text-sm font-semibold">{formatMoney(total)}</td>
            <td className={cn('fin-num px-3 py-1.5 text-right', paid > 0 ? TONE_CLASSES.positive.fg : 'text-muted-foreground')}>{paid > 0 ? formatMoney(paid) : '—'}</td>
            <td className={cn('fin-num px-3 py-1.5 text-right', left > 0.005 ? TONE_CLASSES.warning.fg : 'text-muted-foreground')}>{left > 0.005 ? formatMoney(left) : '—'}</td>
            <td className="px-3 py-1.5 text-right">{(i.trip_pay?.owed ?? 0) > 0.005 ? <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onPay({ id: i.driver_id!, name: i.name })}>Pay trips</Button> : left <= 0.005 && total > 0 && <Chip tone="positive" size="sm">All paid</Chip>}</td>
          </tr>
        ))}
      </tbody>
      {rows.length > 0 && (
        <tfoot className="sticky bottom-0 bg-card">
          <tr className="border-t font-semibold">
            <td className="sticky left-0 bg-card px-3 py-2">{plural(rows.length, 'driver')}</td>
            {(['salary', 'trip', 'total', 'paid', 'left'] as const).map((k) => <td key={k} className="fin-num px-3 py-2 text-right">{sum(k)}</td>)}
            <td />
          </tr>
          {other.drivers > 0 && <tr><td colSpan={7} className="px-3 pb-2 text-[11px] text-muted-foreground">{plural(other.drivers, 'more driver')} earned {formatMoney(other.earned)} on trips but {other.drivers === 1 ? 'is' : 'are'} not in this payroll. See <Link className="underline underline-offset-2" to="/finance/driver-pay?tab=monthly">Driver pay</Link>.</td></tr>}
        </tfoot>
      )}
    </table>
  );
}
