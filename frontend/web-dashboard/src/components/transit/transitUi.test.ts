import { describe, expect, it } from 'vitest';
import { actualToOffer, overviewRoutes, runsLate, transitRouteMatches, type QuotationTransitLeg } from '@mercon/shared-types';
import { againstText, differsBySize, groupRoutes, ttText, wayBackOf } from './transitUi';

const leg = (key: string, over: Partial<QuotationTransitLeg> = {}): QuotationTransitLeg => {
  const [l, from, to] = key.split('|');
  return { key, leg: l as 'out' | 'return', from, to, via: 0, estimatedMin: 270, estimateSource: 'road', savedMin: null, actualAvgMin: null, trips: 0, ...over };
};
const routes = overviewRoutes([
  { customerId: 'b', name: 'SHIPA', quotations: [{ number: 9, name: '', legs: [leg('out|riyadh|jeddah|5 TON')] }] },
  { customerId: 'a', name: 'JDL', quotations: [
    { number: 1, name: '', legs: [leg('out|khamis|najran|5 TON', { savedMin: 300, actualAvgMin: 318, trips: 4 }), leg('return|najran|khamis|5 TON', { actualAvgMin: 296, trips: 3 })] },
    { number: 2, name: '', legs: [leg('out|jeddah|taif|5 TON', { savedMin: 120 }), leg('out|jeddah|taif|10 TON', { savedMin: 150 })] },
  ] },
]);
const by = (id: string) => routes.find((r) => r.id === id)!;

describe('Transit times page', () => {
  it('writes a TT like the Stops panel', () => {
    expect([ttText(300), ttText(330), ttText(40), ttText(0), ttText(null)]).toEqual(['5 h', '5 h 30 min', '40 min', '0 min', '—']);
    expect([againstText(318, 300), againstText(235, 300), againstText(300, 300)]).toEqual(['+18 min', '−1 h 5 min', 'same as TT']);
  });
  it('late means over a TT someone set, by more than 15 min', () => {
    expect(runsLate(by('out|khamis|najran'))).toBe(true);
    expect(runsLate(by('return|najran|khamis'))).toBe(false); // 26 min over the map's time only
  });
  it('lists customers by name, the way back right under its way out', () => {
    const g = groupRoutes(routes, routes);
    expect(g.map((x) => [x.name, x.set, x.total])).toEqual([['JDL', 2, 3], ['SHIPA', 0, 1]]);
    expect(g[0].routes.map((r) => r.id)).toEqual(['out|khamis|najran', 'return|najran|khamis', 'out|jeddah|taif']);
    expect(wayBackOf(by('out|riyadh|jeddah'), routes)).toBeNull();
  });
  it('offers what trips took from 3 trips, and never what is already the TT', () => {
    expect(actualToOffer(by('return|najran|khamis'))).toBe(295);
    expect(actualToOffer({ ...by('out|khamis|najran'), actualAvgMin: 301 })).toBeNull();
    expect(actualToOffer({ ...by('out|khamis|najran'), trips: 2 })).toBeNull();
  });
  it('knows a TT that differs by truck size, and searches customer, place and quotation', () => {
    expect([differsBySize(by('out|jeddah|taif')), differsBySize(by('out|khamis|najran'))]).toEqual([true, false]);
    expect(routes.filter((r) => transitRouteMatches(r, 'jdl #2')).map((r) => r.id)).toEqual(['out|jeddah|taif']);
  });
});
