import { describe, expect, it } from 'vitest';
import { defaultReturnLeg, lineMoney, monthlyTripShare, perTripBilling, routeChecks, type RouteBuilderStop } from '@mercon/shared-types';

describe('monthly pricing', () => {
  it('keeps 30 trips a month when nothing is set (existing quotations unchanged)', () => {
    expect(monthlyTripShare(52500)).toBe(1750);
    expect(monthlyTripShare(52500, { trips_per_truck_month: null })).toBe(1750);
  });

  it('Hail → Qurayyat: 14,500 a month, a trip every 2 days, 2 trucks', () => {
    const m = lineMoney({ rate: 14500, pricing_basis: 'PER_MONTH', trucks_committed: 2, trips_per_truck_month: 15, driver_payout: 300 });
    expect(m.perTrip).toBe(966.67);
    expect(m.monthTotal).toBe(29000);
    expect(m.trucks * m.tripsPerTruck).toBe(30);
    expect(m.driverMonth).toBe(9000);
    expect(m.marginMonth).toBe(20000);
  });

  it('per-trip lines bill the rate as it is', () => {
    expect(lineMoney({ rate: 900, pricing_basis: 'PER_TRIP', driver_payout: 250 }).marginPerTrip).toBe(650);
  });

  it('trip billing follows the quotation terms', () => {
    const slot = { billingAmount: 14500, pricingBasis: 'PER_MONTH' } as any;
    expect(perTripBilling(slot, 'MONTHLY', { rate: 14500, trips_per_truck_month: 15 })).toBeCloseTo(966.67, 2);
  });
});

describe('route checks', () => {
  const s = (name: string, kind: 'Pickup' | 'Dropoff', leg: 0 | 1 = 0): RouteBuilderStop => ({ name, kind, leg });

  it('Jeddah → Makkah → Taif, back Taif → Jeddah without Makkah is fine', () => {
    const going = [s('Jeddah', 'Pickup'), s('Makkah', 'Dropoff'), s('Taif', 'Dropoff')];
    const ret = defaultReturnLeg(going);
    expect(ret.map((r) => r.name)).toEqual(['Taif', 'Jeddah']);
    expect(routeChecks([...going, ...ret], true)).toEqual([]);
  });

  it('blocks a stop with no place', () => {
    const checks = routeChecks([s('Jeddah', 'Pickup'), s('', 'Dropoff'), s('Taif', 'Dropoff')], false);
    expect(checks.some((c) => c.level === 'error')).toBe(true);
  });
});
