/**
 * The answer of POST /drivers/truck-assignment/preview (backend
 * services/truckAssignment.ts) and how to say it — one wording for the web
 * dashboard and the operator app:
 *
 *   Abdullah will drive USA-6010.
 *   KSA-6102 will have no driver — Abdullah moves off it.
 *   Imtiaz Ahmed will have no truck — he is taken off USA-6010.
 *   Imtiaz Ahmed is on TRP-0005 right now — that trip keeps USA-6010.
 */
export interface AssignmentDriverRef { id: string; name: string; phone: string | null }
export interface AssignmentVehicleRef { id: string; plate: string }

export type AssignmentEffect =
  | { type: 'assign'; driver: AssignmentDriverRef; vehicle: AssignmentVehicleRef }
  | { type: 'vehicle_emptied'; vehicle: AssignmentVehicleRef; previous_driver: AssignmentDriverRef }
  | { type: 'driver_freed'; driver: AssignmentDriverRef; previous_vehicle: AssignmentVehicleRef };

export interface AssignmentWarning {
  type: 'on_trip';
  driver: AssignmentDriverRef;
  trip_ref: string | null;
  plate: string | null;
}

export interface AssignmentPreview {
  no_change: boolean;
  vehicle: (AssignmentVehicleRef & { current_driver: AssignmentDriverRef | null }) | null;
  driver: (AssignmentDriverRef & { current_vehicle: AssignmentVehicleRef | null }) | null;
  effects: AssignmentEffect[];
  warnings: AssignmentWarning[];
  /** The trip the truck is out on now: the change can wait for its end. Absent on older servers. */
  after_trip?: { id: string; ref: string | null } | null;
}

/** A truck that changes driver when its trip ends (GET /vehicles/:id). */
export interface PlannedHandover { id: string; driver: { id: string; name: string }; after_trip: { id: string; ref: string | null } }

export type AssignmentLineTone = 'main' | 'knock-on' | 'warning';
export interface AssignmentLine { tone: AssignmentLineTone; text: string }

/** The same change, made when the truck's trip ends: "Umair takes over SRA-6706 when TRP-0782 finishes." */
export function describeHandover(p: AssignmentPreview): AssignmentLine[] {
  const now = describeAssignment({ ...p, warnings: [] });
  if (p.no_change || !p.driver || !p.vehicle || !p.after_trip) return now;
  const until = p.vehicle.current_driver ? ` Until then ${p.vehicle.current_driver.name} keeps it.` : '';
  return [
    { tone: 'main', text: `${p.driver.name} takes over ${p.vehicle.plate} when ${p.after_trip.ref ?? 'its trip'} finishes.${until}` },
    ...now.filter((l) => l.tone === 'knock-on'),
  ];
}

/** The preview as sentences, main change first, then knock-on effects, then warnings. */
export function describeAssignment(p: AssignmentPreview): AssignmentLine[] {
  if (p.no_change) return [{ tone: 'main', text: 'Nothing changes.' }];
  const lines: AssignmentLine[] = [];
  for (const e of p.effects) {
    if (e.type === 'assign') lines.push({ tone: 'main', text: `${e.driver.name} will drive ${e.vehicle.plate}.` });
  }
  for (const e of p.effects) {
    if (e.type === 'vehicle_emptied') {
      lines.push({ tone: 'knock-on', text: `${e.vehicle.plate} will have no driver — ${e.previous_driver.name} moves off it.` });
    }
    if (e.type === 'driver_freed') {
      lines.push({ tone: 'knock-on', text: `${e.driver.name} will have no truck — taken off ${e.previous_vehicle.plate}.` });
    }
  }
  for (const w of p.warnings) {
    lines.push({
      tone: 'warning',
      text: `${w.driver.name} is on ${w.trip_ref ?? 'a trip'} right now — that trip keeps ${w.plate ?? 'its truck'}; this applies to new trips.`,
    });
  }
  return lines;
}

/**
 * GET /trips/:id/truck-change — "From which trip?" when a trip gets another truck: the driver's
 * trips just before it, newest first, that are still on the old truck.
 */
export interface TruckChangeTrips {
  plate: string | null;
  earlier: { id: string; ref_id: string | null; status: string; planned_start: string; route: string }[];
}

/** The choices, this trip first. `value` '' = this trip only; else the trip to start from. */
export function truckChangeChoices(ref: string | null, t: TruckChangeTrips, when: (iso: string) => string): { value: string; label: string; sub: string }[] {
  return [
    { value: '', label: `Only ${ref ?? 'this trip'}`, sub: t.earlier.length === 1 ? 'The trip before keeps its truck' : 'The trips before keep their truck' },
    ...t.earlier.map((e, i) => ({
      value: e.id,
      label: `From ${e.ref_id ?? 'the trip'} · ${when(e.planned_start)}`,
      sub: [e.route, e.status === 'Completed' ? 'finished' : e.status === 'Scheduled' ? 'not started' : 'running now', `changes ${i + 2} trips`].filter(Boolean).join(' · '),
    })),
  ];
}
