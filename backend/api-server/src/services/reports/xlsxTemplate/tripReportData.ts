import { dutyStopName, lineTypeLabel, normalizeBillingTypeToken, normalizeLineTypeToken, type TripReportFieldKey } from '@mercon/shared-types';
import { prisma } from '../../../db';
import { computeTripChargesTotal } from '../../../utils/tripFinancials';
import { deploymentTimezone } from '../../sameDayTrips';
import { dayStartInZone } from '../transitDelayReport';
import { companyText } from '../../../utils/companyIdentity';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export interface TripReportFilters {
  startDate?: string;
  endDate?: string;
  customerId?: string;
  status?: string;
  /**
   * Only trips of this line type (SINGLE_TRIP, ROUND_TRIP, 10_HRS, 12_HRS —
   * LINE_TYPES in @mercon/shared-types), for a customer who wants e.g. a
   * separate sheet for round trips. A trip keeps its line type in the legacy
   * `rate_category` column, spelled either way ("ROUND_TRIP" / "Round Trip"),
   * and older trips only have it on their quotation — so it's compared
   * normalised, in memory, not with an exact-match where clause.
   */
  lineType?: string;
  /**
   * Exactly these trips (e.g. the ones billed on an invoice) instead of a
   * date range. Soft-deleted trips are kept here: they were billed, so the
   * sheet must still match the invoice.
   */
  tripIds?: string[];
  /** The sheet of an invoice: what it bills per trip, so the sheet adds up to the invoice. */
  billed?: Map<string, { freight: number; charges: number; vat: number }>;
}

const PAGE_SIZE = 1000;
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Saudi VAT, for a trip that is on no invoice yet. */
const VAT_RATE = 0.15;

/** "10 TON" / "05 TON", as customers write it, from any spelling ("6.5M-10TON"); null when it names no size. */
export function truckSize(type: string | null | undefined): string | null {
  const s = (type ?? '').toUpperCase();
  const range = /(\d+)\s*-\s*(\d+)\s*TON/.exec(s);
  if (range && Number(range[1]) < Number(range[2])) return `${range[1]}-${range[2]} TON`;
  const ton = /(\d+)\s*TON/.exec(s);
  if (ton) return `${ton[1].padStart(2, '0')} TON`;
  return /\b40\s*(FT|FEET|FIT|F\b)/.test(s) ? '40 FEET' : null;
}

/**
 * Fetches trips for a company report, fixing three problems in the original
 * `getCustomReport`:
 *  - filters on the trip's own date (actual_start, falling back to
 *    planned_start for trips that haven't started) instead of `createdAt`,
 *    so "this month's trips" actually means trips that happened this month;
 *  - has no row cap — pages internally in chunks of 1000 so a full month's
 *    ledger exports completely instead of silently truncating at 500;
 *  - resolves `receiver` from the dropoff stop's real location_name /
 *    location_address instead of the placeholder "Dropoff Stop N".
 */
