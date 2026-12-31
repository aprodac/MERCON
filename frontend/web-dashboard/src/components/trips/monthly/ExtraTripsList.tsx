import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { boardCrew, fmtClock, setStatusChip } from '@mercon/shared-types';

import { CHIP, Face, Logo, niceName } from '@/components/dashboard/MonthlyExtraCard';
import { cn } from '@/lib/utils';
import type { MonthlyBoardTrip } from '@/services/tripService';
import { formatDayHeading, formatLocationClean, formatMoney } from './monthlyBoardUtils';
import { isDoubleBooked, isOverdue, type BookingIndex, type ExtraDay, type ExtraTrip } from './monthlyGrid';

/** One line per trip from 1280px; below that a small card, so names and routes keep their room. */
const COLUMNS = 'xl:grid-cols-[56px_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.3fr)_150px_92px_16px]';

function chipOf(trip: MonthlyBoardTrip, today: string, tz: string) {
  if (trip.status === 'Cancelled') return { label: 'Cancelled', tone: 'neutral' as const };
  if (isOverdue(trip, today)) return { label: 'Past, not closed', tone: 'red' as const };
  return setStatusChip(trip, tz);
}

/**
 * The month's extra trips, day by day: today and what is coming first, then the days gone,
 * newest first. A list and not the route grid: an extra trip runs once, so its row there
 * was one coloured day and thirty empty ones (photo 22 Dec, Horizon Informatics).
 */
export default function ExtraTripsList({ upcoming, earlier, today, tz, bookings }: {
  upcoming: ExtraDay[];
  earlier: ExtraDay[];
  today: string;
  tz: string;
  bookings: BookingIndex;
}) {
  const block = (days: ExtraDay[]) => days.map((d) => (
    <section key={d.day} aria-label={formatDayHeading(d.day)} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <h3 className="flex items-baseline gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-100">
        {formatDayHeading(d.day)}
        {d.day === today && <span className="font-semibold text-brand">Today</span>}
        <span className="font-medium text-slate-500">{d.trips.length} {d.trips.length === 1 ? 'trip' : 'trips'}</span>
      </h3>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {d.trips.map((x) => <Row key={x.trip.id} {...x} today={today} tz={tz} clash={isDoubleBooked(bookings, x.customer.id, x.trip)} />)}
      </div>
    </section>
  ));

  return (
    <div className="flex flex-col gap-3">
      {block(upcoming)}
      {upcoming.length > 0 && earlier.length > 0 && <p className="pt-2 text-xs font-semibold text-slate-500">Earlier this month</p>}
      {block(earlier)}
    </div>
  );
}

function Row({ trip, customer, today, tz, clash }: ExtraTrip & { today: string; tz: string; clash: boolean }) {
  const navigate = useNavigate();
  const chip = chipOf(trip, today, tz);
  const off = trip.status === 'Cancelled';
  const need = !off && !['Completed', 'Invoiced'].includes(trip.status);
  const missing = (text: string) => <span className={need ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-400'}>{text}</span>;
  return (
    <button
      type="button"
      onClick={() => navigate(`/trips/${trip.id}`)}
      className={cn('group grid w-full grid-cols-2 items-center gap-x-4 gap-y-2.5 px-4 py-3 xl:py-2.5 text-left text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50', COLUMNS, off && 'opacity-60')}
    >
      <span className="order-1 text-sm font-bold tabular-nums text-slate-900 xl:order-none dark:text-slate-100">
        {trip.planned_start ? fmtClock(trip.planned_start, tz) : '—'}
      </span>
      <span className="order-4 col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1 xl:order-none">
        <Logo name={customer.name} src={customer.logo_url} size="size-7" />
        <span className="min-w-0">
          <span className="block font-semibold break-words text-slate-900 dark:text-slate-100">{niceName(customer.name)}</span>
          <span className="block text-[11px] break-words text-slate-500">{trip.ref_id}</span>
        </span>
      </span>
      <span className="order-3 col-span-2 min-w-0 xl:order-none xl:col-span-1">
        <span className="block font-semibold break-words text-slate-900 dark:text-slate-100">
          {formatLocationClean(trip.origin)} → {formatLocationClean(trip.destination)}
        </span>
        <span className="block text-[11px] break-words text-slate-500">{[trip.vehicle_type, trip.rate_category].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="order-5 col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1 xl:order-none">
        <Face name={boardCrew(trip).driverName ?? '?'} src={trip.driver?.avatar_url} className="size-7 shrink-0" />
        <span className="min-w-0">
          <span className="block break-words">{boardCrew(trip).driverName ?? missing('No driver')}</span>
          <span className="block text-[11px] break-words text-slate-500">{boardCrew(trip).plate ?? missing('No truck')}</span>
          {boardCrew(trip).partner && <span className="block text-[11px] font-semibold break-words text-violet-700 dark:text-violet-300">{boardCrew(trip).partner}</span>}
        </span>
      </span>
      <span className="order-6 col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 xl:order-none xl:col-span-1 xl:flex-col xl:items-start">
        <span className={cn('max-w-full rounded-md px-2 py-0.5 text-[11px] font-bold', CHIP[chip.tone])}>{chip.label}</span>
        {clash && <span className="flex items-center gap-1 text-[11px] font-semibold text-rose-600"><span className="size-1.5 rounded-full bg-rose-600" />Double-booked</span>}
      </span>
      <span className="order-2 text-right font-semibold xl:order-none tabular-nums text-slate-900 dark:text-slate-100">
        {trip.billing_amount != null ? formatMoney(trip.billing_amount, trip.currency) : '—'}
      </span>
      <ChevronRight className="hidden size-4 text-slate-300 group-hover:text-slate-500 xl:block" />
    </button>
  );
}
