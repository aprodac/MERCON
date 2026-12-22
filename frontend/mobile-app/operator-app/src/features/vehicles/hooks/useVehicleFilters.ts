import { useState } from 'react';
import type { AssetStatus } from '../types';

/** Selected status filter for the vehicles list — null means "All". */
export function useVehicleFilters() {
  const [status, setStatus] = useState<AssetStatus | null>(null);
  /** Truck size ("5 TON") — null means every size. */
  const [size, setSize] = useState<string | null>(null);
  return { status, setStatus, size, setSize };
}
