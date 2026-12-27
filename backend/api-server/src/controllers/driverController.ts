import { Request, Response } from 'express';
import { prisma } from '../db';
import { noRoomMessage } from '../services/plan/access';
import { sumDriverTripCharges } from '../services/driverCharges';
import { DOCUMENT_LIST_SELECT, DOCUMENT_FILES_SELECT } from '../utils/documentSelect';
import { generateRefId } from '../utils/refId';
import { buildSearchAnd, tokenClauseForField } from '../utils/search';
import { DriverStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import ExcelJS from 'exceljs';
import { logger } from '../utils/logger';
import { DriverLoginConflict, claimLoginPhone, cleanPhone, driverUsername, findPhoneClash, phoneInUseMessage, phoneKey, releaseDeletedDriverPhones, setDriverLoginPassword, syncDriverLogin } from '../services/driverLogin';
import { OPERATIONAL_TRIP_STATUSES, resolveVehicleLocationsForTrips } from '../services/locationResolver';
import { driverDutyFor, driversOnTripIds } from '../services/driverDuty';
import { AssignmentError, applyTruckAssignment } from '../services/truckAssignment';

/**
 * Fields the driver roster search bar looks at. Full name has to work, so both
 * name halves are listed — searching "john smith" matches first + last name.
 */
// Trip statuses that mean the trip is still in progress — mirrors the
// active-set convention already used in thirdPartyController.ts's
// activeTripsCount. A driver on one of these can't be deleted.
const ACTIVE_TRIP_STATUSES = ['Scheduled', 'Loading', 'InTransit', 'Delayed'];

const DRIVER_SEARCH_FIELDS = [
  'ref_id',
  'first_name',
  'last_name',
  'phone_primary',
  'license_number',
  'assignedVehicle.plate_number',
  'assignedVehicle.ref_id',
];

/**
 * The roster's Duty status filter, by what drivers are doing (services/driverDuty):
 * "OnTrip" = on a running trip, "Available" = marked Available (or a stale OnTrip
 * flag) and not on one. Other statuses (OffDuty, Inactive) stay as stored.
 */
async function applyDutyStatusFilter(whereClause: any, status: unknown) {
  if (status !== 'OnTrip' && status !== 'Available') return whereClause;
  const onTrip = [...(await driversOnTripIds())];
  const { status: _stored, ...rest } = whereClause;
  if (status === 'OnTrip') return { ...rest, id: { ...(rest.id ?? {}), in: rest.id?.in ? rest.id.in.filter((id: string) => onTrip.includes(id)) : onTrip } };
  return { ...rest, status: { in: ['Available', 'OnTrip'] as DriverStatus[] }, id: { ...(rest.id ?? {}), notIn: onTrip } };
}

export const buildDriverQueryOptions = (query: any) => {
  const { status, search, sortOrder = 'latest', licenseFilter = 'All', selectedIds } = query;

  const whereClause: any = { deletedAt: null };
  
  if (selectedIds) {
    const ids = String(selectedIds).split(',').map(s => s.trim()).filter(Boolean);
    if (ids.length > 0) {
      whereClause.id = { in: ids };
    }
  }
  
  if (status && status !== 'All') {
    whereClause.status = status as DriverStatus;
  }
  // The truck of the trip the driver is on counts too: the list shows it.
  const searchAnd = buildSearchAnd(search, DRIVER_SEARCH_FIELDS, {
    extraClausesForToken: (token) => [{
      trips: { some: { deletedAt: null, status: { in: OPERATIONAL_TRIP_STATUSES }, OR: ['vehicle.plate_number', 'vehicle.ref_id'].map((f) => tokenClauseForField(f, token)) } },
    }],
  });
  if (searchAnd.length > 0) {
    whereClause.AND = searchAnd;
  }

  if (licenseFilter === 'Expired') {
    whereClause.license_expiry = { lt: new Date() };
  } else if (licenseFilter === 'Valid') {
    whereClause.license_expiry = { gte: new Date() };
  }

  let orderByClause: any = { first_name: 'asc' };
  if (sortOrder === 'latest') orderByClause = { createdAt: 'desc' };
  else if (sortOrder === 'oldest') orderByClause = { createdAt: 'asc' };
  else if (sortOrder === 'name_asc') orderByClause = { first_name: 'asc' };
  else if (sortOrder === 'name_desc') orderByClause = { first_name: 'desc' };
  else if (sortOrder === 'license_asc') orderByClause = { license_expiry: 'asc' };
  else if (sortOrder === 'status') orderByClause = { status: 'asc' };

  return { whereClause, orderByClause };
};

/**
 * Attaches live GPS status to a page of drivers. For each driver's current
 * operational trip (if any), resolves the best-known vehicle/driver-phone
 * location via the same resolver the Kanban board and Trip Details use, so
 * all three surfaces agree on what "active" GPS means.
 */
async function attachDriverGpsStatus<
  T extends { id: string; assignedVehicleId: string | null; assignedVehicle: any }
>(drivers: T[]): Promise<Array<T & { trips: any[] }>> {
  if (drivers.length === 0) return [];

  const driverIds = drivers.map((d) => d.id);

  let activeTrips: any[] = [];
  try {
    activeTrips = await prisma.trip.findMany({
      where: {
        driverId: { in: driverIds },
        status: { in: OPERATIONAL_TRIP_STATUSES },
        deletedAt: null,
      },
      distinct: ['driverId'],
      orderBy: [{ driverId: 'asc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        driverId: true,
        status: true,
        vehicleId: true,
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
          },
        },
      },
    });
  } catch (e) {
    logger.warn({ err: e }, 'Failed to fetch active trips for driver GPS status');
  }

  let locationsMap = new Map<string, any>();
  const tripsWithVehicle = activeTrips.filter((t) => t.vehicle);
  if (tripsWithVehicle.length > 0) {
    try {
      locationsMap = await resolveVehicleLocationsForTrips(tripsWithVehicle, prisma);
    } catch (e) {
      logger.warn({ err: e }, 'Failed to resolve driver GPS status');
    }
  }

  const activeTripByDriver = new Map(activeTrips.map((t) => [t.driverId as string, t]));

  return drivers.map((d) => {
    const activeTrip = activeTripByDriver.get(d.id);
    if (!activeTrip || !activeTrip.vehicle) {
      return { ...d, trips: [] };
    }

    const resolvedLocation = locationsMap.get(activeTrip.id) || null;
    const tripVehicle = { ...activeTrip.vehicle, resolved_location: resolvedLocation };
    const assignedVehicle =
      d.assignedVehicle && d.assignedVehicle.id === activeTrip.vehicleId
        ? { ...d.assignedVehicle, resolved_location: resolvedLocation }
        : d.assignedVehicle;

    return {
      ...d,
      assignedVehicle,
      trips: [{ id: activeTrip.id, status: activeTrip.status, vehicle: tripVehicle }],
    };
  });
}

