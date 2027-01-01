import { logAuditEvent } from '../services/auditService';
import { countStepBackRemoved } from '../services/tripStepBack';
import { Request, Response } from 'express';
import { linkInlineImage } from '../services/inlineImages';
import { DISPATCH_RULES, kindAfterStopsEdit, TRIP_LOG_OPERATION, checkedStopTimes, leftBeforeArrived, dutyStopsShown, stopsWithoutTime, boardProgress, monthlyBoardTransit, monthlyTripShare, normalizeAssistantConfig, planStopsEdit, tripEnds, tripDutyCategory } from '@mercon/shared-types';
import { prisma } from '../db';
import { generateRefId } from '../utils/refId';
import { createDriverNotification, notifyOperatorsOfDelay } from './notificationController';
import { Prisma, TripStatus, StopType, DriverStatus, AssetStatus, AssignmentEntityType, DocStatus } from '@prisma/client';
import { logger } from '../utils/logger';
import { isValidTransition, completeTripAndInvoice, endTimeProblem, pullStopsBackToEnd, stopsAfterEndOf, stampStopTransition, releaseDriversIfFree, releaseVehiclesIfFree, type DelayDetection } from '../services/tripLifecycle';
import { findRateForLane, findPricingRuleForLane, findQuotationForLane } from '../services/rateLookup';
import { resolveLocation } from './locationController';
import { resolveVehicleLocation, resolveVehicleLocationsForTrips } from '../services/locationResolver';
import { parseOptionalFloat, getValidUuid } from '../utils/uuid';
import { buildSearchAnd } from '../utils/search';
import { getCompanyLegalName } from './settingsController';
import { completedOnCreateTimes, stampCompletedStops } from '../utils/completedOnCreate';
import { computeTripChargesTotal, calculateBackendTripFinancials, resolveDriverPayout, resolveInitialTripStatus, chargeDriverShare, sumDriverShares, splitCoDriverPayout } from '../utils/tripFinancials';
import { resolveMonth, toDayKey } from '../utils/tripBoard';
import { validateTripDrivers, TripDriverInput, validateTripSchedule, validateTripStops } from '../services/tripValidationService';
import { recordAssignmentEvent } from '../services/fleetDispatchService';
// Sends now, or on the trip's day for trips further out (a month plan isn't 30 alerts at once).
import { driverWasTold, notifyDriverAssigned } from '../services/driverPhone/assignmentNotice';
import { buildTripRouteTimeline, buildTripStops } from '../services/tripRouteTimeline';
import { parseFullTripStops } from '../services/legacyStopStringParser';
import { writeTripStops } from '../services/tripStopWriter';
import { pinTripStop, PinError } from '../services/locationPin';
import { whatsappService } from '../services/whatsappService';
import { getTripMediaPurge } from '../services/media/tripMediaRetention';
import { findSameDayTrips } from '../services/sameDayTrips';
import { findLeaveClash } from '../services/driverLeave';
import { isFeatureEnabled } from './settingsController';
import { blocksTripDelete, notifyCompletedTripsDeleted } from '../services/tripDeleteNotice';
import { PENDING_SEND_WHERE } from '../services/timesToCheck';
import { PlaceLogError, pastTimes, refuseWrongOrder } from '../services/tripLogPlace';
import { settleStopOrder } from '../services/stopOrder';
import { rehomeStopPhotos } from '../services/stopPhotos';
import { givenTTOf } from '../services/transitTimes';
import { Refused, checkOpen } from '../services/tripOpen';
import { setNumbersOf } from '../services/setNumbers';
import { deploymentTz, earlierOpenWhere, inWindowWhere, listWindow, OPEN_TRIP_STATUSES, tripDaySummary } from '../services/tripDays';

/** Fields the trip ledger search bar looks at. */
const TRIP_SEARCH_FIELDS = [
  'ref_id',
  'customer.name',
  'driver.first_name',
  'driver.last_name',
  'driver.ref_id',
  'vehicle.plate_number',
  'vehicle.ref_id',
  'subcontract.provider.name',
  'subcontract.driverName',
  'subcontract.vehiclePlate',
  'quotation.name',
  'stops[].location_name',
  'stops[].location_address',
  'stops[].location.code',
  'stops[].location.name',
  'stops[].location.city',
  'stops[].location.address',
];

const isUuid = (val: any): boolean =>
  typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const normaliseName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Resolves what coordinates a bulk-imported trip's origin/destination TEXT
 * ("Riyadh") should actually get, using the customer-scoped Location records.
 */
const resolveStopCoords = async (
  placeText: string,
  customerId: string
): Promise<{ lat: number | null; lng: number | null; address: string | null; name: string; locationId: string | null } | null> => {
  const rawText = placeText.trim();
  if (!rawText) return null;

  const strippedText = rawText.replace(/^(SHIPA|IMILE|JDL|AKS|GFS|RTL|HORIZON|ARKAN)\s+/i, '').trim();

  const locationMatch = await prisma.location.findFirst({
    where: {
      deletedAt: null,
      ...(customerId ? { customerId } : {}),
      OR: [
        { code: { equals: rawText, mode: 'insensitive' } },
        { name: { equals: rawText, mode: 'insensitive' } },
        { slug: { equals: rawText.toLowerCase(), mode: 'insensitive' } },
        { code: { equals: strippedText, mode: 'insensitive' } },
        { name: { equals: strippedText, mode: 'insensitive' } },
        { slug: { equals: strippedText.toLowerCase(), mode: 'insensitive' } },
        { name: { contains: strippedText, mode: 'insensitive' } },
      ],
    },
    orderBy: customerId ? [
      { customerId: customerId ? 'asc' : 'desc' },
      { createdAt: 'asc' }
    ] : undefined
  });

  if (locationMatch) {
    return {
      lat: locationMatch.lat,
      lng: locationMatch.lng,
      address: locationMatch.address || `${locationMatch.name}, ${locationMatch.city || 'Saudi Arabia'}`,
      name: locationMatch.name || rawText,
      locationId: locationMatch.id,
    };
  }

  return {
    lat: null,
    lng: null,
    address: `${rawText}, Saudi Arabia`,
    name: rawText,
    locationId: null,
  };
};

/**
 * Matches a bulk-imported "driver_name" cell against Driver.first_name/
 * last_name, without assuming how the sheet's name maps onto those two
 * columns. A strict "first word = first_name, rest = last_name" split
 * breaks the moment a driver record was itself entered with the whole name
 * in first_name (common for single-word names, or when Drivers were
 * onboarded from a sheet that never split them) -- exactly the case that
 * made every row of a real import fail even though the driver existed.
 * Tries, in order: the literal split, the full name against first_name
 * alone, and the full name against first_name+last_name concatenated.
 */
export function normalizeDriverName(rawName: string): string {
  if (!rawName) return '';
  let s = rawName
    .trim()
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ');

  const tokens = s.split(' ').map((t) => {
    if (['mohd', 'mhd', 'md', 'mohammed', 'mohammad', 'muhammed', 'muhammad'].includes(t)) {
      return 'muhammad';
    }
    return t;
  });

  return tokens.join(' ').trim();
}

const findDriverByFullName = async (rawName: string) => {
  if (!rawName || !rawName.trim()) return null;

  const rawClean = rawName.trim();
  const normalizedInput = normalizeDriverName(rawClean);
  const inputTokens = normalizedInput.split(' ').filter(Boolean);

  const activeDrivers = await prisma.driver.findMany({
    where: { deletedAt: null },
    select: { id: true, first_name: true, last_name: true, phone_primary: true },
  });

  if (activeDrivers.length === 0) return null;

  // Tier 1: Exact case-insensitive match on full concatenated name or first_name
  for (const d of activeDrivers) {
    const fn = (d.first_name || '').trim();
    const ln = (d.last_name || '').trim();
    const full = `${fn} ${ln}`.trim();

    if (full.toLowerCase() === rawClean.toLowerCase()) return d;
    if (fn.toLowerCase() === rawClean.toLowerCase() && !ln) return d;
  }

  // Tier 2: Normalized prefix match (e.g. MOHD IQBAL <-> MUHAMMAD IQBAL)
  for (const d of activeDrivers) {
    const fn = (d.first_name || '').trim();
    const ln = (d.last_name || '').trim();
    const normalizedDriverFull = normalizeDriverName(`${fn} ${ln}`);
    const normalizedDriverFirst = normalizeDriverName(fn);

    if (normalizedDriverFull === normalizedInput) return d;
    if (normalizedDriverFirst === normalizedInput) return d;
  }

  // Tier 3: Token set & substring matching for single or multi-word names
  const candidates: Array<{ driver: typeof activeDrivers[0]; score: number }> = [];

  for (const d of activeDrivers) {
    const fn = (d.first_name || '').trim();
    const ln = (d.last_name || '').trim();
    const driverFullNorm = normalizeDriverName(`${fn} ${ln}`);
    const driverTokens = driverFullNorm.split(' ').filter(Boolean);

    const matchedTokensCount = inputTokens.filter((it) =>
      driverTokens.some((dt) => dt === it || dt.includes(it) || it.includes(dt))
    ).length;

    if (matchedTokensCount > 0 && matchedTokensCount === inputTokens.length) {
      let score = matchedTokensCount * 10;
      if (normalizeDriverName(fn) === normalizedInput) score += 20;
      if (driverTokens.includes(inputTokens[0])) score += 5;
      candidates.push({ driver: d, score });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].driver;
  }

  // Tier 4: Loose Substring match on any driver token
  for (const d of activeDrivers) {
    const fn = (d.first_name || '').trim();
    const ln = (d.last_name || '').trim();
    const normFull = normalizeDriverName(`${fn} ${ln}`);
    if (normFull.includes(normalizedInput) || normalizedInput.includes(normFull)) {
      return d;
    }
  }

  return null;
};

export async function resolveTripId(idOrRef: string, tx: Prisma.TransactionClient | typeof prisma = prisma): Promise<string | null> {
  if (!idOrRef || typeof idOrRef !== 'string') return null;
  const trip = await tx.trip.findFirst({
    where: {
      OR: [
        ...(isUuid(idOrRef) ? [{ id: idOrRef }] : []),
        { ref_id: idOrRef },
        { ref_id: { equals: idOrRef, mode: 'insensitive' } },
      ],
      deletedAt: null,
    },
    select: { id: true },
  });
  return trip?.id || null;
}

/**
 * What a blocked assignment means, in words. The code stays in error.code (and
 * clients that matched on the old message still fall back to this text).
 */
const CONFLICT_TEXT: Record<string, string> = {
  CUSTOMER_NOT_FOUND: 'That customer no longer exists.',
  DRIVER_NOT_FOUND: 'That driver no longer exists.',
  VEHICLE_NOT_FOUND: 'That truck no longer exists.',
  DRIVER_UNAVAILABLE: 'That driver is on another trip right now. Pick a free driver.',
  NEW_DRIVER_UNAVAILABLE: 'That driver is on another trip right now. Pick a free driver.',
  VEHICLE_UNAVAILABLE: 'That truck is on another trip right now. Pick a free truck.',
  VEHICLE_ON_MAINTENANCE: 'That truck is in the workshop on the trip date. Pick another truck or change the date.',
  TRIP_OR_DRIVER_NOT_FOUND: 'This trip has no driver yet. Use Assign instead.',
};
const conflictError = (code: string) => ({ success: false, error: { code, message: CONFLICT_TEXT[code] ?? code } });


const TRIP_STATUSES = new Set<string>(Object.values(TripStatus));
/** The valid TripStatus values in a ?status= filter ("A,B" or repeated); unknown ones are ignored. */
function tripStatusesOf(raw: unknown): TripStatus[] {
  const parts = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => String(v ?? '').split(','));
  return parts.map((v) => v.trim()).filter((v): v is TripStatus => TRIP_STATUSES.has(v));
}

/**
 * A Delayed trip that hasn't started ("Starting late"): no stop reached, and either the
 * driver never started it or it has stops. Prisma twin of `isLateToStart` in
 * @mercon/shared-types — keep the two in sync.
 */
const lateToStartWhere: Prisma.TripWhereInput = {
  status: TripStatus.Delayed,
  stops: { none: { OR: [{ actual_arrival: { not: null } }, { actual_departure: { not: null } }] } },
  OR: [
    { actual_start: null, OR: [{ driver_workflow_state: null }, { driver_workflow_state: 'ASSIGNED' }] },
    { stops: { some: {} } },
  ],
};

/**
 * The ?status= filter as a where clause. Besides TripStatus values it takes the two
 * halves of Delayed the apps show apart: `StartingLate` (not started yet) and
 * `LateOnRoad` (on the road, late) — so "Not started" / "On the road" filters on the
 * web match the operator app (owner, 31 Oct: web showed late-to-start trips as on the road).
 * Nothing valid asked for gives an empty `in` (no trips), as before.
 */
