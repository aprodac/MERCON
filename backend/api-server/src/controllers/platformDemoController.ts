/**
 * Demo data from the Linaul Control Center (signed platform API):
 *   GET  /platform/demo-data   is it switched on here, the packs, what is in the company now
 *   POST /platform/demo-data   { action: 'load' | 'reset' | 'clear', pack?, by }
 * Only on a server started with DEMO_DATA=on (services/demo/demoData.ts).
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { DemoDataError, demoDataStatus, isDemoPack, runDemoData } from '../services/demo/demoData';

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, error: { code, message } });

const body = z.object({
  action: z.enum(['load', 'reset', 'clear']),
  pack: z.string().trim().optional().nullable(),
  by: z.string().trim().min(1).max(120),
});

export const getDemoData = async (_req: Request, res: Response) => {
  try { res.json({ success: true, data: await demoDataStatus() }); }
  catch (error) {
    logger.error({ err: error }, '[platform] demo data status failed');
    fail(res, 500, 'SERVER_ERROR', 'Could not read the demo data');
  }
};

export const postDemoData = async (req: Request, res: Response) => {
  const parsed = body.safeParse(req.body ?? {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the request');
  const { action, by } = parsed.data;
  const pack = parsed.data.pack ?? null;
  if (pack !== null && !isDemoPack(pack)) return fail(res, 400, 'VALIDATION_ERROR', `Unknown demo pack "${pack}"`);
  try {
    const result = await runDemoData(action, pack as any);
    const auditAction = action === 'load' ? 'DEMO_DATA_LOADED' : action === 'reset' ? 'DEMO_DATA_RESET' : 'DEMO_DATA_CLEARED';
    await logAuditEvent({ req, action: auditAction, entityType: 'Settings', metadata: { pack, by: `Linaul Control Center (${by})`, ...result } });
    res.json({ success: true, data: { ...result, status: await demoDataStatus() } });
  } catch (error) {
    if (error instanceof DemoDataError) return fail(res, error.status, error.code, error.message);
    logger.error({ err: error }, `[platform] demo data ${action} failed`);
    fail(res, 500, 'SERVER_ERROR', `Could not ${action} the demo data`);
  }
};
