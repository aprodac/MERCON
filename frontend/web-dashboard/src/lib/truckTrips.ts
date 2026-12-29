/** Which of a truck's trips a list or card talks about, and when it is out with two drivers. */
interface TruckTrip {
  id: string;
  ref_id?: string | null;
  status: string;
  planned_start?: string | null;
  actual_start?: string | null;
  driver_workflow_state?: string | null;
  driver?: { id: string; first_name?: string | null; last_name?: string | null } | null;
}

const RUNNING = ['Loading', 'InTransit', 'Delayed'];
const time = (v?: string | null) => (v ? Date.parse(v) : Infinity);
const byStart = (a: TruckTrip, b: TruckTrip) => time(a.actual_start ?? a.planned_start) - time(b.actual_start ?? b.planned_start);

/** Delayed is also set on a trip that is late to start: that one is not out yet. */
const isOut = (t: TruckTrip) =>
  t.status === 'Loading' || t.status === 'InTransit'
  || (t.status === 'Delayed' && (!!t.actual_start || (!!t.driver_workflow_state && t.driver_workflow_state !== 'ASSIGNED')));

/** The trip it is out on (the one that set off first), else late or next booked. Finished trips never count. */
export function currentTripOf<T extends TruckTrip>(trips: T[] | null | undefined): T | undefined {
  const open = [...(trips ?? [])].filter((t) => t.status === 'Scheduled' || RUNNING.includes(t.status)).sort(byStart);
  return open.find(isOut) ?? open.find((t) => RUNNING.includes(t.status)) ?? open[0];
}

/** Trips running with this truck at the same time under different drivers — one of them has the wrong truck. */
export function clashingTrips<T extends TruckTrip>(trips: T[] | null | undefined): T[] {
  const out = (trips ?? []).filter((t) => isOut(t) && t.driver).sort(byStart);
  return new Set(out.map((t) => t.driver!.id)).size > 1 ? out : [];
}
