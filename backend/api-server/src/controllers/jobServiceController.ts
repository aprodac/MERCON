/**
 * Service catalogue for job orders (module `job-orders`, Admin + Operator): services (Transport,
 * Crane, Packaging…), their types with default prices, and the custom fields an order line of that
 * type must answer. Company master data — the starter set is only made when someone asks for it.
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { isUuid } from '../utils/uuid';
import { STARTER_CATALOGUE, fieldDefSchema, normalizeFields, type FieldDef } from '../services/jobOrders/catalogue';
import { deploymentTimezone } from '../services/sameDayTrips';
import { dateOf, ratesInForce } from '../services/jobOrders/serviceRates';

const text = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().min(0).max(10_000_000);

export const serviceBody = z.object({
  name: text(80).min(1, 'Name the service'),
  description: text(300).optional().nullable(),
  kind: z.enum(['Transport', 'Equipment', 'Manpower']),
  own_allowed: z.boolean().default(true),
  partner_allowed: z.boolean().default(true),
  is_active: z.boolean().default(true),
  sort: z.coerce.number().int().min(0).max(9999).default(0),
}).refine((b) => b.own_allowed || b.partner_allowed, 'Allow our own team, a partner, or both');
export const serviceUpdateBody = z.object({
  name: text(80).min(1).optional(),
  description: text(300).optional().nullable(),
  kind: z.enum(['Transport', 'Equipment', 'Manpower']).optional(),
  own_allowed: z.boolean().optional(),
  partner_allowed: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort: z.coerce.number().int().min(0).max(9999).optional(),
});

export const typeBody = z.object({
  name: text(80).min(1, 'Name the type'),
  description: text(300).optional().nullable(),
  rate_unit: z.enum(['Trip', 'Hour', 'Day', 'Job']).optional().nullable(),
  planned_units: z.coerce.number().min(0).max(10_000).optional().nullable(),
  unit_price: money.optional().nullable(),
  unit_cost: money.optional().nullable(),
  fields: z.array(fieldDefSchema).max(30).default([]),
  is_active: z.boolean().default(true),
  sort: z.coerce.number().int().min(0).max(9999).default(0),
});
export const typeUpdateBody = typeBody.partial().extend({ fields: z.array(fieldDefSchema).max(30).optional() });

export const catalogueQuery = z.object({
  all: z.enum(['true', 'false']).optional(),
  /** Add each type's agreed rate for this customer (in force on `on`, default today). */
  customer_id: z.string().uuid().optional(),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