function tripStatusWhere(raw: unknown): Prisma.TripWhereInput {
  const parts = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => String(v ?? '').split(',')).map((v) => v.trim());
  const statuses = tripStatusesOf(parts.join(','));
  const startingLate = parts.includes('StartingLate') && !statuses.includes(TripStatus.Delayed);
  const lateOnRoad = parts.includes('LateOnRoad') && !statuses.includes(TripStatus.Delayed);
  if (!startingLate && !lateOnRoad) return { status: statuses.length === 1 ? statuses[0] : { in: statuses } };
  const or: Prisma.TripWhereInput[] = [];
  if (statuses.length) or.push({ status: { in: statuses } });
  if (startingLate && lateOnRoad) or.push({ status: TripStatus.Delayed });
  else if (startingLate) or.push(lateToStartWhere);
  else or.push({ status: TripStatus.Delayed, NOT: lateToStartWhere });
  return or.length === 1 ? or[0] : { OR: or };
}
export const getTrips = async (req: Request, res: Response) => {
  try {
    const { status, driver_id, vehicle_id, customer_id, rate_card_id, search, date_filter, start_date, end_date, page = '1', per_page = '20' } = req.query;

    const pageNumber = parseInt(page as string);
    const limit = parseInt(per_page as string);
    const skip = (pageNumber - 1) * limit;
    const isLite = req.query.lite === 'true';

    const whereClause: Prisma.TripWhereInput = { deletedAt: null };
    // Unknown statuses are dropped rather than failing the whole list: an
    // app build asked for "Emergency" (not a TripStatus) and got no trips at all.
    // StartingLate / LateOnRoad split Delayed (tripStatusWhere); added to AND below,
    // after the date window and search have set theirs.
    const statusWhere = status ? tripStatusWhere(status) : null;
    if (driver_id) whereClause.driverId = driver_id as string;
    if (vehicle_id) whereClause.vehicleId = vehicle_id as string;
    const customerFilter = (customer_id || req.query.customerId) as string | undefined;
    // One customer, or several comma-separated (operator app: "select 2 companies and see
    // combined trips", TestFlight 8 Nov).
    if (customerFilter) {
      const ids = String(customerFilter).split(',').map((x) => x.trim()).filter(Boolean);
      whereClause.customerId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (rate_card_id || req.query.pricing_rule_id || req.query.quotation_id) whereClause.quotationId = ((req.query.quotation_id || req.query.pricing_rule_id || rate_card_id) as string);
    const searchAnd = buildSearchAnd(search, TRIP_SEARCH_FIELDS) as Prisma.TripWhereInput[];

    // Days are the office's days (Settings timezone), not the server's: on a UTC server "Today" ran
    // 03:00 to 03:00, so a 01:00 trip was listed under the day before.
    const tz = await deploymentTz();
    const window = listWindow({ date_filter, start_date, end_date }, tz);
    const windowWhere = inWindowWhere(window);
    // `earlier_open=true`: the unfinished trips from before the window instead of the window's own.
    const earlierWhere = window.start ? earlierOpenWhere(window.start) : null;
    let dateWhere = windowWhere;
    if (req.query.earlier_open === 'true' && earlierWhere) dateWhere = earlierWhere;
    // include_open: trips that aren't finished, whatever their date (operator app's fleet counts).
    else if (windowWhere && req.query.include_open === 'true') dateWhere = { OR: [windowWhere, { status: { in: OPEN_TRIP_STATUSES } }] };

    // Finished on or after this time — a late trip completed today counts as
    // done today, whatever day it was planned for (start_date filters on the plan).
    const endedSince = typeof req.query.ended_since === 'string' ? new Date(req.query.ended_since) : null;
    if (endedSince && !isNaN(endedSince.getTime())) {
      whereClause.actual_end = { gte: endedSince };
    }

    // Search conditions live in AND alongside the date window — one entry per
    // typed word, so every word has to match something on the trip.
    // Everything but the dates and the status: what the cards and the day headings count within.
    const scopeWhere: Prisma.TripWhereInput = { ...whereClause, AND: searchAnd };
    whereClause.AND = [...(dateWhere ? [dateWhere] : []), ...searchAnd, ...(statusWhere ? [statusWhere] : [])];

    // `unbilled=true`: only trips not on an invoice yet — the rule of /invoices/unbilled-trips —
    // plus, with `invoice_id`, the ones already on that draft. The operator app's New invoice
    // asked for the newest 200 completed trips and filtered on the phone, so a customer with
    // more (or whose newest 200 were billed) lost trips silently (simulation test, 30 Nov).
    if (req.query.unbilled === 'true') {
      const draftId = typeof req.query.invoice_id === 'string' && isUuid(req.query.invoice_id) ? req.query.invoice_id : null;
      whereClause.AND = [
        ...(Array.isArray(whereClause.AND) ? whereClause.AND : whereClause.AND ? [whereClause.AND] : []),
        {
          OR: [
            { invoiceId: null, invoiceLines: { none: { invoice: { status: { not: 'Void' } } } } },
            ...(draftId ? [{ invoiceId: draftId }] : []),
          ],
        },
      ];
    }

    const [trips, total] = await Promise.all([
      prisma.trip.findMany({
        where: whereClause,
        skip,
        take: limit,
        // sort=day: by the trip's date, newest day first (the web list groups by day).
        orderBy: req.query.sort === 'day' ? [{ planned_start: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'asc' }] : [{ createdAt: 'desc' }],
        include: {
          driver: {
            select: {
              id: true,
              ref_id: true,
              first_name: true,
              last_name: true,
              status: true,
              avatar_url: true,
              phone_primary: true,
              deletedAt: true,
            }
          },
          coDriver: {
            select: {
              id: true,
              ref_id: true,
              first_name: true,
              last_name: true,
              deletedAt: true,
            }
          },
          vehicle: {
            select: {
              id: true,
              ref_id: true,
              plate_number: true,
              last_lat: true,
              last_lng: true,
              last_speed_kph: true,
              last_heading: true,
              last_status: true,
              last_seen_at: true,
              icces_device_id: true,
              deletedAt: true,
            }
          },
          customer: {
            select: {
              id: true,
              name: true,
              // Logos are stored inline (base64, ~100 KB each) — repeated on every
              // row they made 100 trips ~7 MB. `lite=true` callers don't show them.
              logo_url: !isLite,
            }
          },
          quotation: {
            select: {
              id: true,
              name: true,
              rate: true,
              // Monthly / Extra and the truck size as tags on the trip cards (UI/UX plan rule 6).
              pricing_basis: true,
              vehicle_class: true,
            }
          },
          financials: { select: { quotation_pricing_basis: true, quotation_vehicle_class: true } },
          subcontract: {
            select: {
              id: true,
              driverName: true,
              driverPhone: true,
              vehiclePlate: true,
              vehicleType: true,
              cost: true,
              provider: {
                select: {
                  id: true,
                  name: true,
                }
              }
            }
          },
          stops: {
            where: { deletedAt: null },
            orderBy: { stop_sequence: 'asc' },
            select: {
              id: true,
              tripId: true,
              stop_sequence: true,
              stop_type: true,
              leg_index: true,
              location_lat: true,
              location_lng: true,
              location_name: true,
              location_address: true,
              locationId: true,
              planned_arrival: true,
              actual_arrival: true,
              actual_departure: true,
              delay_reason: true,
              location: {
                select: {
                  id: true,
                  name: true,
                  address: true,
                  lat: true,
                  lng: true,
                  code: true,
                }
              }
            }
          },
          charges: true,
        }
      }),
      prisma.trip.count({ where: whereClause })
    ]);

    // Map quotation to rateCard for backward compatibility with frontend, and attach resolved_location for vehicle
    let vehicleLocationsMap = new Map();
    try {
      vehicleLocationsMap = await resolveVehicleLocationsForTrips(trips, prisma);
    } catch (e) {
      logger.warn({ err: e }, 'Failed to batch resolve vehicle locations for trips');
    }

    // The number each monthly trip's WhatsApp message carries (web share from the trips list).
    const setNos = isLite ? new Map<string, number>() : await setNumbersOf(trips.map((t) => t.id));

    const mappedTrips = trips.map((t) => {
      const resolvedLocation = t.vehicle ? (vehicleLocationsMap.get(t.id) || null) : null;
      // Inline logos / driver photos (up to MBs each) go out as cacheable links.
      linkInlineImage(t.customer as any, 'customer');
      linkInlineImage(t.driver as any, 'driver');
      return {
        ...t,
        set_no: setNos.get(t.id) ?? null,
        vehicle: t.vehicle
          ? {
              ...t.vehicle,
              resolved_location: resolvedLocation,
            }
          : null,
        rateCard: (t as any).quotation
          ? {
              id: (t as any).quotation.id,
              name: (t as any).quotation.name,
              base_price: Number((t as any).quotation.rate),
            }
          : null,
      };
    });

    res.json({
      success: true,
      data: mappedTrips,
      meta: {
        page: pageNumber,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
        ...(req.query.day_summary === 'true' ? await tripDaySummary(scopeWhere, { window: windowWhere, earlier: earlierWhere }, trips, tz) : {}),
      }
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to fetch trips');
    res.status(500).json({
      success: false,
      error: {
        code: 'SERVER_ERROR',
        message: 'Failed to fetch trips',
        requestId: (req as any).id,
      }
    });
  }
};

/** The trip's "Undo driver's step" history, newest first (audit log TRIP_STEPPED_BACK). */
async function tripStepBacks(tripId: string) {
  try {
    const rows = await prisma.auditLog.findMany({
      where: { entityType: 'Trip', entityId: tripId, action: 'TRIP_STEPPED_BACK' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, createdAt: true, metadata: true, user: { select: { name: true, username: true } } },
    });
    const undoneIds = new Set((await prisma.auditLog.findMany({
      where: { entityType: 'Trip', entityId: tripId, action: 'TRIP_STEP_BACK_UNDONE' },
      select: { metadata: true },
    })).map((u) => String((u.metadata as any)?.step_back_id ?? '')));
    return Promise.all(rows.map(async (r, i) => {
      const m = (r.metadata ?? {}) as any;
      const removedAt: string | null = m.photos?.removed_at ?? null;
      const undone = undoneIds.has(r.id);
      return {
        at: r.createdAt.toISOString(),
        undone,
        // Only the latest, still in place, and recorded with what to put back (older ones weren't).
        can_undo: i === 0 && !undone && !!m.undo,
        by: r.user?.name || r.user?.username || null,
        from: m.from?.label ?? null,
        to: m.to?.label ?? null,
        photos: m.photos ? {
          choice: m.photos.choice ?? 'keep',
          count: Number(m.photos.count) || 0,
          moved_to: m.photos.moved_to ?? null,
          removed_at: removedAt,
          // Still removed (0 once restored) — the "Restore" button shows while > 0.
          restorable: removedAt ? await countStepBackRemoved(tripId, removedAt) : 0,
        } : null,
      };
    }));
  } catch {
    return [];
  }
}

export const getTripById = async (req: Request, res: Response) => {
  try {
    const idOrRef = (req.params.id as string || '').trim();
    if (!idOrRef || idOrRef === 'undefined' || idOrRef === 'null') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    const whereClause: Prisma.TripWhereInput = {
      OR: [
        ...(isUuid(idOrRef) ? [{ id: idOrRef }] : []),
        { ref_id: idOrRef },
        { ref_id: { equals: idOrRef, mode: 'insensitive' } },
      ],
      deletedAt: null,
    };

    let trip: any = null;
    try {
      trip = await prisma.trip.findFirst({
        where: whereClause,
        include: {
          financials: true,
          driver: true,
          coDriver: true,
          vehicle: true,
          customer: true,
          quotation: { include: { customer: true, stops: { include: { location: true } } } },
          subcontract: { include: { provider: true } },
          assignmentEvents: {
            orderBy: { changedAt: 'desc' },
          },
          charges: true,
          stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, include: { location: true } }
        }
      });
    } catch (err: any) {
      logger.warn({ err }, 'Failed to fetch trip with assignmentEvents in getTripById, falling back without assignmentEvents');
      trip = await prisma.trip.findFirst({
        where: whereClause,
        include: {
          financials: true,
          driver: true,
          coDriver: true,
          vehicle: true,
          customer: true,
          quotation: { include: { customer: true, stops: { include: { location: true } } } },
          subcontract: { include: { provider: true } },
          charges: true,
          stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, include: { location: true } }
        }
      });
      if (trip) {
        trip.assignmentEvents = [];
      }
    }

    if (!trip) {
      // Deleted (not just mistyped): say so, so screens don't offer a pointless Retry
      // (TestFlight feedback: opening a deleted trip's alert showed Retry).
      const deleted = await prisma.trip.findFirst({
        where: { ...whereClause, deletedAt: { not: null } },
        select: { ref_id: true, deletedAt: true },
      });
      if (deleted) {
        return res.status(404).json({ success: false, error: { code: 'TRIP_DELETED', message: `${deleted.ref_id ?? 'This trip'} was deleted on ${deleted.deletedAt!.toISOString().slice(0, 10)}.` } });
      }
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    // Map quotation to rateCard for backward compatibility with frontend
    const mappedRateCard = (trip as any).quotation ? {
      id: (trip as any).quotation.id,
      name: (trip as any).quotation.name,
      route_origin: (trip as any).quotation.stops?.[0]?.location_name || (trip as any).quotation.stops?.[0]?.location?.name || '',
      route_destination: (trip as any).quotation.stops?.[(trip as any).quotation.stops.length - 1]?.location_name || (trip as any).quotation.stops?.[(trip as any).quotation.stops.length - 1]?.location?.name || '',
      base_price: Number((trip as any).quotation.rate),
      currency: (trip as any).quotation.currency,
      vehicle_type: (trip as any).quotation.vehicle_class,
      rate_category: (trip as any).quotation.line_type,
      operation_type: (trip as any).quotation.operation_type || (trip as any).quotation.billing_type,
      billing_type: (trip as any).quotation.operation_type || (trip as any).quotation.billing_type,
      driver_payout: (trip as any).quotation.driver_payout ? Number((trip as any).quotation.driver_payout) : null
    } : null;

    let resolvedLocation = null;
    if (trip.vehicle) {
      try {
        resolvedLocation = await resolveVehicleLocation(trip.vehicle, prisma);
      } catch (e) {
        logger.warn({ err: e }, 'Failed to resolve vehicle location in getTripById');
      }
    }

    const fin = calculateBackendTripFinancials(trip as any);

    // Costs recorded against this trip in Expenses (fuel, tolls) come off its margin
    const tripExpenses = await prisma.expense.findMany({
      where: { tripId: trip.id, deletedAt: null },
      select: { id: true, ref_id: true, category: true, amount: true, vat_amount: true, status: true, expense_date: true, payee: true },
      orderBy: { expense_date: 'asc' },
    });
    // The cost is net of reclaimable VAT
    const tripExpensesTotal = Math.round(tripExpenses.reduce((sum, e) => sum + Number(e.amount) - Number(e.vat_amount), 0) * 100) / 100;
    const netMargin = Math.round((fin.balanceMargin - tripExpensesTotal) * 100) / 100;

    const stopIds = (trip.stops || []).map((s: any) => s.id).filter(isUuid);
    const validUuidEntityIds = Array.from(new Set([trip.id, ...stopIds].filter(isUuid)));

    const tripDocuments = await prisma.document.findMany({
      where: {
        OR: [
          { entity_id: { in: validUuidEntityIds } },
          { entity_type: 'Trip', entity_id: trip.id },
          { entity_type: 'TripStop', entity_id: { in: stopIds } },
        ],
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    // Photos/videos the 60-day retention job removed — shown as a notice.
    const mediaPurged = await getTripMediaPurge(trip.id, stopIds);

    // Who made the trip, for the activity log (TestFlight 25 Dec: "Show who created trip").
    const creator = trip.created_by
      ? await prisma.user.findUnique({ where: { id: trip.created_by }, select: { name: true, username: true } })
      : null;

    const tripData = {
      ...trip,
      created_by_name: creator ? creator.name || creator.username : null,
      set_no: (await setNumbersOf([trip.id])).get(trip.id) ?? null,
      documents: tripDocuments,
      media_purged: mediaPurged,
      paid_amount: fin.paidAmount,
      balance_due: fin.balanceDue,
      total_amount: fin.totalCustomerBilling,
      charges_total: fin.chargesTotal,
      primary_driver_payout: fin.primaryDriverPayout,
      co_driver_payout: fin.coDriverPayout,
      total_driver_payout: fin.totalDriverPayout,
      driver_payout: fin.primaryDriverPayout,
      driver_charge: fin.primaryDriverPayout,
      balance_margin: fin.balanceMargin,
      margin_percent: fin.marginPercent,
      trip_expenses: tripExpenses,
      trip_expenses_total: tripExpensesTotal,
      // Margin after driver pay and the trip's own expenses
      net_margin: netMargin,
      net_margin_percent: fin.totalCustomerBilling > 0 ? Number(((netMargin / fin.totalCustomerBilling) * 100).toFixed(1)) : 0,
      vehicle: trip.vehicle
        ? {
            ...trip.vehicle,
            resolved_location: resolvedLocation,
          }
        : null,
      rateCard: mappedRateCard,
      route_timeline: buildTripRouteTimeline(trip as any),
      // When the office took the trip back a step (services/tripStepBack): who, when, from → to.
      step_backs: await tripStepBacks(trip.id),
      // The customer's saved TT per leg, for a leg whose stops have no planned times (shared-types tripTransit).
      given_tt_min: await givenTTOf(trip as any),
    };

    res.json({ success: true, data: tripData });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to fetch trip by id');
    res.status(500).json({
      success: false,
      error: {
        code: 'SERVER_ERROR',
        message: 'Failed to fetch trip',
        requestId: (req as any).id,
      }
    });
  }
};

/**
 * POST /trips/same-day-check — before Create Trip saves: which of the new
 * trips' drivers already have a trip that day. Body: { trips: [{ driver_id,
 * co_driver_id?, planned_start }] }. The form warns and may still book; the
 * later trip then waits for the earlier one (services/sameDayTrips).
 */
export const sameDayCheck = async (req: Request, res: Response) => {
  try {
    const trips = Array.isArray(req.body?.trips) ? req.body.trips.slice(0, 400) : [];
    const items = trips.map((t: any) => ({
      driverIds: [t?.driver_id, t?.co_driver_id].filter((id: unknown): id is string => typeof id === 'string' && isUuid(id)),
      plannedStart: typeof t?.planned_start === 'string' ? t.planned_start : '',
    }));
    res.json({ success: true, data: await findSameDayTrips(items) });
  } catch (error: any) {
    logger.error({ err: error }, 'sameDayCheck error');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not check the driver’s day' } });
  }
};

export const createTrip = async (req: Request, res: Response) => {
  try {
    const {
      customer_id,
      driver_id,
      co_driver_id,
      vehicle_id,
      planned_start,
      planned_end,
      set_day,
      billing_amount,
      trip_charges,
      co_driver_payout,
      stops,
      rate_card_id,
      vehicle_type,
      rate_category,
      billing_type,
      status: requestedStatus,
      dispatch_now,
      is_third_party,
      third_party_provider_id,
      third_party_driver_name,
      third_party_driver_phone,
      third_party_vehicle_plate,
      third_party_vehicle_type,
      third_party_cost,
      charges,
      awb_number,
    } = req.body;

    const createdBy = isUuid((req as any).user?.id) ? (req as any).user.id : null;
    const parsedPlannedStart = (planned_start && !isNaN(Date.parse(planned_start)))
      ? new Date(planned_start)
      : null;
    const parsedPlannedEnd = (planned_end && !isNaN(Date.parse(planned_end)))
      ? new Date(planned_end)
      : null;

    // Validate schedule invariant: planned_start < planned_end and stop chronology
    const scheduleValidation = validateTripSchedule(parsedPlannedStart, parsedPlannedEnd, stops);
    if (!scheduleValidation.isValid) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: scheduleValidation.error || 'Drop-off date and time must be strictly later than start date and time',
        },
      });
    }

    if (stops && Array.isArray(stops) && stops.length > 0) {
      const stopValidation = validateTripStops(stops);
      if (!stopValidation.isValid) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: stopValidation.error || 'Invalid trip stops configuration.',
          },
        });
      }
    }

    // Determine target status:
    // If explicitly requested as 'Dispatched' or dispatch_now is true (and both driver+vehicle present):
    //   Sets status = TripStatus.Dispatched, claims driver & vehicle to OnTrip.
    // Otherwise:
    //   Creates in TripStatus.Draft (Scheduled). Driver/vehicle assignments are recorded on the trip manifest
    //   without locking driver/vehicle to OnTrip until actively dispatched.
    const isDispatchingNow = false;
    let targetStatus = requestedStatus || TripStatus.Scheduled;
    targetStatus = resolveInitialTripStatus(targetStatus, requestedStatus, parsedPlannedStart);

    // No double booking — the same rule as bulk import.
    if (!is_third_party && !(req as any).allowScheduleClash && !CLASH_IGNORED_STATUSES.includes(targetStatus)) {
      const clash = await findScheduleClash({
        tripId: null,
        start: parsedPlannedStart,
        end: parsedPlannedEnd,
        driverIds: [driver_id, co_driver_id].filter((x): x is string => typeof x === 'string' && isUuid(x)),
        vehicleId: typeof vehicle_id === 'string' && isUuid(vehicle_id) ? vehicle_id : null,
        bufferHours: 0,
      });
      if (clash) {
        return res.status(409).json({ success: false, error: { code: 'SCHEDULE_CLASH', message: clash.message, details: clash } });
      }
    }
    // A driver on approved leave can't be booked (module driver-leave; never skipped).
    if (!is_third_party && !CLASH_IGNORED_STATUSES.includes(targetStatus)) {
      const leave = await findLeaveClash({ driverIds: [driver_id, co_driver_id].filter((x) => typeof x === 'string' && isUuid(x)), start: parsedPlannedStart, end: parsedPlannedEnd });
      if (leave) return res.status(409).json({ success: false, error: { code: 'DRIVER_ON_LEAVE', message: leave.message, details: leave } });
    }

    const carrierName = await getCompanyLegalName();


    let trip;
    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      attempts++;
      try {
        const ref_id = await generateRefId('TRP', () =>
          prisma.trip.findMany({ select: { ref_id: true } }), { keepDeletedNumbers: true });

        trip = await prisma.$transaction(async (tx) => {
          const customer = await tx.customer.findFirst({ where: { id: customer_id, deletedAt: null } });
          if (!customer) {
            throw new Error('CUSTOMER_NOT_FOUND');
          }

          // Driver and vehicle are optional — dispatchers can create the trip
          // now and assign either later via dispatchTrip.
          if (driver_id) {
            const driver = await tx.driver.findFirst({ where: { id: driver_id, deletedAt: null } });
            if (!driver) {
              throw new Error('DRIVER_NOT_FOUND');
            }

            // Only claim the driver to OnTrip if we are actively dispatching right now
            if (isDispatchingNow) {
              const driverClaim = await tx.driver.updateMany({
                where: { id: driver_id, status: 'Available' },
                data: { status: 'OnTrip' },
              });
              if (driverClaim.count === 0) {
                throw new Error('DRIVER_UNAVAILABLE');
              }
            }
          }

          if (vehicle_id) {
            const vehicle = await tx.vehicle.findFirst({ where: { id: vehicle_id, deletedAt: null } });
            if (!vehicle) {
              throw new Error('VEHICLE_NOT_FOUND');
            }

            // Block the trip if the vehicle has maintenance scheduled on the planned trip date
            if (parsedPlannedStart) {
              const maintenanceConflict = await tx.maintenanceRecord.findFirst({
                where: {
                  vehicleId: vehicle_id,
                  deletedAt: null,
                  status: { in: ['Scheduled', 'In_Progress', 'In Progress'] },
                  start_date: { lte: parsedPlannedStart },
                  OR: [
                    { end_date: null },
                    { end_date: { gte: parsedPlannedStart } },
                  ],
                },
                select: { start_date: true, end_date: true, workshop_name: true },
              });
              if (maintenanceConflict) {
                throw new Error('VEHICLE_ON_MAINTENANCE');
              }
            }

            // Only claim the vehicle to OnTrip if we are actively dispatching right now
            if (isDispatchingNow) {
              const vehicleClaim = await tx.vehicle.updateMany({
                where: { id: vehicle_id, status: 'Available' },
                data: { status: 'OnTrip' },
              });
              if (vehicleClaim.count === 0) {
                throw new Error('VEHICLE_UNAVAILABLE');
              }
            }
          }

          const stopWriterResult = await writeTripStops(tx, {
            customerId: customer_id,
            createdBy,
            stops: Array.isArray(stops) ? stops : [],
            plannedStart: parsedPlannedStart,
            plannedEnd: parsedPlannedEnd,
            rateCategory: rate_category || null,
          });

          const {
            stopsToCreate,
            originLocationId,
            destinationLocationId,
            normalizedRateCategory,
          } = stopWriterResult;

          const targetQuotationId = req.body.quotation_id || req.body.pricing_rule_id || rate_card_id;
          let appliedQuotation = null;
          if (targetQuotationId) {
            appliedQuotation = await tx.quotation.findFirst({
              where: { id: targetQuotationId, customerId: customer_id, deletedAt: null },
            });
            if (!appliedQuotation) {
              throw new Error('CROSS_CUSTOMER_QUOTATION_MISMATCH: Quotation belongs to a different customer.');
            }
          }

          if (!appliedQuotation) {
            const { quotation } = await findQuotationForLane(tx, {
              customerId: customer_id,
              originLocationId,
              destinationLocationId,
              ...(vehicle_type !== undefined ? { vehicleType: vehicle_type } : {}),
              ...(normalizedRateCategory !== null ? { lineType: normalizedRateCategory } : {}),
              ...(billing_type !== undefined ? { billingType: billing_type } : {}),
              // Every stop must match (outbound + return), not just the lane.
              stops: stopsToCreate as any,
            });
            appliedQuotation = quotation;
          }

          const finalVehicleType = vehicle_type !== undefined ? vehicle_type : (appliedQuotation?.source_vehicle_label ?? appliedQuotation?.vehicle_class ?? null);
          const finalRateCategory = normalizedRateCategory || (appliedQuotation?.line_type ?? null);
          const finalBillingType = billing_type !== undefined ? billing_type : (appliedQuotation?.billing_type ?? null);

          let defaultBilling: number | null = null;
          if (billing_amount !== undefined && billing_amount !== null && !isNaN(Number(billing_amount))) {
            defaultBilling = Number(billing_amount);
          } else if (appliedQuotation) {
            const isMonthlyCard = (appliedQuotation.billing_type || '').toLowerCase().includes('monthly') || (appliedQuotation.line_type || '').toLowerCase().includes('monthly');
            defaultBilling = isMonthlyCard ? monthlyTripShare(appliedQuotation.rate as any, appliedQuotation as any) : Number(appliedQuotation.rate);
          }

          const rawTripCharges = trip_charges ?? req.body.driver_payout ?? req.body.driver_charge;
          const totalPayout = (rawTripCharges !== undefined && rawTripCharges !== null && !isNaN(Number(rawTripCharges)))
            ? Number(rawTripCharges)
            : (appliedQuotation?.driver_payout ? Number(appliedQuotation.driver_payout) : 0);

          const { driverPayout: finalDriverPayout, coDriverPayout: finalCoDriverPayout } = splitCoDriverPayout({
            totalPayout,
            hasCoDriver: Boolean(co_driver_id),
            explicitCoDriverPayout: co_driver_payout,
          });

          const updateQuotationPayout = req.body.update_quotation_driver_payout === true || req.body.update_quotation_payout === true;
          if (updateQuotationPayout && appliedQuotation) {
            const oldPayout = appliedQuotation.driver_payout != null ? Number(appliedQuotation.driver_payout) : null;
            if (oldPayout !== totalPayout) {
              await tx.quotation.update({
                where: { id: appliedQuotation.id },
                data: { driver_payout: totalPayout, updated_by: createdBy },
              });

              try {
                const userObj = createdBy ? await tx.user.findFirst({ where: { id: createdBy }, select: { name: true, username: true } }) : null;
                const userName = userObj ? (userObj.name || userObj.username) : ((req as any).user?.name || (req as any).user?.username || null);

                await tx.quotationHistory.create({
                  data: {
                    quotationId: appliedQuotation.id,
                    old_driver_payout: oldPayout,
                    new_driver_payout: totalPayout,
                    changed_by: userName,
                    changed_by_user_id: createdBy,
                    changed_by_name: userName,
                    reason: req.body.change_reason || 'Updated driver payout during trip creation',
                    source: 'TRIP_CREATION',
                  },
                });
              } catch (hErr) {
                logger.warn({ err: hErr }, 'Failed to record quotation history for driver payout update during trip creation');
              }
            }
          }

          const newCharges = (Array.isArray(charges) ? charges : []).map((c: any) => {
            const amount = Number(c.amount ?? c.rate ?? 0);
            // Only our own drivers get a share; a hired truck is paid through its subcontract.
            return { c, amount, driver_share: is_third_party === true ? 0 : chargeDriverShare(amount, c.driver_share) };
          });
          // The driver's part of the extras goes into his pay for this trip (as when added later).
          const payoutWithShares = Math.round((Number(finalDriverPayout ?? 0) + sumDriverShares(newCharges)) * 100) / 100;

          return tx.trip.create({
            data: {
              ref_id,
              ...(awb_number ? { awb_number: String(awb_number).trim() } : {}),
              customerId: customer_id,
              // Customer-app check switched off (feature trips:customer-app): new trips use the normal driver flow.
              driver_workflow: (await isFeatureEnabled('trips:customer-app')) ? customer.driver_workflow || 'NATIVE' : 'NATIVE',
              ...(driver_id ? { driverId: driver_id } : {}),
              ...(co_driver_id ? { co_driver_id: co_driver_id } : {}),
              ...(vehicle_id ? { vehicleId: vehicle_id } : {}),
              co_driver_payout: finalCoDriverPayout,
              planned_start: parsedPlannedStart,
              planned_end: parsedPlannedEnd,
              ...(typeof set_day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(set_day) ? { set_day: new Date(`${set_day}T00:00:00Z`) } : {}),
              status: targetStatus,
              ...(completedOnCreateTimes(targetStatus, parsedPlannedStart, parsedPlannedEnd) ?? {}),
              carrier_name: carrierName,
              ...(createdBy ? { created_by: createdBy } : {}),
              financials: {
                create: {
                  quotationId: appliedQuotation ? appliedQuotation.id : null,
                  quotation_line_type: appliedQuotation ? (appliedQuotation.line_type || null) : (finalRateCategory || null),
                  quotation_operation_type: appliedQuotation ? (appliedQuotation.operation_type || appliedQuotation.billing_type || null) : (finalBillingType || null),
                  quotation_pricing_basis: appliedQuotation ? (appliedQuotation.pricing_basis || null) : null,
                  applied_rate: appliedQuotation ? (appliedQuotation.rate != null ? Number(appliedQuotation.rate) : null) : (defaultBilling != null ? defaultBilling : null),
                  quotation_vehicle_class: appliedQuotation ? (appliedQuotation.vehicle_class || null) : null,
                  quotation_source_vehicle_label: appliedQuotation ? (appliedQuotation.source_vehicle_label || null) : (finalVehicleType || null),
                },
              },
              ...(appliedQuotation ? {
                quotationId: appliedQuotation.id,
              } : {}),
              ...(finalVehicleType !== null ? { vehicle_type: finalVehicleType } : {}),
              ...(finalRateCategory !== null ? { rate_category: finalRateCategory } : {}),
              ...(finalBillingType !== null ? { operation_type: finalBillingType } : {}),
              ...(defaultBilling !== null ? { billing_amount: defaultBilling } : {}),
              driver_payout: payoutWithShares,
              is_third_party: is_third_party === true,
              ...(is_third_party ? {
                subcontract: {
                  create: {
                    providerId: third_party_provider_id || null,
                    driverName: third_party_driver_name || null,
                    driverPhone: third_party_driver_phone || null,
                    vehiclePlate: third_party_vehicle_plate || null,
                    vehicleType: third_party_vehicle_type || null,
                    cost: third_party_cost ? Number(third_party_cost) : 0,
                  }
                }
              } : {}),
              ...(newCharges.length > 0 ? {
                charges: {
                  create: newCharges.map(({ c, amount, driver_share }) => ({
                    charge_type: String(c.charge_type || 'Extra Charge').trim(),
                    rate: Number(c.rate ?? c.amount ?? 0),
                    quantity: Number(c.quantity ?? 1),
                    amount,
                    driver_share,
                    ...(c.surchargeRuleId ? { surchargeRuleId: c.surchargeRuleId } : {}),
                    ...(createdBy ? { created_by: createdBy } : {}),
                  })),
                },
              } : {}),
              ...(stopsToCreate.length > 0 ? {
                stops: {
                  create: completedOnCreateTimes(targetStatus, parsedPlannedStart, parsedPlannedEnd)
                    ? stampCompletedStops(stopsToCreate, parsedPlannedStart!, parsedPlannedEnd)
                    : stopsToCreate,
                }
              } : {})
            } as any,
            include: {
              stops: { orderBy: { stop_sequence: 'asc' }, include: { location: true } },
              subcontract: { include: { provider: true } },
              customer: true,
              driver: true,
              vehicle: true,
              quotation: true,
            }
          });
        });

        break;
      } catch (err: any) {
        if (err.code === 'P2002' && attempts < maxAttempts) {
          logger.warn({ err }, `Unique constraint collision on ref_id. Retrying attempt ${attempts + 1}...`);
          continue;
        }
        throw err;
      }
    }

    if (!trip) {
      throw new Error('FAILED_TO_CREATE_TRIP');
    }

    // A trip created with its driver already chosen is how most trips are
    // assigned, so the driver hears about it — the same "Trip Assigned" alert
    // (and "Got it" prompt) as a later dispatch: now when the trip is today or
    // tomorrow morning, else on its own day (assignmentNotice). Drafts aren't
    // planned yet and a trip entered after the fact needs no action from the driver.
    const NO_ALERT_STATUSES: TripStatus[] = [TripStatus.Draft, TripStatus.Cancelled, TripStatus.Completed, TripStatus.Invoiced];
    if (driver_id && !NO_ALERT_STATUSES.includes(trip.status as TripStatus)) {
      await notifyDriverAssigned(driver_id, trip);
    }

    res.status(201).json({ success: true, data: trip });
  } catch (error: any) {
    logger.error(
      {
        err: error,
        customer_id: req.body?.customer_id,
        driver_id: req.body?.driver_id,
        co_driver_id: req.body?.co_driver_id,
        vehicle_id: req.body?.vehicle_id,
      },
      'Failed to create trip'
    );
    if (
      error.message === 'CUSTOMER_NOT_FOUND' ||
      error.message === 'DRIVER_NOT_FOUND' ||
      error.message === 'VEHICLE_NOT_FOUND' ||
      error.message === 'DRIVER_UNAVAILABLE' ||
      error.message === 'VEHICLE_UNAVAILABLE' ||
      error.message === 'VEHICLE_ON_MAINTENANCE'
    ) {
      return res.status(400).json(conflictError(error.message));
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message || 'Failed to create trip' } });
  }
};

