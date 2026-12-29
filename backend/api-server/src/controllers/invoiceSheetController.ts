import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { normalizeBillingTypeToken } from '@mercon/shared-types';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { getValidUuid } from '../utils/uuid';
import { logAuditEvent } from '../services/auditService';
import { deploymentTimezone } from '../services/sameDayTrips';
import { matchSheet, sheetCustomer, type SheetRow, type SheetTrip } from '../utils/invoiceSheetMatch';

/** An invoice filled from the Excel sheet the customer confirmed: find its trips, take its prices. */

const text = z.string().trim().max(200).nullable().optional();
export const matchSheetBody = z.object({
  /** Left out: worked out from the trip numbers on the sheet. */
  customerId: z.string().uuid().nullable().optional(),
  /** The draft being edited; its own trips count as free. */
  invoiceId: z.string().uuid().nullable().optional(),
  rows: z.array(z.object({
    row: z.number().int().positive(),
    ref: text, awb: text, plate: text,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    amount: z.number().finite().nullable().optional(),
    amount_is_total: z.boolean().optional(),
  })).min(1, 'The sheet has no rows').max(3000, 'That sheet has more than 3,000 rows'),
});

export const sheetPricesBody = z.object({
  invoiceId: z.string().uuid().nullable().optional(),
  prices: z.array(z.object({ tripId: z.string().uuid(), amount: z.number().positive().max(10_000_000) })).min(1).max(3000),
});

const tripSelect = {
  id: true, ref_id: true, awb_number: true, status: true, customerId: true, billing_amount: true, invoiceId: true,
  actual_start: true, planned_start: true,
  vehicle: { select: { plate_number: true } },
  subcontract: { select: { vehiclePlate: true } },
  charges: { select: { amount: true } },
  invoice: { select: { id: true, ref_id: true } },
  stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' as const }, select: { location_name: true, location: { select: { code: true, name: true } } } },
  invoiceLines: { where: { invoice: { status: { not: 'Void' as const } } }, select: { invoice: { select: { id: true, ref_id: true, status: true } } } },
} satisfies Prisma.TripSelect;
type LoadedTrip = Prisma.TripGetPayload<{ select: typeof tripSelect }>;

function toSheetTrip(t: LoadedTrip, tz: string, invoiceId: string | null): SheetTrip {
  const start = t.actual_start ?? t.planned_start;
  const place = (s: LoadedTrip['stops'][number] | undefined) => s?.location?.code || s?.location_name || s?.location?.name || '';
  const other = t.invoiceLines.map((l) => l.invoice).filter((i) => i.id !== invoiceId);
  const issued = t.invoice && t.invoice.id !== invoiceId ? t.invoice : other.find((i) => i.status !== 'Draft');
  const draft = other.find((i) => i.status === 'Draft');
  return {
    id: t.id,
    ref_id: t.ref_id,
    awb: t.awb_number,
    date: start ? new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(start) : null,
    plates: [t.vehicle?.plate_number, t.subcontract?.vehiclePlate].filter((p): p is string => !!p),
    route: [place(t.stops[0]), place(t.stops[t.stops.length - 1])].filter(Boolean).join(' → '),
    status: t.status,
    customerId: t.customerId,
    billing: Number(t.billing_amount) || 0,
    charges: t.charges.reduce((s, c) => s + Math.max(0, Number(c.amount) || 0), 0),
    invoiced_on: issued ? issued.ref_id ?? 'another invoice' : null,
    draft_on: draft ? draft.ref_id ?? 'another draft' : null,
    draft_id: draft?.id ?? null,
  };
}

const invalid = (res: Response, message: string) => res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message } });