/** The linked user without its password hash — the hash is only read to set `hasAccountPassword`. */
function withoutPasswordHash<U extends { password_hash?: string | null }>(user: U | null): Omit<U, 'password_hash'> | null {
  if (!user) return null;
  const { password_hash: _hash, ...rest } = user;
  return rest;
}

/** The driver's app login as the edit screens show it ("Password is set", username). */
const DRIVER_LOGIN_SELECT = { id: true, username: true, phone: true, isActive: true, password_hash: true } as const;

export const getDrivers = async (req: Request, res: Response) => {
  try {
    const { page = '1', per_page = '20' } = req.query;
    
    const pageNumber = Math.max(1, parseInt(page as string) || 1);
    const limit = Math.max(1, Math.min(5000, parseInt(per_page as string) || 20));
    const skip = (pageNumber - 1) * limit;

    const { whereClause, orderByClause } = buildDriverQueryOptions(req.query);

    if (req.query.mode === 'lookup') {
      const [drivers, total] = await Promise.all([
        prisma.driver.findMany({
          where: whereClause,
          skip,
          take: limit,
          orderBy: orderByClause,
          select: {
            id: true,
            ref_id: true,
            first_name: true,
            last_name: true,
            license_number: true,
            license_expiry: true,
            phone_primary: true,
            status: true,
            avatar_url: true,
            isActive: true,
            createdAt: true,
            assignedVehicleId: true,
            userId: true,
            user: {
              select: { id: true, username: true, phone: true, password_hash: true }
            },
            assignedVehicle: {
              select: { id: true, ref_id: true, plate_number: true, asset_type: true, capacity_kg: true }
            }
          }
        }),
        prisma.driver.count({ where: whereClause })
      ]);

      // `gps=false` skips the live-location lookup for pickers that never show it
      // (operator app create trip).
      const driversWithGps = req.query.gps === 'false'
        ? drivers.map((d) => ({ ...d, trips: [] as any[] }))
        : await attachDriverGpsStatus(drivers);

      const formatted = driversWithGps.map(d => ({
        ...d,
        user: withoutPasswordHash(d.user),
        hasAccountPassword: Boolean(d.user?.password_hash),
      }));

      return res.json({
        success: true,
        data: formatted,
        meta: {
          page: pageNumber,
          per_page: limit,
          total,
          total_pages: Math.ceil(total / limit),
          has_next: (skip + limit) < total,
          has_prev: pageNumber > 1
        }
      });
    }

    const rosterWhere = await applyDutyStatusFilter(whereClause, req.query.status);
    const [drivers, total] = await Promise.all([
      prisma.driver.findMany({
        where: rosterWhere,
        skip,
        take: limit,
        orderBy: orderByClause,
        select: {
          id: true,
          ref_id: true,
          first_name: true,
          last_name: true,
          phone_primary: true,
          status: true,
          license_number: true,
          license_expiry: true,
          avatar_url: true,
          createdAt: true,
          updatedAt: true,
          isActive: true,
          userId: true,
          assignedVehicleId: true,
          user: {
            select: { id: true, username: true, phone: true, password_hash: true }
          },
          assignedVehicle: {
            select: {
              id: true,
              ref_id: true,
              plate_number: true,
              asset_type: true,
              capacity_kg: true,
              status: true
            }
          }
        }
      }),
      prisma.driver.count({ where: rosterWhere })
    ]);

    // Lifetime driver payout for the roster's Total Trip Charge column (finished trips only),
    // and what each driver is doing from their trips (Duty status / Scheduled days columns).
    const [driversWithGps, tripChargeByDriver, dutyByDriver] = await Promise.all([
      attachDriverGpsStatus(drivers),
      sumDriverTripCharges(drivers.map((d) => d.id)),
      driverDutyFor(drivers.map((d) => d.id)),
    ]);

    const formatted = driversWithGps.map(d => ({
      ...d,
      total_trip_charges: tripChargeByDriver.get(d.id) || 0,
      duty: dutyByDriver.get(d.id) ?? { on_trip: null, upcoming: [] },
      user: withoutPasswordHash(d.user),
      hasAccountPassword: Boolean(d.user?.password_hash || d.user),
    }));

    res.json({
      success: true,
      data: formatted,
      meta: {
        page: pageNumber,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
        has_next: (skip + limit) < total,
        has_prev: pageNumber > 1
      }
    });
  } catch (error) {
    console.error('Failed to fetch drivers:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to fetch drivers' } });
  }
};

