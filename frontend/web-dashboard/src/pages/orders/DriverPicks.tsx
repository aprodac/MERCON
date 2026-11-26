import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CopyCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz } from '@/lib/datetime';
import { tripService } from '@/services/tripService';

/** Who drives a transport line's trips: left for dispatch, one driver for all, or one per trip. */
export type DriverMode = 'later' | 'same' | 'each';
export interface Pick { driver_id: string; vehicle_id: string; co_driver_id: string }
export const emptyPick = (): Pick => ({ driver_id: '', vehicle_id: '', co_driver_id: '' });

export interface VehicleLite { id: string; plate_number: string; asset_type?: string | null; status?: string | null }

/** The picks to send, one per trip; null when nobody is picked. */
export function picksPayload(mode: DriverMode, same: Pick, each: Pick[], quantity: number) {
  if (mode === 'later') return null;
  const list = mode === 'same' ? Array.from({ length: quantity }, () => same) : each.slice(0, quantity);
  const out = list.map((p) => ({ driver_id: p?.driver_id || null, vehicle_id: p?.vehicle_id || null, co_driver_id: p?.co_driver_id || null }));
  return out.some((p) => p.driver_id || p.vehicle_id) ? out : null;
}

interface Props {
  idPrefix: string;
  tz: string;
  customerId: string;
  originLocationId?: string | null;
  destinationLocationId?: string | null;
  vehicleClass?: string | null;
  /** First trip's start (UTC ISO) and the line's spacing / length, for the per-trip times. */
  firstStart: string | null;
  intervalHours: number;
  durationHours: number | null;
  quantity: number;
  vehicles: VehicleLite[];
  mode: DriverMode;
  same: Pick;
  each: Pick[];
  /** Clash messages from the server check, by trip number. */
  problems?: Record<number, string>;
  onChange: (patch: { mode?: DriverMode; same?: Pick; each?: Pick[] }) => void;
}

/**
 * Drivers ranked for a trip (the same list Create trip shows: available first, busy / off with
 * the reason), as picker options, plus each driver's usual truck plate.
 */
export function useDriverChoices(q: {
  customerId?: string | null; originLocationId?: string | null; destinationLocationId?: string | null;
  vehicleClass?: string | null; start?: string | null; end?: string | null; excludeTripId?: string | null; enabled?: boolean;
}) {
  const { data: recs, isFetching } = useQuery({
    queryKey: ['order-driver-recs', q.customerId, q.originLocationId, q.destinationLocationId, q.vehicleClass, q.start, q.end, q.excludeTripId],
    queryFn: () => tripService.getRecommendedDrivers({
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.originLocationId ? { originLocationId: q.originLocationId } : {}),
      ...(q.destinationLocationId ? { destinationLocationId: q.destinationLocationId } : {}),
      vehicleClass: q.vehicleClass || 'any',
      ...(q.start ? { plannedStart: q.start } : {}),
      ...(q.end ? { plannedEnd: q.end } : {}),
      ...(q.excludeTripId ? { excludeTripId: q.excludeTripId } : {}),
    }),
    enabled: q.enabled !== false,
    staleTime: 30_000,
  });

  const driverOptions: ComboboxOption[] = useMemo(() => (recs ?? []).map((r) => {
    const why = r.isAvailable
      ? [r.vehiclePlate, r.routeTripCount ? `${r.routeTripCount} trips on this route` : null, ...(r.badges ?? []).slice(0, 1)].filter(Boolean).join(' · ')
      : r.unavailabilityReason || r.status;
    return {
      value: r.driverId,
      label: (
        <span className="flex flex-col">
          <span className="font-medium">{r.driverName}</span>
          {why && <span className={cn('text-[11px]', r.isAvailable ? 'text-slate-500' : 'text-amber-700 dark:text-amber-300')}>{why}</span>}
        </span>
      ),
      selectedLabel: r.driverName,
      keywords: `${r.driverName} ${r.phone ?? ''} ${r.vehiclePlate ?? ''}`,
      group: r.isAvailable ? 'Available' : 'Busy or off',
    };
  }), [recs]);
  const plateOf = useMemo(() => new Map((recs ?? []).map((r) => [r.driverId, r.vehiclePlate ?? null])), [recs]);
  const nameOf = (id: string) => (recs ?? []).find((r) => r.driverId === id)?.driverName;
  return { recs, isFetching, driverOptions, plateOf, nameOf };
}

/** Trucks as picker options (plate · type · status when not available). */
export function vehicleOptionsOf(vehicles: VehicleLite[]): ComboboxOption[] {
  return vehicles.map((v) => ({
    value: v.id, label: `${v.plate_number}${v.asset_type ? ` · ${v.asset_type}` : ''}${v.status && v.status !== 'Available' ? ` · ${v.status}` : ''}`, keywords: v.plate_number,
  }));
}