class CatalogueError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const fail = (res: Response, err: unknown, what: string) => {
  if (err instanceof CatalogueError) return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  if (err instanceof Error && /give it at least one choice/.test(err.message)) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: err.message } });
  logger.error({ err }, `Service catalogue: ${what} failed`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Could not ${what}` } });
};
const userId = (req: Request) => (isUuid((req as any).user?.id) ? (req as any).user.id as string : null);
const num = (d: Prisma.Decimal | null) => (d == null ? null : Number(d));

/** Rate units that make sense for each kind: transport is always per trip. */
function checkRateUnit(kind: string, unit: string | null | undefined) {
  if (!unit) return;
  if (kind === 'Transport' && unit !== 'Trip') throw new CatalogueError(400, 'VALIDATION_ERROR', 'Transport is priced per trip.');
  if (kind !== 'Transport' && unit === 'Trip') throw new CatalogueError(400, 'VALIDATION_ERROR', 'Equipment and manpower are priced per hour, day or job.');
}

function presentType(t: Prisma.JobServiceTypeGetPayload<{ include: { _count: { select: { lines: true } } } }>) {
  return {
    id: t.id, serviceId: t.serviceId, name: t.name, description: t.description,
    rate_unit: t.rate_unit, planned_units: num(t.planned_units), unit_price: num(t.unit_price), unit_cost: num(t.unit_cost),
    fields: (t.fields as unknown as FieldDef[] | null) ?? [],
    is_active: t.is_active, sort: t.sort, used_on: t._count.lines,
  };
}

async function loadCatalogue(all: boolean) {
  const services = await prisma.jobService.findMany({
    where: all ? {} : { is_active: true },
    include: { types: { where: all ? {} : { is_active: true }, include: { _count: { select: { lines: true } } }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] } },
    orderBy: [{ sort: 'asc' }, { name: 'asc' }],
  });
  return services.map((s) => ({
    id: s.id, name: s.name, description: s.description, kind: s.kind, own_allowed: s.own_allowed, partner_allowed: s.partner_allowed,
    is_active: s.is_active, sort: s.sort, types: s.types.map(presentType),
  }));
}

/** GET /job-orders/catalogue — active services and types (`?all=true` for the settings page). */
export const getCatalogue = async (req: Request, res: Response) => {
  try {
    const q = req.query as z.infer<typeof catalogueQuery>;
    const data = await loadCatalogue(q.all === 'true');
    if (q.customer_id) {
      // The customer's agreed price per type, so the order forms fill it instead of the default.
      const on = q.on ?? new Date().toLocaleDateString('en-CA', { timeZone: await deploymentTimezone() });
      const rates = await ratesInForce(q.customer_id, on);
      for (const s of data) {
        for (const t of s.types as (ReturnType<typeof presentType> & { agreed?: unknown })[]) {
          const r = rates.get(t.id);
          t.agreed = r ? { id: r.id, rate_unit: r.rate_unit, unit_price: Number(r.unit_price), unit_cost: num(r.unit_cost), valid_to: dateOf(r.valid_to), notes: r.notes } : null;
        }
      }
    }
    res.json({ success: true, data });
  } catch (err) { fail(res, err, 'load the catalogue'); }
};

/** POST /job-orders/catalogue/services */
export const createService = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof serviceBody>;
    await prisma.jobService.create({ data: { ...b, description: b.description || null, created_by: userId(req), updated_by: userId(req) } });
    res.status(201).json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'add the service'); }
};

/** PATCH /job-orders/catalogue/services/:id — a service's kind can't change once a type is used on an order. */
export const updateService = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof serviceUpdateBody>;
    const s = await prisma.jobService.findUnique({ where: { id: String(req.params.id) }, include: { types: { select: { _count: { select: { lines: true } } } } } });
    if (!s) throw new CatalogueError(404, 'NOT_FOUND', 'Service not found');
    if (b.kind && b.kind !== s.kind && s.types.some((t) => t._count.lines > 0)) {
      throw new CatalogueError(409, 'IN_USE', 'Orders already use this service, so it can\'t change between transport, equipment and manpower. Make a new service instead.');
    }
    const own = b.own_allowed ?? s.own_allowed;
    const partner = b.partner_allowed ?? s.partner_allowed;
    if (!own && !partner) throw new CatalogueError(400, 'VALIDATION_ERROR', 'Allow our own team, a partner, or both');
    await prisma.jobService.update({ where: { id: s.id }, data: { ...b, ...(b.description !== undefined ? { description: b.description || null } : {}), updated_by: userId(req) } });
    res.json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'save the service'); }
};

/** DELETE /job-orders/catalogue/services/:id — only when no order uses its types; else switch it off. */
export const deleteService = async (req: Request, res: Response) => {
  try {
    const s = await prisma.jobService.findUnique({ where: { id: String(req.params.id) }, include: { types: { select: { _count: { select: { lines: true } } } } } });
    if (!s) throw new CatalogueError(404, 'NOT_FOUND', 'Service not found');
    if (s.types.some((t) => t._count.lines > 0)) throw new CatalogueError(409, 'IN_USE', 'Orders use this service. Switch it off instead, so old orders keep it.');
    await prisma.jobService.delete({ where: { id: s.id } });
    res.json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'delete the service'); }
};

/** POST /job-orders/catalogue/services/:id/types */
export const createType = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof typeBody>;
    const s = await prisma.jobService.findUnique({ where: { id: String(req.params.id) } });
    if (!s) throw new CatalogueError(404, 'NOT_FOUND', 'Service not found');
    checkRateUnit(s.kind, b.rate_unit);
    const fields = normalizeFields(b.fields);
    await prisma.jobServiceType.create({
      data: {
        serviceId: s.id, name: b.name, description: b.description || null,
        rate_unit: s.kind === 'Transport' ? 'Trip' : (b.rate_unit ?? null), planned_units: b.planned_units ?? null,
        unit_price: b.unit_price ?? null, unit_cost: b.unit_cost ?? null,
        fields: fields as unknown as Prisma.InputJsonValue, is_active: b.is_active, sort: b.sort,
        created_by: userId(req), updated_by: userId(req),
      },
    });
    res.status(201).json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'add the type'); }
};

/** PATCH /job-orders/catalogue/types/:id — orders made before keep the fields they were asked. */
export const updateType = async (req: Request, res: Response) => {
  try {
    const b = req.body as z.infer<typeof typeUpdateBody>;
    const t = await prisma.jobServiceType.findUnique({ where: { id: String(req.params.id) }, include: { service: true } });
    if (!t) throw new CatalogueError(404, 'NOT_FOUND', 'Type not found');
    checkRateUnit(t.service.kind, b.rate_unit);
    const data: Prisma.JobServiceTypeUpdateInput = { updated_by: userId(req) };
    if (b.name !== undefined) data.name = b.name;
    if (b.description !== undefined) data.description = b.description || null;
    if (b.rate_unit !== undefined) data.rate_unit = t.service.kind === 'Transport' ? 'Trip' : b.rate_unit;
    if (b.planned_units !== undefined) data.planned_units = b.planned_units;
    if (b.unit_price !== undefined) data.unit_price = b.unit_price;
    if (b.unit_cost !== undefined) data.unit_cost = b.unit_cost;
    if (b.is_active !== undefined) data.is_active = b.is_active;
    if (b.sort !== undefined) data.sort = b.sort;
    if (b.fields !== undefined) data.fields = normalizeFields(b.fields) as unknown as Prisma.InputJsonValue;
    await prisma.jobServiceType.update({ where: { id: t.id }, data });
    res.json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'save the type'); }
};

/** DELETE /job-orders/catalogue/types/:id — only when unused; else switch it off. */
export const deleteType = async (req: Request, res: Response) => {
  try {
    const t = await prisma.jobServiceType.findUnique({ where: { id: String(req.params.id) }, include: { _count: { select: { lines: true } } } });
    if (!t) throw new CatalogueError(404, 'NOT_FOUND', 'Type not found');
    if (t._count.lines > 0) throw new CatalogueError(409, 'IN_USE', `${t._count.lines} order line${t._count.lines === 1 ? ' uses' : 's use'} this type. Switch it off instead.`);
    await prisma.jobServiceType.delete({ where: { id: t.id } });
    res.json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'delete the type'); }
};

/** POST /job-orders/catalogue/starter — adds the usual services (MMT's list) to an empty catalogue. */
export const createStarterCatalogue = async (req: Request, res: Response) => {
  try {
    if ((await prisma.jobService.count()) > 0) throw new CatalogueError(409, 'NOT_EMPTY', 'The catalogue already has services.');
    const by = userId(req);
    await prisma.$transaction(STARTER_CATALOGUE.map((s, i) => prisma.jobService.create({
      data: {
        name: s.name, description: s.description, kind: s.kind, sort: i, created_by: by, updated_by: by,
        types: {
          create: s.types.map((t, j) => ({
            name: t.name, sort: j, rate_unit: s.kind === 'Transport' ? 'Trip' : (t.rate_unit ?? null),
            fields: normalizeFields(t.fields.map((f) => fieldDefSchema.parse(f))) as unknown as Prisma.InputJsonValue,
            created_by: by, updated_by: by,
          })),
        },
      },
    })));
    res.status(201).json({ success: true, data: await loadCatalogue(true) });
  } catch (err) { fail(res, err, 'add the starter catalogue'); }
};