export const getDriverById = async (req: Request, res: Response) => {
  try {
    const idOrRef = req.params.id as string;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrRef);
    const whereClause: any = isUuid
      ? { id: idOrRef, deletedAt: null }
      : {
          OR: [
            { ref_id: idOrRef },
            { ref_id: { equals: idOrRef, mode: 'insensitive' } },
          ],
          deletedAt: null,
        };

    // `mode=lookup` returns the driver without their trip history. Screens that
    // only need the person (the documents page renders a name, status and
    // phone) were pulling every non-cancelled trip they have ever run, each
    // with its customer, vehicle and full stop list.
    const driver = req.query.mode === 'lookup'
      ? await prisma.driver.findFirst({
          where: whereClause,
          include: { assignedVehicle: true, user: { select: DRIVER_LOGIN_SELECT } },
        })
      : await prisma.driver.findFirst({
          where: whereClause,
          include: {
            trips: {
              where: { deletedAt: null, status: { notIn: ['Cancelled'] } },
              take: 100,
              orderBy: { planned_start: 'desc' },
              include: { vehicle: true, customer: true, stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' } } }
            },
            assignedVehicle: true,
            user: { select: DRIVER_LOGIN_SELECT },
          }
        });

    if (!driver) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Driver not found' } });
    }

    const documents = await prisma.document.findMany({
      where: { entity_type: 'Driver', entity_id: driver.id, deletedAt: null },
      select: DOCUMENT_LIST_SELECT,
    });

    // Trips the driver drove without being the trip's driver: as co-driver, a trip
    // handed over to someone else, or stops they ran for another driver. Without
    // these a driver who only covered or shared trips showed "No trips found".
    let trips: any[] = (driver as any).trips ?? [];
    if (req.query.mode !== 'lookup') {
      const have = new Set(trips.map((t: any) => t.id));
      const others = await prisma.trip.findMany({
        where: {
          deletedAt: null,
          status: { notIn: ['Cancelled'] },
          id: { notIn: [...have] },
          OR: [
            { co_driver_id: driver.id },
            { original_driver_id: driver.id },
            { stops: { some: { executorDriverId: driver.id, deletedAt: null } } },
          ],
        },
        take: 100,
        orderBy: { planned_start: 'desc' },
        include: { vehicle: true, customer: true, stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' } } },
      });
      if (others.length) {
        const role = (t: any) => (t.co_driver_id === driver.id ? 'co_driver' : t.original_driver_id === driver.id ? 'handed_over' : 'stops');
        trips = [...trips.map((t: any) => ({ ...t, driver_role: 'driver' })), ...others.map((t: any) => ({ ...t, driver_role: role(t) }))]
          .sort((x: any, y: any) => new Date(y.planned_start).getTime() - new Date(x.planned_start).getTime())
          .slice(0, 100);
      }
    }

    res.json({
      success: true,
      data: {
        ...driver,
        ...(req.query.mode !== 'lookup' ? { trips } : {}),
        user: withoutPasswordHash(driver.user),
        hasAccountPassword: Boolean(driver.user?.password_hash),
        documents,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to fetch driver' } });
  }
};

export const createDriver = async (req: Request, res: Response) => {
  try {
    const { first_name, last_name, phone_primary, license_number, license_expiry, assigned_vehicle_id, avatar_url, bata_per_day } = req.body; // validated by createDriverBody

    // Linaul plan limit on active drivers.
    const noRoom = await noRoomMessage('drivers');
    if (noRoom) return res.status(409).json({ success: false, error: { code: 'PLAN_LIMIT', message: noRoom } });

    // Same number in another spelling ("+966 5…" vs "05…") would make two drivers one login.
    const clash = await findPhoneClash(prisma, phone_primary);
    if (clash.live) {
      return res.status(409).json({ success: false, error: { code: 'PHONE_IN_USE', message: phoneInUseMessage(clash.live) } });
    }
    await releaseDeletedDriverPhones(prisma, clash.deleted);

    const ref_id = await generateRefId('DRV', () =>
      prisma.driver.findMany({ select: { ref_id: true } }));

    const newDriver = await prisma.driver.create({
      data: {
        ref_id,
        first_name,
        last_name,
        phone_primary: cleanPhone(phone_primary),
        license_number: String(license_number).trim(),
        license_expiry: new Date(license_expiry),
        avatar_url: avatar_url || null,
        bata_per_day: bata_per_day ?? null,
        created_by: (req as any).user?.id
      }
    });

    // The truck goes through the assignment rule: a truck someone else drives is moved to the
    // new driver (the form shows that first) instead of failing on the unique index.
    if (assigned_vehicle_id) {
      await applyTruckAssignment({ driver_id: newDriver.id, vehicle_id: assigned_vehicle_id }, (req as any).user?.id ?? null);
      newDriver.assignedVehicleId = assigned_vehicle_id;
    }

    res.status(201).json({ success: true, data: newDriver });
  } catch (error: any) {
    if (error instanceof AssignmentError) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    if (error.code === 'P2002') {
      const message = error.meta?.target?.includes?.('assignedVehicleId')
        ? 'That vehicle is already assigned to another driver'
        : 'Phone number already exists';
      return res.status(400).json({ success: false, error: { code: 'DUPLICATE_ENTRY', message } });
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to create driver' } });
  }
};

/** One row's outcome. `warning` means the driver imported but something
 *  secondary (the vehicle assignment) could not be applied — importing 200
 *  drivers should not fail because one plate was mistyped. */
export type ImportRowResult = {
  row: number;
  success: boolean;
  ref_id?: string;
  label?: string;
  action?: 'created' | 'updated';
  error?: string;
  warning?: string;
};

/**
 * Bulk-import drivers from the fleet workbook.
 *
 * Two passes on purpose. The drivers sheet references vehicles by plate and the
 * vehicles sheet references drivers by phone/name, so whichever you import
 * first, half the references point at rows that don't exist yet. Pass 1 upserts
 * the people; pass 2 resolves the vehicle assignments, by which time a vehicle
 * import run either before or after this one has had its chance to create them.
 *
 * Upserts on `phone_primary` — the only unique column on Driver — so fixing a
 * typo and re-uploading the same workbook corrects people instead of
 * duplicating them.
 */
export const bulkImportDrivers = async (req: Request, res: Response) => {
  try {
    const { rows } = req.body as {
      rows: Array<{
        ref_id?: string;
        first_name: string;
        last_name: string;
        phone_primary: string;
        license_number: string;
        license_expiry: string;
        assigned_vehicle_plate?: string;
      }>;
    };
    const userId = (req as any).user?.id;
    const results: ImportRowResult[] = [];

    // Pass 1 — the people themselves.
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 1;
      const label = `${row.first_name} ${row.last_name}`.trim();

      try {
        const phone = cleanPhone(row.phone_primary) ?? '';
        const expiry = new Date(row.license_expiry);
        if (isNaN(expiry.getTime())) {
          throw new Error(`License expiry "${row.license_expiry}" isn't a date we can read — use YYYY-MM-DD`);
        }

        // Upsert on the number in any spelling, so "+966 5…" in the sheet updates the driver saved as "05…".
        const clash = await findPhoneClash(prisma, phone);
        const existing = clash.live
          ? await prisma.driver.findUnique({ where: { id: clash.live.id } })
          : clash.deleted.length ? await prisma.driver.findUnique({ where: { id: clash.deleted[0] } }) : null;

        if (existing) {
          // Deliberately does not touch status: a driver mid-trip is OnTrip, and
          // a re-import resetting them to Available would free a truck that is
          // on the road.
          await prisma.driver.update({
            where: { id: existing.id },
            data: {
              first_name: row.first_name.trim(),
              last_name: row.last_name.trim(),
              license_number: row.license_number.trim(),
              license_expiry: expiry,
              ...(existing.deletedAt ? { deletedAt: null, deleted_by: null, isActive: true } : {}),
              updated_by: userId,
            },
          });
          results.push({ row: rowNumber, success: true, ref_id: existing.ref_id ?? undefined, label, action: 'updated' });
        } else {
          const ref_id = String(row.ref_id || '').trim() || await generateRefId('DRV', () =>
            prisma.driver.findMany({ select: { ref_id: true } }));

          const created = await prisma.driver.create({
            data: {
              ref_id,
              first_name: row.first_name.trim(),
              last_name: row.last_name.trim(),
              phone_primary: phone,
              license_number: row.license_number.trim(),
              license_expiry: expiry,
              created_by: userId,
            },
          });
          results.push({ row: rowNumber, success: true, ref_id: created.ref_id ?? undefined, label, action: 'created' });
        }
      } catch (err: any) {
        const message = err.code === 'P2002'
          ? 'A driver with this phone number or reference already exists'
          : err.message || 'Could not import this row';
        results.push({ row: rowNumber, success: false, label, error: message });
      }
    }

    // Pass 2 — vehicle assignments, now that every driver in this file exists.
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const plate = String(row.assigned_vehicle_plate || '').trim();
      const result = results[i];
      if (!plate || !result?.success) continue;

      try {
        const vehicle = await prisma.vehicle.findFirst({
          where: { plate_number: { equals: plate, mode: 'insensitive' }, deletedAt: null },
        });
        if (!vehicle) {
          result.warning = `Imported, but vehicle "${plate}" wasn't found — import the vehicles file, then re-upload this one`;
          continue;
        }

        const found = await findPhoneClash(prisma, row.phone_primary);
        const driverId = found.live?.id ?? found.deleted[0];
        if (!driverId) continue;
        const driver = { id: driverId };

        await prisma.driver.update({
          where: { id: driver.id },
          data: { assignedVehicleId: vehicle.id, updated_by: userId },
        });
      } catch (err: any) {
        // One vehicle maps to at most one driver (assignedVehicleId is unique).
        result.warning = err.code === 'P2002'
          ? `Imported, but "${plate}" is already assigned to another driver`
          : `Imported, but the vehicle assignment failed`;
      }
    }

    const created = results.filter((r) => r.success && r.action === 'created').length;
    const updated = results.filter((r) => r.success && r.action === 'updated').length;
    const failed = results.filter((r) => !r.success).length;

    res.json({
      success: true,
      data: { total: rows.length, created, updated, failed, results },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to import drivers' } });
  }
};

export const updateDriver = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const existing = await prisma.driver.findFirst({ where: { id, deletedAt: null } });
    if (!existing) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Driver not found' } });
    }

    const { assigned_vehicle_id, ...rest } = req.body;
    if (rest.phone_primary !== undefined) rest.phone_primary = cleanPhone(rest.phone_primary);
    if (typeof rest.license_number === 'string') rest.license_number = rest.license_number.trim();

    // The phone is the driver's app username: refuse one another driver has,
    // in any spelling (+966…, 05…, 5…), before the unique index does it with a 500.
    const phoneChanged = rest.phone_primary !== undefined && phoneKey(rest.phone_primary) !== phoneKey(existing.phone_primary);
    const clash = phoneChanged && rest.phone_primary ? await findPhoneClash(prisma, rest.phone_primary, id) : null;
    if (clash?.live) {
      return res.status(409).json({ success: false, error: { code: 'PHONE_IN_USE', message: phoneInUseMessage(clash.live) } });
    }

    const updatedDriver = await prisma.$transaction(async (tx) => {
      if (clash) await releaseDeletedDriverPhones(tx, clash.deleted);

      const driver = await tx.driver.update({
        where: { id },
        data: {
          ...rest,
          updated_by: (req as any).user?.id
        }
      });
      // Keep the app login (username = phone) on the driver's current number.
      await syncDriverLogin(tx, driver);
      return driver;
    });

    // Older clients still send the truck here: same rule as POST /drivers/truck-assignment
    // (the truck's other driver is taken off it rather than a 409).
    if (assigned_vehicle_id !== undefined && (assigned_vehicle_id || null) !== existing.assignedVehicleId) {
      await applyTruckAssignment({ driver_id: id, vehicle_id: assigned_vehicle_id || null }, (req as any).user?.id ?? null);
      updatedDriver.assignedVehicleId = assigned_vehicle_id || null;
    }

    res.json({ success: true, data: updatedDriver });
  } catch (error: any) {
    if (error instanceof AssignmentError) {
      return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    }
    if (error instanceof DriverLoginConflict) {
      return res.status(409).json({ success: false, error: { code: 'PHONE_IN_USE', message: error.message } });
    }
    if (error.code === 'P2002') {
      const target = String(error.meta?.target ?? '');
      const message = target.includes('assignedVehicleId')
        ? 'That vehicle is already assigned to another driver'
        : target.includes('phone')
          ? 'This phone number is already used by another driver or user'
          : 'This driver conflicts with an existing record';
      return res.status(409).json({ success: false, error: { code: 'DUPLICATE_ENTRY', message } });
    }
    logger.error({ err: error }, 'Failed to update driver');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update driver' } });
  }
};

export const deleteDriver = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { password } = req.body || {};

    if (!password) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Password is required to confirm deletion' } });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.password_hash) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'User not found or missing password' } });
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      // 403, not 401: the session is fine, only the confirmation failed — a 401 makes the apps sign the user out.
      return res.status(403).json({ success: false, error: { code: 'INCORRECT_PASSWORD', message: 'Incorrect password' } });
    }

    const driverId = req.params.id as string;

    const driver = await prisma.driver.findFirst({
      where: { id: driverId, deletedAt: null }
    });

    if (!driver) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Driver not found' } });
    }

    // A driver mid-trip (primary or co-driver) can't be pulled out from under it
    const activeTrips = await prisma.trip.count({
      where: {
        OR: [
          { driverId },
          { co_driver_id: driverId }
        ],
        deletedAt: null,
        status: { in: ACTIVE_TRIP_STATUSES as any }
      }
    });
    if (activeTrips > 0) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'IN_USE',
          message: `This driver has ${activeTrips} active trip${activeTrips === 1 ? '' : 's'} in progress. Reassign or complete them before deleting.`
        }
      });
    }

    // Soft delete driver transactionally while preserving historical Trip and Expense linkages:
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Mark active vehicle assignment entries as inactive
      await tx.driverVehicleAssignment.updateMany({
        where: { driverId, isActive: true },
        data: { isActive: false, effectiveTo: now }
      });

      // Deactivate associated user account if linked
      if (driver.userId) {
        await tx.user.update({
          where: { id: driver.userId },
          data: {
            isActive: false,
            deletedAt: now,
            deleted_by: userId
          }
        });
      }

      // Soft delete driver record and unassign current vehicle
      await tx.driver.update({
        where: { id: driverId },
        data: {
          deletedAt: now,
          deleted_by: userId,
          status: 'Inactive',
          isActive: false,
          assignedVehicleId: null
        }
      });
    });

    res.json({ success: true, data: { message: 'Driver deleted successfully' } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to delete driver');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to delete driver' } });
  }
};

