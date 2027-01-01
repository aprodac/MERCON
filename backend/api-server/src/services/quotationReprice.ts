/**
 * "Use the new price on trips already made" (TestFlight 31 Dec, QT-0031: "quotation edit: ask to
 * apply it for all previous trips done, or select a range of trips").
 *
 * A trip keeps the price and driver pay it was made with, and that price is what is invoiced, so
 * editing a quotation changes new trips only. This lists the quotation's trips that have another
 * price or pay, and gives the chosen ones the quotation's.
 *
 * Left alone: a trip on an invoice, cancelled or already paid for; driver pay that is settled, or that
 * somebody set for that one trip (it matches no pay this quotation ever had); a 3PL partner's cost.
 */
import { Prisma } from '@prisma/client';
import { monthlyTripShare, normalizeBillingTypeToken } from '@mercon/shared-types';
import { prisma } from '../db';
import { deploymentTimezone } from './sameDayTrips';
import { asNumber, splitCoDriverPayout, sumDriverShares, type Money } from '../utils/tripFinancials';
import { localDay } from './vehicleFinancials/engine';

const r2 = (n: number) => Math.round(n * 100) / 100;
const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

export interface RepriceQuotation {
  rate: Money;
  driver_payout: Money;
  pricing_basis: string | null;
  operation_type: string | null;
  trips_per_truck_month: number | null;
}

/** What one trip is charged on this quotation: a monthly rate's share, or the rate itself. */
export function quotedTripPrice(q: RepriceQuotation): number {
  const basis = String(q.pricing_basis ?? '').toUpperCase().replace(/\s+/g, '_');
  const monthly = basis === 'PER_MONTH' || (basis !== 'PER_TRIP' && normalizeBillingTypeToken(q.operation_type) === 'Monthly');
  return monthly ? monthlyTripShare(asNumber(q.rate), q) : r2(asNumber(q.rate));
}

export interface RepriceTrip {
  billing_amount: Money;
  driver_payout: Money;
  co_driver_payout: Money;
  co_driver_id: string | null;
  is_third_party: boolean;
  /** Its driver pay is in a settlement. */
  settled: boolean;
  charges: Array<{ driver_share?: unknown }>;
}

export interface RepriceChange {
  price: { from: number | null; to: number } | null;
  /** Both drivers together, without their part of extra charges. */
  pay: { from: number; to: number } | null;
  /** Why the driver pay stays although the quotation's is another. */
  payKept: 'settled' | 'own' | null;
  /** What to write on the trip for the new pay. */
  write: { driver_payout: number; co_driver_payout: number } | null;
}

/** What changes on one trip. `knownPays`: every driver pay the quotation has had. Pure. */
export function repriceTrip(q: RepriceQuotation, knownPays: number[], t: RepriceTrip): RepriceChange {
  const to = quotedTripPrice(q);
  const from = t.billing_amount == null ? null : asNumber(t.billing_amount);
  const out: RepriceChange = { price: to > 0 && (from === null || !same(from, to)) ? { from, to } : null, pay: null, payKept: null, write: null };

  const pay = asNumber(q.driver_payout);
  if (t.is_third_party || pay <= 0) return out;
  // The driver's part of extra charges is in his pay and stays on top of the new one.
  const shares = sumDriverShares(t.charges);
  const driver = r2(asNumber(t.driver_payout) - shares);
  const co = asNumber(t.co_driver_payout);
  const now = r2(driver + co);
  if (same(now, pay)) return out;
  const split = splitCoDriverPayout({ totalPayout: pay, hasCoDriver: !!t.co_driver_id, explicitCoDriverPayout: undefined });
  const evenSplit = t.co_driver_id ? same(driver, co) : co === 0;
  // 0: the trip has no pay of its own and already follows the quotation, so nothing to write.
  if (now === 0) return out;
  if (t.settled) return { ...out, payKept: 'settled' };
  if (!evenSplit || !knownPays.some((p) => same(p, now))) return { ...out, payKept: 'own' };
  return { ...out, pay: { from: now, to: pay }, write: { driver_payout: r2(split.driverPayout + shares), co_driver_payout: split.coDriverPayout } };
}

