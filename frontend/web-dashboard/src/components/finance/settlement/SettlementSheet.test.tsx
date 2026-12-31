import React from 'react';
(globalThis as any).React = React;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgeingDocument } from '@/lib/finance/ageing';

const api = vi.hoisted(() => ({ recordInvoicePayment: vi.fn(), createAdvance: vi.fn() }));
vi.mock('@/services/settingsService', () => ({ settingsService: { get: async () => ({}) } }));
vi.mock('@/services/financeService', () => ({
  financeService: {
    ...api,
    recordBillPayment: vi.fn(),
    getBankAccounts: async () => ({ data: [{ id: 'b', accountId: 'acc', bank_name: 'Test bank', book_balance: 0, isActive: true }] }),
    getAccountingPeriods: async () => ({ data: [{ status: 'Open', start_date: '2000-01-01', end_date: '2999-12-31' }] }),
    getAccounts: async () => ({ data: [] }),
    getAdvances: async () => ({ data: [] }),
  },
}));
import { SettlementSheet } from './SettlementSheet';

const doc = (id: string, due: string, balance: number): AgeingDocument => ({
  id, ref_id: id, doc_date: due, due_date: due, days_overdue: 0, balance, bucket: 'current', party_id: 'c1', party_name: 'Acme',
});
const oct = doc('INV-OCT', '2026-10-31', 1000);
const nov = doc('INV-NOV', '2026-11-30', 700);
const dec = doc('INV-DEC', '2026-12-31', 500);

const show = (props: Partial<React.ComponentProps<typeof SettlementSheet>>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SettlementSheet mode="collect" open onOpenChange={() => {}} documents={[oct, nov, dec]} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const box = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = () => screen.getByRole('button', { name: 'Record receipt' }) as HTMLButtonElement;
const confirm = async () => {
  await waitFor(() => expect(save().disabled).toBe(false));
  fireEvent.click(save());
  const all = await screen.findAllByRole('button', { name: 'Record receipt' });
  fireEvent.click(all[all.length - 1]);
};
const paid = () => api.recordInvoicePayment.mock.calls.map(([id, d]) => [id, d.amount]);

describe('recording a payment from an invoice', () => {
  beforeEach(() => {
    api.recordInvoicePayment.mockReset().mockResolvedValue({ data: {} });
    api.createAdvance.mockReset().mockResolvedValue({ data: {} });
  });
  afterEach(cleanup);

  it('is for that invoice only, with its balance filled in', async () => {
    show({ invoice: dec });
    expect(box('Amount for INV-DEC').value).toBe('500');
    expect(box(/Amount received/).value).toBe('500');
    expect(screen.queryByText(/INV-OCT|INV-NOV/)).toBeNull();
    await confirm();
    await waitFor(() => expect(paid()).toEqual([['INV-DEC', 500]]));
  });

  it('takes a part payment typed on the invoice, without a false warning', async () => {
    show({ invoice: dec });
    type(box('Amount for INV-DEC'), '200');
    expect(box(/Amount received/).value).toBe('200');
    expect(screen.queryByText(/more than/)).toBeNull();
    await confirm();
    await waitFor(() => expect(paid()).toEqual([['INV-DEC', 200]]));
    expect(api.createAdvance).not.toHaveBeenCalled();
  });

  it('blocks more than the invoice owes, and says how much it owes', async () => {
    show({ invoice: dec });
    await waitFor(() => expect(save().disabled).toBe(false));
    type(box('Amount for INV-DEC'), '600');
    expect(screen.getByText('This invoice only owes 500.00.')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('adds another invoice only when asked', async () => {
    show({ invoice: dec });
    fireEvent.click(screen.getByText('Add another invoice'));
    fireEvent.click(screen.getByText('INV-NOV'));
    expect(box(/Amount received/).value).toBe('1200');
    type(box('Amount for INV-NOV'), '300');
    expect(box(/Amount received/).value).toBe('800');
    await confirm();
    await waitFor(() => expect(paid()).toEqual([['INV-NOV', 300], ['INV-DEC', 500]]));
  });

  it('gives money above the first invoice to the one added', () => {
    show({ invoice: dec });
    type(box(/Amount received/), '900');
    expect(screen.getByText(/400\.00 more than this invoice owes/)).toBeTruthy();
    fireEvent.click(screen.getByText('Add another invoice'));
    fireEvent.click(screen.getByText('INV-NOV'));
    expect(box(/Amount received/).value).toBe('900');
    expect(screen.queryByText(/more than/)).toBeNull();
  });

  it('shows the months, trips and amounts of the invoice, and the months of the others', () => {
    const nov2 = { ...nov, trips_from: '2026-10-05', trips_to: '2026-11-29', trip_count: 9 };
    show({ documents: [nov2, dec], invoice: { ...dec, invoice_total: 800, paid: 200, credited: 100, trips_from: '2026-12-03', trips_to: '2026-12-28', trip_count: 1 } });
    expect(screen.getByText('· December 2026')).toBeTruthy();
    expect(screen.getByText('Trips 3 Dec – 28 Dec 2026 · 1 trip')).toBeTruthy();
    expect(screen.getByText(/Total 800\.00 · paid 200\.00 · credited 100\.00/)).toBeTruthy();
    fireEvent.click(screen.getByText('Add another invoice'));
    expect(screen.getByText('· October – November 2026')).toBeTruthy();
  });

  it('removes an added invoice again', () => {
    show({ invoice: dec });
    fireEvent.click(screen.getByText('Add another invoice'));
    fireEvent.click(screen.getByText('INV-OCT'));
    fireEvent.click(screen.getByLabelText('Remove INV-OCT'));
    expect(box(/Amount received/).value).toBe('500');
  });

  it('for a whole customer, still lists every open invoice and follows a typed amount', () => {
    show({ initialPartyId: 'c1' });
    type(box('Amount for INV-DEC'), '500');
    expect(box(/Amount received/).value).toBe('500');
    expect(box('Amount for INV-OCT').value).toBe('');
    expect(screen.queryByText(/more than/)).toBeNull();
  });
});

describe('paying bills', () => {
  afterEach(cleanup);
  it('still never goes above the bill', () => {
    show({ mode: 'pay', initialIds: ['INV-DEC'] });
    type(box('Amount for INV-DEC'), '900');
    expect(box('Amount for INV-DEC').value).toBe('500');
  });
});