export async function fetchTripRows(
  filters: TripReportFilters
): Promise<Record<TripReportFieldKey, unknown>[]> {
  const { startDate, endDate, customerId, status, lineType, tripIds, billed } = filters;
  const wantedLineType = lineType ? normalizeLineTypeToken(lineType) : '';

  // Whole days in the deployment zone (Riyadh), not the server's clock: a trip loading at
  // 01:00 belongs to that day's sheet, which matters for the one-day (daily) sheet.
  const dateRange: { gte?: Date; lte?: Date } = {};
  const tz = await deploymentTimezone();
  const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  if (startDate) dateRange.gte = YMD.test(String(startDate)) ? dayStartInZone(String(startDate), tz) : new Date(startDate);
  if (endDate) {
    if (YMD.test(String(endDate))) {
      const next = new Date(`${String(endDate).slice(0, 10)}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      dateRange.lte = new Date(dayStartInZone(next.toISOString().slice(0, 10), tz).getTime() - 1);
    } else {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      dateRange.lte = end;
    }
  }

  const whereClause: any = tripIds ? { id: { in: tripIds } } : { deletedAt: null };
  if (Object.keys(dateRange).length > 0) {
    whereClause.OR = [
      { actual_start: dateRange },
      { AND: [{ actual_start: null }, { planned_start: dateRange }] },
    ];
  }
  if (customerId && customerId !== 'all') whereClause.customerId = customerId;
  if (status && status !== 'all') whereClause.status = status;

  const settings = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { companyLegalName: true } });
  const defaultCarrierName = settings?.companyLegalName || companyText('MERCON Logistics', null);

  const rows: Record<TripReportFieldKey, unknown>[] = [];
  let skip = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const page = await prisma.trip.findMany({
      where: whereClause,
      orderBy: [{ actual_start: 'asc' }, { planned_start: 'asc' }],
      skip,
      take: PAGE_SIZE,
      include: {
        customer: { select: { name: true } },
        driver: { select: { first_name: true, last_name: true, phone_primary: true } },
        vehicle: { select: { plate_number: true, capacity_kg: true, asset_type: true } },
        stops: { where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' }, include: { location: { select: { city: true } } } },
        charges: true,
        invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { amount: true, tax_amount: true } },
        subcontract: { include: { provider: { select: { name: true } } } },
        quotation: { select: { line_type: true, operation_type: true, stops: { orderBy: [{ leg_index: 'asc' }, { sequence: 'asc' }], select: { stop_type: true, source_label: true, location: { select: { name: true, city: true } } } } } },
      },
    });
    if (page.length === 0) break;

    for (const t of page) {
      const tripLineType = t.rate_category || t.quotation?.line_type || null;
      if (wantedLineType && normalizeLineTypeToken(tripLineType) !== wantedLineType) continue;

      const pickup = t.stops.find((s) => s.stop_type === 'Pickup');
      const dropoff = t.stops.find((s) => s.stop_type === 'Dropoff');
      const onInvoice = billed?.get(t.id);
      const billing = onInvoice?.freight ?? Number(t.billing_amount ?? 0);
      const chargesTotal = onInvoice?.charges ?? computeTripChargesTotal(t.charges);
      const totalAmt = billing + chargesTotal;
      // The invoice's own VAT; else at the rate the trip was billed with
      const net = t.invoiceLines.reduce((s, l) => s + Number(l.amount), 0);
      const vatRate = net > 0 ? t.invoiceLines.reduce((s, l) => s + Number(l.tax_amount), 0) / net : VAT_RATE;
      const vat = onInvoice ? cents(onInvoice.vat) : cents(totalAmt * vatRate);
      const driverCharge = Number(t.driver_payout ?? 0);
      const balance = totalAmt - (chargesTotal + driverCharge);
      // A third-party trip is driven by the subcontractor's driver and truck,
      // which live on the subcontract, not on driver/vehicle.
      const sub = t.is_third_party ? t.subcontract : null;
      const vehicleTypeLabel = sub
        ? sub.vehicleType || t.vehicle_type || 'N/A'
        : t.vehicle
          ? `${(t.vehicle.capacity_kg / 1000).toFixed(0)} TON (${t.vehicle.asset_type})`
          : 'N/A';

      // The trip's day in Riyadh, with no time: a trip loaded at 01:00 must not show the day before
      const day = dayOf.format(t.actual_start || t.planned_start || t.createdAt);
      // The driver's "Riyadh load 2" is not a place for a customer's sheet: the quotation's place, else its city
      const placeName = (s: typeof pickup): string => {
        const duty = dutyStopName(s?.location_name);
        if (!duty) return s?.location_name || s?.location_address || 'N/A';
        const booked = t.quotation?.stops.find((q) => q.stop_type === s!.stop_type);
        return booked?.location?.name || booked?.source_label || s!.location?.city || duty.place;
      };
      const from = placeName(pickup);
      const to = placeName(dropoff);
      const city = (s: typeof pickup) => (s?.location?.city || (s ? placeName(s) : '')).trim();
      const local = !!city(pickup) && city(pickup).toLowerCase() === city(dropoff).toLowerCase();
      const kind = tripLineType ? lineTypeLabel(normalizeLineTypeToken(tripLineType)).toLowerCase().replace(/hours? duty/, 'hrs') : null;

      rows.push({
        serial: rows.length + 1,
        ref_id: t.ref_id || t.id,
        awb_number: t.awb_number || '',
        date: new Date(`${day}T00:00:00Z`),
        driver_name: sub ? sub.driverName || 'N/A' : t.driver ? `${t.driver.first_name} ${t.driver.last_name}` : 'N/A',
        driver_phone: (sub ? sub.driverPhone : t.driver?.phone_primary) || 'N/A',
        vehicle_plate: (sub ? sub.vehiclePlate : t.vehicle?.plate_number) || 'N/A',
        vehicle_type: vehicleTypeLabel,
        carrier_name: t.carrier_name || sub?.provider?.name || defaultCarrierName,
        customer_name: t.customer?.name || 'N/A',
        receiver: to,
        origin: from,
        destination: to,
        destination_local: local ? `${city(dropoff)} Local${kind ? ` (${kind})` : ''}` : to,
        total_charges: chargesTotal,
        billing_amount: billing,
        total_amount: totalAmt,
        vat_amount: vat,
        total_with_vat: cents(totalAmt + vat),
        driver_payout: driverCharge,
        balance_amount: balance,
        status: t.status,
        // Always the display name ("Round trip"), however the trip spelled it.
        rate_category: tripLineType ? lineTypeLabel(normalizeLineTypeToken(tripLineType)) : 'N/A',
        billing_type: normalizeBillingTypeToken(t.operation_type || t.quotation?.operation_type).toUpperCase(),
        month: new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }).toUpperCase(),
        // The size booked and billed; the truck sent can be another
        vehicle_size: truckSize(sub?.vehicleType) ?? truckSize(t.vehicle_type) ?? truckSize(vehicleTypeLabel) ?? vehicleTypeLabel,
      });
    }

    if (page.length < PAGE_SIZE) break;
    skip += PAGE_SIZE;
  }

  return rows;
}
