import React, { useState } from 'react';
(globalThis as any).React = React;
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteTTBoxes, saveTypedTT, savedTTOf, type TypedTT } from './RouteTTBoxes';
import { parseTT, ttText } from './transitUi';

const api = vi.hoisted(() => ({ saved: vi.fn(), set: vi.fn(), clear: vi.fn() }));
vi.mock('@/services/transitService', () => ({ transitService: api }));

const row = (leg: string, a: string, b: string, min: number, size = 'ANY') => ({ leg, origin_key: a, destination_key: b, truck_class: size, planned_minutes: min });
const places = { from: 'Riyadh', to: 'Al  Bahah', back: { from: 'Al Bahah', to: 'Riyadh' } };

describe('a typed TT', () => {
  it('reads what people type', () => {
    for (const t of ['11:30', '11.5', '11.50', '11٫5', '11h30', '11 h 30 min', '690 min', '١١:٣٠']) expect([t, parseTT(t)]).toEqual([t, 690]);
    expect([parseTT('11'), parseTT('11 h'), parseTT('45 min'), parseTT(' '), parseTT(undefined)]).toEqual([660, 660, 45, null, null]);
    // A dot is part of an hour, not minutes (owner, 23 Dec).
    expect(['1.75', '1.5', '1.33', '1.25 h', '0.5', '.5', '11.30'].map(parseTT)).toEqual([105, 90, 80, 75, 30, 30, 678]);
    for (const t of ['abc', '11:75', '0', '2 min', '200', '-3']) expect([t, parseTT(t)]).toEqual([t, NaN]);
    for (const m of [5, 40, 60, 690, 10080]) expect(parseTT(ttText(m))).toBe(m);
  });
});

describe('saving a route TT', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves each direction for every truck size', async () => {
    await saveTypedTT('c1', [], places, { tt: '11', backTt: '12:30' });
    expect(api.set.mock.calls).toEqual([['c1', 'out|riyadh|al bahah|ANY', 660], ['c1', 'return|al bahah|riyadh|ANY', 750]]);
  });

  it('leaves alone what was not typed or is the same, and removes what was emptied', async () => {
    const saved = [row('out', 'riyadh', 'al bahah', 660), row('return', 'al bahah', 'riyadh', 700)];
    await saveTypedTT('c1', saved, places, { tt: '11 h' });
    expect(api.set).not.toHaveBeenCalled();
    await saveTypedTT('c1', saved, { ...places, back: null }, { backTt: '9' });
    expect(api.set).not.toHaveBeenCalled();
    await saveTypedTT('c1', saved, places, { backTt: '' });
    expect(api.clear.mock.calls).toEqual([['c1', 'return|al bahah|riyadh|ANY']]);
  });

  it('the way back takes the same TT by itself', async () => {
    await saveTypedTT('c1', [], places, { tt: '1.75' });
    expect(api.set.mock.calls).toEqual([['c1', 'out|riyadh|al bahah|ANY', 105], ['c1', 'return|al bahah|riyadh|ANY', 105]]);
  });

  it('but not over its own saved one, nor between other places', async () => {
    await saveTypedTT('c1', [row('return', 'al bahah', 'riyadh', 700)], places, { tt: '11' });
    await saveTypedTT('c1', [], { ...places, back: { from: 'Taif', to: 'Riyadh' } }, { tt: '11' });
    expect(api.set.mock.calls.map((c) => c[1])).toEqual(['out|riyadh|al bahah|ANY', 'out|riyadh|al bahah|ANY']);
  });

  it("falls back to a truck size's own TT", () => {
    expect(savedTTOf([row('out', 'riyadh', 'al bahah', 600, '5 TON')], 'out', 'Riyadh', 'Al Bahah')).toBe(600);
  });
});

describe('the boxes', () => {
  afterEach(cleanup);
  const Host = ({ back = true }) => {
    const [typed, setTyped] = useState<TypedTT>({});
    return (
      <QueryClientProvider client={new QueryClient()}>
        <RouteTTBoxes customerId="c1" places={back ? places : { ...places, back: null }} typed={typed} onChange={(p) => setTyped((t) => ({ ...t, ...p }))} />
        <output>{JSON.stringify(typed)}</output>
      </QueryClientProvider>
    );
  };

  it('shows the saved TT, tidies what is typed, and the way back follows until it is typed', async () => {
    api.saved.mockResolvedValue([row('out', 'riyadh', 'al bahah', 660)]);
    render(<Host />);
    const there = screen.getByLabelText('TT, transit time') as HTMLInputElement;
    await waitFor(() => expect(there.value).toBe('11 h'));
    fireEvent.focus(there);
    fireEvent.change(there, { target: { value: '11:30' } });
    fireEvent.blur(there);
    expect(there.value).toBe('11 h 30 min');
    const back = screen.getByLabelText(/^Back TT/) as HTMLInputElement;
    expect(back.value).toBe('11 h 30 min');
    fireEvent.change(back, { target: { value: '12' } });
    fireEvent.blur(back);
    fireEvent.change(there, { target: { value: '10' } });
    expect(back.value).toBe('12 h');
  });

  it('a one-way route has no way back, and says how to write a TT it cannot read', () => {
    api.saved.mockResolvedValue([]);
    render(<Host back={false} />);
    expect(screen.queryByLabelText(/^Back TT/)).toBeNull();
    const there = screen.getByLabelText('TT, transit time');
    fireEvent.change(there, { target: { value: 'soon' } });
    expect(screen.getByText(/Type hours/)).toBeTruthy();
  });
});
