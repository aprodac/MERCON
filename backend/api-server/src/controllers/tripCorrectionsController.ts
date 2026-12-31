import { Request, Response } from 'express';
import { z } from 'zod';
import { AssignmentEntityType, Prisma } from '@prisma/client';
import { billingTypeVariants, isDelayedNotStarted, monthlyTripShare, normalizeBillingTypeToken } from '@mercon/shared-types';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { getValidUuid } from '../utils/uuid';
import { logAuditEvent } from '../services/auditService';
import { releaseDriversIfFree, releaseVehiclesIfFree } from '../services/tripLifecycle';
import { driverWasTold } from '../services/driverPhone/assignmentNotice';
import { createDriverNotification } from './notificationController';
import { resolveLocation } from './locationController';
import { resolveTripId } from './tripController';

/**
 * Office corrections on a trip that already ran, or was booked the wrong way (TestFlight 25 Dec):
 * a stop's place, Monthly or Extra with its price, and "no driver". An invoiced or cancelled trip,
 * and one already on an invoice, stays as it is.
 */

export const correctStopPlaceBody = z.object({
  location_id: z.string().uuid('Invalid location').nullable().optional(),
  location_name: z.string().trim().min(1, 'Choose a place').max(120),
});

export const setTripBillingBody = z.object({
  billing_type: z.enum(['MONTHLY', 'EXTRA']),
  /** The customer's quotation for this route; null when there is none. */
  quotation_id: z.string().uuid('Invalid quotation').nullable(),
  /** What the customer pays for this trip. Left out: the quotation's price. */
  billing_amount: z.number().positive('Enter the amount').max(10_000_000).optional(),
});

export const rentTruckBody = z.object({
  /** The 3PL partner the truck is rented from; null when it isn't one of the partners. */
  provider_id: z.string().uuid('Invalid partner').nullable().optional(),
  plate: z.string().trim().min(2, 'Enter the truck plate').max(40),
  cost: z.number().min(0, 'Enter the rent').max(1_000_000).nullable().optional(),
});

class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const refuse = (status: number, code: string, message: string): never => { throw new Refused(status, code, message); };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const round2 = (n: number) => Math.round(n * 100) / 100;

async function tripIdOf(req: Request): Promise<string> {
  const raw = String(req.params.id || '').trim();
  const id = isUuid(raw) ? raw : await resolveTripId(raw);
  return id || refuse(404, 'NOT_FOUND', 'Trip not found');
}

/** Refuses a trip whose bill is already made: invoiced, cancelled, or a line on a live invoice. */
async function checkOpen(tx: Prisma.TransactionClient, trip: { id: string; status: string; invoiceId: string | null }) {
  if (trip.status === 'Invoiced' || trip.status === 'Cancelled') {
    refuse(409, 'TRIP_CLOSED', `This trip is ${trip.status.toLowerCase()}, so it can no longer be changed.`);
  }
  const billed = trip.invoiceId
    || await tx.invoiceLine.findFirst({ where: { tripId: trip.id, invoice: { status: { not: 'Void' } } }, select: { id: true } });
  if (billed) refuse(409, 'TRIP_ON_INVOICE', 'This trip is already on an invoice. Take it off the invoice first.');
}

const answer = (res: Response, err: unknown, what: string) => {
  if (err instanceof Refused) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  logger.error({ err }, what);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not save this change' } });
};

/**
 * PATCH /trips/:id/stops/:stopId/place — a stop was booked at the wrong place. Works on a stop the
 * driver has reached and on a delivered trip: the stop keeps its id, times, photos and order.
 */
