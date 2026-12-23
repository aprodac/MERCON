import { describe, expect, it } from 'vitest';
import { formatFleetStatusMessage, formatTripStatusMessage, messageNumbers, setNumbers, type SetNumberTrip, type StatusTrip } from '@mercon/shared-types';

const TZ = 'Asia/Riyadh';
const t = (ref: string, planned: string, over: Partial<SetNumberTrip> = {}): SetNumberTrip => ({
  id: ref, ref_id: ref, customerId: 'jdl', planned_start: planned, set_day: null, createdAt: '2026-12-23T08:00:00Z', ...over,
});

describe('set numbers', () => {
  it('counts 1, 2, 3 in the order made, and starts again for each customer and day', () => {
    const n = setNumbers([
      t('TRP-0999', '2026-12-23T17:00:00Z'),
      t('TRP-1000', '2026-12-23T12:00:00Z'), // made together: by trip number, not text order
      t('TRP-1001', '2026-12-23T23:00:00Z'), // 02:00 next morning: still the 23rd's set
      t('TRP-1002', '2026-12-24T12:00:00Z'),
      t('TRP-1003', '2026-12-23T12:00:00Z', { customerId: 'shipa' }),
      t('TRP-1004', '2026-12-24T12:00:00Z', { set_day: '2026-12-23' }), // moved by the office
    ], TZ);
    expect(Object.fromEntries(n)).toEqual({ 'TRP-0999': 1, 'TRP-1000': 2, 'TRP-1001': 3, 'TRP-1002': 1, 'TRP-1003': 1, 'TRP-1004': 4 });
  });
  it('a truck added later, loading earlier, does not take a sent number', () => {
    const n = setNumbers([t('TRP-2', '2026-12-23T08:00:00Z', { createdAt: '2026-12-23T10:00:00Z' }), t('TRP-1', '2026-12-23T17:00:00Z')], TZ);
    expect([n.get('TRP-1'), n.get('TRP-2')]).toEqual([1, 2]);
  });
  it('sent alone, the message carries its own number; without one it stays 1', () => {
    const trip: StatusTrip = { from: 'RUH', to: 'JED', status: 'Scheduled', vehicleClass: '5 TON' };
    expect(formatTripStatusMessage({ ...trip, setNo: 3 })).toContain('3. RUH>>>JED');
    expect(formatTripStatusMessage(trip)).toContain('1. RUH>>>JED');
    const all = formatFleetStatusMessage([{ ...trip, plate: 'B', setNo: 2 }, { ...trip, plate: 'A', setNo: 1 }]);
    expect(all.indexOf('1. RUH')).toBeLessThan(all.indexOf('2. RUH'));
    expect(all.indexOf('Truck no # A')).toBeLessThan(all.indexOf('Truck no # B'));
  });
  it('one truck over several days, or extra trips, count 1, 2, 3', () => {
    expect(messageNumbers([1, 1, 1])).toEqual([1, 2, 3]);
    expect(messageNumbers([4, null])).toEqual([1, 2]);
    expect(messageNumbers([4, 6])).toEqual([4, 6]);
  });
});