function parseDestinationAndStops(destinationStr: string): { destinationName: string; returnDestinationName: string | null } {
  if (destinationStr.includes('[RETURN:')) {
    const parts = destinationStr.split('[RETURN:');
    const destinationName = parts[0].trim();
    const returnContent = parts[1].replace(']', '').trim();
    return { destinationName, returnDestinationName: returnContent };
  }
  return { destinationName: destinationStr, returnDestinationName: null };
}

export const bulkImportTrips = async (req: Request, res: Response) => {
  try {
    const { rows } = req.body as {
      rows: Array<{
        customer_id?: string;
        customer_name?: string;
        driver_id?: string;
        driver_name?: string;
        co_driver_id?: string;
        co_driver_payout?: number;
        vehicle_id?: string;
        vehicle_plate?: string;
        planned_start?: string;
        planned_end?: string;
        set_day?: string | null;
        rate_category?: string;
        vehicle_type?: string;
        billing_type?: string;
        billing_amount?: number;
        trip_charges?: number;
        origin?: string;
        destination?: string;
        stops?: Array<{
          stop_sequence?: number;
          leg_index?: number;
          stop_type?: string;
          location_name?: string;
          location_address?: string;
          location_id?: string;
          lat?: number | null;
          lng?: number | null;
        }>;
        status?: TripStatus;
        is_third_party?: boolean;
        third_party_provider_id?: string;
        third_party_provider_name?: string;
        third_party_driver_name?: string;
        third_party_driver_phone?: string;
        third_party_vehicle_plate?: string;
        third_party_vehicle_type?: string;
        third_party_cost?: number;
        additional_charge?: number;
      }>;
    };
    const createdBy = isUuid((req as any).user?.id) ? (req as any).user.id : null;

    const results: Array<{ row: number; success: boolean; ref_id?: string; created_id?: string; error?: string }> = [];
    let carrierName = 'MERCON Operations Ltd.';
    try {
      carrierName = await getCompanyLegalName();
    } catch (err) {
      carrierName = 'MERCON Operations Ltd.';
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        let customer: any = null;
        if (row.customer_id) {
          customer = await prisma.customer.findFirst({ where: { id: row.customer_id, deletedAt: null } });
        } else if (row.customer_name) {
          const cName = String(row.customer_name).trim();
          customer = await prisma.customer.findFirst({
            where: {
              OR: [
                { name: { equals: cName, mode: 'insensitive' } },
                { name: { contains: cName, mode: 'insensitive' } },
              ],
              deletedAt: null,
            },
          });
        }
        if (!customer) throw new Error('Customer not found');

        let driverId: string | null = null;
        if (row.driver_id) {
          const driver = await prisma.driver.findFirst({ where: { id: row.driver_id, deletedAt: null } });
          if (driver) driverId = driver.id;
        } else if (row.driver_name) {
          const matched = await findDriverByFullName(row.driver_name);
          if (matched) driverId = matched.id;
        }

        let vehicleId: string | null = null;
        if (row.vehicle_id) {
          const vehicle = await prisma.vehicle.findFirst({ where: { id: row.vehicle_id, deletedAt: null } });
          if (vehicle) vehicleId = vehicle.id;
        } else if (row.vehicle_plate) {
          const vehicle = await prisma.vehicle.findFirst({
            where: { plate_number: { equals: row.vehicle_plate, mode: 'insensitive' }, deletedAt: null },
          });
          if (vehicle) vehicleId = vehicle.id;
        }

        let thirdPartyProviderId: string | null = null;
        if (row.is_third_party) {
          if (row.third_party_provider_id) {
            const provider = await prisma.thirdPartyProvider.findFirst({
              where: { id: row.third_party_provider_id, deletedAt: null }
            });
            if (provider) thirdPartyProviderId = provider.id;
          } else if (row.third_party_provider_name) {
            const provider = await prisma.thirdPartyProvider.findFirst({
              where: { name: { equals: row.third_party_provider_name.trim(), mode: 'insensitive' }, deletedAt: null }
            });
            if (provider) thirdPartyProviderId = provider.id;
          }
        }

        const parsedPlannedStart = (row.planned_start && !isNaN(Date.parse(row.planned_start)))
          ? new Date(row.planned_start)
          : null;

        const parsedPlannedEnd = (row.planned_end && !isNaN(Date.parse(row.planned_end)))
          ? new Date(row.planned_end)
          : null;

        let targetStatus: TripStatus = row.status && Object.values(TripStatus).includes(row.status)
          ? row.status
          : TripStatus.Scheduled;
        targetStatus = resolveInitialTripStatus(targetStatus, row.status, parsedPlannedStart);

        // No double booking: the driver, co-driver or truck must not already be
        // on another open trip at that time (a trip booked over the same hours
        // was only spotted later as "Overlapped"). A finished trip entered after
        // the fact isn't checked.
        if (!row.is_third_party && !CLASH_IGNORED_STATUSES.includes(targetStatus)) {
          const clash = await findScheduleClash({
            tripId: null,
            start: parsedPlannedStart,
            end: parsedPlannedEnd,
            driverIds: [driverId, row.co_driver_id].filter((x): x is string => typeof x === 'string' && isUuid(x)),
            vehicleId,
            bufferHours: 0,
          });
          if (clash) throw new Error(clash.message);
          const leave = await findLeaveClash({ driverIds: [driverId, row.co_driver_id].filter((x) => typeof x === 'string' && isUuid(x)), start: parsedPlannedStart, end: parsedPlannedEnd });
          if (leave) throw new Error(leave.message);
        }


        const ref_id = await generateRefId('TRP', () =>
          prisma.trip.findMany({ select: { ref_id: true } }), { keepDeletedNumbers: true });

        const parsedDest = parseDestinationAndStops(row.destination || '');
        const originCoords = row.origin ? await resolveStopCoords(row.origin, customer.id) : null;
        const destinationCoords = parsedDest.destinationName ? await resolveStopCoords(parsedDest.destinationName, customer.id) : null;
        const returnDestinationCoords = parsedDest.returnDestinationName ? await resolveStopCoords(parsedDest.returnDestinationName, customer.id) : null;
        
        const thirdPartyCostVal = row.third_party_cost !== undefined && row.third_party_cost !== null && !isNaN(Number(row.third_party_cost))
          ? Number(row.third_party_cost)
          : undefined;

        const targetQuotationId = (row as any).quotation_id || (row as any).rate_card_id || null;
        let appliedQuotation: any = null;
        if (targetQuotationId) {
          appliedQuotation = await prisma.quotation.findFirst({
            where: { id: targetQuotationId, customerId: customer.id, deletedAt: null },
            include: { stops: { orderBy: { sequence: 'asc' }, include: { location: true } } },
          });
        }

        const stopWriterResult = await writeTripStops(prisma, {
          customerId: customer.id,
          createdBy,
          stops: Array.isArray(row.stops) && row.stops.length > 0 ? row.stops : undefined,
          origin: row.origin || undefined,
          destination: row.destination || undefined,
          plannedStart: parsedPlannedStart,
          plannedEnd: parsedPlannedEnd,
          rateCategory: row.rate_category || undefined,
          quotationStops: appliedQuotation?.stops,
        });

        const {
          stopsToCreate: resolvedImportStops,
          normalizedRateCategory,
        } = stopWriterResult;

        const rawRowPayout = (row as any).driver_payout ?? (row as any).driver_charge ?? (row as any).trip_charges;
        const totalRowPayout = (rawRowPayout !== undefined && rawRowPayout !== null && !isNaN(Number(rawRowPayout)))
          ? Number(rawRowPayout)
          : (thirdPartyCostVal !== undefined ? thirdPartyCostVal : (appliedQuotation?.driver_payout != null ? Number(appliedQuotation.driver_payout) : 0));

        const { driverPayout: finalRowDriverPayout, coDriverPayout: finalRowCoDriverPayout } = splitCoDriverPayout({
          totalPayout: totalRowPayout,
          hasCoDriver: Boolean(row.co_driver_id),
          explicitCoDriverPayout: row.co_driver_payout,
        });

        // Extra charges: the create-trip forms send `charges`; spreadsheet imports send one `additional_charge`.
        const rowCharges: Array<Record<string, unknown>> = Array.isArray((row as any).charges)
          ? (row as any).charges
              .filter((c: any) => Number(c.amount ?? c.rate ?? 0) > 0)
              .map((c: any) => ({
                charge_type: String(c.charge_type || 'Extra Charge').trim(),
                rate: Number(c.rate ?? c.amount ?? 0),
                quantity: Number(c.quantity ?? 1),
                amount: Number(c.amount ?? c.rate ?? 0),
                driver_share: row.is_third_party ? 0 : chargeDriverShare(Number(c.amount ?? c.rate ?? 0), c.driver_share),
              }))
          : [];
        const rowDriverShares = sumDriverShares(rowCharges);
        if (row.additional_charge !== undefined && row.additional_charge !== null && !isNaN(Number(row.additional_charge)) && Number(row.additional_charge) > 0) {
          rowCharges.push({ amount: Number(row.additional_charge), description: 'Additional Charge' });
        }

        const completedTimes = completedOnCreateTimes(targetStatus, parsedPlannedStart, parsedPlannedEnd);
        const tripStopsToWrite = completedTimes
          ? stampCompletedStops(resolvedImportStops, completedTimes.actual_start, completedTimes.actual_end)
          : resolvedImportStops;

        const rowAwb = (row as any).awb_number ? String((row as any).awb_number).trim() : '';
        const updateQuotationPayout = (row as any).update_quotation_driver_payout === true;

        const trip = await prisma.$transaction(async (tx) => {
          // Same as POST /trips: an edited payout can be written back to the quotation.
          // Later rows of the same batch see the new value, so it is recorded once.
          if (updateQuotationPayout && appliedQuotation && !row.is_third_party) {
            const oldPayout = appliedQuotation.driver_payout != null ? Number(appliedQuotation.driver_payout) : null;
            if (oldPayout !== totalRowPayout) {
              await tx.quotation.update({
                where: { id: appliedQuotation.id },
                data: { driver_payout: totalRowPayout, updated_by: createdBy },
              });
              try {
                const userObj = createdBy ? await tx.user.findFirst({ where: { id: createdBy }, select: { name: true, username: true } }) : null;
                const userName = userObj ? (userObj.name || userObj.username) : ((req as any).user?.name || (req as any).user?.username || null);
                await tx.quotationHistory.create({
                  data: {
                    quotationId: appliedQuotation.id,
                    old_driver_payout: oldPayout,
                    new_driver_payout: totalRowPayout,
                    changed_by: userName,
                    changed_by_user_id: createdBy,
                    changed_by_name: userName,
                    reason: 'Updated driver payout during trip creation',
                    source: 'TRIP_CREATION',
                  },
                });
              } catch (hErr) {
                logger.warn({ err: hErr }, 'Failed to record quotation history for driver payout update during bulk trip creation');
              }
            }
          }

          return tx.trip.create({
            data: {
              ref_id,
              ...(rowAwb ? { awb_number: rowAwb } : {}),
              carrier_name: carrierName,
              customerId: customer.id,
              // Customer-app check switched off (feature trips:customer-app): new trips use the normal driver flow.
              driver_workflow: (await isFeatureEnabled('trips:customer-app')) ? customer.driver_workflow || 'NATIVE' : 'NATIVE',
              ...(driverId ? { driverId } : {}),
              ...(row.co_driver_id ? { co_driver_id: row.co_driver_id } : {}),
              co_driver_payout: finalRowCoDriverPayout,
              ...(vehicleId ? { vehicleId } : {}),
              ...(appliedQuotation ? { quotationId: appliedQuotation.id } : {}),
              is_third_party: Boolean(row.is_third_party),
              ...(row.is_third_party ? {
                subcontract: {
                  create: {
                    providerId: thirdPartyProviderId || null,
                    driverName: row.third_party_driver_name?.trim() || null,
                    driverPhone: row.third_party_driver_phone?.trim() || null,
                    vehiclePlate: row.third_party_vehicle_plate?.trim() || null,
                    vehicleType: row.third_party_vehicle_type || row.vehicle_type || null,
                    cost: thirdPartyCostVal || 0,
                  }
                }
              } : {}),
              planned_start: parsedPlannedStart,
              planned_end: parsedPlannedEnd,
              ...(typeof row.set_day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.set_day) ? { set_day: new Date(`${row.set_day}T00:00:00Z`) } : {}),
              status: targetStatus,
              ...(completedTimes ?? {}),
              financials: {
                create: {
                  quotationId: appliedQuotation ? appliedQuotation.id : null,
                  quotation_line_type: appliedQuotation?.line_type || row.rate_category || null,
                  quotation_source_vehicle_label: appliedQuotation?.source_vehicle_label || row.vehicle_type || null,
                  quotation_operation_type: (appliedQuotation as any)?.operation_type || row.billing_type || (row as any).operation_type || null,
                  applied_rate: row.billing_amount !== undefined && row.billing_amount !== null && !isNaN(Number(row.billing_amount))
                    ? Number(row.billing_amount)
                    : (appliedQuotation?.rate != null ? Number(appliedQuotation.rate) : null),
                }
              },
              ...(row.rate_category ? { rate_category: row.rate_category } : (appliedQuotation?.line_type ? { rate_category: appliedQuotation.line_type } : {})),
              ...(row.vehicle_type ? { vehicle_type: row.vehicle_type } : (appliedQuotation?.source_vehicle_label ? { vehicle_type: appliedQuotation.source_vehicle_label } : {})),
              ...((row.billing_type || (row as any).operation_type)
                ? { operation_type: row.billing_type || (row as any).operation_type }
                : ((appliedQuotation as any)?.operation_type ? { operation_type: (appliedQuotation as any).operation_type } : {})),
              ...(row.billing_amount !== undefined && row.billing_amount !== null && !isNaN(Number(row.billing_amount))
                ? { billing_amount: Number(row.billing_amount) }
                : (appliedQuotation?.rate != null ? { billing_amount: Number(appliedQuotation.rate) } : {})),
              driver_payout: Math.round((Number(finalRowDriverPayout ?? 0) + rowDriverShares) * 100) / 100,
              ...(createdBy ? { created_by: createdBy } : {}),
              ...(rowCharges.length > 0 ? {
                charges: {
                  create: rowCharges.map((c) => ({
                    ...c,
                    ...(createdBy ? { created_by: createdBy } : {}),
                  })),
                }
              } : {}),
              ...(tripStopsToWrite.length > 0 ? {
                stops: {
                  create: tripStopsToWrite,
                }
              } : {})
            } as any,
          });
        });

        if (driverId && targetStatus === TripStatus.Scheduled) {
          try {
            await notifyDriverAssigned(driverId, trip);
          } catch (e) {
            // Notification failure shouldn't abort trip creation
          }
        }

        results.push({ row: i + 1, success: true, ref_id: trip.ref_id ?? undefined, created_id: trip.id });
      } catch (err: any) {
        results.push({ row: i + 1, success: false, error: err.message || 'Failed to import row' });
      }
    }

    const imported = results.filter(r => r.success).length;
    res.status(200).json({
      success: true,
      data: { results, imported, failed: results.length - imported },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to bulk import trips');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to import trips' } });
  }
};

