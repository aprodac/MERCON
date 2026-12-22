import React from 'react';
import { FilterChips } from '@/components/FilterChips';
import { useVehicleStats } from '../hooks';

/** "5 TON" → "5 ton". */
const label = (size: string) => size.toLowerCase();

/** Truck size filter under the status pills: only the sizes the fleet has (TestFlight 22 Dec: "Filter 5 ton and 10 ton"). */
export function VehicleSizeTabs({ value, onChange }: { value: string | null; onChange: (size: string | null) => void }) {
  const { sizes } = useVehicleStats();
  if (sizes.length < 2) return null;
  return (
    <FilterChips<string | null>
      value={value}
      onChange={onChange}
      items={[{ key: null, label: 'All sizes' }, ...sizes.map((x) => ({ key: x, label: label(x) }))]}
    />
  );
}