export default function DriverPicks(p: Props) {
  const start = p.firstStart;
  const end = start && p.durationHours ? new Date(Date.parse(start) + p.durationHours * 3_600_000).toISOString() : undefined;
  const { recs, isFetching, driverOptions, plateOf, nameOf } = useDriverChoices({
    customerId: p.customerId, originLocationId: p.originLocationId, destinationLocationId: p.destinationLocationId,
    vehicleClass: p.vehicleClass, start, end, enabled: p.mode !== 'later',
  });
  const vehicleOptions: ComboboxOption[] = useMemo(() => vehicleOptionsOf(p.vehicles), [p.vehicles]);

  /** Picking a driver brings their usual truck along (still changeable). */
  const withDriver = (pick: Pick, driverId: string): Pick => {
    const plate = plateOf.get(driverId);
    const truck = plate ? p.vehicles.find((v) => v.plate_number === plate)?.id : undefined;
    return { ...pick, driver_id: driverId, vehicle_id: truck ?? pick.vehicle_id, co_driver_id: pick.co_driver_id === driverId ? '' : pick.co_driver_id };
  };

  const tripTime = (n: number) => (start ? formatInDeploymentTz(new Date(Date.parse(start) + n * p.intervalHours * 3_600_000), p.tz, 'dd MMM HH:mm') : '—');
  const each = Array.from({ length: p.quantity }, (_, i) => p.each[i] ?? emptyPick());
  const sameAtOnce = p.mode === 'same' && p.quantity > 1 && p.intervalHours === 0 && !!p.same.driver_id;
  const row = (pick: Pick, set: (x: Pick) => void, key: string) => (
    <>
      <Combobox id={`${p.idPrefix}-drv-${key}`} options={driverOptions} value={pick.driver_id} onChange={(v) => set(withDriver(pick, v))}
        placeholder={isFetching && !recs ? 'Loading drivers…' : 'Pick a driver'} emptyText="No drivers" />
      <Combobox id={`${p.idPrefix}-veh-${key}`} options={vehicleOptions} value={pick.vehicle_id} onChange={(v) => set({ ...pick, vehicle_id: v })} placeholder="Truck" emptyText="No trucks" />
      <Combobox id={`${p.idPrefix}-co-${key}`} options={[{ value: '', label: 'No co-driver' }, ...driverOptions.filter((o) => o.value !== pick.driver_id)]} value={pick.co_driver_id}
        onChange={(v) => set({ ...pick, co_driver_id: v })} placeholder="Co-driver (optional)" />
    </>
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Drivers</span>
        <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-xs" role="group" aria-label="Who picks the drivers">
          {([['later', 'Dispatch picks later'], ['same', 'Same for all trips'], ['each', 'Pick per trip']] as const).map(([m, label]) => (
            <button key={m} type="button" aria-pressed={p.mode === m} onClick={() => p.onChange({ mode: m, ...(m === 'each' && !p.each.some((x) => x.driver_id) && p.same.driver_id ? { each: Array.from({ length: p.quantity }, () => ({ ...p.same })) } : {}) })}
              className={cn('px-2.5 py-1.5 font-semibold', p.mode === m ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {p.mode === 'later' && <p className="text-xs text-slate-500">The trips are created without a driver; dispatch assigns them.</p>}

      {p.mode === 'same' && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">{row(p.same, (x) => p.onChange({ same: x }), 'all')}</div>
          {sameAtOnce && (
            <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" /> One driver can't do {p.quantity} trips at the same time. Space the trips out, or pick per trip.
            </p>
          )}
          {p.problems?.[1] && <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400"><AlertTriangle className="h-3.5 w-3.5" /> {p.problems[1]}</p>}
        </>
      )}

      {p.mode === 'each' && (
        <div className="flex flex-col gap-2">
          {each.map((pick, i) => (
            <div key={i} className="flex flex-col gap-1">
              <div className="grid grid-cols-1 md:grid-cols-[110px_repeat(3,minmax(0,1fr))] gap-2 items-center">
                <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">Trip {i + 1}<span className="block font-normal text-slate-400">{tripTime(i)}</span></span>
                {row(pick, (x) => p.onChange({ each: each.map((e, j) => (j === i ? x : e)) }), String(i))}
              </div>
              {p.problems?.[i + 1] && <p className="md:pl-[118px] flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400"><AlertTriangle className="h-3.5 w-3.5" /> {p.problems[i + 1]}</p>}
            </div>
          ))}
          {p.quantity > 1 && each[0].driver_id && (
            <Button type="button" variant="ghost" size="sm" className="self-start gap-1" onClick={() => p.onChange({ each: each.map(() => ({ ...each[0] })) })}>
              <CopyCheck className="h-3.5 w-3.5" /> Use {nameOf(each[0].driver_id) ?? 'trip 1’s driver'} for every trip
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
