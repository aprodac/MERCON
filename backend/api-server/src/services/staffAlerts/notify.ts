/**
 * Driver updates → staff alerts. Every step a driver takes in the app (start,
 * arrive, load, finish a stop, deliver, complete, report a delay, send photos,
 * "Got it" on a trip) becomes a notification for every active Admin and
 * Operator, which createNotification also pushes to their operator-app phones.
 *
 * Not updates: GPS pings, and app/phone state (opened, online, permissions) —
 * a phone that stops working already reaches staff through driverWatch.
 *
 * On the phone each alert reads like a message from the driver: their name as
 * the title and their photo (Android directly; iPhones through the operator
 * app's Notification Service Extension). `baseUrl` is the API's public address
 * from the driver's request, for the photo link.
 *
 * Best-effort like the delay and emergency broadcasts: never throws, so a
 * failed alert can't fail or slow down the driver's request (callers `void` it).
 */
import { Role } from '@prisma/client';
import { prisma } from '../../db';
import { logger } from '../../utils/logger';
import { createNotification, type NotificationTarget } from '../../controllers/notificationController';
import type { PushSender } from '../pushNotificationService';
import { driverSender } from './sender';
import {
  describeTripAcknowledged,
  describeTripPhoto,
  describeTripStatusChange,
  driverDisplayName,
  tripName,
  type DriverUpdateContext,
  type StaffAlert,
  type TripPhotoUpload,
  type TripStatusChange,
} from './messages';

/** Photos of one step arrive one upload at a time — one alert per this window. */
const PHOTO_BATCH_MS = 15 * 60_000;
/** The app may send "Got it" again (retry, second phone); one alert is enough. */
const ACK_REPEAT_MS = 15 * 60_000;

type Context = DriverUpdateContext & { sender: PushSender };

async function loadContext(tripId: string, driverId: string, baseUrl: string | null | undefined): Promise<Context | null> {
  const [trip, driver] = await Promise.all([
    prisma.trip.findUnique({
      where: { id: tripId },
      select: {
        ref_id: true,
        vehicle: { select: { plate_number: true } },
        stops: {
          where: { deletedAt: null },
          orderBy: { stop_sequence: 'asc' },
          select: {
            id: true,
            stop_sequence: true,
            leg_index: true,
            stop_type: true,
            location_name: true,
            location_address: true,
            location: { select: { name: true, address: true } },
          },
        },
      },
    }),
    prisma.driver.findUnique({ where: { id: driverId }, select: { id: true, first_name: true, last_name: true, avatar_url: true } }),
  ]);
  if (!trip) return null;
  const driverName = driverDisplayName(driver);
  return {
    trip: tripName(trip.ref_id, trip.vehicle?.plate_number),
    driverName,
    stops: trip.stops,
    sender: driverSender(baseUrl, driver ?? { id: driverId }, driverName),
  };
}