export const updateTripStatus = async (req: Request, res: Response) => {
  try {
    let status = req.body.status;
    if (status === 'AtPickup') status = TripStatus.Loading;
    if (status === 'Dispatched') status = TripStatus.Scheduled;
    if (status === 'AtDelivery') status = TripStatus.InTransit;

    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    if (!Object.values(TripStatus).includes(status)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid status' } });
    }

    let delay: DelayDetection | null = null;
    let shouldNotifyDriver = false;
    let driverToNotify: string | null = null;

    const trip = await prisma.$transaction(async (tx) => {
      const current = await tx.trip.findUnique({ where: { id: tripId } });
      if (!current) throw new Error('NOT_FOUND');
      if (!isValidTransition(current.status, status)) throw new Error('INVALID_TRANSITION');

      // Moving to active operational status (Scheduled, Loading, InTransit, Delayed):
      // Update driver & vehicle status to OnTrip without failing if already assigned
      // Only a trip that is actually running puts its driver and truck "On trip";
      // a Scheduled one is still in the future.
      if (status === TripStatus.Scheduled) {
        if (current.driverId) {
          shouldNotifyDriver = true;
          driverToNotify = current.driverId;
        }
      } else if (status === TripStatus.Loading || status === TripStatus.InTransit || status === TripStatus.Delayed) {
        if (current.driverId) {
          await tx.driver.update({
            where: { id: current.driverId },
            data: { status: DriverStatus.OnTrip },
          });
          shouldNotifyDriver = true;
          driverToNotify = current.driverId;
        }
        if (current.vehicleId) {
          await tx.vehicle.update({
            where: { id: current.vehicleId },
            data: { status: AssetStatus.OnTrip },
          });
        }
      }

      // Completing a trip always goes through the shared helper so every
      // path that can complete a trip also generates its invoice.
      if (status === TripStatus.Completed) {
        // The office may say when it really ended (default in the app: the driver's last screenshot).
        let endedAt: Date | null = null;
        if (req.body.ended_at != null) {
          endedAt = new Date(String(req.body.ended_at));
          const problem = endTimeProblem(current, endedAt);
          if (problem) throw Object.assign(new Error('BAD_END_TIME'), { detail: problem });
        }
        return completeTripAndInvoice(tx, tripId, (req as any).user?.id, endedAt, endedAt ? stopsAfterEndOf(req.body.stops_after_end) : null);
      }

      const updateData: any = { status: status as TripStatus, updated_by: (req as any).user?.id };
      if (status === 'InTransit') updateData.actual_start = new Date();
      // Reopening or cancelling a completed trip undoes "extra charges answered":
      // it is asked again on the next completion, and a cancelled trip isn't
      // "settled" (that flag alone blocked deleting it).
      if (current.status === TripStatus.Completed) updateData.is_post_trip_settled = false;

      const updated = await tx.trip.update({ where: { id: tripId }, data: updateData });

      delay = await stampStopTransition(tx, tripId, status as TripStatus);

      // Back to Draft / Scheduled, or Cancelled: the trip no longer holds its
      // driver and truck — free them unless another trip is still running.
      if (status === TripStatus.Draft || status === TripStatus.Scheduled || status === TripStatus.Cancelled) {
        await releaseDriversIfFree(tx, [updated.driverId, updated.co_driver_id]);
        await releaseVehiclesIfFree(tx, [updated.vehicleId]);
      }

      return updated;
    });

    // Notify driver if trip was dispatched
    if (shouldNotifyDriver && driverToNotify) {
      await notifyDriverAssigned(driverToNotify, trip);
    }

    // Notify driver if trip was cancelled
    if (status === TripStatus.Cancelled && trip.driverId && await driverWasTold(trip.driverId, trip.id)) {
      try {
        await createDriverNotification(
          trip.driverId,
          'Trip Cancelled',
          `Trip ${trip.ref_id ?? ''} has been cancelled.`.replace('  ', ' '),
          'TripCancelled',
          'Trip',
          trip.id,
          { tripId: trip.id, ref_id: trip.ref_id, event: 'TripCancelled' }
        );
      } catch (err) {
        logger.error({ err }, 'Failed to send driver cancellation notification');
      }
    }

    // Alerted only once the transaction has committed, so operators are never
    // told about a delay on a trip update that then rolled back.
    if (delay) await notifyOperatorsOfDelay(delay);

    res.json({ success: true, data: trip });
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    if (error.message === 'INVALID_TRANSITION') {
      return res.status(400).json({ success: false, error: { code: 'INVALID_TRANSITION', message: 'That status change is not allowed from the trip\'s current state' } });
    }
    if (error.message === 'BAD_END_TIME') {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: error.detail } });
    }
    if (error.message === 'MISSING_ASSIGNMENT') {
      return res.status(400).json({ success: false, error: { code: 'MISSING_ASSIGNMENT', message: 'Assign a driver and vehicle before dispatching this trip' } });
    }
    if (error.message === 'DRIVER_UNAVAILABLE' || error.message === 'VEHICLE_UNAVAILABLE') {
      return res.status(400).json(conflictError(error.message));
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update trip status' } });
  }
};

/**
 * PATCH /trips/:id/end-time { ended_at, stops_after_end? } — correct when a
 * finished trip ended (the office closed it for the driver and the time was
 * off). Completed trips only: an invoiced trip's times are what was billed.
 *
 * stops_after_end ('move' | 'clear'): stop times recorded after the new end are
 * pulled back to it, or cleared (TRP-0509: the driver tapped the last stop a day
 * late, and the end time alone left it "arrived 16 Dec 13:53"). Left out (older
 * app builds): only the end time changes, as before.
 */
export const updateTripEndTime = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    const trip = tripId ? await prisma.trip.findFirst({ where: { id: tripId, deletedAt: null }, select: { id: true, status: true, actual_start: true, actual_end: true } }) : null;
    if (!trip) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    if (trip.status !== TripStatus.Completed) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_STATE', message: trip.status === TripStatus.Invoiced ? 'This trip is invoiced; its end time can’t change.' : 'Only a finished trip has an end time to change.' } });
    }
    const endedAt = new Date(String(req.body?.ended_at ?? ''));
    const problem = endTimeProblem(trip, endedAt);
    if (problem) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: problem } });
    const userId = isUuid((req as any).user?.id) ? (req as any).user.id : undefined;
    const mode = stopsAfterEndOf(req.body?.stops_after_end);
    const { updated, stops } = await prisma.$transaction(async (tx) => {
      const stops = mode ? await pullStopsBackToEnd(tx, trip.id, endedAt, mode) : [];
      const updated = await tx.trip.update({ where: { id: trip.id }, data: { actual_end: endedAt, updated_by: userId } });
      return { updated, stops };
    });
    void logAuditEvent({
      req,
      action: 'TRIP_END_TIME_CHANGED',
      entityType: 'Trip',
      entityId: trip.id,
      metadata: { from: trip.actual_end?.toISOString() ?? null, to: endedAt.toISOString(), ...(stops.length ? { stops_after_end: mode, stops } : {}) },
    });
    res.json({ success: true, data: { id: updated.id, actual_end: updated.actual_end, stops_changed: stops.length } });
  } catch (error) {
    logger.error({ err: error }, 'updateTripEndTime error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to change the end time' } });
  }
};


// ==========================================
// PHASE 1: DISPATCH & ASSIGNMENT
// ==========================================

/**
 * A completed, invoiced or cancelled trip is a record of what happened: its
 * driver and truck can't change. Reassigning one also used to flip the new
 * driver to OnTrip and the old one to Available, corrupting both.
 */
const CLOSED_TRIP_STATUSES = ['Completed', 'Invoiced', 'Cancelled'];
const TRIP_CLOSED_RESPONSE = {
  success: false,
  error: { code: 'TRIP_CLOSED', message: "This trip is finished — its driver and truck can't be changed." },
};

export const dispatchTrip = async (req: Request, res: Response) => {
  try {
    const { driver_id, vehicle_id } = req.body;
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    if (!driver_id && !vehicle_id) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'driver_id or vehicle_id required' } });
    }

    const current = await prisma.trip.findFirst({
      where: { id: tripId, deletedAt: null },
      select: { status: true, is_third_party: true, planned_start: true, planned_end: true, driverId: true, vehicleId: true },
    });

    if (driver_id && current && current.driverId !== driver_id) {
      const leave = await findLeaveClash({ driverIds: [driver_id], start: current.planned_start, end: current.planned_end });
      if (leave) return res.status(409).json({ success: false, error: { code: 'DRIVER_ON_LEAVE', message: leave.message, details: leave } });
    }

    // No double booking — the same rule as createTrip: a driver or truck being
    // put on this trip must not already be on another open trip in its window.
    // Only the newly assigned ones are checked, so an existing clash never
    // blocks changing the other one.
    if (current && !current.is_third_party && !CLASH_IGNORED_STATUSES.includes(current.status)) {
      const newDriver = typeof driver_id === 'string' && isUuid(driver_id) && driver_id !== current.driverId ? driver_id : null;
      const newVehicle = typeof vehicle_id === 'string' && isUuid(vehicle_id) && vehicle_id !== current.vehicleId ? vehicle_id : null;
      if (newDriver || newVehicle) {
        const clash = await findScheduleClash({
          tripId,
          start: current.planned_start,
          end: current.planned_end,
          driverIds: newDriver ? [newDriver] : [],
          vehicleId: newVehicle,
          bufferHours: 0,
        });
        if (clash) {
          return res.status(409).json({ success: false, error: { code: 'SCHEDULE_CLASH', message: clash.message, details: clash } });
        }
      }
    }

    let oldDriverIdToNotify: string | null = null;

    // Run in a transaction to ensure atomic state updates. driver_id/vehicle_id
    // are independently optional — a trip created with "assign later" can have
    // just one filled in here, and the other assigned in a later call.
    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({ where: { id: tripId, deletedAt: null } });
      if (!trip) {
        throw new Error('NOT_FOUND');
      }
      // A finished trip can still get the truck it ran in, until it is billed (TestFlight 31 Dec,
      // TRP-0807: finished with no truck, "now i can't add"). Its driver stays.
      const correcting = trip.status === TripStatus.Completed && !!vehicle_id && !driver_id && !trip.is_third_party;
      if (CLOSED_TRIP_STATUSES.includes(trip.status) && !correcting) {
        throw new Error('TRIP_CLOSED');
      }
      if (correcting) {
        await checkOpen(tx, trip);
        if (!await tx.vehicle.findFirst({ where: { id: vehicle_id, deletedAt: null }, select: { id: true } })) throw new Refused(404, 'NOT_FOUND', 'Truck not found');
        if (vehicle_id !== trip.vehicleId) {
          await tx.tripAssignmentEvent.create({
            data: { tripId: trip.id, entityType: AssignmentEntityType.VEHICLE, fromId: trip.vehicleId, toId: vehicle_id, reason: 'Truck set after the trip finished', changedBy: getValidUuid((req as any).user?.id) },
          });
        }
      }

      // Atomically claim the driver/vehicle — see createTrip for why this
      // must be a conditional UPDATE rather than SELECT-then-UPDATE.
      // Only a running trip claims its driver / truck as "On trip" (a future
      // one would show them busy days early); the old ones are freed unless
      // another trip of theirs is still running.
      const isRunning = trip.status === TripStatus.Loading || trip.status === TripStatus.InTransit || trip.status === TripStatus.Delayed;
      if (driver_id && driver_id !== trip.driverId) {
        if (isRunning) {
          const driverClaim = await tx.driver.updateMany({
            where: { id: driver_id, status: 'Available' },
            data: { status: 'OnTrip' },
          });
          if (driverClaim.count === 0) {
            throw new Error('DRIVER_UNAVAILABLE');
          }
        }
        if (trip.driverId) {
          oldDriverIdToNotify = trip.driverId;
          await releaseDriversIfFree(tx, [trip.driverId], [trip.id]);
        }
      }

      if (vehicle_id && vehicle_id !== trip.vehicleId) {
        if (isRunning) {
          const vehicleClaim = await tx.vehicle.updateMany({
            where: { id: vehicle_id, status: 'Available' },
            data: { status: 'OnTrip' },
          });
          if (vehicleClaim.count === 0) {
            throw new Error('VEHICLE_UNAVAILABLE');
          }
        }
        if (trip.vehicleId) {
          await releaseVehiclesIfFree(tx, [trip.vehicleId], [trip.id]);
        }
        // One of our trucks takes over from a rented one: its rent goes with it.
        if (!trip.is_third_party) await tx.tripSubcontract.deleteMany({ where: { tripId: trip.id } });
      }

      const finalDriverId = driver_id || trip.driverId;
      const finalVehicleId = vehicle_id || trip.vehicleId;

      const updatedTrip = await tx.trip.update({
        where: { id: tripId },
        data: {
          ...(driver_id ? { driverId: driver_id } : {}),
          ...(vehicle_id ? { vehicleId: vehicle_id } : {}),
          // Only moves out of Draft once both a driver and a vehicle are on
          // the trip — a single-sided assignment leaves it in Draft. A trip
          // already past Draft keeps its status: giving a truck to a trip that
          // is Loading or InTransit must not send it back to Scheduled.
          ...(finalDriverId && finalVehicleId && trip.status === TripStatus.Draft ? { status: TripStatus.Scheduled } : {}),
          updated_by: (req as any).user?.id
        }
      });

      return updatedTrip;
    });

    // Notify the driver after the dispatch commits.
    if (driver_id) await notifyDriverAssigned(driver_id, result);

    // Notify the unassigned/replaced driver
    if (oldDriverIdToNotify && oldDriverIdToNotify !== driver_id && await driverWasTold(oldDriverIdToNotify, result.id)) {
      try {
        await createDriverNotification(
          oldDriverIdToNotify,
          'Trip Reassigned',
          `Trip ${result.ref_id ?? ''} is no longer assigned to you.`.replace('  ', ' '),
          'TripReassigned',
          'Trip',
          result.id,
          { tripId: result.id, ref_id: result.ref_id, event: 'TripReassigned' }
        );
      } catch (err) {
        logger.error({ err }, 'Failed to send driver reassignment notification');
      }
    }

    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof Refused) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    if (error.message === 'TRIP_CLOSED') {
      return res.status(409).json(TRIP_CLOSED_RESPONSE);
    }
    if (error.message === 'DRIVER_UNAVAILABLE' || error.message === 'VEHICLE_UNAVAILABLE') {
      return res.status(400).json(conflictError(error.message));
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to dispatch trip' } });
  }
};

export const replaceDriver = async (req: Request, res: Response) => {
  try {
    const { new_driver_id, reason } = req.body;
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    if (!new_driver_id) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'new_driver_id required' } });
    }
    // An unknown or deleted driver used to fail deep in the update with a 500.
    const newDriver = isUuid(String(new_driver_id))
      ? await prisma.driver.findFirst({ where: { id: new_driver_id, deletedAt: null }, select: { id: true } })
      : null;
    if (!newDriver) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'New driver not found' } });
    }
    {
      const when = await prisma.trip.findFirst({ where: { id: tripId }, select: { planned_start: true, planned_end: true } });
      // Taking over a trip already on the road starts now, whatever its planned start was.
      const leave = when ? await findLeaveClash({ driverIds: [new_driver_id], start: when.planned_start && when.planned_start > new Date() ? when.planned_start : new Date(), end: when.planned_end }) : null;
      if (leave) return res.status(409).json({ success: false, error: { code: 'DRIVER_ON_LEAVE', message: leave.message, details: leave } });
    }

    let oldDriverIdToNotify: string | null = null;

    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!trip || !trip.driverId) throw new Error('TRIP_OR_DRIVER_NOT_FOUND');
      if (CLOSED_TRIP_STATUSES.includes(trip.status)) throw new Error('TRIP_CLOSED');

      const oldDriverId = trip.driverId;
      oldDriverIdToNotify = oldDriverId;

      // Atomically claim the new driver if trip status is active
      if (trip.status === 'InTransit' || trip.status === 'Loading' || trip.status === 'Delayed') {
        const claim = await tx.driver.updateMany({
          where: { id: new_driver_id, status: 'Available' },
          data: { status: 'OnTrip' },
        });
        if (claim.count === 0) throw new Error('NEW_DRIVER_UNAVAILABLE');

        // Free the old driver unless another trip of theirs is still running
        await releaseDriversIfFree(tx, [oldDriverId], [tripId]);
      }

      const now = new Date();

      // 3. Log TripAssignmentEvent audit record
      const changeReason = reason || 'Driver replaced by dispatcher';
      await tx.tripAssignmentEvent.create({
        data: {
          tripId,
          entityType: AssignmentEntityType.DRIVER,
          fromId: oldDriverId,
          toId: new_driver_id,
          reason: changeReason,
          changedBy: (req as any).user?.id || null,
          changedAt: now,
        },
      });

      // 4. Update Trip summary fields & legacy driverId pointer
      const updatedTrip = await tx.trip.update({
        where: { id: tripId },
        data: {
          driverId: new_driver_id,
          is_contingency_dispatch: true,
          original_driver_id: trip.original_driver_id || oldDriverId,
          contingency_reason: changeReason,
          updated_by: (req as any).user?.id,
        },
        include: {
          driver: true,
          assignmentEvents: true,
        },
      });

      return updatedTrip;
    });

    // Notify the newly-assigned driver after the swap commits.
    await notifyDriverAssigned(new_driver_id, result);

    // Notify the unassigned/replaced driver
    if (oldDriverIdToNotify && oldDriverIdToNotify !== new_driver_id && await driverWasTold(oldDriverIdToNotify, result.id)) {
      try {
        await createDriverNotification(
          oldDriverIdToNotify,
          'Trip Reassigned',
          `Trip ${result.ref_id ?? ''} is no longer assigned to you.`.replace('  ', ' '),
          'TripReassigned',
          'Trip',
          result.id,
          { tripId: result.id, ref_id: result.ref_id, event: 'TripReassigned' }
        );
      } catch (err) {
        logger.error({ err }, 'Failed to send driver reassignment notification');
      }
    }

    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'TRIP_CLOSED') {
      return res.status(409).json(TRIP_CLOSED_RESPONSE);
    }
    if (['TRIP_OR_DRIVER_NOT_FOUND', 'NEW_DRIVER_UNAVAILABLE'].includes(error.message)) {
      return res.status(400).json(conflictError(error.message));
    }
    logger.error({ err: error }, '[TripController] Failed to replace driver');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to replace driver' } });
  }
};

