import { Request, Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { logger } from '../utils/logger';
import { prisma } from '../db';
import type { DelayDetection } from '../services/tripLifecycle';
import {
  sendDriverPushNotification,
  sendUserPushNotification,
  visibleNotificationMessage,
  type StaffPushOptions,
} from '../services/pushNotificationService';
import { receiptBase } from '../services/pushReceipts';
import { loadPushLog, type PushLogFilter } from '../services/pushLog';
import { publicBaseUrl } from './operatorInboxController';
import { isUuid } from '../utils/uuid';
import { driverDisplayName } from '../services/staffAlerts/messages';

const getIO = () => {
  try {
    return require('../index').io;
  } catch {
    return null;
  }
};

export const getNotifications = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

    const notifications = await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50 // Limit to recent 50
    });

    res.json({ success: true, data: notifications });
  } catch (error) {
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

export const markAsRead = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id;

    const notification = await prisma.notification.findFirst({
      where: { id: id as string, userId: userId as string }
    });

    if (!notification) {
      return res.status(404).json({ success: false, error: { message: 'Notification not found' } });
    }

    const updated = await prisma.notification.update({
      where: { id: id as string },
      data: { is_read: true }
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};

/**
 * POST /notifications/devices — the operator app registers this install's
 * push token for the signed-in Admin/Operator. Matched by install id, then
 * token, so a phone handed to another staff member follows the new sign-in.
 */
export const registerUserDevice = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

  const { token, platform, install_id } = req.body ?? {};
  const pushToken = typeof token === 'string' && token ? token.slice(0, 255) : null;
  const installId = typeof install_id === 'string' && install_id ? install_id.slice(0, 64) : null;
  if (!pushToken && !installId) {
    return res.status(400).json({ success: false, error: { message: 'Device token is required' } });
  }

  try {
    const byInstall = installId ? await prisma.userDevice.findUnique({ where: { install_id: installId } }) : null;
    const byToken = pushToken ? await prisma.userDevice.findUnique({ where: { token: pushToken } }) : null;
    // The same token on another row (an older registration of this phone): free it.
    if (byInstall && byToken && byInstall.id !== byToken.id) {
      await prisma.userDevice.update({ where: { id: byToken.id }, data: { token: null, isActive: false } });
    }
    const existing = byInstall ?? byToken;
    const data = {
      userId,
      isActive: true,
      lastSeenAt: new Date(),
      ...(installId ? { install_id: installId } : {}),
      ...(pushToken ? { token: pushToken } : {}),
      // Where this phone reaches us — its iOS extension reports arrivals there.
      api_base: receiptBase(publicBaseUrl(req)),
      platform: typeof platform === 'string' && platform ? platform.slice(0, 16) : existing?.platform ?? 'unknown',
    };
    const device = existing
      ? await prisma.userDevice.update({ where: { id: existing.id }, data })
      : await prisma.userDevice.create({ data });

    res.json({ success: true, data: { id: device.id, isActive: device.isActive } });
  } catch (error) {
    logger.error({ err: error, userId }, 'Failed to register staff device');
    res.status(500).json({ success: false, error: { message: 'Failed to register device' } });
  }
};

/**
 * GET /notifications/push-log?filter=all|failed|slow&user=<id> — Admins: did
 * staff pushes reach the operator app, and how fast (services/pushLog).
 */
export const getPushLog = async (req: Request, res: Response) => {
  const filter: PushLogFilter = req.query.filter === 'failed' || req.query.filter === 'slow' ? req.query.filter : 'all';
  const user = typeof req.query.user === 'string' && isUuid(req.query.user) ? req.query.user : null;
  try {
    res.json({ success: true, data: await loadPushLog({ filter, userId: user }) });
  } catch (error) {
    logger.error({ err: error }, 'Failed to load push log');
    res.status(500).json({ success: false, error: { message: 'Failed to load the push log' } });
  }
};

/** POST /notifications/devices/logout — this install signed out; stop pushing to it. */
export const logoutUserDevice = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

  const { token, install_id } = req.body ?? {};
  const or = [
    ...(typeof install_id === 'string' && install_id ? [{ install_id }] : []),
    ...(typeof token === 'string' && token ? [{ token }] : []),
  ];
  if (or.length === 0) return res.json({ success: true });

  try {
    await prisma.userDevice.updateMany({ where: { userId, OR: or }, data: { isActive: false } });
    res.json({ success: true });
  } catch (error) {
    logger.error({ err: error, userId }, 'Failed to sign out staff device');
    res.status(500).json({ success: false, error: { message: 'Failed to sign out device' } });
  }
};

