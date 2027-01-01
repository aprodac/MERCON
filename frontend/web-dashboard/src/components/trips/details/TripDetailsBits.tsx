import { TRANSIT_GRACE_MIN } from '@mercon/shared-types';
import { useState } from 'react';
import { AlarmClock, CalendarCheck, Check, CircleAlert, Coffee, FileText, ListOrdered, Phone, PlayCircle, Plus, Receipt, Route, Smartphone, Timer, Truck, UploadCloud, UserRound, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import DriverAvatar from '@/components/ui/DriverAvatar';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import type { DriverStatus } from '@/services/driverService';
import { resolveFileUrl } from '@/lib/documents';
import { formatDuration, formatKm, timeAgo } from '@/lib/fleetLive';
import type { LiveGpsFix, TripOverview } from '@/services/fleetLiveService';
import type { Trip } from '@/services/tripService';
import { stopTransitTiming } from './stopEvidence';
import { cur } from '@/lib/currency';

// The one grace for "late" everywhere (shared-types tripTransit).
const ON_TIME_GRACE_MIN = TRANSIT_GRACE_MIN;

// ── Planned: pre-trip checks ─────────────────────────────────────────────────

export function PreTripChecks({ checks, formatDate }: { checks: NonNullable<TripOverview['checks']>; formatDate: (iso: string) => string }) {
  const rows: { ok: boolean; text: string; detail?: string }[] = checks.third_party
    ? [{ ok: true, text: 'Third-party trip — their truck and driver' }]
    : [
        { ok: checks.driver_assigned, text: checks.driver_assigned ? 'Driver assigned' : 'No driver assigned' },
        { ok: checks.truck_assigned, text: checks.truck_assigned ? 'Truck assigned' : 'No truck assigned' },
      ];
  for (const e of checks.expiring) {
    rows.push({
      ok: false,
      text: `${e.entity === 'Truck' ? e.name : e.name}: ${e.label} ${e.expired ? 'has expired' : 'expires before the trip'}`,
      detail: formatDate(e.expiry_date),
    });
  }
  if (!checks.third_party && checks.expiring.length === 0 && (checks.driver_assigned || checks.truck_assigned)) {
    rows.push({ ok: true, text: 'Documents valid for the trip date' });
  }
  const problems = rows.filter((r) => !r.ok).length;
  return (
    <div className="border-b border-black/[0.06] px-4 py-3 dark:border-white/10">
      <p className={cn('mb-2 text-xs font-semibold', problems ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400')}>
        {problems ? `Before it starts · ${problems} to fix` : 'Ready to start'}
      </p>
      <ul className="space-y-1.5">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-2 text-xs">
            <span className={cn('mt-px flex size-4 shrink-0 items-center justify-center rounded-full', r.ok ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300')}>
              {r.ok ? <Check className="size-2.5" strokeWidth={3} /> : <X className="size-2.5" strokeWidth={3} />}
            </span>
            <span className="text-foreground">
              {r.text}
              {r.detail && <span className="text-muted-foreground"> · {r.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** This trip's truck is out with another driver: wrong truck on one of them, or not back yet. */
export function TruckElsewhere({ other, running }: { other: NonNullable<TripOverview['truck_elsewhere']>; running: boolean }) {
  const link = <Link to={`/trips/${other.trip_id}`} className="font-semibold underline">{other.ref_id ?? 'another trip'}</Link>;
  return (
    <Banner tone="danger">
      {running
        ? <><strong>{other.plate} is on two trips.</strong> It is also out on {link} with {other.driver}. Ask the drivers which truck they have, then press Change beside the truck on the wrong trip.</>
        : <><strong>{other.plate} is not back yet.</strong> It is still on {link} with {other.driver}. Check it will be here, or choose another truck.</>}
    </Banner>
  );
}

// ── Done: trip summary ───────────────────────────────────────────────────────

/** A small chequered finish flag — lucide has none. */
function FinishFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M5 21V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="6" y="3.5" width="14" height="10" rx="1" fill="#fff" stroke="currentColor" strokeWidth="1.2" />
      {[0, 1, 2, 3].map((c) =>
        [0, 1].map((r) => (
          <rect key={`${c}-${r}`} x={6 + c * 3.5} y={3.5 + r * 5 + ((c % 2) * 2.5)} width="3.5" height="2.5" fill="currentColor" />
        )),
      )}
    </svg>
  );
}

/** One coloured tile: icon in a tinted square, label, value. */
function SummaryTile({ icon, iconClass, tileClass, label, value, valueClass }: {
  icon: React.ReactNode; iconClass: string; tileClass: string; label: string; value: string; valueClass: string;
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5', tileClass)}>
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', iconClass)}>{icon}</span>
      <div className="min-w-0">
        <p className="truncate text-[11px] leading-tight text-muted-foreground">{label}</p>
        <p className={cn('truncate text-sm leading-tight font-semibold tabular-nums', valueClass)}>{value}</p>
      </div>
    </div>
  );
}

/**
 * How a finished trip went: a start → finish journey strip (time taken and
 * distance on the line between), then punctuality and invoice as coloured tiles.
 */
export function TripSummary({ trip, overview, formatDateTime }: { trip: Trip; overview: TripOverview | undefined; formatDateTime: (iso: string) => string }) {
  const stops = trip.stops ?? [];
  // Judged where there is a deadline (the loading, a leg's last stop); a stop in between is a pace only.
  const judged = stops.map((s) => stopTransitTiming(trip as any, s.id).late).filter((m): m is number => m != null);
  const onTime = judged.filter((m) => m <= ON_TIME_GRACE_MIN).length;
  const allOnTime = judged.length > 0 && onTime === judged.length;
  const start = trip.actual_start;
  const end = trip.actual_end;
  const durationSec = start && end ? (new Date(end).getTime() - new Date(start).getTime()) / 1000 : null;
  const inv = trip.invoices?.[0];
  const invoiced = !!inv || trip.status === 'Invoiced';

  return (
    <div className="space-y-2.5 border-b border-black/[0.06] p-3 dark:border-white/10">
      {/* Start ──── time · distance ──── finish */}
      <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
            <PlayCircle className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] leading-tight text-muted-foreground">Started</p>
            <p className="truncate text-[13px] leading-tight font-semibold text-foreground tabular-nums">{start ? formatDateTime(start) : '—'}</p>
          </div>
        </div>

        <div className="relative flex min-w-[90px] flex-1 items-center justify-center">
          <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-emerald-400 to-slate-400 dark:to-slate-500" />
          <span className="relative flex items-center gap-2 rounded-full border border-black/[0.06] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-foreground shadow-sm dark:border-white/10 dark:bg-slate-900">
            <span className="flex items-center gap-1 text-blue-700 dark:text-blue-300">
              <Timer className="size-3.5" />
              {durationSec && durationSec > 0 ? formatDuration(durationSec) : '—'}
            </span>
            <span className="flex items-center gap-1 text-violet-700 dark:text-violet-300">
              <Route className="size-3.5" />
              {overview?.path_distance_m ? formatKm(overview.path_distance_m / 1000) : 'no GPS'}
            </span>
          </span>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 text-right">
            <p className="text-[11px] leading-tight text-muted-foreground">Finished</p>
            <p className="truncate text-[13px] leading-tight font-semibold text-foreground tabular-nums">{end ? formatDateTime(end) : '—'}</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-charcoal/10 text-charcoal dark:bg-white/10 dark:text-white">
            <FinishFlag className="size-5" />
          </span>
        </div>
      </div>

      {/* Punctuality and billing */}
      <div className="grid grid-cols-2 gap-2.5">
        <SummaryTile
          icon={allOnTime || judged.length === 0 ? <CalendarCheck className="size-[18px]" /> : <AlarmClock className="size-[18px]" />}
          iconClass={judged.length === 0 ? 'bg-slate-500/10 text-slate-600 dark:text-slate-300' : allOnTime ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'}
          tileClass={judged.length === 0 ? 'bg-muted/50' : allOnTime ? 'bg-emerald-500/[0.07]' : 'bg-rose-500/[0.07]'}
          label="On time"
          value={judged.length ? `${onTime} of ${judged.length} stops` : 'No planned times'}
          valueClass={judged.length === 0 ? 'text-foreground' : allOnTime ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}
        />
        <SummaryTile
          icon={<Receipt className="size-[18px]" />}
          iconClass={invoiced ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'}
          tileClass={invoiced ? 'bg-emerald-500/[0.07]' : 'bg-amber-500/[0.08]'}
          label="Invoice"
          value={inv ? `${inv.ref_id} · ${inv.status}` : invoiced ? 'Invoiced' : 'Not invoiced yet'}
          valueClass={invoiced ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}
        />
      </div>
    </div>
  );
}

// ── Banners ─────────────────────────────────────────────────────────────────

export function Banner({ tone, children }: { tone: 'danger' | 'muted'; children: React.ReactNode }) {
  return (
    <div className={cn(
      'flex items-start gap-2 border-b px-4 py-2.5 text-xs',
      tone === 'danger' ? 'border-rose-200/60 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300' : 'border-black/[0.06] bg-muted/60 text-muted-foreground dark:border-white/10',
    )}>
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

// ── Cards below the map ─────────────────────────────────────────────────────

// ── Pieces around the map ───────────────────────────────────────────────────

function Feed({ icon: Icon, label, fix, missing }: { icon: typeof Truck; label: string; fix: LiveGpsFix | null | undefined; missing: string }) {
  const state = !fix ? 'none' : fix.fresh ? 'live' : 'stale';
  return (
    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
      <Icon className="size-3" /> {label}
      <span className={cn('size-1.5 rounded-full', state === 'live' ? 'bg-emerald-500' : state === 'stale' ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600')} />
      <span className={state === 'none' ? '' : 'text-foreground'}>{state === 'live' ? 'Live' : state === 'stale' ? timeAgo(fix!.recorded_at) : missing}</span>
    </span>
  );
}

/** Truck and driver, as a card on the map (top-left): photos, class, contact, and links to their profiles. */
export function TruckDriverOverlay({
  trip, overview, truckLabel, onReassign, driverExtra,
}: {
  trip: Trip;
  overview: TripOverview | undefined;
  truckLabel: string;
  onReassign: (mode: 'driver' | 'truck') => void;
  /** Extra line under the driver (phone status / "Got it"). */
  driverExtra?: ReactNode;
}) {
  const navigate = useNavigate();
  const d = trip.driver as (NonNullable<Trip['driver']> & { status?: DriverStatus; ref_id?: string }) | null | undefined;
  const v = trip.vehicle as (NonNullable<Trip['vehicle']> & { image_url?: string | null; trailer_number?: string | null }) | null | undefined;
  const coDriver = (trip as any).coDriver as { id?: string; first_name?: string; last_name?: string; avatar_url?: string | null; phone_primary?: string | null } | undefined;
  const unit = overview?.unit;
  const showFeeds = overview?.phase === 'active' || overview?.phase === 'planned';
  const truckSub = [
    v?.capacity_kg ? `${Math.round(v.capacity_kg / 1000)} ton` : null,
    v?.asset_type ?? null,
    v?.trailer_number ? `Trailer ${v.trailer_number}` : null,
  ].filter(Boolean).join(' · ');
  const change = (mode: 'driver' | 'truck') => (
    <button type="button" onClick={() => onReassign(mode)} className="shrink-0 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400">Change</button>
  );
  // A finished trip keeps its driver; its truck can be added or corrected until it is billed (same rule as the server).
  const canChange = !trip.is_third_party && !['Completed', 'Invoiced', 'Cancelled'].includes(trip.status);
  const canChangeTruck = canChange || (!trip.is_third_party && trip.status === 'Completed');
  const phoneDigits = (p?: string | null) => (p ?? '').replace(/[^0-9]/g, '');

  return (
    <div className="pointer-events-auto w-[300px] overflow-hidden rounded-2xl border border-black/[0.06] bg-white/92 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/85">
      {/* Truck */}
      <div className="flex items-start gap-3 p-3">
        {v?.image_url ? (
          <img src={resolveFileUrl(v.image_url)} alt="" className="size-10 shrink-0 rounded-xl border border-black/[0.06] bg-white object-cover dark:border-white/10" />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-500/10 text-slate-600 dark:text-slate-300"><Truck className="size-5" /></span>
        )}
        <div className="min-w-0 flex-1">
          {v && !trip.is_third_party ? (
            <button type="button" onClick={() => navigate(`/vehicles/${v.id}`)} title="Open truck profile" className="block max-w-full truncate text-left font-mono text-sm font-semibold text-foreground hover:underline">
              {v.plate_number}
            </button>
          ) : (
            <p className="truncate font-mono text-sm font-semibold text-foreground">{truckLabel}</p>
          )}
          <p className="truncate text-[11px] text-muted-foreground">{trip.is_third_party ? 'Third-party truck' : truckSub || 'No truck assigned'}</p>
          {v && (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
              <span className={cn('size-1.5 rounded-full', v.icces_device_id ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600')} />
              {v.icces_device_id ? 'GPS tracker fitted' : 'No GPS tracker'}
            </p>
          )}
        </div>
        {canChangeTruck && change('truck')}
      </div>

      {/* Driver */}
      <div className="flex items-start gap-3 border-t border-black/[0.06] p-3 dark:border-white/10">
        {d ? (
          <DriverAvatar src={d.avatar_url} firstName={d.first_name} lastName={d.last_name} size="md" status={d.status} showStatusDot={!!d.status} />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-500/10 text-slate-600 dark:text-slate-300"><UserRound className="size-5" /></span>
        )}
        <div className="min-w-0 flex-1">
          {d ? (
            <button type="button" onClick={() => navigate(`/drivers/${d.id}`)} title="Open driver profile" className="line-clamp-2 text-left text-sm leading-snug font-semibold text-foreground hover:underline">
              {`${d.first_name} ${d.last_name}`.trim()}
            </button>
          ) : (
            <p className="text-sm font-semibold text-foreground">
              {trip.is_third_party ? (trip as any).third_party_driver_name || 'Third-party driver' : 'No driver assigned'}
            </p>
          )}
          {d && (
            <p className="truncate text-[11px] text-muted-foreground">
              {[d.ref_id, d.phone_primary, d.status ? DRIVER_STATUS_LABEL[d.status] : null].filter(Boolean).join(' · ')}
            </p>
          )}
          {d?.phone_primary && (
            <div className="mt-1.5 flex gap-1.5">
              <a href={`tel:${d.phone_primary}`} className="flex h-6 items-center gap-1 rounded-full bg-emerald-600/10 px-2 text-[11px] font-medium text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-300">
                <Phone className="size-3" /> Call
              </a>
              <a href={`https://wa.me/${phoneDigits(d.phone_primary)}`} target="_blank" rel="noreferrer" className="flex h-6 items-center gap-1 rounded-full bg-[#25D366]/12 px-2 text-[11px] font-medium text-emerald-700 hover:bg-[#25D366]/20 dark:text-emerald-300">
                <WhatsAppIcon className="size-3" /> WhatsApp
              </a>
            </div>
          )}
          {d && driverExtra}
        </div>
        {canChange && change('driver')}
      </div>

      {/* Co-driver */}
      {coDriver?.first_name && (
        <div className="flex items-center gap-2 border-t border-black/[0.06] px-3 py-2 dark:border-white/10">
          <DriverAvatar src={coDriver.avatar_url} firstName={coDriver.first_name} lastName={coDriver.last_name} size="xs" />
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">
            <span className="text-muted-foreground">Co-driver · </span>
            {`${coDriver.first_name} ${coDriver.last_name ?? ''}`.trim()}
          </span>
          {coDriver.phone_primary && (
            <a href={`tel:${coDriver.phone_primary}`} aria-label="Call co-driver" className="text-emerald-600 hover:text-emerald-700"><Phone className="size-3.5" /></a>
          )}
        </div>
      )}

      {/* Live GPS feeds while it matters */}
      {showFeeds && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-black/[0.06] bg-muted/40 px-3 py-2 dark:border-white/10">
          <Feed icon={Truck} label="Tracker" fix={unit?.vehicle_gps} missing={unit?.vehicle?.has_tracker === false ? 'No tracker' : 'No fix'} />
          <Feed icon={Smartphone} label="App" fix={unit?.driver_gps} missing={overview?.phase === 'planned' ? 'Off trip' : 'Not sending'} />
        </div>
      )}
    </div>
  );
}

const DRIVER_STATUS_LABEL: Record<string, string> = {
  Available: 'Available',
  OnTrip: 'On a trip',
  OffDuty: 'Off duty',
  Inactive: 'Inactive',
};

export interface FinancialFigures {
  billing: number;
  driverPayout: number;
  coDriverPayout: number;
  charges: number;
  chargesCount: number;
  /** After driver pay and the trip's own expenses. */
  margin: number;
  marginPercent: string;
  /** Expenses recorded against this trip (fuel, tolls). */
  tripCosts?: number;
  tripCostsCount?: number;
  paid: number;
  balanceDue: number;
  is3PL: boolean;
  isMonthly: boolean;
  monthlyRate?: number | null;
  quotationName: string | null;
}

const sar = (n: number) => `${cur()} ${Math.round(n).toLocaleString('en-US')}`;

/**
 * The trip's money, compact enough for the header: billing with margin and
 * amount due beside it, one bar showing where the billing goes, and the three
 * parts underneath (charges can be added right there).
 */
export function FinancialSummary({
  f,
  onCharges,
  onTripCosts,
  addTripCostHref,
  costsEnabled = true,
}: {
  f: FinancialFigures;
  onCharges: () => void;
  /** Open the trip's expenses. */
  onTripCosts?: () => void;
  /** Record an expense against this trip; absent for subcontracted trips. */
  addTripCostHref?: string;
  /** Costs come from the Expenses module — with it switched off there is nothing to show or add. */
  costsEnabled?: boolean;
}) {
  const payout = f.driverPayout + f.coDriverPayout;
  const tripCosts = f.tripCosts ?? 0;
  const showCosts = !f.is3PL && costsEnabled;
  const total = Math.max(payout + f.charges + (showCosts ? tripCosts : 0) + Math.max(f.margin, 0), 1);
  const settled = f.balanceDue <= 0;
  const parts = [
    { key: 'payout', label: f.is3PL ? 'Subcontract' : 'Driver payout', value: payout, color: 'bg-violet-500' },
    { key: 'charges', label: 'Charges', value: f.charges, color: 'bg-amber-400' },
    ...(showCosts ? [{ key: 'costs', label: f.tripCostsCount ? `Costs (${f.tripCostsCount})` : 'Costs', value: tripCosts, color: 'bg-rose-400' }] : []),
    { key: 'margin', label: 'Margin', value: f.margin, color: 'bg-emerald-500' },
  ];

  return (
    <div className="flex h-full flex-col justify-center gap-3 p-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">{f.isMonthly ? 'Billing · monthly contract' : 'Billing'}</p>
          <p className="text-2xl leading-tight font-semibold tracking-tight text-foreground tabular-nums">{sar(f.billing)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums', f.margin >= 0 ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300')}>
            {f.marginPercent}% margin
          </span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums', settled ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300')}>
            {settled ? 'Paid in full' : `${sar(f.balanceDue)} due`}
          </span>
        </div>
      </div>

      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
        {parts.map((p) => p.value > 0 && (
          <span key={p.key} className={p.color} style={{ width: `${(p.value / total) * 100}%` }} />
        ))}
      </div>

      <div className={cn('grid gap-2', parts.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
        {parts.map((p) => (
          <div key={p.key} className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className={cn('size-1.5 shrink-0 rounded-full', p.color)} />
              {p.key === 'costs' && onTripCosts && (f.tripCostsCount ?? 0) > 0 ? (
                <button type="button" onClick={onTripCosts} className="truncate underline-offset-2 hover:text-foreground hover:underline" title="Show this trip's expenses">
                  {p.label}
                </button>
              ) : (
                <span className="truncate" title={p.key === 'costs' ? 'Fuel, tolls and other expenses recorded against this trip' : undefined}>{p.label}</span>
              )}
              {p.key === 'costs' && addTripCostHref && (
                <Link
                  to={addTripCostHref}
                  title="Record fuel, tolls or another cost of this trip"
                  aria-label="Add trip cost"
                  className="flex size-4 shrink-0 items-center justify-center rounded-full border border-rose-300 bg-rose-50 text-rose-800 transition-colors hover:border-rose-400 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  <Plus className="size-2.5" strokeWidth={3} />
                </Link>
              )}
              {p.key === 'charges' && (
                <button
                  type="button"
                  onClick={onCharges}
                  title="Add or edit additional charges"
                  aria-label="Add charge"
                  className="flex size-4 shrink-0 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-amber-800 transition-colors hover:border-amber-400 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                >
                  <Plus className="size-2.5" strokeWidth={3} />
                </button>
              )}
            </p>
            <div className="flex items-center gap-1.5">
              <p className={cn('truncate text-sm font-semibold tabular-nums', p.key === 'margin' && p.value < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-foreground')}>
                {sar(p.value)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The trip's paperwork, at the bottom of the stops panel. Driver photos stay under their stops. */
const DOC_NAME: Record<string, string> = { CustomsClearance: 'Customs', Emergency: 'Incident', POD: 'Delivery proof', Waybill: 'Loading papers' };

/** A file's preview: the photo itself, or a document tile — also when the photo can't be loaded. */
export function FileThumb({ url, mime }: { url: string; mime?: string | null }) {
  const [broken, setBroken] = useState(false);
  const looksImage = (mime ?? '').startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(url);
  if (!looksImage || broken) {
    return (
      <span className="flex size-full items-center justify-center bg-slate-50 dark:bg-slate-800" title={broken ? "This file can't be loaded" : undefined}>
        <FileText className={cn('size-3.5', broken ? 'text-amber-500' : 'text-slate-400')} />
      </span>
    );
  }
  return <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-cover" />;
}

export function PaperworkSection({ documents, onUpload, onActivity }: { documents: any[]; onUpload: () => void; onActivity: () => void }) {
  const paperwork = documents.filter((d) => !['POD', 'Waybill'].includes(d.doc_type));
  return (
    <div className="border-t border-black/[0.06] px-4 py-3 dark:border-white/10">
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">Documents · {paperwork.length}</p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={onActivity} className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
            <ListOrdered className="size-3.5" /> Activity
          </button>
          <button type="button" onClick={onUpload} className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
            <UploadCloud className="size-3.5" /> Upload
          </button>
        </div>
      </div>
      {paperwork.length > 0 && (
        <ul className="space-y-1">
          {paperwork.map((d) => {
            const files: Array<{ id: string; file_url: string; mime_type?: string | null }> = d.files?.length ? d.files : [{ id: d.id, file_url: d.file_url, mime_type: d.mime_type }];
            const name = d.documentType?.name || DOC_NAME[d.doc_type] || d.doc_type || d.title || 'Document';
            return (
              <li key={d.id} className="flex items-center gap-2 text-xs">
                <div className="flex shrink-0 gap-1">
                  {files.slice(0, 3).map((f) => (
                    <a key={f.id} href={resolveFileUrl(f.file_url)} target="_blank" rel="noreferrer" title={`Open ${name}`} className="block size-8 overflow-hidden rounded-md ring-1 ring-black/10 hover:ring-blue-500 dark:ring-white/10">
                      <FileThumb url={resolveFileUrl(f.file_url)} mime={f.mime_type} />
                    </a>
                  ))}
                </div>
                <a href={resolveFileUrl(d.file_url)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-foreground hover:underline">
                  {name}{files.length > 1 ? ` · ${files.length} files` : ''}
                </a>
                {d.createdAt && <span className="shrink-0 text-[11px] text-muted-foreground">{new Date(d.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * The trip on the road so far: driving vs at stops vs breaks, and each break
 * on the way — when and how long (from the driver app's GPS; API tripHalts.ts).
 */
export function TimeOnRoad({ overview, formatTime }: { overview: TripOverview | undefined; formatTime: (iso: string) => string }) {
  const split = overview?.time_split;
  if (!split || split.total_min < 1) return null;
  const breaks = (overview?.halts ?? []).filter((h) => h.kind === 'break');
  const d = (min: number) => formatDuration(min * 60);
  return (
    <div className="space-y-2 border-b border-black/[0.06] p-3 dark:border-white/10">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
        <span className="font-semibold text-foreground">On the road {d(split.total_min)}</span>
        <span>Driving {d(split.driving_min)}</span>
        <span>{split.breaks ? `${split.breaks} ${split.breaks === 1 ? 'break' : 'breaks'} ${d(split.breaks_min)}` : 'No breaks'}</span>
        {split.at_stops_min ? <span>At stops {d(split.at_stops_min)}</span> : null}
      </div>
      {breaks.length ? (
        <ul className="space-y-1">
          {breaks.map((h) => (
            <li key={h.from} className="flex items-center gap-2 text-[12px]">
              <Coffee className={cn('size-3.5 shrink-0', h.ongoing ? 'text-amber-600' : 'text-muted-foreground')} />
              <span className="flex-1 truncate tabular-nums text-foreground">
                {formatTime(h.from)} – {h.ongoing ? 'now' : formatTime(h.to)}
                {h.place ? <span className="text-muted-foreground"> · {h.place}</span> : null}
              </span>
              <span className={cn('font-semibold tabular-nums', h.ongoing ? 'text-amber-600' : 'text-foreground')}>{d(h.minutes)}{h.ongoing ? ' so far' : ''}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