// ==========================================
// PHASE 2: DRIVER WORKFLOW
// ==========================================

export const pickupArrive = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });

    const trip = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    if (!isValidTransition(trip.status, TripStatus.Loading)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_TRANSITION', message: 'That status change is not allowed from the trip\'s current state' } });
    }

    // Stop clock and trip status move together: a committed arrival time on a
    // trip that never reached Loading (or the reverse) is exactly the kind of
    // split the delay report cannot interpret afterwards.
    let delay: DelayDetection | null = null;
    const updatedTrip = await prisma.$transaction(async (tx) => {
      const updated = await tx.trip.update({
        where: { id: tripId },
        data: { status: 'Loading', updated_by: (req as any).user?.id }
      });
      delay = await stampStopTransition(tx, tripId, TripStatus.Loading);
      return updated;
    });

    if (delay) await notifyOperatorsOfDelay(delay);

    res.json({ success: true, data: updatedTrip });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to record pickup arrival' } });
  }
};

export const pickupVerify = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });

    const trip = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    if (!isValidTransition(trip.status, TripStatus.InTransit)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_TRANSITION', message: 'That status change is not allowed from the trip\'s current state' } });
    }

    const updatedTrip = await prisma.$transaction(async (tx) => {
      const updated = await tx.trip.update({
        where: { id: tripId },
        data: {
          status: 'InTransit',
          actual_start: new Date(),
          updated_by: (req as any).user?.id
        }
      });
      // Leaving pickup closes the loading window that started at AtPickup.
      await stampStopTransition(tx, tripId, TripStatus.InTransit);
      return updated;
    });

    res.json({ success: true, data: updatedTrip });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to verify pickup' } });
  }
};

export const deliveryVerify = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.trip.findUnique({ where: { id: tripId } });
      if (!current) throw new Error('NOT_FOUND');
      if (!isValidTransition(current.status, TripStatus.Completed)) throw new Error('INVALID_TRANSITION');

      return completeTripAndInvoice(tx, tripId, (req as any).user?.id);
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    if (error.message === 'INVALID_TRANSITION') {
      return res.status(400).json({ success: false, error: { code: 'INVALID_TRANSITION', message: 'That status change is not allowed from the trip\'s current state' } });
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to verify delivery' } });
  }
};

/**
 * Record why a stop was reached late. Operator-only by design: drivers already
 * report the cause in the WhatsApp group, and the office is better placed to
 * classify it than a driver working a phone in a cab.
 *
 * Re-logging is allowed — a first guess ("Traffic") often turns out to be
 * something else once the driver is actually reached, and a wrong reason left
 * frozen in place would quietly skew the report it feeds.
 */
export const logStopDelay = async (req: Request, res: Response) => {
  try {
    const { id: rawTripId, stopId } = req.params as { id: string; stopId: string };
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const { delay_reason, delay_note } = req.body;

    const stop = await prisma.tripStop.findFirst({
      where: { id: stopId, tripId, deletedAt: null },
    });
    if (!stop) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Stop not found on this trip' } });
    }
    // Nothing to explain about a stop the driver has not reached yet, and
    // allowing it would put reasons on trips that are still running fine.
    if (!stop.actual_arrival) {
      return res.status(400).json({ success: false, error: { code: 'NOT_ARRIVED', message: 'This stop has no recorded arrival yet' } });
    }

    const updated = await prisma.tripStop.update({
      where: { id: stopId },
      data: {
        delay_reason,
        delay_note: String(delay_note ?? '').trim() || null,
        delay_logged_by: (req as any).user?.id ?? null,
        delay_logged_at: new Date(),
      },
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    logger.error({ err: error }, 'Failed to log stop delay reason');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to log delay reason' } });
  }
};

/**
 * Confirm or correct the real-world time an EXTERNAL_APP evidence screenshot
 * actually happened at. The driver's tap already advanced the trip using
 * "now" as a provisional timestamp so status visibility stays live; an
 * operator later reads the true time off the screenshot itself (customer
 * apps show their own arrive/departure times) and corrects the stop record
 * here if it drifted.
 *
 * Deliberately has no frozen-trip guard, unlike updateTripStop — a timestamp
 * correction doesn't relitigate pricing/lane the way a location edit would,
 * and the final delivery milestone completes the trip immediately, so its
 * evidence is exactly the case that needs review *after* completion. Mirrors
 * logStopDelay, which edits TripStop post-completion for the same reason.
 */
/**
 * A trip starts when the truck leaves its first stop. The driver often taps
 * Start well after that (and sends the screenshot later), so once the office
 * confirms the first stop's departure the trip's start moves to it — the
 * activity log read "Trip started 05:21" after "Left riyadh 04:32" (TestFlight 26 Oct).
 */
async function alignTripStartToFirstDeparture(db: Prisma.TransactionClient | typeof prisma, tripId: string) {
  const first = await db.tripStop.findFirst({
    where: { tripId, deletedAt: null },
    orderBy: { stop_sequence: 'asc' },
    select: { actual_departure: true },
  });
  if (!first?.actual_departure) return;
  await db.trip.updateMany({
    where: { id: tripId, OR: [{ actual_start: null }, { actual_start: { not: first.actual_departure } }] },
    data: { actual_start: first.actual_departure },
  });
}

export const confirmEvidenceTime = async (req: Request, res: Response) => {
  try {
    const { id: rawTripId, stopId } = req.params as { id: string; stopId: string };
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const { document_id, actual_arrival, actual_departure } = req.body;

    const stop = await prisma.tripStop.findFirst({
      where: { id: stopId, tripId, deletedAt: null },
    });
    if (!stop) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Stop not found on this trip' } });
    }

    const document = await prisma.document.findFirst({
      where: { id: document_id, entity_type: 'Trip', entity_id: tripId, deletedAt: null },
    });
    if (!document) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Evidence document not found on this trip' } });
    }
    // A customer-app screenshot, or any photo the driver sent through the trip log — cargo photos of
    // Shipa / Horizon / … trips get their time checked the same way (Lazin, 15 Nov #9630: "time of
    // other company not saving", and #9344: one Check-timestamp flow for every company).
    const meta = (document.ai_extracted_json ?? {}) as { source?: string; operation?: string };
    if (meta.source !== 'external_app_screenshot' && meta.operation !== TRIP_LOG_OPERATION) {
      return res.status(400).json({ success: false, error: { code: 'NOT_EXTERNAL_APP_EVIDENCE', message: 'This document is not a driver send to check' } });
    }
    // A checked screenshot can be checked again: its time is corrected (Recheck time). Refusing it
    // left "Could not save · This evidence is already Verified" on every second correction
    // (TestFlight 9–14 Nov, TRP-0214 / 0242 / 0197). Only a rejected one stays closed.
    if (document.status !== DocStatus.PendingReview && document.status !== DocStatus.Verified) {
      return res.status(409).json({ success: false, error: { code: 'ALREADY_REVIEWED', message: `This evidence is already ${document.status}` } });
    }

    const { bad, arrival, departure } = checkedStopTimes(stop, pastTimes(actual_arrival ? new Date(actual_arrival) : null, actual_departure ? new Date(actual_departure) : null));
    if (bad) {
      const tz = await deploymentTz();
      throw new PlaceLogError(400, 'DEPARTURE_BEFORE_ARRIVAL', `Left ${stampForError(departure!, tz)} is before arrived ${stampForError((arrival ?? stop.actual_arrival)!, tz)}`);
    }
    if (arrival || departure) await refuseWrongOrder(prisma, tripId, [{ id: stopId, data: { ...(arrival ? { actual_arrival: arrival } : {}), ...(departure ? { actual_departure: departure } : {}) } }]);
    const updatedStop = await prisma.$transaction(async (tx) => {
      await tx.tripStop.update({
        where: { id: stopId },
        data: { ...(arrival ? { actual_arrival: arrival } : {}), ...(departure ? { actual_departure: departure } : {}) },
      });
      await tx.document.update({
        where: { id: document.id },
        data: { status: DocStatus.Verified, verified_by: (req as any).user?.id ?? null },
      });
      // A corrected time can move a duty's stop before or after another one.
      await settleStopOrder(tx, tripId);
      return tx.tripStop.findUnique({ where: { id: stopId } });
    });
    if (departure) await alignTripStartToFirstDeparture(prisma, tripId);

    res.json({ success: true, data: updatedStop });
  } catch (error) {
    if (error instanceof PlaceLogError) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    logger.error({ err: error }, 'Failed to confirm evidence time');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to confirm evidence time' } });
  }
};

/**
 * Admin only: mark every screenshot still "to check" on a trip as checked, without times.
 * The way out for a screenshot the check sheet can't reach (one sent before the trip log, or
 * whose send is on no stop), which otherwise stays in Check stop times for days (TRP-0213 /
 * TRP-0182, 12–14 Nov). Lazin, TestFlight 14 Nov: "delete only for the admin, because no
 * timestamp should go unchecked". Audited.
 */
export const dismissTripScreenshots = async (req: Request, res: Response) => {
  try {
    const rawTripId = req.params.id as string;
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const verifiedBy = isUuid((req as any).user?.id) ? (req as any).user.id : null;
    const r = await prisma.document.updateMany({
      // Screenshots and our own customers' trip-log photos alike (Lazin #9848: every company).
      where: { ...PENDING_SEND_WHERE, entity_id: tripId },
      data: { status: DocStatus.Verified, verified_by: verifiedBy },
    });
    void logAuditEvent({ req, action: 'TRIP_SCREENSHOTS_DISMISSED', entityType: 'Trip', entityId: tripId, metadata: { count: r.count } });
    res.json({ success: true, data: { dismissed: r.count } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to dismiss trip screenshots');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to mark the screenshots checked' } });
  }
};

/**
 * Admin only: mark the screenshots/photos of several trips checked at once — the bulk
 * "Mark checked" on Check timestamp (owner, TestFlight 6 Dec). Same effect as
 * dismissTripScreenshots per trip: they leave the to-check list with no time saved.
 */
export const dismissScreenshotsBulk = async (req: Request, res: Response) => {
  try {
    const tripIds = Array.from(new Set((req.body?.trip_ids ?? []) as string[]));
    const verifiedBy = isUuid((req as any).user?.id) ? (req as any).user.id : null;
    const r = await prisma.document.updateMany({
      where: { ...PENDING_SEND_WHERE, entity_id: { in: tripIds } },
      data: { status: DocStatus.Verified, verified_by: verifiedBy },
    });
    for (const tripId of tripIds) {
      void logAuditEvent({ req, action: 'TRIP_SCREENSHOTS_DISMISSED', entityType: 'Trip', entityId: tripId, metadata: { bulk: true, trips: tripIds.length, total: r.count } });
    }
    res.json({ success: true, data: { dismissed: r.count, trips: tripIds.length } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to bulk-dismiss trip screenshots');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to mark the screenshots checked' } });
  }
};

/** "05:00 on 8 Nov" in the deployment zone, for the Check-times error. */
function stampForError(d: Date, tz: string): string {
  try {
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(d);
    return `${f({ hour: '2-digit', minute: '2-digit', hour12: false })} on ${f({ day: 'numeric', month: 'short' })}`;
  } catch {
    return d.toISOString();
  }
}

/**
 * Confirm a whole EXTERNAL_APP trip's stop times at once. The customer's app
 * shows every stop's arrive/departure time on one screen, so the operator
 * copies them all in one pass instead of one screenshot at a time. Saves the
 * times and marks the pending screenshots that are on a stop as checked — except those
 * on `keep_pending_stop_ids`, stops left out because their times still need fixing.
 * A screenshot on no stop stays "to check": it has no time row here.
 *
 * Same post-completion rule as confirmEvidenceTime: no frozen-trip guard.
 */
export const confirmTripTimes = async (req: Request, res: Response) => {
  try {
    const rawTripId = req.params.id as string;
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    // null = remove that time (a wrong tap). Removing "arrived" removes "left" too: a stop the
    // truck didn't reach, it didn't leave (TestFlight 16 Dec: "How to remove this time").
    const input = (req.body.stops ?? []) as { stop_id: string; actual_arrival?: string | null; actual_departure?: string | null }[];

    const stops = await prisma.tripStop.findMany({
      where: { tripId, deletedAt: null },
      select: { id: true, location_name: true, actual_arrival: true, actual_departure: true },
    });
    const byId = new Map(stops.map((s) => [s.id, s]));
    const tz = await deploymentTz();

    const updates: { id: string; data: { actual_arrival?: Date | null; actual_departure?: Date | null } }[] = [];
    // Times taken away, for the audit log (TRP-0509: a stop the truck never went to).
    const cleared: { stop_id: string; arrival: string | null; departure: string | null }[] = [];
    for (const row of input) {
      const stop = byId.get(row.stop_id);
      if (!stop) {
        return res.status(400).json({ success: false, error: { code: 'UNKNOWN_STOP', message: 'A stop does not belong to this trip' } });
      }
      const data: { actual_arrival?: Date | null; actual_departure?: Date | null } = {};
      if (row.actual_arrival) data.actual_arrival = new Date(row.actual_arrival);
      else if (row.actual_arrival === null) { data.actual_arrival = null; data.actual_departure = null; }
      if (row.actual_departure) data.actual_departure = new Date(row.actual_departure);
      else if (row.actual_departure === null) data.actual_departure = null;
      const arrival = data.actual_arrival !== undefined ? data.actual_arrival : stop.actual_arrival;
      const departure = data.actual_departure !== undefined ? data.actual_departure : stop.actual_departure;
      if (arrival && departure && leftBeforeArrived(arrival, departure)) {
        return res.status(400).json({
          success: false,
          // Say both times with their day, so the operator sees what was compared (owner 15 Nov:
          // "the dates are different right? why is it not understanding that?").
          error: {
            code: 'DEPARTURE_BEFORE_ARRIVAL',
            message: `${stop.location_name || 'A stop'}: left ${stampForError(departure, tz)} is before arrived ${stampForError(arrival, tz)}`,
          },
        });
      }
      if (Object.keys(data).length) updates.push({ id: stop.id, data });
      if ((data.actual_arrival === null && stop.actual_arrival) || (data.actual_departure === null && stop.actual_departure)) {
        cleared.push({
          stop_id: stop.id,
          arrival: data.actual_arrival === null ? stop.actual_arrival?.toISOString() ?? null : null,
          departure: data.actual_departure === null ? stop.actual_departure?.toISOString() ?? null : null,
        });
      }
    }

    // Stops the operator still has to fix were left out of the save: their screenshots stay to check.
    const keepPending = new Set((req.body.keep_pending_stop_ids ?? []) as string[]);
    const verifiedBy = isUuid((req as any).user?.id) ? (req as any).user.id : null;
    // A stop sent and kept pending is the first half of one check (the offload on a load's
    // screenshot): the save of the load that follows compares the two.
    await refuseWrongOrder(prisma, tripId, updates.filter((u) => !keepPending.has(u.id)));
    const verified = await prisma.$transaction(async (tx) => {
      for (const u of updates) await tx.tripStop.update({ where: { id: u.id }, data: u.data });
      if (updates.some((u) => u.data.actual_departure)) await alignTripStartToFirstDeparture(tx, tripId);
      // Customer-app screenshots and every other driver send on the trip log (cargo photos of the
      // other companies — Lazin, 15 Nov #9630: "time of other company not saving").
      const where: Prisma.DocumentWhereInput = {
        entity_type: 'Trip',
        entity_id: tripId,
        deletedAt: null,
        status: DocStatus.PendingReview,
        OR: [
          { ai_extracted_json: { path: ['source'], equals: 'external_app_screenshot' } },
          { ai_extracted_json: { path: ['operation'], equals: TRIP_LOG_OPERATION } },
        ],
      };
      // Only screenshots on a stop: one not on any stop has no time row in this sheet, so the
      // operator never checked it. Marking those too made a 4th "screenshot to check" vanish
      // unchecked after three were saved (client 1 Nov, voice note 6939).
      const pending = await tx.document.findMany({ where, select: { id: true, ai_extracted_json: true } });
      const ids = pending.filter((d) => {
        const stopId = (d.ai_extracted_json as any)?.stop_id;
        return typeof stopId === 'string' && !!stopId && !keepPending.has(stopId);
      }).map((d) => d.id);
      return tx.document.updateMany({ where: { id: { in: ids } }, data: { status: DocStatus.Verified, verified_by: verifiedBy } });
    });

    if (cleared.length) {
      void logAuditEvent({ req, action: 'TRIP_STOP_TIMES_CLEARED', entityType: 'Trip', entityId: tripId, metadata: { stops: cleared } });
    }
    res.json({ success: true, data: { stops_updated: updates.length, stops_cleared: cleared.length, screenshots_verified: verified.count } });
  } catch (error) {
    if (error instanceof PlaceLogError) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    logger.error({ err: error }, 'Failed to confirm trip times');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to confirm trip times' } });
  }
};

/**
 * Correct where a stop actually is — its label, its full address, the lane
 * endpoint it belongs to, and its coordinates.
 *
 * This did not exist: once a trip was created, a wrong address was wrong
 * forever, and the driver kept being sent to it. Correcting it mid-trip is the
 * whole point, so in-flight trips are editable.
 *
 * Timestamps are never touched. Moving a pin does not un-arrive a driver, and
 * the delay report reads arrival/departure, which stay exactly as recorded.
 */
export const updateTripStop = async (req: Request, res: Response) => {
  try {
    const { id: rawTripId, stopId } = req.params as { id: string; stopId: string };
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const { location_name, location_address, location_id, lat, lng } = req.body;

    const trip = await prisma.trip.findFirst({
      where: { id: tripId, deletedAt: null },
      select: { id: true, status: true },
    });
    if (!trip) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    // A finished trip is a record of what happened. Rewriting the address after
    // the fact would change where the delivery is reported to have gone, and
    // its invoice is already priced off that lane.
    const FROZEN: TripStatus[] = [TripStatus.Completed, TripStatus.Invoiced, TripStatus.Cancelled];
    if (FROZEN.includes(trip.status)) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'TRIP_CLOSED',
          message: `This trip is ${trip.status.toLowerCase()} — its stops can no longer be changed.`,
        },
      });
    }

    const stop = await prisma.tripStop.findFirst({
      where: { id: stopId, tripId, deletedAt: null },
    });
    if (!stop) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Stop not found on this trip' } });
    }

    if (location_id) {
      const location = await prisma.location.findFirst({ where: { id: location_id, deletedAt: null } });
      if (!location) {
        return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'That location no longer exists' } });
      }
    }

    let latVal: number | null | undefined = undefined;
    let lngVal: number | null | undefined = undefined;
    if (lat !== undefined) {
      latVal = lat != null && !isNaN(Number(lat)) ? Number(lat) : null;
    }
    if (lng !== undefined) {
      lngVal = lng != null && !isNaN(Number(lng)) ? Number(lng) : null;
    }
    if (latVal === 0 && lngVal === 0) {
      latVal = null;
      lngVal = null;
    }

    const updated = await prisma.tripStop.update({
      where: { id: stopId },
      data: {
        ...(location_name !== undefined ? { location_name: String(location_name).trim() || null } : {}),
        ...(location_address !== undefined ? { location_address: String(location_address).trim() || null } : {}),
        ...(location_id !== undefined ? { locationId: location_id || null } : {}),
        ...(req.body.leg_index !== undefined ? { leg_index: Number(req.body.leg_index) } : {}),
        ...(latVal !== undefined ? { location_lat: latVal } : {}),
        ...(lngVal !== undefined ? { location_lng: lngVal } : {}),
        updated_by: (req as any).user?.id ?? null,
      },
      include: { location: { select: { id: true, name: true, address: true, code: true } } },
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    logger.error({ err: error }, 'Failed to update trip stop');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update this stop' } });
  }
};