export const correctStopPlace = async (req: Request, res: Response) => {
  try {
    const tripId = await tripIdOf(req);
    const userId = getValidUuid((req as any).user?.id);
    const { location_id, location_name } = req.body as z.infer<typeof correctStopPlaceBody>;
    const done = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({
        where: { id: tripId, deletedAt: null },
        select: { id: true, ref_id: true, status: true, invoiceId: true, customerId: true, driverId: true },
      }) ?? refuse(404, 'NOT_FOUND', 'Trip not found');
      await checkOpen(tx, trip);
      const stopId = getValidUuid(req.params.stopId as string);
      const stop = (stopId ? await tx.tripStop.findFirst({ where: { id: stopId, tripId, deletedAt: null } }) : null)
        ?? refuse(404, 'NOT_FOUND', 'Stop not found on this trip');

      if (location_id && !(await tx.location.findFirst({ where: { id: location_id, customerId: trip.customerId, deletedAt: null }, select: { id: true } }))) {
        refuse(400, 'VALIDATION_ERROR', 'That place no longer exists for this customer');
      }
      const place = await resolveLocation(tx, {
        ...(location_id ? { id: location_id } : { name: location_name }), customerId: trip.customerId, skipCanonicalUpdate: true,
      }, userId);
      const pinned = place?.lat != null && place?.lng != null && (place.lat !== 0 || place.lng !== 0);
      await tx.tripStop.update({
        where: { id: stop.id },
        data: {
          location_name, locationId: place?.id ?? null, location_address: place?.address ?? null,
          location_lat: pinned ? place!.lat : null, location_lng: pinned ? place!.lng : null,
          location_coordinate_precision: pinned ? place!.coordinate_precision ?? 'APPROXIMATE' : 'UNKNOWN',
          updated_by: userId,
        },
      });
      await tx.trip.update({ where: { id: trip.id }, data: { updated_by: userId } });
      return { trip, stop };
    });

    void logAuditEvent({
      req, action: 'TRIP_STOP_PLACE_CORRECTED', entityType: 'Trip', entityId: tripId,
      metadata: { stop_id: done.stop.id, stop: done.stop.stop_sequence, status: done.trip.status, from: done.stop.location_name, to: location_name },
    });
    const { driverId, status, ref_id } = done.trip;
    if (driverId && !['Draft', 'Completed'].includes(status) && await driverWasTold(driverId, tripId)) {
      await createDriverNotification(
        driverId, 'Route changed', `The route of trip ${ref_id ?? ''} was changed. Check your stops.`.replace('  ', ' '),
        'TripRouteChanged', 'Trip', tripId, { tripId, ref_id, event: 'TripRouteChanged' },
      ).catch((err: unknown) => logger.error({ err }, 'Failed to send driver route-changed notification'));
    }
    return res.json({ success: true, data: { id: tripId, stop_id: done.stop.id, location_name } });
  } catch (err) {
    return answer(res, err, 'correctStopPlace failed');
  }
};

/**
 * PATCH /trips/:id/billing — Monthly or Extra, and the price that goes with it. A monthly trip is
 * billed from its linked quotation, so changing only its amount changed nothing: the quotation is
 * linked again here. A monthly price typed by hand lets go of the quotation, so the typed price counts.
 */
