/**
 * Driver / truck picker for New job order — the same list as Create trip and the order page's
 * assign sheet (server ranking with "why" chips for the lane and time, busy / resting grouped last,
 * trucks with their status). Picking a driver also returns their usual truck, so a trip gets both.
 * "Nobody" clears the pick. Nobody is blocked here: clashes are checked separately and shown as
 * warnings on the form, as on the web.
 */
import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { companyTimeZone } from '@mercon/mobile-shared/lib/dates';
import { operatorService } from '@/lib/operator';
import { PickerSheet, niceName, type PickerOption } from '../../trips/create/components/ui';
import { driverChoices } from '../../trips/create/assignModel';

export interface DriverPickContext {
  kind: 'driver' | 'truck';
  title: string;
  customerId: string;
  originLocationId?: string | null;
  destinationLocationId?: string | null;
  originName?: string;
  destinationName?: string;
  vehicleClass?: string | null;
  /** UTC ISO — ranks who is free then. */
  plannedStart?: string | null;
  value?: string | null;
}

/** Shared lookups (also used to show names and plates on the form). */
export function useFleetLookups(enabled: boolean) {
  const drivers = useQuery({ queryKey: ['orders', 'drivers-lookup'], queryFn: () => operatorService.driversLookup(), enabled, staleTime: 60_000 });
  const vehicles = useQuery({ queryKey: ['orders', 'vehicles-lookup'], queryFn: () => operatorService.vehiclesLookup(), enabled, staleTime: 60_000 });
  const driverName = (id?: string | null) => {
    const d = id ? (drivers.data ?? []).find((x) => x.id === id) : undefined;
    return d ? niceName(`${d.first_name ?? ''} ${d.last_name ?? ''}`.trim()) || 'Driver' : null;
  };
  const plate = (id?: string | null) => (id ? (vehicles.data ?? []).find((v) => v.id === id)?.plate_number ?? null : null);
  /** The driver's usual truck: set on the driver, on the truck, or by plate. */
  const usualTruck = (driverId: string): string | undefined => {
    const d = (drivers.data ?? []).find((x) => x.id === driverId);
    const vs = vehicles.data ?? [];
    const direct = d?.assignedVehicleId || d?.assigned_vehicle_id || d?.assignedVehicle?.id;
    if (direct && vs.some((v) => v.id === direct)) return direct;
    return vs.find((v) => v.assignedDriverId === driverId || v.assigned_driver_id === driverId)?.id;
  };
  return { drivers, vehicles, driverName, plate, usualTruck };
}

const NOBODY = '__nobody';

export function DriverPickSheet({ ctx, onPick, onClose }: {
  ctx: DriverPickContext | null;
  /** null = nobody. A driver comes with their usual truck when they have one. */
  onPick: (pick: { driver_id?: string | null; vehicle_id?: string | null }) => void;
  onClose: () => void;
}) {
  const open = !!ctx;
  const fleet = useFleetLookups(open);
  const recs = useQuery({
    queryKey: ['orders', 'new-order-recommended', ctx?.customerId, ctx?.originLocationId, ctx?.destinationLocationId, ctx?.plannedStart, ctx?.vehicleClass],
    queryFn: () => operatorService.recommendedDrivers({
      customerId: ctx!.customerId,
      ...(ctx?.originLocationId ? { originLocationId: ctx.originLocationId } : {}),
      ...(ctx?.destinationLocationId ? { destinationLocationId: ctx.destinationLocationId } : {}),
      vehicleClass: ctx?.vehicleClass || 'any',
      ...(ctx?.plannedStart ? { plannedStart: ctx.plannedStart } : {}),
    }),
    enabled: open && ctx?.kind === 'driver' && !!ctx.customerId,
    staleTime: 30_000,
  });

  const options: PickerOption[] = useMemo(() => {
    if (!ctx) return [];
    const none: PickerOption = { value: NOBODY, label: 'Nobody yet', sub: 'Assign on the order later' };
    if (ctx.kind === 'truck') {
      return [none, ...(fleet.vehicles.data ?? []).filter((v) => v.isActive !== false).map((v) => ({
        value: v.id,
        label: v.plate_number,
        sub: [v.capacity_kg ? `${Math.round(v.capacity_kg / 1000)} ton` : null, niceName(v.asset_type ?? '')].filter(Boolean).join(' · ') || undefined,
        ...(v.status && v.status !== 'Available' ? { badge: { label: v.status === 'OnTrip' ? 'On a trip' : v.status, tone: 'warning' as const } } : {}),
      }))];
    }
    const choices = driverChoices(fleet.drivers.data ?? [], recs.data ?? [], {
      tz: companyTimeZone(),
      origin: niceName(ctx.originName ?? ''),
      destination: niceName(ctx.destinationName ?? ''),
      keepId: ctx.value ?? undefined,
    });
    return [none, ...choices.map((c) => ({
      value: c.driver.id,
      label: niceName(`${c.driver.first_name ?? ''} ${c.driver.last_name ?? ''}`.trim()) || 'Driver',
      sub: fleet.plate(fleet.usualTruck(c.driver.id)) ?? 'No usual truck',
      group: c.groupLabel,
      badge: { label: c.statusLabel, tone: c.statusLabel === 'Free' ? 'success' as const : 'warning' as const },
      chips: c.chips.slice(0, 3),
    }))];
    // usualTruck / plate read the same two queries
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, fleet.drivers.data, fleet.vehicles.data, recs.data]);

  const loading = open && (fleet.drivers.isLoading || fleet.vehicles.isLoading || (ctx?.kind === 'driver' && recs.isLoading));
  return (
    <PickerSheet
      visible={open}
      title={ctx?.title ?? ''}
      options={options}
      value={ctx?.value ?? NOBODY}
      onSelect={(v) => {
        if (!ctx) return;
        if (v === NOBODY) { onPick(ctx.kind === 'driver' ? { driver_id: null } : { vehicle_id: null }); return; }
        if (ctx.kind === 'truck') { onPick({ vehicle_id: v }); return; }
        onPick({ driver_id: v, vehicle_id: fleet.usualTruck(v) ?? undefined });
      }}
      onClose={onClose}
      searchPlaceholder={ctx?.kind === 'truck' ? 'Search trucks' : 'Search drivers'}
      emptyText={loading ? 'Loading…' : ctx?.kind === 'truck' ? 'No trucks' : 'No drivers'}
    />
  );
}
