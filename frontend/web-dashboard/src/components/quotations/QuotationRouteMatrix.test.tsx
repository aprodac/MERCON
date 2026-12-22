import React from 'react';
(globalThis as any).React = React;
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuotationRouteMatrix, quotationRouteKey } from './QuotationRouteMatrix';

const q = (id: string, from: string, to: string, vc: string, rate: number, createdAt: string) => ({
  id, route_origin: from, route_destination: to, vehicle_class: vc, rate, createdAt, is_active: true,
  line_type: 'Single Trip', pricing_basis: 'Per trip', stops: [],
}) as any;

// AKS (owner, 22 Dec): 4 routes in 3 truck sizes read "12 routes".
const aks = ['Buraidah', 'Dammam', 'Hail', 'Tabuk'].flatMap((to, i) =>
  ['3-4 TON', '10 TON', '40 FEET'].map((vc, j) => q(`${i}${j}`, 'Riyadh', to, vc, 1000 + j, `2026-12-0${i + 1}T00:00:00Z`)));

describe('QuotationRouteMatrix', () => {
  it('one route in several truck sizes is one route', () => {
    expect(aks).toHaveLength(12);
    expect(new Set(aks.map(quotationRouteKey)).size).toBe(4);
  });

  it('two rates for one truck on a route: "2 rates" and a delete button on each', () => {
    const shipa = [q('a', 'Riyadh', 'Riyadh', '5 TON', 350, '2026-12-01T00:00:00Z'), q('b', 'Riyadh', 'Riyadh', '5 TON', 375, '2026-12-02T00:00:00Z')];
    const html = renderToStaticMarkup(<QuotationRouteMatrix quotations={shipa} onOpen={() => {}} onDelete={() => {}} />);
    expect(html).toContain('2 rates');
    expect(html.match(/Delete rate/g)).toHaveLength(2);
    const single = renderToStaticMarkup(<QuotationRouteMatrix quotations={[shipa[0]]} onOpen={() => {}} onDelete={() => {}} />);
    expect(single).not.toContain('Delete rate');
  });

  it('latest added first puts the newest route on top', () => {
    const html = renderToStaticMarkup(<QuotationRouteMatrix quotations={aks} onOpen={() => {}} sort="latest" />);
    expect(html.indexOf('Tabuk')).toBeLessThan(html.indexOf('Buraidah'));
    const az = renderToStaticMarkup(<QuotationRouteMatrix quotations={aks} onOpen={() => {}} />);
    expect(az.indexOf('Buraidah')).toBeLessThan(az.indexOf('Tabuk'));
  });
});
