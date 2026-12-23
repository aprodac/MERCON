import React from 'react';
(globalThis as any).React = React;
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { overviewRoutes } from '@mercon/shared-types';
import { QuotationTT, routesOfQuotations } from './QuotationTT';

const leg = (l: 'out' | 'return', from: string, to: string, savedMin: number | null) => ({
  key: `${l}|${from.toLowerCase()}|${to.toLowerCase()}|10 TON`, leg: l, from, to, via: 0, estimatedMin: 600, estimateSource: 'road' as const, savedMin, actualAvgMin: null, trips: 0,
});
const data = [
  { customerId: 'a', name: 'A', quotations: [
    { quotationId: 'q1', number: 1, name: '', legs: [leg('return', 'Al Bahah', 'Riyadh', null), leg('out', 'Riyadh', 'Al Bahah', 660)] },
    { quotationId: 'q2', number: 2, name: '', legs: [leg('out', 'Riyadh', 'Jeddah', null)] },
  ] },
  // Another customer on the same route has its own TT.
  { customerId: 'b', name: 'B', quotations: [{ quotationId: 'q3', number: 1, name: '', legs: [leg('out', 'Riyadh', 'Al Bahah', 300)] }] },
];
const all = overviewRoutes(data);

describe('TT on the Quotations page', () => {
  it('shows the route of these quotations only, the way there first', () => {
    const routes = routesOfQuotations(data, all, ['q1']);
    expect(routes.map((r) => [r.customerId, r.leg, r.saved ? r.givenMin : null])).toEqual([['a', 'out', 660], ['a', 'return', null]]);
    const html = renderToStaticMarkup(<QuotationTT routes={routes} all={all} onChange={() => {}} />);
    expect(html).toContain('TT 11 h');
    expect(html).toContain('Set TT for Al Bahah to Riyadh');
  });
  it('a quotation that is switched off shows nothing', () => {
    expect(renderToStaticMarkup(<QuotationTT routes={routesOfQuotations(data, all, ['off'])} all={all} onChange={() => {}} />)).toBe('');
  });
});