export const sendBulkCommunication = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { entity_type, ids, method, subject, message } = req.body;

    if (!Array.isArray(ids) || ids.length === 0 || !method || !message) {
      return res.status(400).json({ success: false, error: { message: 'Validation error: Missing fields' } });
    }

    // In a real scenario, this would integrate with SendGrid or Twilio
    logger.info(`[SIMULATION] Sending ${method} to ${ids.length} ${entity_type}s. Subject: ${subject}`);
    
    // We can also create a notification for the current user confirming the batch sent
    if (userId) {
      await createNotification(
        userId,
        `Bulk ${method} Sent`,
        `Successfully sent communication to ${ids.length} ${entity_type}(s).`,
        'system'
      );
    }

    res.json({ success: true, data: { message: `Simulated sending ${method} to ${ids.length} recipients` } });
  } catch (error) {
    res.status(500).json({ success: false, error: { message: 'Failed to send bulk communication' } });
  }
};

/**
 * Where inside a Trip a tap opens: the Stops tab at one stop, or the photo
 * viewer on the batch holding one uploaded document. Saved on the row and sent
 * in the push, so the Activity list and the push open the same place.
 */
export interface NotificationTarget {
  tab?: 'stops' | 'details';
  stopId?: string;
  documentId?: string;
}

export const createNotification = async (
  userId: string, 
  title: string, 
  message: string, 
  type: string, 
  entity_type?: string, 
  entity_id?: string,
  /** How the phone push differs from the in-app row (e.g. a driver's update as a message from them); false = no push. */
  push?: StaffPushOptions | false,
  target?: NotificationTarget,
) => {
  try {
    const notification = await prisma.notification.create({
      data: {
        userId,
        title,
        message,
        type,
        entity_type,
        entity_id,
        ...(target ? { target: target as Prisma.InputJsonObject } : {}),
      }
    });

    // Send to just this user's private room (they auto-join it on socket connect)
    getIO()?.to(`user:${userId}`).emit(`user:notification:${userId}`, notification);

    // And to their phone(s) via the operator app. 'system' is the user's own
    // confirmation of something they just did on screen — no push for that.
    if (type !== 'system' && push !== false) {
      sendUserPushNotification(
        userId,
        title,
        message,
        { type, entity_type, entity_id, notificationId: notification.id, ...(target ? { target } : {}) },
        notification.id,
        push,
      ).catch((err) => logger.error({ err, userId }, '[NotificationController] Background staff push failed'));
    }

    return notification;
  } catch (error) {
    logger.error({ err: error }, 'Failed to create notification');
  }
};

