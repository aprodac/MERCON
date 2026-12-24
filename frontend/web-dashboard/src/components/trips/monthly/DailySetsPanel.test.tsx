import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { board } = vi.hoisted(() => ({ board: vi.fn() }));
vi.mock('@/services/tripService', async (orig) => {
  const real = await orig<typeof import('@/services/tripService')>();
  return { ...real, tripService: { ...real.tripService, getMonthlyBoard: board } };
});
vi.mock('@/lib/datetime', async (orig) => ({ ...(await orig<object>()), useDeploymentTimezone: () => 'Asia/Riyadh' }));

import DailySetsPanel from './DailySetsPanel';

vi.stubGlobal('React', React); // the panel's JSX is compiled the classic way under vitest

const trip = (id: string, status: string) => ({
  id, ref_id: id, status, date: '2026-12-16', planned_start: '2026-12-16T09:00:00Z', planned_end: null,
  actual_start: '2026-12-16T09:00:00Z', actual_end: status === 'Completed' ? '2026-12-16T12:00:00Z' : null,
  driver: null, vehicle: null, vehicle_type: null, rate_category: null, billing_type: 'Monthly', origin: 'A', destination: 'B',
});
const answer = (done: number) => ({ companies: [{ customer: { id: 'c1', name: 'JDL' }, days: [{ date: '2026-12-16', trips: ['a', 'b', 'c'].map((id, i) => trip(id, i < done ? 'Completed' : 'InTransit')) }] }] });
// As the site sets it up (main.tsx): nothing reloads by itself when a page is opened again.
const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnMount: false, refetchOnWindowFocus: false, retry: false } } });
const show = (c: QueryClient) => render(
  <QueryClientProvider client={c}><MemoryRouter initialEntries={['/?customer=c1&day=2026-12-16']}><DailySetsPanel /></MemoryRouter></QueryClientProvider>,
);

describe('Daily sets stays current (voice note 24 Dec: two trips completed, still 9 of 12)', () => {
  afterEach(() => { cleanup(); board.mockReset(); });

  it('shows the new count on coming back after a trip was completed', async () => {
    const c = client();
    board.mockResolvedValue(answer(1));
    const first = show(c);
    await screen.findByText(/done · 33%/);
    first.unmount();
    board.mockResolvedValue(answer(3));
    await c.invalidateQueries({ queryKey: ['trips'] }); // what completing a trip does
    show(c);
    await screen.findByText(/done · 100%/);
  });

  it('has a Refresh button', async () => {
    board.mockResolvedValue(answer(1));
    show(client());
    await screen.findByText(/done · 33%/);
    board.mockResolvedValue(answer(2));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText(/done · 67%/);
  });
});