/**
 * Counts for the roster KPI cards. These used to be derived in the browser from
 * a `per_page=1000` fetch of the full driver shape (every driver with all of
 * their in-progress trips) fired on every page mount — which is what made the
 * first search on the page feel frozen: the search request queued behind it.
 * Counting in the database instead moves that from megabytes to a few numbers.
 */
export const getDriverStats = async (_req: Request, res: Response) => {
  try {
    const where = { deletedAt: null };
    const [byStatus, total, expiredLicenses, onTripIds] = await Promise.all([
      prisma.driver.groupBy({ by: ['status'], where, _count: { _all: true } }),
      prisma.driver.count({ where }),
      prisma.driver.count({ where: { ...where, license_expiry: { lt: new Date() } } }),
      driversOnTripIds(),
    ]);

    const by_status: Record<string, number> = {};
    for (const row of byStatus) by_status[row.status] = row._count._all;

    // "On trip" comes from running trips, not the stored flag (which drifts). A driver
    // marked Available who is out on a trip counts as on trip, not available.
    const onTrip = onTripIds.size > 0
      ? await prisma.driver.findMany({ where: { ...where, id: { in: [...onTripIds] } }, select: { status: true } })
      : [];
    const onTripMarked = (st: string) => onTrip.filter((d) => d.status === st).length;
    // And one still marked OnTrip with no running trip is free again (the flag wasn't reset).
    const staleOnTrip = Math.max(0, (by_status.OnTrip ?? 0) - onTripMarked('OnTrip'));
    by_status.Available = Math.max(0, (by_status.Available ?? 0) - onTripMarked('Available') + staleOnTrip);
    for (const st of ['OffDuty', 'Inactive']) if (by_status[st]) by_status[st] = Math.max(0, by_status[st] - onTripMarked(st));
    by_status.OnTrip = onTrip.length;

    res.json({
      success: true,
      data: {
        total,
        expired_licenses: expiredLicenses,
        by_status,
        available: by_status.Available ?? 0,
        on_trip: by_status.OnTrip ?? 0,
        off_duty: by_status.OffDuty ?? 0,
        inactive: by_status.Inactive ?? 0,
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to compute driver stats');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to compute driver stats' } });
  }
};