/** "2h 35m" — how a dispatcher would say it, not 155 minutes. */
function formatDelay(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Tell every active Admin and Operator that a stop was reached late, so the
 * reason can be logged while the driver is still reachable and remembers it.
 *
 * Broadcast rather than assigned: there is no concept of who is on shift, and
 * inventing one would be more machinery than this needs. Whoever is at a
 * screen picks it up, and because the flag is driven by `delay_reason` being
 * null, the first operator to log a reason clears it for everyone — two
 * people cannot both spend time on the same delay.
 *
 * A new Operator account is included automatically from the day it is created;
 * nothing here needs updating as the team grows.
 *
 * Best-effort by design: a notification that fails must never roll back or
 * obscure the trip update that triggered it. Mirrors the emergency broadcast
 * in mobileEmergencyController.
 */
export const notifyOperatorsOfDelay = async (detection: DelayDetection) => {
  try {
    const staff = await prisma.user.findMany({
      where: { role: { in: [Role.Admin, Role.Operator] }, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (staff.length === 0) return;

    const where = detection.locationName ?? (detection.stopType === 'Pickup' ? 'pickup' : 'delivery');
    // Which driver and which truck (TestFlight 29 Oct): "TRP-0099 (Imtiaz Ahmed · DRA-6484)".
    const crew = await prisma.trip.findUnique({
      where: { id: detection.tripId },
      select: { driver: { select: { first_name: true, last_name: true } }, vehicle: { select: { plate_number: true } } },
    });
    const who = [crew?.driver ? driverDisplayName(crew.driver) : null, crew?.vehicle?.plate_number?.trim() || null].filter(Boolean).join(' · ');
    const trip = `${detection.tripRefId ?? 'A trip'}${who ? ` (${who})` : ''}`;

    const videoDoc = await prisma.document.findFirst({
      where: {
        entity_type: 'Trip',
        entity_id: detection.tripId,
        OR: [
          { mime_type: { startsWith: 'video/' } },
          { file_url: { endsWith: '.mp4' } },
          { file_url: { endsWith: '.mov' } },
          { file_url: { endsWith: '.webm' } },
        ],
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    const videoBadge = videoDoc ? ' 📹 Video evidence attached.' : '';
    const late = formatDelay(detection.delayMinutes);
    if (detection.situation === 'not_started') {
      // Its own alert: a trip that never left is not a late truck on the road.
      const message = `${trip} has not started — it was due at ${where} ${late} ago. Call the driver, or move or cancel the trip.`;
      await Promise.all(staff.map((u) => createNotification(u.id, 'Trip not started', message, 'Delay', 'Trip', detection.tripId)));
      return;
    }
    const what =
      detection.situation === 'not_arrived' ? `${trip} is ${late} late for ${where} — the driver has not arrived yet.`
      : detection.situation === 'not_departed' ? `${trip} is ${late} late leaving ${where}.`
      : `${trip} reached ${where} ${late} late.`;
    const message = `${what}${videoBadge} Log the reason while the driver still remembers it.`;

    await Promise.all(
      staff.map((u) =>
        createNotification(u.id, 'Trip Delayed', message, 'Delay', 'Trip', detection.tripId),
      ),
    );
  } catch (error) {
    logger.error({ err: error, tripId: detection.tripId }, 'Failed to notify operators of delay');
  }
};

/** Create a notification addressed to a Driver (mobile). Mirrors createNotification
 *  but keys off driverId instead of userId. */
export const createDriverNotification = async (
  driverId: string,
  title: string,
  message: string,
  type: string,
  entity_type?: string,
  entity_id?: string,
  dataPayload?: Record<string, any>,
  /** `push: false`: stored and sent live to an open app, but no phone notification. */
  opts?: { push?: boolean }
) => {
  try {
    const notification = await prisma.notification.create({
      data: { driverId, title, message, type, entity_type, entity_id }
    });

    // 1. Emit real-time Socket.io event to driver's private room
    const shown = visibleNotificationMessage(message);
    getIO()?.to(`driver:${driverId}`).emit(`driver:notification:${driverId}`, { ...notification, message: shown });

    if (opts?.push === false) return notification;

    // 2. Attempt push notification dispatch (non-blocking for DB and socket)
    const pushData = {
      type,
      entity_type,
      entity_id,
      notificationId: notification.id,
      ...(dataPayload || {}),
    };
    sendDriverPushNotification(driverId, title, shown, pushData, notification.id).catch((err) => {
      logger.error({ err, driverId }, '[NotificationController] Background push dispatch failed');
    });

    return notification;
  } catch (error) {
    logger.error({ err: error }, 'Failed to create driver notification');
  }
};
