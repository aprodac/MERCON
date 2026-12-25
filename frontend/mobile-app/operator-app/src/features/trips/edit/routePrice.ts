/**
 * What the customer's quotations say about a trip's route while it is edited (TestFlight 25 Dec,
 * TRP-0698: the route was changed but the old route's price stayed). Pure, so it can be tested.
 */
import {
  monthlyTripShare, normalizeBillingTypeToken, normalizeLineTypeToken, quotationMatchesRoute, tripRouteLegs,
} from '@mercon/shared-types';

export type BillType = 'MONTHLY' | 'EXTRA';

export interface PriceStop { leg_index: number; locationId: string | null; name: string }

/** The parts of a customer's quotation this needs (GET /quotations). */
export interface PriceQuotation {
  id: string;
  name?: string | null;
  rate: number | string;
  driver_payout?: number | string | null;
  operation_type?: string | null;
  billing_type?: string | null;
  line_type?: string | null;
  rate_category?: string | null;
  vehicle_class?: string | null;
  vehicle_type?: string | null;
  trips_per_truck_month?: number | null;
  stops?: { sequence?: number | null; leg_index?: number | null }[] | null;
}

/** The route as text: changes only when a place, the order or a leg does. */
export const routeKeyOf = (stops: PriceStop[]) => stops.map((s) => `${s.leg_index}|${s.locationId ?? s.name.trim().toLowerCase()}`).join('>');

/** One trip's price by this quotation: a monthly rate gives its share per trip. */
export const priceOfQuotation = (q: PriceQuotation, type: BillType): number =>
  type === 'MONTHLY' ? monthlyTripShare(Number(q.rate), q) : Math.round(Number(q.rate) * 100) / 100;

/** The quotation for exactly this route, kind, billing and truck class; the trip's own one first. */
export function quotationForRoute<Q extends PriceQuotation>(
  quotations: Q[],
  want: { stops: PriceStop[]; lineType?: string | null; type: BillType; truckClass?: string | null; currentId?: string | null },
): Q | null {
  if (want.stops.length < 2 || want.stops.some((s) => !s.name.trim())) return null;
  const legs = tripRouteLegs(want.stops.map((s, i) => ({ locationId: s.locationId, location_name: s.name, leg_index: s.leg_index, sequence: i + 1 })));
  const round = want.stops.some((s) => s.leg_index > 0);
  const kind = normalizeLineTypeToken(want.lineType) || (round ? 'ROUND_TRIP' : 'SINGLE_TRIP');
  const billing = want.type === 'MONTHLY' ? 'Monthly' : 'Extra';
  const classOf = (q: Q) => (q.vehicle_class || q.vehicle_type || '').trim().toUpperCase();
  const cls = (want.truckClass ?? '').trim().toUpperCase();
  const fits = quotations.filter((q) =>
    normalizeBillingTypeToken(q.operation_type || q.billing_type) === billing
    && (normalizeLineTypeToken(q.line_type || q.rate_category) || kind) === kind
    && (!cls || !classOf(q) || classOf(q) === cls)
    && Number(q.rate) > 0
    && quotationMatchesRoute(q as never, legs, round));
  return fits.find((q) => q.id === want.currentId) ?? fits.find((q) => !!cls && classOf(q) === cls) ?? fits[0] ?? null;
}