/**
 * POST /trips/:id/stops/:stopId/pin — the "Set pin" box on a stop. Allowed
 * while the trip is running (that is when a wrong pin costs the most: ETA and
 * arrival detection both read it); refused once the trip is closed.
 */
export const pinStop = async (req: Request, res: Response) => {
  try {
    const { id: rawTripId, stopId } = req.params as { id: string; stopId: string };
    const tripId = isUuid(rawTripId) ? rawTripId : (await resolveTripId(rawTripId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const userId = getValidUuid((req as any).user?.id);
    const { lat, lng, address } = req.body;
    const result = await prisma.$transaction((tx) => pinTripStop(tx, tripId, stopId, { lat, lng, address }, userId));
    res.json({
      success: true,
      data: { stop: result.stop, location_pinned: result.locationPinned, other_trip_count: result.otherTripIds.length },
    });
  } catch (error) {
    if (error instanceof PinError) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    logger.error({ err: error }, 'Failed to pin trip stop');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the pin' } });
  }
};

/**
 * Re-constructs trip stops and schedule (see rules below).
 * Replaces active stops in a single transaction, updates origin/destination,
 * and returns updated trip details with route_timeline.
 * Draft/Scheduled: fully editable. Loading/InTransit/Delayed: only stops not reached yet
 * (else 409 STOP_ALREADY_REACHED). Completed/Invoiced/Cancelled: 409 ROUTE_LOCKED.
 */
export const updateTripStopsRoute = async (req: Request, res: Response) => {
  try {
    const rawTripId = (req.params.id as string || '').trim();
    const tripId = isUuid(rawTripId) ? rawTripId : await resolveTripId(rawTripId);
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    const existingTrip = await prisma.trip.findFirst({
      where: { id: tripId, deletedAt: null },
      select: { id: true, ref_id: true, status: true, customerId: true, planned_start: true, planned_end: true, driverId: true, co_driver_id: true, vehicleId: true, rate_category: true },
    });
    if (!existingTrip) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }

    // Draft/Scheduled: fully editable. Running: only stops not reached yet.
    // Completed/Invoiced/Cancelled: locked. Checked against the stops below.
    const existingStops = await prisma.tripStop.findMany({
      where: { tripId: existingTrip.id, deletedAt: null },
      orderBy: { stop_sequence: 'asc' },
      select: { id: true, stop_sequence: true, leg_index: true, location_name: true, locationId: true, actual_arrival: true, actual_departure: true },
    });
    const lockPlan = planStopsEdit(existingTrip.status, existingStops.map((s) => ({ ...s, location_id: s.locationId })), []);
    if (!lockPlan.ok && lockPlan.code === 'ROUTE_LOCKED') {
      return res.status(409).json({ success: false, error: { code: lockPlan.code, message: lockPlan.message } });
    }

    const {
      origin,
      destination,
      intermediates = [],
      isRound = false,
      returnOrigin,
      returnDestination,
      returnIntermediates = [],
      stops: rawStopsInput,
      date,
      dropoffDate,
      pickupTime,
      dropoffTime,
      planned_start,
      planned_end,
      rate_category: askedCategory,
    } = req.body;

    const createdBy = (req as any).user?.id ?? null;

    let rawStops: any[] = [];
    if (Array.isArray(rawStopsInput) && rawStopsInput.length > 0) {
      rawStops = rawStopsInput;
    } else if (origin || destination) {
      rawStops = buildTripStops({
        origin: typeof origin === 'object' ? origin : { name: String(origin || '') },
        destination: typeof destination === 'object' ? destination : { name: String(destination || '') },
        intermediates: Array.isArray(intermediates)
          ? intermediates.map((i: any) => (typeof i === 'object' ? i : { name: String(i || '') }))
          : [],
        isRound: Boolean(isRound),
        returnOrigin: typeof returnOrigin === 'object' ? returnOrigin : (returnOrigin ? { name: String(returnOrigin) } : undefined),
        returnDestination: typeof returnDestination === 'object' ? returnDestination : (returnDestination ? { name: String(returnDestination) } : undefined),
        returnIntermediates: Array.isArray(returnIntermediates)
          ? returnIntermediates.map((i: any) => (typeof i === 'object' ? i : { name: String(i || '') }))
          : [],
      });
    }

    if (rawStops.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'At least origin and destination stops are required.' } });
    }

    let parsedPlannedStart: Date | null = null;
    if (planned_start && !isNaN(Date.parse(planned_start))) {
      parsedPlannedStart = new Date(planned_start);
    }

    let parsedPlannedEnd: Date | null = null;
    if (planned_end && !isNaN(Date.parse(planned_end))) {
      parsedPlannedEnd = new Date(planned_end);
    }

    // Moving the dates must not double-book the trip's driver or truck (the
    // same rule as picking a driver: no overlap, with a gap between trips).
    const timesMoved =
      (parsedPlannedStart && parsedPlannedStart.getTime() !== existingTrip.planned_start?.getTime()) ||
      (parsedPlannedEnd && parsedPlannedEnd.getTime() !== existingTrip.planned_end?.getTime());
    if (timesMoved) {
      const clash = await findScheduleClash({
        tripId: existingTrip.id,
        start: parsedPlannedStart ?? existingTrip.planned_start,
        end: parsedPlannedEnd ?? existingTrip.planned_end,
        driverIds: [existingTrip.driverId, existingTrip.co_driver_id].filter((x): x is string => !!x),
        vehicleId: existingTrip.vehicleId,
      });
      if (clash) {
        return res.status(409).json({ success: false, error: { code: 'SCHEDULE_CLASH', message: clash.message, details: clash } });
      }
      const leave = await findLeaveClash({
        driverIds: [existingTrip.driverId, existingTrip.co_driver_id],
        start: parsedPlannedStart ?? existingTrip.planned_start,
        end: parsedPlannedEnd ?? existingTrip.planned_end,
      });
      if (leave) return res.status(409).json({ success: false, error: { code: 'DRIVER_ON_LEAVE', message: leave.message, details: leave } });
    }

    // One stop at a time, not Promise.all: a round trip names the same new
    // place twice (A→B, then B→A), and two parallel creates of one Location
    // collide on its unique code — which left one of the stops without its location.
    const resolveStop = async (stop: any) => {
      const stopName = String(stop.location_name ?? stop.name ?? '').trim();
      let locId = stop.location_id || stop.locationId || null;
      let resolvedLoc: any = null;

      if (locId) {
        resolvedLoc = await resolveLocation(prisma, { id: locId, customerId: existingTrip.customerId, skipCanonicalUpdate: true }, createdBy);
        if (resolvedLoc) locId = resolvedLoc.id;
      } else if (stopName) {
        try {
          const loc = await resolveLocation(
            prisma,
            {
              customerId: existingTrip.customerId,
              name: stopName,
              address: String(stop.location_address ?? stop.address ?? '').trim() || null,
              lat: parseOptionalFloat(stop.lat ?? stop.location_lat),
              lng: parseOptionalFloat(stop.lng ?? stop.location_lng),
              skipCanonicalUpdate: !stop.update_canonical_location,
            },
            createdBy
          );
          if (loc) { locId = loc.id; resolvedLoc = loc; }
        } catch (e) {
          logger.warn({ err: e }, 'Failed to resolve location for trip stop edit');
        }
      }

      // A stop sent without coordinates/address (e.g. an intermediate stop,
      // which the edit form only holds as a name) falls back to its Location
      // master record, so rebuilding the route never strips coordinates.
      const hasCoords = parseOptionalFloat(stop.lat ?? stop.location_lat) != null && parseOptionalFloat(stop.lng ?? stop.location_lng) != null;
      const fallback = !hasCoords && resolvedLoc?.lat != null && resolvedLoc?.lng != null
        ? { lat: resolvedLoc.lat, lng: resolvedLoc.lng, coordinate_precision: stop.coordinate_precision || resolvedLoc.coordinate_precision || 'APPROXIMATE' }
        : {};
      const addressFallback = !(stop.location_address ?? stop.address) && resolvedLoc?.address ? { location_address: resolvedLoc.address } : {};

      return { ...stop, ...fallback, ...addressFallback, location_id: locId, location_name: stopName };
    };
    const resolvedStops: any[] = [];
    for (const stop of rawStops) resolvedStops.push(await resolveStop(stop));

    const stopValidation = validateTripStops(resolvedStops);
    if (!stopValidation.isValid) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: stopValidation.error } });
    }

    const plan = planStopsEdit(existingTrip.status, existingStops.map((s) => ({ ...s, location_id: s.locationId })), resolvedStops);
    if (!plan.ok) {
      return res.status(409).json({ success: false, error: { code: plan.code, message: plan.message } });
    }
    const frozenCount = plan.frozenCount;
    // "No return load": without its way back the trip is a single trip from now on (TestFlight 22 Dec, TRP-0637).
    const newCategory = askedCategory ?? kindAfterStopsEdit(existingTrip.rate_category, existingStops, resolvedStops) ?? undefined;
    const routeBefore = existingStops.map((s) => `${s.leg_index}|${s.locationId ?? s.location_name}`).join('>');

    await prisma.$transaction(async (tx) => {
      // 1. Soft-delete old stops — except stops already reached, which keep
      // their arrival times and evidence.
      await tx.tripStop.updateMany({
        where: { tripId: existingTrip.id, deletedAt: null, id: { notIn: plan.frozenIds } },
        data: { deletedAt: new Date() },
      });

      // 2. Insert new stops, numbered after the kept ones
      await tx.tripStop.createMany({
        data: resolvedStops.map((stop: any, index: number) => {
          const rawLat = parseOptionalFloat(stop.lat ?? stop.location_lat);
          const rawLng = parseOptionalFloat(stop.lng ?? stop.location_lng);
          const isValidCoord = rawLat != null && rawLng != null && (rawLat !== 0 || rawLng !== 0) && rawLat >= -90 && rawLat <= 90 && rawLng >= -180 && rawLng <= 180;
          const latVal = isValidCoord ? rawLat : null;
          const lngVal = isValidCoord ? rawLng : null;
          const precisionVal = stop.coordinate_precision || stop.location_coordinate_precision || (latVal == null || lngVal == null ? 'UNKNOWN' : 'APPROXIMATE');
          let stopPlannedArrival: Date | null = null;
          if (stop.planned_arrival && !isNaN(Date.parse(stop.planned_arrival))) {
            stopPlannedArrival = new Date(stop.planned_arrival);
          } else if (index === 0 && parsedPlannedStart) {
            stopPlannedArrival = parsedPlannedStart;
          } else if (index === resolvedStops.length - 1 && parsedPlannedEnd) {
            stopPlannedArrival = parsedPlannedEnd;
          }
          const rawStopType = String(stop.stop_type || (index === 0 ? 'Pickup' : 'Dropoff'));
          const normalizedStopType: StopType = (rawStopType === 'Stop' ? 'Rest' : rawStopType) as StopType;

          return {
            tripId: existingTrip.id,
            stop_sequence: index + 1,
            leg_index: stop.leg_index !== undefined ? Number(stop.leg_index) : 0,
            stop_type: normalizedStopType,
            location_lat: latVal,
            location_lng: lngVal,
            location_coordinate_precision: precisionVal,
            location_name: String(stop.location_name ?? '').trim() || null,
            location_address: String(stop.location_address ?? '').trim() || null,
            locationId: stop.location_id || null,
            planned_arrival: stopPlannedArrival,
          };
        }).slice(frozenCount),
      });

      // 2a. The driver's screenshots go with their stop: it was just made again with a new id (TRP-0661).
      await rehomeStopPhotos(tx, existingTrip.id);

      // 2b. Stops the driver already reached keep their real arrival/departure,
      // but their planned time follows the new plan: a Saturday trip the driver
      // started on Friday can be re-planned to Friday (TestFlight 23 Oct).
      for (let i = 0; i < frozenCount; i++) {
        const raw = resolvedStops[i]?.planned_arrival;
        const planned = i === 0 && parsedPlannedStart ? parsedPlannedStart
          : i === resolvedStops.length - 1 && parsedPlannedEnd ? parsedPlannedEnd
          : raw && !isNaN(Date.parse(raw)) ? new Date(raw) : null;
        // A stop in between can be set Load or Offload after it was reached too (TestFlight 20 Dec,
        // TRP-0548: "option to make offload and load for the following stops").
        const ownType = i > 0 && i < resolvedStops.length - 1 && (resolvedStops[i]?.stop_type === 'Pickup' || resolvedStops[i]?.stop_type === 'Dropoff')
          ? (resolvedStops[i].stop_type as StopType) : null;
        if (planned || ownType) {
          await tx.tripStop.update({ where: { id: plan.frozenIds[i] }, data: { ...(planned ? { planned_arrival: planned } : {}), ...(ownType ? { stop_type: ownType } : {}) } });
        }
      }

      // 3. Update trip planned times — and its kind when the edit changed it: a local duty edited into
      // Riyadh → Makkah is a trip now, so the driver's app shows load / offload, not the duty screen
      // (voice note 20 Dec). The financials keep the same copy, which other screens also read.
      await tx.trip.update({
        where: { id: existingTrip.id },
        data: {
          ...(parsedPlannedStart ? { planned_start: parsedPlannedStart } : {}),
          ...(parsedPlannedEnd ? { planned_end: parsedPlannedEnd } : {}),
          ...(newCategory ? { rate_category: newCategory } : {}),
          updated_by: createdBy,
        },
      });
      if (newCategory) await tx.tripFinancials.updateMany({ where: { tripId: existingTrip.id }, data: { quotation_line_type: newCategory } });
    });
    if (newCategory && newCategory !== existingTrip.rate_category) {
      void logAuditEvent({ req, action: 'TRIP_KIND_CHANGED', entityType: 'Trip', entityId: existingTrip.id, metadata: { from: existingTrip.rate_category ?? null, to: newCategory } });
    }

    // Tell the driver the route changed (running trip, stops actually different).
    const routeAfter = resolvedStops.map((s: any) => `${s.leg_index ?? 0}|${s.location_id ?? s.location_name}`).join('>');
    if (existingTrip.driverId && existingTrip.status !== 'Draft' && routeBefore !== routeAfter && await driverWasTold(existingTrip.driverId, existingTrip.id)) {
      try {
        await createDriverNotification(
          existingTrip.driverId,
          'Route changed',
          `The route of trip ${existingTrip.ref_id ?? ''} was changed. Check your stops.`.replace('  ', ' '),
          'TripRouteChanged',
          'Trip',
          existingTrip.id,
          { tripId: existingTrip.id, ref_id: existingTrip.ref_id, event: 'TripRouteChanged' }
        );
      } catch (err) {
        logger.error({ err }, 'Failed to send driver route-changed notification');
      }
    }

    // Re-fetch updated trip with timeline
    const updatedTrip = await prisma.trip.findFirst({
      where: { id: existingTrip.id, deletedAt: null },
      include: {
        customer: true,
        driver: true,
        vehicle: true,
        stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, include: { location: true } },
        financials: true,
      },
    });

    if (!updatedTrip) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found after update' } });
    }

    res.json({
      success: true,
      data: {
        ...updatedTrip,
        route_timeline: buildTripRouteTimeline(updatedTrip as any),
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to update trip stops/route');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message || 'Failed to update trip route stops' } });
  }
};


const CLASH_IGNORED_STATUSES: TripStatus[] = [TripStatus.Cancelled, TripStatus.Completed, TripStatus.Invoiced];

/**
 * Another open trip with the same driver (or co-driver) or truck whose planned
 * window overlaps [start, end] — with DISPATCH_RULES.bufferHours between trips,
 * as the driver ranking requires when a trip is created. A trip with no end is
 * taken as 4 h long (the ranking's rule).
 */
export async function findScheduleClash(opts: {
  /** The trip being moved (left out of the search); null for a new trip. */
  tripId: string | null;
  start: Date | null;
  end: Date | null;
  driverIds: string[];
  vehicleId: string | null;
  /** Gap required between trips; DISPATCH_RULES.bufferHours unless given (0 = real overlap only). */
  bufferHours?: number;
}): Promise<{ tripId: string; ref: string | null; start: string; end: string | null; by: 'driver' | 'truck'; message: string } | null> {
  if (!opts.start || (!opts.driverIds.length && !opts.vehicleId)) return null;
  const HOUR = 3_600_000;
  const bufferHours = opts.bufferHours ?? DISPATCH_RULES.bufferHours;
  const buffer = bufferHours * HOUR;
  const start = opts.start.getTime();
  const end = (opts.end ?? new Date(start + 4 * HOUR)).getTime();
  const people = opts.driverIds.length
    ? [{ driverId: { in: opts.driverIds } }, { co_driver_id: { in: opts.driverIds } }]
    : [];
  const candidates = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      ...(opts.tripId ? { id: { not: opts.tripId } } : {}),
      status: { notIn: CLASH_IGNORED_STATUSES },
      // Anything starting before this trip ends; a trip longer than 30 days is not a thing here.
      planned_start: { lt: new Date(end + buffer), gt: new Date(start - 30 * 24 * HOUR) },
      OR: [...people, ...(opts.vehicleId ? [{ vehicleId: opts.vehicleId }] : [])],
    },
    select: {
      id: true, ref_id: true, planned_start: true, planned_end: true, driverId: true, co_driver_id: true, vehicleId: true,
      driver: { select: { first_name: true, last_name: true } },
      vehicle: { select: { plate_number: true } },
    },
    orderBy: { planned_start: 'asc' },
  });
  const hit = candidates.find((t) => {
    const s = t.planned_start!.getTime();
    const e = t.planned_end ? t.planned_end.getTime() : s + 4 * HOUR;
    return s < end + buffer && e > start - buffer;
  });
  if (!hit) return null;
  const byDriver = opts.driverIds.some((d) => d === hit.driverId || d === hit.co_driver_id);
  const who = byDriver
    ? `${[hit.driver?.first_name, hit.driver?.last_name].filter(Boolean).join(' ') || 'The driver'} is`
    : `Truck ${hit.vehicle?.plate_number ?? ''} is`.replace('  ', ' ');
  return {
    tripId: hit.id,
    ref: hit.ref_id,
    start: hit.planned_start!.toISOString(),
    end: hit.planned_end?.toISOString() ?? null,
    by: byDriver ? 'driver' : 'truck',
    message: bufferHours > 0
      ? `${who} already on ${hit.ref_id ?? 'another trip'} at that time (trips need a ${bufferHours} h gap). Pick another date, or change the driver or truck first.`
      : `${who} already on ${hit.ref_id ?? 'another trip'} at that time. Pick another time, or another driver or truck.`,
  };
}

/** Trip statuses where the assigned driver/vehicle are actively held as `OnTrip`. */
const IN_FLIGHT_STATUSES: TripStatus[] = [
  TripStatus.Scheduled, TripStatus.Loading, TripStatus.InTransit, TripStatus.Delayed,
];

export function isFinanciallyProtectedTrip(trip: {
  status: string;
  is_post_trip_settled?: boolean | null;
  paid_amount?: any;
}): boolean {
  const statusUpper = (trip.status || '').trim().toUpperCase();
  if (statusUpper === 'INVOICED' || statusUpper === 'PAID') {
    return true;
  }
  if (trip.is_post_trip_settled === true) {
    return true;
  }
  if (trip.paid_amount !== null && trip.paid_amount !== undefined && Number(trip.paid_amount) > 0) {
    return true;
  }
  return false;
}

