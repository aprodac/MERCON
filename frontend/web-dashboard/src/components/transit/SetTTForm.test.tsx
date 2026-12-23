import React from 'react';
(globalThis as any).React = React;
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OverviewRoute } from '@mercon/shared-types';
import SetTTForm from './SetTTForm';

const route = (leg: 'out' | 'return', saved: boolean, givenMin: number | null) =>
  ({ leg, from: 'A', to: 'B', saved, givenMin, estimatedMin: null, actualAvgMin: null, source: 'road', trips: 0, sizes: [], quotes: [] }) as unknown as OverviewRoute;
const open = (r: OverviewRoute, back: OverviewRoute | null) => {
  const onSave = vi.fn();
  render(<SetTTForm route={r} wayBack={back} hasNext={false} onSave={onSave} onRemove={() => {}} />);
  return onSave;
};

describe('the TT form', () => {
  afterEach(cleanup);

  it('reads 1.75 hours as 1 h 45 min, for the way back too', () => {
    const onSave = open(route('out', false, null), route('return', false, null));
    const h = screen.getByLabelText('Hours') as HTMLInputElement;
    fireEvent.change(h, { target: { value: '1.75' } });
    fireEvent.blur(h);
    expect([h.value, (screen.getByLabelText('Minutes') as HTMLInputElement).value]).toEqual(['1', '45']);
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith(105, { wayBack: true, next: false });
  });

  it('leaves a direction with its own TT alone', () => {
    open(route('out', true, 600), route('return', true, 700));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    cleanup();
    open(route('return', true, 600), route('out', true, 600));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });
});