export const setTripBilling = async (req: Request, res: Response) => {
  try {
    const tripId = await tripIdOf(req);
    const userId = getValidUuid((req as any).user?.id);
    const body = req.body as z.infer<typeof setTripBillingBody>;
    const monthly = body.billing_type === 'MONTHLY';
    const out = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({
        where: { id: tripId, deletedAt: null },
        select: { id: true, status: true, invoiceId: true, customerId: true, operation_type: true, quotationId: true, billing_amount: true, rate_category: true, set_day: true, vehicle_type: true },
      }) ?? refuse(404, 'NOT_FOUND', 'Trip not found');
      await checkOpen(tx, trip);

      let q = body.quotation_id
        ? await tx.quotation.findFirst({ where: { id: body.quotation_id, customerId: trip.customerId, deletedAt: null } })
        : null;
      if (body.quotation_id && !q) refuse(400, 'QUOTATION_NOT_FOUND', 'That quotation is not for this customer');
      if (q && !billingTypeVariants(body.billing_type).includes(q.operation_type ?? '') && normalizeBillingTypeToken(q.operation_type) !== (monthly ? 'Monthly' : 'Extra')) {
        refuse(400, 'QUOTATION_TYPE_MISMATCH', `That quotation is not ${monthly ? 'a monthly' : 'an extra'} one`);
      }
      const quoted = q ? (monthly ? monthlyTripShare(q.rate, q) : round2(Number(q.rate))) : null;
      const amount = body.billing_amount ?? quoted ?? refuse(400, 'PRICE_REQUIRED', 'There is no quotation for this route, so type the price');
      if (monthly && quoted != null && Math.abs(amount - quoted) > 0.01) q = null;

      const updated = await tx.trip.update({
        where: { id: trip.id },
        data: {
          operation_type: body.billing_type,
          quotationId: q?.id ?? null,
          billing_amount: amount,
          // Only monthly trips belong to a day's set.
          ...(monthly ? {} : { set_day: null }),
          updated_by: userId,
        },
        select: { id: true, ref_id: true, operation_type: true, quotationId: true, billing_amount: true, set_day: true },
      });
      const fin = {
        quotationId: q?.id ?? null,
        quotation_line_type: q?.line_type ?? trip.rate_category,
        quotation_operation_type: q?.operation_type ?? body.billing_type,
        quotation_pricing_basis: q?.pricing_basis ?? null,
        applied_rate: q ? Number(q.rate) : amount,
        quotation_vehicle_class: q?.vehicle_class ?? null,
        quotation_source_vehicle_label: q?.source_vehicle_label ?? trip.vehicle_type,
      };
      await tx.tripFinancials.upsert({ where: { tripId: trip.id }, update: fin, create: { tripId: trip.id, ...fin } });
      return { trip, updated };
    });
    void logAuditEvent({
      req, action: 'TRIP_BILLING_CHANGED', entityType: 'Trip', entityId: tripId,
      metadata: {
        status: out.trip.status,
        from: { type: out.trip.operation_type, quotation_id: out.trip.quotationId, amount: out.trip.billing_amount != null ? Number(out.trip.billing_amount) : null },
        to: { type: out.updated.operation_type, quotation_id: out.updated.quotationId, amount: Number(out.updated.billing_amount) },
      },
    });
    return res.json({ success: true, data: { ...out.updated, billing_amount: Number(out.updated.billing_amount) } });
  } catch (err) {
    return answer(res, err, 'setTripBilling failed');
  }
};

/**
 * POST /trips/:id/rented-truck — "Other" in Change truck: this trip runs in a truck rented from a 3PL
 * partner, with the driver it has (TestFlight 23 Dec, TRP-0639: "Other (add option-3dp rent)"). Our
 * truck is let go, and the rent is the trip's hired-truck cost. Picking one of our trucks later
 * (POST /trips/:id/dispatch) ends the rent. A whole trip given to a partner stays a 3PL trip.
 */