export const bulkDeleteTrips = async (req: Request, res: Response) => {
  try {
    const { ids } = req.body;
    const userId = (req as any).user?.id;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No IDs provided' } });
    }

    const allTrips = await prisma.trip.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        ref_id: true,
        status: true,
        is_post_trip_settled: true,
        paid_amount: true,
        driverId: true,
        vehicleId: true,
      },
    });

    // A reviewed (settled) Completed trip may be deleted; invoiced / paid ones are kept.
    const eligibleTrips = allTrips.filter((t) => !blocksTripDelete(t));
    const blockedTrips = allTrips.filter((t) => blocksTripDelete(t));

    if (eligibleTrips.length === 0) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'PROTECTED_TRIP',
          message: 'Selected trip(s) cannot be deleted because they are invoiced or paid.',
        },
        data: {
          deletedCount: 0,
          skippedCount: blockedTrips.length,
          skippedTrips: blockedTrips.map((t) => ({
            id: t.id,
            ref_id: t.ref_id,
            reason: 'Trip is invoiced or paid',
          })),
        },
      });
    }

    const eligibleIds = eligibleTrips.map((t) => t.id);

    // Soft-delete renames ref_id TRP-XXXX -> TRP-DEL-XXXX to free the number for reuse. A
    // trip number can be reused after its original holder is deleted, so a later trip that
    // reused the same number can collide with an already-deleted TRP-DEL-XXXX row on this
    // rename. Postgres poisons the whole transaction on the first failed query inside it
    // (25P02 "current transaction is aborted"), so a collision can't be retried mid-
    // transaction — resolve every ref_id up front, before the transaction opens, so the
    // transaction itself never has anything to fail on.
    const intendedRefIds = eligibleTrips.map((t) =>
      t.ref_id && t.ref_id.startsWith('TRP-') && !t.ref_id.startsWith('TRP-DEL-')
        ? t.ref_id.replace('TRP-', 'TRP-DEL-')
        : t.ref_id
    );
    const conflicting = await prisma.trip.findMany({
      where: { ref_id: { in: intendedRefIds.filter((r): r is string => !!r) } },
      select: { ref_id: true },
    });
    const takenRefIds = new Set(conflicting.map((t) => t.ref_id));
    const finalRefIds = new Map<string, string | null>(); // tripId -> new ref_id
    eligibleTrips.forEach((trip, i) => {
      const intended = intendedRefIds[i];
      finalRefIds.set(trip.id, intended && takenRefIds.has(intended) ? `${intended}-${trip.id.slice(0, 8)}` : intended);
    });

    await prisma.$transaction(async (tx) => {
      for (const trip of eligibleTrips) {
        await tx.trip.update({
          where: { id: trip.id },
          data: {
            ref_id: finalRefIds.get(trip.id) ?? trip.ref_id,
            isActive: false,
            deletedAt: new Date(),
            deleted_by: getValidUuid(userId),
          },
        });
      }

      // Release driver / vehicle if soft-deleting in-flight trips
      const inFlightTrips = eligibleTrips.filter((t) => IN_FLIGHT_STATUSES.includes(t.status as TripStatus));
      const driverIds = [...new Set(inFlightTrips.map((t) => t.driverId).filter((id): id is string => !!id))];
      const vehicleIds = [...new Set(inFlightTrips.map((t) => t.vehicleId).filter((id): id is string => !!id))];

      // The deleted trips no longer count (deletedAt set above).
      await releaseDriversIfFree(tx, driverIds);
      await releaseVehiclesIfFree(tx, vehicleIds);
    });

    void notifyCompletedTripsDeleted(eligibleTrips, getValidUuid(userId));

    const skippedReasons = blockedTrips.map((t) => ({
      id: t.id,
      ref_id: t.ref_id,
      reason: 'Trip is invoiced or paid',
    }));

    res.json({
      success: true,
      data: {
        deletedCount: eligibleTrips.length,
        skippedCount: blockedTrips.length,
        skippedTrips: skippedReasons,
        message:
          blockedTrips.length > 0
            ? `Soft-deleted ${eligibleTrips.length} trip(s). ${blockedTrips.length} trip(s) were protected from deletion (invoiced/paid).`
            : `Successfully soft-deleted ${eligibleTrips.length} trip(s)`,
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to soft delete trips');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to bulk delete trips' } });
  }
};

