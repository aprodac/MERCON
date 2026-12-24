/**
 * Who to offer on step 3, and why — the web wizard's rules
 * (useCreateTripForm driverOptions / vehicleOptions):
 *  - drivers keep the server ranking's order and groups (rankDrivers), with its
 *    "why" chips; only a booking clash blocks a driver (the API refuses it too).
 *    Every other "can't take this trip" reason — too little rest, licence
 *    expired, off duty, truck in the workshop — asks "are you sure?" and can be
 *    booked anyway (TestFlight 2026-10-16 for rest; 2026-10-31 build 141:
 *    "should be able to assign driver anyway .. just give warning"); still
 *    running another trip only warns (owner decision 2026-10-03).
 *  - trucks follow the class compatibility rules (preferred / allowed); a truck
 *    on another trip warns, one in the workshop or out of service is blocked.
 */
import { DRIVER_GROUP_LABELS, normalizeTruckClass, truckClassOfVehicle, type DriverGroup } from '@mercon/shared-types';
import type { OperatorDriverOption, OperatorVehicleOption, RecommendedDriver, VehicleCompatibilityRule } from '../../../lib/operator';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'accent';
export interface FactChip {
  label: string;
  tone: ChipTone;
}

export interface DriverChoice {
  driver: OperatorDriverOption;
  group: DriverGroup;
  groupLabel: string;
  blocked: boolean;
  /** Unavailable only for too little rest. */
  resting: boolean;
  /** Unavailable for a reason other than a booking clash — pickable after a confirm naming it. */
  warnOnly: boolean;
  /** "Free", "On a trip", "Booked", "Resting", "Unavailable". */
  statusLabel: string;
  chips: FactChip[];
  rec?: RecommendedDriver;
}

const toneOf = (t?: string): ChipTone => (t === 'good' ? 'success' : t === 'warn' ? 'warning' : 'neutral');