/** POST /invoices/sheet/match — which trip each row of the customer's sheet is. Changes nothing. */
export const matchInvoiceSheet = async (req: Request, res: Response) => {
  try {
    const parsed = matchSheetBody.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0].message);
    const invoiceId = parsed.data.invoiceId ?? null;
    const rows = parsed.data.rows as SheetRow[];
    const tz = await deploymentTimezone();

    const codes = [...new Set(rows.flatMap((r) => [r.ref, r.awb]).filter((c): c is string => !!c))];
    const spellings = [...new Set(codes.flatMap((c) => [c, c.toUpperCase()]))];
    const byCode = spellings.length
      ? await prisma.trip.findMany({ where: { deletedAt: null, OR: [{ ref_id: { in: spellings } }, { awb_number: { in: spellings } }] }, select: tripSelect })
      : [];
    const load = (list: LoadedTrip[]) => list.map((t) => toSheetTrip(t, tz, invoiceId));
    const customerId = parsed.data.customerId ?? sheetCustomer(rows, load(byCode));

    // The customer's trips around the sheet's days: for rows with no number, and numbers typed differently
    const days = rows.map((r) => r.date).filter((d): d is string => !!d).sort();
    const DAY = 86_400_000;
    const span = days.length
      ? { gte: new Date(Date.parse(`${days[0]}T00:00:00Z`) - 2 * DAY), lte: new Date(Date.parse(`${days[days.length - 1]}T00:00:00Z`) + 3 * DAY) }
      : null;
    const around = customerId
      ? await prisma.trip.findMany({
          where: {
            deletedAt: null, customerId,
            ...(span ? { OR: [{ actual_start: span }, { actual_start: null, planned_start: span }] } : { status: 'Completed', invoiceId: null }),
          },
          select: tripSelect,
          orderBy: { planned_start: 'desc' },
          take: 5000,
        })
      : [];
    const trips = load([...new Map([...byCode, ...around].map((t) => [t.id, t])).values()]);
    return res.json({ success: true, data: { customerId, rows: matchSheet(rows, trips, customerId) } });
  } catch (err) {
    logger.error({ err }, 'matchInvoiceSheet failed');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not match the sheet to trips' } });
  }
};

class PriceRefused extends Error {}

/**
 * POST /invoices/sheet/prices — the customer confirmed another price: put it on the trips, so the
 * invoice, the trip and the reports agree. All or nothing. A trip on an issued invoice, or on a
 * draft other than the one being edited, is refused.
 */
export const applySheetPrices = async (req: Request, res: Response) => {
  try {
    const parsed = sheetPricesBody.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0].message);
    const { prices } = parsed.data;
    const invoiceId = parsed.data.invoiceId ?? null;
    const userId = getValidUuid((req as any).user?.id);
    const ids = [...new Set(prices.map((p) => p.tripId))];
    if (ids.length !== prices.length) return invalid(res, 'A trip is on the list twice');

    const changed = await prisma.$transaction(async (tx) => {
      const trips = await tx.trip.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: {
          id: true, ref_id: true, status: true, invoiceId: true, billing_amount: true, operation_type: true, quotationId: true,
          invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { invoiceId: true } },
        },
      });
      if (trips.length !== ids.length) throw new PriceRefused('A trip on the sheet no longer exists. Read the sheet again.');
      const closed = trips.find((t) => t.status !== 'Completed' || t.invoiceId || t.invoiceLines.some((l) => l.invoiceId !== invoiceId));
      if (closed) throw new PriceRefused(`${closed.ref_id ?? 'A trip'} is already on another invoice or not completed, so its price can't change. Read the sheet again.`);
      const out: { id: string; ref: string | null; from: number | null; to: number }[] = [];
      for (const p of prices) {
        const t = trips.find((x) => x.id === p.tripId)!;
        const from = t.billing_amount == null ? null : Number(t.billing_amount);
        if (from !== null && Math.abs(from - p.amount) < 0.005) continue;
        // A monthly trip at another price no longer follows its quotation (as in setTripBilling)
        const unlink = normalizeBillingTypeToken(t.operation_type) === 'Monthly' && t.quotationId ? { quotationId: null } : {};
        await tx.trip.update({ where: { id: t.id }, data: { billing_amount: p.amount, updated_by: userId, ...unlink } });
        await tx.tripFinancials.updateMany({ where: { tripId: t.id }, data: { applied_rate: p.amount, ...unlink } });
        out.push({ id: t.id, ref: t.ref_id, from, to: p.amount });
      }
      return out;
    }, { timeout: 60_000 });

    for (const c of changed) {
      await logAuditEvent({ req, action: 'TRIP_BILLING_CHANGED', entityType: 'Trip', entityId: c.id, metadata: { source: 'customer-sheet', from: { amount: c.from }, to: { amount: c.to } } });
    }
    return res.json({ success: true, data: { changed: changed.length } });
  } catch (err) {
    if (err instanceof PriceRefused) return res.status(409).json({ success: false, error: { code: 'TRIP_NOT_OPEN', message: err.message } });
    logger.error({ err }, 'applySheetPrices failed');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not save the prices' } });
  }
};
