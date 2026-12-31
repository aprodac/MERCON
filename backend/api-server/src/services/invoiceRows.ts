/** Loads what utils/invoiceRows.ts needs: trips with their quotation, and what a month was already billed. */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { deploymentTimezone } from './sameDayTrips';
import { asInvoiceStyle, contractKey, printedRows, round2, type Billed, type RowStop, type RowTrip } from '../utils/invoiceRows';

const location = { select: { code: true, name: true } } as const;
export const rowTripSelect = {
  id: true, ref_id: true, awb_number: true, vehicle_type: true, operation_type: true, rate_category: true,
  actual_start: true, planned_start: true, jobOrderLineId: true,
  vehicle: { select: { plate_number: true } },
  subcontract: { select: { vehiclePlate: true } },
  stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' as const }, select: { stop_type: true, location_name: true, location } },
  quotation: {
    select: {
      id: true, rate: true, pricing_basis: true, operation_type: true, line_type: true, vehicle_class: true, trucks_committed: true, trips_per_truck_month: true,
      stops: { orderBy: [{ leg_index: 'asc' as const }, { sequence: 'asc' as const }], select: { stop_type: true, source_label: true, location } },
    },
  },
} satisfies Prisma.TripSelect;
type LoadedTrip = Prisma.TripGetPayload<{ select: typeof rowTripSelect }>;

export function dayIn(tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (d: Date | null | undefined): string | null => (d ? f.format(d) : null);
}

export function toRowTrip(t: LoadedTrip, day: (d: Date | null | undefined) => string | null, ownText: string | null = null): RowTrip {
  const q = t.quotation;
  return {
    id: t.id, ref: t.ref_id ?? t.id.slice(0, 8), awb: t.awb_number?.trim() || null, day: day(t.actual_start ?? t.planned_start),
    plate: t.vehicle?.plate_number ?? t.subcontract?.vehiclePlate ?? null, size: t.vehicle_type, operation: t.operation_type, category: t.rate_category, ownText,
    stops: t.stops.map((s): RowStop => ({ type: s.stop_type, code: s.location?.code ?? null, name: s.location_name || s.location?.name || null })),
    quotation: q && {
      id: q.id, rate: Number(q.rate), basis: q.pricing_basis, operation: q.operation_type, category: q.line_type, size: q.vehicle_class,
      trucks: q.trucks_committed, tripsPerTruck: q.trips_per_truck_month,
      stops: q.stops.map((s): RowStop => ({ type: s.stop_type, code: s.location?.code ?? null, name: s.location?.name || s.source_label || null })),
    },
  };
}

/** What other invoices (not void) already bill of these quotations' months. */
export async function alreadyBilled(trips: RowTrip[], invoiceId: string | null, day: (d: Date | null | undefined) => string | null): Promise<Billed> {
  const keys = new Set(trips.map(contractKey).filter((k): k is string => !!k));
  const out: Billed = new Map();
  if (!keys.size) return out;
  const lines = await prisma.invoiceLine.findMany({
    where: {
      tripChargeId: null,
      trip: { quotationId: { in: [...new Set([...keys].map((k) => k.split('|')[0]))] } },
      invoice: { status: { not: 'Void' }, ...(invoiceId ? { id: { not: invoiceId } } : {}) },
    },
    select: { amount: true, trip: { select: { quotationId: true, operation_type: true, actual_start: true, planned_start: true, quotation: { select: { operation_type: true } } } } },
  });
  for (const l of lines) {
    const t = l.trip!;
    const key = contractKey({ day: day(t.actual_start ?? t.planned_start), operation: t.operation_type, quotation: { id: t.quotationId!, operation: t.quotation?.operation_type ?? null } as RowTrip['quotation'] });
    if (!key || !keys.has(key)) continue;
    const had = out.get(key) ?? { amount: 0, trips: 0 };
    out.set(key, { amount: round2(had.amount + Number(l.amount)), trips: had.trips + 1 });
  }
  return out;
}

/** The rows of a saved invoice, as printed and as sent to ZATCA. */
export async function loadPrintedRows(invoiceId: string) {
  const [inv, tz] = await Promise.all([
    prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: { line_style: true, zatca_status: true, lines: { orderBy: { createdAt: 'asc' }, include: { trip: { select: rowTripSelect } } } },
    }),
    deploymentTimezone(),
  ]);
  const day = dayIn(tz);
  const frozen = inv.zatca_status === 'CLEARED' || inv.zatca_status === 'REPORTED';
  return printedRows(
    inv.lines.map((l) => ({
      tripId: l.tripId, tripChargeId: l.tripChargeId, description: l.description, quantity: Number(l.quantity), rate: Number(l.rate), discount_pct: Number(l.discount_pct),
      amount: Number(l.amount), tax_rate: Number(l.tax_rate), tax_amount: Number(l.tax_amount), row_no: l.row_no, row_label: l.row_label, row_qty: l.row_qty,
      trip: l.trip ? toRowTrip(l.trip, day, l.trip.jobOrderLineId ? l.description : null) : null,
    })),
    asInvoiceStyle(inv.line_style),
    frozen,
  );
}
