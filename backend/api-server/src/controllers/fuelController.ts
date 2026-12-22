/**
 * Fuel log (Admin, Operator): the office copies Petro app fills in by hand.
 *   GET  /fuel/price          company diesel price      PUT /fuel/price { price }
 *   GET  /fuel/context?vehicle_id&at   what the add form prefills
 *   GET  /fuel?startDate&endDate&vehicle_id&search    the fills
 *   GET  /fuel/overview?startDate&endDate             totals + per truck (km, km/L, cost/km)
 *   POST /fuel                one fill                  POST /fuel/batch { fills: [...] }
 * Edit / delete a fill through /expenses/:id like any expense.
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { syncExpenseLedger } from '../utils/expenseLedger';
import { nextExpenseRefId } from './expenseController';
import { fuelContext, fuelOverview, getFuelPrice, listFuel, prepareFill, setFuelPrice, type NewFill } from '../services/fuel/fuelService';

const fail = (res: Response, error: unknown, what: string) => {
  logger.error({ err: error }, `Fuel: ${what} failed`);
  res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Couldn't ${what}.` } });
};
const q = (req: Request, k: string) => (typeof req.query[k] === 'string' && req.query[k] ? String(req.query[k]) : undefined);
const via = (req: Request): 'web' | 'operator_app' => (req.get('X-Client') === 'operator-app' || req.body?.via === 'operator_app' ? 'operator_app' : 'web');

export const getPrice = async (_req: Request, res: Response) => {
  try { res.json({ success: true, data: await getFuelPrice() }); } catch (e) { fail(res, e, 'load the fuel price'); }
};

export const putPrice = async (req: Request, res: Response) => {
  const price = Number(req.body?.price);
  if (!(price > 0) || price > 50) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Enter the price per litre in SAR, e.g. 2.33.' } });
  try { res.json({ success: true, data: await setFuelPrice(Math.round(price * 1000) / 1000, (req as any).user?.id ?? null) }); } catch (e) { fail(res, e, 'save the fuel price'); }
};

export const getContext = async (req: Request, res: Response) => {
  const v = q(req, 'vehicle_id');
  if (!v) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'vehicle_id is required.' } });
  try { res.json({ success: true, data: await fuelContext(v, q(req, 'at')) }); } catch (e) { fail(res, e, 'load the truck'); }
};

export const getFills = async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await listFuel({ startDate: q(req, 'startDate'), endDate: q(req, 'endDate'), vehicle_id: q(req, 'vehicle_id'), search: q(req, 'search') }) }); } catch (e) { fail(res, e, 'load the fuel log'); }
};

export const getOverview = async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await fuelOverview({ startDate: q(req, 'startDate'), endDate: q(req, 'endDate') }) }); } catch (e) { fail(res, e, 'load the fuel overview'); }
};

const numish = z.union([z.number(), z.string()]).transform((v) => (v === '' ? NaN : Number(v)));
const fillBody = z.object({
  vehicle_id: z.string().uuid(),
  trip_id: z.string().uuid().nullish(),
  match_trip: z.boolean().optional(),
  at: z.string().optional(),
  period_start: z.string().nullish(),
  litres: numish,
  price_per_litre: numish,
  amount: numish.nullish(),
  vat_amount: numish.nullish(),
  odometer_km: numish.nullish(),
  odometer_ok: z.boolean().optional(),
  station: z.string().max(120).nullish(),
  payment_method: z.string().max(40).nullish(),
  note: z.string().max(500).nullish(),
  receipt_url: z.string().max(500).nullish(),
});

async function saveFill(body: NewFill, req: Request) {
  const prep = await prepareFill(body, (req as any).user?.id ?? null, via(req));
  if (!prep.ok) return prep;
  for (let attempt = 0; ; attempt++) {
    try {
      const rec = await prisma.expense.create({ data: { ...prep.data, ref_id: await nextExpenseRefId() }, select: { id: true, ref_id: true } });
      await syncExpenseLedger(rec.id, (req as any).user?.id);
      return { ok: true as const, data: rec };
    } catch (err: any) {
      if (err?.code === 'P2002' && attempt < 4) continue;
      throw err;
    }
  }
}

export const postFill = async (req: Request, res: Response) => {
  const parsed = fillBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message } });
  try {
    const r = await saveFill(parsed.data as NewFill, req);
    if (!r.ok) return res.status(r.status).json({ success: false, error: { code: r.code, message: r.message } });
    res.status(201).json({ success: true, data: r.data });
  } catch (e) { fail(res, e, 'save the fill'); }
};

/** Several fills at once (a day's Petro app list). Each is saved or refused on its own. */
export const postBatch = async (req: Request, res: Response) => {
  const fills = Array.isArray(req.body?.fills) ? req.body.fills.slice(0, 100) : [];
  if (!fills.length) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No fills to save.' } });
  try {
    const results = [];
    for (const [i, f] of fills.entries()) {
      const parsed = fillBody.safeParse(f);
      if (!parsed.success) { results.push({ index: i, ok: false, code: 'VALIDATION_ERROR', message: parsed.error.issues[0].message }); continue; }
      const r = await saveFill(parsed.data as NewFill, req);
      results.push(r.ok ? { index: i, ok: true, id: r.data.id, ref_id: r.data.ref_id } : { index: i, ok: false, code: r.code, message: r.message });
    }
    res.status(207).json({ success: true, data: { saved: results.filter((r) => r.ok).length, results } });
  } catch (e) { fail(res, e, 'save the fills'); }
};