export const getDriverUsage = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const [activeTrips, totalTrips, expenses] = await Promise.all([
      prisma.trip.count({ where: { driverId: id, status: { in: ACTIVE_TRIP_STATUSES as any } } }),
      prisma.trip.count({ where: { driverId: id } }),
      prisma.expense.count({ where: { driverId: id } })
    ]);
    res.json({ success: true, data: { activeTrips, totalTrips, expenses } });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to load driver usage' } });
  }
};

export const bulkDeleteDrivers = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No IDs provided' } });
    }

    // Find active (non-soft-deleted) drivers requested
    const driversToProcess = await prisma.driver.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, userId: true }
    });

    const activeIds = driversToProcess.map((d) => d.id);

    // Identify drivers with active trips in progress (primary or co-driver)
    const inUseTrips = await prisma.trip.findMany({
      where: {
        OR: [
          { driverId: { in: activeIds } },
          { co_driver_id: { in: activeIds } }
        ],
        status: { in: ACTIVE_TRIP_STATUSES as any },
        deletedAt: null
      },
      select: { driverId: true, co_driver_id: true }
    });

    const inUseIds = new Set<string>();
    inUseTrips.forEach((t) => {
      if (t.driverId && activeIds.includes(t.driverId)) inUseIds.add(t.driverId);
      if (t.co_driver_id && activeIds.includes(t.co_driver_id)) inUseIds.add(t.co_driver_id);
    });

    const deletableDrivers = driversToProcess.filter((d) => !inUseIds.has(d.id));
    const deletableIds = deletableDrivers.map((d) => d.id);

    if (deletableIds.length > 0) {
      const now = new Date();
      const userIdsToDeactivate = deletableDrivers.map((d) => d.userId).filter((u): u is string => Boolean(u));

      await prisma.$transaction([
        // Deactivate active vehicle assignments
        prisma.driverVehicleAssignment.updateMany({
          where: { driverId: { in: deletableIds }, isActive: true },
          data: { isActive: false, effectiveTo: now }
        }),

        // Deactivate linked user accounts
        ...(userIdsToDeactivate.length > 0
          ? [
              prisma.user.updateMany({
                where: { id: { in: userIdsToDeactivate } },
                data: { isActive: false, deletedAt: now, deleted_by: userId }
              })
            ]
          : []),

        // Soft delete drivers and unassign assigned vehicles
        prisma.driver.updateMany({
          where: { id: { in: deletableIds } },
          data: {
            deletedAt: now,
            deleted_by: userId,
            status: 'Inactive',
            isActive: false,
            assignedVehicleId: null
          }
        })
      ]);
    }

    const skippedCount = ids.length - deletableIds.length;
    const skippedMessage = skippedCount > 0 ? ` ${skippedCount} skipped (active trip in progress or already deleted).` : '';
    res.json({ success: true, data: { message: `Successfully deleted ${deletableIds.length} driver${deletableIds.length === 1 ? '' : 's'}.${skippedMessage}` } });
  } catch (error) {
    logger.error({ err: error }, 'Failed to bulk delete drivers');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Failed to bulk delete drivers` } });
  }
};

export const bulkUpdateDriverStatus = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { ids, status } = req.body;

    if (!Array.isArray(ids) || ids.length === 0 || !status) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'IDs and status are required' } });
    }

    await prisma.driver.updateMany({
      where: { id: { in: ids } },
      data: {
        status: status as DriverStatus,
        updated_by: userId
      }
    });
    res.json({ success: true, data: { message: `Successfully updated ${ids.length} drivers` } });
  } catch (error) {
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Failed to bulk update drivers` } });
  }
};

