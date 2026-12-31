/**
 * POST /drivers/truck-assignment/preview — what changing a truck's driver (or a
 * driver's truck) will do, for the confirm step in the web and operator app.
 * POST /drivers/truck-assignment — do it. See services/truckAssignment.ts. With `after_trip_id` it
 * waits for that trip to end (services/truckHandover.ts); DELETE /drivers/truck-handover/:id stops it.
 */
import { Request, Response } from 'express';
import { AssignmentError, applyTruckAssignment, previewTruckAssignment, type AssignmentRequest } from '../services/truckAssignment';
import { cancelHandover, planTruckHandover } from '../services/truckHandover';
import { logger } from '../utils/logger';

const fail = (res: Response, error: unknown, what: string) => {
  if (error instanceof AssignmentError) {
    return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
  }
  logger.error({ err: error }, `Failed to ${what} truck assignment`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Failed to ${what} the truck assignment` } });
};

export const previewAssignment = async (req: Request, res: Response) => {
  try {
    res.json({ success: true, data: await previewTruckAssignment(req.body as AssignmentRequest) });
  } catch (error) {
    fail(res, error, 'preview');
  }
};

export const applyAssignment = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id ?? null;
    const { after_trip_id, ...body } = req.body as AssignmentRequest & { after_trip_id?: string | null };
    const data = after_trip_id && body.driver_id && body.vehicle_id
      ? await planTruckHandover({ driver_id: body.driver_id, vehicle_id: body.vehicle_id, after_trip_id }, userId)
      : await applyTruckAssignment(body, userId);
    res.json({ success: true, data });
  } catch (error) {
    fail(res, error, 'save');
  }
};

export const stopHandover = async (req: Request, res: Response) => {
  try {
    if (!await cancelHandover(String(req.params.id))) throw new AssignmentError(404, 'NOT_FOUND', 'This handover is already done or stopped.');
    res.json({ success: true, data: { id: req.params.id } });
  } catch (error) {
    fail(res, error, 'change');
  }
};
