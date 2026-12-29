/**
 * One truck on two running trips with different drivers. It can only be with one
 * of them, so one of the trips has the wrong truck (29 Dec: VRA-3358 was still at
 * Al Bahah on TRP-0748 when TRP-0766 left Riyadh, booked with it as the driver's
 * usual truck). Booking a truck twice is allowed with a warning (owner, 3 Oct);
 * this is about two trips that are both really on the road.
 *
 * Until the office puts it right:
 *  - the truck counts as with the trip that set off first — it had not come back;
 *  - its GPS draws only that trip's road, and stamps no stop times on either.
 * Two running trips of the same driver are not this: that is one left open.
 */
import type { TripStatus } from '@prisma/client';
import { isOnTheRoad } from './sameDayTrips';

export interface TruckTrip {
  id: string;
  vehicleId: string | null;
  driverId?: string | null;
  driver?: { id: string } | null;
  status: TripStatus | string;
  actual_start?: Date | null;
  planned_start?: Date | null;
  driver_workflow_state?: string | null;
}

const driverOf = (t: TruckTrip) => t.driverId ?? t.driver?.id ?? null;
const setOff = (t: TruckTrip) => (t.actual_start ?? t.planned_start)?.getTime() ?? Infinity;

/** Trucks out with two drivers at once → their running trips, the one that set off first at the front. */
export function trucksOnTwoTrips<T extends TruckTrip>(trips: T[]): Map<string, T[]> {
  const byTruck = new Map<string, T[]>();
  for (const t of trips) {
    if (!t.vehicleId || !driverOf(t) || !isOnTheRoad(t as T & { status: TripStatus })) continue;
    byTruck.set(t.vehicleId, [...(byTruck.get(t.vehicleId) ?? []), t]);
  }
  for (const [truck, list] of byTruck) {
    if (new Set(list.map(driverOf)).size < 2) byTruck.delete(truck);
    else list.sort((a, b) => setOff(a) - setOff(b));
  }
  return byTruck;
}