export const setDriverPassword = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const password = String(req.body?.password ?? '').trim(); // validated by setDriverPasswordBody

    if (password.length < 4) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Password must be at least 4 characters' },
      });
    }

    const driver = await prisma.driver.findUnique({ where: { id: id as string } });

    if (!driver || driver.deletedAt) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Driver not found' },
      });
    }

    const { userId: targetUserId, username } = await setDriverLoginPassword(driver, password);

    res.json({
      success: true,
      message: 'Driver password set successfully. Driver can now log in using phone number and password in the mobile app.',
      data: { driverId: driver.id, userId: targetUserId, username },
    });
  } catch (error: any) {
    if (error instanceof DriverLoginConflict) {
      return res.status(409).json({ success: false, error: { code: 'PHONE_IN_USE', message: error.message } });
    }
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: { code: 'DUPLICATE_ENTRY', message: 'Another account already uses this driver\'s phone or reference as its login' },
      });
    }
    logger.error({ err: error }, 'Error setting driver password:');
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to set driver password' },
    });
  }
};

const csvEscape = (val: any) => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const AVAILABLE_EXPORT_COLUMNS: Record<string, { header: string, accessor: (d: any) => string }> = {
  ref_id: { header: 'Driver ID', accessor: (d: any) => d.ref_id || `DRV-${d.id.slice(0, 5).toUpperCase()}` },
  name: { header: 'Driver Name', accessor: (d: any) => `${d.first_name || ''} ${d.last_name || ''}`.trim() },
  phone: { header: 'Primary Phone', accessor: (d: any) => d.phone_primary || 'N/A' },
  status: { header: 'Duty Status', accessor: (d: any) => d.status || 'N/A' },
  license_number: { header: 'License Number', accessor: (d: any) => d.license_number || 'N/A' },
  license_expiry: { header: 'License Expiry Date', accessor: (d: any) => d.license_expiry ? new Date(d.license_expiry).toLocaleDateString('en-GB') : 'N/A' },
  assigned_vehicle: { header: 'Assigned Vehicle', accessor: (d: any) => d.assignedVehicle?.plate_number || 'None' }
};

