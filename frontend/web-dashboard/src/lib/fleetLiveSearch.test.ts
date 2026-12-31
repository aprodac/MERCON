import { describe, expect, it } from 'vitest';
import { offSince, searchUnits } from './fleetLive';
import { formatInDeploymentTz } from './datetime';
import type { LiveUnit } from '@/services/fleetLiveService';

const unit = (plate: string, motion: LiveUnit['motion']) => ({
  key: plate, vehicle: { plate_number: plate }, driver: null, trip: null, motion, position: null,
}) as unknown as LiveUnit;

describe('live map search', () => {
  const units = [unit('AAA-5049', 'no_signal'), unit('BBB-5049', 'stale'), unit('CCC-5049', 'moving'), unit('DDD-1111', 'moving')];

  it('finds trucks whose GPS is off or never reported, live ones first', () => {
    expect(searchUnits(units, '5049').map((u) => u.key)).toEqual(['CCC-5049', 'BBB-5049', 'AAA-5049']);
  });
  it('finds nothing for no match or an empty box', () => {
    expect(searchUnits(units, '9999')).toEqual([]);
    expect(searchUnits(units, ' ')).toEqual([]);
  });
  it('says the time today and the date before, in the company time zone', () => {
    const f = (d: Date, p: string) => formatInDeploymentTz(d, 'Asia/Riyadh', p);
    const now = new Date('2026-12-30T10:00:00Z');
    expect(offSince('2026-12-29T22:30:00Z', f, now)).toBe('01:30');
    expect(offSince('2026-12-29T11:20:00Z', f, now)).toBe('29 Dec 14:20');
  });
});
