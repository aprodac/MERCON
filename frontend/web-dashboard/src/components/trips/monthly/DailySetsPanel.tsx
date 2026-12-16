import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react';
import { mergeMonthlyBoards, monthlySetDay, shiftDay, statusHeadline } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useDeploymentTimezone } from '@/lib/datetime';
import { tripService, type MonthlyBoardCompany } from '@/services/tripService';
import { formatLocationClean } from './monthlyBoardUtils';
import {
  busiestMonthlyCustomer, loadingSpan, loadingTime, previousSetBanner, setCounts, setStatusChip,
  setWhatsAppMessage, tripsInSet, type SetChipTone,
} from './monthlySets';

const TONE: Record<SetChipTone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  blue: 'bg-blue-100 text-blue-800',
  amber: 'bg-amber-100 text-amber-900',
  green: 'bg-emerald-100 text-emerald-800',
  red: 'bg-rose-100 text-rose-800',
};

const monthOf = (day: string) => day.slice(0, 7);
const heading = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/**
 * "Daily sets" tab: one day's monthly roster for one customer, grouped by the
 * shared set-day rule (loads 00:00–05:59 belong to the previous day's set).
 * Reuses GET /trips/monthly; the neighbouring month is fetched when the set
 * (or the previous-set banner) reaches across a month boundary.
 */
export default function DailySetsPanel() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  // Home's Monthly & Extra card links here with ?customer=…&day=… (its set row).
  const [params] = useSearchParams();
  const [customerId, setCustomerId] = useState<string | null>(params.get('customer'));
  const [dayState, setDay] = useState<string | null>(/^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day') : null);
  const day = dayState ?? monthlySetDay(new Date(), tz);

  // Months holding the set, the previous set and the loads that spill past midnight.
  const months = useMemo(
    () => [...new Set([shiftDay(day, -1), day, shiftDay(day, 1)].map(monthOf))],
    [day],
  );
  const queries = useQueries({
    queries: months.map((month) => ({
      queryKey: ['trips', 'monthly-board', { month, billing_type: 'Monthly' }],
      queryFn: () => tripService.getMonthlyBoard({ month, billing_type: 'Monthly' }),
    })),
  });
  const loading = queries.some((q) => q.isLoading);
  const failed = queries.some((q) => q.isError);
  const companies = useMemo<MonthlyBoardCompany[]>(
    // One entry per customer across the months (shared-types mergeMonthlyBoards).
    () => mergeMonthlyBoards(queries.map((q) => q.data?.companies ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queries.map((q) => q.dataUpdatedAt).join(',')],
  );

  const customers = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) m.set(c.customer.id, c.customer.name);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [companies]);
  const chosen = customerId ?? busiestMonthlyCustomer(companies);
  const customerName = customers.find((c) => c.id === chosen)?.name ?? '';

  const trips = useMemo(() => (chosen ? tripsInSet(companies, chosen, day, tz) : []), [companies, chosen, day, tz]);
  const counts = setCounts(trips);
  const span = loadingSpan(trips, day, tz);
  const banner = chosen ? previousSetBanner(companies, chosen, day, tz) : null;
  const todaySet = monthlySetDay(new Date(), tz);

  const sendOnWhatsApp = () => {
    const text = setWhatsAppMessage(trips, customerName, tz);
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  const step = 'h-9 w-9 grid place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50';
  const pct = counts.total ? (counts.done / counts.total) * 100 : 0;

  return (
    <div className="flex flex-col gap-3" data-testid="daily-sets">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Customer"
          value={chosen ?? ''}
          onChange={(e) => setCustomerId(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium min-w-[14rem]"
        >
          {customers.length === 0 && <option value="">No monthly customers</option>}
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" aria-label="Previous day" className={step} onClick={() => setDay(shiftDay(day, -1))}><ChevronLeft className="h-4 w-4" /></button>
        <input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs" />
        <button type="button" aria-label="Next day" className={step} onClick={() => setDay(shiftDay(day, 1))}><ChevronRight className="h-4 w-4" /></button>
        {day !== todaySet && (
          <button type="button" className="h-9 px-2.5 text-[11px] font-medium text-slate-600 hover:text-slate-900" onClick={() => setDay(null)}>Today's set</button>
        )}
      </div>

      {banner && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center gap-2" data-testid="prev-set-banner">
          <span>
            {heading(banner.day)} set: {banner.counts.done} of {banner.counts.total} done · still running:{' '}
            {banner.unfinished.map((t) => t.vehicle?.plate_number ?? t.ref_id ?? 'trip').join(', ')}
          </span>
          <button type="button" className="font-semibold underline" onClick={() => setDay(banner.day)}>Open set</button>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : failed ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-6 py-10 text-center text-xs text-rose-700">Failed to load trips.</div>
      ) : !chosen || trips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-xs text-slate-500">
          No monthly trips in the {heading(day)} set{customerName ? ` for ${customerName}` : ''}.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
            <div>
              <div className="text-sm font-semibold text-slate-900">{heading(day)} · Set of {counts.total}</div>
              {span && (
                <div className="text-[11px] text-slate-500">
                  Loading {span.first.time} → {span.last.time}{span.last.nextDay ? ' (+1 day)' : ''}
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 flex-1 min-w-[14rem] max-w-md">
              <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
              <div className="text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                {counts.done} done · {counts.running} running · {counts.scheduled} scheduled
              </div>
            </div>
            <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold" onClick={sendOnWhatsApp}>
              <MessageCircle className="h-3.5 w-3.5" /> Send set on WhatsApp
            </Button>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] text-slate-500">
                <th className="px-4 py-2 w-8">#</th><th className="py-2">Driver</th><th className="py-2">Truck</th>
                <th className="py-2">Ton</th><th className="py-2">Route</th><th className="py-2">Loading</th><th className="py-2 pr-4">Status</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t, i) => {
                const chip = setStatusChip(t, tz);
                const lt = loadingTime(t, day, tz);
                return (
                  <tr key={t.id} onClick={() => navigate(`/trips/${t.id}`)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                    <td className="px-4 py-2.5 tabular-nums text-slate-400">{i + 1}</td>
                    <td className="py-2.5 font-medium text-slate-900">{t.driver?.name ?? <span className="text-amber-700">No driver</span>}</td>
                    <td className="py-2.5">{t.vehicle?.plate_number ?? <span className="text-amber-700">No truck</span>}</td>
                    <td className="py-2.5">{t.vehicle_type ?? '—'}</td>
                    <td className="py-2.5">{statusHeadline({
                      from: formatLocationClean(t.origin), to: formatLocationClean(t.destination),
                      vehicleClass: null, lineType: t.rate_category,
                    })}</td>
                    <td className="py-2.5 tabular-nums">
                      {lt ? lt.time : '—'}
                      {lt?.nextDay && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] text-slate-600">+1 day</span>}
                    </td>
                    <td className="py-2.5 pr-4"><span className={`rounded-full px-2 py-0.5 font-semibold ${TONE[chip.tone]}`}>{chip.label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