export const bulkUpdateTripStatus = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { ids, status } = req.body;

    if (!Array.isArray(ids) || ids.length === 0 || !status) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'IDs and status are required' } });
    }
    if (!Object.values(TripStatus).includes(status)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid status' } });
    }

    const { updated, skipped, affectedTrips } = await prisma.$transaction(async (tx) => {
      const trips = await tx.trip.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: { id: true, ref_id: true, status: true, driverId: true, vehicleId: true },
      });

      const validIds = trips.filter((t) => isValidTransition(t.status, status)).map((t) => t.id);
      const skippedCount = trips.length - validIds.length;

      if (validIds.length === 0) return { updated: 0, skipped: skippedCount, affectedTrips: [] };

      // Completing a trip always goes through the shared helper so bulk
      // completion also generates invoices, same as the single-trip path.
      if (status === TripStatus.Completed) {
        for (const id of validIds) {
          await completeTripAndInvoice(tx, id, userId);
        }
        return { updated: validIds.length, skipped: skippedCount, affectedTrips: [] };
      }

      await tx.trip.updateMany({
        where: { id: { in: validIds } },
        data: { status: status as TripStatus, updated_by: userId },
      });
      // Same as the single-trip update: reopening a completed trip asks about extra charges again.
      const reopened = trips.filter((t) => validIds.includes(t.id) && t.status === TripStatus.Completed).map((t) => t.id);
      if (reopened.length && status !== TripStatus.Invoiced) {
        await tx.trip.updateMany({ where: { id: { in: reopened } }, data: { is_post_trip_settled: false } });
      }

      const affected = trips.filter((t) => validIds.includes(t.id));

      // Same release rule as the single-trip update: Cancelled frees the
      // driver/vehicle back to Available.
      if (status === TripStatus.Cancelled) {
        const driverIds = [...new Set(affected.map((t) => t.driverId).filter((id): id is string => !!id))];
        const vehicleIds = [...new Set(affected.map((t) => t.vehicleId).filter((id): id is string => !!id))];
        await releaseDriversIfFree(tx, driverIds);
        await releaseVehiclesIfFree(tx, vehicleIds);
      }

      return { updated: validIds.length, skipped: skippedCount, affectedTrips: affected };
    });

    if (status === TripStatus.Cancelled && affectedTrips?.length) {
      for (const t of affectedTrips) {
        if (t.driverId && await driverWasTold(t.driverId, t.id)) {
          try {
            await createDriverNotification(
              t.driverId,
              'Trip Cancelled',
              `Trip ${t.ref_id ?? ''} has been cancelled.`.replace('  ', ' '),
              'TripCancelled',
              'Trip',
              t.id,
              { tripId: t.id, ref_id: t.ref_id, event: 'TripCancelled' }
            );
          } catch (err) {
            logger.error({ err }, 'Failed to send driver cancellation notification on bulk update');
          }
        }
      }
    }

    res.json({
      success: true,
      data: {
        message: skipped > 0
          ? `Updated ${updated} trip(s); skipped ${skipped} with an invalid status transition`
          : `Successfully updated ${updated} trips`,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Failed to bulk update trips` } });
  }
};

export const bulkAssignTrips = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { trip_ids, driver_id, vehicle_id, status, rate_category } = req.body;

    if (!Array.isArray(trip_ids) || trip_ids.length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'trip_ids array is required and must not be empty' },
      });
    }

    const updateData: any = {
      ...(userId ? { updated_by: userId } : {}),
    };

    if (driver_id !== undefined) {
      if (driver_id && driver_id !== 'unassigned') {
        updateData.driverId = driver_id;
      } else {
        updateData.driverId = null;
      }
    }

    if (vehicle_id !== undefined) {
      if (vehicle_id && vehicle_id !== 'unassigned') {
        updateData.vehicleId = vehicle_id;
      } else {
        updateData.vehicleId = null;
      }
    }

    if (status && Object.values(TripStatus).includes(status)) {
      updateData.status = status;
    }

    if (rate_category !== undefined && typeof rate_category === 'string') {
      updateData.rate_category = rate_category;
    }

    await prisma.trip.updateMany({
      where: { id: { in: trip_ids }, deletedAt: null },
      data: updateData,
    });
    // One of our trucks takes over from a rented one: its rent goes with it.
    if (updateData.vehicleId) await prisma.tripSubcontract.deleteMany({ where: { tripId: { in: trip_ids }, trip: { is_third_party: false } } });

    res.json({
      success: true,
      data: {
        message: `Successfully updated ${trip_ids.length} trip(s)`,
        count: trip_ids.length,
      },
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to bulk assign trips');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: error.message || 'Failed to bulk assign trips' },
    });
  }
};

/**
 * Get all completed trips pending post-trip financial settlement / waiting-labor check
 */

/**
 * Completed trips nobody has answered "any extra charges?" for yet — the
 * Operations Assistant's queue. One operator's answer clears a trip for
 * everyone (`is_post_trip_settled`). Invoiced trips are left out: a charge
 * added after the invoice would never be billed. Slim select (no base64
 * customer logos) because the assistant polls this.
 */
export const getUnsettledCompletedTrips = async (req: Request, res: Response) => {
  try {
    // How far back it looks is set in Settings → Assistant (older trips are left to the trip pages).
    const settingsRow = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { assistantConfig: true } });
    const { lookbackDays } = normalizeAssistantConfig(settingsRow?.assistantConfig).reports.extraCharges;
    const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
    // Trips the office put off for later ("Later") on this phone are left out of the page and the
    // count: with 100+ waiting, the first page could be all put-off trips, so the button read "53"
    // and opened on "That's everything" (TestFlight 15 Nov).
    const exclude = String(req.query.exclude ?? '').split(',').map((x) => x.trim()).filter((x) => isUuid(x)).slice(0, 500);
    const where: Prisma.TripWhereInput = {
      deletedAt: null,
      status: TripStatus.Completed,
      is_post_trip_settled: false,
      OR: [{ actual_end: { gte: since } }, { actual_end: null, planned_start: { gte: since } }],
      ...(exclude.length ? { id: { notIn: exclude } } : {}),
    };
    const [trips, count] = await Promise.all([
      prisma.trip.findMany({
        where,
        select: {
          id: true,
          ref_id: true,
          status: true,
          customerId: true,
          quotationId: true,
          billing_amount: true,
          planned_start: true,
          actual_end: true,
          rate_category: true,
          is_third_party: true,
          subcontract: { select: { driverName: true, vehiclePlate: true, provider: { select: { name: true } } } },
          customer: { select: { id: true, name: true } },
          driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true } },
          vehicle: { select: { id: true, plate_number: true } },
          stops: {
            select: {
              stop_type: true, stop_sequence: true, leg_index: true, location_name: true, location: { select: { name: true } },
              // Arrival → departure is how long the truck waited — the assistant's waiting-time hint.
              actual_arrival: true, actual_departure: true,
            },
            orderBy: { stop_sequence: 'asc' },
          },
          charges: { select: { id: true, charge_type: true, amount: true } },
        },
        orderBy: [{ actual_end: { sort: 'desc', nulls: 'last' } }, { planned_start: 'desc' }],
        take: 100,
      }),
      prisma.trip.count({ where }),
    ]);

    // What each customer in the queue usually gets charged extra (last 120 days),
    // so the assistant can put the likely charges first.
    const customerIds = [...new Set(trips.map((t) => t.customerId).filter((id): id is string => Boolean(id)))];
    const habits: Record<string, { charge_type: string; times: number; last_rate: number }[]> = {};
    if (customerIds.length > 0) {
      const recent = await prisma.tripCharge.findMany({
        where: {
          createdAt: { gte: new Date(Date.now() - 120 * 24 * 60 * 60 * 1000) },
          trip: { customerId: { in: customerIds }, deletedAt: null },
        },
        select: { charge_type: true, rate: true, createdAt: true, trip: { select: { customerId: true } } },
        orderBy: { createdAt: 'desc' },
        take: 3000,
      });
      const byCustomer = new Map<string, Map<string, { times: number; last_rate: number }>>();
      for (const c of recent) {
        const cid = c.trip.customerId;
        if (!cid) continue;
        const types = byCustomer.get(cid) ?? new Map();
        const seen = types.get(c.charge_type);
        // Newest first, so the first rate seen is the latest one used.
        types.set(c.charge_type, { times: (seen?.times ?? 0) + 1, last_rate: seen?.last_rate ?? Number(c.rate) });
        byCustomer.set(cid, types);
      }
      for (const [cid, types] of byCustomer) {
        habits[cid] = [...types.entries()]
          .map(([charge_type, v]) => ({ charge_type, ...v }))
          .sort((a, b) => b.times - a.times)
          .slice(0, 5);
      }
    }

    res.json({ success: true, data: trips, count, habits });
  } catch (error) {
    logger.error({ err: error }, 'Failed to fetch unsettled completed trips');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to fetch unsettled trips' } });
  }
};

/**
 * Answer "any extra charges?" for one completed trip: ADDS the given sub-charges
 * (billed to the customer) to whatever the trip already has, and marks the trip
 * reviewed. An empty list means "no extra charges". If another operator already
 * answered, nothing is added (409) — one answer per trip is enough.
 */
export const reviewTripCharges = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const charges = (req.body.charges || []) as { surchargeRuleId?: string | null; charge_type: string; unit?: string | null; rate: number; quantity: number; driver_share?: number }[];
    const userId = (req as any).user?.id;

    const result = await prisma.$transaction(async (tx) => {
      // Claim the trip first so two operators answering at once can't both add charges.
      const claimed = await tx.trip.updateMany({
        where: { id: tripId, deletedAt: null, status: TripStatus.Completed, is_post_trip_settled: false },
        data: { is_post_trip_settled: true, updated_by: userId },
      });
      if (claimed.count === 0) {
        const trip = await tx.trip.findUnique({ where: { id: tripId }, select: { status: true, is_post_trip_settled: true, deletedAt: true } });
        if (!trip || trip.deletedAt) throw new Error('NOT_FOUND');
        throw new Error(trip.is_post_trip_settled ? 'ALREADY_REVIEWED' : 'NOT_COMPLETED');
      }
      const own = await tx.trip.findUnique({ where: { id: tripId }, select: { driver_payout: true, is_third_party: true } });
      let driverShares = 0;
      for (const c of charges) {
        const amount = Math.round(c.rate * c.quantity * 100) / 100;
        // Only our own drivers get a share; a hired truck is paid through its subcontract.
        const driver_share = own?.is_third_party ? 0 : chargeDriverShare(amount, c.driver_share);
        driverShares += driver_share;
        await tx.tripCharge.create({
          data: {
            tripId,
            surchargeRuleId: getValidUuid(c.surchargeRuleId) || null,
            charge_type: c.charge_type.trim(),
            unit: c.unit ? c.unit.trim() || null : null,
            rate: c.rate,
            quantity: c.quantity,
            amount,
            driver_share,
            created_by: userId,
          },
        });
      }
      // The driver's part of the extras goes into his pay for this trip.
      if (driverShares > 0) {
        await tx.trip.update({
          where: { id: tripId },
          data: { driver_payout: Math.round((Number(own?.driver_payout ?? 0) + driverShares) * 100) / 100 },
        });
      }
      return tx.trip.findUnique({ where: { id: tripId }, select: { id: true, ref_id: true, is_post_trip_settled: true, driver_payout: true, charges: true } });
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    if (error.message === 'ALREADY_REVIEWED') {
      return res.status(409).json({ success: false, error: { code: 'ALREADY_REVIEWED', message: 'Another operator already answered for this trip' } });
    }
    if (error.message === 'NOT_COMPLETED') {
      return res.status(409).json({ success: false, error: { code: 'NOT_COMPLETED', message: 'Only completed (not yet invoiced) trips take extra charges here' } });
    }
    logger.error({ err: error }, 'Failed to review trip charges');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the extra charges' } });
  }
};

/**
 * Update post-trip financial fields (itemised charges, Trip Charges, Carrier)
 * and automatically update linked Invoice total.
 *
 * `charges`, when sent, REPLACES the trip's entire itemised charge list —
 * the settlement UI always submits the full set it's showing, not a diff, so
 * delete-then-recreate is simpler and safer than trying to reconcile which
 * lines changed. Omitting `charges` entirely leaves the existing lines alone
 * (e.g. a request that only updates carrier_name).
 */
export const updateTripFinancials = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : (await resolveTripId(rawId));
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const {
      charges,
      trip_charges,
      billing_amount,
      carrier_name,
      awb_number,
      vehicle_type,
      is_post_trip_settled = true,
    } = req.body;

    if (charges !== undefined && !Array.isArray(charges)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: '"charges" must be an array' } });
    }
    // The truck class the trip runs with (TestFlight 17 Dec: "created at 10 ton, later changed to 5 ton").
    if (vehicle_type !== undefined && vehicle_type !== null && (typeof vehicle_type !== 'string' || vehicle_type.trim().length > 60)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: '"vehicle_type" must be a truck class of up to 60 characters' } });
    }

    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({
        where: { id: tripId, deletedAt: null },
        include: { charges: { select: { charge_type: true, amount: true, driver_share: true } } },
      });

      if (!trip) throw new Error('NOT_FOUND');
      const sharesBefore = sumDriverShares(trip.charges);
      let sharesAfter = sharesBefore;
      // A line sent without driver_share (a screen or app build that doesn't know the split)
      // keeps the share its old line had, matched by charge type and amount, so resending the
      // list never cuts the driver's pay by accident.
      const oldShares = trip.charges.filter((c) => Number(c.driver_share) > 0)
        .map((c) => ({ key: `${c.charge_type.trim().toLowerCase()}|${Number(c.amount).toFixed(2)}`, share: Number(c.driver_share) }));
      const keptShare = (type: string, amount: number) => {
        const i = oldShares.findIndex((o) => o.key === `${type.trim().toLowerCase()}|${amount.toFixed(2)}`);
        return i < 0 ? 0 : oldShares.splice(i, 1)[0].share;
      };

      // Auto-fill the driver payout only when the caller didn't send one —
      // see resolveDriverPayout() for the actual rule. Prisma accepts a
      // number for a Decimal field write, so nextTripCharges stays a plain
      // number through storage below.
      const nextTripCharges = resolveDriverPayout({
        currentDriverPayout: trip.driver_payout ?? (trip as any).driver_charge,
        isThirdParty: trip.is_third_party,
        subcontractCost: (trip as any).subcontract?.cost ?? (trip as any).third_party_cost,
        requestedPayoutRaw: req.body.driver_payout !== undefined ? req.body.driver_payout : (req.body.driver_charge !== undefined ? req.body.driver_charge : trip_charges),
      });

      if (charges !== undefined) {
        sharesAfter = 0;
        await tx.tripCharge.deleteMany({ where: { tripId: trip.id } });
        if (charges.length > 0) {
          for (const c of charges) {
            const quantity = parseOptionalFloat(c.quantity) ?? 1;
            const rate = parseOptionalFloat(c.rate) ?? 0;
            const chargeType = String(c.charge_type || '').trim() || 'Charge';
            const unitVal = c.unit ? String(c.unit).trim() || null : null;
            let ruleId = getValidUuid(c.surchargeRuleId) || null;

            if (!ruleId && c.save_as_rule && trip.customerId) {
              const existingRule = await tx.surchargeRule.findFirst({
                where: {
                  customerId: trip.customerId,
                  charge_type: chargeType,
                  rate,
                  unit: unitVal,
                  deletedAt: null,
                },
              });
              if (existingRule) {
                ruleId = existingRule.id;
              } else {
                const createdRule = await tx.surchargeRule.create({
                  data: {
                    customerId: trip.customerId,
                    quotationId: trip.quotationId || null,
                    charge_type: chargeType,
                    unit: unitVal,
                    rate,
                    currency: 'SAR',
                    is_active: true,
                    created_by: (req as any).user?.id,
                  },
                });
                ruleId = createdRule.id;
              }
            }

            const amount = parseOptionalFloat(c.amount) ?? quantity * rate;
            // Only our own drivers get a share; a hired truck is paid through its subcontract.
            const driver_share = trip.is_third_party ? 0
              : chargeDriverShare(amount, c.driver_share !== undefined && c.driver_share !== null ? c.driver_share : keptShare(chargeType, amount));
            sharesAfter += driver_share;
            await tx.tripCharge.create({
              data: {
                tripId: trip.id,
                surchargeRuleId: ruleId,
                charge_type: chargeType,
                unit: unitVal,
                rate,
                quantity,
                amount,
                driver_share,
                created_by: (req as any).user?.id,
              },
            });
          }
        }
      }

      // Only the truck class sent: change nothing else (not the payout, not "settled").
      const classOnly = vehicle_type !== undefined && Object.keys(req.body ?? {}).every((k) => k === 'vehicle_type');
      if (classOnly) {
        return tx.trip.update({
          where: { id: tripId },
          data: { vehicle_type: vehicle_type ? String(vehicle_type).trim() || null : null, updated_by: (req as any).user?.id },
          include: { customer: true, driver: true, vehicle: true, charges: true },
        });
      }

      // The pay sent (or kept) already holds the drivers' parts of the old charges, so only the
      // change in those parts moves it: a share added raises the pay, a share removed lowers it.
      const shareChange = trip.is_third_party ? 0 : Math.round((sharesAfter - sharesBefore) * 100) / 100;
      const driverPayout = Math.max(0, Math.round((Number(nextTripCharges) + shareChange) * 100) / 100);

      const updatedTrip = await tx.trip.update({
        where: { id: tripId },
        data: {
          driver_payout: driverPayout,
          billing_amount: billing_amount !== undefined ? (parseOptionalFloat(billing_amount) ?? 0) : trip.billing_amount,
          carrier_name: carrier_name !== undefined ? carrier_name : trip.carrier_name,
          awb_number: awb_number !== undefined ? (awb_number ? String(awb_number).trim() : null) : trip.awb_number,
          ...(vehicle_type !== undefined ? { vehicle_type: vehicle_type ? String(vehicle_type).trim() || null : null } : {}),
          is_post_trip_settled: Boolean(is_post_trip_settled),
          updated_by: (req as any).user?.id,
        },
        include: { customer: true, driver: true, vehicle: true, charges: true },
      });

      return updatedTrip;
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    logger.error({ err: error }, 'Failed to update trip financials');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update trip financials' } });
  }
};


/**
 * Adds one charge line (never replaces the list) and/or raises the driver
 * payout after a stop was added to an existing trip. Does not touch the
 * quotation or the trip's billing amount, nor the "settled" flag.
 */
export const addExtraStopCharge = async (req: Request, res: Response) => {
  try {
    const rawId = req.params.id as string;
    const tripId = isUuid(rawId) ? rawId : await resolveTripId(rawId);
    if (!tripId) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    const userId = (req as any).user?.id;
    const { charge, driver_payout_increase } = req.body as {
      charge?: { surchargeRuleId?: string | null; charge_type: string; unit?: string | null; rate: number; quantity: number };
      driver_payout_increase?: number;
    };

    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({ where: { id: tripId, deletedAt: null }, select: { id: true, status: true, driver_payout: true } });
      if (!trip) throw new Error('NOT_FOUND');
      if (trip.status === TripStatus.Invoiced || trip.status === TripStatus.Cancelled) throw new Error('LOCKED');
      if (charge) {
        await tx.tripCharge.create({
          data: {
            tripId,
            surchargeRuleId: getValidUuid(charge.surchargeRuleId) || null,
            charge_type: charge.charge_type.trim(),
            unit: charge.unit ? charge.unit.trim() || null : null,
            rate: charge.rate,
            quantity: charge.quantity,
            amount: Math.round(charge.rate * charge.quantity * 100) / 100,
            created_by: userId,
          },
        });
      }
      if (driver_payout_increase) {
        await tx.trip.update({
          where: { id: tripId },
          data: { driver_payout: Math.round((Number(trip.driver_payout ?? 0) + driver_payout_increase) * 100) / 100, updated_by: userId },
        });
      }
      return tx.trip.findUnique({ where: { id: tripId }, select: { id: true, ref_id: true, driver_payout: true, charges: true } });
    });
    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
    }
    if (error.message === 'LOCKED') {
      return res.status(409).json({ success: false, error: { code: 'ROUTE_LOCKED', message: 'This trip is invoiced or cancelled' } });
    }
    logger.error({ err: error }, 'Failed to add extra stop charge');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save the extra stop charge' } });
  }
};

/* ─── Monthly board ───────────────────────────────────────────────────────
 *
 * A month of work seen the way it is actually sold: "this company gets N trips
 * this month", with a driver and a truck assigned per day. The trip ledger
 * answers "what is running right now" — it is paginated, sorted by status and
 * flat, so it cannot answer "who is covering ARKAN on the 14th" without the
 * operator scrolling and mentally regrouping. This returns the whole month in
 * one response, already grouped customer → day, so the page never pages.
 *
 * A trip's day is its planned_start, falling back to createdAt when the trip
 * was created without one — the same rule getTrips' date filter uses, so the
 * ledger and this board can never disagree about which month a trip is in.
 */

/** A month of trips is bounded work; this only guards against a runaway query. */
const MONTHLY_BOARD_TRIP_CAP = 5000;

export const getMonthlyTripBoard = async (req: Request, res: Response) => {
  try {
    const {
      month: monthParam,
      customer_id,
      driver_id,
      vehicle_id,
      status,
      rate_category,
      vehicle_type,
      billing_type,
      search,
    } = req.query;

    const { month, start, end } = resolveMonth(monthParam);

    const whereClause: Prisma.TripWhereInput = {
      deletedAt: null,
      AND: [
        {
          OR: [
            { planned_start: { gte: start, lte: end } },
            { AND: [{ planned_start: null }, { createdAt: { gte: start, lte: end } }] },
          ],
        },
        ...(buildSearchAnd(search, TRIP_SEARCH_FIELDS) as Prisma.TripWhereInput[]),
      ],
    };

    if (customer_id && isUuid(customer_id)) whereClause.customerId = customer_id as string;
    if (driver_id && isUuid(driver_id)) whereClause.driverId = driver_id as string;
    if (vehicle_id && isUuid(vehicle_id)) whereClause.vehicleId = vehicle_id as string;
    if (typeof status === 'string' && status.trim()) {
      const values = tripStatusesOf(status);
      whereClause.status = values.length === 1 ? values[0] : { in: values };
    }
    // The tier/category a trip was booked under is copied onto the trip at
    // creation, but older trips predate those columns and only carry it on
    // their rate card — so match either place, otherwise filtering by
    if (typeof rate_category === 'string' && rate_category.trim()) {
      const value = rate_category.trim();
      (whereClause.AND as Prisma.TripWhereInput[]).push({
        OR: [{ rate_category: value }, { AND: [{ rate_category: null }, { quotation: { line_type: value } }] }],
      });
    }
    if (typeof vehicle_type === 'string' && vehicle_type.trim()) {
      const value = vehicle_type.trim();
      (whereClause.AND as Prisma.TripWhereInput[]).push({
        OR: [{ vehicle_type: value }, { AND: [{ vehicle_type: null }, { quotation: { OR: [{ source_vehicle_label: value }, { vehicle_class: value }] } }] }],
      });
    }
    if (typeof billing_type === 'string' && billing_type.trim()) {
      const value = billing_type.trim();
      (whereClause.AND as Prisma.TripWhereInput[]).push({
        OR: [{ operation_type: value }, { AND: [{ operation_type: null }, { quotation: { operation_type: value } }] }],
      });
    }

    const trips = await prisma.trip.findMany({
      where: whereClause,
      take: MONTHLY_BOARD_TRIP_CAP,
      orderBy: [{ planned_start: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        ref_id: true,
        status: true,
        planned_start: true,
        planned_end: true,
        set_day: true,
        actual_start: true,
        actual_end: true,
        is_third_party: true,
        driver_workflow_state: true,
        createdAt: true,
        customerId: true,
        vehicle_type: true,
        rate_category: true,
        operation_type: true,
        billing_amount: true,
        driver_payout: true,
        quotationId: true,
        customer: { select: { id: true, name: true, contact_phone: true, logo_url: true } },
        driver: { select: { id: true, ref_id: true, first_name: true, last_name: true, phone_primary: true, avatar_url: true } },
        vehicle: { select: { id: true, ref_id: true, plate_number: true, asset_type: true } },
        subcontract: { select: { driverName: true, driverPhone: true, vehiclePlate: true, provider: { select: { name: true } } } },
        quotation: {
          select: {
            id: true, name: true, rate: true, currency: true,
            source_vehicle_label: true, vehicle_class: true, line_type: true, operation_type: true, pricing_basis: true,
          },
        },
        stops: {
          where: { deletedAt: null },
          orderBy: { stop_sequence: 'asc' },
          select: {
            stop_sequence: true, stop_type: true, location_name: true, actual_arrival: true, actual_departure: true, leg_index: true,
            planned_arrival: true, location_lat: true, location_lng: true,
            location: { select: { id: true, name: true, code: true, lat: true, lng: true } },
          },
        },
      },
    });
    const boardNow = Date.now();
    const setNos = await setNumbersOf(trips.map((t) => t.id));

    // Screenshots still to check, per trip — shown on each Monthly sets card (TestFlight 14 Nov:
    // "show if any time stamp should be confirmed").
    const toCheckRows = trips.length
      ? await prisma.document.findMany({
          // Screenshots and trip-log photos (every company, Lazin #9848); these are this board's
          // trips (today's sets), so no age limit is needed.
          where: { ...PENDING_SEND_WHERE, entity_id: { in: trips.map((t) => t.id) } },
          select: { entity_id: true },
        })
      : [];
    const toCheckByTrip = new Map<string, number>();
    for (const d of toCheckRows) if (d.entity_id) toCheckByTrip.set(d.entity_id, (toCheckByTrip.get(d.entity_id) ?? 0) + 1);

    type BoardTrip = ReturnType<typeof toBoardTrip>;

    function toBoardTrip(trip: (typeof trips)[number]) {
      // A round trip's destination is where it turns back, not the last drop-off back home
      // (Monthly sets showed "RIYADH>>>RIYADH (LOCAL)" for Riyadh → Hofuf → Riyadh) — shared-types tripEnds.
      const ends = tripEnds(trip.stops, trip.rate_category ?? trip.quotation?.line_type ?? null);
      const pickup = ends.from ?? trip.stops.find((s) => s.stop_type === StopType.Pickup) ?? trip.stops[0] ?? null;
      const dropoff = ends.to ?? [...trip.stops].reverse().find((s) => s.stop_type === StopType.Dropoff) ?? null;
      const day = trip.planned_start ?? trip.createdAt;

      return {
        id: trip.id,
        ref_id: trip.ref_id,
        status: trip.status,
        date: toDayKey(day),
        planned_start: trip.planned_start,
        planned_end: trip.planned_end,
        // The monthly set the office put this trip in (null = automatic, 06:00 rule).
        set_day: trip.set_day ? trip.set_day.toISOString().slice(0, 10) : null,
        set_no: setNos.get(trip.id) ?? null,
        actual_start: trip.actual_start,
        actual_end: trip.actual_end,
        driver_workflow_state: trip.driver_workflow_state ?? null,
        date_is_inferred: trip.planned_start === null,
        driver: trip.driver
          ? {
              id: trip.driver.id,
              ref_id: trip.driver.ref_id,
              name: `${trip.driver.first_name} ${trip.driver.last_name}`.trim(),
              phone_primary: trip.driver.phone_primary,
              avatar_url: trip.driver.avatar_url ?? null,
            }
          : null,
        // A duty counts its real loads / offloads, not the Riyadh → Riyadh it was booked with
        // ("0/2 stops" on every duty card, owner 1 Dec) — shared-types dutyStopsShown.
        stops: (() => {
          const duty = tripDutyCategory(trip.rate_category, trip.quotation?.line_type);
          const shown = dutyStopsShown(trip.stops, [duty]);
          return { done: shown.filter((s) => s.actual_arrival).length, total: shown.length, ...(duty || trip.is_third_party ? {} : { missing: stopsWithoutTime(shown, trip.status) }) };
        })(),
        // Left the loading (or reached a later stop): read from the stops, the status can lag (TRP-0618).
        loaded: (() => {
          if (tripDutyCategory(trip.rate_category, trip.quotation?.line_type)) return false;
          const at = pickup ? trip.stops.indexOf(pickup) : -1;
          if (at < 0) return false;
          return !!pickup!.actual_departure || trip.stops.slice(at + 1).some((s) => s.actual_arrival);
        })(),
        to_check: toCheckByTrip.get(trip.id) ?? 0,
        // Late against the transit time: a leg running late now, or a finished trip that went over
        // (TestFlight 19 Dec: "first leg is delayed .. show it", "trip was delayed, show it as completed (delayed)").
        transit: monthlyBoardTransit({ ...trip, rate_category: trip.rate_category ?? trip.quotation?.line_type ?? null }, boardNow),
        // Last stop reached, next stop and its due time (owner 21 Dec: "which stop completed, which stop going, loaded, due time").
        progress: boardProgress({ ...trip, rate_category: trip.rate_category ?? trip.quotation?.line_type ?? null }, boardNow),
        vehicle: trip.vehicle,
        // The 3PL partner's name, driver and truck: a hired trip read "No driver yet" (TestFlight 30 Dec: "Show its 3dp").
        is_third_party: trip.is_third_party,
        partner: trip.subcontract && (trip.is_third_party || !trip.vehicle)
          ? {
              name: trip.subcontract.provider?.name ?? null,
              driver_name: trip.subcontract.driverName?.trim() || null,
              driver_phone: trip.subcontract.driverPhone?.trim() || null,
              plate: trip.subcontract.vehiclePlate?.trim() || null,
            }
          : null,
        vehicle_type: trip.vehicle_type ?? trip.quotation?.source_vehicle_label ?? trip.quotation?.vehicle_class ?? null,
        rate_category: trip.rate_category ?? trip.quotation?.line_type ?? null,
        operation_type: trip.operation_type ?? trip.quotation?.operation_type ?? null,
        billing_type: trip.operation_type ?? trip.quotation?.operation_type ?? null,
        billing_amount: trip.billing_amount != null ? Number(trip.billing_amount) : (trip.quotation?.rate != null ? Number(trip.quotation.rate) : null),
        currency: trip.quotation?.currency ?? 'SAR',
        rate_card: trip.quotation
          ? { id: trip.quotation.id, name: trip.quotation.name, base_price: Number(trip.quotation.rate), rate: Number(trip.quotation.rate) }
          : null,
        origin: pickup?.location?.code ? `${pickup.location.code} — ${pickup.location.name}` : (pickup?.location?.name ?? pickup?.location_name ?? null),
        destination: dropoff?.location?.code ? `${dropoff.location.code} — ${dropoff.location.name}` : (dropoff?.location?.name ?? dropoff?.location_name ?? null),
      };
    }

    interface CompanyGroup {
      customer: { id: string; name: string; contact_phone: string; logo_url?: string | null };
      trips: BoardTrip[];
      drivers: Map<string, { id: string; name: string; ref_id: string | null; trips: number }>;
      vehicles: Map<string, { id: string; plate_number: string; trips: number }>;
      categories: Map<string, number>;
    }

    const companies = new Map<string, CompanyGroup>();
    const allDrivers = new Set<string>();
    const allVehicles = new Set<string>();
    const byStatus: Record<string, number> = {};
    let totalBilled = 0;
    let unassigned = 0;

    for (const trip of trips) {
      const boardTrip = toBoardTrip(trip);
      const custId = trip.customerId || 'unassigned';
      const custObj = trip.customer || {
        id: custId,
        name: 'Unassigned Customer',
        contact_phone: '',
        avatar_url: null,
        logo_url: null,
      };

      let group = companies.get(custId);
      if (!group) {
        group = {
          customer: custObj,
          trips: [],
          drivers: new Map(),
          vehicles: new Map(),
          categories: new Map(),
        };
        companies.set(custId, group);
      }

      group.trips.push(boardTrip);

      if (boardTrip.driver) {
        const existing = group.drivers.get(boardTrip.driver.id);
        if (existing) existing.trips += 1;
        else group.drivers.set(boardTrip.driver.id, {
          id: boardTrip.driver.id,
          name: boardTrip.driver.name,
          ref_id: boardTrip.driver.ref_id,
          trips: 1,
        });
        allDrivers.add(boardTrip.driver.id);
      }

      if (boardTrip.vehicle) {
        const existing = group.vehicles.get(boardTrip.vehicle.id);
        if (existing) existing.trips += 1;
        else group.vehicles.set(boardTrip.vehicle.id, {
          id: boardTrip.vehicle.id,
          plate_number: boardTrip.vehicle.plate_number,
          trips: 1,
        });
        allVehicles.add(boardTrip.vehicle.id);
      }

      const category = boardTrip.rate_category ?? 'Uncategorised';
      group.categories.set(category, (group.categories.get(category) ?? 0) + 1);

      byStatus[trip.status] = (byStatus[trip.status] ?? 0) + 1;
      totalBilled += boardTrip.billing_amount ?? 0;
      // A monthly commitment is only covered once both a driver and a truck
      // are on the day — either one missing is a gap the operator must fill.
      // A 3PL trip is the partner's to crew; a rented truck counts as a truck.
      if (!boardTrip.is_third_party && (!boardTrip.driver || !(boardTrip.vehicle || boardTrip.partner))) unassigned += 1;
    }

    const payload = [...companies.values()]
      .map((group) => {
        const days = new Map<string, BoardTrip[]>();
        for (const trip of group.trips) {
          const bucket = days.get(trip.date);
          if (bucket) bucket.push(trip);
          else days.set(trip.date, [trip]);
        }

        return {
          customer: group.customer,
          total_trips: group.trips.length,
          total_billed: group.trips.reduce((sum, t) => sum + (t.billing_amount ?? 0), 0),
          unassigned_trips: group.trips.filter((t) => !t.driver || !t.vehicle).length,
          drivers: [...group.drivers.values()].sort((a, b) => b.trips - a.trips),
          vehicles: [...group.vehicles.values()].sort((a, b) => b.trips - a.trips),
          categories: [...group.categories.entries()]
            .map(([name, count]) => ({ name, trips: count }))
            .sort((a, b) => b.trips - a.trips),
          days: [...days.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([date, dayTrips]) => ({ date, trips: dayTrips })),
        };
      })
      // Busiest company first — that's the one the month is really about.
      .sort((a, b) => b.total_trips - a.total_trips || (a.customer?.name || '').localeCompare(b.customer?.name || ''));

    res.json({
      success: true,
      data: {
        month,
        start: start.toISOString(),
        end: end.toISOString(),
        summary: {
          total_trips: trips.length,
          companies: companies.size,
          drivers_used: allDrivers.size,
          vehicles_used: allVehicles.size,
          total_billed: totalBilled,
          unassigned_trips: unassigned,
          by_status: byStatus,
          truncated: trips.length === MONTHLY_BOARD_TRIP_CAP,
        },
        companies: payload,
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to build the monthly trip board');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to load the monthly trip board' },
    });
  }
};

/**
 * Dispatch trip media (delay video or POD photo) natively to WhatsApp Cloud API.
 */
export const shareTripMediaToWhatsApp = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const { category, recipientPhone } = req.body || {};

    if (!whatsappService.isConfigured()) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'WHATSAPP_CONFIG_MISSING',
          message: 'WhatsApp Business API credentials (WHATSAPP_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are not configured in backend environment.',
        },
      });
    }

    const result = await whatsappService.shareTripMedia(id, {
      category: category === 'pod' ? 'pod' : 'delay',
      recipientPhone,
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to share trip media to WhatsApp:');
    res.status(400).json({
      success: false,
      error: {
        code: 'WHATSAPP_DISPATCH_FAILED',
        message: error?.message || 'Failed to dispatch trip media via WhatsApp Cloud API',
      },
    });
  }
};