/** Sends one alert to every active Admin and Operator (each also gets a push from the driver). */
async function notifyAllStaff(
  type: string,
  tripId: string,
  a: StaffAlert,
  sender: PushSender,
  repeatWithinMs?: number,
  target?: NotificationTarget,
): Promise<void> {
  if (repeatWithinMs) {
    const recent = await prisma.notification.findFirst({
      where: {
        type,
        entity_type: 'Trip',
        entity_id: tripId,
        message: a.message,
        userId: { not: null },
        createdAt: { gte: new Date(Date.now() - repeatWithinMs) },
      },
      select: { id: true },
    });
    if (recent) return;
  }
  const staff = await prisma.user.findMany({
    where: { role: { in: [Role.Admin, Role.Operator] }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  const push = { title: sender.name, body: a.pushBody, sender };
  await Promise.all(staff.map((u) => createNotification(u.id, a.title, a.message, type, 'Trip', tripId, push, target)));
}

export async function notifyStaffOfTripStatus(
  driverId: string,
  tripId: string,
  change: TripStatusChange,
  baseUrl?: string | null,
): Promise<void> {
  try {
    const ctx = await loadContext(tripId, driverId, baseUrl);
    const a = ctx && describeTripStatusChange(change, ctx);
    if (!ctx || !a) return;
    // A delay's reason is saved on the stop the truck is heading for (mobileTripController).
    const stopId = change.delayReason?.trim()
      ? (await prisma.tripStop.findFirst({
          where: { tripId, deletedAt: null, actual_arrival: null },
          orderBy: { stop_sequence: 'asc' },
          select: { id: true },
        }))?.id
      : a.stopId;
    await notifyAllStaff(change.delayReason?.trim() ? 'DriverDelay' : 'TripUpdate', tripId, a, ctx.sender, undefined, {
      tab: 'stops',
      ...(stopId ? { stopId } : {}),
    });
  } catch (error) {
    logger.error({ err: error, tripId, driverId }, '[StaffAlerts] Failed to alert staff of a status update');
  }
}

export async function notifyStaffOfTripPhoto(
  driverId: string,
  tripId: string,
  upload: TripPhotoUpload,
  baseUrl?: string | null,
): Promise<void> {
  try {
    const ctx = await loadContext(tripId, driverId, baseUrl);
    if (!ctx) return;
    const a = describeTripPhoto(upload, ctx);
    // The first upload of a batch names it; the app opens the photos it belongs to.
    await notifyAllStaff('TripPhoto', tripId, a, ctx.sender, PHOTO_BATCH_MS, {
      tab: 'stops',
      ...(a.stopId ? { stopId: a.stopId } : {}),
      ...(upload.documentId ? { documentId: upload.documentId } : {}),
    });
  } catch (error) {
    logger.error({ err: error, tripId, driverId }, '[StaffAlerts] Failed to alert staff of a trip photo');
  }
}

export async function notifyStaffOfTripAcknowledged(driverId: string, tripId: string, baseUrl?: string | null): Promise<void> {
  try {
    const ctx = await loadContext(tripId, driverId, baseUrl);
    if (!ctx) return;
    await notifyAllStaff('TripAcknowledged', tripId, describeTripAcknowledged(ctx), ctx.sender, ACK_REPEAT_MS);
  } catch (error) {
    logger.error({ err: error, tripId, driverId }, '[StaffAlerts] Failed to alert staff of a trip acknowledgement');
  }
}

/**
 * A step a third-party driver reported on their one-trip link (services/partnerLink):
 * the same alert a company driver's step makes, from "<their name> (3PL)".
 */
export async function notifyStaffOfPartnerStep(
  tripId: string,
  step: { stopId: string; step: 'arrived' | 'left'; photo: boolean; allDone: boolean },
): Promise<void> {
  try {
    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
      select: {
        ref_id: true,
        subcontract: { select: { driverName: true, vehiclePlate: true, provider: { select: { name: true } } } },
        stops: { where: { id: step.stopId }, select: { stop_type: true, location_name: true, location_address: true, location: { select: { name: true } } } },
      },
    });
    const stop = trip?.stops[0];
    if (!trip || !stop) return;
    const who = trip.subcontract?.driverName?.trim() || trip.subcontract?.provider?.name || 'Third-party driver';
    const place = stop.location_name || stop.location?.name || stop.location_address || 'a stop';
    const did = step.step === 'arrived'
      ? `arrived at ${place}`
      : stop.stop_type === 'Pickup' ? `loaded and left ${place}` : stop.stop_type === 'Dropoff' ? `offloaded and left ${place}` : `left ${place}`;
    const tail = `${step.photo ? ' · photo' : ''}${step.allDone ? ' · last stop done — finish the trip' : ''}`;
    const name = tripName(trip.ref_id, trip.subcontract?.vehiclePlate);
    await notifyAllStaff(
      'TripUpdate',
      tripId,
      { title: `${name} (3PL)`, message: `${who} ${did}${tail}`, pushBody: `${name}: ${did}${tail}`, stopId: step.stopId },
      { id: tripId, name: `${who} (3PL)`, image: null },
      undefined,
      { tab: 'stops', stopId: step.stopId },
    );
  } catch (error) {
    logger.error({ err: error, tripId }, '[StaffAlerts] Failed to alert staff of a partner step');
  }
}