const TRIP = {
  id: true, ref_id: true, status: true, billing_amount: true, driver_payout: true, co_driver_payout: true, co_driver_id: true, is_third_party: true,
  paid_amount: true, invoiceId: true, actual_start: true, planned_start: true, createdAt: true,
  driver: { select: { first_name: true, last_name: true } },
  vehicle: { select: { plate_number: true } },
  charges: { select: { driver_share: true } },
  settlementLines: { select: { id: true }, take: 1 },
  invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { id: true }, take: 1 },
} satisfies Prisma.TripSelect;

export interface RepriceRow extends RepriceChange {
  id: string;
  ref_id: string | null;
  status: string;
  /** Company-local day the trip started. */
  day: string;
  driver: string | null;
  plate: string | null;
}

export interface RepriceList {
  price: number;
  driver_pay: number | null;
  /** Newest first. */
  trips: RepriceRow[];
  /** Trips with another price that are on an invoice or paid, so they stay as they are. */
  billed: number;
}

/** The quotation's trips that have another price or driver pay. Null: no such quotation. */
export async function tripsToReprice(quotationId: string, db: Prisma.TransactionClient = prisma): Promise<RepriceList | null> {
  const q = await db.quotation.findFirst({
    where: { id: quotationId, deletedAt: null },
    select: {
      rate: true, driver_payout: true, pricing_basis: true, operation_type: true, trips_per_truck_month: true,
      priceHistory: { select: { old_driver_payout: true, new_driver_payout: true } },
    },
  });
  if (!q) return null;
  const knownPays = q.priceHistory.flatMap((h) => [h.old_driver_payout, h.new_driver_payout]).filter((p) => p != null).map((p) => asNumber(p));
  const tz = await deploymentTimezone();
  const trips = await db.trip.findMany({ where: { quotationId, deletedAt: null, status: { not: 'Cancelled' } }, select: TRIP });

  let billed = 0;
  const rows: RepriceRow[] = [];
  for (const t of trips) {
    const change = repriceTrip(q, knownPays, { ...t, settled: t.settlementLines.length > 0 });
    if (!change.price && !change.pay) continue;
    if (t.status === 'Invoiced' || t.invoiceId || t.invoiceLines.length || asNumber(t.paid_amount) > 0) { billed += 1; continue; }
    rows.push({
      ...change, id: t.id, ref_id: t.ref_id, status: t.status,
      day: localDay(t.actual_start ?? t.planned_start ?? t.createdAt, tz),
      driver: t.driver ? `${t.driver.first_name} ${t.driver.last_name}`.trim() : null,
      plate: t.vehicle?.plate_number ?? null,
    });
  }
  rows.sort((a, b) => b.day.localeCompare(a.day) || (b.ref_id ?? '').localeCompare(a.ref_id ?? ''));
  return { price: quotedTripPrice(q), driver_pay: q.driver_payout == null ? null : asNumber(q.driver_payout), trips: rows, billed };
}

/** Gives the chosen trips the quotation's price and driver pay. Trips no longer on the list are skipped. */
export async function applyQuotationPrice(quotationId: string, tripIds: string[], userId: string | null): Promise<{ changed: RepriceRow[]; skipped: number } | null> {
  return prisma.$transaction(async (tx) => {
    const list = await tripsToReprice(quotationId, tx);
    if (!list) return null;
    const q = await tx.quotation.findUniqueOrThrow({ where: { id: quotationId } });
    const wanted = new Set(tripIds);
    const changed: RepriceRow[] = [];
    for (const t of list.trips.filter((x) => wanted.has(x.id))) {
      // Checked again in the write itself: an invoice made meanwhile keeps its amount.
      const done = await tx.trip.updateMany({
        where: { id: t.id, invoiceId: null, status: { notIn: ['Invoiced', 'Cancelled'] }, invoiceLines: { none: { invoice: { status: { not: 'Void' } } } } },
        data: { ...(t.price ? { billing_amount: t.price.to } : {}), ...(t.write ?? {}), updated_by: userId },
      });
      if (!done.count) continue;
      if (t.price) {
        const fin = { quotationId, applied_rate: q.rate, quotation_pricing_basis: q.pricing_basis };
        await tx.tripFinancials.upsert({ where: { tripId: t.id }, update: fin, create: { tripId: t.id, ...fin } });
      }
      changed.push(t);
    }
    return { changed, skipped: wanted.size - changed.length };
  }, { timeout: 60_000 });
}
