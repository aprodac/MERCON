/**
 * Prices the customer already has for the same truck on the same route, trip type and billing,
 * so a new quotation can replace one instead of adding a second price by mistake
 * (same rule as the web's price table, findSameRates).
 */
import { normalizeBillingTypeToken, normalizeLineTypeToken } from '@mercon/shared-types';
import type { RawQuotation } from '../api/quotationsApi';

export interface RoutePlace { locationId: string | null; name: string }

const norm = (v?: string | null) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const samePlace = (a: RoutePlace, b: RoutePlace) => (!!a.locationId && a.locationId === b.locationId) || (!!norm(a.name) && norm(a.name) === norm(b.name));
const sameLeg = (a: RoutePlace[], b: RoutePlace[]) => a.length === b.length && a.every((p, i) => samePlace(p, b[i]));

const isMonthly = (q: RawQuotation) => (q.pricing_basis ? q.pricing_basis === 'PER_MONTH' : normalizeBillingTypeToken(q.operation_type) === 'Monthly');

export function findSameRates(all: RawQuotation[], want: { going: RoutePlace[]; back: RoutePlace[]; lineType: string; monthly: boolean; vehicleClass: string }, now = Date.now()): RawQuotation[] {
  return all.filter((q) => {
    // Off or ended prices are not offered for trips, so they do not count. valid_to covers its whole day.
    if (!q.is_active || (q.valid_to && new Date(q.valid_to).getTime() + 86_400_000 <= now)) return false;
    if (norm(q.vehicle_class || q.source_vehicle_label) !== norm(want.vehicleClass)) return false;
    if (normalizeLineTypeToken(q.line_type) !== normalizeLineTypeToken(want.lineType) || isMonthly(q) !== want.monthly) return false;
    const leg = (n: number) => [...(q.stops ?? [])].sort((a, b) => a.sequence - b.sequence)
      .filter((s) => (s.leg_index ?? 0) === n)
      .map((s) => ({ locationId: s.location?.id ?? null, name: s.location?.name || s.source_label || '' }));
    return sameLeg(leg(0), want.going) && sameLeg(leg(1), want.back);
  });
}