export const exportDrivers = async (req: Request, res: Response) => {
  try {
    const format = req.query.format as string;
    if (format !== 'csv' && format !== 'xlsx') {
      return res.status(400).json({ success: false, error: { code: 'INVALID_REQUEST', message: 'Unsupported format. Use csv or xlsx' } });
    }

    const { whereClause: storedWhere, orderByClause } = buildDriverQueryOptions(req.query);
    // Duty status from trips, as the roster shows it (services/driverDuty).
    const [whereClause, onTripIds] = await Promise.all([applyDutyStatusFilter(storedWhere, req.query.status), driversOnTripIds()]);
    const withDuty = <T extends { id?: string; status?: string }>(row: T): T => ({
      ...row,
      status: row.id && onTripIds.has(row.id) ? 'OnTrip' : row.status === 'OnTrip' ? 'Available' : row.status,
    });

    let requestedColumns = Object.keys(AVAILABLE_EXPORT_COLUMNS);
    if (req.query.columns) {
      const cols = String(req.query.columns).split(',').map(c => c.trim()).filter(c => AVAILABLE_EXPORT_COLUMNS[c]);
      if (cols.length > 0) {
        requestedColumns = cols;
      }
    }

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `drivers_export_${dateStr}.${format}`;

    const selectOptions = {
      id: true,
      ref_id: true,
      first_name: true,
      last_name: true,
      license_number: true,
      license_expiry: true,
      phone_primary: true,
      status: true,
      createdAt: true,
      assignedVehicle: {
        select: { plate_number: true }
      }
    };

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      
      const headers = requestedColumns.map(c => AVAILABLE_EXPORT_COLUMNS[c].header);
      res.write(headers.map(h => csvEscape(h)).join(',') + '\n');

      let skip = 0;
      const batchSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const batch = await prisma.driver.findMany({
          where: whereClause,
          orderBy: orderByClause,
          skip,
          take: batchSize,
          select: selectOptions
        });

        if (batch.length === 0) {
          hasMore = false;
          break;
        }

        for (const row of batch.map(withDuty)) {
          const values = requestedColumns.map(c => AVAILABLE_EXPORT_COLUMNS[c].accessor(row));
          res.write(values.map(v => csvEscape(v)).join(',') + '\n');
        }

        skip += batchSize;
        if (batch.length < batchSize) {
          hasMore = false;
        }
      }
      return res.end();
    } else if (format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res as any });
      const sheet = workbook.addWorksheet('Drivers');

      sheet.columns = requestedColumns.map(c => ({
        header: AVAILABLE_EXPORT_COLUMNS[c].header,
        key: c,
        width: 20
      }));

      let skip = 0;
      const batchSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const batch = await prisma.driver.findMany({
          where: whereClause,
          orderBy: orderByClause,
          skip,
          take: batchSize,
          select: selectOptions
        });

        if (batch.length === 0) {
          hasMore = false;
          break;
        }

        for (const row of batch.map(withDuty)) {
          const rowData: Record<string, string> = {};
          for (const col of requestedColumns) {
            rowData[col] = AVAILABLE_EXPORT_COLUMNS[col].accessor(row);
          }
          sheet.addRow(rowData).commit();
        }

        skip += batchSize;
        if (batch.length < batchSize) {
          hasMore = false;
        }
      }

      sheet.commit();
      await workbook.commit();
      return;
    }
  } catch (error) {
    logger.error({ err: error }, 'Failed to generate driver export');
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to generate export' } });
    } else {
      res.end();
    }
  }
};