/** "Sun 5 Oct 14:00" in the deployment timezone. */
export function fmtClash(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function driverChoices(
  drivers: OperatorDriverOption[],
  recommended: RecommendedDriver[],
  opts: { tz: string; origin?: string; destination?: string; keepId?: string },
): DriverChoice[] {
  const rank = new Map(recommended.map((r, i) => [r.driverId, i]));
  const recOf = new Map(recommended.map((r) => [r.driverId, r]));
  const bestLabel = opts.origin && opts.destination ? `Best for ${opts.origin} → ${opts.destination}` : DRIVER_GROUP_LABELS.best;
  // Each row's chip says why (rest, licence, booked…); the header no longer claims it is always rest.
  const unavailableLabel = `${DRIVER_GROUP_LABELS.unavailable} · tap to assign anyway (not if booked)`;

  return drivers
    .filter((d) => d.id && !`${d.first_name || ''} ${d.last_name || ''}`.toLowerCase().includes('audit'))
    .map((d): DriverChoice => {
      const rec = recOf.get(d.id);
      // Not ranked (the ranking didn't answer): offered, never blocked.
      const group: DriverGroup = rec?.group ?? 'other';
      const unavailable = group === 'unavailable';
      const openTrips = rec?.openTrips ?? [];
      const chips: FactChip[] = [];
      if (unavailable && rec?.unavailabilityReason) {
        // "Only 3 h rest before pickup (needs 6 h)" → "Rested 3 h of 6 h" — short enough to read in the list.
        const rest = rec.unavailabilityReason.match(/^Only ([\d.]+) h rest .*needs ([\d.]+) h/);
        chips.push({ label: rec.clashStart ? `Booked${rec.clashRef ? ` on ${rec.clashRef}` : ''} ${fmtClash(rec.clashStart, opts.tz)}` : rest ? `Rested ${rest[1]} h of ${rest[2]} h` : rec.unavailabilityReason, tone: 'warning' });
      }
      if (!unavailable && openTrips.length) {
        const first = openTrips[0];
        chips.push({
          label: `Still on ${first.ref ?? 'a trip'} (${first.leg === 2 ? 'Leg 2 returning' : first.leg === 1 ? 'Leg 1 going' : first.status === 'InTransit' ? 'In transit' : first.status})${openTrips.length > 1 ? ` +${openTrips.length - 1}` : ''}`,
          tone: 'warning',
        });
      }
      (rec?.reasons ?? []).forEach((r) => chips.push({ label: r.text, tone: toneOf(r.tone) }));
      const reason = rec?.unavailabilityReason || '';
      const resting = unavailable && reason.startsWith('Only');
      const clash = unavailable && (reason.startsWith('Already') || !!rec?.clashStart);
      const warnOnly = unavailable && !clash;
      return {
        driver: d,
        group,
        groupLabel: group === 'best' ? bestLabel : group === 'unavailable' ? unavailableLabel : DRIVER_GROUP_LABELS[group],
        blocked: clash && d.id !== opts.keepId,
        resting,
        warnOnly,
        statusLabel: unavailable ? (resting ? 'Resting' : reason.startsWith('Already') ? 'Booked' : 'Unavailable') : openTrips.length ? 'On a trip' : 'Free',
        chips,
        rec,
      };
    })
    .sort((a, b) => (rank.get(a.driver.id) ?? 1e6) - (rank.get(b.driver.id) ?? 1e6) || `${a.driver.first_name}`.localeCompare(`${b.driver.first_name}`));
}

/** Up to three drivers to offer straight away: the best matches, else the first free ranked ones. */
export function topPicks(choices: DriverChoice[]): { picks: DriverChoice[]; best: boolean } {
  const ranked = choices.filter((c) => c.rec && !c.blocked && !c.warnOnly);
  const best = ranked.filter((c) => c.group === 'best');
  return best.length ? { picks: best.slice(0, 3), best: true } : { picks: ranked.slice(0, 3), best: false };
}

export interface TruckChoice {
  vehicle: OperatorVehicleOption;
  cls: string;
  group: string;
  blocked: boolean;
  chips: FactChip[];
}

const GROUP_ORDER = ['Recommended', 'Preferred', 'Allowed alternatives', 'Other classes', 'Available trucks'];

export function truckChoices(
  vehicles: OperatorVehicleOption[],
  opts: {
    tripClass: string; rules: VehicleCompatibilityRule[]; usualTruckId?: string | null; driverName?: string; selectedId?: string;
    /** Trucks booked on another open trip in this trip's window, with that trip. */
    clashes?: Map<string, { ref: string | null; start: string }>;
    tz?: string;
  },
): TruckChoice[] {
  const want = normalizeTruckClass(opts.tripClass);
  const rule = opts.rules.find((r) => r.isActive !== false && normalizeTruckClass(r.serviceVehicleClassCode) === want && r.allowedVehicleClassCodes?.length);
  const allowed = new Set((rule?.allowedVehicleClassCodes ?? []).map((c) => normalizeTruckClass(c)));
  const preferred = new Set((rule?.preferredVehicleClassCodes ?? []).map((c) => normalizeTruckClass(c)));

  // With a rule, only trucks it allows are offered (plus the one already chosen); none allowed → show all.
  let list = rule ? vehicles.filter((v) => v.id === opts.selectedId || allowed.has(normalizeTruckClass(truckClassOfVehicle(v)))) : vehicles;
  const fallback = Boolean(rule) && list.length === 0;
  if (fallback) list = vehicles;
  // Every allowed truck busy (booked, on a trip, in the workshop): offer the rest under
  // "Other classes" rather than leave only "Assign later" (simulation test, 30 Nov).
  const pickable = (v: OperatorVehicleOption) =>
    (v.status || 'Available').toString().toLowerCase() === 'available' && !opts.clashes?.has(v.id);
  if (rule && !fallback && !list.some((v) => v.id !== opts.selectedId && pickable(v))) {
    list = [...list, ...vehicles.filter((v) => !list.includes(v))];
  }

  const out = list.map((v): TruckChoice => {
    const cls = truckClassOfVehicle(v);
    const norm = normalizeTruckClass(cls);
    const isUsual = Boolean(opts.usualTruckId && opts.usualTruckId === v.id);
    const fits = rule ? allowed.has(norm) : norm === want;
    let group: string;
    if (fallback) group = 'Available trucks';
    else if (isUsual && fits) group = 'Recommended';
    else if (rule ? preferred.has(norm) : norm === want) group = 'Preferred';
    else if (rule && allowed.has(norm)) group = 'Allowed alternatives';
    else group = 'Other classes';

    const status = (v.status || 'Available').toString();
    const free = status.toLowerCase() === 'available';
    const onTrip = status === 'OnTrip';
    const isSelected = v.id === opts.selectedId;
    const chips: FactChip[] = [];
    // Booked over the same hours: Create would be refused, so it can't be picked.
    const clash = opts.clashes?.get(v.id);
    if (clash) chips.push({ label: `Booked on ${clash.ref ?? 'another trip'} · ${opts.tz ? fmtClash(clash.start, opts.tz) : ''}`.replace(/ · $/, ''), tone: 'warning' });
    else if (onTrip && !isSelected) chips.push({ label: 'On another trip', tone: 'warning' });
    if (!free && !onTrip) chips.push({ label: status === 'Maintenance' ? 'In the workshop' : status === 'Inactive' ? 'Out of service' : status, tone: 'neutral' });
    if (isUsual) chips.push({ label: `Usual truck${opts.driverName ? ` for ${opts.driverName}` : ''}`, tone: 'success' });
    else if (group === 'Allowed alternatives') chips.push({ label: 'Allowed alternative', tone: 'neutral' });
    else if (group === 'Other classes' && opts.tripClass) chips.push({ label: `Not a ${opts.tripClass} truck`, tone: 'neutral' });
    return { vehicle: v, cls, group, blocked: (!free && !onTrip && !isSelected) || (!!clash && !isSelected), chips };
  });
  return out.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || (a.vehicle.plate_number || '').localeCompare(b.vehicle.plate_number || ''));
}

/** The group heading shown in the truck picker. */
export const truckGroupLabel = (group: string, tripClass: string) => (group === 'Preferred' ? `${tripClass} trucks` : group);
