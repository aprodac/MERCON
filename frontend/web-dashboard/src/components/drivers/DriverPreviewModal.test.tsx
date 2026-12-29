import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import DriverPreviewModal from './DriverPreviewModal';
import { driverService } from '@/services/driverService';

// 29 Dec: from the trip list, every driver's card read "Unassigned · 0 Completed / 0 Total · N/A".
it('reads the full driver when a list hands over only the name', async () => {
  let done: (d: any) => void = () => {};
  vi.spyOn(driverService, 'getById').mockReturnValue(new Promise((r) => { done = r; }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <DriverPreviewModal driver={{ id: 'd1', first_name: 'SAWAB', last_name: 'KHAN', phone_primary: '+966' } as any} isOpen onClose={() => {}} />
    </QueryClientProvider></MemoryRouter>,
  );
  expect(screen.queryByText('Unassigned')).toBeNull();
  done({
    id: 'd1', first_name: 'SAWAB', last_name: 'KHAN', phone_primary: '+966', status: 'Available', license_number: '2589', license_expiry: '2029-10-29', createdAt: '2026-08-09',
    assignedVehicle: { id: 'v', plate_number: 'XXA-4293' }, trips: [{ id: 'a', status: 'Completed' }, { id: 'b', status: 'Scheduled' }],
  });
  expect(await screen.findByText('XXA-4293')).toBeTruthy();
  expect(screen.getByText('1 Completed / 2 Total')).toBeTruthy();
});