export const getDriverPayouts = async (req: Request, res: Response) => {
  try {
    const driverIds = req.query.driverIds;
    if (!driverIds || typeof driverIds !== 'string') {
      return res.json({ success: true, data: { payouts: {} } });
    }

    const ids = driverIds.split(',').map(id => id.trim()).filter(Boolean);
    if (ids.length === 0) {
      return res.json({ success: true, data: { payouts: {} } });
    }

    // Verify access to drivers
    const { whereClause } = buildDriverQueryOptions({});
    // Intersect requested IDs with base permission logic (though admin/op can see all, it's good practice)
    whereClause.id = { in: ids };

    const validDrivers = await prisma.driver.findMany({
      where: whereClause,
      select: { id: true }
    });
    const validIds = validDrivers.map(d => d.id);

    if (validIds.length === 0) {
      return res.json({ success: true, data: { payouts: {} } });
    }

    // Same rule as the Drivers list: finished trips only (a cancelled trip earns
    // nothing), co-driver pay included. It used to add every trip.
    const payouts: Record<string, number> = Object.fromEntries(await sumDriverTripCharges(validIds));

    res.json({ success: true, data: { payouts } });
  } catch (error) {
    console.error('Failed to fetch driver payouts:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to fetch driver payouts' } });
  }
};