export const rentTruck = async (req: Request, res: Response) => {
  try {
    const tripId = await tripIdOf(req);
    const userId = getValidUuid((req as any).user?.id);
    const { provider_id, cost } = req.body as z.infer<typeof rentTruckBody>;
    const plate = (req.body.plate as string).toUpperCase();
    if (provider_id && !await prisma.thirdPartyProvider.findFirst({ where: { id: provider_id, deletedAt: null }, select: { id: true } })) {
      refuse(404, 'NOT_FOUND', 'Partner not found');
    }
    const own = await prisma.vehicle.findFirst({ where: { plate_number: { equals: plate, mode: 'insensitive' }, deletedAt: null }, select: { plate_number: true } });
    if (own) refuse(409, 'OWN_TRUCK', `${own.plate_number} is one of our trucks. Pick it from the list.`);
    const from = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({
        where: { id: tripId, deletedAt: null },
        select: { id: true, status: true, vehicleId: true, driverId: true, vehicle_type: true, is_third_party: true },
      }) ?? refuse(404, 'NOT_FOUND', 'Trip not found');
      if (['Completed', 'Invoiced', 'Cancelled'].includes(trip.status)) refuse(409, 'TRIP_CLOSED', "This trip is finished — its truck can't be changed.");
      if (trip.is_third_party) refuse(409, 'THIRD_PARTY_TRIP', "This is a 3PL partner's trip: it already runs with their truck.");
      const rent = { providerId: provider_id ?? null, vehiclePlate: plate, vehicleType: trip.vehicle_type, driverName: null, driverPhone: null, cost: cost ?? 0 };
      await tx.tripSubcontract.upsert({ where: { tripId }, create: { tripId, ...rent }, update: rent });
      await tx.trip.update({
        where: { id: tripId },
        data: { vehicleId: null, updated_by: userId, ...(trip.status === 'Draft' && trip.driverId ? { status: 'Scheduled' as const } : {}) },
      });
      await tx.tripAssignmentEvent.create({
        data: { tripId, entityType: AssignmentEntityType.VEHICLE, fromId: trip.vehicleId, toId: null, reason: `Rented truck ${plate}`, changedBy: userId },
      });
      await releaseVehiclesIfFree(tx, [trip.vehicleId], [tripId]);
      return trip.vehicleId;
    });
    void logAuditEvent({ req, action: 'TRIP_TRUCK_RENTED', entityType: 'Trip', entityId: tripId, metadata: { from_vehicle_id: from, plate, provider_id: provider_id ?? null, cost: cost ?? 0 } });
    return res.json({ success: true, data: { id: tripId, plate } });
  } catch (err) {
    return answer(res, err, 'rentTruck failed');
  }
};

/** POST /trips/:id/unassign-driver — "No driver": only before the trip starts; after that another driver takes over. */
export const unassignDriver = async (req: Request, res: Response) => {
  try {
    const tripId = await tripIdOf(req);
    const userId = getValidUuid((req as any).user?.id);
    const out = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({
        where: { id: tripId, deletedAt: null },
        select: {
          id: true, ref_id: true, status: true, driverId: true, co_driver_id: true, is_third_party: true, actual_start: true, driver_workflow_state: true,
          stops: { where: { deletedAt: null }, select: { actual_arrival: true, actual_departure: true } },
        },
      }) ?? refuse(404, 'NOT_FOUND', 'Trip not found');
      if (['Completed', 'Invoiced', 'Cancelled'].includes(trip.status)) refuse(409, 'TRIP_CLOSED', "This trip is finished — its driver can't be changed.");
      if (trip.is_third_party) refuse(409, 'THIRD_PARTY_TRIP', 'This trip runs with a hired truck and its own driver.');
      if (!['Draft', 'Scheduled'].includes(trip.status) && !isDelayedNotStarted(trip)) {
        refuse(409, 'TRIP_STARTED', 'This trip has already started. Choose another driver instead.');
      }
      if (trip.co_driver_id) refuse(409, 'HAS_CO_DRIVER', 'This trip has a co-driver. Take the co-driver off first.');
      if (!trip.driverId) return { trip, driverId: null };
      await tx.trip.update({ where: { id: trip.id }, data: { driverId: null, driver_workflow_state: null, updated_by: userId } });
      await tx.tripAssignmentEvent.create({
        data: { tripId, entityType: AssignmentEntityType.DRIVER, fromId: trip.driverId, toId: null, reason: 'Driver taken off the trip', changedBy: userId },
      });
      await releaseDriversIfFree(tx, [trip.driverId], [trip.id]);
      return { trip, driverId: trip.driverId };
    });
    if (out.driverId && await driverWasTold(out.driverId, tripId)) {
      const { ref_id } = out.trip;
      await createDriverNotification(
        out.driverId, 'Trip Reassigned', `Trip ${ref_id ?? ''} is no longer assigned to you.`.replace('  ', ' '),
        'TripReassigned', 'Trip', tripId, { tripId, ref_id, event: 'TripReassigned' },
      ).catch((err: unknown) => logger.error({ err }, 'Failed to send driver reassignment notification'));
    }
    return res.json({ success: true, data: { id: tripId, driver: null } });
  } catch (err) {
    return answer(res, err, 'unassignDriver failed');
  }
};
