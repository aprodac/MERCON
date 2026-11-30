/**
 * Assign a driver or a truck to trips of a job order from the phone: one trip (Driver / Truck on
 * its row) or every trip of a line that has no driver ("One driver for N trips"). The driver list
 * is Create trip's (server ranking and "why" chips, for the first trip's time); picking a driver also
 * sends their usual truck when the trip has none. Nobody is greyed out: the server checks every trip
 * for double booking and a clash comes back with the reason and an "Assign anyway" (as on the web) —
 * with several trips, a driver busy on the first one can still take the others.
 */
import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { companyTimeZone, formatDayTime } from '@mercon/mobile-shared/lib/dates';
import { operatorService } from '@/lib/operator';
import { PickerSheet, niceName, type PickerOption } from '../trips/create/components/ui';
import { driverChoices } from '../trips/create/assignModel';
import type { Order, OrderLine, OrderTrip } from './ordersApi';

export interface AssignTarget {
  line: OrderLine;
  trips: OrderTrip[];
  kind: 'driver' | 'truck';
}

export function OrderAssignSheet({ order, target, onPick, onClose }: {
  order: Order;
  target: AssignTarget | null;
  /** The chosen driver (with their usual truck, if any) or truck. */
  onPick: (pick: { driver_id?: string; vehicle_id?: string }) => void;
  onClose: () => void;
}) {
  const open = !!target;
  const drivers = useQuery({ queryKey: ['orders', 'drivers-lookup'], queryFn: () => operatorService.driversLookup(), enabled: open, staleTime: 60_000 });
  const vehicles = useQuery({ queryKey: ['orders', 'vehicles-lookup'], queryFn: () => operatorService.vehiclesLookup(), enabled: open, staleTime: 60_000 });

  const first = target ? [...target.trips].sort((a, b) => Date.parse(a.planned_start ?? '') - Date.parse(b.planned_start ?? ''))[0] : null;
  const stops = target?.line.stops ?? [];
  const pickup = stops.find((s) => s.stop_type === 'Pickup');
  const drop = [...stops].reverse().find((s) => s.stop_type === 'Dropoff');
  const recs = useQuery({
    queryKey: ['orders', 'recommended', target?.line.id, first?.id, first?.planned_start],
    queryFn: () => operatorService.recommendedDrivers({
      customerId: order.customer.id,
      ...(pickup?.location_id ? { originLocationId: pickup.location_id } : {}),
      ...(drop?.location_id ? { destinationLocationId: drop.location_id } : {}),
      vehicleClass: target?.line.vehicle_type || 'any',
      ...(first?.planned_start ? { plannedStart: first.planned_start } : {}),
      ...(first?.planned_end ? { plannedEnd: first.planned_end } : {}),
    }),
    enabled: open && target?.kind === 'driver',
    staleTime: 30_000,
  });

  /** The driver's usual truck: set on the driver, on the truck, or by plate. */
  const usualTruck = (driverId: string): string | undefined => {
    const d = (drivers.data ?? []).find((x) => x.id === driverId);
    const vs = vehicles.data ?? [];
    const direct = d?.assignedVehicleId || d?.assigned_vehicle_id || d?.assignedVehicle?.id;
    if (direct && vs.some((v) => v.id === direct)) return direct;
    return vs.find((v) => v.assignedDriverId === driverId || v.assigned_driver_id === driverId)?.id;
  };

  const many = (target?.trips.length ?? 0) > 1;
  const firstWhen = first?.planned_start ? formatDayTime(first.planned_start) : 'the first trip';
  const options: PickerOption[] = useMemo(() => {
    if (!target) return [];
    if (target.kind === 'truck') {
      return (vehicles.data ?? []).filter((v) => v.isActive !== false).map((v) => ({
        value: v.id,
        label: v.plate_number,
        sub: [v.capacity_kg ? `${Math.round(v.capacity_kg / 1000)} ton` : null, niceName(v.asset_type ?? '')].filter(Boolean).join(' · '),
        ...(v.status && v.status !== 'Available' ? { badge: { label: v.status === 'OnTrip' ? 'On a trip' : v.status, tone: 'warning' as const } } : {}),
      }));
    }
    const choices = driverChoices(drivers.data ?? [], recs.data ?? [], {
      tz: companyTimeZone(),
      origin: niceName(pickup?.location_name ?? ''),
      destination: niceName(drop?.location_name ?? ''),
      keepId: target.trips.length === 1 ? target.trips[0].driver?.id : undefined,
    });
    const plate = (id?: string) => (id ? (vehicles.data ?? []).find((v) => v.id === id)?.plate_number : undefined);
    return choices.map((c) => ({
      value: c.driver.id,
      label: niceName(`${c.driver.first_name ?? ''} ${c.driver.last_name ?? ''}`.trim()) || 'Driver',
      sub: plate(usualTruck(c.driver.id)) ?? 'No usual truck',
      group: c.group === 'unavailable' ? (many ? `Busy or resting at ${firstWhen}` : 'Busy or resting at this time') : c.groupLabel,
      badge: { label: c.statusLabel, tone: c.statusLabel === 'Free' ? 'success' as const : 'warning' as const },
      chips: c.chips.slice(0, 3),
    }));
    // usualTruck reads the same two queries
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, drivers.data, vehicles.data, recs.data]);

  const title = !target ? ''
    : target.kind === 'truck' ? `Truck for ${target.trips[0].ref_id ?? 'the trip'}`
      : many ? `One driver for ${target.trips.length} trips` : `Driver for ${target.trips[0].ref_id ?? 'the trip'}`;
  const loading = open && (drivers.isLoading || vehicles.isLoading || (target?.kind === 'driver' && recs.isLoading));

  return (
    <PickerSheet
      visible={open}
      title={title}
      options={options}
      value={target && !many ? (target.kind === 'driver' ? target.trips[0].driver?.id : target.trips[0].vehicle?.id) : undefined}
      onSelect={(value) => {
        if (!target) return;
        if (target.kind === 'truck') { onPick({ vehicle_id: value }); return; }
        // A trip with no truck gets the driver's usual one; a truck already on it stays.
        const truck = target.trips.every((t) => !t.vehicle) ? usualTruck(value) : undefined;
        onPick({ driver_id: value, ...(truck ? { vehicle_id: truck } : {}) });
      }}
      onClose={onClose}
      searchPlaceholder={target?.kind === 'truck' ? 'Search trucks' : 'Search drivers'}
      emptyText={loading ? 'Loading…' : target?.kind === 'truck' ? 'No trucks' : 'No drivers'}
    />
  );
}
