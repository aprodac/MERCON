/**
 * When the truck reaches the end of its leg, going on as it is (TestFlight 22 Dec, TRP-0634: at 18:10
 * the stop still said "Projected 17:43 · on time" — it was worked out once, at the last stop reached,
 * and never moved).
 *
 *  - From the truck's GPS now and the drive left, when there is a recent position.
 *  - Else from the stop in between it last reached, or the one it is now behind.
 *  - With another stop still to make on the way, never earlier than that stop's pace allows.
 *  - A projected time that is over is said as such, never as "on time".
 */
import { projectLeg, routeStops, stopVerdict, transitLegs, transitPlan, type TransitTrip } from '@mercon/shared-types';

/** When the truck gets to the end of its leg by its own GPS: that stop, the time, and whether it is a rough one. */
export interface LiveArrival { stopId: string; at: number; approx: boolean }

export interface StopProjection {
  projected: string;
  lateMin: number;
  /** From the truck's GPS now, not only from the last stop it reached. */
  live: boolean;
  approx: boolean;
  /** The projected time is over and the truck isn't there. */
  passed: boolean;
}

/** Null for a stop in between, one already reached, or when there is nothing to project. */
export function projectStop(trip: TransitTrip, stopId: string, live: LiveArrival | null, now: number): StopProjection | null {
  const stops = routeStops(trip.stops);
  const i = stops.findIndex((x) => (x as { id?: string }).id === stopId);
  const plan = transitPlan(trip);
  const p = plan[i];
  if (!p || p.role !== 'deadline' || !p.due || stops[i].actual_arrival) return null;
  const due = p.due.getTime();
  const legStops = transitLegs(trip).find((L) => L.leg === p.leg)?.indexes ?? [];
  // The loading is a deadline too, but it isn't where the truck ends up.
  if (legStops[legStops.length - 1] !== i || legStops.length < 2) return null;

  const between = legStops.slice(1, -1).find((k) => !stops[k].actual_arrival);
  const fromStop = projectLeg(trip, p.leg, plan);
  let paced: number | null = fromStop ? fromStop.projected.getTime() : null;
  if (paced == null && between != null) {
    // Not at a stop in between yet but already behind its pace: the last stop slips by as much.
    const v = stopVerdict(trip, between, now, plan);
    if (v.state === 'behind' && v.minutes != null) paced = due + v.minutes * 60_000;
  }

  const useLive = !!live && live.stopId === stopId && (between == null || paced == null || live.at >= paced);
  const at = useLive ? live!.at : paced;
  if (at == null) return null;
  return {
    projected: new Date(at).toISOString(),
    lateMin: Math.round((at - due) / 60_000),
    live: useLive,
    approx: useLive && live!.approx,
    passed: at < now - 60_000,
  };
}
