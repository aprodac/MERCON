import React from 'react';
(globalThis as any).React = React;
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Quotation } from '@/services/quotationService';
import { QuotationPriceEditor } from './QuotationPriceEditor';

vi.mock('@/services/transitService', () => ({ transitService: { saved: vi.fn().mockResolvedValue([]) } }));
vi.mock('@/services/locationService', () => ({ locationService: { getAll: vi.fn().mockResolvedValue({ data: [] }) } }));

const q = (id: string, to: string, vc: string, over: object = {}) => ({
  id, vehicle_class: vc, rate: 900, currency: 'SAR', createdAt: '2026-12-01T00:00:00Z', is_active: true, line_type: 'ROUND_TRIP', pricing_basis: 'PER_TRIP', operation_type: 'EXTRA',
  route_origin: 'Riyadh', route_destination: to, stops: [], ...over,
}) as unknown as Quotation;
const all = [q('1', 'Dammam', '5 TON'), q('2', 'Dammam', '10 TON'), q('3', 'Taif', '10 TON', { operation_type: 'MONTHLY', pricing_basis: 'PER_MONTH' })];
const client = new QueryClient();
const editor = (props: Partial<React.ComponentProps<typeof QuotationPriceEditor>>) => (
  <QueryClientProvider client={client}>
    <QuotationPriceEditor customerId="c1" quotations={all} sort="route" others={[]} routeStart={{ lineType: 'SINGLE_TRIP', monthly: false }} onFullForm={() => {}} onDelete={() => {}} onClose={() => {}} {...props} />
  </QueryClientProvider>
);
const shows = (name: string) => !!screen.queryByText(name);

describe('the price table under the page filters', () => {
  afterEach(() => { cleanup(); sessionStorage.clear(); });

  it('shows the filtered routes only, but keeps one with something typed', () => {
    const view = render(editor({ visible: [all[0], all[1]] }));
    expect([shows('Dammam'), shows('Taif')]).toEqual([true, false]);
    fireEvent.change(screen.getByLabelText('Price, Riyadh to Dammam, 5 TON'), { target: { value: '950' } });
    view.rerender(editor({ visible: [all[2]] }));
    expect([shows('Dammam'), shows('Taif')]).toEqual([true, true]);
    view.rerender(editor({ visible: null }));
    expect([shows('Dammam'), shows('Taif')]).toEqual([true, true]);
  });

  it('has Add route under the last route too, and brings the new row into view', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(editor({}));
    const bottom = screen.getAllByText('Add route')[1];
    fireEvent.click(bottom);
    fireEvent.click(bottom);
    const rows = screen.getAllByTestId('new-route');
    expect(rows.length).toBe(2);
    expect(scroll.mock.contexts.at(-1)).toBe(rows[1]);
    // The button stays below the newest row.
    expect(rows[1].compareDocumentPosition(screen.getAllByText('Add route')[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a truck size in the filters is the only column', () => {
    render(editor({ visible: [all[0]], vehicleClass: '5 TON' }));
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Route', '5 TON']);
  });

  it('Change shown leaves the prices outside the filters alone', () => {
    render(editor({ visible: [all[0]] }));
    fireEvent.click(screen.getByText('Change shown'));
    fireEvent.click(screen.getByText('Put in the table'));
    expect((screen.getByLabelText('Price, Riyadh to Dammam, 5 TON') as HTMLInputElement).value).toBe('950');
    expect((screen.getByLabelText('Price, Riyadh to Dammam, 10 TON') as HTMLInputElement).value).toBe('900');
    expect(screen.getByText('1 price to save')).toBeTruthy();
  });

  it('Monthly in the filters makes new routes monthly; one already typed in stays as it is', () => {
    const basis = () => (screen.getAllByLabelText('Per trip or monthly') as HTMLSelectElement[]).map((s) => s.value);
    const view = render(editor({ startNew: true }));
    fireEvent.click(screen.getAllByText('Add route')[0]);
    fireEvent.change(screen.getByLabelText('Price, new route 1, 5 TON'), { target: { value: '100' } });
    view.rerender(editor({ startNew: true, visible: [all[2]], routeStart: { lineType: 'ROUND_TRIP', monthly: true } }));
    expect(basis()).toEqual(['t', 'm']);
    fireEvent.click(screen.getAllByText('Add route')[0]);
    expect(basis()).toEqual(['t', 'm', 'm']);
  });
});
