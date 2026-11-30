import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { jobOrderService, type AssignSkip, type JobOrder, type JobOrderLine, type JobOrderTrip } from '@/services/jobOrderService';
import { useDriverChoices, vehicleOptionsOf, type VehicleLite } from './DriverPicks';
import { apiError } from './orderUi';

/**
 * Assign a driver and truck to one trip of an order, or to several at once (the line's trips with
 * no driver). Uses the same ranked driver list as Create trip; double bookings come back with the
 * reason and can be booked anyway.
 */
export default function AssignPanel({ order, line, trips, vehicles, onDone, onClose }: {
  order: JobOrder; line: JobOrderLine; trips: JobOrderTrip[]; vehicles: VehicleLite[];
  onDone: (o: JobOrder) => void; onClose: () => void;
}) {
  const single = trips.length === 1 ? trips[0] : null;
  const first = [...trips].sort((a, b) => Date.parse(a.planned_start ?? '') - Date.parse(b.planned_start ?? ''))[0];
  const origin = line.stops.find((s) => s.stop_type === 'Pickup')?.location_id ?? null;
  const destination = [...line.stops].reverse().find((s) => s.stop_type === 'Dropoff')?.location_id ?? null;
  const { driverOptions, plateOf, isFetching } = useDriverChoices({
    customerId: order.customer.id, originLocationId: origin, destinationLocationId: destination, vehicleClass: line.vehicle_type,
    start: first?.planned_start ?? null, end: first?.planned_end ?? null, excludeTripId: single?.id ?? null,
  });
  const vehicleOptions = useMemo(() => vehicleOptionsOf(vehicles), [vehicles]);
  const [driverId, setDriverId] = useState(single?.driver?.id ?? '');
  const [vehicleId, setVehicleId] = useState(single?.vehicle?.id ?? '');
  const [clashes, setClashes] = useState<AssignSkip[]>([]);

  const pickDriver = (id: string) => {
    setDriverId(id);
    setClashes([]);
    const plate = plateOf.get(id);
    const truck = plate ? vehicles.find((v) => v.plate_number === plate)?.id : undefined;
    if (truck) setVehicleId(truck);
  };

  const assign = useMutation({
    mutationFn: (opts: { tripIds: string[]; allowClash: boolean }) => jobOrderService.assignTrips(order.id, {
      trip_ids: opts.tripIds,
      ...(driverId ? { driver_id: driverId } : {}),
      ...(vehicleId ? { vehicle_id: vehicleId } : {}),
      allow_clash: opts.allowClash,
    }),
    onSuccess: (res) => {
      onDone(res.data);
      const done = res.assigned.map((a) => a.ref_id ?? 'trip');
      const clash = res.skipped.filter((s) => s.code === 'SCHEDULE_CLASH');
      const other = res.skipped.filter((s) => s.code !== 'SCHEDULE_CLASH');
      if (done.length) toast.success(`${done.join(', ')} assigned.`);
      other.forEach((s) => toast.warning(`${s.ref_id ?? 'Trip'}: ${s.message}`));
      setClashes(clash);
      if (!clash.length) onClose();
    },
    onError: (err) => toast.error(apiError(err, 'Could not assign')),
  });

  const label = single ? `Assign ${single.ref_id ?? 'this trip'}` : `Assign ${trips.length} trips`;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3">
      <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
        {single ? `Driver for ${single.ref_id ?? 'this trip'}` : `One driver for ${trips.map((t) => t.ref_id).join(', ')}`}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] gap-2 items-center">
        <Combobox id={`assign-drv-${line.id}`} options={driverOptions} value={driverId} onChange={pickDriver}
          placeholder={isFetching && !driverOptions.length ? 'Loading drivers…' : 'Pick a driver'} emptyText="No drivers" />
        <Combobox id={`assign-veh-${line.id}`} options={vehicleOptions} value={vehicleId} onChange={(v) => { setVehicleId(v); setClashes([]); }} placeholder="Truck" emptyText="No trucks" />
        <Button size="sm" className="h-10 gap-1.5" disabled={assign.isPending || (!driverId && !vehicleId)}
          onClick={() => assign.mutate({ tripIds: trips.map((t) => t.id), allowClash: false })}>
          <UserCheck className="h-4 w-4" /> {assign.isPending ? 'Assigning…' : label}
        </Button>
        <Button size="sm" variant="ghost" className="h-10" onClick={onClose}>Back</Button>
      </div>
      {clashes.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          {clashes.map((c) => <span key={c.trip_id} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b>{c.ref_id}</b>: {c.message}</span></span>)}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="h-7" disabled={assign.isPending} onClick={() => assign.mutate({ tripIds: clashes.map((c) => c.trip_id), allowClash: true })}>
              Assign anyway
            </Button>
            <span className="self-center">or pick someone else.</span>
          </div>
        </div>
      )}
      <p className="text-[11px] text-slate-500">The driver gets the usual trip alert, and a replaced driver is told. Trips already on the road change driver on the trip page.</p>
    </div>
  );
}
